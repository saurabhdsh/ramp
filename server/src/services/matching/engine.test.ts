import { describe, expect, it } from "vitest";
import { SkillIndex } from "../skills/normalizer.js";
import { DEFAULT_CONFIG, matchProfile, matchRequirement, scoreExperience, scoreGrade, scoreLocation, scoreAvailability, withoutPracticeSkill, type ProfileInput, type RequirementInput } from "./engine.js";

const skills = [
  { id: "java", name: "Java", parentId: null, category: "Language", aliases: ["core java"] },
  { id: "spring", name: "Spring Framework", parentId: "java", category: "Framework", aliases: ["spring"] },
  { id: "boot", name: "Spring Boot", parentId: "spring", category: "Framework", aliases: ["springboot"] },
  { id: "kafka", name: "Kafka", parentId: null, category: "Middleware", aliases: ["apache kafka"] },
  { id: "rabbit", name: "RabbitMQ", parentId: null, category: "Middleware", aliases: [] },
  { id: "aws", name: "AWS", parentId: null, category: "Cloud", aliases: [] },
  { id: "lambda", name: "AWS Lambda", parentId: "aws", category: "Cloud", aliases: ["lambda"] },
  { id: "k8s", name: "Kubernetes", parentId: null, category: "DevOps", aliases: ["k8s"] },
];
const index = new SkillIndex(skills, [{ fromId: "kafka", toId: "rabbit", weight: 0.5 }]);

const req = (over: Partial<RequirementInput> = {}): RequirementInput => ({
  id: "r1", rgsId: "4519001", title: "Java dev", location: "Pune", country: "India", workMode: null,
  minExperience: 5, maxExperience: 8, grade: "C2", startDate: null,
  skills: [
    { skillId: "java", importance: "MANDATORY", minProficiency: null },
    { skillId: "boot", importance: "MANDATORY", minProficiency: null },
    { skillId: "kafka", importance: "MANDATORY", minProficiency: null },
    { skillId: "aws", importance: "DESIRED", minProficiency: null },
  ],
  ...over,
});

const prof = (id: string, sk: [string, number][], over: Partial<ProfileInput> = {}): ProfileInput => ({
  id, employeeId: id, name: id, grade: "C2", designation: null, totalExperience: 6, location: "Pune", country: "India",
  status: "BENCH", availableFrom: null, isActive: true, experienceMax: null,
  skills: new Map(sk.map(([s, p]) => [s, { proficiency: p, years: null, isPrimary: false }])),
  engagements: [], ...over,
});

describe("skill parsing", () => {
  it("splits messy cells and reads annotations", () => {
    const parsed = index.split("Core Java (5 yrs), SpringBoot / K8s; Apache Kafka - Expert");
    expect(parsed.map((p) => index.resolve(p.token))).toEqual(["java", "boot", "k8s", "kafka"]);
    expect(parsed[0].years).toBe(5);
    expect(parsed[3].proficiency).toBe(5);
  });
  it("scans prose without false positives on short aliases", () => {
    expect(index.scanText("Must know Spring Boot and Apache Kafka, lambda is optional")).toEqual(expect.arrayContaining(["boot", "kafka"]));
    expect(index.scanText("Must know Spring Boot")).not.toContain("spring");
  });
});

