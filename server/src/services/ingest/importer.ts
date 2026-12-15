import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Prisma, type ImportKind, type SkillImportance } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { logger } from "../../lib/logger.js";
import { badRequest } from "../../lib/errors.js";
import { splitRequiredOptional } from "../skills/normalizer.js";
import { getSkillIndex, invalidateSkillIndex, newResolveContext, resolveTokens, type ResolveContext, type ResolvedSkill } from "../skills/index.js";
import { countryForStaffing } from "../matching/engine.js";
import {
  cancelRematch,
  invalidatePool,
  RematchCancelledError,
  rematch,
} from "../matching/service.js";
import { aiExtractRequirementSkills } from "../ai/assist.js";
import {
  COMPETENCY_NORMALIZATION_VERSION,
  parseOpenRgsRequirement,
  parseTalentPoolCompetencies,
  toLegacyParsedSkill,
  validateAuthoritativeColumns,
} from "../competency/index.js";
import { POOL_FIELDS, RGS_FIELDS, autoMap, findHeader, type FieldDef } from "./columns.js";
import { readGrid, type SheetGrid } from "./excel.js";
import {
  asText,
  blankIfPlaceholder,
  mergeLocations,
  parseAvailability,
  parseDate,
  parseExperienceRange,
  parseInteger,
  parseList,
  parsePriority,
  applyDeployable,
  parseRequirementStatus,
  parseYears,
  staffingLocation,
  type CellValue,
} from "./parse.js";

export type CompetencyImportStats = {
  employeesProcessed: number;
  primaryCompetencyRecords: number;
  secondaryCompetencyRecords: number;
  uniqueNormalizedCompetencies: number;
  competencyRecordsWithProficiency: number;
  malformedCompetencyRecords: number;
  employeeTotalExperienceUnavailable: number;
  rgsProcessed: number;
  competencyRequirementsExtracted: number;
  proficiencyRequirementsExtracted: number;
  totalExperienceRangesExtracted: number;
  requirementsRequiringVerification: number;
  columnWarnings: string[];
};

function emptyCompetencyStats(): CompetencyImportStats {
  return {
    employeesProcessed: 0,
    primaryCompetencyRecords: 0,
    secondaryCompetencyRecords: 0,
    uniqueNormalizedCompetencies: 0,
    competencyRecordsWithProficiency: 0,
    malformedCompetencyRecords: 0,
    employeeTotalExperienceUnavailable: 0,
    rgsProcessed: 0,
    competencyRequirementsExtracted: 0,
    proficiencyRequirementsExtracted: 0,
    totalExperienceRangesExtracted: 0,
    requirementsRequiringVerification: 0,
    columnWarnings: [],
  };
}

function profileSkillRow(profileId: string, s: ResolvedSkill, isPrimary: boolean) {
  return {
    profileId,
    skillId: s.skillId,
    proficiency: s.proficiency ?? null,
    years: s.experienceMin ?? s.years ?? null,
    isPrimary,
    proficiencyCode: s.proficiencyCode ?? null,
    proficiencyFramework: s.proficiencyFramework ?? null,
    experienceRaw: s.experienceRaw ?? null,
    experienceMin: s.experienceMin ?? null,
    experienceMax: s.experienceMax ?? null,
    experienceOperator: s.experienceOperator ?? null,
    originalName: s.originalName ?? null,
    sourceColumn: s.sourceColumn ?? null,
    normalizationVersion: s.normalizationVersion ?? COMPETENCY_NORMALIZATION_VERSION,
    evidence: {
      raw: s.raw,
      conflicts: (s.conflicts ?? []).map((c) => ({
        raw: c.raw,
        proficiencyCode: c.proficiencyCode,
        experienceRaw: c.experienceRaw,
        category: c.category,
      })),
    } as Prisma.InputJsonValue,
  };
}

export type Mapping = Record<string, number | null>;
export type RowError = { row: number; key?: string; message: string };

const defsFor = (kind: ImportKind): FieldDef[] => (kind === "RGS" ? RGS_FIELDS : POOL_FIELDS);

/**
 * Rows that belong in the open book:
 * - must have RGS ID / Employee ID
 * - RGS: skip fulfilled / cancelled (full Basefile dumps often mix these in)
 */
function rowsForImport(
  grid: SheetGrid,
  mapping: Mapping,
  kind: ImportKind,
): { rows: CellValue[][]; rowNumbers: number[]; skippedEmpty: number; skippedClosed: number } {
  const keyField = kind === "RGS" ? "rgsId" : "employeeId";
  const keyCol = mapping[keyField];
  const statusCol = kind === "RGS" ? mapping.status : null;
  const rows: CellValue[][] = [];
  const rowNumbers: number[] = [];
  let skippedEmpty = 0;
  let skippedClosed = 0;
  for (let i = 0; i < grid.rows.length; i++) {
    const row = grid.rows[i];
    const key = keyCol === null || keyCol === undefined ? "x" : asText(row[keyCol])?.replace(/\.0$/, "");
    if (!key) {
      skippedEmpty++;
      continue;
    }
    if (kind === "RGS" && statusCol !== null && statusCol !== undefined) {
      const st = parseRequirementStatus(row[statusCol]);
      if (st === "FULFILLED" || st === "CANCELLED") {
        skippedClosed++;
        continue;
      }
    }
    rows.push(row);
    rowNumbers.push(grid.rowNumbers[i] ?? grid.headerRow + 1 + i);
  }
  return { rows, rowNumbers, skippedEmpty, skippedClosed };
}

function looksLikeFullDump(sheetName: string) {
  return /base\s*file|basefile|\ball\b|full\s*dump|archive|history|master/i.test(sheetName);
}

