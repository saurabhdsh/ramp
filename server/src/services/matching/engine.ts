/**
 * RAMP matching engine — deterministic, explainable, pure.
 *
 * score = Σ wᵢ·cᵢ / Σ wᵢ over the components the requirement actually specifies.
 * Components: mandatory skills, desired skills, experience, grade, location, availability.
 * Every number in the output can be traced back to a rule in this file; the LLM never
 * decides who matches — it only explains and converses over what this engine returned.
 */
import type { AvailabilityStatus, MatchTier, PipelineStage, SkillImportance } from "../../generated/prisma/client.js";
import type { SkillIndex } from "../skills/normalizer.js";
import { CITY_ALIASES, CITY_COUNTRY, METRO_CLUSTERS } from "../skills/taxonomy.js";
import { DEFAULT_SOP, type SopDocument, type SopRules } from "./sop.js";

export type MatchWeights = {
  mandatory: number;
  desired: number;
  experience: number;
  grade: number;
  location: number;
  availability: number;
};

/** Looser policy used only for RGS that have zero Exact/Strong/Partial under the main rules. */
export type NoFitRecovery = {
  enabled: boolean;
  sop: SopRules;
  minMandatoryCoverage: number;
  includeAllocated: boolean;
  includeStretch: boolean;
};

export type MatchConfig = {
  weights: MatchWeights;
  thresholds: { exact: number; strong: number; partial: number };
  /** profiles below this mandatory coverage (0..1) are not returned at all */
  minMandatoryCoverage: number;
  gradeLadder: string[];
  /** look-ahead for RELEASING / ALLOCATED profiles relative to the RGS start date */
  releaseWindowDays: number;
  includeAllocated: boolean;
  includeStretch: boolean;
  /** Extra eligibility from Matching settings or an uploaded SOP. Defaults remove nobody. */
  sop: SopRules;
  sopDocument: SopDocument | null;
  /** Separate criteria for recovering RGS with no staffable fit — does not change the main rematch. */
  noFitRecovery: NoFitRecovery;
};

export const DEFAULT_NO_FIT_RECOVERY: NoFitRecovery = {
  enabled: true,
  sop: {
    location: "flexible",
    grade: "flexible",
    gradeBands: 2,
    experience: "tolerance",
    experienceYears: 2,
    mandatoryDirectOnly: false,
    minProficiency: null,
    pool: "standard",
  },
  minMandatoryCoverage: 0.35,
  includeAllocated: true,
  includeStretch: true,
};

export const DEFAULT_CONFIG: MatchConfig = {
  weights: { mandatory: 45, desired: 10, experience: 15, grade: 10, location: 10, availability: 10 },
  thresholds: { exact: 80, strong: 68, partial: 50 },
  minMandatoryCoverage: 0.5,
  gradeLadder: ["Y", "C1", "C2", "C3A", "C3B", "C4", "C5", "CXO"],
  releaseWindowDays: 30,
  includeAllocated: false,
  includeStretch: false,
  sop: DEFAULT_SOP,
  sopDocument: null,
  noFitRecovery: DEFAULT_NO_FIT_RECOVERY,
};

export type RequirementInput = {
  id: string;
  rgsId: string;
  title: string;
  location: string | null;
  country: string | null;
  workMode: string | null;
  minExperience: number | null;
  maxExperience: number | null;
  grade: string | null;
  startDate: Date | null;
  skills: { skillId: string; importance: SkillImportance; minProficiency: number | null }[];
};

export type ProfileSkillInput = {
  proficiency: number | null;
  years: number | null;
  isPrimary: boolean;
  proficiencyCode?: string | null;
  proficiencyFramework?: string | null;
  experienceOperator?: string | null;
  originalName?: string | null;
  sourceColumn?: string | null;
};

export type ProfileInput = {
  id: string;
  employeeId: string;
  name: string;
  grade: string | null;
  designation: string | null;
  totalExperience: number | null;
  /** Upper end of a sheet band ("8-10 Yrs"). Null when experience is a single figure. */
  experienceMax: number | null;
  location: string | null;
  country: string | null;
  status: AvailabilityStatus;
  availableFrom: Date | null;
  isActive: boolean;
  skills: Map<string, ProfileSkillInput>;
  engagements: { requirementId: string; rgsId: string; stage: PipelineStage }[];
};

