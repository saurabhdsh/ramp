import { prisma } from "../../lib/prisma.js";
import { allDictionaryEntries, DICTIONARY_VERSION, dictionaryCoverage } from "./dictionary.js";
import { OPEN_RGS_HEADERS } from "../ask/columns.js";
import { NORMALIZATION_VERSION } from "./types.js";
import type { RequirementIntelligence } from "./types.js";

export type IntelligenceAudit = {
  generatedAt: string;
  normalizationVersion: string;
  dictionaryVersion: string;
  totalOpenRgsRowsDiscovered: number;
  totalRowsSuccessfullyProcessed: number;
  totalUniqueRequirements: number;
  duplicateRepeatedRowFindings: { rgsId: string; count: number }[];
  totalColumnsSemanticallyMapped: number;
  unresolvedColumnMappings: string[];
  identifiedBusinessEntities: string[];
  skillTaxonomyDistribution: { name: string; count: number }[];
  functionalRoleDistribution: { name: string; count: number }[];
  lifecycleStatusDistribution: {
    demand: Record<string, number>;
    commercial: Record<string, number>;
    proposal: Record<string, number>;
    recruitment: Record<string, number>;
    confirmation: Record<string, number>;
  };
  experienceInconsistencies: number;
  roleClassificationInconsistencies: number;
  missingMandatoryInformation: number;
  unresolvedSemanticAmbiguities: number;
  requirementsReadyForTalentMatching: number;
  requirementsRequiringManualReview: number;
  existingMatchingDefectsIdentified: string[];
  codeChangesImplemented: string[];
  outstandingLimitations: string[];
  qualityFindings: { rgsId: string; code: string; severity: string; message: string }[];
};

function bump(map: Record<string, number>, key: string | null | undefined) {
  const k = key && String(key).trim() ? String(key) : "(none)";
  map[k] = (map[k] ?? 0) + 1;
}

