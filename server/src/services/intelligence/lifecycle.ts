import { blank, cell, evid } from "./evidence.js";
import type { EvidenceField, LifecycleStates, StaffingContext } from "./types.js";

function statusEvid(raw: Record<string, unknown>, column: string, sourceRowId: string | null): EvidenceField {
  const original = cell(raw, column);
  return evid(original, {
    original,
    sourceColumn: column,
    sourceRowId,
    method: original ? "explicit" : "unresolved",
    evidence: original ? [`${column}=${original}`] : [],
    confidence: original ? "high" : "low",
  });
}

/** Separate lifecycle objects — never concatenate into one global status. */
export function interpretLifecycle(raw: Record<string, unknown>, sourceRowId: string | null): LifecycleStates {
  const commercialRaw = cell(raw, "WON/SWON") ?? cell(raw, "Opportunity Stage");
  const commercialCol = cell(raw, "WON/SWON") ? "WON/SWON" : cell(raw, "Opportunity Stage") ? "Opportunity Stage" : "WON/SWON";
  const commercial = evid(commercialRaw, {
    original: commercialRaw,
    sourceColumn: commercialCol,
    sourceRowId,
    method: commercialRaw ? "explicit" : "unresolved",
    evidence: [
      cell(raw, "WON/SWON") ? `WON/SWON=${cell(raw, "WON/SWON")}` : null,
      cell(raw, "Opportunity Stage") ? `Opportunity Stage=${cell(raw, "Opportunity Stage")}` : null,
    ].filter(Boolean) as string[],
    confidence: commercialRaw ? "high" : "low",
  });

  const demandStatus = statusEvid(raw, "Requirement Status", sourceRowId);
  const internal = cell(raw, "Internal Status");
  if (!demandStatus.value && internal) {
    demandStatus.value = internal;
    demandStatus.original = internal;
    demandStatus.sourceColumn = "Internal Status";
    demandStatus.method = "explicit";
    demandStatus.evidence = [`Internal Status=${internal}`];
    demandStatus.confidence = "medium";
  }

  const confirmed =
    cell(raw, "Confirmed Date") ||
    cell(raw, "RGS Confirmed by") ||
    cell(raw, "Reqt Confirmed Name") ||
    cell(raw, "RGS Confirmed by Role");
  const demandConfirmation = evid(confirmed ? "CONFIRMED" : null, {
    original: confirmed,
    sourceColumn: cell(raw, "Confirmed Date")
      ? "Confirmed Date"
      : cell(raw, "RGS Confirmed by")
        ? "RGS Confirmed by"
        : cell(raw, "Reqt Confirmed Name")
          ? "Reqt Confirmed Name"
          : null,
    sourceRowId,
    method: confirmed ? "deterministic" : "unresolved",
    evidence: confirmed ? [`confirmation evidence: ${confirmed}`] : [],
    confidence: confirmed ? "high" : "medium",
  });

  const closed = cell(raw, "Closed Date") || cell(raw, "Reqt Closed Name");
  const cancelled = cell(raw, "Cancelled Date") || cell(raw, "Req Cancelled Reason");
  const fulfilmentValue = cancelled ? "CANCELLED" : closed ? "CLOSED" : "UNFULFILLED";
  const demandFulfilment = evid(fulfilmentValue, {
    original: cancelled ?? closed,
    sourceColumn: cancelled ? "Cancelled Date" : closed ? "Closed Date" : null,
    sourceRowId,
    method: cancelled || closed ? "deterministic" : "deterministic",
    evidence: [
      cancelled ? `Cancelled Date/Reason present` : null,
      closed ? `Closed Date present` : null,
      !cancelled && !closed ? "No closure/cancellation dates — treated as unfulfilled" : null,
    ].filter(Boolean) as string[],
    confidence: "high",
  });

  const proposalStatus =
    cell(raw, "Proposed Associate Status") ?? cell(raw, "Grs Status") ?? cell(raw, "GBAMS RGS Status") ?? cell(raw, "Gbams Status");
  const resourceProposal = evid(proposalStatus, {
    original: proposalStatus,
    sourceColumn: cell(raw, "Proposed Associate Status")
      ? "Proposed Associate Status"
      : cell(raw, "Grs Status")
        ? "Grs Status"
        : cell(raw, "GBAMS RGS Status")
          ? "GBAMS RGS Status"
          : null,
    sourceRowId,
    method: proposalStatus ? "explicit" : "unresolved",
    evidence: proposalStatus ? [`proposal status=${proposalStatus}`] : [],
    confidence: proposalStatus ? "high" : "low",
  });

  const recruitmentLabel = inferRecruitmentStage(raw);
  const recruitment = evid(recruitmentLabel.stage, {
    original: recruitmentLabel.original,
    sourceColumn: recruitmentLabel.column,
    sourceRowId,
    method: recruitmentLabel.stage ? "deterministic" : "unresolved",
    evidence: recruitmentLabel.evidence,
    confidence: recruitmentLabel.stage ? "high" : "low",
  });

  const allocatedId =
    cell(raw, "Confirmed Employee Number") ??
    cell(raw, "GBAMS Confirmed Employee Number") ??
    cell(raw, "Grs Confirmed Employee Number");
  const allocation = evid(allocatedId ? "ALLOCATED_OR_CONFIRMED_RESOURCE" : "NOT_ALLOCATED", {
    original: allocatedId,
    sourceColumn: cell(raw, "Confirmed Employee Number")
      ? "Confirmed Employee Number"
      : cell(raw, "GBAMS Confirmed Employee Number")
        ? "GBAMS Confirmed Employee Number"
        : cell(raw, "Grs Confirmed Employee Number")
          ? "Grs Confirmed Employee Number"
          : null,
    sourceRowId,
    method: "deterministic",
    evidence: allocatedId ? [`confirmed resource id=${allocatedId}`] : ["No confirmed employee number"],
    confidence: "high",
  });

  return {
    commercial,
    demandStatus,
    demandConfirmation,
    demandFulfilment,
    resourceProposal,
    recruitment,
    allocation,
  };
}

