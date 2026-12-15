import { describe, expect, it } from "vitest";
import ExcelJS from "exceljs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { applyDeployable, blankIfPlaceholder, mergeLocations, parseAvailability, parseDate, parseExperienceRange, parsePriority, parseRequirementStatus, parseYears, splitLocations, staffingLocation } from "./parse.js";
import { parseAnnotations } from "../skills/normalizer.js";
import { autoMap, RGS_FIELDS, POOL_FIELDS } from "./columns.js";
import { readGrid } from "./excel.js";

describe("parsers", () => {
  it("experience ranges", () => {
    expect(parseExperienceRange("5-8 yrs")).toEqual({ min: 5, max: 8 });
    expect(parseExperienceRange("4 to 6 Yrs")).toEqual({ min: 4, max: 6 });
    expect(parseExperienceRange("8+")).toEqual({ min: 8, max: null });
    expect(parseYears("6y 6m")).toBe(6.5);
    expect(parseYears("8-10 Yrs")).toBe(8);
    expect(parseAnnotations("Generative AI [E3 5 Yrs]")).toMatchObject({ token: "Generative AI", proficiency: 3, years: 5 });
    expect(parseAnnotations("RAG [E2 3 Yrs]")).toMatchObject({ token: "RAG", proficiency: 2, years: 3 });
    expect(parseAnnotations("Core Java E2")).toMatchObject({ token: "Core Java", proficiency: 2 });
    expect(parseAnnotations("Articulation L3")).toMatchObject({ token: "Articulation", proficiency: 3 });
    expect(parseAnnotations("Digital : Kubernetes")).toMatchObject({ token: "Kubernetes" });
  });
  it("dates in RMG formats", () => {
    expect(parseDate("15-Jan-2027")?.toISOString().slice(0, 10)).toBe("2027-01-15");
    expect(parseDate("05/02/2027")?.toISOString().slice(0, 10)).toBe("2027-02-05");
    expect(parseDate(46037)?.toISOString().slice(0, 10)).toBe("2026-01-15");
  });
  it("statuses and priorities", () => {
    expect(parseAvailability("Bench")).toBe("BENCH");
    expect(parseAvailability("Unallocated")).toBe("BENCH");
    expect(parseAvailability("Rolling off")).toBe("RELEASING");
    expect(parseAvailability("Serving Notice")).toBe("NOTICE");
    expect(parseAvailability("Billable")).toBe("ALLOCATED");
    expect(applyDeployable("BENCH", "Deployable")).toBe("BENCH");
    expect(applyDeployable("BENCH", "Not Deployable")).toBe("UNAVAILABLE");
    expect(parseRequirementStatus("Open")).toBe("OPEN");
    expect(parseRequirementStatus("In Progress")).toBe("SOURCING");
    expect(parseRequirementStatus("Proposed")).toBe("PROPOSED");
    expect(parseRequirementStatus("Closed/WON")).toBe("OPEN"); // commercial win ≠ demand fulfilled
    expect(parseRequirementStatus("WON")).toBe("OPEN");
    expect(parseRequirementStatus("Closed - Fulfilled")).toBe("FULFILLED");
    expect(parseRequirementStatus("Closed")).toBe("FULFILLED");
    expect(parseRequirementStatus("Locked")).toBe("ON_HOLD");
    expect(parseRequirementStatus("LOCKED")).toBe("ON_HOLD");
    expect(blankIfPlaceholder("Not Available")).toBeNull();
    expect(staffingLocation("Offshore", "HYDERABAD", "Atlanta", "HYDERABAD")).toBe("HYDERABAD");
    expect(staffingLocation("Onsite", "HYDERABAD", "Atlanta", "HYDERABAD")).toBe("Atlanta");
    expect(staffingLocation("Offshore", "HYDERABAD / PUNE", "Atlanta", null)).toBe("HYDERABAD · PUNE");
    expect(staffingLocation("Onsite", "HYDERABAD", "Atlanta, Chicago", null)).toBe("Atlanta · Chicago");
    expect(splitLocations("Hyderabad / Pune and Chennai")).toEqual(["Hyderabad", "Pune", "Chennai"]);
    expect(mergeLocations("HYDERABAD", "Pune", "TCS - Hyderabad")).toBe("HYDERABAD · Pune");
    expect(parsePriority("P1 - Critical")).toBe("P1");
    expect(parsePriority("Medium")).toBe("P2");
  });
});

