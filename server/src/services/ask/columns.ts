/**
 * Turns a question about the open RGS sheet into a count or a breakup
 * on any column that was on that sheet. Matching stays on the server.
 */
import { headerKey } from "../ingest/columns.js";
export { headerKey };

export const OPEN_RGS_HEADERS = [
  "Bps Flag", "Ba Company Name", "Primary Competency Proficiency Details", "Currency", "Cust Evalutn Flag", "Du Name",
  "Employee Customer Evaluation Initiated Date", "Customer Name", "Confirmed Person Type", "Confirmed Employee Number",
  "Employee DU Initiated Date", "Evaluator Emp Id", "Evaluator Emp Name", "GBAMS Confirmed Employee Number",
  "Gbams Confirmed Employee Name", "Gbams Rmg Id", "Gbams Rmg Name", "Gbams Proposed Name", "Group Customer Name",
  "Group Customer Same", "Grs Confirmed Employee Name", "Grs Proposed Candidate Name", "Grs Confirmed Employee Number",
  "Grs Rmg Id", "Grs Status", "Grs Rmg Name", "Horizontal BG / Cluster", "Horizontal Parent Iou", "Horizontal Child Iou",
  "Last Action Date", "Microskill Proficiency Dtls", "No of Associates Proposed", "Onsite/ Offshore",
  "Number of Recalled Associate", "Opportunity Remaining Headcount", "Opportunity Total Headcount",
  "Preferred Source Of Staffing", "Project Du", "Project Type", "Proposed Associate Status", "Proposed By Name",
  "Proposed By Number", "Proposed By Role", "Proposed Date", "Re-Open Flag", "Realization", "Replacement Employee Number",
  "Required Designation", "Requirement external sub status", "Requirement sub status", "WON/SWON",
  "Up/Cross Skilled Resource", "Total Experience", "Staffing Reason", "Role", "Rmg Offshore Branch", "Branch Mapping",
  "RGS Creation Source", "Requirement Status", "Requirement Start Date", "Month", "QTR", "Requirement Pending With",
  "Person Type", "Requirement Parent Iou", "Requirement Branch", "Requirement Id", "Requirement Geography",
  "Requirement End Date", "Requirement Country", "Requirement Type", "Requirement Category", "Requirement BG / Cluster",
  "Requestor Employee Name", "Requestor Employee ID", "Request Id", "Employee Customer Evaluation Flag", "Confirmed Date",
  "Confirmed Employee Name", "Associate required in Requirement Country / Any Country", "Requirement Child Iou",
  "RGS Confirmed by Role", "RGS Confirmed by", "Reqt Confirmed Name", "Request Created On", "Additional Information",
  "Billing Start Date", "Categorization", "Closed Date", "Confirmed Employee (Depute Branch)", "Competency Type",
  "Certification Details", "Cancelled Date", "Client Geography", "Confirmed By (Depute Branch)", "Etl Load Date",
  "Emp New Parent Iou", "GBAMS RGS Status", "Gbams Status", "GRS RGS Status", "HiTalent Flag", "HiTalent Source",
  "Interbg Status", "Internal Status", "Is Reqt for Customer Location", "Internship type", "Key Responsibilities",
  "IWMS New Old Flag", "Internship Flag", "Opportunity Id", "Opportunity Name", "Opportunity Start Date",
  "Opportunity Stage", "Project Number", "Reqt Cancelled Name", "Reqt Cancelled Number", "Reqt Cancelled Role",
  "Reqt Closed Role", "Reqt Closed Number", "Reqt Closed Name", "Requirement City", "Requirement creation date",
  "Requirement Location", "Rmg Emp No", "Rmg Emp Name", "Secondary Competency", "Sub Sub Categorization", "Won SP",
  "SP Mapping", "Sub SP", "Sub Categorization", "Req Cancelled Reason",
];

const SKILL = "Skill";

