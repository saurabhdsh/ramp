import { Prisma, type AvailabilityStatus, type MatchTier } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../lib/logger.js";
import { env } from "../../config/env.js";
import { columnValue, sheetRecord } from "../ask/columns.js";
import { getSkillIndex } from "../skills/index.js";
import type { SkillIndex } from "../skills/normalizer.js";
import { getMatchConfig } from "../settings/index.js";
import { activeQuarterId } from "../quarters/context.js";
import {
  countryForStaffing,
  matchProfile,
  matchRequirement,
  tallyExclusions,
  rankMatches,
  withoutPracticeSkill,
  type MatchConfig,
  type MatchOutcome,
  type ProfileInput,
  type RequirementInput,
} from "./engine.js";
import {
  applyIntelligenceToRequirementInput,
  explainMatchAgainstIntelligence,
  type RequirementIntelligence,
} from "../intelligence/index.js";

export const ACTIVE_RGS_STATUSES = ["OPEN", "SOURCING", "PROPOSED"] as const;

/** Locked was stored as Open. Keep it out of the active demand list. */
export function excludeSheetLocked(): Prisma.RequirementWhereInput {
  return {
    NOT: {
      OR: ["lock", "Lock", "LOCK"].map((part) => ({
        raw: { path: ["Requirement Status"], string_contains: part },
      })),
    },
  };
}

const poolCache = new Map<string, { at: number; profiles: ProfileInput[] }>();
const POOL_TTL_MS = 60_000;

export function invalidatePool() {
  poolCache.clear();
}

export async function loadPool(force = false, quarterId = activeQuarterId()): Promise<ProfileInput[]> {
  const key = quarterId ?? "";
  const cached = poolCache.get(key);
  if (!force && cached && Date.now() - cached.at < POOL_TTL_MS) return cached.profiles;
  const rows = await prisma.profile.findMany({
    where: { isActive: true, ...(quarterId ? { quarterId } : {}) },
    include: {
      skills: true,
      pipeline: {
        where: { stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] } },
        include: { requirement: { select: { rgsId: true, status: true } } },
      },
    },
  });
  const profiles: ProfileInput[] = rows.map((r) => ({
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
    skills: new Map(
      r.skills.map((s) => [
        s.skillId,
        {
          proficiency: s.proficiency,
          years: s.years,
          isPrimary: s.isPrimary,
          proficiencyCode: (s as { proficiencyCode?: string | null }).proficiencyCode ?? null,
          proficiencyFramework: (s as { proficiencyFramework?: string | null }).proficiencyFramework ?? null,
          experienceOperator: (s as { experienceOperator?: string | null }).experienceOperator ?? null,
          originalName: (s as { originalName?: string | null }).originalName ?? null,
          sourceColumn: (s as { sourceColumn?: string | null }).sourceColumn ?? null,
        },
      ]),
    ),
    engagements: r.pipeline
      .filter((e) => e.requirement.status !== "CANCELLED" && e.requirement.status !== "FULFILLED")
      .map((e) => ({ requirementId: e.requirementId, rgsId: e.requirement.rgsId, stage: e.stage })),
  }));
  poolCache.set(key, { at: Date.now(), profiles });
  return profiles;
}

type ReqWithSkills = Prisma.RequirementGetPayload<{ include: { skills: true } }> & {
  intelligence?: Prisma.JsonValue | null;
};

