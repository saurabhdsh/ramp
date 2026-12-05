/**
 * Header → canonical field mapping. RGS dumps and RMG bench exports differ by account and by
 * month, so mapping is alias-driven, previewed to the user, and overridable per import.
 */
export type FieldDef = { field: string; label: string; required?: boolean; aliases: string[] };

export const RGS_FIELDS: FieldDef[] = [
  { field: "rgsId", label: "RGS ID", required: true, aliases: ["rgs id", "rgs no", "rgs number", "rgsid", "rgs", "requisition id", "requirement id", "req id", "request id", "srf no", "srf id", "demand id", "job id", "position id"] },
  { field: "title", label: "Role / Title", aliases: ["role", "job title", "title", "position", "designation", "requirement title", "role name", "position title", "job role"] },
  { field: "account", label: "Account / Customer", aliases: ["account", "customer", "client", "customer name", "account name", "client name"] },
  { field: "project", label: "Project", aliases: ["project", "project name", "engagement", "opportunity", "opportunity name"] },
  { field: "businessUnit", label: "Business unit", aliases: ["bu", "business unit", "isu", "iou", "unit", "vertical", "practice", "sub unit", "du name"] },
  { field: "location", label: "Location", aliases: ["location", "work location", "city", "job location", "base location", "branch", "office location", "rmg offshore branch", "offshore branch", "requirement branch"] },
  { field: "country", label: "Country", aliases: ["country", "geo", "geography", "region", "requirement country"] },
  { field: "workMode", label: "Work mode", aliases: ["work mode", "onsite offshore", "onsite/offshore", "shore", "work model", "remote", "deployment type"] },
  { field: "experience", label: "Experience (range)", aliases: ["experience", "exp", "experience range", "years of experience", "yoe", "total experience", "exp range", "experience yrs", "experience (yrs)", "exp (yrs)"] },
  { field: "minExperience", label: "Min experience", aliases: ["min experience", "min exp", "minimum experience", "exp min", "experience from"] },
  { field: "maxExperience", label: "Max experience", aliases: ["max experience", "max exp", "maximum experience", "exp max", "experience to"] },
  { field: "grade", label: "Grade", aliases: ["grade", "band", "level", "job grade", "required grade", "grade band"] },
  { field: "positions", label: "No. of positions", aliases: ["positions", "no of positions", "number of positions", "openings", "qty", "quantity", "no of resources", "open positions"] },
  { field: "startDate", label: "Required by / Start date", aliases: ["start date", "required by", "required date", "need by", "date required", "expected start date", "project start date", "rgs start date", "fulfilment date", "need date", "requirement start date"] },
  { field: "priority", label: "Priority", aliases: ["priority", "criticality", "urgency", "severity"] },
  // Do not alias bare "stage" — Opportunity Stage is commercial, not demand status.
  { field: "status", label: "Status", aliases: ["status", "rgs status", "requirement status", "state", "demand status", "internal status"] },
  { field: "primarySkill", label: "Primary skill", aliases: ["primary skill", "primary skills", "core skill", "main skill", "key skill", "technology", "primary competency", "primary competency proficiency details", "primary competency proficiency"] },
  { field: "mandatorySkills", label: "Mandatory skills", aliases: ["mandatory skills", "mandatory skill", "must have", "must have skills", "required skills", "skills required", "skill set", "skillset", "skills", "technical skills", "key skills", "mandatory", "microskill proficiency dtls", "microskill proficiency details", "microskill proficiency", "micro skills"] },
  { field: "desiredSkills", label: "Desired skills", aliases: ["desired skills", "good to have", "nice to have", "secondary skills", "secondary skill", "optional skills", "preferred skills", "additional skills", "desirable skills", "secondary competency"] },
  { field: "description", label: "Job description", aliases: ["job description", "jd", "description", "role description", "responsibilities", "requirement details", "remarks", "comments", "key responsibilities"] },
];