export type SkillMatchKind = "exact" | "specialization" | "parent" | "related" | "missing";

export type SkillEvidence = {
  skillId: string;
  name: string;
  importance: SkillImportance;
  kind: SkillMatchKind;
  credit: number;
  via?: string;
  proficiency?: number | null;
  years?: number | null;
  proficiencyCode?: string | null;
  isPrimary?: boolean;
  proficiencyEval?: string;
};

export type Component = { key: keyof MatchWeights; label: string; score: number; weight: number; detail: string };

export type MatchOutcome = {
  profileId: string;
  score: number;
  tier: MatchTier;
  mandatoryCoverage: number;
  components: Component[];
  skills: SkillEvidence[];
  matched: string[];
  partial: string[];
  gaps: string[];
  flags: string[];
};

const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const clamp = (n: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, n));
const DAY = 86_400_000;

// ── Skills ──────────────────────────────────────────────────────────────────

function proficiencyFactor(p: number | null | undefined, min: number | null) {
  // Missing proficiency → verification credit, never invent a mid-band default
  if (p == null) return min != null ? 0.55 : 0.7;
  if (min != null) {
    if (p >= min) return 1;
    const gap = min - p;
    return clamp(1 - gap * 0.25, 0.25, 1);
  }
  // E0 is a real (lowest) band — do not treat as "unknown mid"
  if (p === 0) return 0.45;
  return p >= 3 ? 1 : p === 2 ? 0.85 : 0.7;
}

/** "Veeva CRM E2" is Veeva CRM at band 2. The band may live on the skill name or on the stored proficiency. */
export function skillBand(name: string): { base: string; level: number | null } {
  const key = name.toLowerCase().replace(/[^a-z0-9+.]+/g, " ").replace(/\s+/g, " ").trim();
  const band = /\be\s*([0-5])\b/.exec(key);
  const base = key.replace(/\be\s*[0-5]\b/g, " ").replace(/\s+/g, " ").trim();
  return { base, level: band ? Number(band[1]) : null };
}

function heldBand(name: string, proficiency: number | null | undefined): number | null {
  const named = skillBand(name).level;
  if (named != null) return named;
  if (proficiency == null) return null;
  const stored = Math.round(proficiency);
  return stored >= 0 && stored <= 5 ? stored : null;
}

