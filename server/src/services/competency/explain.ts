import { formatExperience } from "./experience.js";
import { evaluateProficiency, proficiencyLabel, type ParsedProficiency } from "./proficiency.js";
import type {
  CompetencyCategory,
  CompetencyComparisonRow,
  CompetencyMatchExplain,
  CompetencyRelationKind,
  ExperienceEval,
  MatchClassification,
  ParsedCompetency,
  RequiredCompetency,
  RequiredTotalExperience,
} from "./types.js";

function evalTotalExperience(
  required: RequiredTotalExperience,
  employeeYears: number | null,
  employeeMax: number | null,
): ExperienceEval {
  if (required.minimumYears == null && required.maximumYears == null) return "UNKNOWN";
  if (employeeYears == null) return "VERIFICATION_REQUIRED";
  const lo = employeeYears;
  const hi = employeeMax != null && employeeMax > employeeYears ? employeeMax : employeeYears;
  const reqLo = required.minimumYears ?? 0;
  const reqHi = required.maximumYears ?? Number.POSITIVE_INFINITY;
  if (hi >= reqLo && lo <= reqHi) return "WITHIN_RANGE";
  if (hi < reqLo) return "BELOW_RANGE";
  if (lo > reqHi) return "ABOVE_RANGE";
  return "PARTIAL_ALIGNMENT";
}

function classify(opts: {
  relation: CompetencyRelationKind;
  proficiency: ReturnType<typeof evaluateProficiency>;
  totalExperience: ExperienceEval;
  hasCompetency: boolean;
}): MatchClassification {
  if (!opts.hasCompetency || opts.relation === "UNRELATED" || opts.relation === "RELATED_COMPETENCY") {
    if (opts.relation === "RELATED_COMPETENCY") return "UPSKILLING_CANDIDATE";
    return "NOT_MATCHED";
  }
  if (opts.totalExperience === "VERIFICATION_REQUIRED") return "VERIFICATION_REQUIRED";
  if (opts.proficiency === "GAP_TWO_PLUS" || opts.proficiency === "GAP_ONE") return "PROFICIENCY_GAP";
  if (opts.proficiency === "INCOMPATIBLE_FRAMEWORK" || opts.proficiency === "MISSING") return "PROFICIENCY_GAP";
  if (opts.totalExperience === "BELOW_RANGE") return "POTENTIAL_MATCH";
  if (
    (opts.relation === "EXACT" || opts.relation === "APPROVED_ALIAS") &&
    (opts.proficiency === "EXACT" || opts.proficiency === "EXCEEDS") &&
    (opts.totalExperience === "WITHIN_RANGE" || opts.totalExperience === "UNKNOWN" || opts.totalExperience === "ABOVE_RANGE")
  ) {
    return "STRONG_MATCH";
  }
  if (opts.proficiency === "EXACT" || opts.proficiency === "EXCEEDS") return "POTENTIAL_MATCH";
  return "UPSKILLING_CANDIDATE";
}

