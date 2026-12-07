import { describe, expect, it } from "vitest";
import { hasLifecycleSignal, isTalentPoolAsk, parseLifecycleAsk } from "./askPrimitives.js";

describe("lifecycle ask parsing", () => {
  it("does not treat talent-pool questions as RGS location filters", () => {
    const q = "How many people in the talent pool are available?";
    expect(isTalentPoolAsk(q)).toBe(true);
    const filter = parseLifecycleAsk(q);
    expect(filter.locationHint).toBeUndefined();
    expect(hasLifecycleSignal(filter)).toBe(false);
  });

  it("still reads a real city on an RGS lifecycle question", () => {
    const filter = parseLifecycleAsk("open requirements in Hyderabad with no active proposal");
    expect(filter.locationHint).toBe("Hyderabad");
    expect(filter.noActiveProposal).toBe(true);
    expect(hasLifecycleSignal(filter)).toBe(true);
  });

  it("does not treat a plain open-RGS count as lifecycle", () => {
    expect(hasLifecycleSignal(parseLifecycleAsk("How many open requirements from Humana"))).toBe(false);
    expect(hasLifecycleSignal(parseLifecycleAsk("How many open RGS"))).toBe(false);
  });
});
