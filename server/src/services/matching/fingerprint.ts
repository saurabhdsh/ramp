import { createHash } from "node:crypto";
import type { SkillIndex } from "../skills/normalizer.js";
import { effectiveSkills, type MatchConfig, type ProfileInput, type RequirementInput } from "./engine.js";
import { CandidateIndex } from "./indexed.js";

const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");

/** Bump when a scoring rule or the persisted explanation format changes. */
const VERSION = 1;

/**
 * Hash the complete, ordered profiles behind each held skill, not just the top N.
 * A new, edited or removed person then invalidates all RGS they could affect,
 * including those where they were previously below the cut. No employee data
 * or credit tables need to be retained between runs.
 */
export function fingerprintFor(
  pool: ProfileInput[], index: SkillIndex, cfg: MatchConfig, now: Date, limit: number,
) {
  const policy = digest([VERSION, limit, cfg, [...index.meta], [...index.related].map(([id, rel]) => [id, [...rel]])]);
  const candidates = new CandidateIndex(pool, index);
  const engaged = new Set<string>();
  const hashes = pool.map((p) => {
    for (const e of p.engagements) engaged.add(e.requirementId);
    // scoreAvailability uses ceil(days late) relative to max(now,startDate).
    // Past releases have constant scores; future releases change at day boundaries.
    const days = p.availableFrom ? Math.max(0, Math.ceil((+p.availableFrom - +now) / 86_400_000)) : 0;
    return digest([p.id, p.grade, p.totalExperience, p.experienceMax, p.location, p.country,
      p.status, p.availableFrom, days, p.isActive, [...p.skills], p.engagements]);
  });
  const all = cfg.minMandatoryCoverage === 0 ? digest(hashes) : null;
  const dependencies = new Map<string, string>();
  function supply(ids: string[]) {
    const key = JSON.stringify(ids);
    if (!dependencies.has(key)) {
      // The relative order of candidates breaks ties. An unrelated removal
      // that shifts all their absolute positions should not invalidate the RGS.
      const group = createHash("sha256");
      for (const pos of candidates.forSkills(ids)) group.update(hashes[pos]);
      dependencies.set(key, group.digest("hex"));
    }
    return dependencies.get(key)!;
  }
  return (req: RequirementInput) => {
    const { mandatory } = effectiveSkills(req);
    const people = all ?? supply(mandatory.map((s) => s.skillId));
    // The scorer excludes engagements on this RGS. All other engagement flags
    // are identical for duplicate asks, so only engaged RGS need a separate key.
    return digest([policy, people, engaged.has(req.id) ? req.id : null, req.skills,
      req.minExperience, req.maxExperience, req.grade, req.location, req.country, req.workMode,
      req.startDate && req.startDate > now ? req.startDate : null]);
  };
}
