import { cell, evid } from "./evidence.js";
import type { RoleIntelligence } from "./types.js";

/** Patterns that indicate a functional role different from a generic recorded role. Order = specificity. */
const FUNCTIONAL_PATTERNS: { re: RegExp; role: string; specialization?: string }[] = [
  { re: /\b(?:automation\s*tester|qa\s*automation|automation\s*qa|sdet|test\s*automation\s*engineer)\b/i, role: "Automation Tester / QA", specialization: "Test Automation" },
  { re: /\b(?:manual\s*tester|qa\s*analyst|quality\s*analyst|software\s*tester)\b/i, role: "QA / Tester", specialization: "Manual Testing" },
  { re: /\b(?:performance\s*test(?:er|ing)|load\s*tester)\b/i, role: "Performance Tester", specialization: "Performance Testing" },
  { re: /\b(?:data\s*engineer|etl\s*developer)\b/i, role: "Data Engineer", specialization: "Data Engineering" },
  { re: /\b(?:data\s*scientist)\b/i, role: "Data Scientist", specialization: "Data Science" },
  { re: /\b(?:devops\s*engineer|sre|site\s*reliability)\b/i, role: "DevOps Engineer", specialization: "DevOps" },
  { re: /\b(?:cloud\s*(?:engineer|architect))\b/i, role: "Cloud Engineer", specialization: "Cloud" },
  { re: /\b(?:frontend|front-end|ui)\s*(?:engineer|developer)\b/i, role: "Frontend Engineer", specialization: "Frontend" },
  { re: /\b(?:backend|back-end)\s*(?:engineer|developer)\b/i, role: "Backend Engineer", specialization: "Backend" },
  { re: /\b(?:full\s*stack|fullstack)\b/i, role: "Full Stack Developer", specialization: "Full Stack" },
  { re: /\b(?:mobile\s*(?:engineer|developer)|android\s*developer|ios\s*developer)\b/i, role: "Mobile Developer", specialization: "Mobile" },
  { re: /\b(?:business\s*analyst|functional\s*analyst)\b/i, role: "Business Analyst", specialization: "Business Analysis" },
  { re: /\b(?:scrum\s*master|agile\s*coach)\b/i, role: "Scrum Master", specialization: "Agile" },
  { re: /\b(?:project\s*manager|program\s*manager|delivery\s*manager)\b/i, role: "Project / Delivery Manager", specialization: "Delivery" },
  { re: /\b(?:architect|solution\s*architect)\b/i, role: "Architect", specialization: "Architecture" },
  { re: /\b(?:sap\s+\w+\s*consultant|sap\s*consultant)\b/i, role: "SAP Consultant", specialization: "SAP" },
  { re: /\b(?:salesforce\s*developer|salesforce\s*admin)\b/i, role: "Salesforce Developer", specialization: "Salesforce" },
];

const GENERIC_ROLES = /^(developer|engineer|consultant|associate|analyst|resource|it\s*analyst|system\s*engineer)$/i;