export async function previewImport(kind: ImportKind, buffer: Buffer, fileName: string, sheetName?: string) {
  const defs = defsFor(kind);
  const grid = await readGrid(buffer, fileName, defs, sheetName);
  const mapping = autoMap(grid.headers, defs);
  const missing = defs.filter((d) => d.required && mapping[d.field] === null).map((d) => d.label);
  const keyed = rowsForImport(grid, mapping, kind);
  const index = await getSkillIndex();
  const skillCols = kind === "RGS" ? ["primarySkill", "mandatorySkills", "desiredSkills"] : ["primarySkill", "secondarySkills", "skills"];
  const unknownSkills = new Map<string, number>();
  // Preview only — sample so a 14k talent pool does not re-parse every competency cell twice.
  const skillSample = keyed.rows.length > 2500 ? keyed.rows.slice(0, 2500) : keyed.rows;
  for (const row of skillSample) {
    for (const f of skillCols) {
      const col = mapping[f];
      if (col === null || col === undefined) continue;
      for (const t of index.split(asText(row[col]))) if (!index.resolve(t.token)) unknownSkills.set(t.token, (unknownSkills.get(t.token) ?? 0) + 1);
    }
  }
  const openLikeSheets = grid.sheetNames.filter((s) => /open/i.test(s) && /rgs|req|demand/i.test(s));
  const dumpHint =
    kind === "RGS" && looksLikeFullDump(grid.sheetName) && openLikeSheets.length
      ? `“${grid.sheetName}” looks like a full dump. Switch to “${openLikeSheets[0]}” for the open book.`
      : kind === "RGS" && looksLikeFullDump(grid.sheetName)
        ? `“${grid.sheetName}” looks like a full dump, not the filtered Open RGS sheet.`
        : null;
  return {
    kind,
    sheetName: grid.sheetName,
    sheetNames: grid.sheetNames,
    headerRow: grid.headerRow,
    headers: grid.headers,
    totalRows: keyed.rows.length,
    skippedEmptyRows: keyed.skippedEmpty,
    skippedClosedRows: keyed.skippedClosed,
    sheetHint: dumpHint,
    sample: keyed.rows.slice(0, 8).map((r) => r.map((c) => (c instanceof Date ? c.toISOString().slice(0, 10) : c))),
    fields: defs.map((d) => ({ field: d.field, label: d.label, required: Boolean(d.required) })),
    mapping,
    missingRequired: missing,
    unknownSkills: [...unknownSkills.entries()].sort((a, b) => b[1] - a[1]).slice(0, 40).map(([token, count]) => ({ token, count })),
  };
}

const cell = (row: CellValue[], mapping: Mapping, f: string): CellValue => {
  const c = mapping[f];
  return c === null || c === undefined ? null : (row[c] ?? null);
};

function rawRow(headers: string[], row: CellValue[]) {
  const o: Record<string, unknown> = {};
  headers.forEach((h, i) => {
    const v = row[i];
    if (v !== null && v !== undefined && v !== "") o[h] = v instanceof Date ? v.toISOString() : v;
  });
  return o;
}

