import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { getSkillIndex } from "../skills/index.js";
import { getMatchConfig } from "../settings/index.js";
import { matchRequirement, type MatchOutcome, type RequirementInput } from "../matching/engine.js";
import { ACTIVE_RGS_STATUSES, liveMatch, loadPool, matchesForProfile } from "../matching/service.js";
import { parseIntentRules, type Intent } from "./intent.js";

export type ProfileCard = {
  profileId: string;
  employeeId: string;
  name: string;
  grade: string | null;
  designation: string | null;
  experience: number | null;
  location: string | null;
  status: string;
  availableFrom: string | null;
  score: number;
  tier: string;
  matched: string[];
  partial: string[];
  gaps: string[];
  flags: string[];
};

export type AskResponse = {
  answer: string;
  intent: Intent;
  blocks: (
    | { type: "requirement"; requirement: { id: string; rgsId: string; title: string; account: string | null; location: string | null; experience: string; grade: string | null; positions: number; status: string; priority: string; mandatory: string[]; desired: string[] } }
    | { type: "profiles"; title: string; rgsId?: string; requirementId?: string; items: ProfileCard[] }
    | { type: "requirements"; title: string; items: { id: string; rgsId: string; title: string; score?: number; tier?: string; detail?: string; priority?: string }[] }
    | { type: "stats"; title: string; items: { label: string; value: number | string }[] }
  )[];
  provider: string;
  latencyMs: number;
};

const toCard = (o: MatchOutcome, p: { employeeId: string; name: string; grade: string | null; designation: string | null; totalExperience: number | null; location: string | null; status: string; availableFrom: Date | null }): ProfileCard => ({
  profileId: o.profileId,
  employeeId: p.employeeId,
  name: p.name,
  grade: p.grade,
  designation: p.designation,
  experience: p.totalExperience,
  location: p.location,
  status: p.status,
  availableFrom: p.availableFrom ? p.availableFrom.toISOString().slice(0, 10) : null,
  score: o.score,
  tier: o.tier,
  matched: o.matched,
  partial: o.partial,
  gaps: o.gaps,
  flags: o.flags,
});

async function resolveIds(tokens: string[]) {
  if (!tokens.length) return { rgs: [] as string[], emp: [] as string[] };
  const variants = tokens.flatMap((t) => [t, t.toUpperCase(), t.replace(/^rgs[-_]?/i, "")]);
  const [reqs, profs] = await Promise.all([
    prisma.requirement.findMany({ where: { rgsId: { in: variants, mode: "insensitive" } }, select: { rgsId: true } }),
    prisma.profile.findMany({ where: { employeeId: { in: variants, mode: "insensitive" } }, select: { employeeId: true } }),
  ]);
  // keep the order the user asked in
  const pos = (id: string) => {
    const i = tokens.findIndex((t) => t.toLowerCase() === id.toLowerCase() || t.toLowerCase().endsWith(id.toLowerCase()));
    return i < 0 ? 99 : i;
  };
  return {
    rgs: [...new Set(reqs.map((r) => r.rgsId))].sort((a, b) => pos(a) - pos(b)),
    emp: [...new Set(profs.map((p) => p.employeeId))].sort((a, b) => pos(a) - pos(b)),
  };
}

function rgsWhere(intent: Intent) {
  const where: {
    status?: Intent["rgsStatus"] | { in: ("OPEN" | "SOURCING" | "PROPOSED")[] };
    account?: { contains: string; mode: "insensitive" };
    location?: { contains: string; mode: "insensitive" };
    workMode?: { contains: string; mode: "insensitive" };
    NOT?: { workMode: { contains: string; mode: "insensitive" } };
    skills?: { some: { skillId: { in: string[] }; importance: "MANDATORY" } };
    AND?: object[];
  } = {};
  if (intent.rgsStatus && intent.rgsStatus !== "ACTIVE") where.status = intent.rgsStatus;
  else where.status = { in: ["OPEN", "SOURCING", "PROPOSED"] };
  if (intent.account) where.account = { contains: intent.account, mode: "insensitive" };
  if (intent.location) where.location = { contains: intent.location, mode: "insensitive" };
  if (intent.workMode === "onsite") {
    where.workMode = { contains: "onsite", mode: "insensitive" };
    where.NOT = { workMode: { contains: "offshore", mode: "insensitive" } };
  } else if (intent.workMode) where.workMode = { contains: intent.workMode, mode: "insensitive" };
  if (intent.skills.length) where.skills = { some: { skillId: { in: intent.skills }, importance: "MANDATORY" } };
  return where as Prisma.RequirementWhereInput;
}

