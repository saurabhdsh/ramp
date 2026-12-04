import { describe, expect, it } from "vitest";
import { SkillIndex } from "./normalizer.js";
import { asksPhrase, holdsPhrase, requirementPhraseClause, skillClause, skillPhrases } from "./poolSearch.js";

const index = new SkillIndex(
  [
    { id: "py", name: "Python", parentId: null, category: "Language", aliases: [] },
    { id: "e2", name: "Dynatrace E2", parentId: null, category: "Observability", aliases: [] },
    { id: "e3", name: "Dynatrace E3", parentId: null, category: "Observability", aliases: [] },
    { id: "base", name: "Dynatrace", parentId: null, category: "Observability", aliases: [] },
  ],
  [],
);

describe("talent pool skill search", () => {
  it("splits a comma list and keeps each skill", () => {
    expect(skillPhrases("Python, Dynatrace")).toEqual(["Python", "Dynatrace"]);
    expect(skillPhrases("Python, python, Dynatrace E3")).toEqual(["Python", "Dynatrace E3"]);
  });

  it("asks for Dynatrace at E3 or above, including the unbanded skill at that proficiency", () => {
    const text = JSON.stringify(skillClause("Dynatrace E3", index));
    expect(text).toContain("e3");
    expect(text).toContain("base");
    expect(text).not.toContain("e2");
    expect(text).toContain("gte");
  });

  it("finds an open requirement that asks for every comma-separated skill", () => {
    const text = JSON.stringify(requirementPhraseClause("Dynatrace E3", index));
    expect(text).toContain("e3");
    expect(text).toContain("desiredSkillsRaw");
    expect(text).toContain("Request Id");
    expect(text).not.toContain("e2");
    expect(asksPhrase("Dynatrace E4", null, "Dynatrace E3", index)).toBe(true);
    expect(asksPhrase("Dynatrace E2", null, "Dynatrace E3", index)).toBe(false);
    expect(asksPhrase("Python", null, "Python", index)).toBe(true);
  });

  it("explains a row by the skill that met the phrase", () => {
    expect(holdsPhrase("Dynatrace E4", 1, "Dynatrace E3", index)).toBe(true);
    expect(holdsPhrase("Dynatrace E1", 5, "Dynatrace E3", index)).toBe(false);
    expect(holdsPhrase("Python", 3, "Python", index)).toBe(true);
    expect(holdsPhrase("Python", 3, "Dynatrace", index)).toBe(false);
  });
});