export function scoreSkill(
  reqSkillId: string,
  minProficiency: number | null,
  profileSkills: Map<string, ProfileSkillInput>,
  index: SkillIndex,
  floor: number | null = null,
): { kind: SkillMatchKind; credit: number; via?: string; proficiency?: number | null; years?: number | null; proficiencyCode?: string | null; isPrimary?: boolean } {
  const meetsFloor = (level: number | null | undefined) => !floor || (level != null && level >= floor);
  const direct = profileSkills.get(reqSkillId);
  const directLevel = direct ? heldBand(index.name(reqSkillId), direct.proficiency) : null;
  if (direct && meetsFloor(directLevel)) {
    // Primary vs secondary is a ranking preference only — not an eligibility / credit penalty
    return {
      kind: "exact",
      credit: proficiencyFactor(directLevel ?? direct.proficiency, minProficiency),
      proficiency: direct.proficiency,
      years: direct.years,
      proficiencyCode: direct.proficiencyCode,
      isPrimary: direct.isPrimary,
    };
  }
  let best: {
    kind: SkillMatchKind;
    credit: number;
    via?: string;
    proficiency?: number | null;
    years?: number | null;
    proficiencyCode?: string | null;
    isPrimary?: boolean;
  } = { kind: "missing", credit: 0 };
  const consider = (kind: SkillMatchKind, credit: number, viaId: string) => {
    if (credit > best.credit) {
      const ps = profileSkills.get(viaId);
      best = {
        kind,
        credit,
        via: index.name(viaId),
        proficiency: ps?.proficiency,
        years: ps?.years,
        proficiencyCode: ps?.proficiencyCode,
        isPrimary: ps?.isPrimary,
      };
    }
  };
  const asked = skillBand(index.name(reqSkillId));
  const requiredLevel = minProficiency ?? asked.level;
  if (asked.base) {
    for (const [id, ps] of profileSkills) {
      if (id === reqSkillId) continue;
      const held = skillBand(index.name(id));
      if (held.base !== asked.base) continue;
      const level = heldBand(index.name(id), ps.proficiency);
      if (requiredLevel != null && (level == null || level < requiredLevel)) continue;
      if (!meetsFloor(level)) continue;
      consider("exact", proficiencyFactor(level, requiredLevel), id);
    }
  }
  // profile has a specialisation of the required skill (needs AWS, has AWS Lambda)
  for (const d of index.descendants(reqSkillId)) {
    const ps = profileSkills.get(d);
    const level = ps ? heldBand(index.name(d), ps.proficiency) : null;
    if (ps && meetsFloor(level)) consider("specialization", 0.9 * proficiencyFactor(level ?? ps.proficiency, minProficiency), d);
  }
  // A proficiency floor is a bar on the required skill. A broader or related skill does not clear it.
  if (floor) return { ...best, credit: round(best.credit, 3) };
  // Related / parent skills must NOT satisfy mandatory exact eligibility — only ranking credit when no floor.
  index.ancestors(reqSkillId).forEach((a, depth) => {
    const ps = profileSkills.get(a);
    if (ps) consider("parent", (depth === 0 ? 0.6 : 0.4) * proficiencyFactor(ps.proficiency, null), a);
  });
  for (const [rel, w] of index.related.get(reqSkillId) ?? []) {
    const ps = profileSkills.get(rel);
    if (ps) consider("related", w * proficiencyFactor(ps.proficiency, null), rel);
  }
  return { ...best, credit: round(best.credit, 3) };
}

// ── Experience / grade / location / availability ───────────────────────────

/**
 * A point estimate uses `exp`. A talent-pool band ("8-10 Yrs") also passes `expHigh`.
 * The band can be mapped when it overlaps the requirement; otherwise the gap is
 * measured from the nearest edge of the band.
 */
export function scoreExperience(
  exp: number | null,
  min: number | null,
  max: number | null,
  expHigh: number | null = null,
): { score: number; detail: string; outside: number | null } | null {
  if (min === null && max === null) return null;
  if (exp === null) return { score: 0.5, detail: "Experience not on profile", outside: null };
  const lo = exp;
  const hi = expHigh != null && expHigh > exp ? expHigh : exp;
  const reqLo = min ?? 0;
  const reqHi = max ?? Number.POSITIVE_INFINITY;
  if (hi >= reqLo && lo <= reqHi) {
    if (hi === lo) return { score: 1, detail: max === null ? `${exp} yrs meets ${min}+ yrs` : `${exp} yrs within ${min ?? 0}–${max} yrs`, outside: 0 };
    return { score: 1, detail: `${lo}–${hi} yrs overlaps ${min ?? 0}${max === null ? "+" : `–${max}`} yrs`, outside: 0 };
  }
  if (hi < reqLo) {
    const short = reqLo - hi;
    return { score: clamp(1 - short * 0.25), detail: `${round(short)} yr below the ${reqLo} yr minimum`, outside: round(short) };
  }
  const over = lo - (max as number);
  return { score: clamp(1 - over * 0.08, 0.5), detail: `${round(over)} yr above range (overqualified)`, outside: round(over) };
}

export function scoreGrade(profileGrade: string | null, reqGrade: string | null, ladder: string[]): { score: number; detail: string; bands: number | null } | null {
  if (!reqGrade) return null;
  const reqs = reqGrade
    .split(/[/,|]|\bor\b|\s-\s/i)
    .map((g) => g.trim().toUpperCase())
    .filter(Boolean);
  if (!profileGrade) return { score: 0.5, detail: "Grade not on profile", bands: null };
  const pg = profileGrade.trim().toUpperCase();
  if (reqs.includes(pg)) return { score: 1, detail: `Grade ${pg} matches`, bands: 0 };
  const L = ladder.map((g) => g.toUpperCase());
  const pi = L.indexOf(pg);
  const dists = reqs.map((r) => L.indexOf(r)).filter((i) => i >= 0 && pi >= 0).map((i) => pi - i);
  if (!dists.length) return { score: 0.3, detail: `Grade ${pg} vs ${reqGrade}`, bands: null };
  const d = dists.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
  const abs = Math.abs(d);
  const score = abs === 1 ? 0.6 : abs === 2 ? 0.25 : 0;
  return { score, detail: `Grade ${pg} is ${abs} band${abs > 1 ? "s" : ""} ${d > 0 ? "above" : "below"} ${reqGrade}`, bands: abs };
}

