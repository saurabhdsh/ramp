/**
 * Portfolio allocation. Each person is used once. Open seats on a P1 are filled before a P2,
 * and an exact fit is taken before a strong one. Every person who meets the tier is considered,
 * not a shortlist.
 */
import type { MatchTier, Priority } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { getSkillIndex } from "../skills/index.js";
import { getMatchConfig } from "../settings/index.js";
import { assignOnce, type AllocPair } from "./assign.js";
import { matchRequirement } from "./engine.js";
import { activeQuarterId } from "../quarters/context.js";
import { ACTIVE_RGS_STATUSES, loadPool, toRequirementInput } from "./service.js";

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

export async function planAllocation(opts: { minTier?: MatchTier } = {}): Promise<AllocationPlan> {
  const minTier = opts.minTier ?? "PARTIAL";
  const allowed: MatchTier[] = minTier === "EXACT" ? ["EXACT"] : minTier === "STRONG" ? ["EXACT", "STRONG"] : ["EXACT", "STRONG", "PARTIAL"];
  const quarterId = activeQuarterId();
  const [cfg, index, pool] = await Promise.all([getMatchConfig(), getSkillIndex(), loadPool(true, quarterId)]);
  const reqs = await prisma.requirement.findMany({
    where: { status: { in: [...ACTIVE_RGS_STATUSES] }, ...(quarterId ? { quarterId } : {}) },
    include: { skills: true, pipeline: { where: { stage: "SELECTED" } } },
    orderBy: [{ priority: "asc" }, { startDate: "asc" }],
  });
  const byProfile = new Map(pool.map((p) => [p.id, p]));
  // Anyone already moving on an RGS stays there. The plan only uses people who are still free.
  const engaged = new Set(pool.filter((p) => p.engagements.length > 0).map((p) => p.id));

  const pairs: AllocPair[] = [];
  const contention = new Map<string, number>();
  const slots = new Map<string, number>();
  const hadCandidates = new Set<string>();
  for (const r of reqs) {
    const open = r.pipeline.length ? 0 : 1;
    slots.set(r.id, open);
    if (!open) continue;
    const outcomes = matchRequirement(toRequirementInput(r, index), pool, index, cfg, 100_000).filter(
      (o) => allowed.includes(o.tier) && !engaged.has(o.profileId),
    );
    if (outcomes.length) hadCandidates.add(r.id);
    for (const o of outcomes) {
      contention.set(o.profileId, (contention.get(o.profileId) ?? 0) + 1);
      pairs.push({ requirementId: r.id, priority: r.priority, profileId: o.profileId, score: o.score, tier: o.tier });
    }
  }
  const picks = assignOnce(pairs, slots);

  const assignments: AllocationPlan["assignments"] = reqs
    .map((r) => {
      const open = r.pipeline.length ? 0 : 1;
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
    })
    .filter((a) => a.openSlots > 0);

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
      people: pool.length,
    },
  };
}
