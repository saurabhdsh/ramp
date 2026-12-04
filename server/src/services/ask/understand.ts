/**
 * Reads a free-form question against the skills, customers, and columns
 * actually loaded. Wording can vary. The data names decide what is being asked.
 */
import { cellMatches, headerKey, isBreakupQuestion, matchSkillNames, questionColumns, skillAsk, splitClubs, wantsAvailableProfiles } from "./columns.js";

const FILLER = new Set([
  "is", "there", "a", "an", "any", "the", "for", "from", "with", "to", "on", "in", "by", "please", "mention", "mentioned",
  "show", "list", "listed", "give", "find", "tell", "me", "my", "our", "we", "you", "do", "does", "can", "could", "would",
  "what", "which", "who", "how", "many", "much", "number", "count", "open", "rgs", "requirement", "requirements", "demand",
  "demands", "opening", "openings", "position", "positions", "profile", "profiles", "people", "person", "candidate",
  "candidates", "resource", "resources", "associate", "associates", "talent", "pool", "available", "skill", "skills",
  "matching", "match", "matched", "breakup", "breakups", "wise", "split", "have", "has", "know", "knows", "need", "want",
  "looking", "kindly", "just", "also", "now", "here", "them", "their", "some", "all", "these", "those", "only", "across",
  "per", "group", "grouped", "distribution", "sheet", "column", "about", "into", "get", "see", "say", "ask", "whether",
  "account", "accounts", "customer", "customers", "client", "clients", "name", "names",
  "anyone", "somebody", "someone", "anybody", "holding", "hold", "holds", "having", "unallocated", "bench", "free",
  "offshore", "onsite", "request",
]);

const FUZZY_SKIP = new Set(["overview", "summary", "total", "status", "report", "dashboard", "platform", "cluster", "horizontal", "vertical"]);

export type FreeAsk = {
  people: boolean;
  requirements: boolean;
  availableOnly: boolean;
  breakup: boolean;
  list: boolean;
  skills: { raw: string; base: string; level: number | null }[];
  accounts: string[];
  workMode: "offshore" | "onsite" | null;
  groups: { header: string; skill: boolean }[];
};

export type AskDictionary = { skills: string[]; accounts: string[]; headers: string[] };

function keep(part: string): string {
  const kept: string[] = [];
  for (const token of headerKey(part).split(" ").filter(Boolean)) {
    if (token === "of" || token === "the" || token === "de") {
      if (kept.length) kept.push(token);
      continue;
    }
    if (FILLER.has(token)) continue;
    if (token.length < 3 && token !== "bg" && token !== "du" && !/^e\d$/.test(token)) continue;
    kept.push(token);
  }
  while (kept.length && (kept[0] === "of" || kept[0] === "the" || kept[0] === "de")) kept.shift();
  while (kept.length && (kept[kept.length - 1] === "of" || kept[kept.length - 1] === "the" || kept[kept.length - 1] === "de")) kept.pop();
  return kept.join(" ");
}

function bestAccount(phrase: string, accounts: string[]): string | null {
  if (headerKey(phrase).length < 3) return null;
  const hits = accounts.filter((account) => cellMatches(account, phrase) || headerKey(account) === headerKey(phrase));
  if (!hits.length) return null;
  return hits.sort((a, b) => {
    const ae = headerKey(a) === headerKey(phrase) ? 0 : 1;
    const be = headerKey(b) === headerKey(phrase) ? 0 : 1;
    return ae - be || a.length - b.length;
  })[0];
}

