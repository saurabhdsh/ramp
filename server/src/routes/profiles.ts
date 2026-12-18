import { Router } from "express";
import { Prisma } from "../generated/prisma/client.js";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { notFound } from "../lib/errors.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { invalidatePool, matchesForProfile, requestRematch } from "../services/matching/service.js";
import { getSkillIndex } from "../services/skills/index.js";
import { holdsPhrase, skillClause, skillPhrases } from "../services/skills/poolSearch.js";
import { qProf } from "../services/quarters/context.js";

function orderedSkills<T extends { proficiency: number | null; skill: { name: string } }>(
  skills: T[],
  phrases: string[],
  index: Awaited<ReturnType<typeof getSkillIndex>> | null,
) {
  const tagged = skills.map((skill) => ({
    ...skill,
    matched: Boolean(index && phrases.some((phrase) => holdsPhrase(skill.skill.name, skill.proficiency ?? 0, phrase, index))),
  }));
  const matched = tagged.filter((skill) => skill.matched);
  const rest = tagged.filter((skill) => !skill.matched);
  return [...matched, ...rest].slice(0, Math.max(8, matched.length));
}

export const profilesRouter = Router();

profilesRouter.get(
  "/",
  requirePermission("profile:read"),
  h(async (req, res) => {
    const q = String(req.query.q ?? "").trim();
    const status = req.query.status ? String(req.query.status) : undefined;
    const skill = req.query.skill ? String(req.query.skill) : undefined;
    const location = req.query.location ? String(req.query.location) : undefined;
    const page = Math.max(1, Number(req.query.page ?? 1));
    const pageSize = Math.min(200, Math.max(10, Number(req.query.pageSize ?? 50)));
    const where: Prisma.ProfileWhereInput = qProf({ isActive: req.query.inactive === "true" ? undefined : true });
    if (status) where.status = status as Prisma.EnumAvailabilityStatusFilter["equals"];
    if (location) where.location = { contains: location, mode: "insensitive" };
    const phrases = skill ? skillPhrases(skill) : [];
    const index = phrases.length ? await getSkillIndex() : null;
    if (index) {
      const existing = Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : [];
      where.AND = [...existing, ...phrases.map((phrase) => skillClause(phrase, index))];
    }
    if (q) {
      where.OR = [
        { employeeId: { contains: q, mode: "insensitive" } },
        { name: { contains: q, mode: "insensitive" } },
        { designation: { contains: q, mode: "insensitive" } },
        { primarySkillRaw: { contains: q, mode: "insensitive" } },
        { skillsRaw: { contains: q, mode: "insensitive" } },
      ];
    }
    const [total, rows] = await Promise.all([
      prisma.profile.count({ where }),
      prisma.profile.findMany({
        where,
        orderBy: [{ status: "asc" }, { name: "asc" }],
        skip: (page - 1) * pageSize,
        take: pageSize,
        include: {
          skills: { include: { skill: { select: { name: true } } }, orderBy: [{ isPrimary: "desc" }, { proficiency: "desc" }] },
          _count: { select: { matches: true } },
          pipeline: { where: { stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] } }, select: { stage: true, requirement: { select: { rgsId: true } } } },
        },
      }),
    ]);
    res.json({
      total,
      page,
      pageSize,
      items: rows.map((p) => ({
        id: p.id,
        employeeId: p.employeeId,
        name: p.name,
        grade: p.grade,
        designation: p.designation,
        totalExperience: p.totalExperience,
        location: p.location,
        status: p.status,
        availableFrom: p.availableFrom,
        skills: orderedSkills(p.skills, phrases, index).map((s) => ({ name: s.skill.name, proficiency: s.proficiency, isPrimary: s.isPrimary, matched: s.matched })),
        rgsMatches: p._count.matches,
        engagements: p.pipeline.map((e) => ({ stage: e.stage, rgsId: e.requirement.rgsId })),
      })),
    });
  }),
);

profilesRouter.get(
  "/:id",
  requirePermission("profile:read"),
  h(async (req, res) => {
    const p = await prisma.profile.findFirst({
      where: { ...qProf(), OR: [{ id: req.params.id }, { employeeId: req.params.id }] },
      include: {
        skills: { include: { skill: true }, orderBy: [{ isPrimary: "desc" }, { proficiency: "desc" }] },
        pipeline: { include: { requirement: { select: { id: true, rgsId: true, title: true, status: true } } }, orderBy: { updatedAt: "desc" } },
        importBatch: { select: { fileName: true, createdAt: true } },
      },
    });
    if (!p) throw notFound("Profile not found");
    const fits = await matchesForProfile(p.id, 12);
    res.json({
      ...p,
      fits: fits.map((f) => ({
        requirementId: f.requirement.id,
        rgsId: f.requirement.rgsId,
        title: f.requirement.title,
        account: f.requirement.account,
        priority: f.requirement.priority,
        score: f.outcome.score,
        tier: f.outcome.tier,
        gaps: f.outcome.gaps,
        matched: f.outcome.matched,
        flags: f.outcome.flags,
      })),
    });
  }),
);

profilesRouter.patch(
  "/:id",
  requirePermission("profile:write"),
  validate(
    z.object({
      status: z.enum(["BENCH", "RELEASING", "ALLOCATED", "NOTICE", "UNAVAILABLE"]).optional(),
      availableFrom: z.string().nullable().optional(),
      location: z.string().nullable().optional(),
      isActive: z.boolean().optional(),
    }),
  ),
  h(async (req, res) => {
    const data = { ...req.body, availableFrom: req.body.availableFrom === undefined ? undefined : req.body.availableFrom ? new Date(req.body.availableFrom) : null };
    const p = await prisma.profile.update({ where: { id: req.params.id }, data });
    await audit(req.user!.id, "profile.update", "Profile", p.id, req.body);
    invalidatePool();
    requestRematch();
    res.json(p);
  }),
);