export function buildCompetencyExplain(opts: {
  required: RequiredCompetency | null;
  requiredExperience: RequiredTotalExperience;
  held: ParsedCompetency | null;
  relation: CompetencyRelationKind;
  employeeTotalExperience: number | null;
  employeeExperienceMax: number | null;
}): CompetencyMatchExplain {
  const reqProf: ParsedProficiency = {
    framework: opts.required?.proficiencyFramework ?? null,
    level: opts.required?.minimumProficiencyLevel ?? null,
    code: opts.required?.proficiencyCode ?? null,
  };
  const heldProf: ParsedProficiency = {
    framework: opts.held?.proficiencyFramework ?? null,
    level: opts.held?.proficiencyLevel ?? null,
    code: opts.held?.proficiencyCode ?? null,
  };
  const proficiency = opts.held ? evaluateProficiency(reqProf, heldProf) : "MISSING";
  const totalExperience = evalTotalExperience(
    opts.requiredExperience,
    opts.employeeTotalExperience,
    opts.employeeExperienceMax,
  );
  const relation = opts.held ? opts.relation : "UNRELATED";
  const classification = classify({
    relation,
    proficiency,
    totalExperience,
    hasCompetency: Boolean(opts.held),
  });

  const reqName = opts.required?.normalizedName ?? "Not specified";
  const empName = opts.held?.normalizedName ?? "Not held";
  const category: CompetencyCategory | "NOT_RESTRICTED" = opts.held?.category ?? "NOT_RESTRICTED";
  const compExp =
    opts.held && opts.held.experience.operator !== "UNKNOWN"
      ? formatExperience(opts.held.experience)
      : "Unknown";

  const comparison: CompetencyComparisonRow[] = [
    {
      attribute: "Competency",
      requirement: reqName,
      employee: empName,
      result: relation === "EXACT" || relation === "APPROVED_ALIAS" ? "Exact" : relation.replace(/_/g, " ").toLowerCase(),
    },
    {
      attribute: "Proficiency",
      requirement: proficiencyLabel(reqProf),
      employee: proficiencyLabel(heldProf),
      result: proficiency.replace(/_/g, " ").toLowerCase(),
    },
    {
      attribute: "Total experience",
      requirement: formatExperience(opts.requiredExperience),
      employee:
        opts.employeeTotalExperience == null
          ? "Unverified"
          : opts.employeeExperienceMax != null && opts.employeeExperienceMax > opts.employeeTotalExperience
            ? `${opts.employeeTotalExperience}–${opts.employeeExperienceMax} years`
            : `${opts.employeeTotalExperience} years`,
      result: totalExperience.replace(/_/g, " ").toLowerCase(),
    },
    {
      attribute: "Competency experience",
      requirement: "Not specified",
      employee: compExp,
      result: opts.held && opts.held.experience.operator !== "UNKNOWN" ? "Recorded" : "Unknown",
    },
    {
      attribute: "Competency category",
      requirement: "Not restricted",
      employee: category === "NOT_RESTRICTED" ? "—" : category === "PRIMARY" ? "Primary" : "Secondary",
      result: opts.held ? "Eligible" : "Missing",
    },
  ];

  const parts: string[] = [];
  if (opts.held && opts.required) {
    const cat = opts.held.category === "SECONDARY" ? "as a secondary competency" : "as a primary competency";
    const profBit =
      proficiency === "EXCEEDS"
        ? `at ${proficiencyLabel(heldProf)} proficiency, exceeding the required ${proficiencyLabel(reqProf)}`
        : proficiency === "EXACT"
          ? `at ${proficiencyLabel(heldProf)} proficiency, matching the required level`
          : proficiency.startsWith("GAP")
            ? `at ${proficiencyLabel(heldProf)} proficiency, below the required ${proficiencyLabel(reqProf)}`
            : `with proficiency ${proficiencyLabel(heldProf)} vs required ${proficiencyLabel(reqProf)}`;
    parts.push(`The employee possesses ${opts.held.normalizedName} ${cat} ${profBit}.`);
  } else if (opts.required) {
    parts.push(`The employee does not hold the required competency ${opts.required.normalizedName}.`);
  }
  if (totalExperience === "WITHIN_RANGE" && opts.employeeTotalExperience != null) {
    parts.push(
      `The employee has ${opts.employeeTotalExperience} years of total professional experience, satisfying the required ${formatExperience(opts.requiredExperience)} range.`,
    );
  } else if (totalExperience === "BELOW_RANGE") {
    parts.push(`Total professional experience is below the required ${formatExperience(opts.requiredExperience)} range.`);
  } else if (totalExperience === "VERIFICATION_REQUIRED") {
    parts.push("Total professional experience is unverified on the talent pool record.");
  }
  if (opts.held && opts.held.experience.operator !== "UNKNOWN") {
    parts.push(`Recorded ${opts.held.normalizedName} experience: ${formatExperience(opts.held.experience)}.`);
  }

  const mandatoryGaps: string[] = [];
  if (!opts.held && opts.required) mandatoryGaps.push(opts.required.normalizedName);
  if (proficiency === "GAP_ONE" || proficiency === "GAP_TWO_PLUS" || proficiency === "MISSING") {
    if (opts.required) mandatoryGaps.push(`Proficiency ${proficiencyLabel(reqProf)}`);
  }

  return {
    classification,
    relation,
    proficiency,
    totalExperience,
    competencyExperience: opts.held && opts.held.experience.operator !== "UNKNOWN" ? "RECORDED" : "NOT_SPECIFIED",
    category,
    explanation: parts.join(" "),
    comparison,
    mandatoryGaps,
    evidenceComplete: Boolean(opts.held?.proficiencyCode) && totalExperience !== "VERIFICATION_REQUIRED",
  };
}
