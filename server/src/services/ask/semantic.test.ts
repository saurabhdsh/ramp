import { describe, expect, it } from "vitest";
import { OPEN_RGS_HEADERS } from "./columns.js";
import { groundModelQuery, interpretQuery, mergeQuery } from "./semantic.js";

const dict = {
  skills: ["Python", "Core Java E2", "Dynatrace E3", "Dynatrace E1", "Digital"],
  accounts: ["Humana Inc", "CIGNA Corporate Services, LLC", "Bank of America"],
  headers: OPEN_RGS_HEADERS,
};

describe("semantic query engine", () => {
  it("reads a skill-demand question as one query, whatever the wording", () => {
    const wordings = [
      "What are the top skills required for Humana",
      "Which competencies does Humana need the most",
      "most demanded skills at Humana",
      "what skills does Humana have open",
    ];
    for (const question of wordings) {
      const query = interpretQuery(question, dict);
      expect(query?.requirements, question).toBe(true);
      expect(query?.people, question).toBe(false);
      expect(query?.breakup, question).toBe(true);
      expect(query?.accounts, question).toEqual(["Humana Inc"]);
      expect(query?.skills, question).toEqual([]);
      expect(query?.groups.some((group) => group.skill), question).toBe(true);
      expect(query?.reading).toMatch(/Humana Inc/);
    }
  });

  it("reads every open-RGS column when the question names it", () => {
    expect(OPEN_RGS_HEADERS).toHaveLength(132);
    const missed: string[] = [];
    for (const header of OPEN_RGS_HEADERS) {
      const query = interpretQuery(`open rgs by ${header}`, dict);
      const grouped = query?.groups.some((group) => group.header === header);
      if (!query?.requirements || !query.breakup || !grouped) missed.push(header);
    }
    expect(missed).toEqual([]);
  });

  it("does not treat a column's own words as a skill filter", () => {
    const withBilling = { ...dict, skills: [...dict.skills, "Medical Billing"] };
    const query = interpretQuery("open RGS by Billing Start Date", withBilling);
    expect(query?.requirements).toBe(true);
    expect(query?.breakup).toBe(true);
    expect(query?.skills).toEqual([]);
    expect(query?.accounts).toEqual([]);
    expect(query?.groups.some((group) => group.header === "Billing Start Date")).toBe(true);
    expect(query?.reading).toBe("Understood as open requirements grouped by Billing Start Date.");
  });

  it("keeps offshore when the column being grouped is not the work mode", () => {
    const query = interpretQuery("offshore open rgs by Requirement Country", dict);
    expect(query?.workMode).toBe("offshore");
    expect(query?.groups.some((group) => group.header === "Requirement Country")).toBe(true);
  });

  it("reads end dates for a customer as that column on their open requirements", () => {
    const query = interpretQuery("End Dates of Open RGS for Humana", dict);
    expect(query?.requirements).toBe(true);
    expect(query?.people).toBe(false);
    expect(query?.breakup).toBe(true);
    expect(query?.accounts).toEqual(["Humana Inc"]);
    expect(query?.skills).toEqual([]);
    expect(query?.groups.map((group) => group.header)).toEqual(["Requirement End Date"]);
    expect(query?.reading).toBe("Understood as open requirements grouped by Requirement End Date for Humana Inc.");
  });

  it("keeps a named skill as a filter, not a grouping", () => {
    const query = interpretQuery("is there any open requirement for humana for dynatrace e3", dict);
    expect(query?.breakup).toBe(false);
    expect(query?.accounts).toEqual(["Humana Inc"]);
    expect(query?.skills).toEqual([{ raw: "dynatrace e3", base: "dynatrace", level: 3 }]);
  });

  it("leaves a gap question and a plain overview for their own paths", () => {
    expect(interpretQuery("Which offshore open RGS does the pool not cover?", dict)).toBeNull();
    expect(interpretQuery("Give me an overview of open requirements", dict)).toBeNull();
    expect(interpretQuery("How many open RGS", dict)).toBeNull();
  });

  it("drops a customer or column the model invented", () => {
    const grounded = groundModelQuery(
      {
        subject: "requirements",
        operation: "breakup",
        skillPhrases: ["Quantum weaving"],
        accountPhrases: ["Acme", "Humana"],
        groupBy: ["Salary", "Skill"],
        workMode: null,
      },
      dict,
    );
    expect(grounded?.accounts).toEqual(["Humana Inc"]);
    expect(grounded?.skills).toEqual([]);
    expect(grounded?.groups).toEqual([{ header: "Skill", skill: true }]);
  });

  it("keeps the catalog reading when a proposal disagrees", () => {
    const local = interpretQuery("how many open requirements from Humana and Cigna", dict);
    const proposed = groundModelQuery(
      { subject: "people", operation: "list", skillPhrases: ["Python"], accountPhrases: ["Humana"], groupBy: ["Role"] },
      dict,
    );
    const merged = mergeQuery(local, proposed);
    expect(merged?.requirements).toBe(true);
    expect(merged?.people).toBe(false);
    expect(merged?.accounts).toEqual(["Humana Inc", "CIGNA Corporate Services, LLC"]);
    expect(merged?.skills).toEqual([]);
    expect(merged?.breakup).toBe(false);
  });
});
