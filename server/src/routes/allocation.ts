import { Router } from "express";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { planAllocation } from "../services/matching/allocation.js";
import { invalidatePool } from "../services/matching/service.js";

export const allocationRouter = Router();

allocationRouter.get(
  "/plan",
  requirePermission("allocation:run", "requirement:read"),
  h(async (req, res) => {
    const minTier = z.enum(["EXACT", "STRONG", "PARTIAL"]).catch("STRONG").parse(req.query.minTier);
    res.json(await planAllocation({ minTier }));
  }),
);

allocationRouter.post(
  "/apply",
  requirePermission("allocation:run"),
  validate(z.object({ picks: z.array(z.object({ requirementId: z.string(), profileId: z.string(), score: z.number().optional() })).min(1).max(1000) })),
  h(async (req, res) => {
    let created = 0;
    let skipped = 0;
    const seenPeople = new Set<string>();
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
      await prisma.pipelineEntry.create({ data: { requirementId: p.requirementId, profileId: p.profileId, stage: "SHORTLISTED", scoreAtAdd: p.score, ownerId: req.user!.id, notes: "Allocation planner" } });
      await prisma.requirement.updateMany({ where: { id: p.requirementId, status: "OPEN" }, data: { status: "SOURCING" } });
      seenPeople.add(p.profileId);
      created++;
    }
    invalidatePool();
    await audit(req.user!.id, "allocation.apply", "Allocation", null, { created, skipped });
    res.json({ created, skipped });
  }),
);