function inferRecruitmentStage(raw: Record<string, unknown>): {
  stage: string | null;
  original: string | null;
  column: string | null;
  evidence: string[];
} {
  const proposal = cell(raw, "Proposed Associate Status") ?? "";
  const sub = cell(raw, "Requirement sub status") ?? "";
  const ext = cell(raw, "Requirement external sub status") ?? "";
  const evalFlag = cell(raw, "Cust Evalutn Flag") ?? cell(raw, "Employee Customer Evaluation Flag");
  const blob = `${proposal} ${sub} ${ext}`.toLowerCase();

  if (/offer\s*letter\s*initiated|offer\s*initiated/.test(blob)) {
    return {
      stage: "Offer Letter Initiated",
      original: proposal || sub,
      column: proposal ? "Proposed Associate Status" : "Requirement sub status",
      evidence: [`Matched offer-letter stage in proposal/sub status`],
    };
  }
  if (/offer\s*accept|offer\s*released|offer\s*release/.test(blob)) {
    return { stage: "Offer", original: proposal || sub, column: "Proposed Associate Status", evidence: [proposal || sub] };
  }
  if (/join/.test(blob)) {
    return { stage: "Joining", original: proposal || sub, column: "Proposed Associate Status", evidence: [proposal || sub] };
  }
  if (/select/.test(blob)) {
    return { stage: "Selection", original: proposal || sub, column: "Proposed Associate Status", evidence: [proposal || sub] };
  }
  if (/interview/.test(blob)) {
    return { stage: "Interview", original: proposal || sub, column: "Proposed Associate Status", evidence: [proposal || sub] };
  }
  if (evalFlag && /^(y|yes|true)$/i.test(evalFlag) || /customer evaluation/.test(blob)) {
    return {
      stage: "Customer Evaluation / Screening",
      original: proposal || sub || evalFlag,
      column: evalFlag ? "Cust Evalutn Flag" : "Proposed Associate Status",
      evidence: [`Customer evaluation indicated`],
    };
  }
  if (/screen/.test(blob)) {
    return { stage: "Screening", original: proposal || sub, column: "Proposed Associate Status", evidence: [proposal || sub] };
  }
  if (/propos/.test(blob)) {
    return { stage: "Proposed", original: proposal || sub, column: "Proposed Associate Status", evidence: [proposal || sub] };
  }
  if (/identif/.test(blob)) {
    return { stage: "Candidate Identified", original: proposal || sub, column: "Proposed Associate Status", evidence: [proposal || sub] };
  }
  return { stage: null, original: blank(proposal || sub), column: null, evidence: [] };
}

