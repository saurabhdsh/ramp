import { describe, expect, it } from "vitest";
import { OPEN_RGS_HEADERS, planColumnQuery, type SheetCell } from "./columns.js";

const cells: SheetCell[] = [
  { column: "Customer Name", value: "Humana", count: 14 },
  { column: "Customer Name", value: "Humana Inc", count: 2 },
  { column: "Group Customer Name", value: "Humana", count: 9 },
  { column: "Onsite/ Offshore", value: "Offshore", count: 40 },
  { column: "Onsite/ Offshore", value: "Onsite", count: 10 },
  { column: "Horizontal BG / Cluster", value: "BFSI", count: 12 },
  { column: "Requirement Parent Iou", value: "Health", count: 8 },
  { column: "Requirement Country", value: "USA", count: 20 },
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

  it("names more than one column when the question does", () => {
    expect(headersOf(planColumnQuery("account and skill breakup", OPEN_RGS_HEADERS, cells))).toEqual([
      "breakup:Customer Name",
      "breakup:Skill",
    ]);
  });
});
