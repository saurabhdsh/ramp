import { Router } from "express";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { conflict, notFound } from "../lib/errors.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { sheetRequirementStatus } from "../services/ask/columns.js";
import { qProf, qReq } from "../services/quarters/context.js";
import { invalidatePool } from "../services/matching/service.js";

export const pipelineRouter = Router();
const STAGES = ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED", "REJECTED", "WITHDRAWN"] as const;

const ACTIVE_RGS = ["OPEN", "SOURCING", "PROPOSED"] as const;
const PRI: Record<string, number> = { P1: 0, P2: 1, P3: 2 };

pipelineRouter.get(
  "/board",
  requirePermission("requirement:read"),
  h(async (_req, res) => {
    const [reqs, stages, mappable] = await Promise.all([
      prisma.requirement.findMany({
        where: qReq({ status: { in: [...ACTIVE_RGS] } }),
        select: {
          id: true,
          rgsId: true,
          title: true,
          account: true,
          priority: true,
          status: true,
          raw: true,
          positions: true,
          filled: true,
          location: true,
          workMode: true,
          startDate: true,
          poolExact: true,
          poolStrong: true,
          poolPartial: true,
          pipeline: {
            where: { stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] } },
            orderBy: { updatedAt: "desc" },
            select: {
              id: true,
              stage: true,
              scoreAtAdd: true,
              profile: { select: { id: true, employeeId: true, name: true, grade: true, location: true, status: true } },
            },
          },
        },
      }),
      prisma.pipelineEntry.groupBy({ by: ["stage"], _count: true }),
      prisma.matchResult.findMany({
        where: {
          tier: { in: ["EXACT", "STRONG"] },
          requirement: qReq({ status: { in: [...ACTIVE_RGS] } }),
          profile: qProf({ isActive: true, status: { in: ["BENCH", "RELEASING", "ALLOCATED"] } }),
        },
        select: { profileId: true },
        distinct: ["profileId"],
      }),
    ]);
    const columns: Record<string, unknown[]> = {};
    const requirementStatusCounts = new Map<string, number>();
    let open = 0;
    let inProgress = 0;
    let proposed = 0;
    let seats = 0;
    for (const r of reqs) {
      if (r.status !== "OPEN" && r.status !== "SOURCING" && r.status !== "PROPOSED") continue;
      if (r.status === "OPEN") open += 1;
      else if (r.status === "SOURCING") inProgress += 1;
      else proposed += 1;
      const requirementStatus = sheetRequirementStatus(r.raw, r.status);
      requirementStatusCounts.set(requirementStatus, (requirementStatusCounts.get(requirementStatus) ?? 0) + 1);
      seats += 1;
      (columns[requirementStatus] ??= []).push({
        id: r.id,
        rgsId: r.rgsId,
        title: r.title,
        account: r.account,
        priority: r.priority,
        status: r.status,
        requirementStatus,
        open: 1,
        positions: r.positions,
        location: r.location,
        workMode: r.workMode,
        startDate: r.startDate,
        exact: r.poolExact,
        strong: r.poolStrong,
        partial: r.poolPartial,
        mappable: r.poolExact + r.poolStrong + r.poolPartial,
        people: r.pipeline,
      });
    }
    for (const list of Object.values(columns)) {
      list.sort((a, b) => {
        const left = a as { people: unknown[]; priority: string; startDate: Date | null; rgsId: string };
        const right = b as { people: unknown[]; priority: string; startDate: Date | null; rgsId: string };
        return (
          (right.people.length > 0 ? 1 : 0) - (left.people.length > 0 ? 1 : 0) ||
          (PRI[left.priority] ?? 9) - (PRI[right.priority] ?? 9) ||
          (left.startDate?.getTime() ?? Number.MAX_SAFE_INTEGER) - (right.startDate?.getTime() ?? Number.MAX_SAFE_INTEGER) ||
          left.rgsId.localeCompare(right.rgsId)
        );
      });
    }
    const people: Record<string, number> = {};
    for (const s of stages) people[s.stage] = s._count;
    res.json({
      counts: { open, inProgress, proposed, seats, people, mappable: mappable.length },
      requirementStatuses: [...requirementStatusCounts.entries()]
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .map(([label, count]) => ({ label, count })),
      columns,
    });
  }),
);