async function commitRequirementRow(
  grid: SheetGrid,
  row: CellValue[],
  mapping: Mapping,
  batchId: string,
  ctx: ResolveContext,
  quarterId: string,
  /** True when this RGS ID already appeared earlier in the same file — union locations. */
  mergeLocationsWithPrior = false,
  stats?: CompetencyImportStats,
): Promise<"inserted" | "updated"> {
  const index = await getSkillIndex();
  const rgsId = asText(cell(row, mapping, "rgsId"))?.replace(/\.0$/, "");
  if (!rgsId) throw new Error("RGS ID is empty");
  const range = parseExperienceRange(cell(row, mapping, "experience"));
  const minExp = parseYears(cell(row, mapping, "minExperience")) ?? range.min;
  const maxExp = parseYears(cell(row, mapping, "maxExperience")) ?? range.max;
  const primary = blankIfPlaceholder(asText(cell(row, mapping, "primarySkill")));
  const mandatoryRaw = [primary, blankIfPlaceholder(asText(cell(row, mapping, "mandatorySkills")))].filter(Boolean).join(", ") || null;
  const desiredRaw = blankIfPlaceholder(asText(cell(row, mapping, "desiredSkills")));
  if (stats) {
    stats.rgsProcessed += 1;
    const parsed = parseOpenRgsRequirement(primary, asText(cell(row, mapping, "experience")));
    if (parsed.requiredCompetency) {
      stats.competencyRequirementsExtracted += 1;
      if (parsed.requiredCompetency.proficiencyCode) stats.proficiencyRequirementsExtracted += 1;
      else stats.requirementsRequiringVerification += 1;
    } else stats.requirementsRequiringVerification += 1;
    if (parsed.requiredTotalExperience.operator !== "UNKNOWN") stats.totalExperienceRangesExtracted += 1;
  }
  const extraCol = findHeader(grid.headers, "Additional Information");
  const extra = extraCol === null ? null : blankIfPlaceholder(asText(row[extraCol]));
  let description = blankIfPlaceholder(asText(cell(row, mapping, "description")));
  if (extra && extra !== description) description = description ? `${description}\n${extra}` : extra;
  const title = asText(cell(row, mapping, "title")) ?? (primary ? `${primary} resource` : `Requirement ${rgsId}`);
  const workMode = asText(cell(row, mapping, "workMode"));
  const branchCol = findHeader(grid.headers, "Rmg Offshore Branch");
  const cityCol = findHeader(grid.headers, "Requirement City");
  const rowLocation = staffingLocation(
    workMode,
    branchCol === null ? null : blankIfPlaceholder(asText(row[branchCol])),
    cityCol === null ? null : blankIfPlaceholder(asText(row[cityCol])),
    asText(cell(row, mapping, "location")),
  );

  // Column C primary competency (+ BA experience already on requirement). Prefer structured C parse for proficiency.
  const openRgs = parseOpenRgsRequirement(primary, cell(row, mapping, "experience") != null ? asText(cell(row, mapping, "experience")) : null);
  const m = await resolveTokens(index.split(mandatoryRaw, "OTHER"), ctx);
  const d = await resolveTokens(index.split(desiredRaw, "OTHER"), ctx);
  const skills: { skillId: string; importance: SkillImportance; source: "SHEET" | "TEXT" | "AI"; minProficiency: number | null }[] = [];
  for (const s of m.resolved) {
    const fromC =
      openRgs.requiredCompetency &&
      (s.raw.includes(openRgs.requiredCompetency.originalName) ||
        s.originalName === openRgs.requiredCompetency.originalName ||
        index.name(s.skillId).toLowerCase() === openRgs.requiredCompetency.normalizedName.toLowerCase());
    const minProficiency = fromC
      ? (openRgs.requiredCompetency?.minimumProficiencyLevel ?? s.proficiency ?? null)
      : (s.proficiency ?? null);
    skills.push({ skillId: s.skillId, importance: "MANDATORY", source: "SHEET", minProficiency });
  }
  for (const s of d.resolved) if (!skills.some((x) => x.skillId === s.skillId)) skills.push({ skillId: s.skillId, importance: "DESIRED", source: "SHEET", minProficiency: null });
  if (!skills.length) {
    const ai = await aiExtractRequirementSkills({ title, description }).catch(() => null);
    if (ai) {
      const am = await resolveTokens(ai.mandatory.map((t) => ({ raw: t, token: t })), ctx);
      const ad = await resolveTokens(ai.desired.map((t) => ({ raw: t, token: t })), ctx);
      for (const s of am.resolved) skills.push({ skillId: s.skillId, importance: "MANDATORY", source: "AI", minProficiency: null });
      for (const s of ad.resolved) if (!skills.some((x) => x.skillId === s.skillId)) skills.push({ skillId: s.skillId, importance: "DESIRED", source: "AI", minProficiency: null });
    } else {
      const parts = splitRequiredOptional(`${title}. ${description ?? ""}`);
      for (const id of index.scanText(parts.required).slice(0, 8))
        skills.push({ skillId: id, importance: "MANDATORY", source: "TEXT", minProficiency: null });
      for (const id of index.scanText(parts.optional).slice(0, 6))
        if (!skills.some((x) => x.skillId === id)) skills.push({ skillId: id, importance: "DESIRED", source: "TEXT", minProficiency: null });
    }
  }

  const existing = await prisma.requirement.findUnique({
    where: { quarterId_rgsId: { quarterId, rgsId } },
    select: { id: true, location: true },
  });
  // First row for this RGS in the file replaces location; later duplicate rows add places.
  const location = mergeLocationsWithPrior ? mergeLocations(existing?.location, rowLocation) : rowLocation;

  const data = {
    title,
    account: asText(cell(row, mapping, "account")),
    project: asText(cell(row, mapping, "project")),
    businessUnit: asText(cell(row, mapping, "businessUnit")),
    location,
    country: countryForStaffing(workMode, location, asText(cell(row, mapping, "country"))),
    workMode,
    minExperience: minExp,
    maxExperience: maxExp,
    grade: asText(cell(row, mapping, "grade")),
    positions: Math.max(1, parseInteger(cell(row, mapping, "positions"), 1)),
    startDate: parseDate(cell(row, mapping, "startDate")),
    priority: parsePriority(cell(row, mapping, "priority")),
    status: parseRequirementStatus(cell(row, mapping, "status")),
    mandatorySkillsRaw: mandatoryRaw,
    desiredSkillsRaw: desiredRaw,
    description,
    raw: rawRow(grid.headers, row) as Prisma.InputJsonValue,
    importBatchId: batchId,
  };

  await prisma.$transaction(async (tx) => {
    const req = await tx.requirement.upsert({ where: { quarterId_rgsId: { quarterId, rgsId } }, update: data, create: { rgsId, quarterId, ...data } });
    // keep manual skill edits; replace sheet/AI-derived ones
    await tx.requirementSkill.deleteMany({ where: { requirementId: req.id, source: { in: ["SHEET", "TEXT", "AI"] } } });
    const manual = await tx.requirementSkill.findMany({ where: { requirementId: req.id }, select: { skillId: true } });
    const keep = new Set(manual.map((x) => x.skillId));
    const fresh = skills.filter((s) => !keep.has(s.skillId));
    if (fresh.length) await tx.requirementSkill.createMany({ data: fresh.map((s) => ({ ...s, requirementId: req.id })) });
  });
  return existing ? "updated" : "inserted";
}

