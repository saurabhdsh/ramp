export type Tier = "EXACT" | "STRONG" | "PARTIAL" | "STRETCH";
export type Availability = "BENCH" | "RELEASING" | "ALLOCATED" | "NOTICE" | "UNAVAILABLE";
export type Stage = "SHORTLISTED" | "PROPOSED" | "INTERVIEW" | "SELECTED" | "REJECTED" | "WITHDRAWN";

export type Component = { key: string; label: string; score: number; weight: number; detail: string };
export type SkillEvidence = {
  skillId: string;
  name: string;
  importance: "MANDATORY" | "DESIRED";
  kind: "exact" | "specialization" | "parent" | "related" | "missing";
  credit: number;
  via?: string;
  proficiency?: number | null;
  years?: number | null;
  proficiencyCode?: string | null;
  isPrimary?: boolean;
  proficiencyEval?: string;
};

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
  staffingContext: string | null;
};

export type MatchItem = {
  rank: number;
  profileId: string;
  score: number;
  tier: Tier;
  mandatoryCoverage: number;
  components: Component[];
  skills: SkillEvidence[];
  matched: string[];
  partial: string[];
  gaps: string[];
  flags: string[];
  fit?: FitBreakdown;
  profile: { id: string; employeeId: string; name: string; email: string | null; grade: string | null; designation: string | null; totalExperience: number | null; location: string | null; status: Availability; availableFrom: string | null; currentProject: string | null };
  pipeline: { id: string; stage: Stage } | null;
};

export type ProfileCard = {
  profileId: string; employeeId: string; name: string; grade: string | null; designation: string | null; experience: number | null;
  location: string | null; status: Availability; availableFrom: string | null; score: number; tier: Tier; matched: string[]; partial: string[]; gaps: string[]; flags: string[];
};
