import ExcelJS from "exceljs";
import { badRequest } from "../../lib/errors.js";
import { headerRowScore, type FieldDef } from "./columns.js";
import type { CellValue } from "./parse.js";

export type SheetGrid = {
  sheetName: string;
  headerRow: number;
  headers: string[];
  rows: CellValue[][];
  /** 1-based Excel row number for each data row, so blank rows in the sheet do not shift error lines. */
  rowNumbers: number[];
  sheetNames: string[];
};

const MAX_COLUMNS = 512;

function readSheetRows(ws: ExcelJS.Worksheet): { rowNumber: number; values: CellValue[] }[] {
  const width = Math.min(Math.max(ws.columnCount || 1, 1), MAX_COLUMNS);
  const out: { rowNumber: number; values: CellValue[] }[] = [];
  // eachRow skips fully empty rows, so a formatted-but-empty million-row sheet is not loaded.
  ws.eachRow((row, rowNumber) => {
    const values: CellValue[] = [];
    let any = false;
    for (let c = 1; c <= width; c++) {
      const v = cellToValue(row.getCell(c).value);
      if (v !== null && v !== undefined && String(v).trim() !== "") any = true;
      values.push(v);
    }
    if (any) out.push({ rowNumber, values });
  });
  return out;
}

function cellToValue(v: ExcelJS.CellValue): CellValue {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return v;
  if (typeof v === "object") {
    const o = v as unknown as Record<string, unknown>;
    if ("richText" in o) return (o.richText as { text: string }[]).map((r) => r.text).join("");
    if ("text" in o && typeof o.text === "string") return o.text;
    if ("result" in o) return cellToValue(o.result as ExcelJS.CellValue);
    if ("error" in o) return null;
    return String(v);
  }
  return v as CellValue;
}

function parseCsv(text: string): CellValue[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') q = false;
      else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cur);
      cur = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = "";
    } else cur += ch;
  }
  if (cur.length || row.length) {
    row.push(cur);
    rows.push(row);
  }
  return rows.map((r) => r.map((c: string): CellValue => (c.trim() === "" ? null : c)));
}

const HEADER_SCAN_ROWS = 40;

function pickHeader(matrix: CellValue[][], defs: FieldDef[]) {
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < Math.min(HEADER_SCAN_ROWS, matrix.length); i++) {
    const s = headerRowScore(matrix[i].map((c) => String(c ?? "")), defs);
    if (s > bestScore) {
      best = i;
      bestScore = s;
    }
  }
  return { index: best, score: bestScore };
}

/** Prefer the Open RGS / talent tab over a full Basefile dump with the same headers. */
export function sheetNameBoost(name: string, defs: FieldDef[]): number {
  const n = name.toLowerCase().trim();
  const rgs = defs.some((d) => d.field === "rgsId");
  if (rgs) {
    if (/\bopen\s*rgs\b|\bopen\s*req|\bopen\s*demand/.test(n)) return 200;
    if (/\bopen\b/.test(n) && /rgs|req|demand/.test(n)) return 150;
    if (/base\s*file|basefile|\ball\b|full\s*dump|archive|history|master|closed/.test(n)) return -80;
    if (/demand|rgs|requirement/.test(n)) return 40;
    return 0;
  }
  if (/talent|pool|bench|associat|resource/.test(n)) return 100;
  if (/base\s*file|basefile|dump|archive|history/.test(n)) return -40;
  return 0;
}

/**
 * Read an .xlsx/.csv upload into a grid. The file name is irrelevant. Every sheet is scored
 * against the expected columns, including hidden ones, and the sheet that actually holds
 * those columns wins. For RGS, an "Open RGS" tab beats a larger "Basefile" dump with the same headers.
 */
export async function readGrid(buffer: Buffer, fileName: string, defs: FieldDef[], preferredSheet?: string): Promise<SheetGrid> {
  const lower = fileName.toLowerCase();
  type Packed = { rowNumber: number; values: CellValue[] };
  let candidates: { name: string; packed: Packed[] }[] = [];

  if (lower.endsWith(".csv")) {
    const matrix = parseCsv(buffer.toString("utf8").replace(/^﻿/, ""));
    candidates = [{ name: "CSV", packed: matrix.map((values, i) => ({ rowNumber: i + 1, values })) }];
  } else if (lower.endsWith(".xlsx") || lower.endsWith(".xlsm")) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(buffer as unknown as ArrayBuffer);
    } catch {
      throw badRequest("Could not read the workbook. Save it as .xlsx and try again.");
    }
    wb.eachSheet((ws) => {
      candidates.push({ name: ws.name, packed: readSheetRows(ws) });
    });
  } else if (lower.endsWith(".xls")) {
    throw badRequest("Legacy .xls is not supported. Open it in Excel and save as .xlsx.");
  } else {
    throw badRequest("Upload an .xlsx or .csv file.");
  }

  if (!candidates.length) throw badRequest("The workbook has no sheets.");
  const sheetNames = candidates.map((c) => c.name);
  const scoreOf = (name: string, packed: Packed[]) => {
    const header = pickHeader(packed.slice(0, HEADER_SCAN_ROWS).map((p) => p.values), defs);
    const dataRows = Math.max(0, packed.length - (header.index + 1));
    const nameBoost = sheetNameBoost(name, defs);
    return { header, dataRows, nameBoost };
  };
  const better = (a: ReturnType<typeof scoreOf>, b: ReturnType<typeof scoreOf>) =>
    a.header.score > b.header.score ||
    (a.header.score === b.header.score && a.nameBoost > b.nameBoost) ||
    (a.header.score === b.header.score && a.nameBoost === b.nameBoost && a.dataRows > b.dataRows);

  const want = preferredSheet?.trim().toLowerCase();
  let chosen = want ? candidates.find((c) => c.name.trim().toLowerCase() === want) : undefined;
  let picked = chosen ? scoreOf(chosen.name, chosen.packed) : { header: { index: 0, score: -1 }, dataRows: -1, nameBoost: -999 };
  if (!chosen) {
    for (const c of candidates) {
      const s = scoreOf(c.name, c.packed);
      if (better(s, picked)) {
        chosen = c;
        picked = s;
      }
    }
  }
  if (!chosen) throw badRequest("No sheet found.");
  const head = chosen.packed.slice(0, HEADER_SCAN_ROWS);
  const headerPacked = head[picked.header.index] ?? chosen.packed[0];
  const headers = (headerPacked?.values ?? []).map((c, i) => String(c ?? "").trim() || `Column ${i + 1}`);
  const data = chosen.packed
    .slice((headerPacked ? chosen.packed.indexOf(headerPacked) : 0) + 1)
    .filter((p) => p.values.some((c) => c !== null && c !== undefined && String(c).trim() !== ""));
  return {
    sheetName: chosen.name,
    headerRow: headerPacked?.rowNumber ?? 1,
    headers,
    rows: data.map((p) => p.values),
    rowNumbers: data.map((p) => p.rowNumber),
    sheetNames,
  };
}
