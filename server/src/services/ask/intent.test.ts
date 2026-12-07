import { describe, expect, it } from "vitest";
import { SkillIndex } from "../skills/normalizer.js";
import { bareOpenRgsQuestion, bestAccountName, extractAccountPhrase, matchRgsTokens, parseIntentRules } from "./intent.js";

const emptyIndex = new SkillIndex([], []);

describe("account phrase", () => {
  it("reads the customer after from", () => {
    expect(extractAccountPhrase("how many open requirements from Humana")).toBe("Humana");
    expect(extractAccountPhrase("how many open requirement from Humana")).toBe("Humana");
    expect(extractAccountPhrase("open RGS for Becton Dickinson")).toBe("Becton Dickinson");
    expect(extractAccountPhrase("is there any open requirement for humana for dynatrace e3")).toBe("humana");
  });

  it("ignores an overview that names no customer", () => {
    expect(extractAccountPhrase("Give me an overview of open requirements")).toBeNull();
    expect(extractAccountPhrase("account breakups of open positions")).toBeNull();
  });

  it("counts how many open RGS as the whole active book", () => {
    expect(bareOpenRgsQuestion("How many open RGS")).toBe(true);
    expect(bareOpenRgsQuestion("how many open requirements")).toBe(true);
    expect(bareOpenRgsQuestion("how many open requirements from Humana")).toBe(false);
    expect(bareOpenRgsQuestion("how many rgs with status open")).toBe(false);
  });

  it("treats a typed RGS number as the Request Id", () => {
    const rows = [
      { rgsId: "REQ-100", requestId: "558812" },
      { rgsId: "558812", requestId: "770021" },
    ];
    expect(matchRgsTokens(["558812"], rows)).toEqual(["REQ-100"]);
    expect(matchRgsTokens(["770021"], rows)).toEqual(["558812"]);
    expect(matchRgsTokens(["REQ-100"], rows)).toEqual(["REQ-100"]);
  });

  it("prefers the stored customer name that matches the phrase", () => {
    expect(bestAccountName("Humana", ["Humana Inc", "Humana Pharmacy", "Other"])).toBe("Humana Inc");
    expect(bestAccountName("Humana", ["Humana", "Humana Pharmacy"])).toBe("Humana");
  });

  it("reads available talent-pool headcount as POOL / bench", () => {
    const intent = parseIntentRules("How many people in the talent pool are available?", emptyIndex);
    expect(intent.kind).toBe("POOL");
    expect(intent.availableOnly).toBe(true);
    expect(intent.statuses).toEqual(["BENCH"]);
  });
});
