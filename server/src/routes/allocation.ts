import { Router } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { planAllocation } from "../services/matching/allocation.js";
import { invalidatePool } from "../services/matching/service.js";
import { activeQuarterId } from "../services/quarters/context.js";

export const allocationRouter = Router();

const PLAN_KEY = "allocation.lastApplied";
const PLAN_NOTE = "Allocation planner";

type AppliedPick = {
  requirementId: string;
  profileId: string;
  rgsId?: string;
  employeeId?: string;
  name?: string;
  score?: number | null;
};

type AppliedPlan = {
  appliedAt: string;
  appliedBy: { id: string; name: string; email: string };
  minTier: "EXACT" | "STRONG" | "PARTIAL" | null;
  created: number;
  skipped: number;
  picks: AppliedPick[];
  resetAt?: string | null;
};

async function readAppliedPlan(): Promise<AppliedPlan | null> {
  const row = await prisma.setting.findUnique({ where: { key: PLAN_KEY } });
  if (!row?.value || typeof row.value !== "object") return null;
  return row.value as AppliedPlan;
}

async function writeAppliedPlan(plan: AppliedPlan | null) {
  if (!plan) {
    await prisma.setting.deleteMany({ where: { key: PLAN_KEY } });
    return;
  }
  await prisma.setting.upsert({
    where: { key: PLAN_KEY },
    update: { value: plan as unknown as Prisma.InputJsonValue },
    create: { key: PLAN_KEY, value: plan as unknown as Prisma.InputJsonValue },
  });
}

/** Live view of how many planner shortlists are still active from the last apply. */
async function appliedStatus() {
  const saved = await readAppliedPlan();
  if (!saved || saved.resetAt) {
    // Fallback: count any remaining planner shortlists even if metadata was cleared.
    const quarterId = activeQuarterId();
    const lingering = await prisma.pipelineEntry.count({
      where: {
        notes: PLAN_NOTE,
        stage: "SHORTLISTED",
        ...(quarterId ? { requirement: { quarterId } } : {}),
      },
    });
    return {
      applied: null as AppliedPlan | null,
      activeShortlists: lingering,
      canReset: lingering > 0,
    };
  }

  const stillActive = saved.picks.length
    ? await prisma.pipelineEntry.count({
        where: {
          notes: PLAN_NOTE,
          stage: "SHORTLISTED",
          OR: saved.picks.map((p) => ({ requirementId: p.requirementId, profileId: p.profileId })),
        },
      })
    : 0;

  return {
    applied: saved,
    activeShortlists: stillActive,
    canReset: stillActive > 0 || saved.picks.length > 0,
  };
}

allocationRouter.get(
  "/plan",
  requirePermission("allocation:run", "requirement:read"),
  h(async (req, res) => {
    const minTier = z.enum(["EXACT", "STRONG", "PARTIAL"]).catch("STRONG").parse(req.query.minTier);
    res.json(await planAllocation({ minTier }));
  }),
);

allocationRouter.get(
  "/applied",
  requirePermission("allocation:run", "requirement:read"),
  h(async (_req, res) => {
    res.json(await appliedStatus());
  }),
);

