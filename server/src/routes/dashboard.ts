import { Router } from "express";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { requirePermission } from "../middleware/auth.js";
import { availableForSkill, sheetRequirementStatus } from "../services/ask/columns.js";
import { ACTIVE_RGS_STATUSES } from "../services/matching/service.js";
import { qProf, qReq } from "../services/quarters/context.js";

export const dashboardRouter = Router();

dashboardRouter.get(
  "/",
  requirePermission("dashboard:read"),
  h(async (_req, res) => {
    const active = qReq({ status: { in: [...ACTIVE_RGS_STATUSES] } });
    const [reqs, poolByStatus, lastImports, pipeline, lastMatch, onHoldCount] = await Promise.all([
      prisma.requirement.findMany({
        where: active,
        select: {
          id: true, rgsId: true, title: true, account: true, priority: true, positions: true, filled: true, startDate: true, createdAt: true, status: true, workMode: true, raw: true,
          poolExact: true, poolStrong: true, poolPartial: true,
          matches: { select: { score: true }, orderBy: { rank: "asc" }, take: 1 },
          skills: { where: { importance: "MANDATORY" }, select: { skill: { select: { name: true } } } },
        },
      }),
      prisma.profile.groupBy({ by: ["status"], where: qProf({ isActive: true }), _count: true }),
      prisma.importBatch.findMany({ orderBy: { createdAt: "desc" }, take: 5, select: { id: true, kind: true, fileName: true, status: true, inserted: true, updated: true, failed: true, createdAt: true } }),
      prisma.pipelineEntry.groupBy({ by: ["stage"], _count: true }),
      prisma.matchResult.findFirst({
        where: { requirement: qReq({}) },
        orderBy: { computedAt: "desc" },
        select: { computedAt: true },
      }),
      prisma.requirement.count({ where: qReq({ status: "ON_HOLD" }) }),
    ]);

    // One open RGS row is one requirement. Do not add Opportunity Remaining Headcount.
    const openReqs = reqs.filter((r) => !/lock/i.test(sheetRequirementStatus(r.raw, r.status)));
    const coverage = openReqs.map((r) => {
      const exact = r.poolExact;
      const strong = r.poolStrong;
      const partial = r.poolPartial;
      return { ...r, exact, strong, open: 1, best: r.matches[0]?.score ?? 0, fulfillable: exact >= 1 ? "EXACT" : strong >= 1 ? "STRONG" : partial > 0 ? "PARTIAL" : "NONE" };
    });
    const fulfil = { EXACT: 0, STRONG: 0, PARTIAL: 0, NONE: 0 } as Record<string, number>;
    coverage.forEach((c) => (fulfil[c.fulfillable] += 1));

    // demand vs supply by mandatory skill
    const demand = new Map<string, number>();
    openReqs.forEach((r) => r.skills.forEach((s) => demand.set(s.skill.name, (demand.get(s.skill.name) ?? 0) + 1)));
    const topSkills = [...demand.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12).map(([n]) => n);
    const holdings = topSkills.length
      ? await prisma.profileSkill.findMany({
          where: { profile: qProf({ isActive: true, status: { in: ["BENCH", "RELEASING"] } }) },
          select: { profileId: true, proficiency: true, skill: { select: { name: true } } },
        })
      : [];
    const people = holdings.map((row) => ({ profileId: row.profileId, skillName: row.skill.name, proficiency: row.proficiency }));
    const skillGap = topSkills.map((name) => ({ skill: name, demand: demand.get(name) ?? 0, supply: availableForSkill(name, people) }));

    const statusCount = Object.fromEntries(poolByStatus.map((p) => [p.status, p._count]));
    const requirementStatusCounts = new Map<string, number>();
    const sheet = { open: 0, inProgress: 0, proposed: 0, offshore: 0, onsite: 0 };
    for (const r of reqs) {
      const requirementStatus = sheetRequirementStatus(r.raw, r.status);
      requirementStatusCounts.set(requirementStatus, (requirementStatusCounts.get(requirementStatus) ?? 0) + 1);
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
    openReqs.forEach((r) => {
      const d = (now - r.createdAt.getTime()) / 86400_000;
      aging[d <= 15 ? 0 : d <= 30 ? 1 : d <= 60 ? 2 : 3].count += 1;
    });

    res.json({
      metrics: {
        activeRgs: openReqs.length,
        openPositions: openReqs.length,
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
      pipeline: pipeline.map((p) => ({ stage: p.stage, count: p._count })),
      lastImports,
      matching: {
        requirements: openReqs.length,
        people: Object.values(statusCount).reduce((a, b) => a + b, 0),
        exact: fulfil.EXACT,
        strong: fulfil.STRONG,
        partial: fulfil.PARTIAL,
        none: fulfil.NONE,
        excludedLockedOrHold: Math.max(0, reqs.length - openReqs.length) + onHoldCount,
        lastMatchedAt: lastMatch?.computedAt ?? null,
      },
    });
  }),
);
