import { parseExperienceRange } from "../ingest/parse.js";
import { cell, evid } from "./evidence.js";
import type { ExperienceIntelligence } from "./types.js";

const NARRATIVE_EXP =
  /(?:(\d+(?:\.\d+)?)\s*(?:\+|plus|\bor\s*more)\s*(?:years?|yrs?)|(?:minimum|min(?:imum)?|at\s*least)\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?)|(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*(?:years?|yrs?))/gi;

export function interpretExperience(raw: Record<string, unknown>, sourceRowId: string | null): ExperienceIntelligence {
  const structuredRaw = cell(raw, "Total Experience");
  const band = parseExperienceRange(structuredRaw);
  const structuredBand = evid(
    { min: band.min, max: band.max, raw: structuredRaw },
    {
      original: structuredRaw,
      sourceColumn: "Total Experience",
      sourceRowId,
      method: structuredRaw ? "explicit" : "unresolved",
      evidence: structuredRaw ? [`Total Experience=${structuredRaw}`] : [],
      confidence: structuredRaw ? "high" : "low",
    },
  );

  const narrative = [cell(raw, "Additional Information"), cell(raw, "Key Responsibilities")].filter(Boolean).join(" ");
  let narrativeMin: number | null = null;
  let narrativeMax: number | null = null;
  const narrativeEvidence: string[] = [];
  if (narrative) {
    for (const m of narrative.matchAll(NARRATIVE_EXP)) {
      if (m[1]) {
        narrativeMin = narrativeMin == null ? Number(m[1]) : Math.min(narrativeMin, Number(m[1]));
        narrativeEvidence.push(`Narrative minimum ${m[1]}+ years`);
      } else if (m[2]) {
        narrativeMin = narrativeMin == null ? Number(m[2]) : Math.min(narrativeMin, Number(m[2]));
        narrativeEvidence.push(`Narrative minimum ${m[2]} years`);
      } else if (m[3] && m[4]) {
        const a = Number(m[3]);
        const b = Number(m[4]);
        narrativeMin = narrativeMin == null ? Math.min(a, b) : Math.min(narrativeMin, a, b);
        narrativeMax = narrativeMax == null ? Math.max(a, b) : Math.max(narrativeMax, a, b);
        narrativeEvidence.push(`Narrative band ${Math.min(a, b)}–${Math.max(a, b)}`);
      }
    }
  }

  const conflict =
    structuredBand.value.min != null &&
    narrativeMin != null &&
    Math.abs(structuredBand.value.min - narrativeMin) >= 1;

  const hiring = cell(raw, "Person Type");
  const internship = cell(raw, "Internship Flag");
  const hiringCategory = evid(hiring, {
    original: hiring,
    sourceColumn: "Person Type",
    sourceRowId,
    method: hiring ? "explicit" : "unresolved",
    evidence: hiring ? [`Person Type=${hiring}`] : [],
    confidence: hiring ? "high" : "low",
  });

  let seniority: string | null = null;
  const desig = (cell(raw, "Required Designation") ?? "").toLowerCase();
  const expLo = structuredBand.value.min ?? narrativeMin;
  if (/consultant|architect/.test(desig) || (expLo != null && expLo >= 10)) seniority = "Senior";
  else if (/assistant\s*consultant|it\s*analyst/.test(desig) || (expLo != null && expLo >= 5)) seniority = "Mid-Senior";
  else if (/system\s*engineer|intern/.test(desig) || internship === "true") seniority = "Junior";
  else if (expLo != null) seniority = expLo >= 8 ? "Senior" : expLo >= 4 ? "Mid" : "Junior";

  const incompatible = Boolean(
    structuredBand.value.max != null &&
      narrativeMin != null &&
      narrativeMin > structuredBand.value.max + 0.01,
  );

  return {
    structuredBand: {
      ...structuredBand,
      conflict,
      needsReview: conflict,
    },
    narrativeMin: evid(narrativeMin, {
      original: narrativeMin != null ? String(narrativeMin) : null,
      sourceColumn: narrativeMin != null ? "Additional Information / Key Responsibilities" : null,
      sourceRowId,
      method: narrativeMin != null ? "inferred" : "unresolved",
      evidence: narrativeEvidence,
      confidence: narrativeMin != null ? "high" : "low",
      conflict,
      needsReview: conflict,
    }),
    narrativeMax: evid(narrativeMax, {
      original: narrativeMax != null ? String(narrativeMax) : null,
      sourceColumn: narrativeMax != null ? "Additional Information / Key Responsibilities" : null,
      sourceRowId,
      method: narrativeMax != null ? "inferred" : "unresolved",
      evidence: narrativeEvidence,
      confidence: narrativeMax != null ? "medium" : "low",
      conflict,
    }),
    hiringCategory,
    seniority: evid(seniority, {
      original: seniority,
      sourceColumn: "Required Designation",
      sourceRowId,
      method: seniority ? "deterministic" : "unresolved",
      evidence: seniority ? [`Derived from designation/experience`] : [],
      confidence: seniority ? "medium" : "low",
    }),
    incompatible,
    policyNote:
      "Structured band and narrative experience are preserved separately. " +
      "Candidates at or above the narrative minimum should not be auto-rejected solely for sitting below the structured band floor " +
      "unless the band is configured as a hard eligibility gate. " +
      "Candidates above the structured maximum should not be auto-rejected unless a mandatory maximum is enforced.",
  };
}

/** Matching policy: soft floor uses the lower of structured min and narrative min when both exist. */
export function experienceMatchBounds(exp: ExperienceIntelligence): { min: number | null; max: number | null; softMin: number | null } {
  const structuredMin = exp.structuredBand.value.min;
  const structuredMax = exp.structuredBand.value.max;
  const narrativeMin = exp.narrativeMin.value;
  const softMin =
    structuredMin != null && narrativeMin != null
      ? Math.min(structuredMin, narrativeMin)
      : structuredMin ?? narrativeMin;
  return { min: structuredMin, max: structuredMax, softMin };
}
