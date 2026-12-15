import { Router } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/auth.js";
import { ACTIVE_RGS_STATUSES } from "../services/matching/service.js";
import { activeQuarterId, qProf, qReq } from "../services/quarters/context.js";
import { audit } from "../lib/audit.js";
import { matchingExtractWorkbook, previewMatchingExtract } from "../services/export/matchingExtract.js";

export const dashboardRouter = Router();

/** Short TTL so Command center reopens instantly after the first load. */
const dashCache = new Map<string, { at: number; payload: unknown }>();
const DASH_TTL_MS = 20_000;

type LeanReq = {
  id: string;
  rgsId: string;
  title: string;
  account: string | null;
  priority: string;
  startDate: Date | null;
  createdAt: Date;
  status: string;
  workMode: string | null;
  poolExact: number;
  poolStrong: number;
  poolPartial: number;
  sheetStatus: string;
  bestScore: number | null;
};

function statusLabel(stored: string, sheet: string): string {
  if (sheet) return sheet;
  const known: Record<string, string> = {
    OPEN: "Open",
    SOURCING: "In Progress",
    PROPOSED: "Proposed",
    ON_HOLD: "On Hold",
    FULFILLED: "Fulfilled",
    CANCELLED: "Cancelled",
  };
  return known[stored] ?? (stored || "Open");
}

dashboardRouter.get(
  "/",
  requirePermission("dashboard:read"),
  h(async (_req, res) => {
    const quarterId = activeQuarterId();
    const cacheKey = quarterId || "all";
    const cached = dashCache.get(cacheKey);
    if (cached && Date.now() - cached.at < DASH_TTL_MS) {
      res.json(cached.payload);
      return;
    }

    const activeStatuses = [...ACTIVE_RGS_STATUSES];
    /** Sheet book = active open demand + Locked/On Hold (Locked imports as ON_HOLD). */
    const bookStatuses = [...ACTIVE_RGS_STATUSES, "ON_HOLD"] as const;
    const activeWhere = qReq({ status: { in: activeStatuses } });

    const [poolByStatus, lastMatch, reqs, skillDemand] = await Promise.all([
      prisma.profile.groupBy({ by: ["status"], where: qProf({ isActive: true }), _count: true }),
      prisma.matchResult.findFirst({
        where: { requirement: qReq({}) },
        orderBy: { computedAt: "desc" },
        select: { computedAt: true },
      }),
      // Lean rows only — never pull full Open RGS `raw` JSON (that alone dominated latency).
      prisma.$queryRaw<LeanReq[]>`
        SELECT
          r.id,
          r."rgsId",
          r.title,
          r.account,
          r.priority::text AS priority,
          r."startDate",
          r."createdAt",
          r.status::text AS status,
          r."workMode",
          r."poolExact",
          r."poolStrong",
          r."poolPartial",
          COALESCE(r.raw->>'Requirement Status', '') AS "sheetStatus",
          (
            SELECT m.score
            FROM "MatchResult" m
            WHERE m."requirementId" = r.id
            ORDER BY m.rank ASC
            LIMIT 1
          ) AS "bestScore"
        FROM "Requirement" r
        WHERE r.status::text IN (${Prisma.join([...bookStatuses])})
          ${quarterId ? Prisma.sql`AND r."quarterId" = ${quarterId}` : Prisma.empty}
      `,
      prisma.requirementSkill.groupBy({
        by: ["skillId"],
        where: { importance: "MANDATORY", requirement: activeWhere },
        _count: { _all: true },
        orderBy: { _count: { skillId: "desc" } },
        take: 12,
      }),
    ]);

    const openReqs = reqs.filter(
      (r) => activeStatuses.includes(r.status as (typeof activeStatuses)[number]) && !/lock/i.test(r.sheetStatus || ""),
    );
    const onHoldOrLocked = Math.max(0, reqs.length - openReqs.length);

    const fulfil = { EXACT: 0, STRONG: 0, PARTIAL: 0, NONE: 0 } as Record<string, number>;
    const coverage = openReqs.map((r) => {
      const fulfillable =
        r.poolExact >= 1 ? "EXACT" : r.poolStrong >= 1 ? "STRONG" : r.poolPartial > 0 ? "PARTIAL" : "NONE";
      fulfil[fulfillable] += 1;
      return {
        id: r.id,
        rgsId: r.rgsId,
        title: r.title,
        account: r.account,
        priority: r.priority,
        open: 1,
        best: r.bestScore ?? 0,
        fulfillable,
        startDate: r.startDate,
      };
    });

    const topSkillIds = skillDemand.map((s) => s.skillId);
    const [skillRows, skillSupply] = topSkillIds.length
      ? await Promise.all([
          prisma.skill.findMany({ where: { id: { in: topSkillIds } }, select: { id: true, name: true } }),
          prisma.profileSkill.groupBy({
            by: ["skillId"],
            where: {
              skillId: { in: topSkillIds },
              profile: qProf({ isActive: true, status: { in: ["BENCH", "RELEASING"] } }),
            },
            _count: { _all: true },
          }),
        ])
      : [[], []];

    const skillName = new Map(skillRows.map((s) => [s.id, s.name]));
    const supplyBySkill = new Map(skillSupply.map((s) => [s.skillId, s._count._all]));
    const demandBySkill = new Map(skillDemand.map((s) => [s.skillId, s._count._all]));
    const skillGap = topSkillIds.map((id) => ({
      skill: skillName.get(id) ?? id,
      demand: demandBySkill.get(id) ?? 0,
      supply: supplyBySkill.get(id) ?? 0,
    }));

    const statusCount = Object.fromEntries(poolByStatus.map((p) => [p.status, p._count]));
    const requirementStatusCounts = new Map<string, number>();
    const sheet = { open: 0, inProgress: 0, proposed: 0, offshore: 0, onsite: 0 };
    for (const r of reqs) {
      const label = statusLabel(r.status, r.sheetStatus);
      requirementStatusCounts.set(label, (requirementStatusCounts.get(label) ?? 0) + 1);
    }
    for (const r of openReqs) {
      if (r.status === "OPEN") sheet.open += 1;
      else if (r.status === "SOURCING") sheet.inProgress += 1;
      else if (r.status === "PROPOSED") sheet.proposed += 1;
      const mode = (r.workMode ?? "").toLowerCase();
      if (/\bonsite\b/.test(mode) && !/offshore/.test(mode)) sheet.onsite += 1;
      else if (/offshore/.test(mode)) sheet.offshore += 1;
    }

    const available = statusCount.BENCH ?? 0;
    const releasing = statusCount.RELEASING ?? 0;
    const allocated = statusCount.ALLOCATED ?? 0;
    const notDeployable = (statusCount.NOTICE ?? 0) + (statusCount.UNAVAILABLE ?? 0);
    const pool = Object.values(statusCount).reduce((a, b) => a + b, 0);

    const atRisk = coverage
      .filter((c) => c.fulfillable === "NONE" || c.fulfillable === "PARTIAL")
      .sort((a, b) => a.priority.localeCompare(b.priority) || (a.startDate?.getTime() ?? 0) - (b.startDate?.getTime() ?? 0))
      .slice(0, 8);

    const now = Date.now();
    const aging = [
      { bucket: "0–15 d", count: 0 },
      { bucket: "16–30 d", count: 0 },
      { bucket: "31–60 d", count: 0 },
      { bucket: "60+ d", count: 0 },
    ];
    openReqs.forEach((r) => {
      const d = (now - new Date(r.createdAt).getTime()) / 86400_000;
      aging[d <= 15 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : 3].count += 1;
    });

    const payload = {
      metrics: {
        totalRgs: reqs.length,
        activeRgs: openReqs.length,
        openPositions: openReqs.length,
        pool,
        bench: available,
        releasing,
        allocated,
        notDeployable,
        rgsOpen: sheet.open,
        rgsInProgress: sheet.inProgress,
        rgsProposed: sheet.proposed,
        offshore: sheet.offshore,
        onsite: sheet.onsite,
        exactCoverage: openReqs.length ? Math.round((fulfil.EXACT / openReqs.length) * 100) : 0,
        p1Open: openReqs.filter((r) => r.priority === "P1").length,
      },
      requirementStatuses: [...requirementStatusCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([label, count]) => ({ label, count })),
      fulfillment: Object.entries(fulfil).map(([k, v]) => ({ label: k, count: v })),
      poolStatus: Object.entries(statusCount).map(([k, v]) => ({ status: k, count: v })),
      skillGap,
      atRisk,
      aging,
      pipeline: [],
      lastImports: [],
      matching: {
        requirements: openReqs.length,
        people: pool,
        exact: fulfil.EXACT,
        strong: fulfil.STRONG,
        partial: fulfil.PARTIAL,
        none: fulfil.NONE,
        excludedLockedOrHold: onHoldOrLocked,
        lastMatchedAt: lastMatch?.computedAt ?? null,
      },
    };
    dashCache.set(cacheKey, { at: Date.now(), payload });
    res.json(payload);
  }),
);

