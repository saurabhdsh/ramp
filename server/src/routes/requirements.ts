import { Router } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { badRequest, notFound } from "../lib/errors.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { sheetRequirementStatus } from "../services/ask/columns.js";
import { qReq } from "../services/quarters/context.js";
import { excludeSheetLocked, liveMatch, rematch, invalidatePool } from "../services/matching/service.js";
import { getSkillIndex, newResolveContext, resolveTokens, invalidateSkillIndex } from "../services/skills/index.js";
import { asksPhrase, requirementPhraseClause, skillPhrases } from "../services/skills/poolSearch.js";
import { aiExplainMatches } from "../services/ai/assist.js";
import { matchesWorkbook } from "../services/export/excel.js";
import type { MatchOutcome } from "../services/matching/engine.js";
import { persistRequirementIntelligence, persistIntelligenceForQuarter, generateIntelligenceAudit, dictionaryCoverage } from "../services/intelligence/index.js";
import { OPEN_RGS_HEADERS } from "../services/ask/columns.js";
import { activeQuarterId } from "../services/quarters/context.js";
import {
  isProtectedCompetencyName,
  parseCompetencyToken,
  splitCompetencyCell,
} from "../services/competency/index.js";
import type { CompetencyCategory, ParsedCompetency } from "../services/competency/types.js";

type StoredSkill = { importance: string; minProficiency: number | null; skill: { name: string } };
type SkillIndex = Awaited<ReturnType<typeof getSkillIndex>>;
type SkillChipOut = { name: string; proficiency: string | null; label: string; matched: boolean };

function sheetRawCell(raw: unknown, key: string): string | null {
  if (!raw || typeof raw !== "object") return null;
  const v = (raw as Record<string, unknown>)[key];
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || /^(not available|n\/a|na|nil|none|tbd|-)$/i.test(s)) return null;
  return s;
}

function findStored(skills: StoredSkill[], name: string): StoredSkill | undefined {
  const n = name.toLowerCase();
  return (
    skills.find((s) => s.skill.name.toLowerCase() === n) ??
    skills.find((s) => n.includes(s.skill.name.toLowerCase()) || s.skill.name.toLowerCase().includes(n))
  );
}

/** Proficiency code from a parsed cell token — never invent from years. */
function proficiencyFromParsed(c: ParsedCompetency): string | null {
  if (c.proficiencyCode) return c.proficiencyCode;
  if (c.proficiencyFramework && c.proficiencyLevel != null) {
    return `${c.proficiencyFramework}${c.proficiencyLevel}`;
  }
  return null;
}

/**
 * Find the cell piece that mentions this skill and extract proficiency from that piece.
 * Used when we have a stored skill name and need the E/L (or soft label) from the sheet cell.
 */
function proficiencyFromCellValue(cell: string | null | undefined, skillName: string): {
  code: string | null;
  level: number | null;
} {
  if (!cell || !skillName) return { code: null, level: null };
  const want = skillName.toLowerCase();
  for (const piece of splitCompetencyCell(cell)) {
    const parsed = parseCompetencyToken(piece, "OTHER", null);
    const names = [parsed.normalizedName, parsed.originalName, piece].map((x) => x.toLowerCase());
    if (names.some((n) => n === want || n.includes(want) || want.includes(n))) {
      return { code: proficiencyFromParsed(parsed), level: parsed.proficiencyLevel };
    }
  }
  // Last resort: window around the skill name inside the raw cell (handles odd separators)
  const idx = cell.toLowerCase().indexOf(want);
  if (idx >= 0) {
    const window = cell.slice(Math.max(0, idx), Math.min(cell.length, idx + skillName.length + 16));
    const parsed = parseCompetencyToken(window, "OTHER", null);
    return { code: proficiencyFromParsed(parsed), level: parsed.proficiencyLevel };
  }
  return { code: null, level: null };
}

function toChip(
  name: string,
  proficiency: string | null,
  level: number | null,
  phrases: string[],
  index: SkillIndex | null,
): SkillChipOut {
  return {
    name,
    proficiency,
    label: proficiency ? `${name} ${proficiency}` : name,
    matched: Boolean(index && phrases.some((phrase) => asksPhrase(name, level, phrase, index))),
  };
}

/**
 * Expand one competency piece into chips. Split unprotected "/" name forms
 * (e.g. "Selenium E2 / Automation Testing") the same way SkillIndex does.
 */
