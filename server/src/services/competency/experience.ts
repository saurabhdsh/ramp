import type { ExperienceOperator, ParsedExperience, RequiredTotalExperience } from "./types.js";

const UNKNOWN: ParsedExperience = {
  rawValue: null,
  minimumYears: null,
  maximumYears: null,
  operator: "UNKNOWN",
};

/** Parse competency-embedded or total-experience strings without inventing values. */
export function parseCompetencyExperience(raw: string | null | undefined): ParsedExperience {
  if (raw == null) return { ...UNKNOWN };
  const s = String(raw).trim();
  if (!s || /^(n\/?a|na|nil|none|tbd|not available|-)$/i.test(s)) return { ...UNKNOWN, rawValue: s || null };

  const less = /^<\s*(\d+(?:\.\d+)?)\s*(?:yrs?|years?|y)?$/i.exec(s) ?? /<\s*(\d+(?:\.\d+)?)\s*(?:yrs?|years?|y)\b/i.exec(s);
  if (less) {
    const hi = Number(less[1]);
    return { rawValue: s, minimumYears: 0, maximumYears: hi, operator: "LESS_THAN" };
  }

  const range = /(\d+(?:\.\d+)?)\s*(?:-|–|to|~)\s*(\d+(?:\.\d+)?)\s*(?:yrs?|years?|y)?/i.exec(s);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    // "4 to 4 Years" is an exact point written as a degenerate range
    if (a === b) {
      return { rawValue: s, minimumYears: a, maximumYears: a, operator: "EXACT" };
    }
    return {
      rawValue: s,
      minimumYears: Math.min(a, b),
      maximumYears: Math.max(a, b),
      operator: "RANGE",
    };
  }

  const plus = /(\d+(?:\.\d+)?)\s*\+\s*(?:yrs?|years?|y)?/i.exec(s);
  if (plus) {
    return {
      rawValue: s,
      minimumYears: Number(plus[1]),
      maximumYears: null,
      operator: "AT_LEAST",
    };
  }

  const exact = /(\d+(?:\.\d+)?)\s*(?:yrs?|years?|y)\b/i.exec(s) ?? /^(\d+(?:\.\d+)?)$/.exec(s);
  if (exact) {
    const y = Number(exact[1]);
    return { rawValue: s, minimumYears: y, maximumYears: y, operator: "EXACT" };
  }

  return { ...UNKNOWN, rawValue: s };
}

/** Open RGS Column BA — total professional experience range. */
export function parseRequiredTotalExperience(raw: string | null | undefined): RequiredTotalExperience {
  const exp = parseCompetencyExperience(raw);
  return {
    minimumYears: exp.minimumYears,
    maximumYears: exp.maximumYears,
    rawValue: exp.rawValue,
    operator: exp.operator,
  };
}

export function formatExperience(exp: ParsedExperience | RequiredTotalExperience): string {
  if (exp.operator === "UNKNOWN" || (exp.minimumYears == null && exp.maximumYears == null)) return "Unknown";
  if (exp.operator === "LESS_THAN" && exp.maximumYears != null) {
    return exp.maximumYears === 1 ? "Less than 1 year" : `Less than ${exp.maximumYears} years`;
  }
  if (exp.operator === "AT_LEAST" && exp.minimumYears != null) return `At least ${exp.minimumYears} years`;
  if (exp.operator === "RANGE" && exp.minimumYears != null && exp.maximumYears != null) {
    return `${exp.minimumYears}–${exp.maximumYears} years`;
  }
  if (exp.minimumYears != null && exp.maximumYears != null && exp.minimumYears !== exp.maximumYears) {
    return `${exp.minimumYears}–${exp.maximumYears} years`;
  }
  if (exp.minimumYears != null) {
    return exp.minimumYears === 1 ? "1 year" : `${exp.minimumYears} years`;
  }
  return exp.rawValue ?? "Unknown";
}

export function experienceOperatorFromParsed(exp: ParsedExperience): ExperienceOperator {
  return exp.operator;
}
