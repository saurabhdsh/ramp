/**
 * Semantic query engine for Ask.
 *
 * A question is read once, as a query against the loaded catalog: customers,
 * skills, and sheet columns. Wording can change. The query cannot. When the
 * Ask switch is on, a model may propose the same query from the question and
 * the column titles. Every name it returns is checked against the catalog.
 * A name that is not loaded is dropped. The model never supplies a count.
 */
import { cellMatches, headerKey, questionColumns, skillAsk, matchSkillNames } from "./columns.js";
import { understandQuestion, type AskDictionary, type FreeAsk } from "./understand.js";

export type SemanticQuery = FreeAsk & { reading: string };

const DIMENSION = new Set(["skill", "skills", "competency", "competencies", "microskill", "microskills"]);

/** Competency, demanded, and "need the most" are the skill dimension, not new prompts. */
export function foldDimensions(question: string): string {
  return question
    .replace(/\bmicro\s*skills?\b(?!\s+proficiency)/gi, "skills")
    .replace(/\b(?<!primary )(?<!secondary )competencies\b/gi, "skills")
    .replace(/\b(?<!primary )(?<!secondary )competency\b(?! type)\b/gi, "skill")
    .replace(/\bdemanded\b/gi, "demand");
}

function skillTopic(question: string): boolean {
  return /\bskills?\b/.test(headerKey(foldDimensions(question)));
}

function gapQuestion(question: string): boolean {
  const key = headerKey(question);
  return /\b(no fit|no match|unfulfilled|cannot be mapped|can't be mapped|no one can|not cover|without a match|without an exact)\b/.test(key);
}

function readingOf(plan: FreeAsk): string {
  const bits: string[] = [];
  const skillGroup = plan.groups.some((group) => group.skill);
  if (plan.requirements && skillGroup) bits.push("top mandatory skills on open requirements");
  else if (plan.requirements && plan.breakup && plan.groups[0]) bits.push(`open requirements grouped by ${plan.groups[0].header}`);
  else if (plan.requirements) bits.push("open requirements");
  if (plan.people && plan.skills.length) bits.push(plan.availableOnly ? "available people" : "people in the talent pool");
  else if (plan.people && plan.breakup) bits.push("people in the talent pool grouped by skill");
  else if (plan.people && plan.availableOnly) bits.push("available people");
  const filters: string[] = [];
  if (plan.accounts.length) filters.push(plan.accounts.join(" and "));
  if (plan.workMode) filters.push(plan.workMode);
  if (plan.skills.length) {
    filters.push(plan.skills.map((skill) => (skill.level ? `${skill.base} at E${skill.level} or above` : skill.base)).join(" and "));
  }
  const lead = bits.join(", and ") || "the loaded sheets";
  return filters.length ? `Understood as ${lead} for ${filters.join(", ")}.` : `Understood as ${lead}.`;
}

function withReading(plan: FreeAsk): SemanticQuery {
  return { ...plan, reading: readingOf(plan) };
}

/**
 * One reading of the question. Null when it does not name a customer, skill,
 * column, or person — those stay on the overview, match, and gap paths.
 */
export function interpretQuery(question: string, dict: AskDictionary): SemanticQuery | null {
  if (gapQuestion(question)) return null;
  const folded = foldDimensions(question);
  const plan = understandQuestion(folded, dict);
  if (!plan) return null;
  const namedColumn = questionColumns(question, dict.headers).some((column) => !column.skill);
  if (skillTopic(question) && !plan.skills.length && !namedColumn && plan.requirements && !plan.groups.some((group) => group.skill)) {
    plan.breakup = true;
    plan.people = false;
    plan.groups.unshift({ header: "Skill", skill: true });
  }
  return withReading(plan);
}

type ModelShape = {
  subject?: unknown;
  operation?: unknown;
  skillPhrases?: unknown;
  accountPhrases?: unknown;
  workMode?: unknown;
  groupBy?: unknown;
  availableOnly?: unknown;
};

function asStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 8);
}

