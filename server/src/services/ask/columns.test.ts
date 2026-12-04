import { describe, expect, it } from "vitest";
import { asksForRequestor, availableForSkill, greetingReply, heldLevel, matchSkillNames, OPEN_RGS_HEADERS, planColumnQuery, profileSkillPhrases, rgsFactHeaders, sheetRequirementStatus, skillAsk, type SheetCell } from "./columns.js";

const cells: SheetCell[] = [
  { column: "Customer Name", value: "Humana", count: 14 },
  { column: "Customer Name", value: "Humana Inc", count: 2 },
  { column: "Customer Name", value: "Cigna", count: 9 },
  { column: "Customer Name", value: "Aetna", count: 4 },
  { column: "Customer Name", value: "Bank of America", count: 3 },
  { column: "Group Customer Name", value: "Humana", count: 9 },
  { column: "Onsite/ Offshore", value: "Offshore", count: 40 },
  { column: "Onsite/ Offshore", value: "Onsite", count: 10 },
  { column: "Horizontal BG / Cluster", value: "BFSI", count: 12 },
  { column: "Requirement Parent Iou", value: "Health", count: 8 },
  { column: "Requirement Country", value: "USA", count: 20 },
  { column: "Skill", value: "Dynatrace E3", count: 1 },
  { column: "Skill", value: "Dynatrace E1", count: 1 },
  { column: "Skill", value: "Digital", count: 61 },
];

function headersOf(plans: ReturnType<typeof planColumnQuery>) {
  return plans?.map((p) => `${p.mode}:${p.skill ? "Skill" : p.header}${p.filter ? ` where ${p.filter.header}=${p.filter.phrase}` : ""}${p.mode === "count" ? `=${p.phrase}` : ""}`);
}

