/**
 * Reusable semantic query primitives for ASK — lifecycle, skills, roles, gaps.
 * Deterministic DB filters; LLM never invents counts.
 */
import type { Prisma } from "../../generated/prisma/client.js";
import { headerKey } from "../ingest/columns.js";

export type LifecycleAskFilter = {
  commercialWon?: boolean;
  demandOpen?: boolean;
  confirmed?: boolean;
  hasProposal?: boolean;
  noActiveProposal?: boolean;
  recalledProposal?: boolean;
  offerStage?: boolean;
  functionalRoleDiffers?: boolean;
  experienceInconsistent?: boolean;
  staffingContext?: string;
  serviceArea?: string;
  deliveryOffshore?: boolean;
  skillHint?: string;
  locationHint?: string;
};

export function parseLifecycleAsk(question: string): LifecycleAskFilter {
  const q = headerKey(question);
  const f: LifecycleAskFilter = {};
  if (/\b(commercially\s+won|won\s+opportunity|closed\s*\/?\s*won|won\s+but\s+open|won\s+requirements?\s+still\s+open)\b/.test(q)) {
    f.commercialWon = true;
    f.demandOpen = true;
  }
  if (/\bconfirmed\b/.test(q) && /\b(open|demands?|requirements?|rgs)\b/.test(q)) f.confirmed = true;
  if (/\b(no\s+active\s+(resource\s+)?proposal|without\s+proposal|no\s+candidates?\s+proposed)\b/.test(q)) f.noActiveProposal = true;
  else if (/\b(candidates?\s+proposed|resource\s+proposed|have\s+proposals?|with\s+proposals?)\b/.test(q)) f.hasProposal = true;
  if (/\b(recalled(?:\s+\w+){0,3}\s+proposals?|proposals?\s+recalled|recalled\s+but\s+still\s+open)\b/.test(q)) {
    f.recalledProposal = true;
    f.demandOpen = true;
  }
  if (/\b(offer\s*letter|offer\s+stage|offer\s+initiated)\b/.test(q)) f.offerStage = true;
  if (/\b(functional\s+role\s+differs|role\s+differs|recorded\s+role\s+differs)\b/.test(q)) f.functionalRoleDiffers = true;
  if (/\b(inconsistent\s+experience|experience\s+inconsist)\b/.test(q)) f.experienceInconsistent = true;
  if (/\boffshore\b/.test(q)) f.deliveryOffshore = true;
  if (/\bquality\s+engineering\b/.test(q)) f.serviceArea = "Quality Engineering";
  if (/\bselenium\b/.test(q)) f.skillHint = "Selenium";
  if (/\bautomation\s+test/.test(q)) f.skillHint = f.skillHint ?? "Automation";
  // "people in the talent pool" is not a city — only treat short place names as location hints.
  const loc = /\bin\s+([A-Za-z][A-Za-z-]{2,24})(?:\s|$|,|\?)/.exec(question);
  if (loc) {
    const place = loc[1].trim();
    if (!/\b(the|talent|pool|bench|people|person|resources?|team|available|unallocated|open|requirements?|demands?|rgs)\b/i.test(place)) {
      f.locationHint = place;
    }
  }
  if (/\b(contingency|backup\s+talent|offer\s+initiated)\b/.test(q)) f.staffingContext = "CONTINGENCY_SOURCING";
  if (/\bopen\b/.test(q) && /\b(requirement|demand|rgs)\b/.test(q)) f.demandOpen = true;
  return f;
}

/** True when the question is about people in the pool, not Open RGS lifecycle. */
export function isTalentPoolAsk(question: string): boolean {
  const q = question.toLowerCase();
  if (/\b(rgs|requirements?|demands?|openings?|commercially\s+won|proposal|recruitment|offer\s+letter)\b/.test(q)) return false;
  return /\b(talent\s+pool|how many people|number of people|available people|unallocated|on the bench)\b/.test(q)
    || (/\b(how many|count|number of)\b/.test(q) && /\b(available|bench|people|resources)\b/.test(q));
}

