/**
 * Quarter-wise matching sheet extract for Command center.
 * Uses stored MatchResult rows (same pool the Command center coverage uses).
 */
import ExcelJS from "exceljs";
import { prisma } from "../../lib/prisma.js";
import { activeQuarterId, qReq } from "../quarters/context.js";
import { ACTIVE_RGS_STATUSES, excludeSheetLocked } from "../matching/service.js";
import type { MatchOutcome } from "../matching/engine.js";

export type MatchCountFilter = "any" | "eq1" | "gte1" | "gte3" | "gte5";
export type MinTierFilter = "EXACT" | "STRONG" | "PARTIAL";

export type MatchingExtractFilters = {
  /** How many match profiles to write per included RGS (rank order). */
  topN: number;
  /** Which RGS to include based on how many qualifying matches they have. */
  rgsMatchCount: MatchCountFilter;
  /** Lowest tier to keep (EXACT = exact only; STRONG = exact+strong; PARTIAL = all). */
  minTier: MinTierFilter;
  /** Empty = any priority. */
  priority?: string;
  includeAllocated: boolean;
};

export type MatchingExtractPreview = {
  quarterId: string | null;
  quarterLabel: string;
  filters: MatchingExtractFilters;
  rgsInScope: number;
  rgsIncluded: number;
  matchRows: number;
  /** Helpful distribution of RGS by qualifying match count (before topN cap). */
  distribution: { label: string; count: number }[];
};

type ExtractRow = {
  rgsId: string;
  title: string;
  account: string | null;
  priority: string;
  location: string | null;
  experience: string;
  grade: string | null;
  positions: number;
  staffableMatches: number;
  rank: number;
  employeeId: string;
  name: string;
  email: string | null;
  score: number;
  tier: string;
  profileGrade: string | null;
  profileExp: number | null;
  profileLocation: string | null;
  status: string;
  availableFrom: string;
  matched: string;
  partial: string;
  gaps: string;
  flags: string;
  currentProject: string | null;
};

const TIER_RANK: Record<string, number> = { EXACT: 3, STRONG: 2, PARTIAL: 1 };

function tierAllowed(tier: string, minTier: MinTierFilter): boolean {
  return (TIER_RANK[tier] ?? 0) >= (TIER_RANK[minTier] ?? 0);
}

function passesMatchCount(n: number, filter: MatchCountFilter): boolean {
  switch (filter) {
    case "eq1":
      return n === 1;
    case "gte1":
    case "any":
      return n >= 1;
    case "gte3":
      return n >= 3;
    case "gte5":
      return n >= 5;
    default:
      return n >= 1;
  }
}

function fmtExp(min: number | null, max: number | null) {
  if (min === null && max === null) return "Any";
  if (max === null) return `${min}+ yrs`;
  return `${min ?? 0}–${max} yrs`;
}

function parseBreakdown(raw: unknown): Pick<MatchOutcome, "matched" | "partial" | "gaps" | "flags"> {
  if (!raw || typeof raw !== "object") return { matched: [], partial: [], gaps: [], flags: [] };
  const o = raw as Partial<MatchOutcome>;
  return {
    matched: Array.isArray(o.matched) ? o.matched.map(String) : [],
    partial: Array.isArray(o.partial) ? o.partial.map(String) : [],
    gaps: Array.isArray(o.gaps) ? o.gaps.map(String) : [],
    flags: Array.isArray(o.flags) ? o.flags.map(String) : [],
  };
}

function normalizeFilters(input: Partial<MatchingExtractFilters>): MatchingExtractFilters {
  const topN = Math.min(50, Math.max(1, Number(input.topN) || 3));
  const rgsMatchCount = (["any", "eq1", "gte1", "gte3", "gte5"].includes(String(input.rgsMatchCount))
    ? input.rgsMatchCount
    : "gte1") as MatchCountFilter;
  const minTier = (["EXACT", "STRONG", "PARTIAL"].includes(String(input.minTier))
    ? input.minTier
    : "PARTIAL") as MinTierFilter;
  return {
    topN,
    rgsMatchCount,
    minTier,
    priority: input.priority?.trim() || undefined,
    includeAllocated: Boolean(input.includeAllocated),
  };
}