function chipsFromParsedPiece(
  piece: string,
  category: CompetencyCategory,
  sourceColumn: string,
  skills: StoredSkill[],
  phrases: string[],
  index: SkillIndex | null,
): SkillChipOut[] {
  const parsed = parseCompetencyToken(piece, category, sourceColumn);
  if (!parsed.normalizedName) return [];

  const cellProf = proficiencyFromParsed(parsed);
  const parts =
    !isProtectedCompetencyName(parsed.normalizedName) && parsed.normalizedName.includes("/")
      ? parsed.normalizedName.split("/").map((s) => s.trim()).filter(Boolean)
      : [parsed.normalizedName];

  return parts.map((part, i) => {
    // Re-parse each side when we split on "/" so proficiency stays on the piece that carries it
    const side =
      parts.length > 1
        ? parseCompetencyToken(
            i === 0 && cellProf ? `${part} ${cellProf}` : part,
            category,
            sourceColumn,
          )
        : parsed;
    const stored = findStored(skills, side.normalizedName) ?? findStored(skills, part);
    const name = stored?.skill.name ?? side.normalizedName ?? part;
    // Prefer proficiency extracted from this cell piece; stored minProficiency is last resort only
    const proficiency =
      proficiencyFromParsed(side) ??
      cellProf ??
      (stored?.minProficiency != null ? `E${stored.minProficiency}` : null);
    const level = side.proficiencyLevel ?? parsed.proficiencyLevel ?? stored?.minProficiency ?? null;
    return toChip(name, proficiency, level, phrases, index);
  });
}

