import { describe, expect, it } from "vitest";
import { formatExperience, parseCompetencyExperience } from "./experience.js";
import { buildCompetencyExplain } from "./explain.js";
import { normalizeCompetencyName } from "./normalize.js";
import { evaluateProficiency, parseProficiencyToken } from "./proficiency.js";
import {
  dedupeCompetencies,
  parseCompetencyToken,
  parseOpenRgsCompetency,
  parseOpenRgsRequirement,
  parseTalentPoolCompetencies,
  splitCompetencyCell,
} from "./parser.js";
import { excelLetterToIndex } from "./index.js";

describe("competency experience parsing", () => {
  it("interprets exact, open-ended, less-than, decimal, range, and missing", () => {
    expect(parseCompetencyExperience("5 Yrs")).toMatchObject({
      minimumYears: 5,
      maximumYears: 5,
      operator: "EXACT",
    });
    expect(parseCompetencyExperience("10+ Yrs")).toMatchObject({
      minimumYears: 10,
      maximumYears: null,
      operator: "AT_LEAST",
    });
    expect(parseCompetencyExperience("<1 Yrs")).toMatchObject({
      minimumYears: 0,
      maximumYears: 1,
      operator: "LESS_THAN",
    });
    expect(parseCompetencyExperience("1.5 Yrs")).toMatchObject({
      minimumYears: 1.5,
      maximumYears: 1.5,
      operator: "EXACT",
    });
    expect(parseCompetencyExperience("4-6 Yrs")).toMatchObject({
      minimumYears: 4,
      maximumYears: 6,
      operator: "RANGE",
    });
    expect(parseCompetencyExperience(null).operator).toBe("UNKNOWN");
    expect(formatExperience(parseCompetencyExperience("<1 Yrs"))).toBe("Less than 1 year");
    expect(formatExperience(parseCompetencyExperience("10+ Yrs"))).toBe("At least 10 years");
  });
});