function resolveAccount(phrase: string, accounts: string[]): string | null {
  const hits = accounts.filter((account) => cellMatches(account, phrase) || headerKey(account) === headerKey(phrase));
  if (!hits.length) return null;
  return hits.sort((a, b) => a.length - b.length)[0];
}

/** Keep only customers, skills, and columns that are actually loaded. */
export function groundModelQuery(raw: unknown, dict: AskDictionary): SemanticQuery | null {
  if (!raw || typeof raw !== "object") return null;
  const model = raw as ModelShape;
  const subject = model.subject === "people" || model.subject === "both" || model.subject === "requirements" ? model.subject : null;
  const operation = model.operation === "breakup" || model.operation === "list" || model.operation === "count" ? model.operation : null;
  if (!subject || !operation) return null;

  const skills: FreeAsk["skills"] = [];
  for (const phrase of asStrings(model.skillPhrases)) {
    const asked = skillAsk(phrase);
    if (!asked.base || DIMENSION.has(asked.base)) continue;
    const hits = matchSkillNames(asked.base, dict.skills, false);
    if (!hits.length) continue;
    skills.push({ raw: phrase, base: asked.base, level: asked.level });
  }
  const accounts: string[] = [];
  for (const phrase of asStrings(model.accountPhrases)) {
    if (DIMENSION.has(headerKey(phrase))) continue;
    const account = resolveAccount(phrase, dict.accounts);
    if (account && !accounts.includes(account)) accounts.push(account);
  }
  const groups: FreeAsk["groups"] = [];
  for (const phrase of asStrings(model.groupBy)) {
    if (DIMENSION.has(headerKey(phrase)) || headerKey(phrase) === "skill") {
      if (!groups.some((group) => group.skill)) groups.push({ header: "Skill", skill: true });
      continue;
    }
    const found = questionColumns(phrase, dict.headers).find((column) => !column.skill);
    if (found && !groups.some((group) => group.header === found.header)) groups.push(found);
  }
  const workMode = model.workMode === "offshore" || model.workMode === "onsite" ? model.workMode : null;
  if (!skills.length && !accounts.length && !groups.length && !workMode) return null;

  const people = subject !== "requirements";
  const requirements = subject !== "people";
  const plan: FreeAsk = {
    people,
    requirements,
    availableOnly: Boolean(model.availableOnly) && people,
    breakup: operation === "breakup" && groups.length > 0,
    list: operation === "list",
    skills: skills.slice(0, 6),
    accounts: accounts.slice(0, 8),
    workMode,
    groups: groups.slice(0, 2),
  };
  if (plan.breakup && plan.groups.some((group) => group.skill) && !plan.skills.length && plan.requirements) plan.people = subject === "both" || subject === "people";
  return withReading(plan);
}

/** The catalog reading wins. A proposal may add a customer it resolved, or a skill grouping the catalog missed. It cannot change the subject or add a skill the catalog did not find. */
export function mergeQuery(local: SemanticQuery | null, proposed: SemanticQuery | null): SemanticQuery | null {
  if (!proposed) return local;
  if (!local) return proposed;
  const accounts = [...local.accounts];
  for (const account of proposed.accounts) {
    if (!accounts.some((name) => headerKey(name) === headerKey(account))) accounts.push(account);
  }
  const missedSkillGroup = !local.groups.length && !local.skills.length && local.requirements && proposed.groups.some((group) => group.skill);
  const plan: FreeAsk = {
    ...local,
    accounts: accounts.slice(0, 8),
    groups: local.groups.length ? local.groups : missedSkillGroup ? [{ header: "Skill", skill: true }] : local.groups,
    workMode: local.workMode ?? proposed.workMode,
    availableOnly: local.availableOnly || (proposed.availableOnly && local.people),
    breakup: local.breakup || missedSkillGroup,
    people: missedSkillGroup ? false : local.people,
  };
  return withReading(plan);
}