const cityPatterns = Object.entries(CITY_ALIASES).map(([alias, city]) => ({
  pattern: new RegExp(`(^|[^a-z])${alias.replace(/ /g, "\\s+")}([^a-z]|$)`),
  city,
}));

export function normaliseCities(text: string | null): { cities: string[]; any: boolean; countries: string[] } {
  if (!text) return { cities: [], any: true, countries: [] };
  const s = ` ${text.toLowerCase()} `;
  const any = /\b(any|anywhere|remote|pan india|all locations|flexible|wfh|work from home)\b/.test(s);
  const cities: string[] = [];
  for (const { pattern, city } of cityPatterns) {
    if (pattern.test(s) && !cities.includes(city)) cities.push(city);
  }
  const countries = [...new Set(cities.map((c) => CITY_COUNTRY[c]).filter(Boolean))];
  // A named city already fixes the country. "Chennai, United States" is an offshore
  // branch for a US customer, so the person must be matchable in India, not the US.
  if (!countries.length) {
    for (const c of ["india", "usa", "uk", "canada", "netherlands", "australia", "singapore"]) {
      if (s.includes(c) || (c === "usa" && /\b(us|united states)\b/.test(s)) || (c === "uk" && /united kingdom/.test(s))) {
        const proper = c === "usa" || c === "uk" ? c.toUpperCase() : c.charAt(0).toUpperCase() + c.slice(1);
        if (!countries.includes(proper)) countries.push(proper);
      }
    }
  }
  return { cities, any, countries };
}

/** Country the associate will actually sit in. Offshore follows the branch city, not the customer country. */
export function countryForStaffing(workMode: string | null, location: string | null, sheetCountry: string | null): string | null {
  const onsite = /\bonsite\b/i.test(workMode ?? "") && !/offshore/i.test(workMode ?? "");
  const fromPlace = normaliseCities(location).countries[0] ?? null;
  if (onsite) return sheetCountry || fromPlace;
  return fromPlace || sheetCountry;
}

export function scoreLocation(
  profileLoc: string | null,
  profileCountry: string | null,
  reqLoc: string | null,
  reqCountry: string | null,
  workMode: string | null,
): { score: number; detail: string } | null {
  if (!reqLoc && !reqCountry) return null;
  if (workMode && /remote|wfh|work from home/i.test(workMode)) return { score: 1, detail: "Remote role" };
  const req = normaliseCities([reqLoc, reqCountry].filter(Boolean).join(", "));
  if (req.any && !req.cities.length) return { score: 1, detail: "Any location" };
  const prof = normaliseCities([profileLoc, profileCountry].filter(Boolean).join(", "));
  if (!profileLoc) return { score: 0.5, detail: "Location not on profile" };
  const hit = prof.cities.find((c) => req.cities.includes(c));
  if (hit) {
    const multi = req.cities.length > 1;
    return {
      score: 1,
      detail: multi ? `Based in ${hit} (one of ${req.cities.join(" · ")})` : `Based in ${hit}`,
    };
  }
  if (req.any) return { score: 0.9, detail: `Based in ${profileLoc}; role open to any location` };
  const cluster = METRO_CLUSTERS.find((cl) => cl.some((c) => req.cities.includes(c)) && cl.some((c) => prof.cities.includes(c)));
  if (cluster) return { score: 0.8, detail: `${profileLoc} is in the same metro cluster` };
  const pc = prof.countries[0] ?? profileCountry ?? null;
  const reqPlaces = req.cities.length ? req.cities.join(" · ") : reqLoc;
  if (pc && req.countries.includes(pc)) return { score: 0.55, detail: `Relocation within ${pc} (${profileLoc} → ${reqPlaces})` };
  return { score: 0.2, detail: `Cross-border move (${profileLoc} → ${reqPlaces ?? reqCountry})` };
}