const ALIASES: { phrase: string; header: string; skill?: boolean }[] = [
  { phrase: "horizontal bg cluster", header: "Horizontal BG / Cluster" },
  { phrase: "horizontal bg platform", header: "Horizontal BG / Cluster" },
  { phrase: "cluster platform", header: "Horizontal BG / Cluster" },
  { phrase: "platform cluster", header: "Horizontal BG / Cluster" },
  { phrase: "horizontal cluster", header: "Horizontal BG / Cluster" },
  { phrase: "horizontal bg", header: "Horizontal BG / Cluster" },
  { phrase: "requirement bg cluster", header: "Requirement BG / Cluster" },
  { phrase: "requirement bg", header: "Requirement BG / Cluster" },
  { phrase: "requirement cluster", header: "Requirement BG / Cluster" },
  { phrase: "horizontal parent iou", header: "Horizontal Parent Iou" },
  { phrase: "horizontal child iou", header: "Horizontal Child Iou" },
  { phrase: "requirement parent iou", header: "Requirement Parent Iou" },
  { phrase: "parent iou", header: "Requirement Parent Iou" },
  { phrase: "requirement child iou", header: "Requirement Child Iou" },
  { phrase: "child iou", header: "Requirement Child Iou" },
  { phrase: "employee parent iou", header: "Emp New Parent Iou" },
  { phrase: "group customer", header: "Group Customer Name" },
  { phrase: "group account", header: "Group Customer Name" },
  { phrase: "group client", header: "Group Customer Name" },
  { phrase: "primary competency", header: "Primary Competency Proficiency Details" },
  { phrase: "primary skill", header: "Primary Competency Proficiency Details" },
  { phrase: "secondary competency", header: "Secondary Competency" },
  { phrase: "secondary skill", header: "Secondary Competency" },
  { phrase: "microskill", header: SKILL, skill: true },
  { phrase: "micro skill", header: SKILL, skill: true },
  { phrase: "mandatory skill", header: SKILL, skill: true },
  { phrase: "mandatory skills", header: SKILL, skill: true },
  { phrase: "skill", header: SKILL, skill: true },
  { phrase: "skills", header: SKILL, skill: true },
  { phrase: "competency", header: SKILL, skill: true },
  { phrase: "competencies", header: SKILL, skill: true },
  { phrase: "request id", header: "Request Id" },
  { phrase: "rgs id", header: "Request Id" },
  { phrase: "rgs number", header: "Request Id" },
  { phrase: "customer name", header: "Customer Name" },
  { phrase: "account", header: "Customer Name" },
  { phrase: "accounts", header: "Customer Name" },
  { phrase: "customer", header: "Customer Name" },
  { phrase: "customers", header: "Customer Name" },
  { phrase: "client", header: "Customer Name" },
  { phrase: "clients", header: "Customer Name" },
  { phrase: "requirement country", header: "Requirement Country" },
  { phrase: "country", header: "Requirement Country" },
  { phrase: "client geography", header: "Client Geography" },
  { phrase: "requirement geography", header: "Requirement Geography" },
  { phrase: "geography", header: "Requirement Geography" },
  { phrase: "requirement city", header: "Requirement City" },
  { phrase: "city", header: "Requirement City" },
  { phrase: "requirement location", header: "Requirement Location" },
  { phrase: "location", header: "Requirement Location" },
  { phrase: "offshore branch", header: "Rmg Offshore Branch" },
  { phrase: "rmg branch", header: "Rmg Offshore Branch" },
  { phrase: "requirement branch", header: "Requirement Branch" },
  { phrase: "branch", header: "Requirement Branch" },
  { phrase: "project du", header: "Project Du" },
  { phrase: "du name", header: "Du Name" },
  { phrase: "du", header: "Du Name" },
  { phrase: "required designation", header: "Required Designation" },
  { phrase: "designation", header: "Required Designation" },
  { phrase: "role", header: "Role" },
  { phrase: "roles", header: "Role" },
  { phrase: "requirement status", header: "Requirement Status" },
  { phrase: "external sub status", header: "Requirement external sub status" },
  { phrase: "sub status", header: "Requirement sub status" },
  { phrase: "status", header: "Requirement Status" },
  { phrase: "onsite offshore", header: "Onsite/ Offshore" },
  { phrase: "work mode", header: "Onsite/ Offshore" },
  { phrase: "project type", header: "Project Type" },
  { phrase: "opportunity id", header: "Opportunity Id" },
  { phrase: "opportunity number", header: "Opportunity Id" },
  { phrase: "opp id", header: "Opportunity Id" },
  { phrase: "opportunity name", header: "Opportunity Name" },
  { phrase: "opp name", header: "Opportunity Name" },
  { phrase: "opportunity", header: "Opportunity Name" },
  { phrase: "staffing reason", header: "Staffing Reason" },
  { phrase: "person type", header: "Person Type" },
  { phrase: "competency type", header: "Competency Type" },
  { phrase: "sub categorization", header: "Sub Categorization" },
  { phrase: "categorization", header: "Categorization" },
  { phrase: "quarter", header: "QTR" },
  { phrase: "qtr", header: "QTR" },
  { phrase: "month", header: "Month" },
  { phrase: "requirement end date", header: "Requirement End Date" },
  { phrase: "end dates", header: "Requirement End Date" },
  { phrase: "end date", header: "Requirement End Date" },
  { phrase: "requirement start date", header: "Requirement Start Date" },
  { phrase: "start dates", header: "Requirement Start Date" },
  { phrase: "start date", header: "Requirement Start Date" },
  { phrase: "billing start dates", header: "Billing Start Date" },
  { phrase: "billing start date", header: "Billing Start Date" },
  { phrase: "opportunity start date", header: "Opportunity Start Date" },
  { phrase: "creation date", header: "Requirement creation date" },
];

