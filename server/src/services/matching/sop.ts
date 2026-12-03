/**
 * Matching criteria an RMG team sets itself, either on the settings page or by
 * uploading an SOP. Only these fields change who is eligible. The score model
 * stays deterministic.
 */

export type SopRules = {
  /** flexible scores location. same_country drops a cross-border move. same_city keeps only the RGS city (remote still passes). */
  location: "flexible" | "same_country" | "same_city";
  grade: "flexible" | "within_bands" | "exact";
  gradeBands: 1 | 2;
  experience: "flexible" | "in_band" | "tolerance";
  /** Years outside the RGS band still accepted when experience is "tolerance". */
  experienceYears: number;
  /** Parent and related skills do not count toward a mandatory skill. A narrower skill still does. */
  mandatoryDirectOnly: boolean;
  /** Null keeps the engine's own proficiency factor. 1–5 means a skill below that level is not held. */
  minProficiency: number | null;
  /** standard uses the allocated toggle. bench_releasing drops allocated. bench_only keeps bench. */
  pool: "standard" | "bench_releasing" | "bench_only";
};

export type SopDocument = {
  fileName: string;
  uploadedAt: string;
  excerpt: string;
  rulesRead: string[];
  notApplied: string[];
};

export const DEFAULT_SOP: SopRules = {
  location: "flexible",
  grade: "flexible",
  gradeBands: 1,
  experience: "flexible",
  experienceYears: 1,
  mandatoryDirectOnly: false,
  minProficiency: null,
  pool: "standard",
};

export type SopTouch = {
  location?: boolean;
  grade?: boolean;
  experience?: boolean;
  mandatoryDirectOnly?: boolean;
  minProficiency?: boolean;
  pool?: boolean;
  includeAllocated?: boolean;
};

export type SopRead = {
  rules: SopRules;
  rulesRead: string[];
  notApplied: string[];
  recognized: number;
  /** Set only when the SOP explicitly allows allocated people. */
  includeAllocated?: boolean;
  touched: SopTouch;
};

const WORD_NUM: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5 };

function num(raw: string | undefined): number | null {
  if (!raw) return null;
  const t = raw.toLowerCase();
  if (WORD_NUM[t] != null) return WORD_NUM[t];
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function sentences(text: string): string[] {
  return text
    .replace(/\r/g, "\n")
    .split(/\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[\s\-*•\d.)]+/, "").replace(/\s+/g, " ").trim())
    .filter((s) => s.length > 2);
}