async function commitProfileRow(
  grid: SheetGrid,
  row: CellValue[],
  mapping: Mapping,
  batchId: string,
  ctx: ResolveContext,
  quarterId: string,
  stats?: CompetencyImportStats,
): Promise<"inserted" | "updated"> {
  const index = await getSkillIndex();
  const employeeId = asText(cell(row, mapping, "employeeId"))?.replace(/\.0$/, "");
  if (!employeeId) throw new Error("Employee ID is empty");
  const name = asText(cell(row, mapping, "name"));
  if (!name) throw new Error("Name is empty");
  const primaryRaw = blankIfPlaceholder(asText(cell(row, mapping, "primarySkill")));
  const secondaryRaw = blankIfPlaceholder(asText(cell(row, mapping, "secondarySkills")));
  const allRaw = blankIfPlaceholder(asText(cell(row, mapping, "skills")));
  const assessedRaw = blankIfPlaceholder(asText(cell(row, mapping, "certifications")));
  const summary = asText(cell(row, mapping, "summary"));

  // Authoritative AA/AB competency parse (same structure for primary + secondary)
  const parsedCompetencies = parseTalentPoolCompetencies(primaryRaw, secondaryRaw);
  if (stats) {
    stats.employeesProcessed += 1;
    stats.primaryCompetencyRecords += parsedCompetencies.filter((c) => c.category === "PRIMARY").length;
    stats.secondaryCompetencyRecords += parsedCompetencies.filter((c) => c.category === "SECONDARY").length;
    stats.competencyRecordsWithProficiency += parsedCompetencies.filter((c) => c.proficiencyCode).length;
    stats.malformedCompetencyRecords += parsedCompetencies.filter((c) => c.parseStatus === "MALFORMED").length;
  }

  const prim = await resolveTokens(
    parsedCompetencies.filter((c) => c.category === "PRIMARY").map((c) => toLegacyParsedSkill(c)),
    ctx,
  );
  const secondary = await resolveTokens(
    parsedCompetencies.filter((c) => c.category === "SECONDARY").map((c) => toLegacyParsedSkill(c)),
    ctx,
  );
  const rest = await resolveTokens(index.split(allRaw, "OTHER"), ctx);
  const assessed = await resolveTokens(index.split(assessedRaw, "OTHER"), ctx, false);

  // Secondary must participate; primary wins isPrimary on ties. Never invent proficiency defaults.
  const skills = new Map<string, ResolvedSkill & { isPrimary: boolean }>();
  for (const s of prim.resolved) skills.set(s.skillId, { ...s, isPrimary: true });
  for (const s of secondary.resolved) {
    const prev = skills.get(s.skillId);
    if (!prev) skills.set(s.skillId, { ...s, isPrimary: false });
    else if ((s.proficiency ?? -1) > (prev.proficiency ?? -1)) {
      skills.set(s.skillId, {
        ...s,
        isPrimary: prev.isPrimary,
        conflicts: [...(prev.conflicts ?? []), ...(s.conflicts ?? []), { raw: prev.raw, token: prev.originalName ?? prev.raw, proficiencyCode: prev.proficiencyCode }],
      });
    }
  }
  for (const s of rest.resolved) if (!skills.has(s.skillId)) skills.set(s.skillId, { ...s, isPrimary: false });
  for (const s of assessed.resolved) if (!skills.has(s.skillId)) skills.set(s.skillId, { ...s, isPrimary: false });
  for (const id of index.scanText(assessedRaw)) {
    if (!skills.has(id)) {
      skills.set(id, { skillId: id, raw: assessedRaw ?? id, created: false, isPrimary: false, proficiency: null });
    }
  }
  for (const id of index.scanText(summary)) {
    if (!skills.has(id)) {
      skills.set(id, { skillId: id, raw: summary ?? id, created: false, isPrimary: false, proficiency: null });
    }
  }

  const mappCol = findHeader(grid.headers, "Mapp Reason");
  const status = applyDeployable(
    parseAvailability(cell(row, mapping, "status")),
    mappCol === null ? null : asText(row[mappCol]),
  );
  const expBand = parseExperienceRange(cell(row, mapping, "totalExperience"));
  if (stats && expBand.min == null) stats.employeeTotalExperienceUnavailable += 1;
  const data = {
    name,
    email: asText(cell(row, mapping, "email")),
    grade: asText(cell(row, mapping, "grade"))?.toUpperCase() ?? null,
    designation: asText(cell(row, mapping, "designation")),
    totalExperience: expBand.min,
    experienceMax: expBand.max != null && expBand.min != null && expBand.max > expBand.min ? expBand.max : null,
    location: asText(cell(row, mapping, "location")),
    country: asText(cell(row, mapping, "country")),
    status,
    availableFrom: parseDate(cell(row, mapping, "availableFrom")),
    currentProject: asText(cell(row, mapping, "currentProject")),
    primarySkillRaw: primaryRaw,
    skillsRaw: [secondaryRaw, allRaw].filter(Boolean).join(", ") || null,
    certifications: parseList(cell(row, mapping, "certifications")),
    summary,
    raw: rawRow(grid.headers, row) as Prisma.InputJsonValue,
    isActive: true,
    importBatchId: batchId,
  };
  const existing = await prisma.profile.findUnique({ where: { quarterId_employeeId: { quarterId, employeeId } }, select: { id: true } });
  // Avoid interactive transactions per row — 14k people × pool checkout caused Safari "Load failed" / txn timeouts.
  const p = await prisma.profile.upsert({
    where: { quarterId_employeeId: { quarterId, employeeId } },
    update: data,
    create: { employeeId, quarterId, ...data },
  });
  await prisma.profileSkill.deleteMany({ where: { profileId: p.id } });
  if (skills.size) {
    await prisma.profileSkill.createMany({
      data: [...skills.values()].map((s) => profileSkillRow(p.id, s, s.isPrimary)),
    });
  }
  return existing ? "updated" : "inserted";
}

export type ImportProgressPhase = "reading" | "importing" | "intelligence" | "matching" | "done";

export type ImportProgress = {
  phase: ImportProgressPhase;
  done: number;
  total: number;
  inserted: number;
  updated: number;
  failed: number;
  message: string;
};