/** Chips from a sheet cell — proficiency always parsed out of the cell value. */
function chipsFromCompetencyCell(
  cell: string | null,
  category: CompetencyCategory,
  sourceColumn: string,
  skills: StoredSkill[],
  phrases: string[],
  index: SkillIndex | null,
  limit: number,
): SkillChipOut[] {
  const tagged = splitCompetencyCell(cell).flatMap((piece) =>
    chipsFromParsedPiece(piece, category, sourceColumn, skills, phrases, index),
  );
  // Dedupe by name keeping first (usually highest signal / left-most)
  const seen = new Set<string>();
  const unique = tagged.filter((c) => {
    const k = c.name.toLowerCase();
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  const matched = unique.filter((s) => s.matched);
  const rest = unique.filter((s) => !s.matched);
  return [...matched, ...rest].slice(0, Math.max(limit, matched.length));
}

/** Fallback chips from stored skills, still pulling proficiency from the sheet cell when possible. */
function shownSkillsFromCell(
  skills: StoredSkill[],
  cell: string | null,
  phrases: string[],
  index: SkillIndex | null,
  limit: number,
): SkillChipOut[] {
  const tagged = skills.map((skill) => {
    const fromCell = proficiencyFromCellValue(cell, skill.skill.name);
    const proficiency =
      fromCell.code ?? (skill.minProficiency != null ? `E${skill.minProficiency}` : null);
    const level = fromCell.level ?? skill.minProficiency;
    return toChip(skill.skill.name, proficiency, level, phrases, index);
  });
  const matched = tagged.filter((s) => s.matched);
  const rest = tagged.filter((s) => !s.matched);
  return [...matched, ...rest].slice(0, Math.max(limit, matched.length));
}

/**
 * Primary / Proficiency (microskill) / Secondary from Open RGS columns.
 * Proficiency bands are extracted from each cell value (E0–E5, L1–L5, Expert/Proficient, …).
 */
function splitRequirementSkillGroups(
  skills: StoredSkill[],
  raw: unknown,
  phrases: string[],
  index: SkillIndex | null,
) {
  const primaryText = sheetRawCell(raw, "Primary Competency Proficiency Details");
  const microskillsText = sheetRawCell(raw, "Microskill Proficiency Dtls");
  const secondaryText = sheetRawCell(raw, "Secondary Competency");
  const mandatory = skills.filter((s) => s.importance === "MANDATORY");
  const desired = skills.filter((s) => s.importance === "DESIRED");

  let primary = chipsFromCompetencyCell(primaryText, "PRIMARY", "C", skills, phrases, index, 4);
  let microskills = chipsFromCompetencyCell(microskillsText, "OTHER", "Microskill", skills, phrases, index, 6);
  let secondary = chipsFromCompetencyCell(secondaryText, "SECONDARY", "Secondary", skills, phrases, index, 4);

  // Fallback when raw cells missing or unparsed: use stored skills but still mine proficiency from cells
  if (!primary.length && !microskills.length && !secondary.length) {
    primary = shownSkillsFromCell(mandatory.slice(0, 1), primaryText, phrases, index, 1);
    microskills = shownSkillsFromCell(mandatory.slice(1), microskillsText ?? primaryText, phrases, index, 5);
    secondary = shownSkillsFromCell(desired, secondaryText, phrases, index, 3);
  } else {
    if (!primary.length && mandatory.length) {
      primary = shownSkillsFromCell(mandatory.slice(0, 1), primaryText, phrases, index, 1);
    }
    if (!microskills.length && mandatory.length > 1) {
      const primaryNames = new Set(primary.map((p) => p.name.toLowerCase()));
      microskills = shownSkillsFromCell(
        mandatory.filter((s) => !primaryNames.has(s.skill.name.toLowerCase())),
        microskillsText ?? primaryText,
        phrases,
        index,
        5,
      );
    }
    if (!secondary.length && desired.length) {
      secondary = shownSkillsFromCell(desired, secondaryText, phrases, index, 3);
    }
  }

  // Column C "Core Java E2" → primary name "Core Java", extracted proficiency "E2"
  const extractedProficiency: SkillChipOut[] = [];
  const seenProf = new Set<string>();
  for (const s of [...primary, ...microskills, ...secondary]) {
    if (!s.proficiency) continue;
    const key = `${s.name.toLowerCase()}|${s.proficiency}`;
    if (seenProf.has(key)) continue;
    seenProf.add(key);
    extractedProficiency.push({
      name: s.name,
      proficiency: s.proficiency,
      // Band alone is the proficiency; skill name stays on Primary/Secondary columns
      label: s.proficiency,
      matched: s.matched,
    });
  }

  return {
    primary,
    microskills,
    secondary,
    extractedProficiency,
    mandatory: shownSkillsFromCell(mandatory, primaryText ?? microskillsText, phrases, index, 5),
    desired: shownSkillsFromCell(desired, secondaryText, phrases, index, 3),
    primaryRaw: primaryText,
    microskillsRaw: microskillsText,
    secondaryRaw: secondaryText,
  };
}

export const requirementsRouter = Router();

const fmtExp = (min: number | null, max: number | null) =>
  min === null && max === null ? "Any" : max === null ? `${min}+ yrs` : `${min ?? 0}–${max} yrs`;

requirementsRouter.get(
  "/",
  requirePermission("requirement:read"),
  h(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const status = String(req.query.status ?? "ACTIVE");
    const requirementStatus = String(req.query.requirementStatus ?? "").trim();
    const priority = req.query.priority ? String(req.query.priority) : undefined;
    const coverage = req.query.coverage ? String(req.query.coverage) : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize ?? 50)));

    const where: Prisma.RequirementWhereInput = qReq();
    if (status === "ACTIVE") {
      where.status = { in: ["OPEN", "SOURCING", "PROPOSED"] };
      if (!requirementStatus) {
        const existing = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
        where.AND = [...existing, excludeSheetLocked()];
      }
    }
    else if (status !== "ALL") where.status = status as Prisma.EnumRequirementStatusFilter["equals"];
    if (requirementStatus) where.raw = { path: ["Requirement Status"], equals: requirementStatus };
    if (priority) where.priority = priority as Prisma.EnumPriorityFilter["equals"];
    const phrases = q ? skillPhrases(q) : [];
    const searchPhrases = phrases.length ? phrases : q ? [q] : [];
    const index = searchPhrases.length ? await getSkillIndex() : null;
    if (index) {
      const existing = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
      where.AND = [...existing, ...searchPhrases.map((phrase) => requirementPhraseClause(phrase, index))];
    }
    if (coverage === "EXACT") where.matches = { some: { tier: "EXACT" } };
    if (coverage === "NONE") where.matches = { none: {} };
    if (coverage === "NO_EXACT") where.matches = { none: { tier: "EXACT" } };

    const [total, rows] = await Promise.all([
      prisma.requirement.count({ where }),
      prisma.requirement.findMany({
        where,
        orderBy: [{ priority: "asc" }, { startDate: "asc" }, { rgsId: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          skills: { include: { skill: { select: { name: true } } } },
          matches: { select: { tier: true, score: true }, orderBy: { rank: "asc" } },
          _count: { select: { pipeline: true } },
        },
      }),
    ]);
    res.json({
      total,
      page,
      pageSize,
      items: rows.map((r) => ({
        id: r.id,
        rgsId: r.rgsId,
        title: r.functionalRole || r.title,
        recordedTitle: r.title,
        functionalRole: r.functionalRole,
        account: r.account,
        location: r.location,
        experience: fmtExp(r.minExperience, r.maxExperience),
        grade: r.grade,
        positions: r.positions,
        filled: r.filled,
        startDate: r.startDate,
        priority: r.priority,
        status: r.status,
        requirementStatus: sheetRequirementStatus(r.raw, r.status),
        demandStatus: r.demandStatus,
        commercialStatus: r.commercialStatus,
        staffingContext: r.staffingContext,
        matchReady: r.matchReady,
        needsReview: r.needsReview,
        ...splitRequirementSkillGroups(r.skills, r.raw, searchPhrases, index),
        exact: r.poolExact,
        strong: r.poolStrong,
        partial: r.poolPartial,
        mappable: r.poolExact + r.poolStrong + r.poolPartial,
        bestScore: r.matches[0]?.score ?? null,
        pipeline: r._count.pipeline,
      })),
    });
  }),
);

