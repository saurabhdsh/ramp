import { dictionaryCoverage, lookupColumn } from "./dictionary.js";
import { blank, cell, evid, num, titleCaseCity, yn } from "./evidence.js";
import { interpretExperience } from "./experience.js";
import { sourceFingerprint } from "./fingerprint.js";
import { interpretLifecycle, operationalStatusFromLifecycle, staffingContextFrom } from "./lifecycle.js";
import { interpretRoles } from "./roles.js";
import { interpretSkills } from "./skills.js";
import {
  NORMALIZATION_VERSION,
  type DataQualityFinding,
  type InterpretedRequirement,
  type RecruitmentEvent,
  type RequirementIntelligence,
  type ResourceProposal,
} from "./types.js";

export type InterpretInput = {
  raw: Record<string, unknown>;
  storedRgsId?: string | null;
  importBatchId?: string | null;
  sourceRowId?: string | null;
};

function proposalsFrom(raw: Record<string, unknown>): ResourceProposal[] {
  const name =
    cell(raw, "Grs Proposed Candidate Name") ?? cell(raw, "Gbams Proposed Name") ?? cell(raw, "Confirmed Employee Name");
  const id =
    cell(raw, "Grs Confirmed Employee Number") ??
    cell(raw, "GBAMS Confirmed Employee Number") ??
    cell(raw, "Confirmed Employee Number") ??
    // Some extracts put resource id only in confirmed fields; proposal-only rows may lack id.
    null;
  const status = cell(raw, "Proposed Associate Status") ?? cell(raw, "Grs Status");
  const recalledCount = num(cell(raw, "Number of Recalled Associate"));
  const recalled = (recalledCount != null && recalledCount > 0) || /recall/i.test(status ?? "");
  if (!name && !id && !status && !recalled) return [];
  return [
    {
      resourceId: id,
      resourceName: name,
      proposalStatus: status,
      internalStatus: cell(raw, "Internal Status"),
      externalStatus: cell(raw, "Requirement external sub status"),
      proposedDate: cell(raw, "Proposed Date"),
      proposedBy: cell(raw, "Proposed By Name"),
      recalled,
      sourceColumns: [
        "Grs Proposed Candidate Name",
        "Gbams Proposed Name",
        "Proposed Associate Status",
        "Number of Recalled Associate",
      ].filter((c) => cell(raw, c)),
    },
  ];
}

function recruitmentFrom(raw: Record<string, unknown>, stage: string | null): RecruitmentEvent[] {
  if (!stage && !cell(raw, "Evaluator Emp Id") && !cell(raw, "Cust Evalutn Flag")) return [];
  return [
    {
      stage,
      label: stage,
      date: cell(raw, "Employee Customer Evaluation Initiated Date") ?? cell(raw, "Proposed Date"),
      evaluatorId: cell(raw, "Evaluator Emp Id"),
      evaluatorName: cell(raw, "Evaluator Emp Name"),
      sourceColumns: ["Proposed Associate Status", "Cust Evalutn Flag", "Employee Customer Evaluation Initiated Date"].filter((c) =>
        cell(raw, c),
      ),
    },
  ];
}

function buildExecutiveSummary(parts: {
  client: string | null;
  functionalRole: string | null;
  serviceArea: string | null;
  primary: string | null;
  location: string | null;
  delivery: string | null;
  commercial: string | null;
  demand: string | null;
  confirmation: string | null;
  recruitment: string | null;
  proposal: string | null;
}): string {
  const who = parts.client ?? "The client";
  const role = parts.functionalRole ?? "a professional";
  const primaryClean = parts.primary?.replace(/\s*\/\s*Automation Testing/i, "").replace(/\s*E\d\b/i, "").trim() ?? null;
  const tool = primaryClean && !role.toLowerCase().includes(primaryClean.toLowerCase().split(/\s+/)[0]) ? ` ${primaryClean}` : "";
  const where = parts.location ? ` in ${parts.location}` : "";
  const delivery = parts.delivery ? `${parts.delivery.toLowerCase()} ` : "";
  let s = `${who} has an ${delivery}${parts.serviceArea ?? "technical"} requirement for an experienced${tool} ${role}${where}.`;

  const commercial = (parts.commercial ?? "").toLowerCase();
  if (/won|closed/.test(commercial)) s += " The commercial opportunity appears to have been won.";
  else if (parts.commercial) s += ` Commercial status: ${parts.commercial}.`;

  if (parts.confirmation === "CONFIRMED") s += " The demand is confirmed";
  else s += " The demand";
  const demand = (parts.demand ?? "OPEN").toUpperCase();
  if (/open|progress|propos|sourc/i.test(demand)) s += " and operationally open.";
  else s += ` with status ${parts.demand}.`;

  if (parts.recruitment) {
    s += ` An associated candidate appears to be progressing through recruitment at the ${parts.recruitment} stage.`;
  } else if (parts.proposal && !/not proposed/i.test(parts.proposal)) {
    s += ` A resource proposal is associated (${parts.proposal}).`;
  }

  s +=
    " This should be treated as a staffing fulfilment requirement rather than an early sales lead unless commercial stage indicates otherwise. " +
    "The system does not conclude that the position is fulfilled, the candidate has joined, or the demand is cancelled unless authoritative demand fields say so.";
  return s;
}

