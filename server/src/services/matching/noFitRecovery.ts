/**
 * Recovery matching for RGS with no Exact/Strong/Partial under the main policy.
 * Uses a separate, usually looser, noFitRecovery config — does not rewrite stored rematch totals.
 */
import type { MatchTier } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { getMatchConfig } from "../settings/index.js";
import { getSkillIndex } from "../skills/index.js";
import { activeQuarterId } from "../quarters/context.js";
import { ACTIVE_RGS_STATUSES, loadPool, toRequirementInput } from "./service.js";
import { matchRequirement, tallyExclusions, type MatchConfig } from "./engine.js";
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
    if (r.includes("same city") || r.includes("same country") || r.includes("location")) {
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
    if (r.includes("selected on another")) {
      tips.add("Someone already Selected elsewhere cannot be reused — free them or pick another profile.");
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

export async function listNoFitRecovery(opts: { limit?: number; perRgs?: number } = {}) {
  const limit = opts.limit ?? 40;
  const perRgs = opts.perRgs ?? 3;
  const quarterId = activeQuarterId();
  const base = await getMatchConfig();
  const cfg = recoveryConfig(base);
  const [index, pool, reqs] = await Promise.all([
    getSkillIndex(),
    loadPool(false, quarterId),
    prisma.requirement.findMany({
      where: {
        status: { in: [...ACTIVE_RGS_STATUSES] },
        ...(quarterId ? { quarterId } : {}),
        poolExact: 0,
        poolStrong: 0,
        poolPartial: 0,
      },
      include: { skills: true },
      orderBy: [{ priority: "asc" }, { startDate: "asc" }],
      take: limit,
    }),
  ]);

  const totalNoFit = await prisma.requirement.count({
    where: {
      status: { in: [...ACTIVE_RGS_STATUSES] },
      ...(quarterId ? { quarterId } : {}),
      poolExact: 0,
      poolStrong: 0,
      poolPartial: 0,
    },
  });

  const byProfile = new Map(pool.map((p) => [p.id, p]));
  const rows: RecoveryRow[] = [];
  const tipCounts = new Map<string, number>();

  for (const r of reqs) {
    const input = toRequirementInput(r, index);
    const blockers = tallyExclusions(input, pool, index, base).slice(0, 5);
    const guidance = guidanceFromBlockers(blockers);
    for (const g of guidance) tipCounts.set(g, (tipCounts.get(g) ?? 0) + 1);

    let candidates: RecoveryCandidate[] = [];
    if (base.noFitRecovery.enabled) {
      const outcomes = matchRequirement(input, pool, index, cfg, 200)
        .filter((o) => o.tier === "EXACT" || o.tier === "STRONG" || o.tier === "PARTIAL" || (cfg.includeStretch && o.tier === "STRETCH"))
        .slice(0, perRgs);
      candidates = outcomes.map((o) => {
        const p = byProfile.get(o.profileId)!;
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

    rows.push({
      requirementId: r.id,
      rgsId: r.rgsId,
      title: r.functionalRole || r.title,
      account: r.account,
      location: r.location,
      priority: r.priority,
      blockers,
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
    recovery: base.noFitRecovery,
    portfolioGuidance,
    rows,
  };
}