/**
 * Map demand lifecycle fields to RAMP RequirementStatus.
 * Commercial WON/CLOSED and proposal RECALLED must not alone cancel or fulfil the demand.
 */
export function operationalStatusFromLifecycle(life: LifecycleStates): "OPEN" | "SOURCING" | "PROPOSED" | "ON_HOLD" | "FULFILLED" | "CANCELLED" {
  const fulfil = (life.demandFulfilment.value ?? "").toUpperCase();
  if (fulfil === "CANCELLED") return "CANCELLED";
  if (fulfil === "CLOSED") return "FULFILLED";

  const demand = `${life.demandStatus.value ?? ""} ${life.demandStatus.original ?? ""}`.toLowerCase();
  if (/cancel|withdraw|dropped/.test(demand)) return "CANCELLED";
  if (/hold|pause|freeze|lock/.test(demand)) return "ON_HOLD";
  if (/fulfil|fulfill|filled|complete/.test(demand) && !/closed\s*\/?\s*won|closed-won/.test(demand)) return "FULFILLED";

  const proposal = `${life.resourceProposal.value ?? ""}`.toLowerCase();
  const recruitment = `${life.recruitment.value ?? ""}`.toLowerCase();
  if (/propos|shared|submitted|interview|offer|evaluation|screen/.test(`${demand} ${proposal} ${recruitment}`)) {
    if (/open|yet to propose|not proposed/.test(demand) && !/propos|interview|offer|evaluation/.test(`${proposal} ${recruitment}`)) {
      return "OPEN";
    }
    if (/sourc|progress|working|profiles shared/.test(demand)) return "SOURCING";
    return "PROPOSED";
  }
  if (/sourc|progress|working/.test(demand)) return "SOURCING";
  return "OPEN";
}

export function staffingContextFrom(life: LifecycleStates): StaffingContext {
  if (life.demandFulfilment.value === "CANCELLED" || life.demandFulfilment.value === "CLOSED") return "FULFILLED_OR_CLOSED";
  const recruitment = `${life.recruitment.value ?? ""}`.toLowerCase();
  const proposal = `${life.resourceProposal.value ?? ""}`.toLowerCase();
  const commercial = `${life.commercial.value ?? ""}`.toLowerCase();
  const confirmed = life.demandConfirmation.value === "CONFIRMED";
  const openDemand = !/cancel|closed|fulfil|fulfill/.test(`${life.demandStatus.value ?? ""}`.toLowerCase());

  if (/offer/.test(recruitment) && openDemand) return "CONTINGENCY_SOURCING";
  if (/propos|interview|screen|evaluation/.test(`${proposal} ${recruitment}`) && openDemand) return "ONGOING_FULFILMENT";
  if (confirmed && /won|closed/.test(commercial) && openDemand) return "ONGOING_FULFILMENT";
  if (/pipeline|qualify|solution/.test(commercial) && !confirmed) return "BUSINESS_VERIFICATION";
  return "PRIMARY_SOURCING";
}