export function scoreAvailability(
  status: AvailabilityStatus,
  availableFrom: Date | null,
  start: Date,
  cfg: Pick<MatchConfig, "releaseWindowDays" | "includeAllocated">,
): { score: number; detail: string; exclude?: string } {
  const daysLate = availableFrom ? Math.ceil((availableFrom.getTime() - start.getTime()) / DAY) : 0;
  switch (status) {
    case "BENCH":
      return { score: 1, detail: "On bench — deployable now" };
    case "RELEASING":
    case "NOTICE": {
      if (status === "NOTICE") return { score: 0.1, detail: "Serving notice", exclude: "Serving notice period" };
      if (!availableFrom || daysLate <= 0) return { score: 1, detail: "Releases before start date" };
      if (daysLate > cfg.releaseWindowDays * 2) return { score: 0.2, detail: `Releases ${daysLate} days after start`, exclude: "Releases too late" };
      return { score: clamp(1 - daysLate / (cfg.releaseWindowDays * 2), 0.3), detail: `Releases ${daysLate} days after start date` };
    }
    case "ALLOCATED": {
      if (availableFrom && daysLate <= cfg.releaseWindowDays) {
        return { score: daysLate <= 0 ? 0.8 : 0.55, detail: `Allocated; rolls off ${daysLate <= 0 ? "before start" : `${daysLate} days after start`}` };
      }
      if (cfg.includeAllocated) return { score: 0.15, detail: "Currently allocated" };
      return { score: 0, detail: "Currently allocated", exclude: "Allocated with no roll-off in window" };
    }
    default:
      return { score: 0, detail: "Unavailable", exclude: "Unavailable" };
  }
}

// ── Orchestration ───────────────────────────────────────────────────────────

export function effectiveSkills(req: RequirementInput) {
  const mandatory = req.skills.filter((s) => s.importance === "MANDATORY");
  const desired = req.skills.filter((s) => s.importance === "DESIRED");
  return mandatory.length ? { mandatory, desired } : { mandatory: desired, desired: [] };
}

/** Optional per-RGS lookup tables. Both paths use the same scoring and tier rules. */
export type PreparedScoring = ReturnType<typeof effectiveSkills> & {
  skill: (s: RequirementInput["skills"][number], p: ProfileInput) => ReturnType<typeof scoreSkill>;
  location: (p: ProfileInput) => ReturnType<typeof scoreLocation>;
};

export function matchProfile(
  req: RequirementInput, p: ProfileInput, index: SkillIndex, cfg: MatchConfig, now = new Date(),
): MatchOutcome | null {
  return scoreProfile(req, p, index, cfg, now)?.explain() ?? null;
}

export type ScoredProfile = Pick<MatchOutcome, "profileId" | "score" | "tier" | "mandatoryCoverage" | "skills"> & {
  explain: () => MatchOutcome;
};

