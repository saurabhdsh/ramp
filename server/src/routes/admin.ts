import { Router } from "express";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { badRequest, notFound } from "../lib/errors.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { hashPassword } from "../services/auth/authService.js";
import { getMatchConfig, saveMatchConfig } from "../services/settings/index.js";
import { rematch } from "../services/matching/service.js";
import { aiEnabled, env } from "../config/env.js";
import { providerLabel } from "../services/ai/provider.js";

export const adminRouter = Router();
const ROLES = ["SUPER_ADMIN", "ADMIN", "RMG_MANAGER", "RMG_ANALYST", "VIEWER"] as const;

adminRouter.get(
  "/users",
  requirePermission("user:manage"),
  h(async (_req, res) => {
    res.json(
      await prisma.user.findMany({
        orderBy: { createdAt: "asc" },
        select: { id: true, email: true, name: true, role: true, isActive: true, lastLoginAt: true, createdAt: true },
      }),
    );
  }),
);

const pwRule = z.string().min(10).regex(/[A-Z]/, "needs an upper-case letter").regex(/[0-9]/, "needs a digit");

adminRouter.post(
  "/users",
  requirePermission("user:manage"),
  validate(z.object({ email: z.string().min(3), name: z.string().min(1), role: z.enum(ROLES), password: pwRule })),
  h(async (req, res) => {
    if (req.body.role === "SUPER_ADMIN" && req.user!.role !== "SUPER_ADMIN") throw badRequest("Only a super admin can create a super admin");
    const email = req.body.email.includes("@") ? req.body.email.toLowerCase() : `${req.body.email.toLowerCase()}@ramp.local`;
    const u = await prisma.user.create({ data: { email, name: req.body.name, role: req.body.role, passwordHash: await hashPassword(req.body.password) } });
    await audit(req.user!.id, "user.create", "User", u.id, { email, role: u.role });
    res.status(201).json({ id: u.id, email: u.email, name: u.name, role: u.role });
  }),
);

adminRouter.patch(
  "/users/:id",
  requirePermission("user:manage"),
  validate(z.object({ role: z.enum(ROLES).optional(), isActive: z.boolean().optional(), password: pwRule.optional(), name: z.string().optional() })),
  h(async (req, res) => {
    if (req.params.id === req.user!.id && (req.body.isActive === false || req.body.role)) throw badRequest("You cannot change your own role or disable yourself");
    if (req.body.password && req.user!.role !== "SUPER_ADMIN") throw badRequest("Only a super admin can reset a password");
    const existing = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true } });
    if (!existing) throw notFound("User not found");
    const data: Record<string, unknown> = { ...req.body };
    if (req.body.password) {
      data.passwordHash = await hashPassword(req.body.password);
      data.failedLogins = 0;
      data.lockedUntil = null;
      delete data.password;
    }
    const u = await prisma.user.update({ where: { id: req.params.id }, data });
    if (req.body.password) {
      await prisma.refreshToken.updateMany({ where: { userId: u.id, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    await audit(req.user!.id, "user.update", "User", u.id, { ...req.body, password: req.body.password ? "***" : undefined });
    res.json({ id: u.id, role: u.role, isActive: u.isActive });
  }),
);

adminRouter.delete(
  "/users/:id",
  requirePermission("user:manage"),
  h(async (req, res) => {
    if (req.user!.role !== "SUPER_ADMIN") throw badRequest("Only a super admin can delete a user");
    if (req.params.id === req.user!.id) throw badRequest("You cannot delete your own account");
    const existing = await prisma.user.findUnique({ where: { id: req.params.id }, select: { id: true, email: true, role: true } });
    if (!existing) throw notFound("User not found");
    if (existing.role === "SUPER_ADMIN") {
      const others = await prisma.user.count({ where: { role: "SUPER_ADMIN", id: { not: existing.id } } });
      if (others === 0) throw badRequest("The last super admin cannot be deleted");
    }
    await prisma.$transaction([
      prisma.pipelineEntry.updateMany({ where: { ownerId: existing.id }, data: { ownerId: null } }),
      prisma.importBatch.updateMany({ where: { createdById: existing.id }, data: { createdById: null } }),
      prisma.auditEvent.updateMany({ where: { actorId: existing.id }, data: { actorId: null } }),
      prisma.askLog.updateMany({ where: { userId: existing.id }, data: { userId: null } }),
      prisma.refreshToken.deleteMany({ where: { userId: existing.id } }),
      prisma.user.delete({ where: { id: existing.id } }),
    ]);
    await audit(req.user!.id, "user.delete", "User", existing.id, { email: existing.email, role: existing.role });
    res.status(204).end();
  }),
);

adminRouter.get(
  "/audit",
  requirePermission("audit:read"),
  h(async (req, res) => {
    const take = Math.min(500, Number(req.query.take ?? 200));
    const where = req.query.entity ? { entity: String(req.query.entity) } : {};
    res.json(
      await prisma.auditEvent.findMany({ where, orderBy: { createdAt: "desc" }, take, include: { actor: { select: { name: true, email: true } } } }),
    );
  }),
);

adminRouter.get(
  "/settings",
  requirePermission("dashboard:read"),
  h(async (_req, res) => {
    const [config, asks] = await Promise.all([
      getMatchConfig(),
      prisma.askLog.aggregate({ _count: true, _avg: { latencyMs: true } }),
    ]);
    res.json({
      config,
      ai: { enabled: aiEnabled(), provider: providerLabel(), configured: env.AI_PROVIDER, asks: asks._count, avgLatencyMs: Math.round(asks._avg.latencyMs ?? 0) },
    });
  }),
);

const weights = z.object({ mandatory: z.number().min(0).max(100), desired: z.number().min(0).max(100), experience: z.number().min(0).max(100), grade: z.number().min(0).max(100), location: z.number().min(0).max(100), availability: z.number().min(0).max(100) });

adminRouter.put(
  "/settings",
  requirePermission("settings:write"),
  validate(
    z.object({
      weights,
      thresholds: z.object({ exact: z.number().min(50).max(100), strong: z.number().min(30).max(100), partial: z.number().min(10).max(100) }),
      minMandatoryCoverage: z.number().min(0).max(1),
      gradeLadder: z.array(z.string().min(1).max(8)).min(2).max(20),
      releaseWindowDays: z.number().int().min(0).max(180),
      includeAllocated: z.boolean(),
      includeStretch: z.boolean(),
    }),
  ),
  h(async (req, res) => {
    if (!(req.body.thresholds.exact >= req.body.thresholds.strong && req.body.thresholds.strong >= req.body.thresholds.partial)) {
      throw badRequest("Thresholds must satisfy exact ≥ strong ≥ partial");
    }
    await saveMatchConfig(req.body);
    await audit(req.user!.id, "settings.match", "Setting", "match.config", req.body);
    const rm = await rematch();
    res.json({ ok: true, rematch: rm });
  }),
);

adminRouter.post(
  "/rematch",
  requirePermission("match:run"),
  h(async (req, res) => {
    const r = await rematch();
    await audit(req.user!.id, "match.rematch_all", "MatchResult", null, r);
    res.json(r);
  }),
);