export async function commitImport(opts: {
  kind: ImportKind;
  buffer: Buffer;
  fileName: string;
  sheetName?: string;
  mapping?: Mapping;
  /** Kept for older clients. A successful import always replaces that list. */
  replaceMode?: boolean;
  actorId?: string;
  quarterId?: string;
  /** Resume a batch created by startDeferredImport (Talent Pool background path). */
  existingBatchId?: string;
  onProgress?: (p: ImportProgress) => void | Promise<void>;
}) {
  const report = async (p: ImportProgress) => {
    try {
      await opts.onProgress?.(p);
    } catch {
      /* progress must not fail the import */
    }
  };

  await report({ phase: "reading", done: 0, total: 0, inserted: 0, updated: 0, failed: 0, message: "Reading workbook…" });
  const readingBeat = setInterval(() => {
    void report({
      phase: "reading",
      done: 0,
      total: 0,
      inserted: 0,
      updated: 0,
      failed: 0,
      message: "Reading workbook…",
    });
  }, 2000);
  let gridFull: SheetGrid;
  try {
    const defs = defsFor(opts.kind);
    gridFull = await readGrid(opts.buffer, opts.fileName, defs, opts.sheetName);
  } finally {
    clearInterval(readingBeat);
  }
  const defs = defsFor(opts.kind);
  const auto = autoMap(gridFull.headers, defs);
  const validated = validateAuthoritativeColumns(opts.kind === "POOL" ? "POOL" : "RGS", gridFull.headers, {
    ...auto,
    ...(opts.mapping ?? {}),
  });
  const mapping = { ...validated.suggested };
  const competencyStats = emptyCompetencyStats();
  competencyStats.columnWarnings = validated.warnings;
  const missing = defs.filter((d) => d.required && (mapping[d.field] === null || mapping[d.field] === undefined));
  if (missing.length) throw badRequest(`Map the required column(s): ${missing.map((m) => m.label).join(", ")}`);

  const keyed = rowsForImport(gridFull, mapping, opts.kind);
  const grid: SheetGrid = { ...gridFull, rows: keyed.rows, rowNumbers: keyed.rowNumbers };

  const { requireQuarter, resolveQuarter } = await import("../quarters/service.js");
  const { activeQuarterId } = await import("../quarters/context.js");
  const quarter = opts.quarterId ? await requireQuarter(opts.quarterId) : await resolveQuarter(activeQuarterId());
  const quarterId = quarter.id;
  const total = grid.rows.length;

  const batch = opts.existingBatchId
    ? await prisma.importBatch.update({
        where: { id: opts.existingBatchId },
        data: {
          sheetName: grid.sheetName,
          status: "PROCESSING",
          totalRows: total,
          mapping: mapping as Prisma.InputJsonValue,
        },
      })
    : await prisma.importBatch.create({
        data: {
          quarterId,
          kind: opts.kind,
          fileName: opts.fileName,
          sheetName: grid.sheetName,
          status: "PROCESSING",
          totalRows: total,
          mapping: mapping as Prisma.InputJsonValue,
          createdById: opts.actorId,
        },
      });

  const ctx = newResolveContext();
  const errors: RowError[] = [];
  let inserted = 0;
  let updated = 0;
  const seenKeys = new Set<string>();
  const keyField = opts.kind === "RGS" ? "rgsId" : "employeeId";
  const progressEvery = total > 2000 ? 25 : total > 500 ? 10 : 5;
  const rowNoun = opts.kind === "RGS" ? "requirements" : "people";
  let importDone = 0;

  await report({
    phase: "importing",
    done: 0,
    total,
    inserted: 0,
    updated: 0,
    failed: 0,
    message: `Importing 0 of ${total} ${rowNoun}…`,
  });

  // Heartbeat during long Talent Pool / RGS row loops so proxies do not idle-drop the stream.
  const importHeartbeat = setInterval(() => {
    void report({
      phase: "importing",
      done: importDone,
      total,
      inserted,
      updated,
      failed: errors.filter((e) => !e.message.startsWith("Duplicate")).length,
      message: `Importing ${importDone} of ${total} ${rowNoun}…`,
    });
  }, 2500);

  try {
    for (let i = 0; i < grid.rows.length; i++) {
      const row = grid.rows[i];
      const excelRow = grid.rowNumbers[i] ?? grid.headerRow + 1 + i;
      const key = asText(cell(row, mapping, keyField))?.replace(/\.0$/, "") ?? undefined;
      const priorInFile = Boolean(key && seenKeys.has(key));
      if (key && priorInFile) {
        errors.push({ row: excelRow, key, message: "Duplicate key in file — later row wins" });
      }
      if (key) seenKeys.add(key);
      try {
        const r =
          opts.kind === "RGS"
            ? await commitRequirementRow(grid, row, mapping, batch.id, ctx, quarterId, priorInFile, competencyStats)
            : await commitProfileRow(grid, row, mapping, batch.id, ctx, quarterId, competencyStats);
        if (r === "inserted") inserted++;
        else updated++;
      } catch (err) {
        errors.push({ row: excelRow, key, message: err instanceof Error ? err.message : String(err) });
      }

      const done = i + 1;
      importDone = done;
      const failedSoFar = errors.filter((e) => !e.message.startsWith("Duplicate")).length;
      if (done === total || done % progressEvery === 0) {
        await prisma.importBatch.update({
          where: { id: batch.id },
          data: { inserted, updated, failed: failedSoFar, newSkills: ctx.newSkills },
        }).catch(() => undefined);
        await report({
          phase: "importing",
          done,
          total,
          inserted,
          updated,
          failed: failedSoFar,
          message: `Importing ${done} of ${total} ${rowNoun}…`,
        });
      }
    }
  } finally {
    clearInterval(importHeartbeat);
  }

  const failed = errors.filter((e) => !e.message.startsWith("Duplicate")).length;
  let deactivated = 0;
  let closed = 0;
  const loaded = inserted + updated > 0 && seenKeys.size > 0 && failed < grid.rows.length;
  if (loaded) {
    const keep = [...seenKeys];
    if (opts.kind === "POOL") {
      const res = await prisma.profile.updateMany({
        where: { quarterId, employeeId: { notIn: keep }, isActive: true },
        data: { isActive: false },
      });
      deactivated = res.count;
    } else {
      const res = await prisma.requirement.updateMany({
        where: { quarterId, rgsId: { notIn: keep }, status: { in: ["OPEN", "SOURCING", "PROPOSED", "ON_HOLD"] } },
        data: { status: "CANCELLED" },
      });
      closed = res.count;
    }
  }

  invalidateSkillIndex();
  invalidatePool();

  let intelligence: { total: number; processed: number; skipped: number; matchReady: number; needsReview: number } | null = null;
  if (opts.kind === "RGS" && loaded) {
    const rgsIds = [...seenKeys];
    await report({
      phase: "intelligence",
      done: 0,
      total: rgsIds.length,
      inserted,
      updated,
      failed,
      message: `Understanding ${rgsIds.length} imported requirements…`,
    });
    try {
      const { persistIntelligenceForQuarter } = await import("../intelligence/persist.js");
      intelligence = await persistIntelligenceForQuarter(quarterId, {
        force: true,
        rgsIds,
        onProgress: async ({ done: d, total: t }) => {
          await report({
            phase: "intelligence",
            done: d,
            total: t,
            inserted,
            updated,
            failed,
            message: `Understanding requirements ${d} of ${t}…`,
          });
        },
      });
      logger.info("requirement intelligence persisted", intelligence);
    } catch (err) {
      logger.error("requirement intelligence failed", { err: String(err) });
    }
  }

  if (opts.kind === "POOL" && competencyStats.employeesProcessed) {
    const uniq = await prisma.profileSkill.findMany({
      where: { profile: { quarterId, importBatchId: batch.id } },
      select: { skillId: true },
      distinct: ["skillId"],
    });
    competencyStats.uniqueNormalizedCompetencies = uniq.length;
  }

  const done = await prisma.importBatch.update({
    where: { id: batch.id },
    data: {
      status: failed ? (failed === grid.rows.length ? "FAILED" : "COMPLETED_WITH_ERRORS") : "COMPLETED",
      inserted,
      updated,
      failed,
      newSkills: ctx.newSkills,
      errors: errors.slice(0, 500) as unknown as Prisma.InputJsonValue,
      intelligenceSummary: {
        normalizationVersion: COMPETENCY_NORMALIZATION_VERSION,
        ...competencyStats,
      } as Prisma.InputJsonValue,
      finishedAt: new Date(),
    },
  });

  const poolCount = await prisma.profile.count({ where: { quarterId, isActive: true } });
  const openRgsCount = await prisma.requirement.count({
    where: { quarterId, status: { in: ["OPEN", "SOURCING", "PROPOSED"] } },
  });
  let rm: { requirements: number; matches: number; ms: number } | null = null;
  let matchingDeferred = false;

  // Talent Pool rematch is O(open RGS × pool) and routinely exceeds Azure's HTTP timeout.
  // Always finish the import response first; rematch continues in the background.
  // Same for large RGS imports against a non-trivial pool.
  const shouldDeferRematch =
    loaded &&
    poolCount > 0 &&
    openRgsCount > 0 &&
    (opts.kind === "POOL" || poolCount >= 200 || openRgsCount >= 150);

  if (!loaded) {
    // nothing useful to match
  } else if (poolCount === 0) {
    await report({
      phase: "matching",
      done: 0,
      total: 0,
      inserted,
      updated,
      failed,
      message: "No talent pool in this quarter yet — matching skipped",
    });
  } else if (openRgsCount === 0) {
    await report({
      phase: "matching",
      done: 0,
      total: 0,
      inserted,
      updated,
      failed,
      message: "No open RGS in this quarter yet — matching skipped",
    });
  } else if (shouldDeferRematch) {
    matchingDeferred = true;
    await report({
      phase: "matching",
      done: 0,
      total: openRgsCount,
      inserted,
      updated,
      failed,
      message: `Sheet saved. Matching ${openRgsCount.toLocaleString()} RGS against ${poolCount.toLocaleString()} people continues in the background…`,
    });
    const summary = {
      normalizationVersion: COMPETENCY_NORMALIZATION_VERSION,
      ...competencyStats,
      matchingStatus: "running" as const,
      matchingQueuedAt: new Date().toISOString(),
      matchingPoolSize: poolCount,
      matchingRgsCount: openRgsCount,
      matchingDone: 0,
      matchingTotal: openRgsCount,
    };
    await prisma.importBatch
      .update({
        where: { id: batch.id },
        data: { intelligenceSummary: summary as Prisma.InputJsonValue },
      })
      .catch(() => undefined);
    scheduleBackgroundRematch(quarterId, batch.id, poolCount, openRgsCount);
  } else {
    let matchDone = 0;
    let matchTotal = 0;
    await report({
      phase: "matching",
      done: 0,
      total: 0,
      inserted,
      updated,
      failed,
      message: `Matching against talent pool (${poolCount.toLocaleString()} people)…`,
    });
    const heartbeat = setInterval(() => {
      void report({
        phase: "matching",
        done: matchDone,
        total: matchTotal,
        inserted,
        updated,
        failed,
        message:
          matchTotal > 0
            ? `Matching ${matchDone} of ${matchTotal} requirements against ${poolCount.toLocaleString()} people…`
            : `Matching against talent pool (${poolCount.toLocaleString()} people)…`,
      });
    }, 2500);
    try {
      rm = await rematch(undefined, quarterId, async ({ done: d, total: t }) => {
        matchDone = d;
        matchTotal = t;
        await report({
          phase: "matching",
          done: d,
          total: t,
          inserted,
          updated,
          failed,
          message: `Matching ${d} of ${t} requirements against ${poolCount.toLocaleString()} people…`,
        });
      }).catch((err) => {
        logger.error("rematch after import failed", { err: String(err) });
        return null;
      });
    } finally {
      clearInterval(heartbeat);
    }
  }

  await report({
    phase: "done",
    done: total,
    total,
    inserted,
    updated,
    failed,
    message: matchingDeferred
      ? "Import complete — matching continues in the background"
      : "Import complete",
  });

  // Re-read batch so intelligenceSummary includes matchingStatus when deferred
  const batchOut = matchingDeferred
    ? await prisma.importBatch.findUnique({ where: { id: batch.id } }).then((b) => b ?? done)
    : done;

  return { batch: batchOut, deactivated, closed, rematch: rm, intelligence, matchingDeferred };
}

