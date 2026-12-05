import type { AvailabilityStatus, Priority, RequirementStatus } from "../../generated/prisma/client.js";

export type CellValue = string | number | boolean | Date | null;

export function asText(v: CellValue | undefined): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const s = String(v).replace(/ /g, " ").trim();
  return s.length ? s : null;
}

/** "5-8 yrs" → {min:5,max:8}; "8+" → {min:8}; "Min 4" → {min:4}; 6 → {min:6} */
export function parseExperienceRange(v: CellValue | undefined): { min: number | null; max: number | null } {
  if (v === null || v === undefined || v === "") return { min: null, max: null };
  if (typeof v === "number") return { min: v, max: null };
  const s = String(v).toLowerCase().replace(/,/g, ".");
  const range = /(\d+(?:\.\d+)?)\s*(?:-|–|to|~)\s*(\d+(?:\.\d+)?)/.exec(s);
  if (range) {
    const a = Number(range[1]);
    const b = Number(range[2]);
    return { min: Math.min(a, b), max: Math.max(a, b) };
  }
  const plus = /(\d+(?:\.\d+)?)\s*\+/.exec(s);
  if (plus) return { min: Number(plus[1]), max: null };
  const ym = /(\d+)\s*(?:y|yrs?|years?)\s*(\d+)\s*(?:m|mos?|months?)/.exec(s);
  if (ym) return { min: Number(ym[1]) + Number(ym[2]) / 12, max: null };
  const n = /(\d+(?:\.\d+)?)/.exec(s);
  if (n) return { min: Number(n[1]), max: null };
  return { min: null, max: null };
}

export function parseYears(v: CellValue | undefined): number | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return Math.round(v * 10) / 10;
  const s = String(v).toLowerCase();
  const ym = /(\d+)\s*(?:y|yrs?|years?)[\s,]*(\d+)\s*(?:m|mos?|months?)/.exec(s);
  if (ym) return Math.round((Number(ym[1]) + Number(ym[2]) / 12) * 10) / 10;
  const n = /(\d+(?:\.\d+)?)/.exec(s);
  return n ? Number(n[1]) : null;
}

const MONTHS: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };

/** Dates arrive as Date, Excel serials, ISO, "15-Jan-2026", or DD/MM/YYYY (India default). */
export function parseDate(v: CellValue | undefined): Date | null {
  if (v === null || v === undefined || v === "") return null;
  if (v instanceof Date) return isNaN(v.getTime()) ? null : v;
  if (typeof v === "number") {
    if (v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400 * 1000));
    return null;
  }
  const s = String(v).trim();
  if (/^(immediate|immediately|asap|now|bench)$/i.test(s)) return new Date();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (m) return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  m = /^(\d{1,2})[-\s/.]([a-z]{3,4})[a-z]*[-\s/.,]+(\d{2,4})$/i.exec(s);
  if (m && MONTHS[m[2].toLowerCase()] !== undefined) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return new Date(Date.UTC(y, MONTHS[m[2].toLowerCase()], +m[1]));
  }
  m = /^([a-z]{3,4})[a-z]*[-\s/.](\d{1,2}),?[-\s/.](\d{2,4})$/i.exec(s);
  if (m && MONTHS[m[1].toLowerCase()] !== undefined) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    return new Date(Date.UTC(y, MONTHS[m[1].toLowerCase()], +m[2]));
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    let d = +m[1];
    let mo = +m[2];
    if (mo > 12 && d <= 12) [d, mo] = [mo, d]; // clearly MM/DD
    return new Date(Date.UTC(y, mo - 1, d));
  }
  const t = Date.parse(s);
  return isNaN(t) ? null : new Date(t);
}

export function parseInteger(v: CellValue | undefined, fallback: number): number {
  if (typeof v === "number") return Math.max(0, Math.round(v));
  const n = /(\d+)/.exec(String(v ?? ""));
  return n ? Number(n[1]) : fallback;
}

export function parseAvailability(v: CellValue | undefined): AvailabilityStatus {
  const s = String(v ?? "").toLowerCase();
  if (!s) return "BENCH";
  if (/notice|resign|separat|exit/.test(s)) return "NOTICE";
  if (/long leave|maternity|sabbatical|unavailable|inactive|medical/.test(s)) return "UNAVAILABLE";
  if (/releas|roll.?off|rolling|ending|\bro\b/.test(s)) return "RELEASING";
  if (/bench|free|unallocated|available|deployable|pool|idle|non.?billable bench/.test(s)) return "BENCH";
  if (/allocat|billable|deployed|engaged|blocked|earmark|assigned|on project/.test(s)) return "ALLOCATED";
  return "BENCH";
}