describe("matching", () => {
  it("ranks an exact profile above a transferable one", () => {
    const exact = prof("A", [["java", 4], ["boot", 4], ["kafka", 3], ["aws", 3]]);
    const related = prof("B", [["java", 4], ["boot", 4], ["rabbit", 4]]);
    const out = matchRequirement(req(), [related, exact], index, DEFAULT_CONFIG);
    expect(out[0].profileId).toBe("A");
    expect(out[0].tier).toBe("EXACT");
    expect(out[1].partial[0]).toContain("Kafka (via RabbitMQ)");
    expect(out[1].tier).not.toBe("EXACT");
  });
  it("credits a specialisation for the parent skill", () => {
    const p = prof("C", [["java", 4], ["boot", 4], ["kafka", 4], ["lambda", 4]]);
    const m = matchProfile(req(), p, index, DEFAULT_CONFIG)!;
    expect(m.skills.find((s) => s.skillId === "aws")?.kind).toBe("specialization");
  });
  it("excludes profiles below mandatory coverage and allocated people", () => {
    expect(matchProfile(req(), prof("D", [["aws", 5]]), index, DEFAULT_CONFIG)).toBeNull();
    expect(matchProfile(req(), prof("E", [["java", 4], ["boot", 4], ["kafka", 4]], { status: "ALLOCATED" }), index, DEFAULT_CONFIG)).toBeNull();
  });
  it("never returns someone selected for another RGS", () => {
    const p = prof("F", [["java", 4], ["boot", 4], ["kafka", 4]], { engagements: [{ requirementId: "r2", rgsId: "X", stage: "SELECTED" }] });
    expect(matchProfile(req(), p, index, DEFAULT_CONFIG)).toBeNull();
  });
  it("applies SOP gates for city, grade, experience, bench and direct skills", () => {
    const skills: [string, number][] = [["java", 4], ["boot", 4], ["kafka", 4]];
    const city = { ...DEFAULT_CONFIG, sop: { ...DEFAULT_CONFIG.sop, location: "same_city" as const } };
    expect(matchProfile(req(), prof("city-fit", skills), index, city)?.tier).toBe("EXACT");
    expect(matchProfile(req(), prof("city-out", skills, { location: "Chennai" }), index, city)).toBeNull();
    expect(matchProfile(req({ location: "Bengaluru", country: "India" }), prof("alias", skills, { location: "Bangalore" }), index, city)?.profileId).toBe("alias");

    const grade = { ...DEFAULT_CONFIG, sop: { ...DEFAULT_CONFIG.sop, grade: "exact" as const } };
    expect(matchProfile(req(), prof("grade-out", skills, { grade: "C4" }), index, grade)).toBeNull();

    const band = { ...DEFAULT_CONFIG, sop: { ...DEFAULT_CONFIG.sop, experience: "in_band" as const } };
    expect(matchProfile(req(), prof("exp-out", skills, { totalExperience: 3 }), index, band)).toBeNull();
    expect(matchProfile(req(), prof("exp-in", skills, { totalExperience: 6 }), index, band)).not.toBeNull();

    const bench = { ...DEFAULT_CONFIG, sop: { ...DEFAULT_CONFIG.sop, pool: "bench_only" as const } };
    expect(matchProfile(req(), prof("rel", skills, { status: "RELEASING" }), index, bench)).toBeNull();

    const direct = { ...DEFAULT_CONFIG, sop: { ...DEFAULT_CONFIG.sop, mandatoryDirectOnly: true } };
    const via = matchProfile(req(), prof("via", [["java", 4], ["boot", 4], ["rabbit", 4]]), index, direct);
    expect(via?.gaps).toContain("Kafka");
    expect(via?.partial.some((p) => p.includes("Kafka"))).toBe(false);

    const floor = { ...DEFAULT_CONFIG, sop: { ...DEFAULT_CONFIG.sop, minProficiency: 4 } };
    const onlyJava = req({ skills: [{ skillId: "java", importance: "MANDATORY", minProficiency: null }] });
    expect(matchProfile(onlyJava, prof("low", [["java", 2]]), index, floor)).toBeNull();
    expect(matchProfile(onlyJava, prof("high", [["java", 4]]), index, floor)?.tier).toBe("EXACT");
  });
  it("treats a higher band of the same skill as an exact hold", () => {
    const veeva = new SkillIndex(
      [
        { id: "e1", name: "Veeva CRM E1", parentId: null, category: "CRM", aliases: [] },
        { id: "e2", name: "Veeva CRM E2", parentId: null, category: "CRM", aliases: [] },
        { id: "e3", name: "Veeva CRM E3", parentId: null, category: "CRM", aliases: [] },
        { id: "base", name: "Veeva CRM", parentId: null, category: "CRM", aliases: [] },
      ],
      [],
    );
    const asked = req({
      location: null, country: null, grade: null, minExperience: null, maxExperience: null,
      skills: [{ skillId: "e2", importance: "MANDATORY", minProficiency: null }],
    });
    expect(matchProfile(asked, prof("higher", [["e3", 3]]), veeva, DEFAULT_CONFIG)?.tier).toBe("EXACT");
    expect(matchProfile(asked, prof("plain", [["base", 4]]), veeva, DEFAULT_CONFIG)?.tier).toBe("EXACT");
    expect(matchProfile(asked, prof("lower", [["e1", 5]]), veeva, DEFAULT_CONFIG)).toBeNull();
    expect(matchProfile(asked, prof("same", [["e2", 2]]), veeva, DEFAULT_CONFIG)?.tier).toBe("EXACT");
  });
  it("demotes a profile proposed elsewhere out of EXACT", () => {
    const p = prof("G", [["java", 4], ["boot", 4], ["kafka", 4], ["aws", 4]], { engagements: [{ requirementId: "r2", rgsId: "4519002", stage: "PROPOSED" }] });
    const m = matchProfile(req(), p, index, DEFAULT_CONFIG)!;
    expect(m.tier).not.toBe("EXACT");
    expect(m.flags[0]).toContain("4519002");
  });
});