/** Preview how many RGS / match rows a quarter matching extract will produce. */
dashboardRouter.get(
  "/matching-extract/preview",
  requirePermission("export:read"),
  h(async (req, res) => {
    res.json(
      await previewMatchingExtract({
        topN: Number(req.query.topN ?? 3),
        rgsMatchCount: String(req.query.rgsMatchCount ?? "gte1") as "any" | "eq1" | "gte1" | "gte3" | "gte5",
        minTier: String(req.query.minTier ?? "PARTIAL") as "EXACT" | "STRONG" | "PARTIAL",
        priority: String(req.query.priority ?? "").trim() || undefined,
        includeAllocated: req.query.includeAllocated === "true",
      }),
    );
  }),
);

/** Download the filtered matching sheet for the active quarter. */
dashboardRouter.get(
  "/matching-extract",
  requirePermission("export:read"),
  h(async (req, res) => {
    const { buffer, filename, preview } = await matchingExtractWorkbook({
      topN: Number(req.query.topN ?? 3),
      rgsMatchCount: String(req.query.rgsMatchCount ?? "gte1") as "any" | "eq1" | "gte1" | "gte3" | "gte5",
      minTier: String(req.query.minTier ?? "PARTIAL") as "EXACT" | "STRONG" | "PARTIAL",
      priority: String(req.query.priority ?? "").trim() || undefined,
      includeAllocated: req.query.includeAllocated === "true",
    });
    await audit(req.user!.id, "dashboard.matching_extract", "Quarter", preview.quarterId, {
      ...preview.filters,
      rgsIncluded: preview.rgsIncluded,
      matchRows: preview.matchRows,
    });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);
    res.send(Buffer.from(buffer as ArrayBuffer));
  }),
);
