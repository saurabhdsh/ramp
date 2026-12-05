/**
 * Bridges Requirement Intelligence into the matching engine inputs and explainability.
 */
import type { SkillImportance } from "../../generated/prisma/client.js";
import type { MatchOutcome, RequirementInput } from "../matching/engine.js";
import { experienceMatchBounds } from "./experience.js";
import type { RequirementIntelligence, StaffingContext } from "./types.js";

export type FitBreakdown = {
  technicalFit: number;
  functionalRoleFit: number;
  experienceAlignment: number;
  locationDeliveryAlignment: number;
  availabilityFulfilment: number;
  evidenceCompleteness: number;
  overallRecommendation: number;
  mandatoryGaps: string[];
  satisfied: string[];
  uncertain: string[];
  verify: string[];
  rankReason: string;
  staffingContext: StaffingContext | null;
};

export function applyIntelligenceToRequirementInput(
  base: RequirementInput,
  intel: RequirementIntelligence | null | undefined,
): RequirementInput {
  if (!intel) return base;
  const bounds = experienceMatchBounds(intel.experience);
  // Soft floor for ranking: use lower of structured/narrative; keep structured max as soft ceiling signal only
  const minExperience = bounds.softMin ?? base.minExperience;
  const maxExperience = bounds.max ?? base.maxExperience;

  // Prefer functional role in title for explainability without destroying skills
  const title =
    intel.role.roleConflict && intel.role.functionalRole.value
      ? intel.role.functionalRole.value
      : base.title;

  return {
    ...base,
    title,
    minExperience,
    maxExperience,
    location: intel.location.workLocation.value ?? intel.location.branch.value ?? base.location,
    country: intel.location.country.value ?? base.country,
    workMode: intel.location.deliveryModel.value ?? base.workMode,
  };
}

export function explainMatchAgainstIntelligence(
  outcome: MatchOutcome,
  intel: RequirementIntelligence | null | undefined,
  profile: { designation: string | null; totalExperience: number | null; location: string | null; status: string },
): FitBreakdown {
  const mandatoryGaps = outcome.gaps.filter((g) =>
    outcome.skills.some((s) => s.name === g && s.importance === "MANDATORY"),
  );
  const technicalFit = outcome.components.find((c) => c.key === "mandatory")?.score ?? outcome.mandatoryCoverage;
  const desired = outcome.components.find((c) => c.key === "desired")?.score ?? 0;
  const experienceAlignment = outcome.components.find((c) => c.key === "experience")?.score ?? 0;
  const locationDeliveryAlignment = outcome.components.find((c) => c.key === "location")?.score ?? 0;
  const availabilityFulfilment = outcome.components.find((c) => c.key === "availability")?.score ?? 0;

  let functionalRoleFit = 0.5;
  const functional = intel?.role.functionalRole.value?.toLowerCase() ?? "";
  const designation = (profile.designation ?? "").toLowerCase();
  if (functional && designation) {
    if (designation.includes(functional.split("/")[0].trim().toLowerCase()) || functional.includes(designation)) {
      functionalRoleFit = 1;
    } else if (
      (/test|qa|automation|sdet/.test(functional) && /test|qa|automation|sdet/.test(designation)) ||
      (/develop|engineer/.test(functional) && /develop|engineer/.test(designation))
    ) {
      functionalRoleFit = 0.75;
    } else {
      functionalRoleFit = 0.35;
    }
  } else if (!functional) {
    functionalRoleFit = 0.6;
  }

  const evidenceCompleteness = intel
    ? Math.min(
        1,
        (intel.skills.mandatory.length > 0 ? 0.35 : 0) +
          (intel.role.functionalRole.value ? 0.2 : 0) +
          (intel.experience.structuredBand.value.min != null ? 0.2 : 0) +
          (intel.location.workLocation.value || intel.location.branch.value ? 0.15 : 0) +
          (intel.quality.length === 0 ? 0.1 : 0.05),
      )
    : 0.4;

  // Mandatory gaps cannot be compensated by similarity
  const overallRecommendation =
    mandatoryGaps.length > 0
      ? Math.min(outcome.score / 100, 0.55) * 100
      : outcome.score * 0.7 +
        functionalRoleFit * 15 +
        experienceAlignment * 10 +
        locationDeliveryAlignment * 5;

  const satisfied = [
    ...outcome.matched.map((m) => `Skill: ${m}`),
    experienceAlignment >= 0.8 ? "Experience in acceptable range" : null,
    locationDeliveryAlignment >= 0.8 ? "Location/delivery compatible" : null,
    availabilityFulfilment >= 0.8 ? "Availability supports fulfilment" : null,
    functionalRoleFit >= 0.75 ? "Functional role aligned" : null,
  ].filter(Boolean) as string[];

  const uncertain = [
    ...outcome.partial.map((p) => `Partial skill credit: ${p}`),
    intel?.experience.structuredBand.conflict ? "Experience band vs narrative conflict — verify policy" : null,
    intel?.role.roleConflict ? "Functional role inferred — verify with hiring manager" : null,
  ].filter(Boolean) as string[];

  const verify = [
    ...mandatoryGaps.map((g) => `Confirm mandatory skill: ${g}`),
    availabilityFulfilment < 0.7 ? "Verify availability / release date" : null,
    locationDeliveryAlignment < 0.7 ? "Verify location / relocation willingness" : null,
    profile.status === "ALLOCATED" ? "Profile currently allocated — confirm release window" : null,
  ].filter(Boolean) as string[];

  const staffingContext = intel?.interpretation.staffingContext ?? null;
  const rankReason =
    mandatoryGaps.length > 0
      ? `Ranked lower because mandatory skill gap(s): ${mandatoryGaps.join(", ")}. Semantic similarity does not waive mandatory coverage.`
      : `Ranked by technical fit ${Math.round(technicalFit * 100)}%, functional role ${Math.round(functionalRoleFit * 100)}%, experience ${Math.round(experienceAlignment * 100)}%, location ${Math.round(locationDeliveryAlignment * 100)}%, availability ${Math.round(availabilityFulfilment * 100)}%.`;

  return {
    technicalFit: round(technicalFit * 100),
    functionalRoleFit: round(functionalRoleFit * 100),
    experienceAlignment: round(experienceAlignment * 100),
    locationDeliveryAlignment: round(locationDeliveryAlignment * 100),
    availabilityFulfilment: round(availabilityFulfilment * 100),
    evidenceCompleteness: round(evidenceCompleteness * 100),
    overallRecommendation: round(Math.min(100, overallRecommendation)),
    mandatoryGaps,
    satisfied,
    uncertain,
    verify,
    rankReason,
    staffingContext,
  };
}

const round = (n: number) => Math.round(n * 10) / 10;

export function intelligenceSkillHints(intel: RequirementIntelligence | null | undefined): {
  skillId?: never;
  name: string;
  importance: SkillImportance;
}[] {
  if (!intel) return [];
  return [
    ...intel.skills.mandatory.map((name) => ({ name, importance: "MANDATORY" as const })),
    ...intel.skills.preferred.map((name) => ({ name, importance: "DESIRED" as const })),
  ];
}
