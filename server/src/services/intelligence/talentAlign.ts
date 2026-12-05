/**
 * Talent Pool semantic alignment — compatible skill taxonomy with requirement intelligence.
 * Does not invent skills; resolves aliases through the existing SkillIndex.
 */
import type { SkillIndex } from "../skills/normalizer.js";
import { RELATED_NON_EQUIVALENT, parseProficiency, splitSkillTokens } from "./skills.js";

export type AlignedTalentSkill = {
  raw: string;
  canonicalName: string | null;
  skillId: string | null;
  proficiencyLabel: string | null;
  relatedNonEquivalent: string[];
  method: "exact" | "alias" | "unresolved";
};

export function alignTalentSkillText(text: string | null | undefined, index: SkillIndex): AlignedTalentSkill[] {
  const out: AlignedTalentSkill[] = [];
  for (const token of splitSkillTokens(text ?? null)) {
    const { name, proficiencyLabel } = parseProficiency(token);
    const skillId = index.resolve(name);
    const canonicalName = skillId ? index.name(skillId) : null;
    const key = name.toLowerCase().replace(/[^a-z0-9+.]+/g, " ").replace(/\s+/g, " ").trim();
    out.push({
      raw: token,
      canonicalName,
      skillId,
      proficiencyLabel,
      relatedNonEquivalent: RELATED_NON_EQUIVALENT[key] ?? RELATED_NON_EQUIVALENT[key.split(" ")[0]] ?? [],
      method: skillId ? (canonicalName?.toLowerCase() === name.toLowerCase() ? "exact" : "alias") : "unresolved",
    });
  }
  return out;
}

/** Synonym groups that may represent equivalent Selenium automation profiles when evidence supports it. */
export const AUTOMATION_ROLE_SYNONYMS = [
  "selenium automation tester",
  "qa automation engineer",
  "sdet with selenium",
  "test automation engineer with selenium",
  "selenium webdriver specialist",
];

export function profileLooksLikeAutomationSpecialist(designation: string | null, skillNames: string[]): boolean {
  const blob = `${designation ?? ""} ${skillNames.join(" ")}`.toLowerCase();
  if (!/selenium|playwright|cypress|tosca|appium|automation\s*test|sdet/.test(blob)) return false;
  if (/selenium|playwright|cypress|tosca|appium/.test(blob)) return true;
  return /qa\s*automation|test\s*automation|sdet/.test(blob);
}
