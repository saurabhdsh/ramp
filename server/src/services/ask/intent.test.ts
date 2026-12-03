import { describe, expect, it } from "vitest";
import { bestAccountName, extractAccountPhrase } from "./intent.js";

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

  it("prefers the stored customer name that matches the phrase", () => {
    expect(bestAccountName("Humana", ["Humana Inc", "Humana Pharmacy", "Other"])).toBe("Humana Inc");
    expect(bestAccountName("Humana", ["Humana", "Humana Pharmacy"])).toBe("Humana");
  });
});