export function scoreProfile(
  req: RequirementInput, p: ProfileInput, index: SkillIndex, cfg: MatchConfig, now: Date,
  prepared?: PreparedScoring,
): ScoredProfile | null {
  if (!p.isActive) return null;
  const sop = { ...DEFAULT_SOP, ...(cfg.sop ?? {}) };
  if (sop.pool === "bench_only" && p.status !== "BENCH") return null;
  if (sop.pool === "bench_releasing" && p.status !== "BENCH" && p.status !== "RELEASING") return null;
  const flags: string[] = [];

  // Engagements on other RGS
  const others = p.engagements.filter((e) => e.requirementId !== req.id);
  if (others.some((e) => e.stage === "SELECTED")) return null;
  const hot = others.filter((e) => e.stage === "PROPOSED" || e.stage === "INTERVIEW");
  const soft = others.filter((e) => e.stage === "SHORTLISTED");
  if (hot.length) flags.push(`Proposed for ${hot.map((e) => e.rgsId).join(", ")}`);
  else if (soft.length) flags.push(`Shortlisted for ${soft.map((e) => e.rgsId).join(", ")}`);

  const start = req.startDate && req.startDate > now ? req.startDate : now;
  const avail = scoreAvailability(p.status, p.availableFrom, start, cfg);
  if (avail.exclude && !(cfg.includeAllocated && p.status === "ALLOCATED")) return null;
  if (hot.length) avail.score *= 0.6;

  // Skills
  const { mandatory: mand, desired: des } = prepared ?? effectiveSkills(req);
  if (!mand.length) return null;
  const evidence: SkillEvidence[] = [];
  const evalSet = (set: typeof mand, strict: boolean) =>
    set.map((s) => {
      let r = prepared ? prepared.skill(s, p) : scoreSkill(s.skillId, s.minProficiency, p.skills, index, sop.minProficiency);
      if (strict && (r.kind === "parent" || r.kind === "related")) r = { ...r, kind: "missing", credit: 0 };
      const held = p.skills.get(s.skillId);
      evidence.push({
        skillId: s.skillId,
        name: index.name(s.skillId),
        importance: s.importance,
        ...r,
        isPrimary: r.isPrimary ?? held?.isPrimary,
        proficiencyCode: r.proficiencyCode ?? held?.proficiencyCode,
      });
      return r.credit;
    });
  const mandCredits = evalSet(mand, sop.mandatoryDirectOnly);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const mandatoryCoverage = avg(mandCredits);
  if (mandatoryCoverage < cfg.minMandatoryCoverage) return null;
  const desCredits = evalSet(des, false);

  const W = cfg.weights;
  const components: Component[] = [];
  const mExact = evidence.filter((e) => e.importance === "MANDATORY" && (e.kind === "exact" || e.kind === "specialization")).length;
  components.push({ key: "mandatory", label: "Mandatory skills", score: mandatoryCoverage, weight: W.mandatory, detail: `${mExact}/${mand.length} held directly` });
  if (des.length) {
    const d = avg(desCredits);
    const dHeld = evidence.filter((e) => e.importance === "DESIRED" && e.credit >= 0.85).length;
    components.push({ key: "desired", label: "Desired skills", score: d, weight: W.desired, detail: `${dHeld}/${des.length} held` });
  }
  const exp = scoreExperience(p.totalExperience, req.minExperience, req.maxExperience, p.experienceMax);
  if (exp && sop.experience === "in_band" && exp.outside !== 0) return null;
  if (exp && sop.experience === "tolerance" && (exp.outside == null || exp.outside > sop.experienceYears)) return null;
  const grade = scoreGrade(p.grade, req.grade, cfg.gradeLadder);
  if (grade && sop.grade === "exact" && grade.bands !== 0) return null;
  if (grade && sop.grade === "within_bands" && (grade.bands == null || grade.bands > sop.gradeBands)) return null;
  const loc = prepared ? prepared.location(p) : scoreLocation(p.location, p.country, req.location, req.country, req.workMode);
  if (loc && sop.location === "same_city" && loc.score < 1) return null;
  if (loc && sop.location === "same_country" && loc.score <= 0.2) return null;
  if (exp) components.push({ key: "experience", label: "Experience", score: exp.score, weight: W.experience, detail: exp.detail });
  if (grade) components.push({ key: "grade", label: "Grade", score: grade.score, weight: W.grade, detail: grade.detail });
  if (loc) components.push({ key: "location", label: "Location", score: loc.score, weight: W.location, detail: loc.detail });
  components.push({ key: "availability", label: "Availability", score: avail.score, weight: W.availability, detail: avail.detail });

  const wsum = components.reduce((a, c) => a + c.weight, 0) || 1;
  const score = round((components.reduce((a, c) => a + c.score * c.weight, 0) / wsum) * 100);

  const mandatoryAllDirect = evidence.filter((e) => e.importance === "MANDATORY").every((e) => (e.kind === "exact" || e.kind === "specialization") && e.credit >= 0.85);

  if (exp && exp.score < 0.75) flags.push(exp.detail);
  if (loc && loc.score < 0.6) flags.push(loc.detail);
  if (grade && grade.score < 0.6) flags.push(grade.detail);

  const T = cfg.thresholds;
  let tier: MatchTier;
  if (mandatoryAllDirect && score >= T.exact && (!exp || exp.score >= 0.75) && avail.score >= 0.75 && !hot.length) tier = "EXACT";
  else if (score >= T.strong && mandatoryCoverage >= 0.75) tier = "STRONG";
  else if (score >= T.partial) tier = "PARTIAL";
  else tier = "STRETCH";
  if (tier === "STRETCH" && !cfg.includeStretch) return null;

  const ranked = {
    profileId: p.id,
    score,
    tier,
    mandatoryCoverage: round(mandatoryCoverage, 3),
    skills: evidence,
  };
  return {
    ...ranked,
    explain: () => ({
      ...ranked,
      components: components.map((c) => ({ ...c, score: round(c.score, 3) })),
      matched: evidence.filter((e) => e.kind === "exact" || e.kind === "specialization").map((e) => e.name),
      partial: evidence.filter((e) => e.kind === "parent" || e.kind === "related").map((e) => `${e.name} (via ${e.via})`),
      gaps: evidence.filter((e) => e.kind === "missing").map((e) => e.name),
      flags,
    }),
  };
}

