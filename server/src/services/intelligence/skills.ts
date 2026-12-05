import { cell } from "./evidence.js";
import type { SkillHierarchyPath, SkillNode } from "./types.js";

/** Capability hierarchy seeds — domain → capability → specialization → tool. */
const HIERARCHY_RULES: { match: RegExp; path: SkillHierarchyPath; tool?: string }[] = [
  { match: /\bselenium\b/i, path: ["Quality Engineering", "Test Automation", "Web/UI Automation", "Selenium"], tool: "Selenium" },
  { match: /\bplaywright\b/i, path: ["Quality Engineering", "Test Automation", "Web/UI Automation", "Playwright"], tool: "Playwright" },
  { match: /\bcypress\b/i, path: ["Quality Engineering", "Test Automation", "Web/UI Automation", "Cypress"], tool: "Cypress" },
  { match: /\btosca\b/i, path: ["Quality Engineering", "Test Automation", "Enterprise Test Automation", "Tosca"], tool: "Tosca" },
  { match: /\bappium\b/i, path: ["Quality Engineering", "Test Automation", "Mobile Automation", "Appium"], tool: "Appium" },
  { match: /\bjmeter|loadrunner|performance\s*test/i, path: ["Quality Engineering", "Performance Testing"], tool: "Performance Testing" },
  { match: /\bspring\s*boot\b/i, path: ["Application Development", "Java Engineering", "Microservices", "Spring Boot"], tool: "Spring Boot" },
  { match: /\bjava\b/i, path: ["Application Development", "Java Engineering", "Java"], tool: "Java" },
  { match: /\breact\b/i, path: ["Digital Engineering", "Frontend Engineering", "React"], tool: "React" },
  { match: /\bangular\b/i, path: ["Digital Engineering", "Frontend Engineering", "Angular"], tool: "Angular" },
  { match: /\bpython\b/i, path: ["Application Development", "Python Engineering", "Python"], tool: "Python" },
  { match: /\bdatabricks|pyspark\b/i, path: ["Data and Analytics", "Data Engineering", "Lakehouse"], tool: "PySpark" },
  { match: /\bsnowflake\b/i, path: ["Data and Analytics", "Data Engineering", "Snowflake"], tool: "Snowflake" },
  { match: /\baws\b/i, path: ["Cloud Infrastructure", "DevOps", "AWS Platform", "AWS"], tool: "AWS" },
  { match: /\bazure\b/i, path: ["Cloud Infrastructure", "DevOps", "Azure Platform", "Azure"], tool: "Azure" },
  { match: /\bkubernetes|terraform|devops\b/i, path: ["Cloud Infrastructure", "DevOps"], tool: "DevOps" },
  { match: /\bsalesforce|apex|lwc\b/i, path: ["Enterprise Applications", "CRM", "Salesforce"], tool: "Salesforce" },
  { match: /\bsap\b/i, path: ["Enterprise Applications", "SAP"], tool: "SAP" },
  { match: /\bgenerative\s*ai|langchain|rag\b/i, path: ["Artificial Intelligence", "Generative AI Engineering"], tool: "Generative AI" },
];

const PROFICIENCY_RE = /\b(?:-\s*)?(expert|proficient|advanced|intermediate|beginner|e\s*[1-5])\b/i;

export function splitSkillTokens(text: string | null): string[] {
  if (!text) return [];
  return text
    .split(/[,;/|]+|\band\b/i)
    .map((t) => t.trim())
    .filter((t) => t && !/^(not available|n\/a|na)$/i.test(t));
}

export function parseProficiency(token: string): { name: string; proficiencyLabel: string | null } {
  const m = PROFICIENCY_RE.exec(token);
  if (!m) return { name: token.trim(), proficiencyLabel: null };
  const proficiencyLabel = m[1].replace(/\s+/g, "").toUpperCase().startsWith("E")
    ? m[1].replace(/\s+/g, "").toUpperCase()
    : m[1];
  const name = token.replace(PROFICIENCY_RE, " ").replace(/\s*-\s*$/, "").replace(/\s+/g, " ").trim();
  return { name: name || token.trim(), proficiencyLabel };
}

function keyOf(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9+.]+/g, " ").replace(/\s+/g, " ").trim();
}

