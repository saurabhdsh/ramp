import { describe, expect, it } from "vitest";
import { dictionaryCoverage, allDictionaryEntries } from "./dictionary.js";
import { OPEN_RGS_HEADERS } from "../ask/columns.js";
import { interpretRequirement } from "./interpret.js";
import { MEDTRONIC_REFERENCE_RAW } from "./fixtures/medtronicReference.js";
import { parseLifecycleAsk, hasLifecycleSignal } from "./askPrimitives.js";
import { RELATED_NON_EQUIVALENT } from "./skills.js";
import { autoMap, RGS_FIELDS } from "../ingest/columns.js";
import { parseRequirementStatus } from "../ingest/parse.js";

describe("semantic dictionary", () => {
  it("covers every Open RGS header", () => {
    expect(OPEN_RGS_HEADERS.length).toBe(132);
    const entries = allDictionaryEntries();
    expect(entries.length).toBe(132);
    const coverage = dictionaryCoverage(OPEN_RGS_HEADERS);
    expect(coverage.byConfidence.high + coverage.byConfidence.medium).toBeGreaterThan(120);
  });

  it("maps by header name not position", () => {
    const shuffled = [...OPEN_RGS_HEADERS].reverse();
    const mapping = autoMap(shuffled, RGS_FIELDS);
    expect(mapping.rgsId).not.toBeNull();
    expect(mapping.account).toBe(shuffled.indexOf("Customer Name"));
  });

  it("does not map Opportunity Stage to demand status", () => {
    const headers = ["Opportunity Stage", "Requirement Status", "Request Id", "Customer Name"];
    const mapping = autoMap(headers, RGS_FIELDS);
    expect(mapping.status).toBe(headers.indexOf("Requirement Status"));
  });
});

describe("parseRequirementStatus commercial safety", () => {
  it("does not treat Closed/WON as fulfilled", () => {
    expect(parseRequirementStatus("Closed/WON")).toBe("OPEN");
    expect(parseRequirementStatus("WON")).toBe("OPEN");
    expect(parseRequirementStatus("SWON")).toBe("OPEN");
  });
});

describe("Medtronic reference interpretation", () => {
  const { intelligence, operationalStatus } = interpretRequirement({
    raw: MEDTRONIC_REFERENCE_RAW,
    storedRgsId: "2189006",
  });

  it("preserves recorded Developer and infers Automation Tester / QA", () => {
    expect(intelligence.role.recordedRole.value).toBe("Developer");
    expect(intelligence.role.functionalRole.value).toMatch(/Automation Tester/i);
    expect(intelligence.role.roleConflict).toBe(true);
  });

  it("builds Quality Engineering → Selenium hierarchy", () => {
    expect(intelligence.skills.hierarchy[0]).toMatch(/Quality Engineering/i);
    expect(intelligence.skills.hierarchy.join(" → ")).toMatch(/Selenium/i);
    expect(intelligence.skills.primary).toMatch(/Selenium/i);
  });

  it("preserves E2 proficiency label for review", () => {
    const selenium = intelligence.skills.nodes.find((n) => /selenium/i.test(n.name));
    expect(selenium?.proficiencyLabel?.toUpperCase()).toMatch(/E2/);
    expect(intelligence.ambiguities.some((a) => /E2/i.test(a))).toBe(true);
  });

  it("preserves both experience band and narrative 5+", () => {
    expect(intelligence.experience.structuredBand.value.min).toBe(6);
    expect(intelligence.experience.structuredBand.value.max).toBe(8);
    expect(intelligence.experience.narrativeMin.value).toBe(5);
    expect(intelligence.experience.structuredBand.conflict).toBe(true);
  });

  it("separates commercial WON, demand OPEN, confirmation, proposal, recruitment", () => {
    expect(intelligence.lifecycle.commercial.value).toMatch(/WON/i);
    expect(intelligence.lifecycle.demandStatus.value).toMatch(/OPEN/i);
    expect(intelligence.lifecycle.demandConfirmation.value).toBe("CONFIRMED");
    expect(intelligence.lifecycle.demandFulfilment.value).toBe("UNFULFILLED");
    expect(intelligence.lifecycle.resourceProposal.value).toMatch(/PROPOSED/i);
    expect(intelligence.lifecycle.recruitment.value).toMatch(/Offer Letter Initiated/i);
    expect(operationalStatus).not.toBe("FULFILLED");
    expect(operationalStatus).not.toBe("CANCELLED");
  });

  it("associates resource proposal without concluding fulfilment", () => {
    expect(intelligence.proposals[0]?.resourceName).toMatch(/DEEPA/i);
    expect(intelligence.proposals[0]?.resourceId).toBe("661662");
    expect(intelligence.identity.primaryId.value).toBe("2189006");
    expect(intelligence.identity.requirementId.value).toBe("11002151");
    expect(intelligence.commercial.opportunityId.value).toBe("1886700");
  });

  it("produces executive interpretation and contingency staffing context", () => {
    expect(intelligence.interpretation.executiveSummary).toMatch(/Medtronic/i);
    expect(intelligence.interpretation.executiveSummary).toMatch(/Selenium|Automation|Quality/i);
    expect(intelligence.interpretation.executiveSummary).toMatch(/Bhubaneswar/i);
    expect(intelligence.interpretation.executiveSummary).toMatch(/does not conclude that the position is fulfilled/i);
    expect(intelligence.interpretation.executiveSummary).toMatch(/candidate has joined/i); // disclaimer only
    expect(intelligence.interpretation.staffingContext).toBe("CONTINGENCY_SOURCING");
    expect(intelligence.interpretation.matchReady).toBe(true);
  });

  it("does not infer remote from offshore", () => {
    expect(intelligence.location.deliveryModel.value).toMatch(/Offshore/i);
    expect(intelligence.location.remoteEligible.value).toBeNull();
  });
});

