/**
 * Ask RAMP intent model. A rule-based parser always runs.
 * Azure OpenAI refines the intent only when an admin has turned that switch on, and IDs are always re-checked against the database.
 */
import type { AvailabilityStatus } from "../../generated/prisma/client.js";
import type { SkillIndex } from "../skills/normalizer.js";
import { normaliseCities } from "../matching/engine.js";

export type IntentKind = "MATCH_RGS" | "RGS_STATUS" | "PROFILE_FIT" | "SEARCH_PROFILES" | "GAP_RGS" | "SKILL_SUPPLY" | "LIST_RGS" | "POOL" | "OVERVIEW";

export type Intent = {
  kind: IntentKind;
  idTokens: string[];
  rgsIds: string[];
  employeeIds: string[];
  skills: string[]; // skill ids
  location: string | null;
  minExperience: number | null;
  maxExperience: number | null;
  /** Competency-specific years (must bind to the named skill — never total experience leakage). */
  skillMinYears: number | null;
  /** Required E/L band when the user asked e.g. "Databricks E2". */
  minProficiency: number | null;
  grade: string | null;
  statuses: AvailabilityStatus[];
  exactOnly: boolean;
  limit: number;
  account: string | null;
  workMode: "offshore" | "onsite" | "remote" | null;
  rgsStatus: "OPEN" | "SOURCING" | "PROPOSED" | "ACTIVE" | null;
  availableOnly: boolean;
  primaryOnly: boolean;
  secondaryOk: boolean;
};

const ACCOUNT_STOP = new Set([
  "open", "rgs", "requirement", "requirements", "demand", "demands", "opening", "openings",
  "the", "a", "an", "all", "me", "us", "them", "offshore", "onsite", "remote",
  "skill", "skills", "people", "pool", "status", "proposed", "available",
  "breakup", "breakups", "break", "wise", "split", "distribution", "position", "positions",
]);

/** Customer named after from / for / account, e.g. "open requirements from Humana". */
export function extractAccountPhrase(q: string): string | null {
  const m = /\b(?:from|for|at|under|of|account|customer|client)\s+([A-Za-z][A-Za-z0-9&.\-]*(?:\s+[A-Za-z0-9&.\-]+){0,4})/i.exec(q);
  if (!m) return null;
  const cut = m[1].replace(/\s+(for|with|open|rgs|requirements?|demands?|openings?|has|have|in|on|and|that|which|breakups?|wise|split|distribution|positions?)\b.*$/i, "").trim();
  if (ACCOUNT_STOP.has(cut.split(/\s+/)[0]?.toLowerCase() ?? "")) return null;
  const words = cut.split(/\s+/).filter((w) => w && !ACCOUNT_STOP.has(w.toLowerCase()));
  const phrase = words.join(" ");
  if (phrase.length < 3 || ACCOUNT_STOP.has(phrase.toLowerCase())) return null;
  return phrase;
}

export function bestAccountName(phrase: string, names: string[]): string | null {
  const p = phrase.toLowerCase();
  const exact = names.find((n) => n.toLowerCase() === p);
  if (exact) return exact;
  const ranked = names
    .filter((n) => n.toLowerCase().includes(p))
    .sort((a, b) => {
      const as = a.toLowerCase().startsWith(p) ? 0 : 1;
      const bs = b.toLowerCase().startsWith(p) ? 0 : 1;
      return as - bs || a.length - b.length;
    });
  return ranked[0] ?? null;
}

/** "How many open RGS" means the whole active book, the same 733 as the overview, not only status Open. */
export function bareOpenRgsQuestion(q: string): boolean {
  const s = q.toLowerCase();
  if (!/\b(how many|number of|count)\b/.test(s)) return false;
  if (!/\b(rgs|requirements?)\b/.test(s)) return false;
  if (/\b(offshore|onsite|remote|proposed|progress|from|for|account|customer|client|skill|status)\b/.test(s)) return false;
  return true;
}

export function extractIdTokens(q: string): string[] {
  const out = new Set<string>();
  for (const m of q.matchAll(/\b([A-Z]{0,6}[-_]?\d{4,12}(?:[-_][A-Z0-9]+)?)\b/gi)) out.add(m[1]);
  return [...out];
}

function idKey(value: string): string {
  return value.toLowerCase().replace(/\.0$/, "").replace(/^rgs[-_]?/, "");
}

/** Stored requirement key for a number the user typed. A Request Id wins over the Requirement Id. */
export function matchRgsTokens(tokens: string[], rows: { rgsId: string; requestId: string }[]): string[] {
  const wanted = new Set(tokens.flatMap((token) => [token.toLowerCase(), idKey(token)]).filter(Boolean));
  const same = (value: string) => Boolean(value) && (wanted.has(value.toLowerCase()) || wanted.has(idKey(value)));
  const byRequest = rows.filter((row) => same(row.requestId));
  const chosen = byRequest.length ? byRequest : rows.filter((row) => same(row.rgsId));
  const pos = (row: { rgsId: string; requestId: string }) => {
    const i = tokens.findIndex((token) => same(row.requestId) && (idKey(token) === idKey(row.requestId) || token.toLowerCase() === row.requestId.toLowerCase()) || idKey(token) === idKey(row.rgsId) || token.toLowerCase() === row.rgsId.toLowerCase());
    return i < 0 ? 99 : i;
  };
  return [...new Set(chosen.map((row) => row.rgsId))].sort((a, b) => {
    const ar = chosen.find((row) => row.rgsId === a);
    const br = chosen.find((row) => row.rgsId === b);
    return (ar ? pos(ar) : 99) - (br ? pos(br) : 99);
  });
}

