import ExcelJS from "exceljs";
import type { MatchOutcome } from "../matching/engine.js";
import { POOL_FIELDS, RGS_FIELDS } from "../ingest/columns.js";

const HEADER_FILL: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D1D1F" } };

function styleHeader(ws: ExcelJS.Worksheet) {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: "FFFFFFFF" } };
  row.fill = HEADER_FILL;
  row.alignment = { vertical: "middle" };
  row.height = 22;
  ws.views = [{ state: "frozen", ySplit: 1 }];
}

export async function matchesWorkbook(
  req: { rgsId: string; title: string; account: string | null; location: string | null; mandatory: string[]; desired: string[]; experience: string; grade: string | null; positions: number },
  rows: { outcome: MatchOutcome; profile: { employeeId: string; name: string; email: string | null; grade: string | null; designation: string | null; totalExperience: number | null; location: string | null; status: string; availableFrom: Date | null; currentProject: string | null }; stage?: string | null }[],
) {
  const wb = new ExcelJS.Workbook();
  wb.creator = "RAMP";
  const sum = wb.addWorksheet("RGS");
  sum.columns = [{ width: 22 }, { width: 80 }];
  const info: [string, string][] = [
    ["RGS ID", req.rgsId],
    ["Role", req.title],
    ["Account", req.account ?? ""],
    ["Location", req.location ?? ""],
    ["Experience", req.experience],
    ["Grade", req.grade ?? ""],
    ["Positions", String(req.positions)],
    ["Mandatory skills", req.mandatory.join(", ")],
    ["Desired skills", req.desired.join(", ")],
    ["Generated", new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC"],
  ];
  info.forEach(([k, v]) => {
    const r = sum.addRow([k, v]);
    r.getCell(1).font = { bold: true };
  });

  const ws = wb.addWorksheet("Matched profiles");
  ws.columns = [
    { header: "Rank", key: "rank", width: 7 },
    { header: "Employee ID", key: "emp", width: 14 },
    { header: "Name", key: "name", width: 24 },
    { header: "Fit score", key: "score", width: 10 },
    { header: "Tier", key: "tier", width: 10 },
    { header: "Pipeline stage", key: "stage", width: 15 },
    { header: "Grade", key: "grade", width: 8 },
    { header: "Experience (yrs)", key: "exp", width: 14 },
    { header: "Location", key: "loc", width: 14 },
    { header: "Availability", key: "status", width: 12 },
    { header: "Available from", key: "from", width: 14 },
    { header: "Matched skills", key: "matched", width: 40 },
    { header: "Transferable", key: "partial", width: 36 },
    { header: "Skill gaps", key: "gaps", width: 28 },
    { header: "Flags", key: "flags", width: 36 },
    { header: "Email", key: "email", width: 28 },
    { header: "Current project", key: "proj", width: 22 },
  ];
  rows.forEach(({ outcome: o, profile: p, stage }, i) => {
    ws.addRow({
      rank: i + 1,
      emp: p.employeeId,
      name: p.name,
      score: o.score,
      tier: o.tier,
      stage: stage ?? "",
      grade: p.grade ?? "",
      exp: p.totalExperience ?? "",
      loc: p.location ?? "",
      status: p.status,
      from: p.availableFrom ? p.availableFrom.toISOString().slice(0, 10) : "",
      matched: o.matched.join(", "),
      partial: o.partial.join(", "),
      gaps: o.gaps.join(", "),
      flags: o.flags.join("; "),
      email: p.email ?? "",
      proj: p.currentProject ?? "",
    });
  });
  styleHeader(ws);
  ws.autoFilter = { from: "A1", to: "Q1" };
  return wb.xlsx.writeBuffer();
}

export async function templateWorkbook(kind: "RGS" | "POOL") {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(kind === "RGS" ? "Open RGS" : "Talent Pool");
  const defs = kind === "RGS" ? RGS_FIELDS.filter((f) => !["minExperience", "maxExperience"].includes(f.field)) : POOL_FIELDS;
  ws.columns = defs.map((d) => ({ header: d.label, key: d.field, width: Math.max(14, d.label.length + 4) }));
  if (kind === "RGS") {
    ws.addRow({ rgsId: "4519001", title: "Java Microservices Developer", account: "Acme Bank", project: "Core Payments", businessUnit: "BFSI", location: "Pune", country: "India", workMode: "Hybrid", experience: "5-8", grade: "C2/C3A", positions: 2, startDate: new Date(), priority: "P1", status: "Open", primarySkill: "Java", mandatorySkills: "Spring Boot, Microservices, Kafka", desiredSkills: "AWS, Kubernetes", description: "Build payment microservices." });
  } else {
    ws.addRow({ employeeId: "2001001", name: "Asha Rao", email: "asha.rao@example.com", grade: "C2", designation: "IT Analyst", totalExperience: 6.5, location: "Pune", country: "India", status: "Bench", availableFrom: new Date(), currentProject: "", primarySkill: "Java (Expert)", secondarySkills: "Spring Boot, Kafka, AWS", skills: "", certifications: "AWS SAA", summary: "Backend engineer." });
  }
  styleHeader(ws);
  return wb.xlsx.writeBuffer();
}
