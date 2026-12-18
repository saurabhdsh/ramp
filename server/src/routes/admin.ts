import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { badRequest, notFound } from "../lib/errors.js";
import { validate } from "../middleware/error.js";
import { requirePermission } from "../middleware/auth.js";
import { hashPassword } from "../services/auth/authService.js";
import { getMatchConfig, saveMatchConfig } from "../services/settings/index.js";
import { DEFAULT_NO_FIT_RECOVERY } from "../services/matching/engine.js";
import { DEFAULT_SOP } from "../services/matching/sop.js";
import { extractSopText } from "../services/matching/sopFile.js";
import { readSop } from "../services/matching/sopInterpret.js";
import { rematch } from "../services/matching/service.js";
import { listRematches, rematchResults, startRematch } from "../services/matching/rematches.js";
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
const sopSchema = z.object({
  location: z.enum(["flexible", "same_country", "same_city"]),
  grade: z.enum(["flexible", "within_bands", "exact"]),
  gradeBands: z.number().int().min(1).max(2),
  experience: z.enum(["flexible", "in_band", "tolerance"]),
  experienceYears: z.number().int().min(0).max(5),
  mandatoryDirectOnly: z.boolean(),
  minProficiency: z.number().int().min(1).max(5).nullable(),
  pool: z.enum(["standard", "bench_releasing", "bench_only"]),
});
const sopDocumentSchema = z.object({
  fileName: z.string().min(1).max(300),
  uploadedAt: z.string().min(1).max(40),
  excerpt: z.string().max(4000),
  rulesRead: z.array(z.string().max(400)).max(20),
  notApplied: z.array(z.string().max(400)).max(20),
});

const noFitRecoverySchema = z.object({
  enabled: z.boolean(),
  sop: sopSchema,
  minMandatoryCoverage: z.number().min(0).max(1),
  includeAllocated: z.boolean(),
  includeStretch: z.boolean(),
});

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
      sop: sopSchema.optional(),
      sopDocument: sopDocumentSchema.nullable().optional(),
      noFitRecovery: noFitRecoverySchema.optional(),
    }),
  ),
  h(async (req, res) => {
    if (!(req.body.thresholds.exact >= req.body.thresholds.strong && req.body.thresholds.strong >= req.body.thresholds.partial)) {
      throw badRequest("Thresholds must satisfy exact ≥ strong ≥ partial");
    }
    const current = await getMatchConfig();
    const next = {
      ...req.body,
      sop: req.body.sop ?? current.sop,
      sopDocument: req.body.sopDocument === undefined ? current.sopDocument : req.body.sopDocument,
      noFitRecovery: req.body.noFitRecovery ?? current.noFitRecovery,
    };
    await saveMatchConfig(next);
    await audit(req.user!.id, "settings.match", "Setting", "match.config", { ...next, sopDocument: next.sopDocument ? { fileName: next.sopDocument.fileName } : null });
    const rm = await rematch();
    res.json({ ok: true, rematch: rm, config: await getMatchConfig() });
  }),
);

/** Save only the No staffable fit recovery policy — does not rematch the whole book. */
adminRouter.put(
  "/settings/no-fit-recovery",
  requirePermission("settings:write"),
  validate(noFitRecoverySchema),
  h(async (req, res) => {
    const current = await getMatchConfig();
    const noFitRecovery = {
      ...DEFAULT_NO_FIT_RECOVERY,
      ...req.body,
      sop: { ...DEFAULT_NO_FIT_RECOVERY.sop, ...req.body.sop },
    };
    await saveMatchConfig({ ...current, noFitRecovery });
    await audit(req.user!.id, "settings.no_fit_recovery", "Setting", "match.config", { noFitRecovery });
    res.json({ ok: true, config: await getMatchConfig() });
  }),
);

const sopUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024, files: 1 } });

adminRouter.post(
  "/sop",
  requirePermission("settings:write"),
  sopUpload.single("file"),
  h(async (req, res) => {
    if (!req.file) throw badRequest("Attach an SOP file");
    const text = await extractSopText(req.file.originalname, req.file.buffer);
    const read = await readSop(text);
    const current = await getMatchConfig();
    const apply = read.recognized > 0;
    const next = {
      ...current,
      ...(apply ? { sop: read.rules, ...(read.includeAllocated ? { includeAllocated: true } : {}) } : {}),
      sopDocument: {
        fileName: req.file.originalname,
        uploadedAt: new Date().toISOString(),
        excerpt: text.replace(/\s+/g, " ").trim().slice(0, 2000),
        rulesRead: apply ? read.rulesRead : [],
        notApplied: read.notApplied,
      },
    };
    await saveMatchConfig(next);
    await audit(req.user!.id, "settings.sop", "Setting", "match.config", { fileName: req.file.originalname, recognized: read.recognized, rules: read.rulesRead });
    const rm = apply ? await rematch() : { requirements: 0, matches: 0 };
    res.json({
      config: await getMatchConfig(),
      rematch: rm,
      recognized: read.recognized,
      note: apply
        ? `Applied ${read.recognized} rule${read.recognized === 1 ? "" : "s"} from ${req.file.originalname}. Every open RGS was re-matched.`
        : `No matching rule was found in ${req.file.originalname}. The criteria are unchanged.`,
    });
  }),
);

adminRouter.delete(
  "/sop",
  requirePermission("settings:write"),
  h(async (req, res) => {
    const current = await getMatchConfig();
    await saveMatchConfig({ ...current, sop: DEFAULT_SOP, sopDocument: null });
    await audit(req.user!.id, "settings.sop_clear", "Setting", "match.config", { fileName: current.sopDocument?.fileName ?? null });
    const rm = await rematch();
    res.json({ config: await getMatchConfig(), rematch: rm });
  }),
);

const historyPage = z.coerce.number().int().positive().max(1_000_000).default(1);
adminRouter.get(
  "/rematches",
  requirePermission("match:run"),
  validate(z.object({ page: historyPage }), "query"),
  h(async (req, res) => {
    res.json(await listRematches(req.quarterId!, Number(req.query.page)));
  }),
);

adminRouter.post(
  "/rematches",
  requirePermission("match:run"),
  validate(z.object({ rgsBatchId: z.string().min(1).max(100), poolBatchId: z.string().min(1).max(100), publish: z.boolean() }).strict()),
  h(async (req, res) => {
    const run = await startRematch(req.quarterId!, req.body, req.user!);
    await audit(req.user!.id, "match.rematch_selected", "MatchRun", run.id, { quarterId: req.quarterId, ...req.body });
    res.status(202).json(run);
  }),
);

adminRouter.get(
  "/rematches/:id/results",
  requirePermission("match:run"),
  validate(z.object({ page: historyPage, search: z.string().trim().max(200).default("") }), "query"),
  h(async (req, res) => {
    res.json(await rematchResults(req.quarterId!, req.params.id, Number(req.query.page), String(req.query.search)));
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
