/**
 * Centralized competency parser for Talent Pool columns AA/AB and Open RGS column C.
 * Deterministic — boundaries follow source format (semicolon / bracket annotations), not blind punctuation splits.
 */
import { parseCompetencyExperience, parseRequiredTotalExperience } from "./experience.js";
import { normalizeCompetencyName, isProtectedCompetencyName } from "./normalize.js";
import { parseProficiencyToken } from "./proficiency.js";
import type {
  CompetencyCategory,
  CompetencyConflict,
  DedupedCompetency,
  ParsedCompetency,
  RequiredCompetency,
  RequiredTotalExperience,
} from "./types.js";

function emptyExperience() {
  return parseCompetencyExperience(null);
}

/** Split a Talent Pool competency cell into raw pieces without breaking protected names. */
export function splitCompetencyCell(cell: string | null | undefined): string[] {
  if (cell == null) return [];
  const text = String(cell).replace(/\r\n?/g, "\n").trim();
  if (!text) return [];

  const pieces: string[] = [];
  let buf = "";
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === "[" || ch === "(" || ch === "{") depth += 1;
    else if (ch === "]" || ch === ")" || ch === "}") depth = Math.max(0, depth - 1);

    if (depth === 0 && (ch === ";" || ch === "|" || ch === "\n" || ch === "•" || ch === "·")) {
      const piece = buf.trim();
      if (piece) pieces.push(piece);
      buf = "";
      continue;
    }
    // Comma splits only when not inside brackets and not a protected slash-name pattern.
    if (depth === 0 && ch === ",") {
      const piece = buf.trim();
      if (piece && !isProtectedCompetencyName(piece)) {
        pieces.push(piece);
        buf = "";
        continue;
      }
    }
    buf += ch;
  }
  const last = buf.trim();
  if (last) pieces.push(last);
  return pieces;
}

/**
 * Parse one competency token such as:
 *   "Digital : Databricks [E2 5 Yrs]"
 *   "Core Java E2"
 *   "ERP / CRM Testing [E0]"
 *   "Quality Management for Delivery [E0 10+ Yrs]"
 */
export function parseCompetencyToken(
  piece: string,
  category: CompetencyCategory = "OTHER",
  sourceColumn: string | null = null,
): ParsedCompetency {
  const raw = piece.trim();
  let working = raw;
  let annotation = "";
  let parseStatus: ParsedCompetency["parseStatus"] = "OK";

  // Bracket / paren annotation — take innermost trailing block that looks like proficiency/years.
  const bracket = /^(.*?)[\s]*[\[({]([^\]})]+)[\])}]$/.exec(working);
  if (bracket) {
    const inner = bracket[2].trim();
    if (/\b[el]\s*\d\b/i.test(inner) || /\d/.test(inner) || /yrs?|years?/i.test(inner)) {
      annotation = inner;
      working = bracket[1].trim();
    }
  }

  // Trailing proficiency without brackets: "Digital : Databricks E2"
  let trailingProf = parseProficiencyToken("");
  const trail = /\s+([eElL]\s*[0-5])\s*$/.exec(working);
  if (trail && !annotation) {
    trailingProf = parseProficiencyToken(trail[1]);
    working = working.slice(0, trail.index).trim();
  } else if (trail && annotation) {
    // Prefer bracket proficiency; keep name clean if trail duplicated
    working = working.slice(0, trail.index).trim();
  }

  const fromAnnotation = parseProficiencyToken(annotation);
  const proficiency = fromAnnotation.code ? fromAnnotation : trailingProf;

  let experience = emptyExperience();
  if (annotation) {
    // Remove proficiency codes before experience parse so "E0 8 Yrs" keeps 8 years and E0 stays proficiency.
    const expPart = annotation
      .replace(/\b[eE]\s*[0-5]\b/g, " ")
      .replace(/\b(?:l|level)\s*[1-5]\b/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    experience = parseCompetencyExperience(expPart || null);
  }

  const originalName = working.trim() || raw;
  const normalizedName = normalizeCompetencyName(originalName);

  if (!normalizedName) parseStatus = "MALFORMED";
  else if (!proficiency.code && experience.operator === "UNKNOWN") parseStatus = annotation || trail ? "PARTIAL" : "PARTIAL";

  return {
    originalName,
    normalizedName: normalizedName || originalName,
    category,
    proficiencyFramework: proficiency.framework,
    proficiencyLevel: proficiency.level,
    proficiencyCode: proficiency.code,
    experience,
    sourceColumn,
    raw,
    parseStatus: normalizedName ? (proficiency.code || experience.operator !== "UNKNOWN" ? "OK" : parseStatus) : "MALFORMED",
  };
}