const GENERIC = new Set([
  "open", "rgs", "requirement", "requirements", "position", "positions", "opening", "openings", "headcount", "seat", "seats",
  "of", "the", "a", "an", "by", "for", "from", "how", "many", "much", "count", "number", "breakup", "breakups", "break",
  "wise", "split", "distribution", "group", "grouped", "show", "give", "what", "which", "all", "sheet", "column", "columns",
  "where", "with", "in", "on", "and", "or", "to", "me", "is", "are", "has", "have", "their", "per", "each", "across",
  "between", "vs", "versus", "total", "list", "top", "demand", "into", "about", "please", "can", "you", "tell", "get",
  "overview", "summary", "dashboard", "everything", "anything", "book", "loaded", "talent", "pool", "people", "available",
  "exact", "fit", "wise", "up", "ups", "there", "any", "some", "other", "than", "not", "who", "whom", "whose",
]);

const WEAK = new Set(["name", "names", "details", "dtls", "flag", "date", "id", "ids", "number", "no", "code", "new", "old", "info", "information", "text", "proficiency"]);

const VALUE_SKIP = new Set([
  ...GENERIC, ...WEAK, "account", "accounts", "customer", "customers", "client", "clients", "skill", "skills",
  "competency", "competencies",
]);

const PREFER = [
  "Customer Name", "Group Customer Name", "Onsite/ Offshore", "Requirement Country", "Client Geography",
  "Requirement Geography", "Requirement City", "Requirement Location", "Horizontal BG / Cluster",
  "Requirement BG / Cluster", "Requirement Parent Iou", "Horizontal Parent Iou", "Du Name", "Role",
  "Requirement Status", "Project Type", "Opportunity Name", "Requirement Category", "Categorization",
];

export type SheetCell = { column: string; value: string; count: number };

export type ColumnPlan = {
  header: string;
  skill: boolean;
  mode: "breakup" | "count";
  phrase?: string;
  label?: string;
  values?: ValueMatch[];
  /** When set, every value must match the same open RGS. Otherwise values on one column are alternatives. */
  and?: boolean;
  filter?: ValueMatch;
};

export type ValueMatch = { header: string; phrase: string; label: string };

type Hit = { header: string; skill: boolean; score: number };

function wordsOf(s: string): string[] {
  return headerKey(s).split(" ").filter(Boolean);
}

function hasPhrase(questionKey: string, phrase: string): boolean {
  const p = headerKey(phrase);
  if (!p) return false;
  return ` ${questionKey} `.includes(` ${p} `);
}

function strongTokens(s: string): string[] {
  return wordsOf(s).filter((w) => !GENERIC.has(w) && !WEAK.has(w) && (w.length >= 3 || w === "bg" || w === "du"));
}

function isFreeText(header: string): boolean {
  return /competenc|microskill|responsib|additional information|certification|comment|remark|evaluat|proficiency/i.test(header);
}

export function isBreakupQuestion(q: string): boolean {
  const s = headerKey(q);
  return /\b(break\s*ups?|breakups?|wise|split|distribution|grouped by|group by|across|per)\b/.test(s) || /\bby\b/.test(s);
}

