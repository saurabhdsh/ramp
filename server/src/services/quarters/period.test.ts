import { describe, expect, it } from "vitest";
import { fiscalQuarterContaining, parseQuarterLabel, quarterLabel, quarterSpan, rangeLabel } from "./period.js";

describe("financial quarters", () => {
  it("names Q3 27 as October to December 2026", () => {
    expect(quarterLabel(2027, 3)).toBe("Q3 27");
    expect(rangeLabel(2027, 3)).toBe("Oct 2026 – Dec 2026");
    const span = quarterSpan(2027, 3);
    expect(span.startsOn.toISOString()).toBe("2026-10-01T00:00:00.000Z");
    expect(span.endsOn.toISOString()).toBe("2026-12-31T23:59:59.000Z");
  });

  it("reads the quarter people are in today", () => {
    expect(fiscalQuarterContaining(new Date("2026-12-04T00:00:00Z"))).toEqual({ fiscalYear: 2027, quarter: 3 });
    expect(fiscalQuarterContaining(new Date("2027-02-01T00:00:00Z"))).toEqual({ fiscalYear: 2027, quarter: 4 });
  });

  it("accepts the ways a quarter is written", () => {
    expect(parseQuarterLabel("Q3 27")).toEqual({ fiscalYear: 2027, quarter: 3 });
    expect(parseQuarterLabel("q4 fy27")).toEqual({ fiscalYear: 2027, quarter: 4 });
    expect(parseQuarterLabel("Q1 2028")).toEqual({ fiscalYear: 2028, quarter: 1 });
    expect(parseQuarterLabel("quarter")).toBeNull();
  });
});