describe("open RGS column questions", () => {
  it("groups open positions by account", () => {
    const plans = planColumnQuery("account breakups of open positions", OPEN_RGS_HEADERS, cells);
    expect(headersOf(plans)).toEqual(["breakup:Customer Name"]);
  });

  it("groups by skill, horizontal BG, and parent IOU from ordinary wording", () => {
    expect(headersOf(planColumnQuery("skill wise breakup of open rgs", OPEN_RGS_HEADERS, cells))).toEqual(["breakup:Skill"]);
    expect(headersOf(planColumnQuery("horizontal bg / cluster platform", OPEN_RGS_HEADERS, cells))).toEqual(["breakup:Horizontal BG / Cluster"]);
    expect(headersOf(planColumnQuery("requirement parent iou wise open rgs", OPEN_RGS_HEADERS, cells))).toEqual(["breakup:Requirement Parent Iou"]);
  });

  it("counts a customer and filters a skill breakup", () => {
    expect(headersOf(planColumnQuery("how many open requirements from Humana", OPEN_RGS_HEADERS, cells))).toEqual(["count:Customer Name=humana"]);
    expect(headersOf(planColumnQuery("skill breakup for Humana", OPEN_RGS_HEADERS, cells))).toEqual(["breakup:Skill where Customer Name=humana"]);
  });

  it("leaves an overview and a plain offshore list alone", () => {
    expect(planColumnQuery("Give me an overview of open requirements", OPEN_RGS_HEADERS, cells)).toBeNull();
    expect(planColumnQuery("offshore open rgs", OPEN_RGS_HEADERS, cells)).toBeNull();
  });

  it("counts every name in a clubbed question", () => {
    const plans = planColumnQuery("how many open requirements from Humana and Cigna", OPEN_RGS_HEADERS, cells);
    expect(plans).toHaveLength(1);
    expect(plans?.[0].values?.map((value) => value.phrase)).toEqual(["humana", "cigna"]);
    const listed = planColumnQuery("how many open requirements from Humana, Cigna and Aetna", OPEN_RGS_HEADERS, cells);
    expect(listed?.[0].values?.map((value) => value.phrase)).toEqual(["humana", "cigna", "aetna"]);
    const company = planColumnQuery("how many open requirements from Bank of America and Cigna", OPEN_RGS_HEADERS, cells);
    expect(company?.[0].values?.map((value) => value.phrase)).toEqual(["bank of america", "cigna"]);
    const missing = planColumnQuery("how many open requirements from Humana and Zenith", OPEN_RGS_HEADERS, cells);
    expect(missing?.[0].values?.map((value) => value.phrase)).toEqual(["humana", "zenith"]);
  });

  it("reads a profile question as the skill being asked for", () => {
    expect(profileSkillPhrases("Please mention the profiles for Python available")).toEqual(["python"]);
    expect(profileSkillPhrases("is there a matching profile for Dynatrace")).toEqual(["dynatrace"]);
    expect(profileSkillPhrases("is there a matching profile for Dynatrace or Java")).toEqual(["dynatrace", "java"]);
    expect(profileSkillPhrases("is there a matching profile for Dynatrace E3")).toEqual(["dynatrace e3"]);
    expect(profileSkillPhrases("is there any open requirement for humana for dynatrace e3")).toBeNull();
    const names = ["Dynatrace E3", "Dynatrace E1", "Digital", "Core Java E2"];
    expect(matchSkillNames("dynatrace", names).map((hit) => hit.name)).toEqual(["Dynatrace E3", "Dynatrace E1"]);
    expect(matchSkillNames("dynatrace e3", names).map((hit) => hit.name)).toEqual(["Dynatrace E3"]);
    expect(matchSkillNames("dynatarce", names).map((hit) => hit.name)).toEqual(["Dynatrace E3", "Dynatrace E1"]);
    expect(matchSkillNames("dynatarce", names).every((hit) => hit.fuzzy)).toBe(true);
    expect(skillAsk("dynatrace e3")).toEqual({ base: "dynatrace", level: 3 });
    expect(heldLevel("Dynatrace E1", 3)).toBe(1);
    expect(heldLevel("Dynatrace", 3)).toBe(3);
    expect(heldLevel("Dynatrace E4", 1)).toBe(4);
    const people = [
      { profileId: "a", skillName: "Dynatrace", proficiency: 3 },
      { profileId: "b", skillName: "Dynatrace E1", proficiency: 5 },
      { profileId: "c", skillName: "Dynatrace E4", proficiency: 1 },
      { profileId: "a", skillName: "Dynatrace E3", proficiency: 3 },
    ];
    expect(availableForSkill("Dynatrace E3", people)).toBe(2);
    expect(availableForSkill("Python", [{ profileId: "d", skillName: "Python", proficiency: 3 }])).toBe(1);
    expect(asksForRequestor("Who is the requestor for RGS 5261187")).toBe(true);
    expect(asksForRequestor("who can be mapped to RGS 5261187")).toBe(false);
    expect(rgsFactHeaders("Please mention Primary Competency associated with 5261187", OPEN_RGS_HEADERS)).toEqual(["Primary Competency Proficiency Details"]);
    expect(rgsFactHeaders("What is the opportunity id for RGS 5261187", OPEN_RGS_HEADERS)).toEqual(["Opportunity Id"]);
    expect(rgsFactHeaders("Please mention the opportunity name associated with 5261187", OPEN_RGS_HEADERS)).toEqual(["Opportunity Name"]);
    expect(headersOf(planColumnQuery("opportunity id wise open rgs", OPEN_RGS_HEADERS, cells))).toEqual(["breakup:Opportunity Id"]);
    expect(rgsFactHeaders("who can be mapped to RGS 5261187", OPEN_RGS_HEADERS)).toEqual([]);
    expect(rgsFactHeaders("Is EMP ID 2736156 can be mapped to Requirement Id 10902577", OPEN_RGS_HEADERS)).toEqual([]);
    expect(rgsFactHeaders("What is the requirement status for RGS 5261187", OPEN_RGS_HEADERS)).toEqual(["Requirement Status"]);
    expect(rgsFactHeaders("status of RGS 5261187", OPEN_RGS_HEADERS)).toEqual([]);
    expect(sheetRequirementStatus({ "Requirement Status": "Locked" }, "OPEN")).toBe("Locked");
    expect(sheetRequirementStatus({}, "SOURCING")).toBe("In Progress");
    expect(greetingReply("Hello", "Saurabh Dubey")).toBe("Hello, Saurabh. What would you like to know about open RGS or the talent pool?");
    expect(greetingReply("Hi!", "Saurabh Dubey")).toBe("Hi, Saurabh. What would you like to know about open RGS or the talent pool?");
    expect(greetingReply("Hi, how many open requirements from Humana", "Saurabh Dubey")).toBeNull();
  });

  it("counts a customer and a skill together", () => {
    const plans = planColumnQuery("is there any open requirement for humana for dynatrace e3", OPEN_RGS_HEADERS, cells);
    expect(plans).toHaveLength(1);
    expect(plans?.[0].and).toBe(true);
    expect(plans?.[0].values?.map((value) => `${value.header}:${value.phrase}`)).toEqual([
      "Customer Name:humana",
      "Skill:dynatrace e3",
    ]);
  });

  it("filters a breakup for every name in the club", () => {
    expect(headersOf(planColumnQuery("skill breakup for Humana and Cigna", OPEN_RGS_HEADERS, cells))).toEqual([
      "breakup:Skill where Customer Name=humana",
      "breakup:Skill where Customer Name=cigna",
    ]);
  });

  it("names more than one column when the question does", () => {
    expect(headersOf(planColumnQuery("account and skill breakup", OPEN_RGS_HEADERS, cells))).toEqual([
      "breakup:Customer Name",
      "breakup:Skill",
    ]);
  });
});
