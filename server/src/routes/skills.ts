import { Router } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { badRequest, notFound } from "../lib/errors.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { invalidateSkillIndex } from "../services/skills/index.js";
import { normKey } from "../services/skills/normalizer.js";
import { peopleBySkill } from "../services/ask/columns.js";
import { qProf, qReq } from "../services/quarters/context.js";
import { invalidatePool, requestRematch, ACTIVE_RGS_STATUSES } from "../services/matching/service.js";

export const skillsRouter = Router();

skillsRouter.get(
  "/stats",
  requirePermission("profile:read"),
  h(async (_req, res) => {
    const [total, needsReview, uncategorized, onOpenRgs] = await Promise.all([
      prisma.skill.count(),
      prisma.skill.count({ where: { needsReview: true } }),
      prisma.skill.count({ where: { category: "Uncategorized" } }),
      prisma.skill.count({
        where: { requirementSkills: { some: { requirement: qReq({ status: { in: [...ACTIVE_RGS_STATUSES] } }) } } },
      }),
    ]);
    res.json({ total, needsReview, uncategorized, onOpenRgs });
  }),
);

skillsRouter.get(
  "/",
  requirePermission("profile:read"),
  h(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const where: Prisma.SkillWhereInput = {};
    if (req.query.needsReview === "true") where.needsReview = true;
    else if (req.query.needsReview === "false") where.needsReview = false;
    if (req.query.category) where.category = String(req.query.category);
    if (q) {
      const like = `%${q.replace(/[%_\\]/g, "")}%`;
      const found = await prisma.$queryRaw<Array<{ id: string }>>(
        Prisma.sql`SELECT id FROM "Skill" WHERE name ILIKE ${like} OR category ILIKE ${like} OR key ILIKE ${like} OR EXISTS (SELECT 1 FROM unnest(aliases) a WHERE a ILIKE ${like})`,
      );
      where.id = { in: found.map((r) => r.id) };
    }
    const take = Math.min(5000, Math.max(50, Number(req.query.take ?? 500) || 500));
    const rows = await prisma.skill.findMany({
      where,
      // Confirmed taxonomy first; review backlog only when explicitly filtered.
      orderBy: where.needsReview === true
        ? [{ name: "asc" }]
        : [{ needsReview: "asc" }, { category: "asc" }, { name: "asc" }],
      take,
      include: {
        parent: { select: { id: true, name: true } },
        relatedFrom: { include: { to: { select: { name: true } } } },
        _count: {
          select: {
            profileSkills: { where: { profile: qProf({ isActive: true, status: { in: ["BENCH", "RELEASING"] } }) } },
            requirementSkills: { where: { requirement: qReq({ status: { in: [...ACTIVE_RGS_STATUSES] } }) } },
          },
        },
      },
    });
    res.json(
      rows.map((s) => ({
        id: s.id,
        name: s.name,
        category: s.category,
        aliases: s.aliases,
        parent: s.parent,
        needsReview: s.needsReview,
        related: s.relatedFrom.map((r) => ({ id: r.id, name: r.to.name, weight: r.weight })),
        profiles: s._count.profileSkills,
        requirements: s._count.requirementSkills,
      })),
    );
  }),
);