export function parseIntentRules(q: string, index: SkillIndex): Omit<Intent, "rgsIds" | "employeeIds"> {
  const s = q.toLowerCase();
  const idTokens = extractIdTokens(q);
  const skills = index.scanText(q.replace(/\b[A-Z]{0,6}[-_]?\d{4,12}\b/gi, " "));
  const loc = normaliseCities(q);
  const exp = /(\d+(?:\.\d+)?)\s*(?:\+|plus)?\s*(?:-|to)?\s*(\d+(?:\.\d+)?)?\s*(?:yrs?|years?)/.exec(s);
  // "at least five years of AWS" / "AWS experience is at least 5 years" → competency-specific, not total YOE
  const skillExp =
    /(?:at least|>=?\s*)?(\d+(?:\.\d+)?)\s*(?:\+|plus)?\s*(?:yrs?|years?)\s+(?:of\s+)?(?:experience\s+(?:in|on|with)\s+)?/i.test(s) &&
    /\b(specific|of|in|on|with)\b/.test(s)
      ? /(\d+(?:\.\d+)?)\s*(?:\+|plus)?\s*(?:yrs?|years?)/i.exec(s)
      : /\b([a-z0-9.+#/-]{2,40})\s+(?:specific\s+)?experience\s+(?:is\s+)?(?:at\s+least|of\s+at\s+least|>=?\s*)?(\d+(?:\.\d+)?)/i.exec(s);
  const skillMinYears = /\b(specific|of aws|of java|of [a-z]|experience (?:in|on|with)|yrs? of)\b/i.test(s) && exp
    ? Number(exp[1])
    : skillExp
      ? Number(skillExp[1] ?? skillExp[2])
      : null;
  const band = /\b([eElL])\s*([0-5])\b/.exec(q);
  const minProficiency = band ? Number(band[2]) : null;
  const grade = /\b(c1|c2|c3a|c3b|c4|c5|y)\b/i.exec(q)?.[1]?.toUpperCase() ?? null;
  const statuses: AvailabilityStatus[] = [];
  if (/\bbench|free pool|deployable|available now|immediately\b/.test(s)) statuses.push("BENCH");
  if (/releas|roll.?off/.test(s)) statuses.push("RELEASING");
  // "Available" alone means unallocated/bench — not releasing.
  if (/\bavailable\b/.test(s) && !statuses.length) statuses.push("BENCH");
  const exactOnly = /\bexact|perfect|100%|fully\b/.test(s);
  const lim = /\btop\s*(\d{1,2})\b/.exec(s);
  const limit = lim ? Math.min(25, Number(lim[1])) : exactOnly ? 10 : 8;

  let kind: IntentKind = "OVERVIEW";
  const workMode = /\boffshore\b/.test(s) ? "offshore" : /\bonsite\b/.test(s) ? "onsite" : /\bremote\b/.test(s) ? "remote" : null;
  const rgsStatus = /\bin progress\b/.test(s) ? "SOURCING" : /\bproposed\b/.test(s) ? "PROPOSED" : /\bstatus(?:\s+is)?\s+open\b|\bopen status\b/.test(s) ? "OPEN" : null;
  if (/no (fit|match|profile|candidate)|unfulfil|can'?t (be )?(fill|fulfil)|gaps?\b.*\brgs|rgs.*\b(gap|risk|at risk|without)|cannot be mapped|can't be mapped|no one can/.test(s)) kind = "GAP_RGS";
  else if (/how many|count|supply|headcount|availability of/.test(s) && skills.length && !idTokens.length) kind = "SKILL_SUPPLY";
  else if (idTokens.length && /\bhow many\b/.test(s) && /\bmapp/.test(s)) kind = "RGS_STATUS";
  else if (idTokens.length && /\b(emp|employee|associate|profile of|for employee|best rgs|which rgs|suitable rgs)\b/.test(s)) kind = "PROFILE_FIT";
  else if (idTokens.length && /\b(status|details?|what does|requirement of|describe)\b/.test(s) && !/profile|candidate|fit|match|fulfil|who|mapp/.test(s)) kind = "RGS_STATUS";
  else if (idTokens.length) kind = "MATCH_RGS";
  else if ((workMode || rgsStatus) && /\brgs|requirement|demand|open\b/.test(s)) kind = "LIST_RGS";
  else if (/\b(how many|count|number of)\b/.test(s) && /\b(available|unallocated|bench|talent pool|people|resources)\b/.test(s) && !skills.length) kind = "POOL";
  else if (skills.length) kind = "SEARCH_PROFILES";

  return {
    kind,
    idTokens,
    skills,
    location: loc.cities[0] ?? null,
    // When the user asks for skill-specific years, do not also treat that figure as total YOE
    minExperience: skillMinYears != null ? null : exp ? Number(exp[1]) : null,
    maxExperience: skillMinYears != null ? null : exp?.[2] ? Number(exp[2]) : null,
    skillMinYears,
    minProficiency,
    grade,
    statuses,
    exactOnly,
    limit,
    account: null,
    workMode,
    rgsStatus,
    availableOnly: /\b(available|unallocated|bench)\b/.test(s),
    primaryOnly: /\bprimary (?:competency|skill)s?\b/.test(s) && !/\bsecondary\b/.test(s),
    secondaryOk: /\bsecondary (?:competency|skill)s?\b/.test(s) || /\bprimary or secondary\b/.test(s),
  };
}