pipelineRouter.get(
  "/",
  requirePermission("requirement:read"),
  h(async (req, res) => {
    const quarterId = qReq().quarterId;
    const where = {
      ...(req.query.requirementId ? { requirementId: String(req.query.requirementId) } : {}),
      ...(quarterId ? { requirement: { quarterId } } : {}),
    };
    const rows = await prisma.pipelineEntry.findMany({
      where,
      include: {
        profile: { select: { id: true, employeeId: true, name: true, grade: true, location: true, status: true } },
        requirement: { select: { id: true, rgsId: true, title: true, account: true, priority: true, status: true } },
        owner: { select: { name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 5000,
    });
    res.json(rows);
  }),
);

pipelineRouter.post(
  "/",
  requirePermission("pipeline:write"),
  validate(z.object({ requirementId: z.string(), profileId: z.string(), stage: z.enum(STAGES).default("SHORTLISTED"), notes: z.string().max(2000).optional(), score: z.number().optional() })),
  h(async (req, res) => {
    const { requirementId, profileId, stage, notes, score } = req.body;
    const selectedElsewhere = await prisma.pipelineEntry.findFirst({
      where: { profileId, stage: "SELECTED", requirementId: { not: requirementId } },
      include: { requirement: { select: { rgsId: true } } },
    });
    if (selectedElsewhere) throw conflict(`Already selected for RGS ${selectedElsewhere.requirement.rgsId}`);
    const row = await prisma.pipelineEntry.upsert({
      where: { requirementId_profileId: { requirementId, profileId } },
      update: { stage, notes, ownerId: req.user!.id },
      create: { requirementId, profileId, stage, notes, scoreAtAdd: score, ownerId: req.user!.id },
    });
    await syncRequirement(requirementId);
    await audit(req.user!.id, `pipeline.${stage.toLowerCase()}`, "PipelineEntry", row.id, { requirementId, profileId });
    invalidatePool();
    res.status(201).json(row);
  }),
);

pipelineRouter.patch(
  "/:id",
  requirePermission("pipeline:write"),
  validate(z.object({ stage: z.enum(STAGES).optional(), notes: z.string().max(2000).optional() })),
  h(async (req, res) => {
    const before = await prisma.pipelineEntry.findUnique({ where: { id: req.params.id } });
    if (!before) throw notFound();
    if (req.body.stage === "SELECTED") {
      const other = await prisma.pipelineEntry.findFirst({ where: { profileId: before.profileId, stage: "SELECTED", id: { not: before.id } } });
      if (other) throw conflict("This person is already selected for another RGS");
    }
    const row = await prisma.pipelineEntry.update({ where: { id: req.params.id }, data: { ...req.body, ownerId: req.user!.id } });
    await syncRequirement(row.requirementId);
    if (req.body.stage === "SELECTED") {
      await prisma.profile.update({ where: { id: row.profileId }, data: { status: "ALLOCATED" } });
    }
    await audit(req.user!.id, "pipeline.move", "PipelineEntry", row.id, { from: before.stage, to: row.stage });
    invalidatePool();
    res.json(row);
  }),
);

pipelineRouter.delete(
  "/:id",
  requirePermission("pipeline:write"),
  h(async (req, res) => {
    const row = await prisma.pipelineEntry.delete({ where: { id: req.params.id } });
    await syncRequirement(row.requirementId);
    await audit(req.user!.id, "pipeline.remove", "PipelineEntry", row.id);
    invalidatePool();
    res.status(204).end();
  }),
);

/** Keep RGS status/filled in step with its pipeline. */
async function syncRequirement(requirementId: string) {
  const r = await prisma.requirement.findUnique({ where: { id: requirementId }, include: { pipeline: true } });
  if (!r || r.status === "CANCELLED" || r.status === "ON_HOLD") return;
  const selected = r.pipeline.filter((p) => p.stage === "SELECTED").length;
  const proposed = r.pipeline.some((p) => p.stage === "PROPOSED" || p.stage === "INTERVIEW");
  const sourcing = r.pipeline.some((p) => p.stage === "SHORTLISTED");
  const status = selected >= 1 ? "FULFILLED" : proposed ? "PROPOSED" : sourcing ? "SOURCING" : "OPEN";
  await prisma.requirement.update({ where: { id: r.id }, data: { filled: selected >= 1 ? 1 : 0, status } });
}
