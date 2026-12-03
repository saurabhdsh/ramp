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

export type MatchWeights = {
  mandatory: number;
  desired: number;
  experience: number;
  grade: number;
  location: number;
  availability: number;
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
};

export const DEFAULT_CONFIG: MatchConfig = {
  weights: { mandatory: 45, desired: 10, experience: 15, grade: 10, location: 10, availability: 10 },
  thresholds: { exact: 80, strong: 68, partial: 50 },
  minMandatoryCoverage: 0.5,
  gradeLadder: ["Y", "C1", "C2", "C3A", "C3B", "C4", "C5", "CXO"],
  releaseWindowDays: 30,
  includeAllocated: false,
  includeStretch: false,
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

export type ProfileSkillInput = { proficiency: number; years: number | null; isPrimary: boolean };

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
  proficiency?: number;
  years?: number | null;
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

function proficiencyFactor(p: number | undefined, min: number | null) {
  const prof = p ?? 3;
  if (min) return prof >= min ? 1 : clamp(1 - (min - prof) * 0.2, 0.4, 1);
  return prof >= 3 ? 1 : prof === 2 ? 0.85 : 0.7;
}

export function scoreSkill(
  reqSkillId: string,
  minProficiency: number | null,
  profileSkills: Map<string, ProfileSkillInput>,
  index: SkillIndex,
): { kind: SkillMatchKind; credit: number; via?: string; proficiency?: number; years?: number | null } {
  const direct = profileSkills.get(reqSkillId);
  if (direct) {
    return { kind: "exact", credit: proficiencyFactor(direct.proficiency, minProficiency), proficiency: direct.proficiency, years: direct.years };
  }
  let best: { kind: SkillMatchKind; credit: number; via?: string; proficiency?: number; years?: number | null } = { kind: "missing", credit: 0 };
  const consider = (kind: SkillMatchKind, credit: number, viaId: string) => {
    if (credit > best.credit) {
      const ps = profileSkills.get(viaId);
      best = { kind, credit, via: index.name(viaId), proficiency: ps?.proficiency, years: ps?.years };
    }
  };
  // profile has a specialisation of the required skill (needs AWS, has AWS Lambda)
  for (const d of index.descendants(reqSkillId)) {
    const ps = profileSkills.get(d);
    if (ps) consider("specialization", 0.9 * proficiencyFactor(ps.proficiency, minProficiency), d);
  }
  // profile has the broader skill (needs Spring Boot, has Spring Framework / Java)
  index.ancestors(reqSkillId).forEach((a, depth) => {
    const ps = profileSkills.get(a);
    if (ps) consider("parent", (depth === 0 ? 0.6 : 0.4) * proficiencyFactor(ps.proficiency, null), a);
  });
  // adjacent / transferable skill (needs React, has Angular)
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
): { score: number; detail: string } | null {
  if (min === null && max === null) return null;
  if (exp === null) return { score: 0.5, detail: "Experience not on profile" };
  const lo = exp;
  const hi = expHigh != null && expHigh > exp ? expHigh : exp;
  const reqLo = min ?? 0;
  const reqHi = max ?? Number.POSITIVE_INFINITY;
  if (hi >= reqLo && lo <= reqHi) {
    if (hi === lo) return { score: 1, detail: max === null ? `${exp} yrs meets ${min}+ yrs` : `${exp} yrs within ${min ?? 0}–${max} yrs` };
    return { score: 1, detail: `${lo}–${hi} yrs overlaps ${min ?? 0}${max === null ? "+" : `–${max}`} yrs` };
  }
  if (hi < reqLo) {
    const short = reqLo - hi;
    return { score: clamp(1 - short * 0.25), detail: `${round(short)} yr below the ${reqLo} yr minimum` };
  }
  const over = lo - (max as number);
  return { score: clamp(1 - over * 0.08, 0.5), detail: `${round(over)} yr above range (overqualified)` };
}

export function scoreGrade(profileGrade: string | null, reqGrade: string | null, ladder: string[]): { score: number; detail: string } | null {
  if (!reqGrade) return null;
  const reqs = reqGrade
    .split(/[/,|]|\bor\b|\s-\s/i)
    .map((g) => g.trim().toUpperCase())
    .filter(Boolean);
  if (!profileGrade) return { score: 0.5, detail: "Grade not on profile" };
  const pg = profileGrade.trim().toUpperCase();
  if (reqs.includes(pg)) return { score: 1, detail: `Grade ${pg} matches` };
  const L = ladder.map((g) => g.toUpperCase());
  const pi = L.indexOf(pg);
  const dists = reqs.map((r) => L.indexOf(r)).filter((i) => i >= 0 && pi >= 0).map((i) => pi - i);
  if (!dists.length) return { score: 0.3, detail: `Grade ${pg} vs ${reqGrade}` };
  const d = dists.reduce((a, b) => (Math.abs(b) < Math.abs(a) ? b : a));
  const abs = Math.abs(d);
  const score = abs === 1 ? 0.6 : abs === 2 ? 0.25 : 0;
  return { score, detail: `Grade ${pg} is ${abs} band${abs > 1 ? "s" : ""} ${d > 0 ? "above" : "below"} ${reqGrade}` };
}

export function normaliseCities(text: string | null): { cities: string[]; any: boolean; countries: string[] } {
  if (!text) return { cities: [], any: true, countries: [] };
  const s = ` ${text.toLowerCase()} `;
  const any = /\b(any|anywhere|remote|pan india|all locations|flexible|wfh|work from home)\b/.test(s);
  const cities: string[] = [];
  for (const [alias, city] of Object.entries(CITY_ALIASES)) {
    if (new RegExp(`(^|[^a-z])${alias.replace(/ /g, "\\s+")}([^a-z]|$)`).test(s) && !cities.includes(city)) cities.push(city);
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
  if (prof.cities.some((c) => req.cities.includes(c))) return { score: 1, detail: `Based in ${prof.cities[0]}` };
  if (req.any) return { score: 0.9, detail: `Based in ${profileLoc}; role open to any location` };
  const cluster = METRO_CLUSTERS.find((cl) => cl.some((c) => req.cities.includes(c)) && cl.some((c) => prof.cities.includes(c)));
  if (cluster) return { score: 0.8, detail: `${profileLoc} is in the same metro cluster` };
  const pc = prof.countries[0] ?? profileCountry ?? null;
  if (pc && req.countries.includes(pc)) return { score: 0.55, detail: `Relocation within ${pc} (${profileLoc} → ${reqLoc})` };
  return { score: 0.2, detail: `Cross-border move (${profileLoc} → ${reqLoc ?? reqCountry})` };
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

export function matchProfile(req: RequirementInput, p: ProfileInput, index: SkillIndex, cfg: MatchConfig, now = new Date()): MatchOutcome | null {
  if (!p.isActive) return null;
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
  let mand = req.skills.filter((s) => s.importance === "MANDATORY");
  let des = req.skills.filter((s) => s.importance === "DESIRED");
  if (!mand.length && des.length) {
    mand = des;
    des = [];
  }
  const evidence: SkillEvidence[] = [];
  const evalSet = (set: typeof mand) =>
    set.map((s) => {
      const r = scoreSkill(s.skillId, s.minProficiency, p.skills, index);
      evidence.push({ skillId: s.skillId, name: index.name(s.skillId), importance: s.importance, ...r });
      return r.credit;
    });
  const mandCredits = evalSet(mand);
  const desCredits = evalSet(des);
  const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
  const mandatoryCoverage = mand.length ? avg(mandCredits) : 0;
  if (mand.length && mandatoryCoverage < cfg.minMandatoryCoverage) return null;
  if (!mand.length) return null; // nothing to match on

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
  if (exp) components.push({ key: "experience", label: "Experience", score: exp.score, weight: W.experience, detail: exp.detail });
  const grade = scoreGrade(p.grade, req.grade, cfg.gradeLadder);
  if (grade) components.push({ key: "grade", label: "Grade", score: grade.score, weight: W.grade, detail: grade.detail });
  const loc = scoreLocation(p.location, p.country, req.location, req.country, req.workMode);
  if (loc) components.push({ key: "location", label: "Location", score: loc.score, weight: W.location, detail: loc.detail });
  components.push({ key: "availability", label: "Availability", score: avail.score, weight: W.availability, detail: avail.detail });

  const wsum = components.reduce((a, c) => a + c.weight, 0) || 1;
  const score = round((components.reduce((a, c) => a + c.score * c.weight, 0) / wsum) * 100);

  const matched = evidence.filter((e) => e.kind === "exact" || e.kind === "specialization").map((e) => e.name);
  const partial = evidence.filter((e) => e.kind === "parent" || e.kind === "related").map((e) => `${e.name} (via ${e.via})`);
  const gaps = evidence.filter((e) => e.kind === "missing").map((e) => e.name);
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

  return {
    profileId: p.id,
    score,
    tier,
    mandatoryCoverage: round(mandatoryCoverage, 3),
    components: components.map((c) => ({ ...c, score: round(c.score, 3) })),
    skills: evidence,
    matched,
    partial,
    gaps,
    flags,
  };
}

const TIER_ORDER: Record<MatchTier, number> = { EXACT: 0, STRONG: 1, PARTIAL: 2, STRETCH: 3 };
const STATUS_ORDER: Record<AvailabilityStatus, number> = { BENCH: 0, RELEASING: 1, ALLOCATED: 2, NOTICE: 3, UNAVAILABLE: 4 };

/** Rank: tier → score → mandatory coverage → bench first → experience closeness. */
export function rankMatches(outcomes: MatchOutcome[], profiles: Map<string, ProfileInput>): MatchOutcome[] {
  return outcomes.sort((a, b) => {
    if (TIER_ORDER[a.tier] !== TIER_ORDER[b.tier]) return TIER_ORDER[a.tier] - TIER_ORDER[b.tier];
    if (b.score !== a.score) return b.score - a.score;
    if (b.mandatoryCoverage !== a.mandatoryCoverage) return b.mandatoryCoverage - a.mandatoryCoverage;
    const pa = profiles.get(a.profileId);
    const pb = profiles.get(b.profileId);
    return (STATUS_ORDER[pa?.status ?? "BENCH"] ?? 9) - (STATUS_ORDER[pb?.status ?? "BENCH"] ?? 9);
  });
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