/** One rematch at a time — overlapping pool uploads should queue, not thrash the DB. */
let rematchChain: Promise<void> = Promise.resolve();
let activeMatchingBatchId: string | null = null;

async function patchBatchMatching(
  batchId: string,
  patch: Record<string, unknown>,
) {
  const prev = await prisma.importBatch.findUnique({
    where: { id: batchId },
    select: { intelligenceSummary: true },
  });
  const summary =
    prev?.intelligenceSummary && typeof prev.intelligenceSummary === "object"
      ? { ...(prev.intelligenceSummary as Record<string, unknown>) }
      : {};
  await prisma.importBatch.update({
    where: { id: batchId },
    data: { intelligenceSummary: { ...summary, ...patch } as Prisma.InputJsonValue },
  });
}

/** Cancel in-flight background rematch and mark any running import jobs as cancelled. */
export async function stopBackgroundMatching() {
  const batchId = activeMatchingBatchId;
  cancelRematch();
  // Drop queued work after the current cancelled rematch settles
  rematchChain = rematchChain.catch(() => undefined).then(() => undefined);
  activeMatchingBatchId = null;

  const recent = await prisma.importBatch.findMany({
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { id: true, intelligenceSummary: true },
  });
  let stopped = 0;
  for (const row of recent) {
    const s = row.intelligenceSummary;
    if (!s || typeof s !== "object") continue;
    const status = (s as { matchingStatus?: string }).matchingStatus;
    if (status !== "running" && status !== "queued") continue;
    await patchBatchMatching(row.id, {
      matchingStatus: "failed",
      matchingError: "Stopped by user",
      matchingFinishedAt: new Date().toISOString(),
    }).catch(() => undefined);
    stopped += 1;
  }
  if (batchId) {
    await patchBatchMatching(batchId, {
      matchingStatus: "failed",
      matchingError: "Stopped by user",
      matchingFinishedAt: new Date().toISOString(),
    }).catch(() => undefined);
  }
  logger.info("background matching stopped", { stopped, batchId });
  return { stopped, batchId };
}