function isCountQuestion(q: string): boolean {
  return /\b(how many|how much|count|number of|is there any|are there any|are there|is there)\b/.test(headerKey(q));
}

function resolveHeader(wanted: string, headers: string[], skill = false): { header: string; skill: boolean } | null {
  if (skill || wanted === SKILL) return { header: SKILL, skill: true };
  const key = headerKey(wanted);
  const exact = headers.find((h) => headerKey(h) === key);
  if (exact) return { header: exact, skill: false };
  const want = new Set(strongTokens(wanted));
  if (!want.size) return null;
  const found = headers.find((h) => {
    const tokens = strongTokens(h);
    return tokens.length === want.size && tokens.every((t) => want.has(t));
  });
  return found ? { header: found, skill: false } : null;
}

export function questionColumns(question: string, headers: string[]): { header: string; skill: boolean }[] {
  return matchColumns(question, headers).map(({ header, skill }) => ({ header, skill }));
}

function matchColumns(question: string, headers: string[]): Hit[] {
  const key = headerKey(question);
  const hits: Hit[] = [];
  for (const header of headers) {
    if (hasPhrase(key, header)) hits.push({ header, skill: false, score: 1000 + headerKey(header).length });
  }
  const aliasHits: { phrase: string; hit: Hit }[] = [];
  for (const alias of ALIASES) {
    if (!hasPhrase(key, alias.phrase)) continue;
    const resolved = resolveHeader(alias.header, headers, alias.skill);
    if (!resolved) continue;
    aliasHits.push({
      phrase: alias.phrase,
      hit: { header: resolved.header, skill: resolved.skill, score: 800 + headerKey(alias.phrase).length },
    });
  }
  const keptAlias = aliasHits
    .sort((a, b) => wordsOf(b.phrase).length - wordsOf(a.phrase).length || b.phrase.length - a.phrase.length)
    .filter((item, _, arr) => {
      const words = new Set(wordsOf(item.phrase));
      return !arr.some((other) => {
        if (other.phrase === item.phrase || wordsOf(other.phrase).length <= words.size) return false;
        const longer = new Set(wordsOf(other.phrase));
        return [...words].every((w) => longer.has(w));
      });
    });
  hits.push(...keptAlias.map((item) => item.hit));

  const qTokens = new Set(strongTokens(question));
  for (const header of headers) {
    const tokens = strongTokens(header);
    if (!tokens.length || !tokens.every((t) => qTokens.has(t))) continue;
    hits.push({ header, skill: false, score: 100 * tokens.length });
  }

  const best = new Map<string, Hit>();
  for (const hit of hits) {
    const prev = best.get(hit.header);
    if (!prev || hit.score > prev.score) best.set(hit.header, hit);
  }
  const all = [...best.values()].sort((a, b) => b.score - a.score || a.header.localeCompare(b.header));
  const high = all.filter((h) => h.score >= 800);
  if (high.length) return high.slice(0, 3);
  if (!all.length) return [];
  return all.filter((h) => h.score === all[0].score).slice(0, 2);
}

export function cellMatches(cell: string, phrase: string): boolean {
  const c = headerKey(cell);
  const p = headerKey(phrase);
  if (!c || !p || p.length < 3) return false;
  if (c === p) return true;
  return ` ${c} `.includes(` ${p} `);
}

function leftoverPhrases(question: string, used: string[]): string[] {
  let key = headerKey(question);
  const scrub = [...used].sort((a, b) => headerKey(b).length - headerKey(a).length);
  for (const phrase of scrub) {
    const p = headerKey(phrase);
    if (p) key = key.split(p).join(" ");
  }
  const content = (w: string) => w.length >= 3 && !GENERIC.has(w) && !VALUE_SKIP.has(w) && !WEAK.has(w);
  const level = (w: string) => /^e\d$/.test(w);
  const bridge = (w: string) => w === "of" || w === "the" || w === "de";
  const phrases: string[] = [];
  let span: string[] = [];
  const flush = () => {
    while (span.length && bridge(span[0])) span.shift();
    while (span.length && bridge(span[span.length - 1])) span.pop();
    if (!span.some(content)) {
      span = [];
      return;
    }
    phrases.push(span.join(" "));
    for (const word of span) if (content(word) && word !== span.join(" ")) phrases.push(word);
    span = [];
  };
  for (const token of key.split(" ").filter(Boolean)) {
    if (content(token) || level(token) || (bridge(token) && span.length)) span.push(token);
    else flush();
  }
  flush();
  return [...new Set(phrases)];
}