describe("Talent Pool AA/AB extraction examples", () => {
  it("example 1 — Leadership L-framework with 10+", () => {
    const rows = parseTalentPoolCompetencies(
      "Leadership [L3 10+ Yrs]; Organizing and Planning [L2 10+ Yrs]; Team Skill [L2 10+ Yrs]",
      null,
    );
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatchObject({
      normalizedName: "Leadership",
      proficiencyCode: "L3",
      proficiencyLevel: 3,
      category: "PRIMARY",
      experience: { minimumYears: 10, operator: "AT_LEAST" },
    });
    expect(rows[1].normalizedName).toBe("Organizing and Planning");
    expect(rows[2].proficiencyCode).toBe("L2");
  });

  it("example 2 — E0 is proficiency, not zero years", () => {
    const rows = parseTalentPoolCompetencies("AI and Automation [E0 8 Yrs]; Project Management [E1 10+ Yrs]", null);
    expect(rows[0]).toMatchObject({
      normalizedName: "AI and Automation",
      proficiencyCode: "E0",
      proficiencyLevel: 0,
      experience: { minimumYears: 8, maximumYears: 8, operator: "EXACT" },
    });
    expect(rows[1]).toMatchObject({ proficiencyCode: "E1", experience: { minimumYears: 10, operator: "AT_LEAST" } });
  });

  it("example 3 — Digital practice prefix and AWS acronym", () => {
    const rows = parseTalentPoolCompetencies(
      "Digital : Amazon Web Service(AWS) Cloud Computing [E2 5 Yrs]; Digital : Microservices [E2 7 Yrs]",
      null,
    );
    expect(rows[0].normalizedName).toBe("AWS");
    expect(rows[0]).toMatchObject({ proficiencyCode: "E2", experience: { minimumYears: 5 } });
    expect(rows[1].normalizedName).toBe("Microservices");
    expect(rows[1].experience.minimumYears).toBe(7);
  });

  it("example 4 — AI and Deep Learning with <1 Yrs", () => {
    const rows = parseTalentPoolCompetencies(
      "Digital : Artificial Intelligence(AI) [E2 1 Yrs]; Digital : Deep Learning [E1 <1 Yrs]",
      null,
    );
    expect(rows[0].normalizedName).toBe("Artificial Intelligence");
    expect(rows[0].experience).toMatchObject({ minimumYears: 1, operator: "EXACT" });
    expect(rows[1].normalizedName).toBe("Deep Learning");
    expect(rows[1].experience.operator).toBe("LESS_THAN");
    expect(formatExperience(rows[1].experience)).toBe("Less than 1 year");
  });

  it("example 5 — duplicates with conflicting proficiency; missing experience stays unknown", () => {
    const rows = parseTalentPoolCompetencies(
      "Project Management [E2 4 Yrs]; ERP / CRM Testing [E0]; Project Management [E0 4 Yrs]",
      null,
    );
    expect(rows).toHaveLength(3);
    expect(rows[1].normalizedName).toBe("ERP / CRM Testing");
    expect(rows[1].proficiencyCode).toBe("E0");
    expect(rows[1].experience.operator).toBe("UNKNOWN");
    const { forMatch, conflicts } = dedupeCompetencies(rows);
    const pm = forMatch.find((d) => d.chosen.normalizedName === "Project Management")!;
    expect(pm.chosen.proficiencyCode).toBe("E2");
    expect(conflicts.some((c) => c.normalizedName === "Project Management")).toBe(true);
    expect(forMatch).toHaveLength(2);
  });

  it("example 6 — E0 with 10+ years never upgrades proficiency", () => {
    const row = parseCompetencyToken("Quality Management for Delivery [E0 10+ Yrs]", "PRIMARY");
    expect(row).toMatchObject({
      normalizedName: "Quality Management for Delivery",
      proficiencyCode: "E0",
      proficiencyLevel: 0,
      experience: { minimumYears: 10, operator: "AT_LEAST", maximumYears: null },
    });
  });

  it("secondary competencies participate with same parser", () => {
    const rows = parseTalentPoolCompetencies(null, "Generative AI [E1 2 Yrs]; Digital : Kafka [E0 2 Yrs]; Generative AI [E1 <1 Yrs]");
    expect(rows.every((r) => r.category === "SECONDARY")).toBe(true);
    expect(rows[0]).toMatchObject({ normalizedName: "Generative AI", proficiencyCode: "E1" });
    expect(rows[1].normalizedName).toBe("Kafka");
    expect(rows[2].experience.operator).toBe("LESS_THAN");
  });

  it("does not split protected competency names", () => {
    expect(splitCompetencyCell("ERP / CRM Testing [E0]; Cyber Security - GRC - Data Security [E2 3 Yrs]")).toEqual([
      "ERP / CRM Testing [E0]",
      "Cyber Security - GRC - Data Security [E2 3 Yrs]",
    ]);
    expect(parseCompetencyToken("SQL Server 2012 Integration Services (SSIS) [E2 4 Yrs]").normalizedName).toBe(
      "SQL Server 2012 Integration Services",
    );
    expect(parseCompetencyToken("Personal Lines-Property and Casualty [E1 2 Yrs]").normalizedName).toMatch(/Personal Lines/i);
  });
});

describe("Open RGS soft proficiency labels", () => {
  it("splits Skill - Expert / Proficient without leaving the word on the name", () => {
    expect(parseOpenRgsCompetency("Python - Expert")).toMatchObject({
      normalizedName: "Python",
      proficiencyCode: "E5",
      minimumProficiencyLevel: 5,
    });
    expect(parseOpenRgsCompetency("Angular - Proficient")).toMatchObject({
      normalizedName: "Angular",
      proficiencyCode: "E3",
      minimumProficiencyLevel: 3,
    });
    expect(parseOpenRgsCompetency("C# - Expert")?.normalizedName).toBe("C#");
  });
});