export const POOL_FIELDS: FieldDef[] = [
  { field: "employeeId", label: "Employee ID", required: true, aliases: ["employee id", "emp id", "empid", "employee no", "emp no", "employee number", "associate id", "staff id", "id", "emp code", "employee code"] },
  { field: "name", label: "Name", required: true, aliases: ["name", "employee name", "emp name", "associate name", "full name", "resource name"] },
  { field: "email", label: "Email", aliases: ["email", "email id", "mail id", "official email", "e-mail"] },
  { field: "grade", label: "Grade", aliases: ["grade", "band", "level", "job grade", "current grade", "employee grade"] },
  { field: "designation", label: "Designation", aliases: ["designation", "role", "job title", "title", "current role"] },
  { field: "totalExperience", label: "Total experience", aliases: ["total experience", "experience", "exp", "total exp", "yoe", "years of experience", "overall experience", "total exp (yrs)", "experience (yrs)", "it experience", "exp bucket", "experience bucket"] },
  { field: "location", label: "Location", aliases: ["location", "base location", "current location", "city", "branch", "base branch", "work location", "deputed location", "employee depute branch", "depute branch"] },
  { field: "country", label: "Country", aliases: ["country", "geo", "region", "location country"] },
  { field: "status", label: "Availability status", aliases: ["status", "availability", "availability status", "allocation status", "bench status", "deployment status", "resource status", "billing status"] },
  { field: "availableFrom", label: "Available from", aliases: ["available from", "availability date", "release date", "rolloff date", "roll off date", "free from", "bench since", "available date", "allocation end date", "project end date"] },
  { field: "currentProject", label: "Current project", aliases: ["current project", "project", "project name", "current account", "account", "last project group client", "last project client"] },
  { field: "primarySkill", label: "Primary skill", aliases: ["primary skill", "primary skills", "core skill", "main skill", "key skill", "primary technology", "primary competency"] },
  { field: "secondarySkills", label: "Secondary skills", aliases: ["secondary skills", "secondary skill", "other skills", "additional skills", "secondary competency"] },
  { field: "skills", label: "Skills (all)", aliases: ["skills", "skill set", "skillset", "technical skills", "all skills", "competencies", "key skills"] },
  { field: "certifications", label: "Certifications", aliases: ["certifications", "certification", "certificates", "certs", "assessed trained", "assessed and trained"] },
  { field: "summary", label: "Profile summary", aliases: ["summary", "profile summary", "profile", "remarks", "comments", "resume summary"] },
];

export const normHeader = (h: string) =>
  String(h ?? "")
    .toLowerCase()
    .replace(/[ _]/g, " ")
    .replace(/[^a-z0-9()/ ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/** Header comparison key: slashes and brackets become spaces, so "Onsite/ Offshore" matches "onsite offshore". */
export const headerKey = (h: string) => normHeader(h).replace(/[()/]/g, " ").replace(/\s+/g, " ").trim();

/** First column whose header matches one of the names, or null. */
export function findHeader(headers: string[], ...names: string[]): number | null {
  const want = new Set(names.map(headerKey));
  for (let i = 0; i < headers.length; i++) if (want.has(headerKey(headers[i]))) return i;
  return null;
}

/** Score of a header for a field: 3 exact alias, 2 alias contained, 0 otherwise. */
function headerScore(header: string, def: FieldDef) {
  const h = normHeader(header);
  if (!h) return 0;
  if (def.aliases.includes(h) || normHeader(def.label) === h) return 3;
  const hs = h.replace(/[()/]/g, " ").replace(/\s+/g, " ").trim();
  if (def.aliases.includes(hs)) return 3;
  if (def.aliases.some((a) => a.length > 3 && (hs.startsWith(a + " ") || hs.endsWith(" " + a)))) return 2;
  return 0;
}

/** Greedy best-first assignment of headers to fields (one header per field). */
export function autoMap(headers: string[], defs: FieldDef[]): Record<string, number | null> {
  const cands: { field: string; col: number; score: number }[] = [];
  headers.forEach((h, col) => {
    for (const d of defs) {
      const s = headerScore(h, d);
      if (s) cands.push({ field: d.field, col, score: s });
    }
  });
  cands.sort((a, b) => b.score - a.score || a.col - b.col);
  const mapping: Record<string, number | null> = Object.fromEntries(defs.map((d) => [d.field, null]));
  const usedCols = new Set<number>();
  for (const c of cands) {
    if (mapping[c.field] !== null || usedCols.has(c.col)) continue;
    mapping[c.field] = c.col;
    usedCols.add(c.col);
  }
  return mapping;
}

/** How header-like a row is — used to find the header row under report banners. */
export function headerRowScore(cells: string[], defs: FieldDef[]) {
  let score = 0;
  for (const c of cells) if (defs.some((d) => headerScore(c, d) >= 2)) score += 1;
  return score;
}