/**
 * A practice name such as Digital is not the skill the role asks for when a specific
 * skill is also mandatory. It stays on the requirement as desired context.
 */
export function withoutPracticeSkill<T extends { skillId: string; importance: "MANDATORY" | "DESIRED" }>(
  skills: T[],
  practiceSkillIds: string[],
): T[] {
  const practice = new Set(practiceSkillIds);
  const hasSpecific = skills.some((skill) => skill.importance === "MANDATORY" && !practice.has(skill.skillId));
  if (!practice.size || !hasSpecific) return skills;
  return skills.map((skill) =>
    skill.importance === "MANDATORY" && practice.has(skill.skillId) ? { ...skill, importance: "DESIRED" } : skill,
  );
}

const TIER_ORDER: Record<MatchTier, number> = { EXACT: 0, STRONG: 1, PARTIAL: 2, STRETCH: 3 };
const STATUS_ORDER: Record<AvailabilityStatus, number> = { BENCH: 0, RELEASING: 1, ALLOCATED: 2, NOTICE: 3, UNAVAILABLE: 4 };

/** Rank: tier → score → mandatory coverage → primary competency hits → bench first. */
export function matchComparator(profiles: Map<string, ProfileInput>) {
  type Ranked = Omit<ScoredProfile, "explain">;
  const primaryHits = (m: Ranked) => m.skills.filter((s) => s.importance === "MANDATORY" && s.kind === "exact" && s.isPrimary).length;
  return (a: Ranked, b: Ranked) => {
    if (TIER_ORDER[a.tier] !== TIER_ORDER[b.tier]) return TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
    if (b.score !== a.score) return b.score - a.score;
    if (b.mandatoryCoverage !== a.mandatoryCoverage) return b.mandatoryCoverage - a.mandatoryCoverage;
    const paHits = primaryHits(a);
    const pbHits = primaryHits(b);
    if (pbHits !== paHits) return pbHits - paHits;
    const pa = profiles.get(a.profileId);
    const pb = profiles.get(b.profileId);
    return (STATUS_ORDER[pa?.status ?? "BENCH"] ?? 9) - (STATUS_ORDER[pb?.status ?? "BENCH"] ?? 9);
  };
}

export function rankMatches(outcomes: MatchOutcome[], profiles: Map<string, ProfileInput>): MatchOutcome[] {
  return outcomes.sort(matchComparator(profiles));
}

export function matchRequirement(
  req: RequirementInput,
  profiles: ProfileInput[],
  index: SkillIndex,
  cfg: MatchConfig,
  limit = 50,
): MatchOutcome[] {
  const byId = new Map(profiles.map((p) => [p.id, p]));
  const out: MatchOutcome[] = [];
  for (const p of profiles) {
    const m = matchProfile(req, p, index, cfg);
    if (m) out.push(m);
  }
  return rankMatches(out, byId).slice(0, limit);
}

