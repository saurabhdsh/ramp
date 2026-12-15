/**
 * Deterministic competency name normalization shared by Talent Pool and Open RGS.
 * Aliases are representative patterns — Skill taxonomy remains the system of record for resolution.
 */

const PRACTICE_PREFIX =
  /^(digital|hitech|hi[\s-]?tech|bfs|bfsi|insurance|retail|telecom|manufacturing|healthcare|life sciences|cbo|enterprise|cloud|data|analytics|cyber|security|quality|testing|devops)\s*:\s*/i;

/** Pre-resolution display/canonical hints — SkillIndex aliases still win at resolve time. */
const CANONICAL_HINTS: Record<string, string> = {
  gcp: "Google Cloud Platform",
  "google cloud": "Google Cloud Platform",
  "google cloud platform": "Google Cloud Platform",
  "gen ai": "Generative AI",
  genai: "Generative AI",
  "generative ai": "Generative AI",
  aws: "AWS",
  "amazon web services": "AWS",
  "aws cloud computing": "AWS",
  "amazon web service cloud computing": "AWS",
  "amazon web service(aws) cloud computing": "AWS",
  databricks: "Databricks",
  kafka: "Kafka",
  "artificial intelligence": "Artificial Intelligence",
  "artificial intelligence(ai)": "Artificial Intelligence",
  ai: "Artificial Intelligence",
  "core java": "Core Java",
  "core .net technologies": "Core .NET Technologies",
  "salesforce cpq & clm": "Salesforce CPQ & CLM",
  "salesforce cpq and clm": "Salesforce CPQ & CLM",
};

/** Names that must not be split on `/` or `-`. */
export const PROTECTED_COMPETENCY_PATTERNS = [
  /erp\s*\/\s*crm\s+testing/i,
  /sql\s+server\s+\d+/i,
  /personal\s+lines[\s-]+property\s+and\s+casualty/i,
  /cyber\s+security\s*-/i,
  /cue\s*-/i,
  /cpq\s*&\s*clm/i,
];

export function stripPracticePrefix(name: string): string {
  let s = name.trim();
  // Repeat once in case of nested "Digital : HiTech : X"
  for (let i = 0; i < 2; i++) {
    const next = s.replace(PRACTICE_PREFIX, "").trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

/**
 * Prefer a parenthetical acronym when it looks like a tech code AND trailing context remains.
 * "Amazon Web Service(AWS) Cloud Computing" → "AWS Cloud Computing"
 * "SQL Server 2012 Integration Services (SSIS)" → keep full product name (acronym is only a short label)
 * "Artificial Intelligence(AI)" → "Artificial Intelligence"
 */
export function preferAcronymForm(name: string): string {
  const m = /^(.+?)\(([A-Za-z][A-Za-z0-9+./-]{1,12})\)(.*)$/.exec(name.trim());
  if (!m) return name.trim();
  const before = m[1].trim();
  const acronym = m[2].trim();
  const after = m[3].trim();
  // Trailing "(ACRONYM)" with no following text → preserve the full product/competency name
  if (!after) return before || name.trim();
  if (acronym.length >= 2 && acronym.length <= 8 && /[A-Z]/.test(acronym)) {
    return [acronym, after].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
  }
  return name.trim();
}

export function applyCanonicalHint(name: string): string {
  const key = name
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/[_\s]+/g, " ")
    .replace(/\s*-\s*/g, " ")
    .trim();
  return CANONICAL_HINTS[key] ?? name;
}

export function normalizeCompetencyName(original: string): string {
  let s = original.trim().replace(/\s+/g, " ");
  s = stripPracticePrefix(s);
  s = preferAcronymForm(s);
  s = s.replace(/\s+/g, " ").replace(/^[-•*·\s]+|[-•*·\s.]+$/g, "").trim();
  s = applyCanonicalHint(s);
  return s;
}

export function isProtectedCompetencyName(name: string): boolean {
  return PROTECTED_COMPETENCY_PATTERNS.some((re) => re.test(name));
}