function absorb(phrase: string, dict: AskDictionary, skills: FreeAsk["skills"], accounts: string[], fuzzy: boolean) {
  if (!phrase || FUZZY_SKIP.has(phrase)) return;
  const asked = skillAsk(phrase);
  const directSkill = matchSkillNames(asked.base, dict.skills, false);
  const account = bestAccount(phrase, dict.accounts);
  const onlyLevel = headerKey(phrase).replace(headerKey(asked.base), "").replace(/\be\s*[1-5]\b/g, "").trim() === "";
  if (directSkill.length && onlyLevel && !account) {
    skills.push({ raw: phrase, base: asked.base, level: asked.level });
    return;
  }
  if (account && !directSkill.length) {
    accounts.push(account);
    return;
  }
  if (account && directSkill.length) {
    if (headerKey(account) === headerKey(phrase)) accounts.push(account);
    else skills.push({ raw: phrase, base: asked.base, level: asked.level });
    return;
  }
  const words = phrase.split(" ");
  if (words.length <= 1) {
    if (!fuzzy || FUZZY_SKIP.has(phrase)) return;
    const guessed = matchSkillNames(phrase, dict.skills, true);
    if (guessed.length) skills.push({ raw: phrase, base: asked.base, level: asked.level });
    return;
  }
  let pending = "";
  for (const word of words) {
    if (/^e\d$/.test(word) && pending) {
      pending = `${pending} ${word}`;
      continue;
    }
    if (pending) absorb(pending, dict, skills, accounts, fuzzy);
    pending = word;
  }
  if (pending) absorb(pending, dict, skills, accounts, fuzzy);
}

/** Null when the question has no skill, customer, column, or person to look up. */
export function understandQuestion(question: string, dict: AskDictionary): FreeAsk | null {
  const key = headerKey(question);
  const peopleWord = /\b(profile|profiles|people|person|candidate|candidates|resource|resources|associate|associates|someone|anybody|anyone)\b/.test(key);
  const requirementWord = /\b(rgs|requirement|requirements|demand|demands|opening|openings)\b/.test(key);
  const asksForSkills = /\bskills?\b/.test(key) && /\b(top|most|required|needed|need|demand|common|main|key|mandatory|asked)\b/.test(key);
  const namedColumns = questionColumns(question, dict.headers).filter((column) => !column.skill);
  let breakup = isBreakupQuestion(question) || asksForSkills || namedColumns.length > 0;
  const list = /\b(mention|show|list|who|which|name|names)\b/.test(key);
  const foundSkills: FreeAsk["skills"] = [];
  const foundAccounts: string[] = [];
  for (const part of splitClubs(question)) absorb(keep(part), dict, foundSkills, foundAccounts, !breakup);
  const groups = breakup ? questionColumns(question, dict.headers).slice(0, 2) : [];
  if (asksForSkills && !groups.some((group) => group.skill)) groups.unshift({ header: "Skill", skill: true });
  const columnHeaders = groups.filter((group) => !group.skill).map((group) => group.header);
  const columnWord = (phrase: string) => {
    const words = headerKey(phrase).split(" ").filter(Boolean);
    return words.length > 0 && columnHeaders.some((header) => {
      const bag = new Set(headerKey(header).split(" "));
      return words.every((word) => bag.has(word));
    });
  };
  const seenSkill = new Set<string>();
  const skills = foundSkills.filter((skill) => {
    if (columnWord(skill.raw) || columnWord(skill.base)) return false;
    const id = `${skill.base}:${skill.level ?? ""}`;
    if (seenSkill.has(id)) return false;
    seenSkill.add(id);
    return true;
  });
  const seenAccount = new Set<string>();
  const accounts = foundAccounts.filter((account) => {
    if (columnWord(account)) return false;
    const id = headerKey(account);
    if (seenAccount.has(id)) return false;
    seenAccount.add(id);
    return true;
  });
  let workMode = /\boffshore\b/.test(key) ? "offshore" as const : /\bonsite\b/.test(key) ? "onsite" as const : null;
  if (workMode && columnHeaders.some((header) => headerKey(header).includes(workMode!))) workMode = null;
  let people = peopleWord;
  let requirements = requirementWord || (!peopleWord && (breakup || accounts.length > 0 || !!workMode || groups.length > 0));
  if (!people && !requirements && skills.length) {
    people = true;
    requirements = true;
  }
  if (peopleWord && requirementWord) {
    people = true;
    requirements = true;
  }
  if (!people && !requirements) return null;
  if (requirements && !people && !skills.length && !accounts.length && !workMode && !breakup && !groups.length) return null;
  if (people && !requirements && !skills.length && !wantsAvailableProfiles(question) && !breakup) return null;
  return {
    people,
    requirements,
    availableOnly: wantsAvailableProfiles(question),
    breakup,
    list,
    skills: skills.slice(0, 6),
    accounts: accounts.slice(0, 8),
    workMode,
    groups,
  };
}