export type ImportResultPayload = {
  batch: Awaited<ReturnType<typeof commitImport>>["batch"];
  deactivated: number;
  closed: number;
  rematch: { requirements: number; matches: number; ms: number } | null;
  intelligence?: { total: number; processed: number; skipped: number; matchReady: number; needsReview: number } | null;
  matchingDeferred?: boolean;
  importDeferred?: boolean;
};

export type ImportJobSnapshot = ImportProgress & {
  status: "running" | "done" | "failed";
  batchId: string;
  error?: string;
  result?: ImportResultPayload;
};

const importJobs = new Map<string, ImportJobSnapshot>();

async function patchBatchImportProgress(batchId: string, patch: Record<string, unknown>) {
  const prev = await prisma.importBatch.findUnique({
    where: { id: batchId },
    select: { intelligenceSummary: true },
  });
  const summary =
    prev?.intelligenceSummary && typeof prev.intelligenceSummary === "object"
      ? { ...(prev.intelligenceSummary as Record<string, unknown>) }
      : {};
  await prisma.importBatch.update({
    where: { id: batchId },
    data: { intelligenceSummary: { ...summary, ...patch } as Prisma.InputJsonValue },
  });
}

/**
 * Talent Pool imports of ~10k+ rows hold the HTTP stream open longer than Safari / Azure idle
 * limits allow ("Load failed"). Accept the file, return immediately, finish in the background.
 */
