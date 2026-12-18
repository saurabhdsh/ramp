import { describe, expect, it } from "vitest";
import { SkillIndex } from "../skills/normalizer.js";
import {
  DEFAULT_CONFIG, matchProfile, rankMatches,
  type MatchConfig, type MatchOutcome, type ProfileInput, type RequirementInput,
} from "./engine.js";
import { IndexedMatcher } from "./indexed.js";

const now = new Date("2026-04-01T00:00:00Z");
const day = (offset: number) => new Date(now.getTime() + offset * 86_400_000);
const skill = (id: string, name: string, parentId: string | null = null) =>
  ({ id, name, parentId, category: "Test", aliases: [] });
const index = new SkillIndex([
  skill("java", "Java"), skill("spring", "Spring", "java"), skill("boot", "Spring Boot", "spring"),
  skill("kafka", "Kafka"), skill("rabbit", "RabbitMQ"), skill("sql", "SQL"),
  skill("crm", "Veeva CRM"), skill("e0", "Veeva CRM E0"), skill("e2", "Veeva CRM E2"),
  skill("e4", "VEEVA-CRM (E 4)"), skill("other", "Other"),
], [{ fromId: "kafka", toId: "rabbit", weight: 0.5 }]);

const ask = (skillId: string, minProficiency: number | null = null, importance: "MANDATORY" | "DESIRED" = "MANDATORY") =>
  ({ skillId, minProficiency, importance });
const request = (skills: RequirementInput["skills"], overrides: Partial<RequirementInput> = {}): RequirementInput => ({
  id: "r1", rgsId: "R1", title: "Developer", location: null, country: null, workMode: null,
  grade: null, minExperience: null, maxExperience: null, startDate: null, skills, ...overrides,
});
type Held = [id: string, proficiency?: number | null, primary?: boolean];
const profile = (id: string, held: Held[], overrides: Partial<ProfileInput> = {}): ProfileInput => ({
  id, employeeId: id, name: id, grade: "C2", designation: null, totalExperience: 6, experienceMax: null,
  location: "Pune", country: "India", status: "BENCH", availableFrom: null, isActive: true, engagements: [],
  skills: new Map(held.map(([key, proficiency = 4, isPrimary = false]) => [key, {
    proficiency, years: isPrimary ? 3 : null, isPrimary, proficiencyCode: proficiency == null ? null : `E${proficiency}`,
  }])),
  ...overrides,
});
const policy = (sop: Partial<MatchConfig["sop"]>, overrides: Partial<MatchConfig> = {}): MatchConfig =>
  ({ ...DEFAULT_CONFIG, ...overrides, sop: { ...DEFAULT_CONFIG.sop, ...sop } });

// Keep the oracle independent of candidate selection, counting and top-N maintenance.
function compare(pool: ProfileInput[], requests: RequirementInput[], cfg = DEFAULT_CONFIG, limit = 2) {
  const byId = new Map(pool.map(p => [p.id, p]));
  const expected = requests.map(req => {
    const counts = { EXACT: 0, STRONG: 0, PARTIAL: 0, STRETCH: 0 };
    const all: MatchOutcome[] = [];
    for (const p of pool) {
      const outcome = matchProfile(req, p, index, cfg, now);
      if (!outcome) continue;
      counts[outcome.tier]++;
      all.push(outcome);
    }
    return { counts, ranked: rankMatches(all, byId) };
  });

  const matcher = new IndexedMatcher(pool, index, cfg, now);
  return requests.map((req, i) => {
    const { counts, ranked } = expected[i];
    const full = matcher.match(req, pool.length);
    expect(full.counts, req.id).toStrictEqual(counts);
    expect(full.top, req.id).toStrictEqual(ranked);
    expect(full.evaluated).toBeGreaterThanOrEqual(ranked.length);
    expect(full.evaluated).toBeLessThanOrEqual(pool.length);
    for (const n of [limit, 0]) {
      const result = matcher.match(req, n);
      expect(result.counts, `${req.id} limit=${n}`).toStrictEqual(counts);
      expect(result.top, `${req.id} limit=${n}`).toStrictEqual(ranked.slice(0, n));
    }
    return full;
  });
}