allocationRouter.post(
  "/apply",
  requirePermission("allocation:run"),
  validate(
    z.object({
      minTier: z.enum(["EXACT", "STRONG", "PARTIAL"]).optional(),
      picks: z.array(z.object({ requirementId: z.string(), profileId: z.string(), score: z.number().optional() })).min(1).max(1000),
    }),
  ),
  h(async (req, res) => {
    let created = 0;
    let skipped = 0;
    const seenPeople = new Set<string>();
    const appliedPicks: AppliedPick[] = [];
    const reqIds = [...new Set((req.body.picks as { requirementId: string }[]).map((p) => p.requirementId))];
    const profileIds = [...new Set((req.body.picks as { profileId: string }[]).map((p) => p.profileId))];
    const [reqs, profiles] = await Promise.all([
      prisma.requirement.findMany({ where: { id: { in: reqIds } }, select: { id: true, rgsId: true } }),
      prisma.profile.findMany({ where: { id: { in: profileIds } }, select: { id: true, employeeId: true, name: true } }),
    ]);
    const reqById = new Map(reqs.map((r) => [r.id, r]));
    const profById = new Map(profiles.map((p) => [p.id, p]));

    for (const p of req.body.picks as { requirementId: string; profileId: string; score?: number }[]) {
      if (seenPeople.has(p.profileId)) {
        skipped++;
        continue;
      }
      const [exists, busy] = await Promise.all([
        prisma.pipelineEntry.findUnique({ where: { requirementId_profileId: { requirementId: p.requirementId, profileId: p.profileId } } }),
        prisma.pipelineEntry.findFirst({ where: { profileId: p.profileId, stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] } } }),
      ]);
      if (exists || busy) {
        skipped++;
        continue;
      }
      await prisma.pipelineEntry.create({
        data: {
          requirementId: p.requirementId,
          profileId: p.profileId,
          stage: "SHORTLISTED",
          scoreAtAdd: p.score,
          ownerId: req.user!.id,
          notes: PLAN_NOTE,
        },
      });
      await prisma.requirement.updateMany({ where: { id: p.requirementId, status: "OPEN" }, data: { status: "SOURCING" } });
      seenPeople.add(p.profileId);
      created++;
      const reqRow = reqById.get(p.requirementId);
      const prof = profById.get(p.profileId);
      appliedPicks.push({
        requirementId: p.requirementId,
        profileId: p.profileId,
        rgsId: reqRow?.rgsId,
        employeeId: prof?.employeeId,
        name: prof?.name,
        score: p.score ?? null,
      });
    }

    const plan: AppliedPlan = {
      appliedAt: new Date().toISOString(),
      appliedBy: { id: req.user!.id, name: req.user!.name, email: req.user!.email },
      minTier: req.body.minTier ?? null,
      created,
      skipped,
      picks: appliedPicks,
      resetAt: null,
    };
    await writeAppliedPlan(plan);
    invalidatePool();
    await audit(req.user!.id, "allocation.apply", "Allocation", null, { created, skipped, minTier: plan.minTier });
    res.json({ created, skipped, applied: plan });
  }),
);

allocationRouter.post(
  "/reset",
  requirePermission("allocation:run"),
  h(async (req, res) => {
    const saved = await readAppliedPlan();
    const quarterId = activeQuarterId();
    let removed = 0;
    let reverted = 0;

    const entries = saved?.picks?.length
      ? await prisma.pipelineEntry.findMany({
          where: {
            notes: PLAN_NOTE,
            stage: "SHORTLISTED",
            OR: saved.picks.map((p) => ({ requirementId: p.requirementId, profileId: p.profileId })),
          },
          select: { id: true, requirementId: true },
        })
      : await prisma.pipelineEntry.findMany({
          where: {
            notes: PLAN_NOTE,
            stage: "SHORTLISTED",
            ...(quarterId ? { requirement: { quarterId } } : {}),
          },
          select: { id: true, requirementId: true },
        });

    const requirementIds = [...new Set(entries.map((e) => e.requirementId))];
    if (entries.length) {
      const del = await prisma.pipelineEntry.deleteMany({ where: { id: { in: entries.map((e) => e.id) } } });
      removed = del.count;
    }

    for (const requirementId of requirementIds) {
      const remaining = await prisma.pipelineEntry.count({
        where: { requirementId, stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] } },
      });
      if (remaining === 0) {
        const upd = await prisma.requirement.updateMany({
          where: { id: requirementId, status: "SOURCING" },
          data: { status: "OPEN" },
        });
        reverted += upd.count;
      }
    }

    if (saved) {
      await writeAppliedPlan({ ...saved, resetAt: new Date().toISOString(), picks: [] });
    }
    invalidatePool();
    await audit(req.user!.id, "allocation.reset", "Allocation", null, { removed, reverted });
    res.json({ removed, reverted, applied: await appliedStatus() });
  }),
);