async function loadExtractDataset(filters: MatchingExtractFilters): Promise<{
  quarterLabel: string;
  rows: ExtractRow[];
  rgsInScope: number;
  rgsIncluded: number;
  distribution: { label: string; count: number }[];
}> {
  const quarterId = activeQuarterId();
  const quarter = quarterId
    ? await prisma.quarter.findUnique({ where: { id: quarterId }, select: { label: true } })
    : null;
  const quarterLabel = quarter?.label ?? "All quarters";

  const where = qReq({
    status: { in: [...ACTIVE_RGS_STATUSES] },
    AND: [excludeSheetLocked()],
    ...(filters.priority ? { priority: filters.priority as "P1" | "P2" | "P3" } : {}),
  });

  const requirements = await prisma.requirement.findMany({
    where,
    orderBy: [{ priority: "asc" }, { startDate: "asc" }, { rgsId: "asc" }],
    select: {
      id: true,
      rgsId: true,
      title: true,
      functionalRole: true,
      account: true,
      priority: true,
      location: true,
      grade: true,
      positions: true,
      minExperience: true,
      maxExperience: true,
      matches: {
        orderBy: { rank: "asc" },
        select: {
          rank: true,
          score: true,
          tier: true,
          breakdown: true,
          profile: {
            select: {
              employeeId: true,
              name: true,
              email: true,
              grade: true,
              totalExperience: true,
              location: true,
              status: true,
              availableFrom: true,
              currentProject: true,
            },
          },
        },
      },
    },
  });

  const dist = { eq1: 0, gte1: 0, gte3: 0, gte5: 0, none: 0 };
  const rows: ExtractRow[] = [];
  let rgsIncluded = 0;

  for (const r of requirements) {
    let matches = r.matches.filter((m) => tierAllowed(m.tier, filters.minTier));
    if (!filters.includeAllocated) {
      matches = matches.filter((m) => m.profile.status !== "ALLOCATED");
    }
    const n = matches.length;
    if (n === 0) dist.none += 1;
    if (n === 1) dist.eq1 += 1;
    if (n >= 1) dist.gte1 += 1;
    if (n >= 3) dist.gte3 += 1;
    if (n >= 5) dist.gte5 += 1;

    if (!passesMatchCount(n, filters.rgsMatchCount)) continue;
    rgsIncluded += 1;
    const take = matches.slice(0, filters.topN);
    for (const m of take) {
      const bd = parseBreakdown(m.breakdown);
      rows.push({
        rgsId: r.rgsId,
        title: r.functionalRole || r.title,
        account: r.account,
        priority: r.priority,
        location: r.location,
        experience: fmtExp(r.minExperience, r.maxExperience),
        grade: r.grade,
        positions: r.positions,
        staffableMatches: n,
        rank: m.rank,
        employeeId: m.profile.employeeId,
        name: m.profile.name,
        email: m.profile.email,
        score: m.score,
        tier: m.tier,
        profileGrade: m.profile.grade,
        profileExp: m.profile.totalExperience,
        profileLocation: m.profile.location,
        status: m.profile.status,
        availableFrom: m.profile.availableFrom ? m.profile.availableFrom.toISOString().slice(0, 10) : "",
        matched: bd.matched.join(", "),
        partial: bd.partial.join(", "),
        gaps: bd.gaps.join(", "),
        flags: bd.flags.join("; "),
        currentProject: m.profile.currentProject,
      });
    }
  }

  return {
    quarterLabel,
    rows,
    rgsInScope: requirements.length,
    rgsIncluded,
    distribution: [
      { label: "Exactly 1 match", count: dist.eq1 },
      { label: "1+ matches", count: dist.gte1 },
      { label: "3+ matches", count: dist.gte3 },
      { label: "5+ matches", count: dist.gte5 },
      { label: "No qualifying match", count: dist.none },
    ],
  };
}

export async function previewMatchingExtract(
  input: Partial<MatchingExtractFilters>,
): Promise<MatchingExtractPreview> {
  const filters = normalizeFilters(input);
  const data = await loadExtractDataset(filters);
  return {
    quarterId: activeQuarterId(),
    quarterLabel: data.quarterLabel,
    filters,
    rgsInScope: data.rgsInScope,
    rgsIncluded: data.rgsIncluded,
    matchRows: data.rows.length,
    distribution: data.distribution,
  };
}