export function interpretRequirement(input: InterpretInput): InterpretedRequirement {
  const raw = input.raw ?? {};
  const sourceRowId =
    input.sourceRowId ??
    cell(raw, "Request Id") ??
    cell(raw, "Requirement Id") ??
    input.storedRgsId ??
    null;

  const headers = Object.keys(raw);
  const coverage = dictionaryCoverage(headers);
  const unmapped = headers.filter((h) => lookupColumn(h).mappingConfidence === "review");

  const lifecycle = interpretLifecycle(raw, sourceRowId);
  const role = interpretRoles(raw, sourceRowId);
  const skills = interpretSkills(raw);
  const experience = interpretExperience(raw, sourceRowId);

  const client = cell(raw, "Customer Name");
  const clientGroup = cell(raw, "Group Customer Name");
  const industry = cell(raw, "Requirement BG / Cluster");
  const delivery = cell(raw, "Onsite/ Offshore");
  const branch = cell(raw, "Rmg Offshore Branch");
  const city = cell(raw, "Requirement City");
  const country = cell(raw, "Requirement Country");
  const workLocation =
    cell(raw, "Requirement Location") ??
    (delivery && /offshore/i.test(delivery) && branch ? `TCS - ${titleCaseCity(branch)}` : null) ??
    city;
  const remoteEligible = null; // never infer remote from offshore

  const requestId = cell(raw, "Request Id");
  const requirementId = cell(raw, "Requirement Id");
  const primaryId = requestId ?? requirementId ?? input.storedRgsId ?? null;

  const proposals = proposalsFrom(raw);
  const recruitment = recruitmentFrom(raw, lifecycle.recruitment.value);

  const quality: DataQualityFinding[] = [];
  if (role.roleConflict) {
    quality.push({
      code: "ROLE_FUNCTIONAL_DIVERGENCE",
      severity: "warning",
      message: `Recorded role "${role.recordedRole.value}" differs from functional role "${role.functionalRole.value}"`,
      columns: ["Role", "Key Responsibilities", "Categorization", "Primary Competency Proficiency Details"],
    });
  }
  if (experience.structuredBand.conflict) {
    quality.push({
      code: "EXPERIENCE_INCONSISTENCY",
      severity: "warning",
      message: `Structured experience band (${experience.structuredBand.original}) differs from narrative experience (min ${experience.narrativeMin.value})`,
      columns: ["Total Experience", "Additional Information", "Key Responsibilities"],
    });
  }
  if (experience.incompatible) {
    quality.push({
      code: "EXPERIENCE_INCOMPATIBLE",
      severity: "error",
      message: "Narrative minimum exceeds structured maximum — genuinely incompatible experience signals",
      columns: ["Total Experience", "Additional Information"],
    });
  }
  if (!skills.mandatory.length && !skills.primary) {
    quality.push({
      code: "MISSING_SKILLS",
      severity: "warning",
      message: "No structured mandatory skills; matching quality may be reduced",
      columns: ["Primary Competency Proficiency Details", "Microskill Proficiency Dtls"],
    });
  }
  if (/won|closed/i.test(lifecycle.commercial.value ?? "") && /open|progress|propos/i.test(lifecycle.demandStatus.value ?? "")) {
    quality.push({
      code: "COMMERCIAL_WON_DEMAND_OPEN",
      severity: "info",
      message: "Commercial opportunity is won/closed while demand remains operationally open — valid coexistence",
      columns: ["WON/SWON", "Opportunity Stage", "Requirement Status"],
    });
  }
  if (proposals.some((p) => p.recalled) && /open|progress|propos/i.test(lifecycle.demandStatus.value ?? "")) {
    quality.push({
      code: "PROPOSAL_RECALLED_DEMAND_OPEN",
      severity: "info",
      message: "Resource proposal recalled while demand remains open — recall is proposal-scoped",
      columns: ["Number of Recalled Associate", "Proposed Associate Status", "Requirement Status"],
    });
  }
  if (/offer/i.test(lifecycle.recruitment.value ?? "") && lifecycle.demandFulfilment.value === "UNFULFILLED") {
    quality.push({
      code: "OFFER_INITIATED_UNFULFILLED",
      severity: "info",
      message: "Recruitment at offer stage while demand remains unfulfilled — contingency sourcing may be appropriate",
      columns: ["Proposed Associate Status", "Requirement Status"],
    });
  }

  const ambiguities: string[] = [];
  for (const n of skills.nodes) {
    if (n.proficiencyLabel && /^E\d$/i.test(n.proficiencyLabel)) {
      ambiguities.push(`Proficiency/classification label "${n.proficiencyLabel}" on "${n.name}" preserved pending business validation`);
    }
  }
  if (unmapped.length) ambiguities.push(`${unmapped.length} column(s) mapped at review confidence`);
  if (!cell(raw, "Requirement Start Date") && cell(raw, "Billing Start Date")) {
    ambiguities.push("Billing Start Date present without Requirement Start Date — target date meaning may be billing rather than staffing start");
  }

  const staffingContext = staffingContextFrom(lifecycle);
  const matchReady = Boolean(
    primaryId &&
      (skills.mandatory.length > 0 || skills.primary || role.functionalRole.value) &&
      lifecycle.demandFulfilment.value === "UNFULFILLED" &&
      !/cancel/i.test(lifecycle.demandStatus.value ?? ""),
  );

  const interpretation = {
    executiveSummary: buildExecutiveSummary({
      client,
      functionalRole: role.functionalRole.value,
      serviceArea: skills.serviceArea,
      primary: skills.primary,
      location: workLocation ?? (branch ? titleCaseCity(branch) : city),
      delivery,
      commercial: lifecycle.commercial.value,
      demand: lifecycle.demandStatus.value,
      confirmation: lifecycle.demandConfirmation.value,
      recruitment: lifecycle.recruitment.value,
      proposal: lifecycle.resourceProposal.value,
    }),
    staffingContext,
    matchReady,
  };

  const intelligence: RequirementIntelligence = {
    normalizationVersion: NORMALIZATION_VERSION,
    sourceFingerprint: sourceFingerprint(raw),
    sourceRowKeys: [primaryId, requirementId, requestId].filter(Boolean) as string[],
    provenance: {
      importBatchId: input.importBatchId ?? null,
      processedAt: new Date().toISOString(),
      columnCount: headers.length,
      unmappedColumns: unmapped,
    },
    identity: {
      primaryId: evid(primaryId, { original: primaryId, sourceColumn: requestId ? "Request Id" : "Requirement Id", sourceRowId, method: primaryId ? "explicit" : "unresolved", evidence: [], confidence: primaryId ? "high" : "low" }),
      requestId: evid(requestId, { original: requestId, sourceColumn: "Request Id", sourceRowId, confidence: requestId ? "high" : "low" }),
      requirementId: evid(requirementId, { original: requirementId, sourceColumn: "Requirement Id", sourceRowId, confidence: requirementId ? "high" : "low" }),
      requirementType: evid(cell(raw, "Requirement Type"), { sourceColumn: "Requirement Type", sourceRowId }),
      requirementCategory: evid(cell(raw, "Requirement Category"), { sourceColumn: "Requirement Category", sourceRowId }),
      positionsOpen: evid(num(cell(raw, "Opportunity Remaining Headcount")), { original: cell(raw, "Opportunity Remaining Headcount"), sourceColumn: "Opportunity Remaining Headcount", sourceRowId }),
      positionsTotal: evid(num(cell(raw, "Opportunity Total Headcount")), { original: cell(raw, "Opportunity Total Headcount"), sourceColumn: "Opportunity Total Headcount", sourceRowId }),
      creationDate: evid(cell(raw, "Requirement creation date") ?? cell(raw, "Request Created On"), { sourceColumn: "Requirement creation date", sourceRowId }),
      startDate: evid(cell(raw, "Requirement Start Date"), { sourceColumn: "Requirement Start Date", sourceRowId }),
      endDate: evid(cell(raw, "Requirement End Date"), { sourceColumn: "Requirement End Date", sourceRowId }),
      targetDate: evid(cell(raw, "Requirement Start Date") ?? cell(raw, "Billing Start Date"), {
        sourceColumn: cell(raw, "Requirement Start Date") ? "Requirement Start Date" : "Billing Start Date",
        sourceRowId,
        method: cell(raw, "Requirement Start Date") ? "explicit" : cell(raw, "Billing Start Date") ? "deterministic" : "unresolved",
        needsReview: !cell(raw, "Requirement Start Date") && Boolean(cell(raw, "Billing Start Date")),
        evidence: !cell(raw, "Requirement Start Date") && cell(raw, "Billing Start Date") ? ["Using Billing Start Date as target date pending validation"] : [],
      }),
      reportedQuarter: evid(cell(raw, "QTR"), { sourceColumn: "QTR", sourceRowId }),
      priority: evid(null, { method: "unresolved", confidence: "low" }),
      staffingReason: evid(cell(raw, "Staffing Reason"), { sourceColumn: "Staffing Reason", sourceRowId }),
    },
    customer: {
      client: evid(client, { sourceColumn: "Customer Name", sourceRowId }),
      clientGroup: evid(clientGroup, { sourceColumn: "Group Customer Name", sourceRowId }),
      industry: evid(industry, { sourceColumn: "Requirement BG / Cluster", sourceRowId }),
      businessGroup: evid(cell(raw, "Horizontal BG / Cluster"), { sourceColumn: "Horizontal BG / Cluster", sourceRowId }),
      businessUnit: evid(cell(raw, "Du Name") ?? cell(raw, "Requirement Child Iou"), { sourceColumn: "Du Name", sourceRowId }),
      account: evid(client, { sourceColumn: "Customer Name", sourceRowId }),
      isu: evid(cell(raw, "Requirement Parent Iou"), { sourceColumn: "Requirement Parent Iou", sourceRowId }),
    },
    commercial: {
      opportunityId: evid(cell(raw, "Opportunity Id"), { sourceColumn: "Opportunity Id", sourceRowId }),
      opportunityName: evid(cell(raw, "Opportunity Name"), { sourceColumn: "Opportunity Name", sourceRowId }),
      projectId: evid(cell(raw, "Project Number"), { sourceColumn: "Project Number", sourceRowId }),
      projectName: evid(cell(raw, "Opportunity Name"), { sourceColumn: "Opportunity Name", sourceRowId }),
      stage: evid(cell(raw, "Opportunity Stage"), { sourceColumn: "Opportunity Stage", sourceRowId }),
      wonSwon: evid(cell(raw, "WON/SWON"), { sourceColumn: "WON/SWON", sourceRowId }),
      currency: evid(cell(raw, "Currency"), { sourceColumn: "Currency", sourceRowId }),
      startDate: evid(cell(raw, "Opportunity Start Date"), { sourceColumn: "Opportunity Start Date", sourceRowId }),
    },
    lifecycle,
    role,
    skills,
    experience,
    location: {
      workLocation: evid(workLocation, { original: workLocation, sourceColumn: "Requirement Location", sourceRowId, method: workLocation ? "deterministic" : "unresolved" }),
      city: evid(city, { sourceColumn: "Requirement City", sourceRowId }),
      country: evid(country, { sourceColumn: "Requirement Country", sourceRowId }),
      branch: evid(branch, { sourceColumn: "Rmg Offshore Branch", sourceRowId }),
      deliveryModel: evid(delivery, { sourceColumn: "Onsite/ Offshore", sourceRowId }),
      geography: evid(cell(raw, "Requirement Geography") ?? cell(raw, "Client Geography"), { sourceColumn: "Requirement Geography", sourceRowId }),
      remoteEligible: evid(remoteEligible, { method: "deterministic", confidence: "high", evidence: ["Remote eligibility is not inferred from Offshore"] }),
      customerLocationRequired: evid(yn(cell(raw, "Is Reqt for Customer Location")), { original: cell(raw, "Is Reqt for Customer Location"), sourceColumn: "Is Reqt for Customer Location", sourceRowId }),
    },
    proposals,
    recruitment,
    interpretation,
    quality,
    ambiguities,
  };

  // Attach dictionary coverage note
  intelligence.provenance = {
    ...intelligence.provenance,
    columnCount: coverage.totalHeaders,
  };

  return {
    intelligence,
    operationalStatus: operationalStatusFromLifecycle(lifecycle),
  };
}

/** Merge multiple source rows that share a demand id into one intelligence + proposal list. */
export function mergeRowIntelligences(rows: InterpretedRequirement[]): InterpretedRequirement {
  if (rows.length === 1) return rows[0];
  const base = rows[0];
  const proposals = rows.flatMap((r) => r.intelligence.proposals);
  const recruitment = rows.flatMap((r) => r.intelligence.recruitment);
  const quality = rows.flatMap((r) => r.intelligence.quality);
  const ambiguities = [...new Set(rows.flatMap((r) => r.intelligence.ambiguities))];
  const sourceRowKeys = [...new Set(rows.flatMap((r) => r.intelligence.sourceRowKeys))];
  return {
    operationalStatus: base.operationalStatus,
    intelligence: {
      ...base.intelligence,
      proposals,
      recruitment,
      quality,
      ambiguities: [...ambiguities, `Merged ${rows.length} source rows sharing demand identity`],
      sourceRowKeys,
    },
  };
}

export function sheetRecord(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return raw as Record<string, unknown>;
}

export { blank };