describe("component scorers", () => {
  it("experience", () => {
    expect(scoreExperience(6, 5, 8)?.score).toBe(1);
    expect(scoreExperience(3, 5, 8)?.score).toBe(0.5);
    expect(scoreExperience(null, null, null)).toBeNull();
    // "8-10 Yrs" still overlaps an RGS that asks for 9–12
    expect(scoreExperience(8, 9, 12, 10)?.score).toBe(1);
    expect(scoreExperience(8, 11, 14, 10)?.score).toBe(0.75);
  });
  it("grade ladder", () => {
    expect(scoreGrade("C2", "C2/C3A", DEFAULT_CONFIG.gradeLadder)?.score).toBe(1);
    expect(scoreGrade("C1", "C2", DEFAULT_CONFIG.gradeLadder)?.score).toBe(0.6);
  });
  it("location aliases and clusters", () => {
    expect(scoreLocation("Bangalore", null, "Bengaluru", null, null)?.score).toBe(1);
    expect(scoreLocation("Noida", "India", "Gurgaon", "India", null)?.score).toBe(0.8);
    expect(scoreLocation("Pune", "India", "Any TCS Location", null, null)?.score).toBe(1);
    expect(scoreLocation("Pune", "India", "Chennai", "India", null)?.score).toBe(0.55);
    // Customer country must not pull in people from another country when the branch city is known.
    expect(scoreLocation("Hyderabad", "India", "CHENNAI", "United States", "Offshore")?.score).toBe(0.55);
    expect(scoreLocation("Chennai", "India", "TCS - Chennai", "United States", "Offshore")?.score).toBe(1);
    expect(scoreLocation("Dallas", "USA", "CHENNAI", "United States", "Offshore")?.score).toBe(0.2);
  });
  it("matches any city on a multi-location RGS", () => {
    const multi = "Hyderabad · Pune";
    const pune = scoreLocation("Pune", "India", multi, null, "Offshore");
    expect(pune?.score).toBe(1);
    expect(pune?.detail).toContain("one of");
    expect(scoreLocation("Hyderabad", "India", multi, null, "Offshore")?.score).toBe(1);
    expect(scoreLocation("Chennai", "India", multi, null, "Offshore")?.score).toBe(0.55);
    const skillsOk: [string, number][] = [["java", 4], ["boot", 4], ["kafka", 4]];
    const city = { ...DEFAULT_CONFIG, sop: { ...DEFAULT_CONFIG.sop, location: "same_city" as const } };
    expect(matchProfile(req({ location: multi, country: "India" }), prof("ok", skillsOk, { location: "Pune" }), index, city)?.tier).toBe("EXACT");
    expect(matchProfile(req({ location: multi, country: "India" }), prof("out", skillsOk, { location: "Chennai" }), index, city)).toBeNull();
  });
  it("does not treat the practice name as the skill a role asks for", () => {
    const skills = [
      { skillId: "digital", importance: "MANDATORY" as const },
      { skillId: "adf", importance: "MANDATORY" as const },
    ];
    expect(withoutPracticeSkill(skills, ["digital"])).toEqual([
      { skillId: "digital", importance: "DESIRED" },
      { skillId: "adf", importance: "MANDATORY" },
    ]);
    expect(withoutPracticeSkill([{ skillId: "life", importance: "MANDATORY" }], ["life"])).toEqual([
      { skillId: "life", importance: "MANDATORY" },
    ]);
  });
  it("availability window", () => {
    const start = new Date("2027-01-10");
    expect(scoreAvailability("RELEASING", new Date("2027-01-05"), start, DEFAULT_CONFIG).score).toBe(1);
    expect(scoreAvailability("ALLOCATED", new Date("2027-06-01"), start, DEFAULT_CONFIG).exclude).toBeTruthy();
  });
});
