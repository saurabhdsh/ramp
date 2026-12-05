/**
 * Canonical Requirement Intelligence model.
 * Every Open RGS row is interpreted into these business dimensions with evidence.
 */

export const NORMALIZATION_VERSION = "1.0.0";

export type ExtractionMethod = "explicit" | "deterministic" | "inferred" | "unresolved";
export type ConfidenceClass = "high" | "medium" | "low" | "review";

export type EvidenceField<T = string | null> = {
  value: T;
  original: string | null;
  sourceColumn: string | null;
  sourceRowId: string | null;
  method: ExtractionMethod;
  evidence: string[];
  confidence: ConfidenceClass;
  conflict: boolean;
  needsReview: boolean;
};

export type SkillNode = {
  name: string;
  canonicalKey: string;
  kind: "domain" | "capability" | "specialization" | "tool" | "framework" | "platform" | "certification" | "other";
  parentKey: string | null;
  mandatory: boolean;
  preferred: boolean;
  proficiencyLabel: string | null;
  method: ExtractionMethod;
  evidence: string[];
  confidence: ConfidenceClass;
};

export type SkillHierarchyPath = string[];

export type ResourceProposal = {
  resourceId: string | null;
  resourceName: string | null;
  proposalStatus: string | null;
  internalStatus: string | null;
  externalStatus: string | null;
  proposedDate: string | null;
  proposedBy: string | null;
  recalled: boolean;
  sourceColumns: string[];
};

export type RecruitmentEvent = {
  stage: string | null;
  label: string | null;
  date: string | null;
  evaluatorId: string | null;
  evaluatorName: string | null;
  sourceColumns: string[];
};

export type LifecycleStates = {
  commercial: EvidenceField;
  demandStatus: EvidenceField;
  demandConfirmation: EvidenceField;
  demandFulfilment: EvidenceField;
  resourceProposal: EvidenceField;
  recruitment: EvidenceField;
  allocation: EvidenceField;
};

export type ExperienceIntelligence = {
  structuredBand: EvidenceField<{ min: number | null; max: number | null; raw: string | null }>;
  narrativeMin: EvidenceField<number | null>;
  narrativeMax: EvidenceField<number | null>;
  hiringCategory: EvidenceField;
  seniority: EvidenceField;
  incompatible: boolean;
  policyNote: string;
};

export type RoleIntelligence = {
  recordedRole: EvidenceField;
  recordedDesignation: EvidenceField;
  functionalRole: EvidenceField;
  jobTitle: EvidenceField;
  specialization: EvidenceField;
  roleConflict: boolean;
};

export type LocationIntelligence = {
  workLocation: EvidenceField;
  city: EvidenceField;
  country: EvidenceField;
  branch: EvidenceField;
  deliveryModel: EvidenceField;
  geography: EvidenceField;
  remoteEligible: EvidenceField<boolean | null>;
  customerLocationRequired: EvidenceField<boolean | null>;
};

export type CustomerContext = {
  client: EvidenceField;
  clientGroup: EvidenceField;
  industry: EvidenceField;
  businessGroup: EvidenceField;
  businessUnit: EvidenceField;
  account: EvidenceField;
  isu: EvidenceField;
};

export type CommercialOpportunity = {
  opportunityId: EvidenceField;
  opportunityName: EvidenceField;
  projectId: EvidenceField;
  projectName: EvidenceField;
  stage: EvidenceField;
  wonSwon: EvidenceField;
  currency: EvidenceField;
  startDate: EvidenceField;
};

export type DemandIdentity = {
  primaryId: EvidenceField;
  requestId: EvidenceField;
  requirementId: EvidenceField;
  requirementType: EvidenceField;
  requirementCategory: EvidenceField;
  positionsOpen: EvidenceField<number | null>;
  positionsTotal: EvidenceField<number | null>;
  creationDate: EvidenceField;
  startDate: EvidenceField;
  endDate: EvidenceField;
  targetDate: EvidenceField;
  reportedQuarter: EvidenceField;
  priority: EvidenceField;
  staffingReason: EvidenceField;
};

export type DataQualityFinding = {
  code: string;
  severity: "info" | "warning" | "error";
  message: string;
  columns: string[];
};

export type StaffingContext =
  | "PRIMARY_SOURCING"
  | "ONGOING_FULFILMENT"
  | "CONTINGENCY_SOURCING"
  | "BUSINESS_VERIFICATION"
  | "FULFILLED_OR_CLOSED";

export type RequirementIntelligence = {
  normalizationVersion: string;
  sourceFingerprint: string;
  sourceRowKeys: string[];
  provenance: {
    importBatchId: string | null;
    processedAt: string;
    columnCount: number;
    unmappedColumns: string[];
  };
  identity: DemandIdentity;
  customer: CustomerContext;
  commercial: CommercialOpportunity;
  lifecycle: LifecycleStates;
  role: RoleIntelligence;
  skills: {
    hierarchy: SkillHierarchyPath;
    nodes: SkillNode[];
    mandatory: string[];
    preferred: string[];
    primary: string | null;
    serviceArea: string | null;
    technologyCapability: string | null;
  };
  experience: ExperienceIntelligence;
  location: LocationIntelligence;
  proposals: ResourceProposal[];
  recruitment: RecruitmentEvent[];
  interpretation: {
    executiveSummary: string;
    staffingContext: StaffingContext;
    matchReady: boolean;
  };
  quality: DataQualityFinding[];
  ambiguities: string[];
};

export type InterpretedRequirement = {
  intelligence: RequirementIntelligence;
  /** Operational status for RAMP Requirement.status — never derived from commercial WON/CLOSED alone. */
  operationalStatus: "OPEN" | "SOURCING" | "PROPOSED" | "ON_HOLD" | "FULFILLED" | "CANCELLED";
};
