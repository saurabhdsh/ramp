import { describe, expect, it } from "vitest";
import { SkillIndex } from "../skills/normalizer.js";
import { DEFAULT_CONFIG, type ProfileInput, type RequirementInput } from "./engine.js";
import { fingerprintFor } from "./fingerprint.js";

const now = new Date("2026-10-01T00:00:00Z");
const taxonomy = (weight = 0.5) => new SkillIndex(
  ["Java", "Spring", "CRM E2", "CRM E3", "SQL", "Kafka"].map((name) => ({
    id: name, name, category: "test", aliases: [], parentId: name === "Spring" ? "Java" : null,
  })),
  [{ fromId: "Kafka", toId: "SQL", weight }],
);
const index = taxonomy();
const employee = (id: string, skill: string): ProfileInput => ({
  id, employeeId: id, name: id, grade: null, designation: null, location: null, country: null,
  totalExperience: 5, experienceMax: null, status: "BENCH", availableFrom: null, isActive: true,
  skills: new Map([[skill, { isPrimary: true, years: null, proficiency: 3 }]]), engagements: [],
});
const req = (skillId: string): RequirementInput => ({
  id: "r1", rgsId: "1", title: "", location: "Pune", country: "India", grade: null, workMode: null,
  startDate: null, minExperience: 4, maxExperience: null,
  skills: [{ skillId, importance: "MANDATORY", minProficiency: null }],
});
const java = employee("A", "Java");
const spring = employee("B", "Spring");
const sql = employee("C", "SQL");
const key = (pool: ProfileInput[]) => fingerprintFor(pool, index, DEFAULT_CONFIG, now, 50);

describe("incremental matching dependencies", () => {
  it("ignores unrelated removals but tracks candidate order, below-cut edits and skill losses", () => {
    const r = req("Java");
    const original = key([sql, java, spring])(r);
    expect(key([java, spring])(r)).toBe(original);
    expect(key([spring, java])(r)).not.toBe(original);
    expect(key([java, { ...spring, grade: "C1" }])(r)).not.toBe(original);
    expect(key([java, employee("B", "SQL")])(r)).not.toBe(original);
    expect(key([java])(r)).not.toBe(original);
  });

  it("includes every route to credit, desired-only asks, and zero-coverage non-holders", () => {
    for (const [asked, held] of [["Java", "Spring"], ["Spring", "Java"], ["CRM E2", "CRM E3"], ["Kafka", "SQL"]]) {
      const r = req(asked);
      r.skills[0].importance = "DESIRED";
      expect(key([employee("new", held)])(r)).not.toBe(key([])(r));
    }
    const any = { ...DEFAULT_CONFIG, minMandatoryCoverage: 0 };
    expect(fingerprintFor([sql], index, any, now, 50)(req("Java")))
      .not.toBe(fingerprintFor([], index, any, now, 50)(req("Java")));
  });

  it("groups identical asks only if their engagement exclusions agree", () => {
    const a = req("Java");
    const b = { ...a, id: "r2", rgsId: "2", title: "Other" };
    const free = key([java]);
    expect(free(a)).toBe(free(b));
    const selected = key([{ ...java, engagements: [{ requirementId: "r1", rgsId: "1", stage: "SELECTED" }] }]);
    expect(selected(a)).not.toBe(selected(b));
    expect(selected(b)).not.toBe(free(b));
    expect(free({ ...b, location: "Delhi" })).not.toBe(free(a));
  });

  it("invalidates on policy, top N, taxonomy and availability boundary changes", () => {
    const r = req("Java");
    const pool: ProfileInput[] = [{ ...java, status: "RELEASING", availableFrom: new Date("2026-10-03") }];
    const original = key(pool)(r);
    expect(fingerprintFor(pool, index, DEFAULT_CONFIG, now, 10)(r)).not.toBe(original);
    expect(fingerprintFor(pool, taxonomy(0.8), DEFAULT_CONFIG, now, 50)(r)).not.toBe(original);
    expect(fingerprintFor(pool, index, { ...DEFAULT_CONFIG, includeStretch: true }, now, 50)(r)).not.toBe(original);
    expect(fingerprintFor(pool, index, DEFAULT_CONFIG, new Date("2026-10-02"), 50)(r)).not.toBe(original);
  });
});