export function parseTalentPoolCompetencies(
  primaryCell: string | null | undefined,
  secondaryCell: string | null | undefined,
  opts?: { primaryColumn?: string; secondaryColumn?: string },
): ParsedCompetency[] {
  const primaryCol = opts?.primaryColumn ?? "AA";
  const secondaryCol = opts?.secondaryColumn ?? "AB";
  const out: ParsedCompetency[] = [];
  for (const piece of splitCompetencyCell(primaryCell)) {
    out.push(parseCompetencyToken(piece, "PRIMARY", primaryCol));
  }
  for (const piece of splitCompetencyCell(secondaryCell)) {
    out.push(parseCompetencyToken(piece, "SECONDARY", secondaryCol));
  }
  return out.filter((c) => c.normalizedName);
}

/** Open RGS Column C — single required competency with trailing or bracketed proficiency. */
export function parseOpenRgsCompetency(cell: string | null | undefined): RequiredCompetency | null {
  if (cell == null || !String(cell).trim()) return null;
  const parsed = parseCompetencyToken(String(cell).trim(), "OTHER", "C");
  return {
    originalName: parsed.originalName,
    normalizedName: parsed.normalizedName,
    proficiencyFramework: parsed.proficiencyFramework,
    minimumProficiencyLevel: parsed.proficiencyLevel,
    proficiencyCode: parsed.proficiencyCode,
    raw: parsed.raw,
    parseStatus: parsed.parseStatus,
  };
}

export function parseOpenRgsRequirement(
  competencyCell: string | null | undefined,
  experienceCell: string | null | undefined,
): {
  requiredCompetency: RequiredCompetency | null;
  requiredTotalExperience: RequiredTotalExperience;
} {
  return {
    requiredCompetency: parseOpenRgsCompetency(competencyCell),
    requiredTotalExperience: parseRequiredTotalExperience(experienceCell),
  };
}

/**
 * Collapse duplicate competency names for matching scores.
 * Preserves conflicting proficiency evidence; chooses best level (higher wins; PRIMARY preferred on ties).
 */
export function dedupeCompetencies(records: ParsedCompetency[]): {
  forMatch: DedupedCompetency[];
  conflicts: CompetencyConflict[];
} {
  const byKey = new Map<string, ParsedCompetency[]>();
  for (const r of records) {
    const key = r.normalizedName.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, []);
    byKey.get(key)!.push(r);
  }
  const forMatch: DedupedCompetency[] = [];
  const conflicts: CompetencyConflict[] = [];
  for (const [, group] of byKey) {
    if (group.length === 1) {
      forMatch.push({ chosen: group[0], conflicts: [] });
      continue;
    }
    const ranked = [...group].sort((a, b) => {
      const la = a.proficiencyLevel ?? -1;
      const lb = b.proficiencyLevel ?? -1;
      if (lb !== la) return lb - la;
      if (a.category === "PRIMARY" && b.category !== "PRIMARY") return -1;
      if (b.category === "PRIMARY" && a.category !== "PRIMARY") return 1;
      return 0;
    });
    const codes = new Set(group.map((g) => g.proficiencyCode ?? "∅"));
    const conflictList = codes.size > 1 ? ranked.slice(1) : [];
    if (conflictList.length) conflicts.push({ normalizedName: ranked[0].normalizedName, records: group });
    forMatch.push({ chosen: ranked[0], conflicts: conflictList });
  }
  return { forMatch, conflicts };
}

/** Map parsed competency into legacy ParsedSkill shape used by SkillIndex / resolveTokens. */
export function toLegacyParsedSkill(c: ParsedCompetency): {
  raw: string;
  token: string;
  proficiency?: number;
  years?: number;
  proficiencyCode?: string | null;
  proficiencyFramework?: string | null;
  experienceMin?: number | null;
  experienceMax?: number | null;
  experienceOperator?: string;
  experienceRaw?: string | null;
  category?: CompetencyCategory;
  originalName?: string;
  sourceColumn?: string | null;
} {
  return {
    raw: c.raw,
    token: c.normalizedName,
    proficiency: c.proficiencyLevel ?? undefined,
    years: c.experience.minimumYears ?? undefined,
    proficiencyCode: c.proficiencyCode,
    proficiencyFramework: c.proficiencyFramework,
    experienceMin: c.experience.minimumYears,
    experienceMax: c.experience.maximumYears,
    experienceOperator: c.experience.operator,
    experienceRaw: c.experience.rawValue,
    category: c.category,
    originalName: c.originalName,
    sourceColumn: c.sourceColumn,
  };
}