/** Mandatory skills on open RGS seats against available people. A child skill counts toward its parent, the same way matching does. */
skillsRouter.get(
  "/insights",
  requirePermission("dashboard:read"),
  h(async (_req, res) => {
    const [skillRows, demandRows, held, seatRows] = await Promise.all([
      prisma.skill.findMany({ select: { id: true, name: true, category: true, parentId: true } }),
      prisma.requirementSkill.findMany({
        where: { requirement: qReq({ status: { in: [...ACTIVE_RGS_STATUSES] } }) },
        select: { skillId: true, importance: true, requirement: { select: { positions: true, filled: true } } },
      }),
      prisma.profileSkill.findMany({
        where: { profile: qProf({ isActive: true, status: { in: ["BENCH", "RELEASING", "ALLOCATED"] } }) },
        select: { skillId: true, profileId: true, proficiency: true, skill: { select: { name: true } }, profile: { select: { status: true } } },
      }),
      prisma.requirement.findMany({
        where: qReq({ status: { in: [...ACTIVE_RGS_STATUSES] } }),
        select: { positions: true, filled: true },
      }),
    ]);
    const parentOf = new Map(skillRows.map((s) => [s.id, s.parentId]));
    const ancestors = (id: string) => {
      const out = [id];
      const seen = new Set(out);
      let cur = parentOf.get(id) ?? null;
      while (cur && !seen.has(cur)) {
        seen.add(cur);
        out.push(cur);
        cur = parentOf.get(cur) ?? null;
      }
      return out;
    };
    const supply = new Map<string, Set<string>>();
    const allocated = new Map<string, Set<string>>();
    for (const h of held) {
      const bucket = h.profile.status === "ALLOCATED" ? allocated : supply;
      for (const id of ancestors(h.skillId)) {
        const set = bucket.get(id) ?? new Set<string>();
        set.add(h.profileId);
        bucket.set(id, set);
      }
    }
    const demand = new Map<string, { positions: number; rgs: number; wanted: number }>();
    for (const d of demandRows) {
      const cur = demand.get(d.skillId) ?? { positions: 0, rgs: 0, wanted: 0 };
      if (d.importance === "MANDATORY") {
        cur.positions += 1;
        cur.rgs += 1;
      } else cur.wanted += 1;
      demand.set(d.skillId, cur);
    }
    const byId = new Map(skillRows.map((s) => [s.id, s]));
    const ids = [...new Set([...demand.keys(), ...supply.keys()])];
    const targets = ids.flatMap((id) => {
      const name = byId.get(id)?.name;
      return name ? [{ id, name }] : [];
    });
    const benchHoldings = held
      .filter((row) => row.profile.status !== "ALLOCATED")
      .map((row) => ({ profileId: row.profileId, skillName: row.skill.name, proficiency: row.proficiency }));
    const allocatedHoldings = held
      .filter((row) => row.profile.status === "ALLOCATED")
      .map((row) => ({ profileId: row.profileId, skillName: row.skill.name, proficiency: row.proficiency }));
    const benchByName = peopleBySkill(targets, benchHoldings);
    const allocatedByName = peopleBySkill(targets, allocatedHoldings);
    const supplyCount = new Map<string, Set<string>>();
    const allocatedCount = new Map<string, Set<string>>();
    for (const id of ids) {
      const available = new Set(supply.get(id) ?? []);
      for (const person of benchByName.get(id) ?? []) available.add(person);
      const busy = new Set(allocated.get(id) ?? []);
      for (const person of allocatedByName.get(id) ?? []) busy.add(person);
      supplyCount.set(id, available);
      allocatedCount.set(id, busy);
    }
    const rows = ids
      .map((id) => {
        const s = byId.get(id);
        if (!s) return null;
        const d = demand.get(id) ?? { positions: 0, rgs: 0, wanted: 0 };
        const sup = supplyCount.get(id)?.size ?? 0;
        return {
          skillId: id,
          name: s.name,
          category: s.category,
          demand: d.positions,
          wanted: d.wanted,
          rgs: d.rgs,
          supply: sup,
          allocated: allocatedCount.get(id)?.size ?? 0,
          gap: d.positions - sup,
        };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null && (r.demand > 0 || r.wanted > 0 || r.supply > 0))
      .sort((a, b) => b.gap - a.gap || b.demand - a.demand);
    const shortages = rows.filter((r) => r.gap > 0).slice(0, 8);
    const shortageIds = new Set(shortages.map((s) => s.skillId));
    const relations = await prisma.skillRelation.findMany({
      where: { OR: [{ fromId: { in: [...shortageIds] } }, { toId: { in: [...shortageIds] } }] },
      select: { fromId: true, toId: true, weight: true },
    });
    const upskill = shortages.map((s) => {
      const feeders = new Map<string, { name: string; weight: number; bench: number }>();
      for (const rel of relations) {
        const other = rel.fromId === s.skillId ? rel.toId : rel.toId === s.skillId ? rel.fromId : null;
        if (!other || other === s.skillId) continue;
        const name = byId.get(other)?.name;
        const bench = supplyCount.get(other)?.size ?? 0;
        if (!name || bench <= 0) continue;
        const prev = feeders.get(other);
        if (!prev || rel.weight > prev.weight) feeders.set(other, { name, weight: rel.weight, bench });
      }
      return { skill: s.name, gap: s.gap, feeders: [...feeders.values()].sort((a, b) => b.weight - a.weight).slice(0, 3) };
    });
    const openSeats = seatRows.length;
    res.json({ rows, upskill, openSeats });
  }),
);

const skillBody = z.object({
  name: z.string().min(1).max(60),
  category: z.string().max(40).optional(),
  aliases: z.array(z.string().max(60)).max(40).optional(),
  parentId: z.string().nullable().optional(),
  needsReview: z.boolean().optional(),
});

skillsRouter.post(
  "/",
  requirePermission("skill:write"),
  validate(skillBody),
  h(async (req, res) => {
    const s = await prisma.skill.create({
      data: { name: req.body.name, key: normKey(req.body.name), category: req.body.category ?? "Uncategorized", aliases: (req.body.aliases ?? []).map((a: string) => a.toLowerCase()), parentId: req.body.parentId ?? null },
    });
    invalidateSkillIndex();
    await audit(req.user!.id, "skill.create", "Skill", s.id, req.body);
    res.status(201).json(s);
  }),
);

skillsRouter.patch(
  "/:id",
  requirePermission("skill:write"),
  validate(skillBody.partial()),
  h(async (req, res) => {
    const data: Prisma.SkillUpdateInput = { ...req.body };
    if (req.body.name) data.key = normKey(req.body.name);
    if (req.body.aliases) data.aliases = req.body.aliases.map((a: string) => a.toLowerCase());
    if ("parentId" in req.body) {
      delete (data as Record<string, unknown>).parentId;
      data.parent = req.body.parentId ? { connect: { id: req.body.parentId } } : { disconnect: true };
    }
    const s = await prisma.skill.update({ where: { id: req.params.id }, data });
    invalidateSkillIndex();
    invalidatePool();
    await audit(req.user!.id, "skill.update", "Skill", s.id, req.body);
    requestRematch();
    res.json(s);
  }),
);

/** Merge a duplicate (e.g. auto-created "Springboot Microservice") into a canonical skill. */
skillsRouter.post(
  "/:id/merge",
  requirePermission("skill:write"),
  validate(z.object({ intoId: z.string() })),
  h(async (req, res) => {
    const from = await prisma.skill.findUnique({ where: { id: req.params.id } });
    const into = await prisma.skill.findUnique({ where: { id: req.body.intoId } });
    if (!from || !into) throw notFound();
    if (from.id === into.id) throw badRequest("Cannot merge a skill into itself");
    await prisma.$transaction(async (tx) => {
      const ps = await tx.profileSkill.findMany({ where: { skillId: from.id } });
      for (const p of ps) {
        const exists = await tx.profileSkill.findUnique({ where: { profileId_skillId: { profileId: p.profileId, skillId: into.id } } });
        if (exists) await tx.profileSkill.delete({ where: { id: p.id } });
        else await tx.profileSkill.update({ where: { id: p.id }, data: { skillId: into.id } });
      }
      const rs = await tx.requirementSkill.findMany({ where: { skillId: from.id } });
      for (const r of rs) {
        const exists = await tx.requirementSkill.findUnique({ where: { requirementId_skillId: { requirementId: r.requirementId, skillId: into.id } } });
        if (exists) await tx.requirementSkill.delete({ where: { id: r.id } });
        else await tx.requirementSkill.update({ where: { id: r.id }, data: { skillId: into.id } });
      }
      await tx.skill.update({ where: { id: into.id }, data: { aliases: [...new Set([...into.aliases, from.key, ...from.aliases])] } });
      await tx.skill.updateMany({ where: { parentId: from.id }, data: { parentId: into.id } });
      await tx.skillRelation.deleteMany({ where: { OR: [{ fromId: from.id }, { toId: from.id }] } });
      await tx.skill.delete({ where: { id: from.id } });
    });
    invalidateSkillIndex();
    invalidatePool();
    await audit(req.user!.id, "skill.merge", "Skill", into.id, { from: from.name, into: into.name });
    requestRematch();
    res.json({ ok: true });
  }),
);

skillsRouter.post(
  "/relations",
  requirePermission("skill:write"),
  validate(z.object({ fromId: z.string(), toId: z.string(), weight: z.number().min(0.05).max(0.95) })),
  h(async (req, res) => {
    const { fromId, toId, weight } = req.body;
    await prisma.$transaction([
      prisma.skillRelation.upsert({ where: { fromId_toId: { fromId, toId } }, update: { weight }, create: { fromId, toId, weight } }),
      prisma.skillRelation.upsert({ where: { fromId_toId: { fromId: toId, toId: fromId } }, update: { weight }, create: { fromId: toId, toId: fromId, weight } }),
    ]);
    invalidateSkillIndex();
    await audit(req.user!.id, "skill.relate", "Skill", fromId, { toId, weight });
    requestRematch();
    res.status(201).json({ ok: true });
  }),
);