export function interpretSkills(raw: Record<string, unknown>): {
  hierarchy: SkillHierarchyPath;
  nodes: SkillNode[];
  mandatory: string[];
  preferred: string[];
  primary: string | null;
  serviceArea: string | null;
  technologyCapability: string | null;
} {
  const primaryRaw = cell(raw, "Primary Competency Proficiency Details");
  const microRaw = cell(raw, "Microskill Proficiency Dtls");
  const secondaryRaw = cell(raw, "Secondary Competency");
  const certRaw = cell(raw, "Certification Details");
  const serviceArea = cell(raw, "Categorization");
  const sub = cell(raw, "Sub Categorization");
  const subSub = cell(raw, "Sub Sub Categorization");
  const narrative = [cell(raw, "Additional Information"), cell(raw, "Key Responsibilities")].filter(Boolean).join(" ");

  const nodes: SkillNode[] = [];
  const seen = new Set<string>();

  const add = (token: string, opts: { mandatory?: boolean; preferred?: boolean; kind?: SkillNode["kind"]; method?: SkillNode["method"]; evidence?: string[] }) => {
    const { name, proficiencyLabel } = parseProficiency(token);
    if (!name) return;
    const canonicalKey = keyOf(name);
    if (seen.has(canonicalKey)) {
      const existing = nodes.find((n) => n.canonicalKey === canonicalKey)!;
      if (opts.mandatory) existing.mandatory = true;
      if (opts.preferred) existing.preferred = true;
      if (proficiencyLabel && !existing.proficiencyLabel) existing.proficiencyLabel = proficiencyLabel;
      return;
    }
    seen.add(canonicalKey);
    nodes.push({
      name,
      canonicalKey,
      kind: opts.kind ?? "other",
      parentKey: null,
      mandatory: Boolean(opts.mandatory),
      preferred: Boolean(opts.preferred),
      proficiencyLabel,
      method: opts.method ?? "explicit",
      evidence: opts.evidence ?? [],
      confidence: "high",
    });
  };

  if (primaryRaw) {
    add(primaryRaw, { mandatory: true, kind: "tool", method: "explicit", evidence: [`Primary Competency=${primaryRaw}`] });
  }
  for (const t of splitSkillTokens(microRaw)) {
    add(t, { mandatory: true, kind: "tool", method: "explicit", evidence: [`Microskill=${t}`] });
  }
  for (const t of splitSkillTokens(secondaryRaw)) {
    add(t, { preferred: true, kind: "tool", method: "explicit", evidence: [`Secondary Competency=${t}`] });
  }
  for (const t of splitSkillTokens(certRaw)) {
    add(t, { preferred: true, kind: "certification", method: "explicit", evidence: [`Certification=${t}`] });
  }

  // Narrative skills only when structured skills are thin
  if (nodes.filter((n) => n.mandatory).length === 0 && narrative) {
    for (const rule of HIERARCHY_RULES) {
      if (rule.match.test(narrative) && rule.tool) {
        add(rule.tool, { mandatory: true, kind: "tool", method: "inferred", evidence: [`Inferred from narrative via ${rule.tool}`] });
      }
    }
  }

  // Service area / capability nodes
  if (serviceArea) {
    add(serviceArea, { mandatory: false, preferred: false, kind: "domain", method: "explicit", evidence: [`Categorization=${serviceArea}`] });
  }
  if (sub) add(sub, { kind: "capability", method: "explicit", evidence: [`Sub Categorization=${sub}`] });
  if (subSub) add(subSub, { kind: "specialization", method: "explicit", evidence: [`Sub Sub Categorization=${subSub}`] });

  // Strongest hierarchy from primary + taxonomy rules + categorization path
  let hierarchy: SkillHierarchyPath = [];
  const searchBlob = [primaryRaw, microRaw, secondaryRaw, narrative, serviceArea, sub, subSub].filter(Boolean).join(" ");
  for (const rule of HIERARCHY_RULES) {
    if (rule.match.test(searchBlob)) {
      hierarchy = rule.path;
      break;
    }
  }
  if (!hierarchy.length && (serviceArea || sub || subSub)) {
    hierarchy = [serviceArea, sub, subSub].filter(Boolean) as string[];
  }

  // Wire parent keys along hierarchy
  for (let i = 1; i < hierarchy.length; i++) {
    const childKey = keyOf(hierarchy[i]);
    const parentKey = keyOf(hierarchy[i - 1]);
    const node = nodes.find((n) => n.canonicalKey === childKey);
    if (node) node.parentKey = parentKey;
    if (!seen.has(keyOf(hierarchy[i - 1]))) {
      add(hierarchy[i - 1], {
        kind: i === 1 ? "domain" : "capability",
        method: "deterministic",
        evidence: [`Hierarchy ancestor for ${hierarchy[i]}`],
      });
    }
  }

  const primaryParsed = primaryRaw ? parseProficiency(primaryRaw).name : null;
  const technologyCapability = primaryParsed ?? hierarchy[hierarchy.length - 1] ?? null;

  return {
    hierarchy,
    nodes,
    mandatory: nodes.filter((n) => n.mandatory).map((n) => n.name),
    preferred: nodes.filter((n) => n.preferred && !n.mandatory).map((n) => n.name),
    primary: primaryParsed,
    serviceArea,
    technologyCapability,
  };
}

/** Related but non-equivalent skill groups — matching must not treat these as identical without evidence. */
export const RELATED_NON_EQUIVALENT: Record<string, string[]> = {
  selenium: ["playwright", "cypress", "tosca", "appium", "automation testing", "manual testing"],
  playwright: ["selenium", "cypress"],
  "manual testing": ["selenium", "automation testing"],
  react: ["angular", "vue.js"],
  angular: ["react", "vue.js"],
  aws: ["azure", "gcp"],
  azure: ["aws", "gcp"],
};