function practiceSkillIds(raw: unknown, index: SkillIndex): string[] {
  const record = sheetRecord(raw);
  const primary = columnValue(record, "Primary Competency Proficiency Details") || columnValue(record, "Primary Competency");
  const ids: string[] = [];
  for (const token of index.split(primary)) {
    const id = index.resolve(token.token);
    if (id && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

function intelOf(r: ReqWithSkills): RequirementIntelligence | null {
  if (!r.intelligence || typeof r.intelligence !== "object") return null;
  return r.intelligence as unknown as RequirementIntelligence;
}

export function toRequirementInput(r: ReqWithSkills, index?: SkillIndex): RequirementInput {
  const skills = r.skills.map((s) => ({ skillId: s.skillId, importance: s.importance, minProficiency: s.minProficiency }));
  const base: RequirementInput = {
    id: r.id,
    rgsId: r.rgsId,
    title: r.title,
    location: r.location,
    country: r.country,
    workMode: r.workMode,
    minExperience: r.minExperience,
    maxExperience: r.maxExperience,
    grade: r.grade,
    startDate: r.startDate,
    skills: index ? withoutPracticeSkill(skills, practiceSkillIds(r.raw, index)) : skills,
  };
  return applyIntelligenceToRequirementInput(base, intelOf(r));
}

const FULL_POOL = 100_000;

function tally(outcomes: { tier: MatchTier }[]) {
  const counts = { EXACT: 0, STRONG: 0, PARTIAL: 0, STRETCH: 0 };
  for (const o of outcomes) counts[o.tier] += 1;
  return counts;
}

export async function liveMatch(requirementId: string, overrides: Partial<MatchConfig> = {}, limit = env.MATCH_TOP_N, statuses?: AvailabilityStatus[]) {
  const req = await prisma.requirement.findUnique({ where: { id: requirementId }, include: { skills: true } });
  if (!req) return null;
  const base = await getMatchConfig();
  const cfg: MatchConfig = { ...base, ...overrides, weights: { ...base.weights, ...(overrides.weights ?? {}) } };
  const [pool, index] = await Promise.all([loadPool(false, req.quarterId), getSkillIndex()]);
  const allowed = statuses?.length ? new Set(statuses) : null;
  const eligible = allowed ? pool.filter((person) => allowed.has(person.status)) : pool;
  const reqInput = toRequirementInput(req, index);
  const all = matchRequirement(reqInput, eligible, index, cfg, FULL_POOL);
  const counts = tally(all);
  const mappable = counts.EXACT + counts.STRONG + counts.PARTIAL;
  const intel = intelOf(req);
  const poolById = new Map(eligible.map((p) => [p.id, p]));
  const outcomes = all.slice(0, limit).map((o) => {
    const p = poolById.get(o.profileId);
    const fit = explainMatchAgainstIntelligence(
      o,
      intel,
      p
        ? { designation: p.designation, totalExperience: p.totalExperience, location: p.location, status: p.status }
        : { designation: null, totalExperience: null, location: null, status: "BENCH" },
    );
    return { ...o, fit };
  });
  const blockers =
    mappable === 0 ? tallyExclusions(reqInput, eligible, index, cfg) : ([] as { reason: string; count: number }[]);
  return {
    requirement: req,
    outcomes,
    counts,
    mappable,
    config: cfg,
    poolSize: pool.length,
    eligibleSize: eligible.length,
    blockers,
    staffingContext: intel?.interpretation.staffingContext ?? req.staffingContext ?? null,
  };
}

/** Recompute and persist the top-N for active requirements. Called after every import. */
/** Bumped by cancelRematch() so long-running rematch loops exit promptly. */
let rematchGeneration = 0;

export class RematchCancelledError extends Error {
  constructor() {
    super("Rematch cancelled");
    this.name = "RematchCancelledError";
  }
}

/** Stop any in-flight rematch (background import matching or manual rematch). */
export function cancelRematch() {
  rematchGeneration += 1;
}

export function isRematchCancelled(generation: number) {
  return generation !== rematchGeneration;
}

export async function rematch(
  requirementIds?: string[],
  quarterId = activeQuarterId(),
  onProgress?: (p: { done: number; total: number }) => void | Promise<void>,
) {
  const generation = rematchGeneration;
  const t0 = Date.now();
  const cfg = await getMatchConfig();
  const [pool, index] = await Promise.all([loadPool(true, quarterId), getSkillIndex(true)]);
  if (isRematchCancelled(generation)) throw new RematchCancelledError();
  const reqs = await prisma.requirement.findMany({
    where: {
      ...(requirementIds?.length ? { id: { in: requirementIds } } : { status: { in: [...ACTIVE_RGS_STATUSES] } }),
      ...(quarterId ? { quarterId } : {}),
    },
    include: { skills: true },
  });
  let written = 0;
  const total = reqs.length;
  // Progress for UI: less chatty on huge books so we do not fight the rematch for pool slots.
  const progressEvery = onProgress ? (total > 1000 ? 25 : total > 200 ? 10 : 1) : total > 200 ? 10 : total > 50 ? 5 : 1;
  for (let i = 0; i < reqs.length; i++) {
    if (isRematchCancelled(generation)) throw new RematchCancelledError();
    const r = reqs[i];
    const country = countryForStaffing(r.workMode, r.location, r.country);
    const countryChanged = Boolean(country && country !== r.country);
    if (countryChanged) r.country = country;
    const all = matchRequirement(toRequirementInput(r, index), pool, index, cfg, FULL_POOL);
    const counts = tally(all);
    const top = all.slice(0, env.MATCH_TOP_N);
    await persistRequirementMatches(
      r.id,
      {
        ...(countryChanged ? { country } : {}),
        poolExact: counts.EXACT,
        poolStrong: counts.STRONG,
        poolPartial: counts.PARTIAL,
      },
      top,
    );
    written += top.length;
    const done = i + 1;
    if (done === total || done % progressEvery === 0) {
      try {
        await onProgress?.({ done, total });
      } catch {
        /* ignore */
      }
    }
  }
  logger.info("rematch complete", { requirements: reqs.length, written, ms: Date.now() - t0 });
  return { requirements: reqs.length, matches: written, ms: Date.now() - t0 };
}

function leanBreakdown(o: MatchOutcome): Prisma.InputJsonValue {
  return {
    matched: o.matched,
    partial: o.partial,
    gaps: o.gaps,
    flags: o.flags,
    score: o.score,
    tier: o.tier,
    mandatoryCoverage: o.mandatoryCoverage,
  };
}

async function persistRequirementMatches(
  requirementId: string,
  counts: {
    country?: string | null;
    poolExact: number;
    poolStrong: number;
    poolPartial: number;
  },
  top: MatchOutcome[],
) {
  const maxAttempts = 6;
  let lastErr: unknown;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      await prisma.$transaction(
        async (tx) => {
          await tx.requirement.update({
            where: { id: requirementId },
            data: {
              ...(counts.country !== undefined ? { country: counts.country } : {}),
              poolExact: counts.poolExact,
              poolStrong: counts.poolStrong,
              poolPartial: counts.poolPartial,
            },
          });
          await tx.matchResult.deleteMany({ where: { requirementId } });
          if (top.length) {
            await tx.matchResult.createMany({
              data: top.map((o, rank) => ({
                requirementId,
                profileId: o.profileId,
                score: o.score,
                tier: o.tier,
                rank: rank + 1,
                breakdown: leanBreakdown(o),
              })),
            });
          }
        },
        { maxWait: 60_000, timeout: 120_000 },
      );
      return;
    } catch (err) {
      lastErr = err;
      const msg = err instanceof Error ? err.message : String(err);
      const retryable = /Unable to start a transaction|Timed out fetching|connection pool|P2024|timeout/i.test(msg);
      if (!retryable || attempt === maxAttempts) break;
      await new Promise((r) => setTimeout(r, Math.min(8_000, 200 * attempt * attempt)));
    }
  }
  throw lastErr;
}

/** Reverse match: which active RGS does this profile fit best? */
export async function matchesForProfile(profileId: string, limit = 10) {
  const owner = await prisma.profile.findUnique({ where: { id: profileId }, select: { quarterId: true } });
  const [pool, index, cfg] = await Promise.all([loadPool(false, owner?.quarterId ?? null), getSkillIndex(), getMatchConfig()]);
  const profile = pool.find((p) => p.id === profileId);
  if (!profile) return [];
  const reqs = await prisma.requirement.findMany({
    where: { status: { in: [...ACTIVE_RGS_STATUSES] }, ...(owner?.quarterId ? { quarterId: owner.quarterId } : {}) },
    include: { skills: true },
  });
  const results: { requirement: (typeof reqs)[number]; outcome: MatchOutcome }[] = [];
  for (const r of reqs) {
    const o = matchProfile(toRequirementInput(r, index), profile, index, { ...cfg, includeAllocated: true, includeStretch: false });
    if (o) results.push({ requirement: r, outcome: o });
  }
  const tierRank: Record<MatchTier, number> = { EXACT: 0, STRONG: 1, PARTIAL: 2, STRETCH: 3 };
  results.sort((a, b) => tierRank[a.outcome.tier] - tierRank[b.outcome.tier] || b.outcome.score - a.outcome.score);
  return results.slice(0, limit);
}

export { rankMatches };
