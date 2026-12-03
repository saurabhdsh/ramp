import { Router } from "express";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/auth.js";
import { ACTIVE_RGS_STATUSES } from "../services/matching/service.js";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/",
  requirePermission("dashboard:read"),
  h(async (_req, res) => {
    const active = { status: { in: [...ACTIVE_RGS_STATUSES] } };
    const [reqs, poolByStatus, lastImports, pipeline] = await Promise.all([
      prisma.requirement.findMany({
        where: active,
        select: {
          id: true, rgsId: true, title: true, account: true, priority: true, positions: true, filled: true, startDate: true, createdAt: true, status: true, workMode: true,
          poolExact: true, poolStrong: true, poolPartial: true,
          matches: { select: { score: true }, orderBy: { rank: "asc" }, take: 1 },
          skills: { where: { importance: "MANDATORY" }, select: { skill: { select: { name: true } } } },
        },
      }),
      prisma.profile.groupBy({ by: ["status"], where: { isActive: true }, _count: true }),
      prisma.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, kind: true, fileName: true, status: true, inserted: true, updated: true, failed: true, createdAt: true } }),
      prisma.pipelineEntry.groupBy({ by: ["stage"], _count: true }),
    ]);

    const openPositions = reqs.reduce((s, r) => s + Math.max(0, r.positions - r.filled), 0);
    const coverage = reqs.map((r) => {
      const exact = r.poolExact;
      const strong = r.poolStrong;
      const partial = r.poolPartial;
      const open = Math.max(0, r.positions - r.filled);
      return { ...r, exact, strong, open, best: r.matches[0]?.score ?? 0, fulfillable: exact >= open ? "EXACT" : exact + strong >= open ? "STRONG" : exact + strong + partial > 0 ? "PARTIAL" : "NONE" };
    });
    const fulfil = { EXACT: 0, STRONG: 0, PARTIAL: 0, NONE: 0 } as Record<string, number>;
    coverage.forEach((c) => (fulfil[c.fulfillable] += 1));

    // demand vs supply by mandatory skill
    const demand = new Map<string, number>();
    reqs.forEach((r) => r.skills.forEach((s) => demand.set(s.skill.name, (demand.get(s.skill.name) ?? 0) + Math.max(1, r.positions - r.filled))));
    const topSkills = [...demand.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n]) => n);
    const supplyRows = topSkills.length
      ? await prisma.profileSkill.groupBy({
          by: ["skillId"],
          where: { skill: { name: { in: topSkills } }, profile: { isActive: true, status: { in: ["BENCH", "RELEASING"] } } },
          _count: true,
        })
      : [];
    const skillNames = await prisma.skill.findMany({ where: { name: { in: topSkills } }, select: { id: true, name: true } });
    const supply = new Map(supplyRows.map((r) => [skillNames.find((s) => s.id === r.skillId)?.name, r._count]));
    const skillGap = topSkills.map((n) => ({ skill: n, demand: demand.get(n) ?? 0, supply: supply.get(n) ?? 0 }));

    const statusCount = Object.fromEntries(poolByStatus.map((p) => [p.status, p._count]));
    const sheet = { open: 0, inProgress: 0, proposed: 0, offshore: 0, onsite: 0 };
    for (const r of reqs) {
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
    const atRisk = coverage
      .filter((c) => c.fulfillable === "NONE" || c.fulfillable === "PARTIAL")
      .sort((a, b) => a.priority.localeCompare(b.priority) || (a.startDate?.getTime() ?? 0) - (b.startDate?.getTime() ?? 0))
      .slice(0, 8)
      .map((c) => ({ id: c.id, rgsId: c.rgsId, title: c.title, account: c.account, priority: c.priority, open: c.open, best: c.best, fulfillable: c.fulfillable, startDate: c.startDate }));
    const now = Date.now();
    const aging = [
      { bucket: "0–15 d", count: 0 },
      { bucket: "16–30 d", count: 0 },
      { bucket: "31–60 d", count: 0 },
      { bucket: "60+ d", count: 0 },
    ];
    reqs.forEach((r) => {
      const d = (now - r.createdAt.getTime()) / 86400_000;
      aging[d <= 15 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : 3].count += 1;
    });

    res.json({
      metrics: {
        activeRgs: reqs.length,
        openPositions,
        pool: Object.values(statusCount).reduce((a, b) => a + b, 0),
        bench: available,
        releasing,
        allocated,
        notDeployable,
        rgsOpen: sheet.open,
        rgsInProgress: sheet.inProgress,
        rgsProposed: sheet.proposed,
        offshore: sheet.offshore,
        onsite: sheet.onsite,
        exactCoverage: reqs.length ? Math.round((fulfil.EXACT / reqs.length) * 100) : 0,
        p1Open: reqs.filter((r) => r.priority === "P1").length,
      },
      fulfillment: Object.entries(fulfil).map(([k, v]) => ({ label: k, count: v })),
      poolStatus: Object.entries(statusCount).map(([k, v]) => ({ status: k, count: v })),
      skillGap,
      atRisk,
      aging,
      pipeline: pipeline.map((p) => ({ stage: p.stage, count: p._count })),
      lastImports,
    });
  }),
);
