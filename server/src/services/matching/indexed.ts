import type { SkillIndex } from "../skills/normalizer.js";
import {
  effectiveSkills, matchComparator, scoreLocation, scoreProfile, scoreSkill, skillBand,
  type MatchConfig, type MatchOutcome, type ProfileInput, type RequirementInput, type ScoredProfile,
} from "./engine.js";

type Ask = RequirementInput["skills"][number];
type Credit = ReturnType<typeof scoreSkill>;
const missing: Credit = { kind: "missing", credit: 0 };

export type IndexedResult = {
  counts: Record<MatchOutcome["tier"], number>;
  top: MatchOutcome[];
  evaluated: number;
};

/** A superset of EVERY path to nonzero credit in scoreSkill. Never cap or intersect
 * skill postings: a partial hold can meet the configured coverage threshold. */
function possibleSkillIds(id: string, index: SkillIndex, byBase: Map<string, string[]>) {
  const ids = new Set([id, ...index.descendants(id), ...index.ancestors(id)]);
  for (const related of index.related.get(id)?.keys() ?? []) ids.add(related);
  const base = skillBand(index.name(id)).base;
  if (base) for (const other of byBase.get(base) ?? []) ids.add(other);
  return ids;
}

function groupSkillBands(ids: Iterable<string>, index: SkillIndex) {
  const byBase = new Map<string, string[]>();
  for (const id of ids) {
    const base = skillBand(index.name(id)).base;
    const group = byBase.get(base);
    if (group) group.push(id);
    else byBase.set(base, [id]);
  }
  return byBase;
}

// Enumerate in original pool order. Stable ranking depends on this for complete ties.
function* positions(bits: Uint32Array) {
  for (let word = 0; word < bits.length; word++) {
    for (let v = bits[word]; v; v &= v - 1) {
      yield word * 32 + 31 - Math.clz32(v & -v);
    }
  }
}

/** Shared definition of who could earn credit, for scoring and change detection. */
export class CandidateIndex {
  private readonly postings = new Map<string, number[]>();
  private readonly bands: Map<string, string[]>;

  constructor(private readonly pool: ProfileInput[], private readonly index: SkillIndex) {
    pool.forEach((p, pos) => {
      for (const id of p.skills.keys()) {
        const list = this.postings.get(id);
        if (list) list.push(pos);
        else this.postings.set(id, [pos]);
      }
    });
    this.bands = groupSkillBands(this.postings.keys(), index);
  }

  forSkills(ids: string[]) {
    const possible = new Uint32Array(Math.ceil(this.pool.length / 32));
    for (const ask of ids) {
      for (const id of possibleSkillIds(ask, this.index, this.bands)) {
        for (const i of this.postings.get(id) ?? []) possible[i >>> 5] |= 1 << (i & 31);
      }
    }
    return positions(possible);
  }
}

/** One instance per immutable job/worker. Never shares credits across SOPs or quarters. */
export class IndexedMatcher {
  private readonly candidates: CandidateIndex;
  private readonly compare: ReturnType<typeof matchComparator>;
  private readonly credits = new Map<string, Map<number, Credit>>();
  private cachedEntries = 0;
  private readonly placeIds = new Map<ProfileInput, string>();

  constructor(
    private readonly pool: ProfileInput[],
    private readonly index: SkillIndex,
    private readonly cfg: MatchConfig,
    private readonly now: Date,
  ) {
    this.compare = matchComparator(new Map(pool.map((p) => [p.id, p])));
    this.candidates = new CandidateIndex(pool, index);
    for (const p of pool) this.placeIds.set(p, JSON.stringify([p.location, p.country]));
  }

  private creditTable(s: Ask) {
    const key = JSON.stringify([s.skillId, s.minProficiency]);
    const cached = this.credits.get(key);
    if (cached) return cached;
    const table = new Map<number, Credit>();
    for (const i of this.candidates.forSkills([s.skillId])) {
      const p = this.pool[i];
      const credit = scoreSkill(s.skillId, s.minProficiency, p.skills, this.index, this.cfg.sop?.minProficiency);
      if (credit.kind !== "missing") table.set(i, credit);
    }
    // Bound retained objects, even if a broad taxonomy touches every profile.
    while (this.credits.size && (this.cachedEntries + table.size > 150_000 || this.credits.size >= 4096)) {
      const oldest = this.credits.keys().next().value!;
      this.cachedEntries -= this.credits.get(oldest)!.size;
      this.credits.delete(oldest);
    }
    this.credits.set(key, table);
    this.cachedEntries += table.size;
    return table;
  }

  match(req: RequirementInput, limit: number): IndexedResult {
    const counts = { EXACT: 0, STRONG: 0, PARTIAL: 0, STRETCH: 0 };
    const { mandatory, desired } = effectiveSkills(req);
    if (!mandatory.length) return { counts, top: [], evaluated: 0 };
    const tables = new Map<Ask, Map<number, Credit>>();
    const totals = new Float64Array(this.pool.length);
    const candidates = new Uint32Array(Math.ceil(this.pool.length / 32));
    // Accumulate exact credits in the scorer's original order, without rounding.
    // Even zero-overlap people must be evaluated when the minimum is zero.
    if (this.cfg.minMandatoryCoverage === 0) candidates.fill(0xffffffff);
    for (const ask of mandatory) {
      const table = this.creditTable(ask);
      tables.set(ask, table);
      for (const [i, credit] of table) {
        if (this.cfg.sop?.mandatoryDirectOnly && (credit.kind === "parent" || credit.kind === "related")) continue;
        candidates[i >>> 5] |= 1 << (i & 31);
        totals[i] += credit.credit;
      }
    }
    const places = new Map<string, ReturnType<typeof scoreLocation>>();
    let current = 0;
    const prepared = {
      mandatory, desired,
      skill: (s: Ask) => {
        // Desired competencies are irrelevant if nobody clears mandatory coverage.
        if (!tables.has(s)) tables.set(s, this.creditTable(s));
        return tables.get(s)!.get(current) ?? missing;
      },
      location: (p: ProfileInput) => {
        const place = this.placeIds.get(p)!;
        if (!places.has(place)) places.set(place, scoreLocation(p.location, p.country, req.location, req.country, req.workMode));
        return places.get(place)!;
      },
    };
    const best: ScoredProfile[] = [];
    let evaluated = 0;
    for (const i of positions(candidates)) {
      if (i >= this.pool.length || totals[i] / mandatory.length < this.cfg.minMandatoryCoverage) continue;
      evaluated++;
      current = i;
      const scored = scoreProfile(req, this.pool[i], this.index, this.cfg, this.now, prepared);
      if (!scored) continue;
      counts[scored.tier]++;
      if (limit <= 0 || (best.length === limit && this.compare(scored, best[limit - 1]) >= 0)) continue;
      // Upper bound inserts after equal keys, preserving stable sort semantics.
      let lo = 0, hi = best.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        if (this.compare(scored, best[mid]) < 0) hi = mid;
        else lo = mid + 1;
      }
      best.splice(lo, 0, scored);
      if (best.length > limit) best.pop();
    }
    return { counts, top: best.map((m) => m.explain()), evaluated };
  }
}