requirementsRouter.get(
  "/intelligence/dictionary",
  requirePermission("requirement:read"),
  h(async (_req, res) => {
    res.json(dictionaryCoverage(OPEN_RGS_HEADERS));
  }),
);

requirementsRouter.get(
  "/intelligence/audit",
  requirePermission("requirement:read"),
  h(async (_req, res) => {
    res.json(await generateIntelligenceAudit(activeQuarterId() ?? undefined));
  }),
);

requirementsRouter.post(
  "/intelligence/reprocess",
  requirePermission("requirement:write"),
  h(async (req, res) => {
    const quarterId = activeQuarterId();
    if (!quarterId) throw badRequest("No active quarter");
    const force = req.query.force !== "false";
    const result = await persistIntelligenceForQuarter(quarterId, { force });
    await audit(req.user!.id, "requirement.intelligence_reprocess", "Requirement", null, result);
    res.json(result);
  }),
);

requirementsRouter.get(
  "/no-fit-recovery",
  requirePermission("requirement:read", "match:run"),
  h(async (req, res) => {
    const { listNoFitRecovery } = await import("../services/matching/noFitRecovery.js");
    const limit = Math.min(80, Math.max(5, Number(req.query.limit ?? 40) || 40));
    const rgsId = String(req.query.rgsId ?? req.query.q ?? "").trim();
    res.json(await listNoFitRecovery({ limit, perRgs: 3, rgsId: rgsId || undefined }));
  }),
);

requirementsRouter.post(
  "/no-fit-recovery/apply",
  requirePermission("allocation:run", "pipeline:write"),
  validate(
    z.object({
      picks: z.array(z.object({ requirementId: z.string(), profileId: z.string(), score: z.number().optional() })).min(1).max(500),
    }),
  ),
  h(async (req, res) => {
    let created = 0;
    let skipped = 0;
    const seen = new Set<string>();
    for (const p of req.body.picks as { requirementId: string; profileId: string; score?: number }[]) {
      if (seen.has(p.profileId)) {
        skipped++;
        continue;
      }
      const [exists, busy] = await Promise.all([
        prisma.pipelineEntry.findUnique({ where: { requirementId_profileId: { requirementId: p.requirementId, profileId: p.profileId } } }),
        prisma.pipelineEntry.findFirst({ where: { profileId: p.profileId, stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] } } }),
      ]);
      if (exists || busy) {
        skipped++;
        continue;
      }
      await prisma.pipelineEntry.create({
        data: {
          requirementId: p.requirementId,
          profileId: p.profileId,
          stage: "SHORTLISTED",
          scoreAtAdd: p.score,
          ownerId: req.user!.id,
          notes: "No-fit recovery",
        },
      });
      await prisma.requirement.updateMany({ where: { id: p.requirementId, status: "OPEN" }, data: { status: "SOURCING" } });
      seen.add(p.profileId);
      created++;
    }
    invalidatePool();
    await audit(req.user!.id, "requirement.no_fit_recovery_apply", "Requirement", null, { created, skipped });
    res.json({ created, skipped });
  }),
);