export function lifecycleWhere(filter: LifecycleAskFilter, quarterId?: string | null): Prisma.RequirementWhereInput {
  const AND: Prisma.RequirementWhereInput[] = [];
  if (quarterId) AND.push({ quarterId });

  if (filter.demandOpen) {
    AND.push({
      OR: [
        { demandStatus: { contains: "Open", mode: "insensitive" } },
        { demandStatus: { contains: "Progress", mode: "insensitive" } },
        { demandStatus: { contains: "Proposed", mode: "insensitive" } },
        { status: { in: ["OPEN", "SOURCING", "PROPOSED"] } },
      ],
    });
  }
  if (filter.commercialWon) {
    AND.push({
      OR: [
        { commercialStatus: { contains: "WON", mode: "insensitive" } },
        { commercialStatus: { contains: "Closed", mode: "insensitive" } },
        { raw: { path: ["WON/SWON"], string_contains: "WON" } },
      ],
    });
  }
  if (filter.confirmed) {
    AND.push({
      OR: [{ confirmationStatus: "CONFIRMED" }, { confirmationStatus: { contains: "CONFIRM", mode: "insensitive" } }],
    });
  }
  if (filter.hasProposal) {
    AND.push({
      OR: [
        { proposalStatus: { contains: "Propos", mode: "insensitive" } },
        { proposalStatus: { contains: "Screen", mode: "insensitive" } },
        { proposalStatus: { contains: "Evaluation", mode: "insensitive" } },
      ],
      NOT: [{ proposalStatus: { contains: "Not Proposed", mode: "insensitive" } }],
    });
  }
  if (filter.noActiveProposal) {
    AND.push({
      OR: [
        { proposalStatus: null },
        { proposalStatus: { contains: "Not Proposed", mode: "insensitive" } },
        { proposalStatus: { equals: "" } },
      ],
    });
  }
  if (filter.recalledProposal) {
    AND.push({
      OR: [
        { proposalStatus: { contains: "Recall", mode: "insensitive" } },
        { raw: { path: ["Number of Recalled Associate"], gt: 0 } },
      ],
    });
  }
  if (filter.offerStage) {
    AND.push({
      OR: [
        { recruitmentStatus: { contains: "Offer", mode: "insensitive" } },
        { proposalStatus: { contains: "Offer", mode: "insensitive" } },
      ],
    });
  }
  if (filter.functionalRoleDiffers) {
    AND.push({ needsReview: true, functionalRole: { not: null }, recordedRole: { not: null } });
  }
  if (filter.experienceInconsistent) {
    AND.push({ needsReview: true });
  }
  if (filter.staffingContext) {
    AND.push({ staffingContext: filter.staffingContext });
  }
  if (filter.deliveryOffshore) {
    AND.push({
      OR: [
        { workMode: { contains: "Offshore", mode: "insensitive" } },
        { raw: { path: ["Onsite/ Offshore"], equals: "Offshore" } },
      ],
    });
  }
  if (filter.serviceArea) {
    AND.push({
      OR: [
        { raw: { path: ["Categorization"], string_contains: filter.serviceArea } },
        { title: { contains: filter.serviceArea, mode: "insensitive" } },
      ],
    });
  }
  if (filter.skillHint) {
    AND.push({
      OR: [
        { mandatorySkillsRaw: { contains: filter.skillHint, mode: "insensitive" } },
        { title: { contains: filter.skillHint, mode: "insensitive" } },
        { functionalRole: { contains: filter.skillHint, mode: "insensitive" } },
        { raw: { path: ["Primary Competency Proficiency Details"], string_contains: filter.skillHint } },
      ],
    });
  }
  if (filter.locationHint) {
    AND.push({
      OR: [
        { location: { contains: filter.locationHint, mode: "insensitive" } },
        { raw: { path: ["Rmg Offshore Branch"], string_contains: filter.locationHint.toUpperCase() } },
        { raw: { path: ["Requirement City"], string_contains: filter.locationHint } },
      ],
    });
  }

  return AND.length ? { AND } : {};
}

/**
 * Bare "open requirements" is not enough — that is normal Open RGS listing/overview.
 * Lifecycle path needs a real multi-dimensional signal (won, proposal, offer, etc.).
 */
export function hasLifecycleSignal(filter: LifecycleAskFilter): boolean {
  return Boolean(
    filter.commercialWon ||
      filter.confirmed ||
      filter.hasProposal ||
      filter.noActiveProposal ||
      filter.recalledProposal ||
      filter.offerStage ||
      filter.functionalRoleDiffers ||
      filter.experienceInconsistent ||
      filter.staffingContext ||
      filter.serviceArea ||
      filter.skillHint ||
      (filter.locationHint && (filter.demandOpen || filter.deliveryOffshore)),
  );
}