function fmtExp(min: number | null, max: number | null) {
  if (min === null && max === null) return "Any";
  if (max === null) return `${min}+ yrs`;
  return `${min ?? 0}–${max} yrs`;
}

export async function ask(question: string, userId?: string): Promise<AskResponse> {
  const t0 = Date.now();
  const index = await getSkillIndex();
  const rules = parseIntentRules(question, index);
  const ids = await resolveIds(rules.idTokens);
  let intent: Intent = { ...rules, rgsIds: ids.rgs, employeeIds: ids.emp };
  if (rules.idTokens.length && !ids.rgs.length && !ids.emp.length) {
    // IDs given but none exist — answer that directly, never guess
    const answer = `I couldn't find ${rules.idTokens.join(", ")} in the RGS register or the talent pool. Check the ID, or import the latest RGS sheet on the Imports page.`;
    return finish(question, intent, answer, [], t0, userId);
  }
  if (ids.emp.length && !ids.rgs.length) intent.kind = "PROFILE_FIT";
  if (ids.rgs.length && intent.kind === "PROFILE_FIT" && !ids.emp.length) intent.kind = "MATCH_RGS";

  const blocks: AskResponse["blocks"] = [];
  let answer = "";

  switch (intent.kind) {
    case "MATCH_RGS":
    case "RGS_STATUS": {
      const parts: string[] = [];
      for (const rgsId of intent.rgsIds.slice(0, 5)) {
        const req = await prisma.requirement.findUnique({ where: { rgsId }, include: { skills: { include: { skill: true } } } });
        if (!req) continue;
        const mandatory = req.skills.filter((s) => s.importance === "MANDATORY").map((s) => s.skill.name);
        const desired = req.skills.filter((s) => s.importance === "DESIRED").map((s) => s.skill.name);
        blocks.push({
          type: "requirement",
          requirement: {
            id: req.id, rgsId: req.rgsId, title: req.title, account: req.account, location: req.location,
            experience: fmtExp(req.minExperience, req.maxExperience), grade: req.grade, positions: req.positions,
            status: req.status, priority: req.priority, mandatory, desired,
          },
        });
        const mappable = req.poolExact + req.poolStrong + req.poolPartial;
        const openSeats = Math.max(0, req.positions - req.filled);
        if (intent.kind === "RGS_STATUS") {
          parts.push(`**RGS ${rgsId}** — ${req.title}${req.account ? ` for ${req.account}` : ""}. Status ${req.status.toLowerCase()}, ${openSeats} of ${req.positions} position(s) open${req.workMode ? `, ${req.workMode}` : ""}${req.location ? `, ${req.location}` : ""}. Needs ${mandatory.join(", ") || "no mandatory skills recorded"}; ${fmtExp(req.minExperience, req.maxExperience)}. From the whole talent pool, ${mappable} can be mapped: ${req.poolExact} exact, ${req.poolStrong} strong, ${req.poolPartial} partial. ${req.poolExact >= openSeats ? "Exact fits cover the open positions." : "Exact fits do not cover every open position."}`);
          continue;
        }
        const live = await liveMatch(req.id, {}, 50);
        const outcomes = live?.outcomes ?? [];
        const exactCount = live?.counts.EXACT ?? req.poolExact;
        const exact = outcomes.filter((o) => o.tier === "EXACT");
        const shown = (intent.exactOnly && exact.length ? exact : outcomes).slice(0, intent.limit);
        const profRows = await prisma.profile.findMany({ where: { id: { in: shown.map((o) => o.profileId) } } });
        const pmap = new Map(profRows.map((p) => [p.id, p]));
        const cards = shown.map((o) => toCard(o, pmap.get(o.profileId)!));
        blocks.push({ type: "profiles", title: `Profiles for RGS ${rgsId}`, rgsId, requirementId: req.id, items: cards });
        let line = `**RGS ${rgsId}** (${req.title}, ${openSeats} open) — ${mappable} can be mapped (${exactCount} exact, ${live?.counts.STRONG ?? req.poolStrong} strong, ${live?.counts.PARTIAL ?? req.poolPartial} partial). `;
        if (!exactCount) line += `No exact match in the pool. `;
        if (cards.length) {
          line += `Top picks: ${cards.slice(0, Math.max(openSeats, 3)).map((c) => `${c.name} (${c.employeeId}, ${c.score} · ${c.tier.toLowerCase()}${c.gaps.length ? `, gap: ${c.gaps.join("/")}` : ""})`).join("; ")}.`;
          if (exactCount >= openSeats) line += ` Exact fits cover the open positions.`;
          else if (exactCount) line += ` ${openSeats - exactCount} more position(s) need a strong or partial fit.`;
        } else line += "Nobody in the talent pool meets the mandatory skills.";
        parts.push(line);
      }
      answer = parts.join("\n\n");
      break;
    }
    case "PROFILE_FIT": {
      const parts: string[] = [];
      for (const emp of intent.employeeIds.slice(0, 3)) {
        const p = await prisma.profile.findUnique({ where: { employeeId: emp } });
        if (!p) continue;
        const res = await matchesForProfile(p.id, intent.limit);
        blocks.push({
          type: "requirements",
          title: `Best-fit RGS for ${p.name} (${emp})`,
          items: res.map((r) => ({ id: r.requirement.id, rgsId: r.requirement.rgsId, title: r.requirement.title, score: r.outcome.score, tier: r.outcome.tier, priority: r.requirement.priority, detail: r.outcome.gaps.length ? `Gap: ${r.outcome.gaps.join(", ")}` : "All mandatory skills held" })),
        });
        parts.push(
          res.length
            ? `**${p.name} (${emp})** fits ${res.length} active RGS. Best: ${res.slice(0, 3).map((r) => `${r.requirement.rgsId} ${r.requirement.title} (${r.outcome.score}, ${r.outcome.tier.toLowerCase()})`).join("; ")}.`
            : `**${p.name} (${emp})** doesn't meet the mandatory skills of any active RGS right now.`,
        );
      }
      answer = parts.join("\n\n");
      break;
    }
    case "SEARCH_PROFILES": {
      const cfg = await getMatchConfig();
      const pool = await loadPool();
      const adhoc: RequirementInput = {
        id: "adhoc",
        rgsId: "AD-HOC",
        title: question,
        location: intent.location,
        country: null,
        workMode: null,
        minExperience: intent.minExperience,
        maxExperience: intent.maxExperience,
        grade: intent.grade,
        startDate: null,
        skills: intent.skills.map((id) => ({ skillId: id, importance: "MANDATORY" as const, minProficiency: null })),
      };
      const filtered = intent.statuses.length ? pool.filter((p) => intent.statuses.includes(p.status)) : pool;
      const outcomes = matchRequirement(adhoc, filtered, index, cfg, 50);
      const shown = (intent.exactOnly ? outcomes.filter((o) => o.tier === "EXACT") : outcomes).slice(0, intent.limit);
      const profRows = await prisma.profile.findMany({ where: { id: { in: shown.map((o) => o.profileId) } } });
      const pmap = new Map(profRows.map((p) => [p.id, p]));
      const cards = shown.map((o) => toCard(o, pmap.get(o.profileId)!));
      const skillNames = intent.skills.map((s) => index.name(s));
      blocks.push({ type: "profiles", title: `Profiles with ${skillNames.join(" + ")}`, items: cards });
      const exact = outcomes.filter((o) => o.tier === "EXACT").length;
      answer = cards.length
        ? `Found ${outcomes.length} deployable profile(s) for ${skillNames.join(", ")}${intent.location ? ` around ${intent.location}` : ""}${intent.minExperience ? ` with ${intent.minExperience}+ yrs` : ""}; ${exact} hold every skill directly. Showing the top ${cards.length}.`
        : `No deployable profile holds ${skillNames.join(", ")}${intent.location ? ` in ${intent.location}` : ""}. Try removing a filter or include releasing profiles.`;
      break;
    }
    case "LIST_RGS":
    case "POOL": {
      if (intent.kind === "POOL") {
        const statusFilter = intent.statuses.length ? intent.statuses : intent.availableOnly ? (["BENCH", "RELEASING"] as const) : undefined;
        const where = {
          isActive: true,
          ...(intent.location ? { location: { contains: intent.location, mode: "insensitive" as const } } : {}),
          ...(statusFilter ? { status: { in: [...statusFilter] } } : {}),
        };
        const grouped = await prisma.profile.groupBy({ by: ["status"], where, _count: true });
        const c = Object.fromEntries(grouped.map((r) => [r.status, r._count]));
        const total = Object.values(c).reduce((a, b) => a + b, 0);
        const items = [
          { label: "People", value: total },
          { label: "Available", value: c.BENCH ?? 0 },
          { label: "Releasing", value: c.RELEASING ?? 0 },
          { label: "Allocated", value: c.ALLOCATED ?? 0 },
        ];
        blocks.push({ type: "stats", title: intent.location ? `Talent pool in ${intent.location}` : "Talent pool", items });
        answer = statusFilter
          ? `${total} people${intent.location ? ` in ${intent.location}` : ""} match. ${c.BENCH ?? 0} are available and ${c.RELEASING ?? 0} are releasing.`
          : `${total} people${intent.location ? ` in ${intent.location}` : ""} are on the talent pool sheet. ${c.BENCH ?? 0} are available (unallocated), ${c.RELEASING ?? 0} are releasing, and ${c.ALLOCATED ?? 0} are allocated.`;
        break;
      }
      const where = rgsWhere(intent);
      const rows = await prisma.requirement.findMany({
        where,
        orderBy: [{ priority: "asc" }, { startDate: "asc" }],
        take: 25,
        select: { id: true, rgsId: true, title: true, account: true, location: true, workMode: true, status: true, positions: true, filled: true, poolExact: true, poolStrong: true, poolPartial: true, priority: true },
      });
      const total = await prisma.requirement.count({ where });
      blocks.push({
        type: "requirements",
        title: "Open RGS",
        items: rows.map((r) => ({
          id: r.id,
          rgsId: r.rgsId,
          title: r.title,
          priority: r.priority,
          detail: `${r.poolExact + r.poolStrong + r.poolPartial} can be mapped · ${Math.max(0, r.positions - r.filled)} open · ${r.workMode ?? "—"} · ${r.location ?? "—"}`,
        })),
      });
      const positions = rows.reduce((s, r) => s + Math.max(0, r.positions - r.filled), 0);
      answer = `${total} open RGS match${intent.account ? ` ${intent.account}` : ""}${intent.location ? ` in ${intent.location}` : ""}${intent.workMode ? `, ${intent.workMode}` : ""}. The first ${rows.length} have ${positions} open positions.`;
      break;
    }
    case "GAP_RGS": {
      const reqs = await prisma.requirement.findMany({
        where: { status: { in: [...ACTIVE_RGS_STATUSES] } },
        include: { skills: { where: { importance: "MANDATORY" }, include: { skill: true } } },
        orderBy: [{ priority: "asc" }, { startDate: "asc" }],
      });
      const gaps = reqs.filter((r) => r.poolExact + r.poolStrong < Math.max(0, r.positions - r.filled));
      blocks.push({
        type: "requirements",
        title: "RGS the pool cannot fulfil",
        items: gaps.slice(0, 25).map((r) => ({ id: r.id, rgsId: r.rgsId, title: r.title, priority: r.priority, detail: `${r.poolExact + r.poolStrong} exact or strong for ${Math.max(0, r.positions - r.filled)} open · needs ${r.skills.map((s) => s.skill.name).join(", ")}` })),
      });
      answer = gaps.length
        ? `${gaps.length} of ${reqs.length} active RGS don't have enough exact or strong profiles in the pool (${(() => {
            const n = gaps.filter((g) => g.priority === "P1").length;
            return `${n} ${n === 1 ? "is" : "are"} P1`;
          })()}). These need external sourcing, upskilling or a skill-mix negotiation with the account.`
        : `Every active RGS has enough exact or strong profiles in the pool.`;
      break;
    }
    case "SKILL_SUPPLY": {
      const items: { label: string; value: number | string }[] = [];
      for (const sid of intent.skills.slice(0, 6)) {
        const ids = [sid, ...index.descendants(sid)];
        const rows = await prisma.profile.groupBy({ by: ["status"], where: { isActive: true, skills: { some: { skillId: { in: ids } } } }, _count: true });
        const c = Object.fromEntries(rows.map((r) => [r.status, r._count]));
        const demand = await prisma.requirementSkill.count({ where: { skillId: sid, importance: "MANDATORY", requirement: { status: { in: [...ACTIVE_RGS_STATUSES] } } } });
        items.push({ label: `${index.name(sid)} — bench`, value: c.BENCH ?? 0 });
        items.push({ label: `${index.name(sid)} — releasing`, value: c.RELEASING ?? 0 });
        items.push({ label: `${index.name(sid)} — open RGS needing it`, value: demand });
      }
      blocks.push({ type: "stats", title: "Supply vs demand", items });
      answer = intent.skills
        .slice(0, 6)
        .map((sid, i) => `${index.name(sid)}: ${items[i * 3].value} on bench, ${items[i * 3 + 1].value} releasing, demanded by ${items[i * 3 + 2].value} open RGS.`)
        .join(" ");
      break;
    }
    default: {
      const [open, pool, bench, exactRgs] = await Promise.all([
        prisma.requirement.count({ where: { status: { in: [...ACTIVE_RGS_STATUSES] } } }),
        prisma.profile.count({ where: { isActive: true } }),
        prisma.profile.count({ where: { isActive: true, status: "BENCH" } }),
        prisma.requirement.count({ where: { status: { in: [...ACTIVE_RGS_STATUSES] }, matches: { some: { tier: "EXACT" } } } }),
      ]);
      const [positions, offshore, onsite] = await Promise.all([
        prisma.requirement.aggregate({ where: { status: { in: [...ACTIVE_RGS_STATUSES] } }, _sum: { positions: true, filled: true } }),
        prisma.requirement.count({ where: { status: { in: [...ACTIVE_RGS_STATUSES] }, workMode: { contains: "offshore", mode: "insensitive" } } }),
        prisma.requirement.count({ where: { status: { in: [...ACTIVE_RGS_STATUSES] }, workMode: { contains: "onsite", mode: "insensitive" }, NOT: { workMode: { contains: "offshore", mode: "insensitive" } } } }),
      ]);
      const openPositions = Math.max(0, (positions._sum.positions ?? 0) - (positions._sum.filled ?? 0));
      blocks.push({
        type: "stats",
        title: "Open RGS and talent pool",
        items: [
          { label: "Open RGS", value: open },
          { label: "Open positions", value: openPositions },
          { label: "Offshore", value: offshore },
          { label: "Onsite", value: onsite },
          { label: "Talent pool", value: pool },
          { label: "Available", value: bench },
          { label: "Open RGS with an exact fit", value: exactRgs },
        ],
      });
      answer = `There are ${open} open RGS and ${openPositions} open positions (${offshore} offshore, ${onsite} onsite). The talent pool has ${pool} people, ${bench} of them available. ${exactRgs} open RGS have at least one exact fit.`;
    }
  }

  return finish(question, intent, answer, blocks, t0, userId);
}

async function finish(question: string, intent: Intent, answer: string, blocks: AskResponse["blocks"], t0: number, userId?: string): Promise<AskResponse> {
  const latencyMs = Date.now() - t0;
  const profileIds = blocks.flatMap((b) => (b.type === "profiles" ? b.items.map((i) => i.employeeId) : []));
  const rgsIds = [...intent.rgsIds, ...blocks.flatMap((b) => (b.type === "requirements" ? b.items.map((i) => i.rgsId) : []))];
  await prisma.askLog
    .create({ data: { userId, question, intent: intent as object, answer, profileIds, rgsIds, provider: "local", latencyMs } })
    .catch(() => undefined);
  return { answer, intent, blocks, provider: "local", latencyMs };
}
