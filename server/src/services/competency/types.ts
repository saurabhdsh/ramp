/**
 * Competency intelligence types — shared by Talent Pool (AA/AB) and Open RGS (C/BA).
 * Proficiency and experience are independent attributes; never infer one from the other.
 */

export const COMPETENCY_NORMALIZATION_VERSION = "1.0.0";

export type ExperienceOperator = "EXACT" | "AT_LEAST" | "LESS_THAN" | "RANGE" | "UNKNOWN";
export type ProficiencyFramework = "E" | "L";
export type CompetencyCategory = "PRIMARY" | "SECONDARY" | "OTHER";
export type CompetencyParseStatus = "OK" | "PARTIAL" | "MALFORMED";
export type CompetencyRelationKind =
  | "EXACT"
  | "APPROVED_ALIAS"
  | "PARENT_COMPETENCY"
  | "CHILD_COMPETENCY"
  | "RELATED_COMPETENCY"
  | "UNRELATED"
  | "UNKNOWN";

export type ParsedExperience = {
  rawValue: string | null;
  minimumYears: number | null;
  maximumYears: number | null;
  operator: ExperienceOperator;
};

export type ParsedCompetency = {
  originalName: string;
  normalizedName: string;
  category: CompetencyCategory;
  proficiencyFramework: ProficiencyFramework | null;
  /** 0–5 for E-series (E0 allowed); 1–5 for L-series. Null when missing. */
  proficiencyLevel: number | null;
  proficiencyCode: string | null;
  experience: ParsedExperience;
  sourceColumn: string | null;
  raw: string;
  parseStatus: CompetencyParseStatus;
};

export type RequiredCompetency = {
  originalName: string;
  normalizedName: string;
  proficiencyFramework: ProficiencyFramework | null;
  minimumProficiencyLevel: number | null;
  proficiencyCode: string | null;
  raw: string;
  parseStatus: CompetencyParseStatus;
};

export type RequiredTotalExperience = {
  minimumYears: number | null;
  maximumYears: number | null;
  rawValue: string | null;
  operator: ExperienceOperator;
};

export type CompetencyConflict = {
  normalizedName: string;
  records: ParsedCompetency[];
};

export type DedupedCompetency = {
  /** Best evidence for matching (highest proficiency; primary preferred on ties). */
  chosen: ParsedCompetency;
  conflicts: ParsedCompetency[];
};

export type ExperienceEval =
  | "WITHIN_RANGE"
  | "BELOW_RANGE"
  | "ABOVE_RANGE"
  | "PARTIAL_ALIGNMENT"
  | "UNKNOWN"
  | "VERIFICATION_REQUIRED";

export type ProficiencyEval =
  | "EXACT"
  | "EXCEEDS"
  | "GAP_ONE"
  | "GAP_TWO_PLUS"
  | "INCOMPATIBLE_FRAMEWORK"
  | "MISSING"
  | "VERIFICATION_REQUIRED";

export type MatchClassification =
  | "STRONG_MATCH"
  | "POTENTIAL_MATCH"
  | "UPSKILLING_CANDIDATE"
  | "VERIFICATION_REQUIRED"
  | "PROFICIENCY_GAP"
  | "NOT_MATCHED";

export type CompetencyComparisonRow = {
  attribute: string;
  requirement: string;
  employee: string;
  result: string;
};

export type CompetencyMatchExplain = {
  classification: MatchClassification;
  relation: CompetencyRelationKind;
  proficiency: ProficiencyEval;
  totalExperience: ExperienceEval;
  competencyExperience: ExperienceEval | "RECORDED" | "NOT_SPECIFIED";
  category: CompetencyCategory | "NOT_RESTRICTED";
  explanation: string;
  comparison: CompetencyComparisonRow[];
  mandatoryGaps: string[];
  evidenceComplete: boolean;
};
