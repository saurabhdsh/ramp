/**
 * Recovery matching for RGS with no Exact/Strong/Partial under the main policy.
 *
 * Intentionally does NOT rematch the full talent pool. It:
 * - estimates why RGS are unfit from cheap skill/SOP counts
 * - scores only people who already hold at least one of that RGS's mandatory skills
 */
import type { MatchTier, PipelineStage, Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { getMatchConfig } from "../settings/index.js";
import { getSkillIndex } from "../skills/index.js";
import { activeQuarterId } from "../quarters/context.js";
import { ACTIVE_RGS_STATUSES, toRequirementInput } from "./service.js";
import {
  matchRequirement,
  type MatchConfig,
  type ProfileInput,
  type RequirementInput,
} from "./engine.js";

export type RecoveryGuidance = { action: string; why: string; count: number };

export type RecoveryCandidate = {
  profileId: string;
  employeeId: string;
  name: string;
  location: string | null;
  status: string;
  score: number;
  tier: MatchTier;
  gaps: string[];
};

export type RecoveryRow = {
  requirementId: string;
  rgsId: string;
  title: string;
  account: string | null;
  location: string | null;
  priority: string;
  staffableFits: number;
  blockers: { reason: string; count: number }[];
  guidance: string[];
  candidates: RecoveryCandidate[];
};

function guidanceFromBlockers(blockers: { reason: string; count: number }[]): string[] {
  const tips = new Set<string>();
  for (const b of blockers) {
    const r = b.reason.toLowerCase();
    if (r.includes("missing mandatory") || r.includes("mandatory skill")) {
      tips.add("Review mandatory skills on this RGS — drop rare/noisy asks, or merge sheet spellings into the Skill taxonomy.");
    }
    if (r.includes("same city") || r.includes("same country") || r.includes("required city") || r.includes("location")) {
      tips.add("Relax location in No staffable fit recovery (or on the RGS) — same-city rules often wipe an otherwise good skill fit.");
    }
    if (r.includes("experience")) {
      tips.add("Widen experience tolerance in recovery settings, or correct the experience band on the RGS.");
    }
    if (r.includes("grade")) {
      tips.add("Relax grade rules in recovery settings, or confirm the grade on the RGS is realistic.");
    }
    if (r.includes("allocated") || r.includes("roll")) {
      tips.add("Allow allocated people in recovery settings if roll-off windows are acceptable.");
    }
    if (r.includes("bench") || r.includes("pool rule")) {
      tips.add("Widen who can be mapped in recovery (bench + releasing, or standard pool).");
    }
    if (r.includes("no mandatory skills")) {
      tips.add("Add mandatory skills on the RGS (or Primary / Microskill columns) — matching has nothing to score.");
    }
  }
  if (!tips.size) tips.add("Try recovery with looser coverage, or open the RGS and edit skills / status, then rematch.");
  return [...tips];
}

function recoveryConfig(base: MatchConfig): MatchConfig {
  const r = base.noFitRecovery;
  return {
    ...base,
    sop: r.sop,
    minMandatoryCoverage: r.minMandatoryCoverage,
    includeAllocated: r.includeAllocated,
    includeStretch: r.includeStretch,
  };
}

function toProfileInput(
  r: {
    id: string;
    employeeId: string;
    name: string;
    grade: string | null;
    designation: string | null;
    totalExperience: number | null;
    experienceMax: number | null;
    location: string | null;
    country: string | null;
    status: ProfileInput["status"];
    availableFrom: Date | null;
    isActive: boolean;
    skills: { skillId: string; proficiency: number | null; years: number | null; isPrimary: boolean }[];
    pipeline: { requirementId: string; stage: PipelineStage; requirement: { rgsId: string; status: string } }[];
  },
): ProfileInput {
  return {
    id: r.id,
    employeeId: r.employeeId,
    name: r.name,
    grade: r.grade,
    designation: r.designation,
    totalExperience: r.totalExperience,
    experienceMax: r.experienceMax,
    location: r.location,
    country: r.country,
    status: r.status,
    availableFrom: r.availableFrom,
    isActive: r.isActive,
    skills: new Map(r.skills.map((s) => [s.skillId, { proficiency: s.proficiency, years: s.years, isPrimary: s.isPrimary }])),
    engagements: r.pipeline
      .filter((e) => e.requirement.status !== "CANCELLED" && e.requirement.status !== "FULFILLED")
      .map((e) => ({ requirementId: e.requirementId, rgsId: e.requirement.rgsId, stage: e.stage })),
  };
}

/** Cheap “why unfit” from skill supply + active SOP — not a full-pool exclusion pass. */
function leanBlockers(
  input: RequirementInput,
  skillHeld: Map<string, number>,
  poolSize: number,
  base: MatchConfig,
  index: Awaited<ReturnType<typeof getSkillIndex>>,
): { reason: string; count: number }[] {
  const mand = input.skills.filter((s) => s.importance === "MANDATORY");
  if (!mand.length) return [{ reason: "This RGS has no mandatory skills to match on", count: poolSize }];

  const out: { reason: string; count: number }[] = [];
  for (const s of mand) {
    const held = skillHeld.get(s.skillId) ?? 0;
    const missing = Math.max(0, poolSize - held);
    if (missing > 0) out.push({ reason: `Missing mandatory: ${index.name(s.skillId)}`, count: missing });
  }
  out.sort((a, b) => b.count - a.count);
  const top = out.slice(0, 3);

  if (base.sop.location === "same_city" && input.location) {
    top.push({ reason: `Same-city rule active (${input.location})`, count: poolSize });
  } else if (base.sop.location === "same_country" && (input.country || input.location)) {
    top.push({ reason: `Same-country rule active (${input.country ?? input.location})`, count: poolSize });
  }
  if (base.sop.grade === "exact" && input.grade) {
    top.push({ reason: `Exact grade rule active (${input.grade})`, count: poolSize });
  }
  if (base.sop.experience === "in_band" || base.sop.experience === "tolerance") {
    top.push({ reason: "Experience band rule active on main policy", count: poolSize });
  }
  if (base.sop.pool === "bench_only") top.push({ reason: "Bench-only pool rule", count: poolSize });
  if (base.sop.mandatoryDirectOnly) top.push({ reason: "Mandatory skills must be held directly", count: poolSize });

  return top.slice(0, 5);
}

export async function listNoFitRecovery(opts: { limit?: number; perRgs?: number; rgsId?: string } = {}) {
  const limit = opts.limit ?? 40;
  const perRgs = opts.perRgs ?? 3;
  const rgsQuery = opts.rgsId?.trim() ?? "";
  const quarterId = activeQuarterId();
  const base = await getMatchConfig();
  const cfg = recoveryConfig(base);
  const index = await getSkillIndex();

  const noFitWhere: Prisma.RequirementWhereInput = {
    status: { in: [...ACTIVE_RGS_STATUSES] },
    ...(quarterId ? { quarterId } : {}),
    poolExact: 0,
    poolStrong: 0,
    poolPartial: 0,
  };

  // Search by RGS ID (as shown on Requirements) — can target one demand even outside the no-fit sample.
  const searchWhere: Prisma.RequirementWhereInput | null = rgsQuery
    ? {
        status: { in: [...ACTIVE_RGS_STATUSES] },
        ...(quarterId ? { quarterId } : {}),
        OR: [
          { rgsId: { equals: rgsQuery, mode: "insensitive" } },
          { rgsId: { contains: rgsQuery, mode: "insensitive" } },
        ],
      }
    : null;

  const [totalNoFit, poolSize, reqs] = await Promise.all([
    prisma.requirement.count({ where: noFitWhere }),
    prisma.profile.count({ where: { isActive: true, ...(quarterId ? { quarterId } : {}) } }),
    prisma.requirement.findMany({
      where: searchWhere ?? noFitWhere,
      include: { skills: true },
      orderBy: [{ priority: "asc" }, { startDate: "asc" }],
      take: searchWhere ? Math.min(20, limit) : limit,
    }),
  ]);

  const mandIds = [
    ...new Set(reqs.flatMap((r) => r.skills.filter((s) => s.importance === "MANDATORY").map((s) => s.skillId))),
  ];

  const [heldRows, candidateRows] = await Promise.all([
    mandIds.length
      ? prisma.profileSkill.groupBy({
          by: ["skillId"],
          where: {
            skillId: { in: mandIds },
            profile: { isActive: true, ...(quarterId ? { quarterId } : {}) },
          },
          _count: { _all: true },
        })
      : Promise.resolve([] as { skillId: string; _count: { _all: number } }[]),
    // Only people who already touch at least one mandatory skill from this no-fit sample — not the whole pool.
    mandIds.length
      ? prisma.profile.findMany({
          where: {
            isActive: true,
            ...(quarterId ? { quarterId } : {}),
            skills: { some: { skillId: { in: mandIds } } },
          },
          include: {
            skills: true,
            pipeline: {
              where: { stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] } },
              include: { requirement: { select: { rgsId: true, status: true } } },
            },
          },
          take: 1200,
        })
      : Promise.resolve([]),
  ]);

  const skillHeld = new Map(heldRows.map((h) => [h.skillId, h._count._all]));
  const candidatePool = candidateRows.map(toProfileInput);

  const rows: RecoveryRow[] = [];
  const tipCounts = new Map<string, number>();

  for (const r of reqs) {
    const input = toRequirementInput(r, index);
    const mand = new Set(input.skills.filter((s) => s.importance === "MANDATORY").map((s) => s.skillId));
    const blockers = leanBlockers(input, skillHeld, poolSize, base, index);
    const guidance = guidanceFromBlockers(blockers);
    for (const g of guidance) tipCounts.set(g, (tipCounts.get(g) ?? 0) + 1);

    let candidates: RecoveryCandidate[] = [];
    if (base.noFitRecovery.enabled && mand.size) {
      const subset = candidatePool.filter((p) => [...mand].some((id) => p.skills.has(id)));
      const outcomes = matchRequirement(input, subset, index, cfg, 80)
        .filter((o) => o.tier === "EXACT" || o.tier === "STRONG" || o.tier === "PARTIAL" || (cfg.includeStretch && o.tier === "STRETCH"))
        .slice(0, perRgs);
      const byId = new Map(subset.map((p) => [p.id, p]));
      candidates = outcomes.map((o) => {
        const p = byId.get(o.profileId)!;
        return {
          profileId: p.id,
          employeeId: p.employeeId,
          name: p.name,
          location: p.location,
          status: p.status,
          score: o.score,
          tier: o.tier,
          gaps: o.gaps.slice(0, 4),
        };
      });
    }

    const staffableFits = r.poolExact + r.poolStrong + r.poolPartial;
    if (staffableFits > 0 && !blockers.some((b) => b.reason.toLowerCase().includes("staffable"))) {
      blockers.unshift({
        reason: `Already has ${staffableFits} staffable fit(s) under main rules — recovery is optional`,
        count: staffableFits,
      });
    }

    rows.push({
      requirementId: r.id,
      rgsId: r.rgsId,
      title: r.functionalRole || r.title,
      account: r.account,
      location: r.location,
      priority: r.priority,
      staffableFits,
      blockers: blockers.slice(0, 5),
      guidance,
      candidates,
    });
  }

  const portfolioGuidance: RecoveryGuidance[] = [...tipCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([action, count]) => ({
      action,
      why: `Seen on ${count} of the ${rows.length} no-fit RGS reviewed`,
      count,
    }));

  return {
    enabled: base.noFitRecovery.enabled,
    totalNoFit,
    reviewed: rows.length,
    rgsQuery: rgsQuery || null,
    recovery: base.noFitRecovery,
    portfolioGuidance,
    rows,
    mode: "skill-overlap" as const,
  };
}
