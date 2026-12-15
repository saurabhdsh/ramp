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
const HEADER_SCAN_ROWS = 40;

type Packed = { rowNumber: number; values: CellValue[] };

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

const STOP_ROWS = Symbol("ramp.excel.stopRows");

/**
 * Read populated cells only. Never walk worksheet.columnCount — War Room / talent extracts
 * often report ~16k columns from stray formatting, which made preview hang on "Reading workbook…".
 */
function readSheetRows(ws: ExcelJS.Worksheet, opts?: { maxRows?: number }): Packed[] {
  const out: Packed[] = [];
  let maxWidth = 1;
  const maxRows = opts?.maxRows;
  try {
    ws.eachRow((row, rowNumber) => {
      if (maxRows !== undefined && out.length >= maxRows) throw STOP_ROWS;
      const sparse = new Map<number, CellValue>();
      let any = false;
      row.eachCell({ includeEmpty: false }, (cell, colNumber) => {
        if (colNumber > MAX_COLUMNS) return;
        const v = cellToValue(cell.value);
        if (v === null || v === undefined || String(v).trim() === "") return;
        any = true;
        sparse.set(colNumber, v);
        if (colNumber > maxWidth) maxWidth = colNumber;
      });
      if (!any) return;
      const values: CellValue[] = new Array(maxWidth).fill(null);
      for (const [col, v] of sparse) values[col - 1] = v;
      out.push({ rowNumber, values });
    });
  } catch (err) {
    if (err !== STOP_ROWS) throw err;
  }
  const width = Math.min(Math.max(maxWidth, 1), MAX_COLUMNS);
  for (const r of out) {
    if (r.values.length < width) {
      const padded = new Array(width).fill(null);
      for (let i = 0; i < r.values.length; i++) padded[i] = r.values[i];
      r.values = padded;
    } else if (r.values.length > width) {
      r.values.length = width;
    }
  }
  return out;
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

function scorePacked(name: string, packed: Packed[], defs: FieldDef[], dataRowsHint?: number) {
  const header = pickHeader(
    packed.slice(0, HEADER_SCAN_ROWS).map((p) => p.values),
    defs,
  );
  const dataRows = dataRowsHint ?? Math.max(0, packed.length - (header.index + 1));
  const nameBoost = sheetNameBoost(name, defs);
  return { header, dataRows, nameBoost };
}

function betterScore(a: ReturnType<typeof scorePacked>, b: ReturnType<typeof scorePacked>) {
  return (
    a.header.score > b.header.score ||
    (a.header.score === b.header.score && a.nameBoost > b.nameBoost) ||
    (a.header.score === b.header.score && a.nameBoost === b.nameBoost && a.dataRows > b.dataRows)
  );
}

function gridFromPacked(chosen: { name: string; packed: Packed[] }, headerIndex: number, sheetNames: string[]): SheetGrid {
  const head = chosen.packed.slice(0, HEADER_SCAN_ROWS);
  const headerPacked = head[headerIndex] ?? chosen.packed[0];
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

/**
 * Read an .xlsx/.csv upload into a grid. The file name is irrelevant. Every sheet is scored
 * against the expected columns, including hidden ones, and the sheet that actually holds
 * those columns wins. For RGS, an "Open RGS" tab beats a larger "Basefile" dump with the same headers.
 *
 * Large talent-pool books: only the winning sheet is fully materialised. Other tabs are scored
 * from the first ~40 populated rows so preview does not hang on "Reading workbook…".
 */
export async function readGrid(buffer: Buffer, fileName: string, defs: FieldDef[], preferredSheet?: string): Promise<SheetGrid> {
  const lower = fileName.toLowerCase();

  if (lower.endsWith(".csv")) {
    const matrix = parseCsv(buffer.toString("utf8").replace(/^\uFEFF/, ""));
    const packed = matrix.map((values, i) => ({ rowNumber: i + 1, values }));
    const scored = scorePacked("CSV", packed, defs);
    return gridFromPacked({ name: "CSV", packed }, scored.header.index, ["CSV"]);
  }

  if (lower.endsWith(".xls")) {
    throw badRequest("Legacy .xls is not supported. Open it in Excel and save as .xlsx.");
  }
  if (!lower.endsWith(".xlsx") && !lower.endsWith(".xlsm")) {
    throw badRequest("Upload an .xlsx or .csv file.");
  }

  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw badRequest("Could not read the workbook. Save it as .xlsx and try again.");
  }

  const sheets = wb.worksheets;
  if (!sheets.length) throw badRequest("The workbook has no sheets.");
  const sheetNames = sheets.map((ws) => ws.name);

  const want = preferredSheet?.trim().toLowerCase();
  if (want) {
    const ws = sheets.find((s) => s.name.trim().toLowerCase() === want);
    if (!ws) throw badRequest("No sheet found.");
    const packed = readSheetRows(ws);
    const scored = scorePacked(ws.name, packed, defs);
    return gridFromPacked({ name: ws.name, packed }, scored.header.index, sheetNames);
  }

  // Score tabs from a shallow scan; fully read only the winner (talent pool files are wide + tall).
  type Candidate = { ws: ExcelJS.Worksheet; probe: Packed[]; scored: ReturnType<typeof scorePacked> };
  let best: Candidate | undefined;
  for (const ws of sheets) {
    const probe = readSheetRows(ws, { maxRows: HEADER_SCAN_ROWS + 5 });
    const dataHint = Math.max(0, (ws.actualRowCount || ws.rowCount || probe.length) - 1);
    const scored = scorePacked(ws.name, probe, defs, dataHint);
    if (!best || betterScore(scored, best.scored)) best = { ws, probe, scored };
  }
  if (!best) throw badRequest("No sheet found.");

  // Winner is always fully materialised (probe was only a header/score sample).
  const packed = readSheetRows(best.ws);
  const scored = scorePacked(best.ws.name, packed, defs);
  return gridFromPacked({ name: best.ws.name, packed }, scored.header.index, sheetNames);
}