export function splitClubs(question: string): string[] {
  const parts = question
    .split(/\s*(?:,|\band\b|\bor\b)\s*|\s+&\s+/i)
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.length > 1 ? parts.slice(0, 8) : [question];
}

function matchedPhrases(question: string, cols: Hit[]): string[] {
  const key = headerKey(question);
  const phrases = cols.map((c) => c.header);
  for (const alias of ALIASES) if (hasPhrase(key, alias.phrase)) phrases.push(alias.phrase);
  return phrases;
}

function findEvery(question: string, cells: SheetCell[], used: string[]): ValueMatch[] {
  const found: ValueMatch[] = [];
  for (const phrase of leftoverPhrases(question, used)) {
    const key = headerKey(phrase);
    if (found.some((item) => headerKey(item.phrase) === key || ` ${headerKey(item.phrase)} `.includes(` ${key} `))) continue;
    const hit = findValue(phrase, cells, [], used);
    if (!hit) continue;
    if (found.some((item) => headerKey(item.header) === headerKey(hit.header) && headerKey(item.phrase) === headerKey(hit.phrase))) continue;
    found.push(hit);
  }
  return found;
}

function findValues(question: string, cells: SheetCell[], used: string[]): ValueMatch[] {
  const parts = splitClubs(question);
  if (parts.length === 1) return findEvery(question, cells, used);
  const matched: ValueMatch[] = [];
  const missed: string[] = [];
  for (const part of parts) {
    const hit = findValue(part, cells, [], used);
    if (hit) {
      const key = `${headerKey(hit.header)} ${headerKey(hit.phrase)}`;
      if (!matched.some((item) => `${headerKey(item.header)} ${headerKey(item.phrase)}` === key)) matched.push(hit);
      continue;
    }
    const phrase = leftoverPhrases(part, used)[0];
    if (parts.length > 1 && phrase) missed.push(phrase);
  }
  if (!matched.length) {
    if (missed.length > 1 && isCountQuestion(question)) {
      return missed.slice(0, 8).map((phrase) => ({ header: "Customer Name", phrase, label: phrase }));
    }
    return [];
  }
  const tally = new Map<string, number>();
  for (const item of matched) tally.set(item.header, (tally.get(item.header) ?? 0) + 1);
  const majority = [...tally.entries()].sort((a, b) => b[1] - a[1])[0][0];
  for (const phrase of missed) {
    if (matched.some((item) => headerKey(item.phrase) === headerKey(phrase))) continue;
    matched.push({ header: majority, phrase, label: phrase });
  }
  return matched.slice(0, 8);
}

function countPlans(values: ValueMatch[]): ColumnPlan[] {
  const groups = new Map<string, ValueMatch[]>();
  for (const value of values) {
    const list = groups.get(value.header) ?? [];
    list.push(value);
    groups.set(value.header, list);
  }
  return [...groups.entries()].map(([header, vals]) => ({
    header,
    skill: false,
    mode: "count" as const,
    phrase: vals[0].phrase,
    label: vals[0].label,
    values: vals,
  }));
}

function plansFor(col: Hit, values: ValueMatch[]): ColumnPlan[] {
  const same = col.skill ? [] : values.filter((value) => headerKey(value.header) === headerKey(col.header));
  const other = values.filter((value) => col.skill || headerKey(value.header) !== headerKey(col.header));
  if (same.length && !other.length) return countPlans(same);
  if (other.length) {
    return other.map((filter) => ({ header: col.header, skill: col.skill, mode: "breakup" as const, filter }));
  }
  return [{ header: col.header, skill: col.skill, mode: "breakup" as const }];
}