describe("Open RGS Column C and BA", () => {
  const cases: [string, string, string][] = [
    ["Digital : Databricks E2", "Databricks", "E2"],
    ["SQL Server 2012 Integration Services (SSIS) E2", "SQL Server 2012 Integration Services", "E2"],
    ["Dynatrace E1", "Dynatrace", "E1"],
    ["Business Analysis E2", "Business Analysis", "E2"],
    ["Salesforce E3", "Salesforce", "E3"],
    ["Digital: Salesforce CPQ & CLM E1", "Salesforce CPQ & CLM", "E1"],
    ["Core Java E2", "Core Java", "E2"],
    ["Digital : Google Cloud E2", "Google Cloud Platform", "E2"],
    ["Digital : CUE - UI / Interaction Design E1", "CUE - UI / Interaction Design", "E1"],
    ["Cyber Security - GRC - Data Security E2", "Cyber Security - GRC - Data Security", "E2"],
    ["Core .NET Technologies E2", "Core .NET Technologies", "E2"],
    ["Manual Testing Processes and Management E2", "Manual Testing Processes and Management", "E2"],
    ["HiTech : Automation Testing E2", "Automation Testing", "E2"],
  ];

  it.each(cases)("parses %s", (raw, name, code) => {
    const c = parseOpenRgsCompetency(raw)!;
    expect(c.normalizedName).toBe(name);
    expect(c.proficiencyCode).toBe(code);
    // 2012 is product version, not years
    if (/2012/.test(raw)) expect(c.minimumProficiencyLevel).toBe(2);
  });

  it("parses Column BA ranges", () => {
    const r = parseOpenRgsRequirement("Digital : Databricks E2", "4-6");
    expect(r.requiredTotalExperience).toMatchObject({ minimumYears: 4, maximumYears: 6, operator: "RANGE" });
    expect(r.requiredCompetency?.normalizedName).toBe("Databricks");
  });
});

describe("proficiency independence and false equivalence", () => {
  it("never infers proficiency from years", () => {
    const p = parseProficiencyToken("8 Yrs");
    expect(p.code).toBeNull();
    const c = parseCompetencyToken("AI and Automation [E0 8 Yrs]");
    expect(c.proficiencyLevel).toBe(0);
    expect(c.experience.minimumYears).toBe(8);
  });

  it("evaluates proficiency gaps and frameworks", () => {
    expect(
      evaluateProficiency(
        { framework: "E", level: 2, code: "E2" },
        { framework: "E", level: 3, code: "E3" },
      ),
    ).toBe("EXCEEDS");
    expect(
      evaluateProficiency(
        { framework: "E", level: 2, code: "E2" },
        { framework: "E", level: 0, code: "E0" },
      ),
    ).toBe("GAP_TWO_PLUS");
    expect(
      evaluateProficiency(
        { framework: "E", level: 2, code: "E2" },
        { framework: "L", level: 2, code: "L2" },
      ),
    ).toBe("INCOMPATIBLE_FRAMEWORK");
  });

  it("normalization hints do not equate AWS and GCP", () => {
    expect(normalizeCompetencyName("GCP")).toBe("Google Cloud Platform");
    expect(normalizeCompetencyName("Digital : Amazon Web Service(AWS) Cloud Computing")).toBe("AWS");
    expect(normalizeCompetencyName("Digital : Google Cloud")).toBe("Google Cloud Platform");
  });
});