export async function startDeferredImport(opts: {
  kind: ImportKind;
  buffer: Buffer;
  fileName: string;
  sheetName?: string;
  mapping?: Mapping;
  replaceMode?: boolean;
  actorId?: string;
  quarterId?: string;
}): Promise<{ batchId: string; fileName: string }> {
  const { requireQuarter, resolveQuarter } = await import("../quarters/service.js");
  const { activeQuarterId } = await import("../quarters/context.js");
  const quarter = opts.quarterId ? await requireQuarter(opts.quarterId) : await resolveQuarter(activeQuarterId());
  const quarterId = quarter.id;

  const batch = await prisma.importBatch.create({
    data: {
      quarterId,
      kind: opts.kind,
      fileName: opts.fileName,
      status: "PROCESSING",
      totalRows: 0,
      mapping: (opts.mapping ?? {}) as Prisma.InputJsonValue,
      createdById: opts.actorId,
      intelligenceSummary: {
        importStatus: "running",
        importPhase: "reading",
        importMessage: "Accepted — importing in the background…",
        importDone: 0,
        importTotal: 0,
      } as Prisma.InputJsonValue,
    },
  });

  const ext = path.extname(opts.fileName || "") || ".xlsx";
  const tmpPath = path.join(os.tmpdir(), `ramp-import-${batch.id}${ext}`);
  await fs.writeFile(tmpPath, opts.buffer);

  const snap: ImportJobSnapshot = {
    batchId: batch.id,
    status: "running",
    phase: "reading",
    done: 0,
    total: 0,
    inserted: 0,
    updated: 0,
    failed: 0,
    message: "Accepted — importing in the background…",
  };
  importJobs.set(batch.id, snap);

  void (async () => {
    let lastPersist = 0;
    try {
      const buffer = await fs.readFile(tmpPath);
      const result = await commitImport({
        kind: opts.kind,
        buffer,
        fileName: opts.fileName,
        sheetName: opts.sheetName,
        mapping: opts.mapping,
        replaceMode: opts.replaceMode,
        actorId: opts.actorId,
        quarterId,
        existingBatchId: batch.id,
        onProgress: async (p) => {
          const next: ImportJobSnapshot = { ...snap, ...p, status: "running", batchId: batch.id };
          importJobs.set(batch.id, next);
          const step = p.total > 5000 ? 100 : p.total > 1000 ? 40 : 20;
          if (p.phase !== "importing" || p.done === p.total || p.done - lastPersist >= step || p.done <= 1) {
            lastPersist = p.done;
            await patchBatchImportProgress(batch.id, {
              importStatus: "running",
              importPhase: p.phase,
              importMessage: p.message,
              importDone: p.done,
              importTotal: p.total,
              importInserted: p.inserted,
              importUpdated: p.updated,
              importFailed: p.failed,
            }).catch(() => undefined);
          }
        },
      });
      const doneSnap: ImportJobSnapshot = {
        batchId: batch.id,
        status: "done",
        phase: "done",
        done: result.batch.totalRows,
        total: result.batch.totalRows,
        inserted: result.batch.inserted,
        updated: result.batch.updated,
        failed: result.batch.failed,
        message: result.matchingDeferred
          ? "Import complete — matching continues in the background"
          : "Import complete",
        result: { ...result, importDeferred: false },
      };
      importJobs.set(batch.id, doneSnap);
      await patchBatchImportProgress(batch.id, {
        importStatus: "done",
        importPhase: "done",
        importMessage: doneSnap.message,
        importDone: doneSnap.done,
        importTotal: doneSnap.total,
        importFinishedAt: new Date().toISOString(),
      }).catch(() => undefined);
      logger.info("deferred import complete", {
        batchId: batch.id,
        inserted: result.batch.inserted,
        updated: result.batch.updated,
        failed: result.batch.failed,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error("deferred import failed", { batchId: batch.id, err: message });
      importJobs.set(batch.id, {
        batchId: batch.id,
        status: "failed",
        phase: "done",
        done: 0,
        total: 0,
        inserted: 0,
        updated: 0,
        failed: 0,
        message,
        error: message,
      });
      await prisma.importBatch
        .update({
          where: { id: batch.id },
          data: {
            status: "FAILED",
            finishedAt: new Date(),
            errors: [{ row: 0, message }] as unknown as Prisma.InputJsonValue,
          },
        })
        .catch(() => undefined);
      await patchBatchImportProgress(batch.id, {
        importStatus: "failed",
        importError: message,
        importFinishedAt: new Date().toISOString(),
      }).catch(() => undefined);
    } finally {
      await fs.unlink(tmpPath).catch(() => undefined);
    }
  })();

  return { batchId: batch.id, fileName: opts.fileName };
}

/** Live Talent Pool / deferred import progress (memory first, then batch row). */
export async function getImportJobProgress(batchId: string): Promise<ImportJobSnapshot | null> {
  const live = importJobs.get(batchId);
  if (live) return live;

  const batch = await prisma.importBatch.findUnique({
    where: { id: batchId },
    select: {
      id: true,
      status: true,
      totalRows: true,
      inserted: true,
      updated: true,
      failed: true,
      intelligenceSummary: true,
      finishedAt: true,
    },
  });
  if (!batch) return null;
  const s = (batch.intelligenceSummary ?? {}) as Record<string, unknown>;
  const importStatus = typeof s.importStatus === "string" ? s.importStatus : null;
  if (importStatus === "running" || batch.status === "PROCESSING") {
    return {
      batchId: batch.id,
      status: "running",
      phase: (typeof s.importPhase === "string" ? s.importPhase : "importing") as ImportProgressPhase,
      done: Number(s.importDone ?? batch.inserted + batch.updated),
      total: Number(s.importTotal ?? batch.totalRows),
      inserted: Number(s.importInserted ?? batch.inserted),
      updated: Number(s.importUpdated ?? batch.updated),
      failed: Number(s.importFailed ?? batch.failed),
      message: typeof s.importMessage === "string" ? s.importMessage : "Importing…",
    };
  }
  if (importStatus === "failed" || batch.status === "FAILED") {
    return {
      batchId: batch.id,
      status: "failed",
      phase: "done",
      done: batch.inserted + batch.updated,
      total: batch.totalRows,
      inserted: batch.inserted,
      updated: batch.updated,
      failed: batch.failed,
      message: typeof s.importError === "string" ? s.importError : "Import failed",
      error: typeof s.importError === "string" ? s.importError : "Import failed",
    };
  }
  if (importStatus === "done" || batch.status === "COMPLETED" || batch.status === "COMPLETED_WITH_ERRORS") {
    const full = await prisma.importBatch.findUnique({ where: { id: batchId } });
    if (!full) return null;
    return {
      batchId: full.id,
      status: "done",
      phase: "done",
      done: full.totalRows,
      total: full.totalRows,
      inserted: full.inserted,
      updated: full.updated,
      failed: full.failed,
      message: typeof s.importMessage === "string" ? s.importMessage : "Import complete",
      result: {
        batch: full,
        deactivated: 0,
        closed: 0,
        rematch: null,
        matchingDeferred:
          typeof s.matchingStatus === "string" &&
          (s.matchingStatus === "running" || s.matchingStatus === "queued" || s.matchingStatus === "done"),
        importDeferred: false,
      },
    };
  }
  return null;
}

/** Public progress snapshot for the Imports UI (Matched X of Y RGS). */
export async function getImportMatchingProgress(batchId: string) {
  const batch = await prisma.importBatch.findUnique({
    where: { id: batchId },
    select: { id: true, kind: true, fileName: true, intelligenceSummary: true, finishedAt: true },
  });
  if (!batch) return null;
  const s = (batch.intelligenceSummary ?? {}) as Record<string, unknown>;
  const status = typeof s.matchingStatus === "string" ? s.matchingStatus : null;
  if (!status) return { batchId: batch.id, status: "none" as const };
  return {
    batchId: batch.id,
    kind: batch.kind,
    fileName: batch.fileName,
    status: status as "running" | "done" | "failed" | "queued",
    done: Number(s.matchingDone ?? 0),
    total: Number(s.matchingTotal ?? s.matchingRgsCount ?? 0),
    poolSize: Number(s.matchingPoolSize ?? 0),
    matches: s.matchingMatches != null ? Number(s.matchingMatches) : null,
    ms: s.matchingMs != null ? Number(s.matchingMs) : null,
    error: typeof s.matchingError === "string" ? s.matchingError : null,
    finishedAt: typeof s.matchingFinishedAt === "string" ? s.matchingFinishedAt : null,
  };
}

function scheduleBackgroundRematch(
  quarterId: string,
  batchId: string,
  poolCount: number,
  openRgsCount: number,
) {
  rematchChain = rematchChain
    .then(async () => {
      activeMatchingBatchId = batchId;
      logger.info("background rematch starting", { quarterId, batchId, poolCount, openRgsCount });
      const t0 = Date.now();
      let lastPersist = 0;
      try {
        await patchBatchMatching(batchId, {
          matchingStatus: "running",
          matchingDone: 0,
          matchingTotal: openRgsCount,
          matchingPoolSize: poolCount,
        });
        const rm = await rematch(undefined, quarterId, async ({ done, total }) => {
          // Persist periodically so the UI can show "45 of 733" without thrashing the DB pool
          const step = total > 1000 ? 25 : 5;
          if (done === total || done - lastPersist >= step || done === 1) {
            lastPersist = done;
            await patchBatchMatching(batchId, {
              matchingStatus: "running",
              matchingDone: done,
              matchingTotal: total,
              matchingPoolSize: poolCount,
            }).catch(() => undefined);
          }
        });
        await patchBatchMatching(batchId, {
          matchingStatus: "done",
          matchingDone: rm.requirements,
          matchingTotal: rm.requirements,
          matchingFinishedAt: new Date().toISOString(),
          matchingRequirements: rm.requirements,
          matchingMatches: rm.matches,
          matchingMs: rm.ms,
        });
        logger.info("background rematch complete", { quarterId, batchId, ...rm, wallMs: Date.now() - t0 });
      } catch (err) {
        if (err instanceof RematchCancelledError) {
          logger.info("background rematch cancelled", { quarterId, batchId });
          await patchBatchMatching(batchId, {
            matchingStatus: "failed",
            matchingError: "Stopped by user",
            matchingFinishedAt: new Date().toISOString(),
          }).catch(() => undefined);
        } else {
          logger.error("background rematch failed", { quarterId, batchId, err: String(err) });
          await patchBatchMatching(batchId, {
            matchingStatus: "failed",
            matchingError: err instanceof Error ? err.message : String(err),
            matchingFinishedAt: new Date().toISOString(),
          }).catch(() => undefined);
        }
      } finally {
        if (activeMatchingBatchId === batchId) activeMatchingBatchId = null;
      }
    })
    .catch((err) => {
      logger.error("background rematch chain error", { err: String(err) });
    });
}