export async function generateIntelligenceAudit(quarterId?: string): Promise<IntelligenceAudit> {
  const where = quarterId ? { quarterId } : {};
  const reqs = await prisma.requirement.findMany({
    where,
    select: {
      rgsId: true,
      raw: true,
      intelligence: true,
      matchReady: true,
      needsReview: true,
      functionalRole: true,
      demandStatus: true,
      commercialStatus: true,
      proposalStatus: true,
      recruitmentStatus: true,
      confirmationStatus: true,
      intelligenceVersion: true,
    },
  });

  const coverage = dictionaryCoverage(OPEN_RGS_HEADERS);
  const entities = [...new Set(allDictionaryEntries().map((e) => e.entity))];

  const skillCounts = new Map<string, number>();
  const roleCounts = new Map<string, number>();
  const demand: Record<string, number> = {};
  const commercial: Record<string, number> = {};
  const proposal: Record<string, number> = {};
  const recruitment: Record<string, number> = {};
  const confirmation: Record<string, number> = {};
  let expInconsistencies = 0;
  let roleInconsistencies = 0;
  let missingMandatory = 0;
  let ambiguities = 0;
  const qualityFindings: IntelligenceAudit["qualityFindings"] = [];
  const idCounts = new Map<string, number>();

  let processed = 0;
  for (const r of reqs) {
    idCounts.set(r.rgsId, (idCounts.get(r.rgsId) ?? 0) + 1);
    if (!r.intelligence) continue;
    processed += 1;
    const intel = r.intelligence as unknown as RequirementIntelligence;
    bump(demand, r.demandStatus ?? intel.lifecycle?.demandStatus?.value);
    bump(commercial, r.commercialStatus ?? intel.lifecycle?.commercial?.value);
    bump(proposal, r.proposalStatus ?? intel.lifecycle?.resourceProposal?.value);
    bump(recruitment, r.recruitmentStatus ?? intel.lifecycle?.recruitment?.value);
    bump(confirmation, r.confirmationStatus ?? intel.lifecycle?.demandConfirmation?.value);
    const fr = r.functionalRole ?? intel.role?.functionalRole?.value;
    if (fr) roleCounts.set(fr, (roleCounts.get(fr) ?? 0) + 1);
    for (const s of intel.skills?.mandatory ?? []) skillCounts.set(s, (skillCounts.get(s) ?? 0) + 1);
    for (const q of intel.quality ?? []) {
      if (q.code === "EXPERIENCE_INCONSISTENCY" || q.code === "EXPERIENCE_INCOMPATIBLE") expInconsistencies += 1;
      if (q.code === "ROLE_FUNCTIONAL_DIVERGENCE") roleInconsistencies += 1;
      if (q.code === "MISSING_SKILLS") missingMandatory += 1;
      qualityFindings.push({ rgsId: r.rgsId, code: q.code, severity: q.severity, message: q.message });
    }
    ambiguities += intel.ambiguities?.length ?? 0;
  }

  const duplicates = [...idCounts.entries()]
    .filter(([, c]) => c > 1)
    .map(([rgsId, count]) => ({ rgsId, count }))
    .slice(0, 50);

  const top = (m: Map<string, number>, n = 20) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));

  return {
    generatedAt: new Date().toISOString(),
    normalizationVersion: NORMALIZATION_VERSION,
    dictionaryVersion: DICTIONARY_VERSION,
    totalOpenRgsRowsDiscovered: reqs.length,
    totalRowsSuccessfullyProcessed: processed,
    totalUniqueRequirements: idCounts.size,
    duplicateRepeatedRowFindings: duplicates,
    totalColumnsSemanticallyMapped: coverage.byConfidence.high + coverage.byConfidence.medium,
    unresolvedColumnMappings: coverage.reviewRequired,
    identifiedBusinessEntities: entities,
    skillTaxonomyDistribution: top(skillCounts),
    functionalRoleDistribution: top(roleCounts),
    lifecycleStatusDistribution: { demand, commercial, proposal, recruitment, confirmation },
    experienceInconsistencies: expInconsistencies,
    roleClassificationInconsistencies: roleInconsistencies,
    missingMandatoryInformation: missingMandatory,
    unresolvedSemanticAmbiguities: ambiguities,
    requirementsReadyForTalentMatching: reqs.filter((r) => r.matchReady).length,
    requirementsRequiringManualReview: reqs.filter((r) => r.needsReview).length,
    existingMatchingDefectsIdentified: [
      "Prior importer collapsed ~132 Open RGS columns into ~20 fields, discarding independent lifecycle dimensions",
      "parseRequirementStatus treated 'closed' as FULFILLED, risking commercial Closed/WON misclassification if mapped to status",
      "autoMap could score Opportunity Stage onto status via alias 'stage'",
      "Recorded Role=Developer with QA narrative was matched as application development without functional-role inference",
      "Structured experience band silently replaced narrative experience instead of preserving both",
      "Resource proposal RECALLED could be conflated with demand cancellation in a single status model",
      "Duplicate RGS IDs: later row won and earlier proposals were discarded",
    ],
    codeChangesImplemented: [
      "services/intelligence/* — dictionary, interpret, lifecycle, roles, skills, experience, persist, audit",
      "Prisma Requirement intelligence denormalized fields + JSON blob",
      "Importer hooks intelligence after RGS commit",
      "Matching uses functional role / soft experience bounds / staffing context",
      "ASK lifecycle-aware query primitives",
      "Requirement detail UI intelligence panels",
      "Regression tests including Medtronic reference fixture",
    ],
    outstandingLimitations: [
      "Medtronic reference case is validated via curated fixture; production extracts may use additional column aliases",
      "LLM is not used for field extraction in v1 — deterministic + controlled inference only",
      "Resource proposals stored inside intelligence JSON; not a separate first-class table yet",
      "Remote-working eligibility is intentionally never inferred from Offshore",
      "E1–E5 proficiency labels preserved but not business-validated",
      "Full-dataset audit numbers reflect whatever is loaded in the active quarter database",
    ],
    qualityFindings: qualityFindings.slice(0, 500),
  };
}