describe("end-to-end matching explanation scenarios", () => {
  it("scenario 1 — perfect primary match", () => {
    const held = parseTalentPoolCompetencies("Digital : Databricks [E2 4 Yrs]", "Generative AI [E1 1 Yrs]")[0];
    const req = parseOpenRgsRequirement("Digital : Databricks E2", "4-6");
    const explain = buildCompetencyExplain({
      required: req.requiredCompetency,
      requiredExperience: req.requiredTotalExperience,
      held,
      relation: "EXACT",
      employeeTotalExperience: 5,
      employeeExperienceMax: null,
    });
    expect(explain.classification).toBe("STRONG_MATCH");
    expect(explain.proficiency).toBe("EXACT");
    expect(explain.totalExperience).toBe("WITHIN_RANGE");
    expect(explain.category).toBe("PRIMARY");
  });

  it("scenario 2 — strong secondary match is eligible", () => {
    const held = parseTalentPoolCompetencies("Core Java [E2 5 Yrs]", "Digital : Databricks [E3 3 Yrs]").find(
      (c) => c.normalizedName === "Databricks",
    )!;
    const req = parseOpenRgsRequirement("Digital : Databricks E2", "4-6");
    const explain = buildCompetencyExplain({
      required: req.requiredCompetency,
      requiredExperience: req.requiredTotalExperience,
      held,
      relation: "EXACT",
      employeeTotalExperience: 6,
      employeeExperienceMax: null,
    });
    expect(explain.classification).toBe("STRONG_MATCH");
    expect(explain.category).toBe("SECONDARY");
    expect(explain.proficiency).toBe("EXCEEDS");
  });

  it("scenario 3 — proficiency gap despite years", () => {
    const held = parseCompetencyToken("Salesforce [E1 7 Yrs]", "PRIMARY");
    const req = parseOpenRgsRequirement("Salesforce E3", "6-8");
    const explain = buildCompetencyExplain({
      required: req.requiredCompetency,
      requiredExperience: req.requiredTotalExperience,
      held,
      relation: "EXACT",
      employeeTotalExperience: 8,
      employeeExperienceMax: null,
    });
    expect(explain.classification).toBe("PROFICIENCY_GAP");
    expect(explain.proficiency).toBe("GAP_TWO_PLUS");
  });

  it("scenario 7 — blank primary with valid secondary", () => {
    const held = parseTalentPoolCompetencies(null, "Dynatrace [E2 3 Yrs]")[0];
    const req = parseOpenRgsRequirement("Dynatrace E1", "4-6");
    const explain = buildCompetencyExplain({
      required: req.requiredCompetency,
      requiredExperience: req.requiredTotalExperience,
      held,
      relation: "EXACT",
      employeeTotalExperience: 5,
      employeeExperienceMax: null,
    });
    expect(explain.classification).toBe("STRONG_MATCH");
    expect(explain.category).toBe("SECONDARY");
  });

  it("scenario 9 — missing total experience → verification required", () => {
    const held = parseCompetencyToken("Core Java [E2 4 Yrs]", "PRIMARY");
    const req = parseOpenRgsRequirement("Core Java E2", "6-8");
    const explain = buildCompetencyExplain({
      required: req.requiredCompetency,
      requiredExperience: req.requiredTotalExperience,
      held,
      relation: "EXACT",
      employeeTotalExperience: null,
      employeeExperienceMax: null,
    });
    expect(explain.classification).toBe("VERIFICATION_REQUIRED");
    expect(explain.totalExperience).toBe("VERIFICATION_REQUIRED");
  });

  it("scenario 10 — competency-specific experience does not leak across skills", () => {
    const rows = parseTalentPoolCompetencies("AWS Cloud Computing [E2 2 Yrs]; Core Java [E3 8 Yrs]", null);
    const aws = rows.find((r) => r.normalizedName === "AWS")!;
    expect(aws.experience.minimumYears).toBe(2);
    expect(aws.experience.minimumYears).not.toBe(8);
  });
});

describe("column letters", () => {
  it("maps AA AB C BA", () => {
    expect(excelLetterToIndex("C")).toBe(2);
    expect(excelLetterToIndex("AA")).toBe(26);
    expect(excelLetterToIndex("AB")).toBe(27);
    expect(excelLetterToIndex("BA")).toBe(52);
  });
});
