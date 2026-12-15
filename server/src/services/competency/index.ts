import { headerKey } from "../ingest/columns.js";

export { COMPETENCY_NORMALIZATION_VERSION } from "./types.js";
export type * from "./types.js";
export {
  parseCompetencyExperience,
  parseRequiredTotalExperience,
  formatExperience,
} from "./experience.js";
export { parseProficiencyToken, evaluateProficiency, proficiencyLabel } from "./proficiency.js";
export {
  normalizeCompetencyName,
  stripPracticePrefix,
  preferAcronymForm,
  applyCanonicalHint,
  isProtectedCompetencyName,
} from "./normalize.js";
export {
  splitCompetencyCell,
  parseCompetencyToken,
  parseTalentPoolCompetencies,
  parseOpenRgsCompetency,
  parseOpenRgsRequirement,
  dedupeCompetencies,
  toLegacyParsedSkill,
} from "./parser.js";
export { buildCompetencyExplain } from "./explain.js";


/** Expected Excel column letters for authoritative matching fields (1-based Excel letters). */
export const AUTHORITATIVE_COLUMNS = {
  poolPrimary: { letter: "AA", header: "Primary Competency", field: "primarySkill" },
  poolSecondary: { letter: "AB", header: "Secondary Competency", field: "secondarySkills" },
  rgsCompetency: { letter: "C", header: "Primary Competency Proficiency Details", field: "primarySkill" },
  rgsExperience: { letter: "BA", header: "Total Experience", field: "experience" },
} as const;

/** Convert Excel column letter (A, AA, BA) to 0-based index. */
export function excelLetterToIndex(letter: string): number {
  const s = letter.toUpperCase().replace(/[^A-Z]/g, "");
  let n = 0;
  for (let i = 0; i < s.length; i++) n = n * 26 + (s.charCodeAt(i) - 64);
  return n - 1;
}

/**
 * Validate that mapped headers match expected names; fall back to letter positions when headers drift.
 * Returns warnings — never silently remaps without recording evidence.
 */
export function validateAuthoritativeColumns(
  kind: "POOL" | "RGS",
  headers: string[],
  mapping: Record<string, number | null>,
): { warnings: string[]; suggested: Record<string, number | null> } {
  const warnings: string[] = [];
  const suggested = { ...mapping };

  const checks =
    kind === "POOL"
      ? [AUTHORITATIVE_COLUMNS.poolPrimary, AUTHORITATIVE_COLUMNS.poolSecondary]
      : [AUTHORITATIVE_COLUMNS.rgsCompetency, AUTHORITATIVE_COLUMNS.rgsExperience];

  for (const c of checks) {
    const mapped = mapping[c.field];
    const expectedIdx = excelLetterToIndex(c.letter);
    const byHeader = headers.findIndex((h) => headerKey(h) === headerKey(c.header));
    if (mapped != null && headers[mapped] && headerKey(headers[mapped]) === headerKey(c.header)) {
      if (mapped !== expectedIdx) {
        warnings.push(
          `${c.header}: mapped at column ${mapped + 1} (expected letter ${c.letter} = ${expectedIdx + 1}). Using header match.`,
        );
      }
      continue;
    }
    if (byHeader >= 0) {
      suggested[c.field] = byHeader;
      if (mapped !== byHeader) warnings.push(`${c.header}: remapped via header to column ${byHeader + 1}.`);
      continue;
    }
    if (expectedIdx >= 0 && expectedIdx < headers.length) {
      const atLetter = headers[expectedIdx];
      if (atLetter && headerKey(atLetter).includes(headerKey(c.header).slice(0, 12))) {
        suggested[c.field] = expectedIdx;
        warnings.push(`${c.header}: using letter ${c.letter} position (column ${expectedIdx + 1}).`);
      } else {
        warnings.push(
          `${c.header}: not found by header; letter ${c.letter} has "${atLetter || "(blank)"}" — verify mapping.`,
        );
      }
    }
  }
  return { warnings, suggested };
}