requirementsRouter.get(
  "/:id",
  requirePermission("requirement:read"),
  h(async (req, res) => {
    const r = await prisma.requirement.findFirst({
      where: { ...qReq(), OR: [{ id: req.params.id }, { rgsId: req.params.id }] },
      include: {
        skills: { include: { skill: true }, orderBy: { importance: "asc" } },
        pipeline: { include: { profile: true, owner: { select: { name: true } } }, orderBy: { updatedAt: "desc" } },
        importBatch: { select: { fileName: true, createdAt: true } },
      },
    });
    if (!r) throw notFound("RGS not found");
    res.json({ ...r, experience: fmtExp(r.minExperience, r.maxExperience) });
  }),
);

requirementsRouter.post(
  "/:id/intelligence",
  requirePermission("requirement:write"),
  h(async (req, res) => {
    const r = await prisma.requirement.findFirst({ where: { ...qReq(), OR: [{ id: req.params.id }, { rgsId: req.params.id }] }, select: { id: true } });
    if (!r) throw notFound("RGS not found");
    const result = await persistRequirementIntelligence(r.id, { force: true });
    await audit(req.user!.id, "requirement.intelligence", "Requirement", r.id, result ?? undefined);
    res.json(result);
  }),
);

const matchQuery = z.object({
  includeAllocated: z.enum(["true", "false"]).optional(),
  includeStretch: z.enum(["true", "false"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  weights: z.string().optional(),
});

requirementsRouter.get(
  "/:id/matches",
  requirePermission("requirement:read"),
  validate(matchQuery, "query"),
  h(async (req, res) => {
    const q = req.query as z.infer<typeof matchQuery>;
    let weights: Record<string, number> | undefined;
    if (q.weights) {
      try {
        weights = JSON.parse(q.weights);
      } catch {
        throw badRequest("weights must be JSON");
      }
    }
    const result = await liveMatch(
      req.params.id,
      {
        includeAllocated: q.includeAllocated === "true",
        includeStretch: q.includeStretch === "true",
        ...(weights ? { weights: weights as never } : {}),
      },
      q.limit ?? 50,
    );
    if (!result) throw notFound("RGS not found");
    const profiles = await prisma.profile.findMany({
      where: { id: { in: result.outcomes.map((o) => o.profileId) } },
      include: { pipeline: { where: { requirementId: req.params.id } } },
    });
    const pm = new Map(profiles.map((p) => [p.id, p]));
    res.json({
      poolSize: result.poolSize,
      eligibleSize: result.eligibleSize,
      mappable: result.mappable,
      blockers: result.blockers,
      config: result.config,
      counts: result.counts,
      items: result.outcomes.map((o, i) => {
        const p = pm.get(o.profileId)!;
        return {
          rank: i + 1,
          ...o,
          profile: {
            id: p.id, employeeId: p.employeeId, name: p.name, email: p.email, grade: p.grade, designation: p.designation,
            totalExperience: p.totalExperience, location: p.location, status: p.status, availableFrom: p.availableFrom,
            currentProject: p.currentProject,
          },
          pipeline: p.pipeline[0] ? { id: p.pipeline[0].id, stage: p.pipeline[0].stage } : null,
        };
      }),
    });
  }),
);

requirementsRouter.post(
  "/:id/explain",
  requirePermission("match:run"),
  h(async (req, res) => {
    const result = await liveMatch(req.params.id, {}, 8);
    if (!result) throw notFound("RGS not found");
    const r = result.requirement;
    const profiles = await prisma.profile.findMany({ where: { id: { in: result.outcomes.map((o) => o.profileId) } } });
    const pm = new Map(profiles.map((p) => [p.id, p]));
    const index = await getSkillIndex();
    const out = await aiExplainMatches(
      {
        rgsId: r.rgsId,
        title: r.title,
        summary: `Mandatory: ${r.skills.filter((s) => s.importance === "MANDATORY").map((s) => index.name(s.skillId)).join(", ")}; Desired: ${r.skills.filter((s) => s.importance === "DESIRED").map((s) => index.name(s.skillId)).join(", ")}; Experience ${fmtExp(r.minExperience, r.maxExperience)}; Grade ${r.grade ?? "any"}; Location ${r.location ?? "any"}.`,
      },
      result.outcomes.map((o) => {
        const p = pm.get(o.profileId)!;
        return { employeeId: p.employeeId, name: p.name, score: o.score, tier: o.tier, matched: o.matched, partial: o.partial, gaps: o.gaps, flags: o.flags, experience: p.totalExperience, grade: p.grade, location: p.location, status: p.status };
      }),
    );
    if (!out.available) {
      return res.json({ available: false, reason: out.reason, items: [], recommendation: null });
    }
    res.json({ available: true, items: out.items, recommendation: out.recommendation });
  }),
);

requirementsRouter.patch(
  "/:id",
  requirePermission("requirement:write"),
  validate(
    z.object({
      status: z.enum(["OPEN", "SOURCING", "PROPOSED", "ON_HOLD", "FULFILLED", "CANCELLED"]).optional(),
      priority: z.enum(["P1", "P2", "P3"]).optional(),
      positions: z.number().int().min(1).max(500).optional(),
      filled: z.number().int().min(0).optional(),
      location: z.string().nullable().optional(),
      grade: z.string().nullable().optional(),
      minExperience: z.number().nullable().optional(),
      maxExperience: z.number().nullable().optional(),
    }),
  ),
  h(async (req, res) => {
    const r = await prisma.requirement.update({ where: { id: req.params.id }, data: req.body });
    await audit(req.user!.id, "requirement.update", "Requirement", r.id, req.body);
    await rematch([r.id]);
    invalidatePool();
    res.json(r);
  }),
);

requirementsRouter.put(
  "/:id/skills",
  requirePermission("requirement:write"),
  validate(z.object({ skills: z.array(z.object({ name: z.string().min(1), importance: z.enum(["MANDATORY", "DESIRED"]), minProficiency: z.number().int().min(1).max(5).nullable().optional() })).max(30) })),
  h(async (req, res) => {
    const r = await prisma.requirement.findUnique({ where: { id: req.params.id } });
    if (!r) throw notFound();
    const ctx = newResolveContext();
    const rows: { skillId: string; importance: "MANDATORY" | "DESIRED"; minProficiency: number | null }[] = [];
    for (const s of req.body.skills as { name: string; importance: "MANDATORY" | "DESIRED"; minProficiency?: number | null }[]) {
      const { resolved } = await resolveTokens([{ raw: s.name, token: s.name }], ctx);
      if (resolved[0] && !rows.some((x) => x.skillId === resolved[0].skillId)) rows.push({ skillId: resolved[0].skillId, importance: s.importance, minProficiency: s.minProficiency ?? null });
    }
    await prisma.$transaction([
      prisma.requirementSkill.deleteMany({ where: { requirementId: r.id } }),
      prisma.requirementSkill.createMany({ data: rows.map((x) => ({ ...x, requirementId: r.id, source: "MANUAL" as const })) }),
    ]);
    if (ctx.newSkills) invalidateSkillIndex();
    await audit(req.user!.id, "requirement.skills", "Requirement", r.id, { skills: req.body.skills });
    await rematch([r.id]);
    res.json({ ok: true, count: rows.length });
  }),
);

requirementsRouter.post(
  "/:id/rematch",
  requirePermission("match:run"),
  h(async (req, res) => {
    res.json(await rematch([req.params.id]));
  }),
);

requirementsRouter.get(
  "/:id/export",
  requirePermission("export:read"),
  h(async (req, res) => {
    const result = await liveMatch(req.params.id, { includeAllocated: req.query.includeAllocated === "true" }, 100);
    if (!result) throw notFound();
    const r = result.requirement;
    const index = await getSkillIndex();
    const profiles = await prisma.profile.findMany({
      where: { id: { in: result.outcomes.map((o) => o.profileId) } },
      include: { pipeline: { where: { requirementId: r.id } } },
    });
    const pm = new Map(profiles.map((p) => [p.id, p]));
    const buf = await matchesWorkbook(
      {
        rgsId: r.rgsId, title: r.title, account: r.account, location: r.location, grade: r.grade, positions: r.positions,
        experience: fmtExp(r.minExperience, r.maxExperience),
        mandatory: r.skills.filter((s) => s.importance === "MANDATORY").map((s) => index.name(s.skillId)),
        desired: r.skills.filter((s) => s.importance === "DESIRED").map((s) => index.name(s.skillId)),
      },
      result.outcomes.map((o: MatchOutcome) => ({ outcome: o, profile: pm.get(o.profileId)!, stage: pm.get(o.profileId)!.pipeline[0]?.stage ?? null })),
    );
    await audit(req.user!.id, "requirement.export", "Requirement", r.id);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="RGS_${r.rgsId}_matches.xlsx"`);
    res.send(Buffer.from(buf as ArrayBuffer));
  }),
);
