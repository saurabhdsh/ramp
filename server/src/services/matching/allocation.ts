/**
 * Portfolio allocation. Each person is used once. Open seats on a P1 are filled before a P2,
 * and an exact fit is taken before a strong one.
 *
 * Uses stored MatchResult rows from the last rematch (already scored against the full pool).
 * That keeps the planner interactive — rematching every open RGS × the whole pool live is too slow.
 */
import type { MatchTier, Priority } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { assignOnce, type AllocPair } from "./assign.js";
import { activeQuarterId } from "../quarters/context.js";
import { ACTIVE_RGS_STATUSES, liveMatch } from "./service.js";

export type AllocationPlan = {
  assignments: {
    requirementId: string;
    rgsId: string;
    title: string;
    priority: Priority;
    openSlots: number;
    picks: { profileId: string; employeeId: string; name: string; location: string | null; status: string; score: number; tier: MatchTier; contested: number }[];
    unfilled: number;
    reason?: string;
  }[];
  summary: { requirements: number; slots: number; filled: number; exact: number; contested: number; avgScore: number; people: number };
};

function allowedTiers(minTier: MatchTier): MatchTier[] {
  if (minTier === "EXACT") return ["EXACT"];
  if (minTier === "STRONG") return ["EXACT", "STRONG"];
  return ["EXACT", "STRONG", "PARTIAL"];
}

function poolFits(r: { poolExact: number; poolStrong: number; poolPartial: number }, minTier: MatchTier): number {
  if (minTier === "EXACT") return r.poolExact;
  if (minTier === "STRONG") return r.poolExact + r.poolStrong;
  return r.poolExact + r.poolStrong + r.poolPartial;
}

export async function planAllocation(opts: { minTier?: MatchTier } = {}): Promise<AllocationPlan> {
  const minTier = opts.minTier ?? "PARTIAL";
  const allowed = allowedTiers(minTier);
  const quarterId = activeQuarterId();

  const [reqs, people, busyRows] = await Promise.all([
    prisma.requirement.findMany({
      where: { status: { in: [...ACTIVE_RGS_STATUSES] }, ...(quarterId ? { quarterId } : {}) },
      select: {
        id: true,
        rgsId: true,
        title: true,
        priority: true,
        poolExact: true,
        poolStrong: true,
        poolPartial: true,
        pipeline: { where: { stage: "SELECTED" }, select: { id: true } },
      },
      orderBy: [{ priority: "asc" }, { startDate: "asc" }],
    }),
    prisma.profile.count({ where: { isActive: true, ...(quarterId ? { quarterId } : {}) } }),
    prisma.pipelineEntry.findMany({
      where: {
        stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] },
        requirement: {
          status: { notIn: ["CANCELLED", "FULFILLED"] },
          ...(quarterId ? { quarterId } : {}),
        },
      },
      select: { profileId: true },
      distinct: ["profileId"],
    }),
  ]);

  const engaged = new Set(busyRows.map((b) => b.profileId));
  const openReqs = reqs.filter((r) => r.pipeline.length === 0);
  const openIds = openReqs.map((r) => r.id);
  const slots = new Map(openReqs.map((r) => [r.id, 1]));

  const stored =
    openIds.length === 0
      ? []
      : await prisma.matchResult.findMany({
          where: {
            requirementId: { in: openIds },
            tier: { in: allowed },
            profile: { isActive: true, ...(quarterId ? { quarterId } : {}) },
          },
          select: { requirementId: true, profileId: true, score: true, tier: true },
        });

  const byReq = new Map<string, { profileId: string; score: number; tier: MatchTier }[]>();
  for (const row of stored) {
    if (engaged.has(row.profileId)) continue;
    const list = byReq.get(row.requirementId) ?? [];
    list.push({ profileId: row.profileId, score: row.score, tier: row.tier });
    byReq.set(row.requirementId, list);
  }

  // Sparse fallback: rematch only RGS that report pool fits but have no stored shortlist yet.
  for (const r of openReqs) {
    if ((byReq.get(r.id)?.length ?? 0) > 0) continue;
    if (poolFits(r, minTier) <= 0) continue;
    const live = await liveMatch(r.id, {}, 80);
    if (!live) continue;
    const list = live.outcomes
      .filter((o) => allowed.includes(o.tier) && !engaged.has(o.profileId))
      .map((o) => ({ profileId: o.profileId, score: o.score, tier: o.tier }));
    if (list.length) byReq.set(r.id, list);
  }

  const pairs: AllocPair[] = [];
  const contention = new Map<string, number>();
  const hadCandidates = new Set<string>();
  for (const r of openReqs) {
    const outcomes = byReq.get(r.id) ?? [];
    if (outcomes.length) hadCandidates.add(r.id);
    for (const o of outcomes) {
      contention.set(o.profileId, (contention.get(o.profileId) ?? 0) + 1);
      pairs.push({ requirementId: r.id, priority: r.priority, profileId: o.profileId, score: o.score, tier: o.tier });
    }
  }

  const picks = assignOnce(pairs, slots);
  const neededIds = [...new Set([...picks.values()].flat().map((p) => p.profileId))];
  const profiles =
    neededIds.length === 0
      ? []
      : await prisma.profile.findMany({
          where: { id: { in: neededIds } },
          select: { id: true, employeeId: true, name: true, location: true, status: true },
        });
  const byProfile = new Map(profiles.map((p) => [p.id, p]));

  const assignments: AllocationPlan["assignments"] = openReqs.map((r) => {
    const open = 1;
    const ps = picks.get(r.id) ?? [];
    const unfilled = open - ps.length;
    return {
      requirementId: r.id,
      rgsId: r.rgsId,
      title: r.title,
      priority: r.priority,
      openSlots: open,
      picks: ps.map((p) => {
        const prof = byProfile.get(p.profileId)!;
        return {
          profileId: p.profileId,
          employeeId: prof.employeeId,
          name: prof.name,
          location: prof.location,
          status: prof.status,
          score: p.score,
          tier: p.tier,
          contested: contention.get(p.profileId) ?? 1,
        };
      }),
      unfilled,
      reason:
        unfilled > 0
          ? hadCandidates.has(r.id)
            ? "People who fit were assigned to another open seat that ranks ahead — higher priority, then a closer fit"
            : allowed.length === 1
              ? "No exact fit is free in the talent pool"
              : "No one free in the talent pool meets this fit"
          : undefined,
    };
  });

  const all = assignments.flatMap((a) => a.picks);
  return {
    assignments,
    summary: {
      requirements: assignments.length,
      slots: assignments.reduce((s, a) => s + a.openSlots, 0),
      filled: all.length,
      exact: all.filter((p) => p.tier === "EXACT").length,
      contested: all.filter((p) => p.contested > 1).length,
      avgScore: all.length ? Math.round((all.reduce((s, p) => s + p.score, 0) / all.length) * 10) / 10 : 0,
      people,
    },
  };
}
