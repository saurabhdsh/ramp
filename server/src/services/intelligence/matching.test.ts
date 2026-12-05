import { describe, expect, it } from "vitest";
import { interpretRequirement } from "./interpret.js";
import { applyIntelligenceToRequirementInput, explainMatchAgainstIntelligence } from "./matching.js";
import { MEDTRONIC_REFERENCE_RAW } from "./fixtures/medtronicReference.js";
import { alignTalentSkillText, profileLooksLikeAutomationSpecialist } from "./talentAlign.js";
import type { MatchOutcome } from "../matching/engine.js";
import type { SkillIndex } from "../skills/normalizer.js";

describe("intelligence matching bridge", () => {
  const { intelligence } = interpretRequirement({ raw: MEDTRONIC_REFERENCE_RAW });

  it("applies soft experience floor from narrative vs band", () => {
    const base = {
      id: "1",
      rgsId: "2189006",
      title: "Developer",
      location: null,
      country: null,
      workMode: null,
      minExperience: 6,
      maxExperience: 8,
      grade: null,
      startDate: null,
      skills: [],
    };
    const next = applyIntelligenceToRequirementInput(base, intelligence);
    expect(next.minExperience).toBe(5);
    expect(next.maxExperience).toBe(8);
    expect(next.title).toMatch(/Automation Tester/i);
  });

  it("exposes mandatory gaps separately from aggregated score", () => {
    const outcome: MatchOutcome = {
      profileId: "p1",
      score: 92,
      tier: "STRONG",
      mandatoryCoverage: 0.5,
      components: [
        { key: "mandatory", label: "Mandatory", score: 0.5, weight: 45, detail: "partial" },
        { key: "experience", label: "Experience", score: 1, weight: 15, detail: "ok" },
        { key: "location", label: "Location", score: 1, weight: 10, detail: "ok" },
        { key: "availability", label: "Availability", score: 1, weight: 10, detail: "ok" },
        { key: "desired", label: "Desired", score: 1, weight: 10, detail: "ok" },
        { key: "grade", label: "Grade", score: 1, weight: 10, detail: "ok" },
      ],
      skills: [
        { skillId: "s1", name: "Selenium", importance: "MANDATORY", kind: "missing", credit: 0 },
        { skillId: "s2", name: "Java", importance: "MANDATORY", kind: "exact", credit: 1, proficiency: 4 },
      ],
      matched: ["Java"],
      partial: [],
      gaps: ["Selenium"],
      flags: [],
    };
    const fit = explainMatchAgainstIntelligence(outcome, intelligence, {
      designation: "QA Automation Engineer",
      totalExperience: 6,
      location: "Bhubaneswar",
      status: "BENCH",
    });
    expect(fit.mandatoryGaps).toContain("Selenium");
    expect(fit.overallRecommendation).toBeLessThan(outcome.score);
    expect(fit.rankReason).toMatch(/mandatory skill gap/i);
    expect(fit.functionalRoleFit).toBeGreaterThanOrEqual(75);
  });
});

describe("talent alignment", () => {
  const fakeIndex = {
    resolve: (t: string) => (/selenium/i.test(t) ? "sk-selenium" : null),
    name: (id: string) => (id === "sk-selenium" ? "Selenium" : id),
    split: (text: string | null) =>
      String(text ?? "")
        .split(/[,;]/)
        .map((t) => t.trim())
        .filter(Boolean)
        .map((token) => ({ raw: token, token })),
  } as unknown as SkillIndex;

  it("resolves selenium aliases without inventing skills", () => {
    const aligned = alignTalentSkillText("Selenium WebDriver, UnknownToolX", fakeIndex);
    expect(aligned[0].canonicalName).toBe("Selenium");
    expect(aligned[0].method).toBe("alias");
    expect(aligned[1].method).toBe("unresolved");
  });

  it("recognises automation specialist profiles", () => {
    expect(profileLooksLikeAutomationSpecialist("SDET", ["Java", "Selenium"])).toBe(true);
    expect(profileLooksLikeAutomationSpecialist("Developer", ["Java", "Spring Boot"])).toBe(false);
  });
});