export async function matchingExtractWorkbook(input: Partial<MatchingExtractFilters>): Promise<{
  buffer: ExcelJS.Buffer;
  filename: string;
  preview: MatchingExtractPreview;
}> {
  const filters = normalizeFilters(input);
  const data = await loadExtractDataset(filters);
  const preview: MatchingExtractPreview = {
    quarterId: activeQuarterId(),
    quarterLabel: data.quarterLabel,
    filters,
    rgsInScope: data.rgsInScope,
    rgsIncluded: data.rgsIncluded,
    matchRows: data.rows.length,
    distribution: data.distribution,
  };

  const wb = new ExcelJS.Workbook();
  wb.creator = "RAMP";
  wb.created = new Date();

  const sum = wb.addWorksheet("Extract settings");
  sum.columns = [{ width: 28 }, { width: 56 }];
  const settings: [string, string][] = [
    ["Quarter", data.quarterLabel],
    ["Generated (UTC)", new Date().toISOString().slice(0, 16).replace("T", " ")],
    ["Matches per RGS (top N)", String(filters.topN)],
    ["RGS match-count filter", filters.rgsMatchCount],
    ["Minimum tier", filters.minTier],
    ["Priority", filters.priority ?? "Any"],
    ["Include allocated", filters.includeAllocated ? "Yes" : "No"],
    ["Open RGS in scope", String(data.rgsInScope)],
    ["RGS included", String(data.rgsIncluded)],
    ["Match rows written", String(data.rows.length)],
  ];
  for (const [k, v] of settings) {
    const row = sum.addRow([k, v]);
    row.getCell(1).font = { bold: true };
  }
  sum.addRow([]);
  sum.addRow(["Distribution (qualifying matches before top-N cap)", "Count"]).font = { bold: true };
  for (const d of data.distribution) sum.addRow([d.label, d.count]);

  const ws = wb.addWorksheet("Matching extract");
  ws.columns = [
    { header: "RGS ID", key: "rgsId", width: 12 },
    { header: "Role", key: "title", width: 28 },
    { header: "Account", key: "account", width: 18 },
    { header: "Priority", key: "priority", width: 9 },
    { header: "Location", key: "location", width: 16 },
    { header: "Experience", key: "experience", width: 12 },
    { header: "Grade", key: "grade", width: 10 },
    { header: "Positions", key: "positions", width: 10 },
    { header: "Staffable matches", key: "staffableMatches", width: 16 },
    { header: "Rank", key: "rank", width: 7 },
    { header: "Employee ID", key: "employeeId", width: 14 },
    { header: "Name", key: "name", width: 22 },
    { header: "Fit score", key: "score", width: 10 },
    { header: "Tier", key: "tier", width: 10 },
    { header: "Profile grade", key: "profileGrade", width: 12 },
    { header: "Profile exp (yrs)", key: "profileExp", width: 14 },
    { header: "Profile location", key: "profileLocation", width: 14 },
    { header: "Availability", key: "status", width: 12 },
    { header: "Available from", key: "availableFrom", width: 14 },
    { header: "Matched skills", key: "matched", width: 36 },
    { header: "Transferable", key: "partial", width: 28 },
    { header: "Skill gaps", key: "gaps", width: 28 },
    { header: "Flags", key: "flags", width: 28 },
    { header: "Email", key: "email", width: 26 },
    { header: "Current project", key: "currentProject", width: 20 },
  ];
  for (const row of data.rows) ws.addRow(row);
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: "FFFFFFFF" } };
  header.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1D1D1F" } };
  header.alignment = { vertical: "middle" };
  header.height = 22;
  ws.views = [{ state: "frozen", ySplit: 1 }];
  ws.autoFilter = { from: "A1", to: "Y1" };

  const safeQuarter = data.quarterLabel.replace(/[^\w.-]+/g, "_");
  const filename = `RAMP_Matching_${safeQuarter}_top${filters.topN}_${filters.rgsMatchCount}.xlsx`;
  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, filename, preview };
}

export { normalizeFilters };