function findValue(question: string, cells: SheetCell[], avoid: string[], used: string[]): ValueMatch | null {
  const avoidKey = new Set(avoid.map(headerKey));
  for (const phrase of leftoverPhrases(question, used)) {
    const hits = cells.filter((cell) => !avoidKey.has(headerKey(cell.column)) && !isFreeText(cell.column) && cellMatches(cell.value, phrase));
    if (!hits.length) continue;
    const exact = hits.filter((cell) => headerKey(cell.value) === headerKey(phrase));
    const pool = exact.length ? exact : hits;
    const totals = new Map<string, number>();
    for (const hit of pool) totals.set(hit.column, (totals.get(hit.column) ?? 0) + hit.count);
    const ranked = [...totals.entries()].sort((a, b) => {
      const ap = PREFER.findIndex((h) => headerKey(h) === headerKey(a[0]));
      const bp = PREFER.findIndex((h) => headerKey(h) === headerKey(b[0]));
      return (ap === -1 ? 99 : ap) - (bp === -1 ? 99 : bp) || b[1] - a[1];
    });
    const header = ranked[0][0];
    const labels = [...new Set(pool.filter((cell) => headerKey(cell.column) === headerKey(header)).map((cell) => cell.value))];
    return { header, phrase, label: labels.length === 1 ? labels[0] : phrase };
  }
  return null;
}

/** Null when the question is not about a sheet column. */
export function planColumnQuery(question: string, headers: string[], cells: SheetCell[] = []): ColumnPlan[] | null {
  const cols = matchColumns(question, headers);
  const breakup = isBreakupQuestion(question);
  const counting = isCountQuestion(question);
  const used = matchedPhrases(question, cols);
  const values = findValues(question, cells, used);
  const clubbed = splitClubs(question).length > 1;
  const headersUsed = new Set(values.map((value) => headerKey(value.header)));
  if (!cols.length && !counting && !breakup && !values.length) return null;

  if (!breakup && values.length > 1 && headersUsed.size > 1) {
    return [{ header: values[0].header, skill: false, mode: "count", phrase: values[0].phrase, label: values[0].label, values, and: true }];
  }

  if (cols.length && breakup) return cols.flatMap((col) => plansFor(col, values));

  if (cols.length === 1 && values.length && !cols[0].skill && values.every((value) => headerKey(value.header) === headerKey(cols[0].header))) {
    return countPlans(values);
  }

  if (cols.length && (counting || values.length)) return cols.flatMap((col) => plansFor(col, values));

  if (!cols.length && values.length && (counting || clubbed)) return countPlans(values);

  if (cols.length && (breakup || cols.some((c) => c.score >= 800) || hasFullHeader(question, cols))) {
    return cols.map((col) => ({ header: col.header, skill: col.skill, mode: "breakup" as const }));
  }

  return null;
}

function hasFullHeader(question: string, cols: Hit[]): boolean {
  const key = headerKey(question);
  return cols.some((c) => !c.skill && hasPhrase(key, c.header));
}

export function buildSheetCells(records: Record<string, string>[]): SheetCell[] {
  const tally = new Map<string, SheetCell>();
  for (const record of records) {
    for (const [column, value] of Object.entries(record)) {
      if (isFreeText(column) || value.length > 60 || value.split(/\s+/).length > 8) continue;
      const key = `${headerKey(column)}\0${headerKey(value)}`;
      const cur = tally.get(key);
      if (cur) cur.count += 1;
      else tally.set(key, { column, value, count: 1 });
    }
  }
  return [...tally.values()];
}

export function columnValue(record: Record<string, string>, header: string): string {
  if (record[header]) return record[header];
  const want = headerKey(header);
  const key = Object.keys(record).find((k) => headerKey(k) === want);
  return key ? record[key] : "";
}

export function sheetRecord(raw: unknown): Record<string, string> {
  const source = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const record: Record<string, string> = {};
  for (const [key, value] of Object.entries(source)) {
    if (value == null || value === "") continue;
    const text = String(value).replace(/\s+/g, " ").trim();
    if (text) record[key] = text;
  }
  return record;
}

/** The words in the Requirement Status column, such as Open or Locked. */
export function sheetRequirementStatus(raw: unknown, stored = ""): string {
  const record = sheetRecord(raw);
  const sheet = columnValue(record, "Requirement Status");
  if (sheet) return sheet;
  const known: Record<string, string> = { OPEN: "Open", SOURCING: "In Progress", PROPOSED: "Proposed", ON_HOLD: "On Hold", FULFILLED: "Fulfilled", CANCELLED: "Cancelled" };
  return known[stored] ?? (stored || "Open");
}