function locationOf(t: string): SopRules["location"] | null {
  if (/\b(any location|location is flexible|relocation is allowed|relocation allowed|open to relocation)\b/.test(t)) return "flexible";
  if (/\b(same city|city must match|must be in the same city|based in the (?:rgs |requirement )?city|only (?:people|resources|associates) (?:in|from) the (?:same )?city)\b/.test(t)) return "same_city";
  if (/\blocation must match\b/.test(t) && !/country/.test(t)) return "same_city";
  if (/\b(same country|within the same country|country must match|no cross[-\s]?border)\b/.test(t)) return "same_country";
  if (/\b(do not|don't|must not|cannot|only)\b/.test(t) && /\b(another|other|different) country\b/.test(t)) return "same_country";
  return null;
}

function gradeOf(t: string): { grade: SopRules["grade"]; gradeBands?: 1 | 2 } | null {
  if (/\b(grade is flexible|any grade)\b/.test(t)) return { grade: "flexible" };
  if (/\b(exact grade|grade must match|same grade only|only the (?:requested|rgs) grade|grade should match exactly)\b/.test(t)) return { grade: "exact" };
  const m =
    t.match(/\b(?:within|up to|plus or minus|±)\s*(one|two|1|2)\s*(?:grade\s*)?bands?\b/) ||
    t.match(/\b(one|two|1|2)\s*grades?\s*(?:above or below|up or down|either side)\b/) ||
    t.match(/±\s*(1|2)\s*grades?\b/);
  if (m) {
    const n = num(m[1]);
    if (n === 1 || n === 2) return { grade: "within_bands", gradeBands: n };
  }
  if (/\b(one grade (?:above|below|higher|lower)|adjacent grade)\b/.test(t)) return { grade: "within_bands", gradeBands: 1 };
  return null;
}

function experienceOf(t: string): { experience: SopRules["experience"]; experienceYears?: number } | null {
  if (/\bexperience is flexible\b/.test(t)) return { experience: "flexible" };
  const tol =
    t.match(/(?:tolerance of|±|plus or minus|up to)\s*(one|two|three|four|five|\d+)\s*years?\b/) ||
    t.match(/\b(one|two|three|four|five|\d+)\s*years?\s*(?:outside|either side of) the (?:band|range)\b/);
  if (tol && /year|tolerance|±|outside|either side/.test(t) && /experience|band|range|tolerance/.test(t)) {
    const n = num(tol[1]);
    if (n != null && n >= 0 && n <= 5) return { experience: "tolerance", experienceYears: n };
  }
  if (/\b(experience must (?:be |fall )?(?:within|inside|in) the (?:band|range)|must meet the experience|experience band is mandatory|experience must match)\b/.test(t)) {
    return { experience: "in_band" };
  }
  return null;
}

function skillsOf(t: string): boolean | null {
  if (/\b(related|adjacent|transferable|broader|parent) skills? (?:are |is )?(?:acceptable|allowed|ok|fine)\b/.test(t)) return false;
  if (/\b((?:mandatory|primary) (?:skill|competency|skills|competencies) must (?:be held|match)|no related skills?|do not (?:accept|count) (?:related|parent|broader)|direct match only|must hold the (?:skill|competency) itself)\b/.test(t)) {
    return true;
  }
  return null;
}

function profOf(t: string): number | null {
  const words: Record<string, number> = { basic: 1, beginner: 1, intermediate: 3, advanced: 4, expert: 5 };
  const band = t.match(/\be\s*([1-5])\s*(?:or above|and above|\+|and higher)\b/);
  if (band && /proficienc|competenc|skill level|minimum|at least/.test(t)) return Number(band[1]);
  const m = t.match(/(?:min(?:imum)?|at least|or above|and above|not below|proficiency(?: of| at)?)\s*(?:proficiency|level|band|competency)?\s*(?:e\s*)?([1-5]|basic|beginner|intermediate|advanced|expert)\b/);
  if (!m) return null;
  if (!/proficienc|competenc|skill|level|minimum|at least|e\s*[1-5]/.test(t)) return null;
  const raw = m[1];
  if (words[raw]) return words[raw];
  const n = Number(raw);
  return n >= 1 && n <= 5 ? n : null;
}

function poolOf(t: string): { pool: SopRules["pool"]; includeAllocated?: boolean } | null {
  if (/\b(include allocated|allocated (?:people|resources|associates) (?:may|can) be (?:proposed|mapped|considered))\b/.test(t)) {
    return { pool: "standard", includeAllocated: true };
  }
  if (/\b(bench only|only (?:the )?bench|only unallocated|only available (?:people|resources|associates)|only people on (?:the )?bench)\b/.test(t)) {
    return { pool: "bench_only", includeAllocated: false };
  }
  if (/\b(do not (?:propose|map|include|consider) allocated|exclude allocated|no allocated)\b/.test(t)) {
    return { pool: "bench_releasing", includeAllocated: false };
  }
  if (/\b(bench and releasing|include releasing|releasing (?:is|are) allowed)\b/.test(t)) {
    return { pool: "bench_releasing", includeAllocated: false };
  }
  return null;
}

export function sopSummary(rules: SopRules, includeAllocated?: boolean): string[] {
  const lines: string[] = [];
  if (rules.location === "same_city") lines.push("Only people in the same city as the RGS. A remote role stays open.");
  if (rules.location === "same_country") lines.push("Only people in the same country as the RGS. Another city in that country still counts.");
  if (rules.grade === "exact") lines.push("Grade must be the grade on the RGS.");
  if (rules.grade === "within_bands") lines.push(`Grade may be up to ${rules.gradeBands} band${rules.gradeBands > 1 ? "s" : ""} above or below the RGS.`);
  if (rules.experience === "in_band") lines.push("Experience must overlap the band on the RGS.");
  if (rules.experience === "tolerance") lines.push(`Experience may sit up to ${rules.experienceYears} year${rules.experienceYears === 1 ? "" : "s"} outside the band.`);
  if (rules.mandatoryDirectOnly) lines.push("A mandatory skill counts only when the person holds that skill or a narrower one.");
  if (rules.minProficiency) lines.push(`A skill counts only at proficiency E${rules.minProficiency} or above.`);
  if (rules.pool === "bench_only") lines.push("Only people on the bench.");
  if (rules.pool === "bench_releasing") lines.push("Bench and releasing people. Allocated people are left out.");
  if (includeAllocated) lines.push("Allocated people may be mapped.");
  if (!lines.length) lines.push("Standard matching. Scores apply, and nobody is removed by an extra rule.");
  return lines;
}

function effectCount(rules: SopRules, includeAllocated: boolean | undefined, touched: SopTouch) {
  let n = 0;
  if (touched.location && rules.location !== "flexible") n += 1;
  if (touched.grade && rules.grade !== "flexible") n += 1;
  if (touched.experience && rules.experience !== "flexible") n += 1;
  if (touched.mandatoryDirectOnly && rules.mandatoryDirectOnly) n += 1;
  if (touched.minProficiency && rules.minProficiency != null) n += 1;
  if (touched.pool && rules.pool !== "standard") n += 1;
  if (touched.includeAllocated && includeAllocated === true && rules.pool === "standard") n += 1;
  return n;
}

/** Read matching criteria out of SOP text. A later sentence overrides an earlier one. */
export function parseSop(text: string): SopRead {
  const rules: SopRules = { ...DEFAULT_SOP };
  const touched: SopTouch = {};
  let includeAllocated: boolean | undefined;
  const notApplied: string[] = [];

  for (const sentence of sentences(text)) {
    const t = sentence.toLowerCase();
    let hit = false;
    const location = locationOf(t);
    if (location) {
      rules.location = location;
      touched.location = true;
      hit = true;
    }
    const grade = gradeOf(t);
    if (grade) {
      rules.grade = grade.grade;
      if (grade.gradeBands) rules.gradeBands = grade.gradeBands;
      touched.grade = true;
      hit = true;
    }
    const experience = experienceOf(t);
    if (experience) {
      rules.experience = experience.experience;
      if (experience.experienceYears != null) rules.experienceYears = experience.experienceYears;
      touched.experience = true;
      hit = true;
    }
    const direct = skillsOf(t);
    if (direct != null) {
      rules.mandatoryDirectOnly = direct;
      touched.mandatoryDirectOnly = true;
      hit = true;
    }
    const prof = profOf(t);
    if (prof != null) {
      rules.minProficiency = prof;
      touched.minProficiency = true;
      hit = true;
    }
    const pool = poolOf(t);
    if (pool) {
      rules.pool = pool.pool;
      touched.pool = true;
      if (pool.includeAllocated != null) {
        includeAllocated = pool.includeAllocated;
        touched.includeAllocated = true;
      }
      hit = true;
    }
    if (!hit && /\b(must|shall|should|only|do not|don't|cannot|required|not allowed)\b/.test(t) && sentence.length <= 240 && notApplied.length < 12) {
      notApplied.push(sentence);
    }
  }

  const recognized = effectCount(rules, includeAllocated, touched);
  return {
    rules,
    rulesRead: sopSummary(rules, includeAllocated === true ? true : undefined),
    notApplied,
    recognized,
    includeAllocated: includeAllocated === true ? true : undefined,
    touched,
  };
}