describe("column auto-mapping", () => {
  it("maps typical RGS headers", () => {
    const m = autoMap(["RGS ID", "Customer Name", "Role / Designation", "Mandatory Skills", "Good to Have", "Experience (Yrs)", "Required By"], RGS_FIELDS);
    expect(m.rgsId).toBe(0);
    expect(m.account).toBe(1);
    expect(m.title).toBe(2);
    expect(m.mandatorySkills).toBe(3);
    expect(m.desiredSkills).toBe(4);
    expect(m.experience).toBe(5);
    expect(m.startDate).toBe(6);
  });
  it("maps an RMG open-RGS extract with the 132-column layout", async () => {
    const wb = new ExcelJS.Workbook();
    const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../samples/Open_RGS_500.xlsx");
    await wb.xlsx.readFile(file);
    const ws = wb.getWorksheet("Open RGS");
    expect(ws).toBeTruthy();
    const headers = ((ws!.getRow(1).values as ExcelJS.CellValue[]) ?? []).slice(1).map((c) => String(c ?? ""));
    expect(headers).toHaveLength(132);
    const m = autoMap(headers, RGS_FIELDS);
    const name = (field: string) => headers[m[field] as number];
    expect(name("rgsId")).toBe("Requirement Id");
    expect(name("title")).toBe("Role");
    expect(name("account")).toBe("Customer Name");
    expect(name("project")).toBe("Opportunity Name");
    expect(name("businessUnit")).toBe("Du Name");
    expect(name("location")).toBe("Rmg Offshore Branch");
    expect(name("country")).toBe("Requirement Country");
    expect(name("workMode")).toBe("Onsite/ Offshore");
    expect(name("experience")).toBe("Total Experience");
    expect(m.positions).toBeNull();
    expect(name("startDate")).toBe("Requirement Start Date");
    expect(name("status")).toBe("Requirement Status");
    expect(name("primarySkill")).toBe("Primary Competency Proficiency Details");
    expect(name("mandatorySkills")).toBe("Microskill Proficiency Dtls");
    expect(name("desiredSkills")).toBe("Secondary Competency");
    expect(name("description")).toBe("Key Responsibilities");
    expect(m.grade).toBeNull();
    expect(m.priority).toBeNull();
  });
  it("maps the talent-pool extract", () => {
    const headers = [
      "Employee Number", "Employee Name", "Date Of Joining", "Buckets", "No Of Days Unallocated", "Unallocated Reason",
      "Employee Depute Sector", "Location Country", "Employee Depute Branch", "Allocation Status", "Employee Parent IOU",
      "Employee Child IOU", "Last Project Flag", "Last Proj Iou Name", "Last Proj Sub Iou Name", "Last Project Group Client",
      "Last Proj Number", "Last Project Type", "Derived Person Type", "Employee Grade", "EXP - Bucket", "GEO", "Off/ON",
      "BG", "Grade - Report", "Mapp Reason", "Primary Competency", "Secondary Competency", "Assessed & Trained", "UA Category",
    ];
    const m = autoMap(headers, POOL_FIELDS);
    const name = (field: string) => headers[m[field] as number];
    expect(name("employeeId")).toBe("Employee Number");
    expect(name("name")).toBe("Employee Name");
    expect(name("country")).toBe("Location Country");
    expect(name("location")).toBe("Employee Depute Branch");
    expect(name("status")).toBe("Allocation Status");
    expect(name("currentProject")).toBe("Last Project Group Client");
    expect(name("grade")).toBe("Employee Grade");
    expect(name("totalExperience")).toBe("EXP - Bucket");
    expect(name("primarySkill")).toBe("Primary Competency");
    expect(name("secondarySkills")).toBe("Secondary Competency");
    expect(name("certifications")).toBe("Assessed & Trained");
  });
  it("reads talent-pool sheets even when Excel reports huge columnCount", async () => {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("War Room");
    ws.addRow(["Employee Number", "Employee Name", "Primary Competency", "Secondary Competency", "Allocation Status", "EXP - Bucket"]);
    for (let i = 0; i < 300; i++) {
      ws.addRow([`1845${i}`, `Person ${i}`, "Java [E2 3 Yrs]", "Spring", "Unallocated", "4-6 Yrs"]);
    }
    // Stray far-right cell — production War Room books often report ~16k columns from this.
    ws.getCell(1, 16000).value = " ";
    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const started = Date.now();
    const people = await readGrid(buf, "15th December War Room.xlsx", POOL_FIELDS);
    expect(Date.now() - started).toBeLessThan(20_000);
    expect(people.sheetName).toBe("War Room");
    expect(people.rows).toHaveLength(300);
    expect(people.headers.slice(0, 3)).toEqual(["Employee Number", "Employee Name", "Primary Competency"]);
    expect(people.headers.length).toBeLessThan(100);
  });
  it("finds the data sheet whatever the file or sheet is called", async () => {
    const wb = new ExcelJS.Workbook();
    const cover = wb.addWorksheet("Cover");
    cover.addRow(["Weekly RMG pack"]);
    cover.addRow(["Do not edit"]);

    const summary = wb.addWorksheet("Summary");
    summary.addRow(["Requirement Id", "Role", "Customer Name", "Requirement Status"]);
    summary.addRow(["RGS-1", "Java", "Acme", "Open"]);

    const pool = wb.addWorksheet("Associates_export");
    pool.state = "hidden";
    pool.addRow(["Employee Number", "Employee Name", "Primary Competency", "Secondary Competency", "Employee Depute Branch", "Location Country", "Allocation Status", "EXP - Bucket"]);
    pool.addRow(["1845276", "Aarav Mehta", "Java [E3 5 Yrs]", "Spring", "TCS - Bangalore", "India", "Unallocated", "8-10 Yrs"]);
    pool.addRow(["1845277", "Isha Rao", "AWS [E3 4 Yrs]", "Terraform", "TCS - Chennai", "India", "Unallocated", "4-6 Yrs"]);

    const demand = wb.addWorksheet("FY26 Demand dump");
    demand.addRow(["Confidential — not a header"]);
    demand.addRow(["Requirement Id", "Role", "Customer Name", "Primary Competency Proficiency Details", "Microskill Proficiency Dtls", "Requirement Status", "Rmg Offshore Branch"]);
    demand.addRow(["RGS-2026-1", "Java", "Acme", "Java [E3]", "Spring", "Open", "HYDERABAD"]);
    demand.addRow(["RGS-2026-2", "AWS", "Acme", "AWS [E3]", "Terraform", "Open", "CHENNAI"]);
    demand.addRow(["RGS-2026-3", "React", "Acme", "React [E2]", "TypeScript", "In Progress", "PUNE"]);

    const buf = Buffer.from(await wb.xlsx.writeBuffer());
    const fileName = "RMG pack (final) v7 — copy.xlsx";

    const rgs = await readGrid(buf, fileName, RGS_FIELDS);
    expect(rgs.sheetName).toBe("FY26 Demand dump");
    expect(rgs.headerRow).toBe(2);
    expect(rgs.rows).toHaveLength(3);
    expect(rgs.sheetNames).toEqual(["Cover", "Summary", "Associates_export", "FY26 Demand dump"]);

    const people = await readGrid(buf, fileName, POOL_FIELDS);
    expect(people.sheetName).toBe("Associates_export");
    expect(people.rows).toHaveLength(2);

    const forced = await readGrid(buf, fileName, RGS_FIELDS, "summary");
    expect(forced.sheetName).toBe("Summary");
    expect(forced.rows).toHaveLength(1);

    // A larger Basefile dump must not beat a smaller Open RGS tab with the same headers.
    const wb2 = new ExcelJS.Workbook();
    const open = wb2.addWorksheet("Open RGS");
    open.addRow(["Requirement Id", "Role", "Customer Name", "Requirement Status"]);
    open.addRow(["O-1", "Java", "Acme", "Open"]);
    open.addRow(["O-2", "AWS", "Acme", "Open"]);
    const base = wb2.addWorksheet("Basefile");
    base.addRow(["Requirement Id", "Role", "Customer Name", "Requirement Status"]);
    for (let i = 0; i < 20; i++) base.addRow([`B-${i}`, "Java", "Acme", "Open"]);
    const buf2 = Buffer.from(await wb2.xlsx.writeBuffer());
    const preferred = await readGrid(buf2, "pack.xlsx", RGS_FIELDS);
    expect(preferred.sheetName).toBe("Open RGS");
    expect(preferred.rows).toHaveLength(2);
  });
  it("maps typical pool headers", () => {
    const m = autoMap(["Emp ID", "Employee Name", "Allocation Status", "Release Date", "Primary Skill", "Secondary Skills", "Base Branch"], POOL_FIELDS);
    expect(m).toMatchObject({ employeeId: 0, name: 1, status: 2, availableFrom: 3, primarySkill: 4, secondarySkills: 5, location: 6 });
  });
});
