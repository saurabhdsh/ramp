/**
 * Each person is used once. A P1 seat is filled before a P2, and an exact fit is taken before a strong one.
 * Greedy on that order is the right assignment: a higher-urgency pair is never given up for a lower one.
 */
import type { MatchTier, Priority } from "../../generated/prisma/client.js";

const PRI_RANK: Record<Priority, number> = { P1: 0, P2: 1, P3: 2 };
const TIER_RANK: Record<MatchTier, number> = { EXACT: 0, STRONG: 1, PARTIAL: 2, STRETCH: 3 };

export type AllocPair = {
  requirementId: string;
  priority: Priority;
  profileId: string;
  score: number;
  tier: MatchTier;
};

export function assignOnce(pairs: AllocPair[], slots: Map<string, number>): Map<string, AllocPair[]> {
  const ordered = [...pairs].sort(
    (a, b) => PRI_RANK[a.priority] - PRI_RANK[b.priority] || TIER_RANK[a.tier] - TIER_RANK[b.tier] || b.score - a.score,
  );
  const taken = new Set<string>();
  const left = new Map(slots);
  const picks = new Map<string, AllocPair[]>();
  for (const p of ordered) {
    if (taken.has(p.profileId)) continue;
    if ((left.get(p.requirementId) ?? 0) <= 0) continue;
    taken.add(p.profileId);
    left.set(p.requirementId, (left.get(p.requirementId) ?? 0) - 1);
    const list = picks.get(p.requirementId) ?? [];
    list.push(p);
    picks.set(p.requirementId, list);
  }
  return picks;
}