describe("IndexedMatcher vs exhaustive matching", () => {
  it("prunes unrelated profiles at positive coverage, but not at zero coverage", () => {
    const pool = [
      profile("none", []), profile("unrelated", [["other"]]), profile("related", [["rabbit"]]),
      profile("direct", [["kafka"]]), profile("unknown-level", [["kafka", null]]),
      profile("proposed", [["kafka"]], { engagements: [{ requirementId: "r2", rgsId: "R2", stage: "PROPOSED" }] }),
    ];
    const req = request([ask("kafka")]);
    const [sparse] = compare(pool, [req]);
    expect(sparse.evaluated).toBeLessThan(pool.length);
    const [full] = compare(pool, [req, request([])], policy({}, { minMandatoryCoverage: 0, includeStretch: true }));
    expect(full.counts).toStrictEqual({ EXACT: 1, STRONG: 1, PARTIAL: 2, STRETCH: 2 });
    compare([], [req]);
  });

  it("promotes desired-only skills, including reverse relations, and honors the coverage boundary", () => {
    const pool = [profile("held", [["kafka"]]), profile("transferable", [["rabbit"]]), profile("context", [["sql"]])];
    const desired = request([ask("rabbit", null, "DESIRED")]);
    const mixed = request([ask("rabbit"), ask("sql", null, "DESIRED")]);
    compare(pool, [desired, mixed, request([ask("kafka"), ask("sql")])]);
    compare(pool, [desired, mixed], policy({ mandatoryDirectOnly: true }));
    compare(pool, [desired, mixed], policy({}, { minMandatoryCoverage: 0.501 }));
  });

  it("preserves same-base band evidence, named vs stored levels, E0, missing levels and SOP floors", () => {
    const pool = [
      profile("named", [["e4", null, true]]), profile("stored", [["crm", 3.6]]),
      profile("low", [["e0", 5]]), profile("unknown", [["crm", null]]),
      profile("direct-and-higher", [["e2", 5], ["e4", 1]]),
      profile("multiple", [["crm", 4], ["e4", 4, true]]), profile("unlisted", [["Veeva CRM E5"]]),
    ];
    const requests = [request([ask("e2")]), request([ask("crm")]), request([ask("e2", 5)]), request([ask("e0", 0)])];
    compare(pool, requests, policy({}, { minMandatoryCoverage: 0.2, includeStretch: true }));
    compare(pool, requests, policy({ minProficiency: 4, mandatoryDirectOnly: true }));
  });

  it("matches ancestors and descendants at multiple depths; direct-only and floors differ for desired evidence", () => {
    const pool = ["java", "spring", "boot", "rabbit"].map(id => profile(id, [[id], ["sql"]]));
    const requests = [
      request([ask("java")]), request([ask("boot")]), request([ask("spring")]),
      request([ask("boot"), ask("sql"), ask("kafka", null, "DESIRED")]),
    ];
    const cfg = { minMandatoryCoverage: 0.4, includeStretch: true };
    compare(pool, requests, policy({}, cfg));
    compare(pool, requests, policy({ mandatoryDirectOnly: true }, cfg));
    compare(pool, requests, policy({ minProficiency: 3 }, cfg));
  });

  it("keeps pool order for ties across skill lists and the cutoff, after primary and status tie-breaks", () => {
    const pool = [
      profile("secondary", [["sql"]]), profile("releasing", [["java", 4, true]], { status: "RELEASING" }),
      profile("z", [["sql", 4, true]]), profile("a", [["java", 4, true]]),
      profile("b", [["sql", 4, true]]), profile("both", [["java"], ["sql"]]),
    ];
    const [result] = compare(pool, [request([ask("java"), ask("sql")])], DEFAULT_CONFIG, 3);
    expect(result.top.map(m => m.profileId)).toEqual(["both", "z", "a", "b", "releasing", "secondary"]);
  });

  it("rechecks engagements, release windows, past starts and pool rules for each request", () => {
    const person = (id: string, overrides: Partial<ProfileInput>) => profile(id, [["sql"]], overrides);
    const pool = [
      person("selected", { engagements: [{ requirementId: "r1", rgsId: "R1", stage: "SELECTED" }] }),
      person("busy", { engagements: [
        { requirementId: "r1", rgsId: "R1", stage: "INTERVIEW" },
        { requirementId: "r2", rgsId: "R2", stage: "SHORTLISTED" },
        { requirementId: "r3", rgsId: "R3", stage: "PROPOSED" },
      ] }),
      person("soft", { engagements: [{ requirementId: "r2", rgsId: "R2", stage: "SHORTLISTED" }] }),
      person("inactive", { isActive: false }), person("notice", { status: "NOTICE" }),
      person("allocated", { status: "ALLOCATED" }), person("unavailable", { status: "UNAVAILABLE" }),
      ...[30, 31, 60, 61].flatMap(offset => [
        person(`a${offset}`, { status: "ALLOCATED", availableFrom: day(offset) }),
        person(`r${offset}`, { status: "RELEASING", availableFrom: day(offset) }),
      ]),
    ];
    const requests = [request([ask("sql")], { startDate: day(-20) }), request([ask("sql")], { id: "r2", startDate: day(10) })];
    compare(pool, requests);
    for (const poolRule of ["standard", "bench_releasing", "bench_only"] as const) {
      compare(pool, requests, policy({ pool: poolRule }, { includeAllocated: true }));
    }
  });

  it("scores aliases, metro clusters, multi-city, offshore, remote and missing locations with SOP gates", () => {
    const pool = [
      profile("alias", [["sql"]], { location: "Bangalore", totalExperience: 3, experienceMax: 5 }),
      profile("metro", [["sql"]], { location: "Noida", grade: "C1" }),
      profile("local", [["sql"]], { grade: "C3A", totalExperience: 9 }),
      profile("abroad", [["sql"]], { location: "Dallas", country: "USA", grade: "C5" }),
      profile("unknown", [["sql"]], { location: null, country: null, grade: null, totalExperience: null }),
    ];
    const requests = ["Bengaluru · Pune", "Gurgaon", "Chennai", "Any location", null].map(location =>
      request([ask("sql")], { location, country: "United States", workMode: "Offshore" }));
    requests.push(request([ask("sql")], {
      location: "Chennai", workMode: "Remote", grade: "C2/C3A", minExperience: 5, maxExperience: 8,
    }));
    compare(pool, requests);
    compare(pool, requests, policy({ location: "same_city", grade: "exact", experience: "in_band" }));
    compare(pool, requests, policy({ location: "same_country", grade: "within_bands", experience: "tolerance" }));
  });

  it("agrees on seeded randomized pools, requests, weights and cutoffs", () => {
    let seed = 0x51eeda;
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const pick = <T>(options: readonly T[]) => options[Math.floor(random() * options.length)];
    const keys = [...index.meta.keys(), "unknown"];
    const places = [null, "Pune", "Chennai", "Dallas", "Bangalore"];
    const levels = [null, 0, 1, 2, 3, 4, 5];
    for (let round = 0; round < 8; round++) {
      const pool = Array.from({ length: 64 }, (_, i) => profile(`p${i}`,
        keys.filter(() => random() < 0.28).map(id => [id, pick(levels), random() < 0.4]), {
          location: pick(places), grade: pick([null, "C1", "C2", "C4"]), totalExperience: pick([null, 3, 5, 8, 12]),
          status: pick(["BENCH", "BENCH", "RELEASING", "ALLOCATED", "NOTICE"] as const),
          availableFrom: pick([null, day(-1), day(20), day(70)]), isActive: random() < 0.95,
        }));
      const requests = Array.from({ length: 10 }, (_, i) => request(
        keys.filter(() => random() < 0.25).map(id => ask(id, pick(levels), random() < 0.6 ? "MANDATORY" : "DESIRED")),
        { id: `round${round}-r${i}`, location: pick(places), grade: pick([null, "C2"]), minExperience: pick([null, 5]) },
      ));
      compare(pool, requests, policy({
        mandatoryDirectOnly: round % 2 === 0, minProficiency: pick([null, null, 2, 4]),
      }, {
        minMandatoryCoverage: [0, 0.35, 0.5, 1][round % 4], includeStretch: round < 4, includeAllocated: round >= 4,
        weights: { ...DEFAULT_CONFIG.weights, mandatory: pick([0, 25, 45]), availability: pick([0, 10]) },
        thresholds: { exact: 90, strong: 72, partial: 45 },
      }), pick([1, 3, 7, 15]));
    }
  });
});