export function parseRequirementStatus(v: CellValue | undefined): RequirementStatus {
  const s = String(v ?? "").toLowerCase().trim();
  if (!s) return "OPEN";
  // Commercial Closed/WON or WON must never mark a demand fulfilled.
  if (/closed\s*\/?\s*won|closed-won|\bswon\b|\bwon\b/.test(s) && !/fulfil|fulfill|filled|complete/.test(s)) return "OPEN";
  if (/cancel|withdraw|dropped/.test(s)) return "CANCELLED";
  // "closed" alone may be commercial; only treat as fulfilled with fulfilment language.
  if (/fulfil|fulfill|filled|complete/.test(s)) return "FULFILLED";
  if (/^closed$/.test(s)) return "FULFILLED";
  if (/hold|pause|freeze|lock/.test(s)) return "ON_HOLD";
  if (/propos|shared|submitted|interview|offer/.test(s)) return "PROPOSED";
  if (/sourc|progress|working/.test(s)) return "SOURCING";
  return "OPEN";
}

/** RMG extracts use "Not Available" as an empty cell. */
export function blankIfPlaceholder(v: string | null): string | null {
  if (!v) return null;
  if (/^(not available|n\/a|na|nil|none|tbd|-+|null)$/i.test(v.trim())) return null;
  return v;
}

/**
 * "Deployable" keeps the allocation status. Anything that says the person must not be mapped
 * takes them out of the pool.
 */
export function applyDeployable(status: AvailabilityStatus, mappReason: string | null): AvailabilityStatus {
  if (!mappReason) return status;
  if (/not\s*deployable|non[-\s]?deployable|undeployable|do not map|don't map|cannot be mapped|blocked|resigned|separated|abscond/i.test(mappReason)) return "UNAVAILABLE";
  return status;
}

/** Split a cell that lists several places: "Hyderabad / Pune", "Chennai, Bangalore", "A · B". */
export function splitLocations(text: string | null | undefined): string[] {
  if (!text) return [];
  return String(text)
    .split(/\s*[·•|,/;]\s*|\s+and\s+/i)
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .filter((x) => !/^(not available|n\/a|na|nil|none|tbd|-+|null)$/i.test(x));
}

function locationDedupeKey(place: string): string {
  return place
    .toLowerCase()
    .replace(/^tcs\s*-\s*/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Union location tokens, preserving first-seen spelling. */
export function mergeLocations(...parts: (string | null | undefined)[]): string | null {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of parts) {
    for (const place of splitLocations(part)) {
      const key = locationDedupeKey(place);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      out.push(place);
    }
  }
  return out.length ? out.join(" · ") : null;
}

/**
 * Where the associate will sit. Offshore demand is staffed from RMG branch(es);
 * onsite demand uses the customer city(ies). Multiple places are kept and joined.
 */
export function staffingLocation(workMode: string | null, branch: string | null, city: string | null, fallback: string | null): string | null {
  const mode = workMode ?? "";
  const onsite = /\bonsite\b/i.test(mode) && !/offshore/i.test(mode);
  if (!branch && !city && !fallback) return null;
  // Onsite: customer city(ies) only — do not append the offshore branch.
  // Offshore: RMG branch(es) only — do not append the customer city (e.g. Atlanta).
  if (onsite) return mergeLocations(city) ?? mergeLocations(fallback) ?? mergeLocations(branch);
  return mergeLocations(branch) ?? mergeLocations(fallback) ?? mergeLocations(city);
}

export function parsePriority(v: CellValue | undefined): Priority {
  const s = String(v ?? "").toLowerCase();
  if (/p1|high|critical|urgent|1\b|top/.test(s)) return "P1";
  if (/p3|low|3\b/.test(s)) return "P3";
  return "P2";
}

export function parseList(v: CellValue | undefined): string[] {
  const s = asText(v);
  if (!s) return [];
  return s
    .split(/[,;|\n]+/)
    .map((x) => x.trim())
    .filter(Boolean);
}