describe("lifecycle coexistence scenarios", () => {
  it("recalled proposal with open demand", () => {
    const { intelligence } = interpretRequirement({
      raw: {
        ...MEDTRONIC_REFERENCE_RAW,
        "Proposed Associate Status": "RECALLED",
        "Number of Recalled Associate": 1,
        "Requirement sub status": "Open - Yet to Propose",
        "Confirmed Employee Number": "Not Available",
        "GBAMS Confirmed Employee Number": "Not Available",
      },
    });
    expect(intelligence.proposals[0]?.recalled).toBe(true);
    expect(intelligence.lifecycle.demandStatus.value).toMatch(/OPEN/i);
    expect(intelligence.lifecycle.demandFulfilment.value).toBe("UNFULFILLED");
    expect(intelligence.quality.some((q) => q.code === "PROPOSAL_RECALLED_DEMAND_OPEN")).toBe(true);
  });

  it("generic role with narrative skills only", () => {
    const { intelligence } = interpretRequirement({
      raw: {
        Role: "Developer",
        Categorization: "Quality Engineering",
        "Sub Categorization": "Test Automation",
        "Primary Competency Proficiency Details": "Not Available",
        "Microskill Proficiency Dtls": "Not Available",
        "Additional Information": "Need Automation Tester/QA with Selenium, 5+ years",
        "Requirement Status": "OPEN",
        "Request Id": "999",
      },
    });
    expect(intelligence.role.functionalRole.value).toMatch(/Automation Tester/i);
    expect(intelligence.skills.mandatory.some((s) => /selenium/i.test(s))).toBe(true);
  });
});

describe("related non-equivalent skills", () => {
  it("lists selenium relations without equating to every tester", () => {
    expect(RELATED_NON_EQUIVALENT.selenium).toContain("manual testing");
    expect(RELATED_NON_EQUIVALENT.selenium).toContain("playwright");
  });
});

describe("ASK lifecycle primitives", () => {
  it("parses multi-dimensional lifecycle questions", () => {
    const f = parseLifecycleAsk("Which commercially won requirements are still open?");
    expect(f.commercialWon).toBe(true);
    expect(f.demandOpen).toBe(true);
    expect(hasLifecycleSignal(f)).toBe(true);

    const offer = parseLifecycleAsk("Which requirements are in the offer-letter stage?");
    expect(offer.offerStage).toBe(true);

    const recalled = parseLifecycleAsk("Which requirements have recalled resource proposals but are still open?");
    expect(recalled.recalledProposal).toBe(true);
    expect(recalled.demandOpen).toBe(true);

    const qe = parseLifecycleAsk("Show confirmed offshore Quality Engineering demands");
    expect(qe.confirmed).toBe(true);
    expect(qe.deliveryOffshore).toBe(true);
    expect(qe.serviceArea).toMatch(/Quality Engineering/i);
  });
});