export function interpretRoles(raw: Record<string, unknown>, sourceRowId: string | null): RoleIntelligence {
  const recorded = cell(raw, "Role");
  const designation = cell(raw, "Required Designation");
  const narrative = [cell(raw, "Additional Information"), cell(raw, "Key Responsibilities"), cell(raw, "Primary Competency Proficiency Details")]
    .filter(Boolean)
    .join("\n");
  const categorization = [cell(raw, "Categorization"), cell(raw, "Sub Categorization"), cell(raw, "Sub Sub Categorization")].filter(Boolean).join(" / ");

  const recordedRole = evid(recorded, {
    original: recorded,
    sourceColumn: "Role",
    sourceRowId,
    method: recorded ? "explicit" : "unresolved",
    evidence: recorded ? [`Role=${recorded}`] : [],
    confidence: recorded ? "high" : "low",
  });

  const recordedDesignation = evid(designation, {
    original: designation,
    sourceColumn: "Required Designation",
    sourceRowId,
    method: designation ? "explicit" : "unresolved",
    evidence: designation ? [`Required Designation=${designation}`] : [],
    confidence: designation ? "high" : "low",
  });

  let functional: string | null = null;
  let specialization: string | null = null;
  let method: "inferred" | "explicit" | "deterministic" = "unresolved" as "inferred";
  const evidence: string[] = [];
  let confidence: "high" | "medium" | "low" = "low";

  // Prefer explicit non-generic role text in narrative
  for (const p of FUNCTIONAL_PATTERNS) {
    if (p.re.test(narrative) || p.re.test(recorded ?? "") || p.re.test(categorization)) {
      functional = p.role;
      specialization = p.specialization ?? null;
      method = p.re.test(recorded ?? "") ? "explicit" : "inferred";
      confidence = "high";
      evidence.push(`Matched functional pattern → ${p.role}`);
      if (p.re.test(narrative)) evidence.push("Supported by requirement narrative");
      if (p.re.test(categorization)) evidence.push(`Supported by categorization: ${categorization}`);
      break;
    }
  }

  // Cross-column: Quality Engineering + Selenium / Automation → Automation Tester even if Role=Developer
  const service = (cell(raw, "Categorization") ?? "").toLowerCase();
  const sub = (cell(raw, "Sub Categorization") ?? "").toLowerCase();
  const primary = (cell(raw, "Primary Competency Proficiency Details") ?? "").toLowerCase();
  const micro = (cell(raw, "Microskill Proficiency Dtls") ?? "").toLowerCase();
  if (!functional && (/quality\s*engineering|testing/.test(service) || /test\s*automation|automation/.test(sub))) {
    if (/selenium|playwright|cypress|tosca|appium|automation/.test(`${primary} ${micro} ${narrative}`)) {
      functional = "Automation Tester / QA";
      specialization = "Test Automation";
      method = "inferred";
      confidence = "high";
      evidence.push("Service area + automation tooling imply Automation Tester / QA");
      evidence.push(`Categorization=${cell(raw, "Categorization")}; Primary=${cell(raw, "Primary Competency Proficiency Details")}`);
    } else if (/quality|test/.test(service)) {
      functional = "QA / Tester";
      specialization = "Quality Engineering";
      method = "inferred";
      confidence = "medium";
      evidence.push("Quality Engineering categorization without specific automation tool");
    }
  }

  if (!functional && recorded && !GENERIC_ROLES.test(recorded.trim())) {
    functional = recorded;
    method = "explicit";
    confidence = "high";
    evidence.push("Recorded role is specific enough to use as functional role");
  }

  if (!functional && recorded) {
    functional = recorded;
    method = "deterministic";
    confidence = "medium";
    evidence.push("Fell back to recorded role; no stronger functional signal");
  }

  const roleConflict = Boolean(
    recorded &&
      functional &&
      GENERIC_ROLES.test(recorded.trim()) &&
      !GENERIC_ROLES.test(functional.trim()) &&
      recorded.toLowerCase() !== functional.toLowerCase(),
  );

  if (roleConflict) {
    evidence.push(`Recorded role "${recorded}" differs from inferred functional role "${functional}"`);
  }

  return {
    recordedRole,
    recordedDesignation,
    functionalRole: evid(functional, {
      original: recorded,
      sourceColumn: roleConflict ? "Key Responsibilities / Categorization / Primary Competency" : "Role",
      sourceRowId,
      method: functional ? method : "unresolved",
      evidence,
      confidence: functional ? confidence : "low",
      conflict: roleConflict,
      needsReview: roleConflict && confidence !== "high",
    }),
    jobTitle: evid(functional ?? recorded, {
      original: functional ?? recorded,
      sourceColumn: "Role",
      sourceRowId,
      method: functional ? "deterministic" : "unresolved",
      evidence: [],
      confidence: functional || recorded ? "medium" : "low",
    }),
    specialization: evid(specialization, {
      original: specialization,
      sourceColumn: specialization ? "Sub Categorization" : null,
      sourceRowId,
      method: specialization ? "inferred" : "unresolved",
      evidence: specialization ? evidence : [],
      confidence: specialization ? confidence : "low",
    }),
    roleConflict,
  };
}