/**
 * Why people in the pool do not become Exact/Strong/Partial for this RGS.
 * Used on the requirement detail empty state — not a second scoring model.
 */
export function tallyExclusions(
  req: RequirementInput,
  profiles: ProfileInput[],
  index: SkillIndex,
  cfg: MatchConfig,
  now = new Date(),
): { reason: string; count: number }[] {
  const sop = { ...DEFAULT_SOP, ...(cfg.sop ?? {}) };
  const counts = new Map<string, number>();
  const bump = (reason: string) => counts.set(reason, (counts.get(reason) ?? 0) + 1);

  const { mandatory: mand } = effectiveSkills(req);
  if (!mand.length) {
    return [{ reason: "This RGS has no mandatory skills to match on", count: profiles.length }];
  }

  for (const p of profiles) {
    if (!p.isActive) {
      bump("Inactive in this quarter’s pool");
      continue;
    }
    if (sop.pool === "bench_only" && p.status !== "BENCH") {
      bump("Not on bench (pool rule)");
      continue;
    }
    if (sop.pool === "bench_releasing" && p.status !== "BENCH" && p.status !== "RELEASING") {
      bump("Not bench or releasing (pool rule)");
      continue;
    }
    const others = p.engagements.filter((e) => e.requirementId !== req.id);
    if (others.some((e) => e.stage === "SELECTED")) {
      bump("Already selected on another RGS");
      continue;
    }
    const start = req.startDate && req.startDate > now ? req.startDate : now;
    const avail = scoreAvailability(p.status, p.availableFrom, start, cfg);
    if (avail.exclude && !(cfg.includeAllocated && p.status === "ALLOCATED")) {
      bump(avail.exclude);
      continue;
    }

    const credits = mand.map((s) => {
      let r = scoreSkill(s.skillId, s.minProficiency, p.skills, index, sop.minProficiency);
      if (sop.mandatoryDirectOnly && (r.kind === "parent" || r.kind === "related")) r = { ...r, kind: "missing" as const, credit: 0 };
      return { name: index.name(s.skillId), credit: r.credit, kind: r.kind };
    });
    const mandatoryCoverage = credits.reduce((a, c) => a + c.credit, 0) / credits.length;
    if (mandatoryCoverage < cfg.minMandatoryCoverage) {
      const missing = credits.filter((c) => c.credit < 0.5).map((c) => c.name);
      if (missing.length) {
        const shown = missing.slice(0, 2).join(", ");
        bump(missing.length > 2 ? `Missing mandatory: ${shown} +${missing.length - 2} more` : `Missing mandatory: ${shown}`);
      } else {
        bump("Mandatory skill coverage too low");
      }
      continue;
    }

    const exp = scoreExperience(p.totalExperience, req.minExperience, req.maxExperience, p.experienceMax);
    if (exp && sop.experience === "in_band" && exp.outside !== 0) {
      bump("Experience outside the required band");
      continue;
    }
    if (exp && sop.experience === "tolerance" && (exp.outside == null || exp.outside > sop.experienceYears)) {
      bump("Experience outside allowed tolerance");
      continue;
    }
    const grade = scoreGrade(p.grade, req.grade, cfg.gradeLadder);
    if (grade && sop.grade === "exact" && grade.bands !== 0) {
      bump("Grade does not match exactly");
      continue;
    }
    if (grade && sop.grade === "within_bands" && (grade.bands == null || grade.bands > sop.gradeBands)) {
      bump("Grade outside allowed bands");
      continue;
    }
    const loc = scoreLocation(p.location, p.country, req.location, req.country, req.workMode);
    if (loc && sop.location === "same_city" && loc.score < 1) {
      bump("Not in the same city as the RGS");
      continue;
    }
    if (loc && sop.location === "same_country" && loc.score <= 0.2) {
      bump("Not in the same country as the RGS");
      continue;
    }

    // Hard gates passed; remaining gaps are score / stretch (already scored in liveMatch).
    bump(cfg.includeStretch ? "Below match thresholds" : "Only stretch fit or below Partial threshold");
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 6)
    .map(([reason, count]) => ({ reason, count }));
}