/** The RGS people ask about is the Request Id column. */
export function requestIdFromRecord(record: Record<string, string>): string {
  return columnValue(record, "Request Id").replace(/\.0$/, "").trim();
}

/** "Hi" or "Hello" on their own. A greeting followed by a real question stays a question. */
export function greetingReply(question: string, name: string): string | null {
  const key = headerKey(question);
  const match = /^(hi|hello|hey|hiya|good morning|good afternoon|good evening|good day)(?: there)?$/.exec(key);
  if (!match) return null;
  const first = name.trim().split(/\s+/)[0] ?? "";
  const who = first ? `, ${first}` : "";
  const lead =
    match[1] === "hello" ? "Hello" :
    match[1] === "good morning" ? "Good morning" :
    match[1] === "good afternoon" ? "Good afternoon" :
    match[1] === "good evening" ? "Good evening" :
    match[1] === "good day" ? "Good day" :
    "Hi";
  return `${lead}${who}. What would you like to know about open RGS or the talent pool?`;
}

/** "Who is the requestor for RGS 5261187" asks for the sheet columns, not a match. */
export function asksForRequestor(question: string): boolean {
  return /\b(requestors?|requesters?|requested by|raised by|who requested|who raised)\b/.test(headerKey(question));
}

/** "Can 2736156 be mapped" is a match, including mapped and mapping. */
export function asksToMap(question: string): boolean {
  return /\b(map(?:p(?:ed|ing)?)?|match(?:ed|ing)?|fits?|fulfil|candidates?|profiles?|who can)\b/.test(headerKey(question));
}

/** The employee number named next to emp or employee, whether or not it is in the pool. */
export function employeeIdTokens(question: string, tokens: string[]): string[] {
  return tokens.filter((token) => {
    const esc = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`\\b(?:emp(?:loyee)?|associate)\\s*(?:id|no|number)?\\s*[:#-]?\\s*${esc}\\b`, "i").test(question)
      || new RegExp(`\\b${esc}\\s*(?:emp(?:loyee)?|associate)\\b`, "i").test(question);
  });
}

/** Columns named on one RGS, such as primary competency. Empty when the question wants people mapped to it. */
export function rgsFactHeaders(question: string, headers: string[]): string[] {
  const key = headerKey(question);
  if (asksToMap(question)) return [];
  if (/\brequirement status\b/.test(key)) return questionColumns(question, headers).filter((column) => !column.skill).map((column) => column.header);
  if (/\b(status|details?|describe)\b/.test(key) && !/\b(primary|secondary|competenc|requestor|requester)\b/.test(key)) return [];
  return questionColumns(question, headers).filter((column) => !column.skill).map((column) => column.header);
}

const PROFILE_BOILER = new Set([
  "is", "there", "a", "an", "any", "matching", "match", "matched", "profile", "profiles", "candidate", "candidates",
  "people", "person", "someone", "somebody", "anybody", "anyone", "for", "with", "who", "has", "have", "know", "knows",
  "in", "the", "talent", "pool", "available", "skill", "skills", "do", "does", "we", "you", "me", "our", "of", "to", "on",
  "please", "mention", "mentioned", "show", "list", "listed", "give", "find", "tell", "share", "display", "provide",
  "need", "want", "looking", "which", "what", "can", "could", "kindly", "just", "only", "those", "these", "all", "some",
  "having", "hold", "holds", "now", "also", "here", "them", "their",
]);

export function wantsAvailableProfiles(question: string): boolean {
  return /\b(available|unallocated|bench|free)\b/.test(headerKey(question));
}

/** Skill names in "is there a matching profile for Dynatrace". Null when the question is not about people. */
export function profileSkillPhrases(question: string): string[] | null {
  const key = headerKey(question);
  if (!/\b(profile|profiles|candidate|candidates|people|person|someone|somebody|anybody|anyone)\b/.test(key)) return null;
  if (/\b(open requirement|open rgs|requirements from)\b/.test(key)) return null;
  const phrases: string[] = [];
  for (const part of splitClubs(question)) {
    const words = headerKey(part).split(" ").filter((word) => word && !PROFILE_BOILER.has(word) && (word.length >= 3 || /^e\d$/.test(word)));
    if (!words.length) continue;
    const phrase: string[] = [];
    for (const word of words) {
      if (/^e\d$/.test(word) && phrase.length) phrase[phrase.length - 1] += ` ${word}`;
      else phrase.push(word);
    }
    phrases.push(phrase.join(" "));
  }
  return [...new Set(phrases)].slice(0, 6);
}

