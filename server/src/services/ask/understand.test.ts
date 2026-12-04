import { describe, expect, it } from "vitest";
import { OPEN_RGS_HEADERS } from "./columns.js";
import { understandQuestion } from "./understand.js";

const dict = {
  skills: ["Python", "Core Java E2", "Dynatrace E3", "Dynatrace E1", "Digital"],
  accounts: ["Humana Inc", "CIGNA Corporate Services, LLC", "Bank of America"],
  headers: OPEN_RGS_HEADERS,
};

describe("free-form ask", () => {
  it("reads a polite request as available people with that skill", () => {
    const plan = understandQuestion("Please mention the profiles for Python available", dict);
    expect(plan?.people).toBe(true);
    expect(plan?.requirements).toBe(false);
    expect(plan?.availableOnly).toBe(true);
    expect(plan?.skills.map((skill) => skill.base)).toEqual(["python"]);
  });

  it("counts every named customer", () => {
    const plan = understandQuestion("how many open requirements from Humana and Cigna", dict);
    expect(plan?.requirements).toBe(true);
    expect(plan?.people).toBe(false);
    expect(plan?.accounts).toEqual(["Humana Inc", "CIGNA Corporate Services, LLC"]);
  });

  it("applies a customer and a skill level to open requirements", () => {
    const plan = understandQuestion("is there any open requirement for humana for dynatrace e3", dict);
    expect(plan?.requirements).toBe(true);
    expect(plan?.people).toBe(false);
    expect(plan?.accounts).toEqual(["Humana Inc"]);
    expect(plan?.skills).toEqual([{ raw: "dynatrace e3", base: "dynatrace", level: 3 }]);
  });

  it("reads top skills for a customer as that customer's skill demand", () => {
    const plan = understandQuestion("What are the top skills required for Humana", dict);
    expect(plan?.requirements).toBe(true);
    expect(plan?.people).toBe(false);
    expect(plan?.breakup).toBe(true);
    expect(plan?.accounts).toEqual(["Humana Inc"]);
    expect(plan?.skills).toEqual([]);
    expect(plan?.groups.some((group) => group.skill)).toBe(true);
  });

  it("breaks open requirements down by skill for one customer", () => {
    const plan = understandQuestion("skill breakup for Humana", dict);
    expect(plan?.breakup).toBe(true);
    expect(plan?.requirements).toBe(true);
    expect(plan?.accounts).toEqual(["Humana Inc"]);
    expect(plan?.groups.some((group) => group.skill)).toBe(true);
  });

  it("leaves a plain overview alone", () => {
    expect(understandQuestion("Give me an overview of open requirements", dict)).toBeNull();
  });

  it("reads a profile question as people at the asked level", () => {
    const plan = understandQuestion("is there a matching profile for Dynatrace E3", dict);
    expect(plan?.people).toBe(true);
    expect(plan?.requirements).toBe(false);
    expect(plan?.skills).toEqual([{ raw: "dynatrace e3", base: "dynatrace", level: 3 }]);
  });

  it("keeps a multi-word customer together", () => {
    const plan = understandQuestion("how many open requirements from Bank of America and Cigna", dict);
    expect(plan?.accounts).toEqual(["Bank of America", "CIGNA Corporate Services, LLC"]);
  });

  it("reads a people breakup as the talent pool, not open requirements", () => {
    const plan = understandQuestion("show profiles by skill", dict);
    expect(plan?.people).toBe(true);
    expect(plan?.requirements).toBe(false);
    expect(plan?.breakup).toBe(true);
  });

  it("groups a named column without turning its words into skills", () => {
    const plan = understandQuestion("horizontal bg cluster platform breakup", dict);
    expect(plan?.requirements).toBe(true);
    expect(plan?.skills).toEqual([]);
    expect(plan?.groups.some((group) => group.header === "Horizontal BG / Cluster")).toBe(true);
  });
});
