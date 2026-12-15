import ExcelJS from "exceljs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");

async function peek(file: string, sheetHint?: string) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path.join(root, "samples", file));
  const ws = (sheetHint ? wb.getWorksheet(sheetHint) : null) ?? wb.worksheets[0];
  const headers = ((ws.getRow(1).values as ExcelJS.CellValue[]) ?? []).slice(1).map((c) => String(c ?? ""));
  console.log("FILE", file, "SHEET", ws.name, "COLS", headers.length, "ROWS", Math.max(0, ws.rowCount - 1));
  for (const n of [
    "Primary Competency",
    "Secondary Competency",
    "Primary Competency Proficiency",
    "Total Experience",
    "EXP",
    "Employee Number",
    "Requirement Id",
  ]) {
    const i = headers.findIndex((h) => h.toLowerCase().includes(n.toLowerCase()));
    if (i >= 0) console.log(" ", n, "-> col", i + 1, JSON.stringify(headers[i]));
  }
  if (headers.length > 27) console.log(" AA:", JSON.stringify(headers[26]), "| AB:", JSON.stringify(headers[27]));
  if (headers.length > 52) console.log(" C:", JSON.stringify(headers[2]), "| BA:", JSON.stringify(headers[52]));
}

await peek("Open_RGS_500.xlsx", "Open RGS");
await peek("Talent_Pool_Sample.xlsx");