function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 99;
  const row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const saved = row[j];
      row[j] = a[i - 1] === b[j - 1] ? prev : 1 + Math.min(prev, row[j], row[j - 1]);
      prev = saved;
    }
  }
  return row[b.length];
}

/** "Dynatrace E3" is the skill Dynatrace at band 3. The band may live on the person, not in the name. */
export function skillAsk(phrase: string): { base: string; level: number | null } {
  const key = headerKey(phrase);
  const band = /\be\s*([1-5])\b/.exec(key);
  const base = key.replace(/\be\s*[1-5]\b/g, " ").replace(/\s+/g, " ").trim();
  return { base: base || key, level: band ? Number(band[1]) : null };
}

type SkillHolding = { profileId: string; skillName: string; proficiency: number | null };

/**
 * People who can fill each skill. "Dynatrace E3" counts Dynatrace held at E3 or above.
 * A person is counted once per skill. Keyed by the id you pass in.
 */
export function peopleBySkill(skills: { id: string; name: string }[], holdings: SkillHolding[]): Map<string, Set<string>> {
  const prepared = holdings.map((holding) => {
    const nameKey = headerKey(holding.skillName);
    return { profileId: holding.profileId, nameKey, padded: ` ${nameKey} `, level: heldLevel(holding.skillName, holding.proficiency) };
  });
  const byToken = new Map<string, number[]>();
  prepared.forEach((holding, index) => {
    for (const token of holding.nameKey.split(" ")) {
      if (token.length < 3 || /^e\d$/.test(token)) continue;
      const list = byToken.get(token);
      if (list) list.push(index);
      else byToken.set(token, [index]);
    }
  });
  const out = new Map<string, Set<string>>();
  for (const skill of skills) {
    const asked = skillAsk(skill.name);
    const people = new Set<string>();
    const first = asked.base.split(" ")[0] ?? "";
    if (first.length >= 3) {
      const seen = new Set<number>();
      for (const index of byToken.get(first) ?? []) {
        if (seen.has(index)) continue;
        seen.add(index);
        const holding = prepared[index];
        if (!holding || (holding.nameKey !== asked.base && !holding.padded.includes(` ${asked.base} `))) continue;
        if (asked.level != null && holding.level < asked.level) continue;
        people.add(holding.profileId);
      }
    }
    out.set(skill.id, people);
  }
  return out;
}

/** People who can fill this open-RGS skill. "Dynatrace E3" counts Dynatrace held at E3 or above. A person is counted once. */
export function availableForSkill(skillName: string, holdings: SkillHolding[]): number {
  return peopleBySkill([{ id: skillName, name: skillName }], holdings).get(skillName)?.size ?? 0;
}

/** E-level written on the skill name wins. Otherwise the stored proficiency is the band. Null → unverified mid (3) for display only. */
export function heldLevel(skillName: string, proficiency: number | null | undefined): number {
  const band = /\be\s*([0-5])\b/.exec(headerKey(skillName));
  if (band) return Number(band[1]);
  if (proficiency == null) return 3;
  const stored = Math.round(proficiency);
  return stored >= 0 && stored <= 5 ? stored : 3;
}

/** Skills whose name contains the phrase, or a close spelling such as Dynatarce → Dynatrace. */
export function matchSkillNames(phrase: string, names: string[], allowFuzzy = true): { name: string; fuzzy: boolean }[] {
  const direct = names.filter((name) => cellMatches(name, phrase) || headerKey(name) === headerKey(phrase));
  if (direct.length || !allowFuzzy) return direct.map((name) => ({ name, fuzzy: false }));
  const token = headerKey(phrase).split(" ")[0] ?? "";
  if (token.length < 6) return [];
  return names
    .filter((name) => editDistance(token, headerKey(name).split(" ")[0] ?? "") <= 2)
    .map((name) => ({ name, fuzzy: true }));
}
