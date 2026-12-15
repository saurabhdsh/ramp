import { Router } from "express";
import multer from "multer";
import { z } from "zod";
import { env } from "../config/env.js";
import { h } from "../lib/http.js";
import { prisma } from "../lib/prisma.js";
import { audit } from "../lib/audit.js";
import { badRequest, HttpError, notFound } from "../lib/errors.js";
import { requirePermission } from "../middleware/auth.js";
import {
  commitImport,
  getImportJobProgress,
  getImportMatchingProgress,
  previewImport,
  startDeferredImport,
  stopBackgroundMatching,
} from "../services/ingest/importer.js";
import { clearImportedData } from "../services/ingest/reset.js";
import { templateWorkbook } from "../services/export/excel.js";
import { activeQuarterId } from "../services/quarters/context.js";

export const importsRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: env.UPLOAD_MAX_MB * 1024 * 1024, files: 1 } });
const kindSchema = z.enum(["RGS", "POOL"]);

importsRouter.post(
  "/preview",
  requirePermission("import:write"),
  upload.single("file"),
  h(async (req, res) => {
    if (!req.file) throw badRequest("Attach a file");
    const kind = kindSchema.parse(req.body.kind);
    res.json(await previewImport(kind, req.file.buffer, req.file.originalname, req.body.sheetName || undefined));
  }),
);

importsRouter.post(
  "/commit",
  requirePermission("import:write"),
  upload.single("file"),
  h(async (req, res) => {
    if (!req.file) throw badRequest("Attach a file");
    const kind = kindSchema.parse(req.body.kind);
    let mapping: Record<string, number | null> | undefined;
    if (req.body.mapping) {
      try {
        mapping = JSON.parse(req.body.mapping);
      } catch {
        throw badRequest("mapping must be JSON");
      }
    }

    const stream = req.query.stream === "1" || String(req.headers.accept || "").includes("application/x-ndjson");
    const quarterId = String(req.body.quarterId || activeQuarterId() || "");
    // Talent Pool (~10k+ rows) must not hold the browser stream open — Safari reports "Load failed".
    if (stream && kind === "POOL") {
      res.status(200);
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders?.();
      const write = (obj: unknown) => {
        if (res.writableEnded) return;
        res.write(`${JSON.stringify(obj)}\n`);
        const flushable = res as typeof res & { flush?: () => void };
        flushable.flush?.();
      };
      try {
        write({
          type: "progress",
          phase: "reading",
          done: 0,
          total: 0,
          inserted: 0,
          updated: 0,
          failed: 0,
          message: "Accepted — importing in the background…",
        });
        const started = await startDeferredImport({
          kind,
          buffer: req.file.buffer,
          fileName: req.file.originalname,
          sheetName: req.body.sheetName || undefined,
          mapping,
          replaceMode: req.body.replaceMode === "true",
          actorId: req.user!.id,
          quarterId,
        });
        await audit(req.user!.id, "import.commit", "ImportBatch", started.batchId, {
          kind,
          file: req.file.originalname,
          deferred: true,
        });
        const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id: started.batchId } });
        write({
          type: "done",
          result: {
            importDeferred: true,
            matchingDeferred: true,
            batch,
            deactivated: 0,
            closed: 0,
            rematch: null,
          },
        });
        res.end();
      } catch (err) {
        write({
          type: "error",
          error: err instanceof Error ? err.message : String(err),
          code: (err as { code?: string })?.code,
        });
        res.end();
      }
      return;
    }
    if (stream) {
      res.status(200);
      res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
      res.setHeader("Cache-Control", "no-cache, no-transform");
      res.setHeader("X-Accel-Buffering", "no");
      res.flushHeaders?.();
      const write = (obj: unknown) => {
        if (res.writableEnded) return;
        res.write(`${JSON.stringify(obj)}\n`);
        const flushable = res as typeof res & { flush?: () => void };
        flushable.flush?.();
      };
      try {
        const result = await commitImport({
          kind,
          buffer: req.file.buffer,
          fileName: req.file.originalname,
          sheetName: req.body.sheetName || undefined,
          mapping,
          replaceMode: req.body.replaceMode === "true",
          actorId: req.user!.id,
          quarterId,
          onProgress: (p) => write({ type: "progress", ...p }),
        });
        await audit(req.user!.id, "import.commit", "ImportBatch", result.batch.id, {
          kind,
          file: req.file.originalname,
          inserted: result.batch.inserted,
          updated: result.batch.updated,
          failed: result.batch.failed,
        });
        write({ type: "done", result });
        res.end();
      } catch (err) {
        write({
          type: "error",
          error: err instanceof Error ? err.message : String(err),
          code: (err as { code?: string })?.code,
        });
        res.end();
      }
      return;
    }

    const result = await commitImport({
      kind,
      buffer: req.file.buffer,
      fileName: req.file.originalname,
      sheetName: req.body.sheetName || undefined,
      mapping,
      replaceMode: req.body.replaceMode === "true",
      actorId: req.user!.id,
      quarterId: String(req.body.quarterId || activeQuarterId() || ""),
    });
    await audit(req.user!.id, "import.commit", "ImportBatch", result.batch.id, {
      kind,
      file: req.file.originalname,
      inserted: result.batch.inserted,
      updated: result.batch.updated,
      failed: result.batch.failed,
    });
    res.status(201).json(result);
  }),
);

importsRouter.get(
  "/",
  requirePermission("import:write", "audit:read"),
  h(async (_req, res) => {
    const rows = await prisma.importBatch.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      select: { id: true, kind: true, fileName: true, sheetName: true, status: true, totalRows: true, inserted: true, updated: true, failed: true, newSkills: true, createdAt: true, finishedAt: true, createdBy: { select: { name: true } }, quarter: { select: { label: true } } },
    });
    res.json(rows);
  }),
);

/** Stop background rematch started after Talent Pool / large imports. */
importsRouter.post(
  "/matching/stop",
  requirePermission("import:write", "settings:write"),
  h(async (req, res) => {
    const result = await stopBackgroundMatching();
    await audit(req.user!.id, "import.matching_stop", "ImportBatch", result.batchId, result);
    res.json({ ok: true, ...result });
  }),
);

/** Latest background matching job for the active quarter (survives page refresh). */
importsRouter.get(
  "/matching/active",
  requirePermission("import:write", "requirement:read", "dashboard:read"),
  h(async (_req, res) => {
    const quarterId = activeQuarterId();
    const recent = await prisma.importBatch.findMany({
      where: quarterId ? { quarterId } : {},
      orderBy: { createdAt: "desc" },
      take: 15,
      select: { id: true, intelligenceSummary: true },
    });
    const statusOf = (row: { intelligenceSummary: unknown }) => {
      const s = row.intelligenceSummary;
      if (!s || typeof s !== "object") return null;
      const status = (s as { matchingStatus?: unknown }).matchingStatus;
      return typeof status === "string" ? status : null;
    };
    for (const row of recent) {
      const status = statusOf(row);
      if (status === "running" || status === "queued") {
        const progress = await getImportMatchingProgress(row.id);
        res.json(progress ?? { status: "none" });
        return;
      }
    }
    for (const row of recent) {
      const status = statusOf(row);
      if (status !== "done" && status !== "failed") continue;
      const s = row.intelligenceSummary as { matchingFinishedAt?: string };
      const finishedAt = s.matchingFinishedAt ? new Date(s.matchingFinishedAt).getTime() : 0;
      // Keep the result visible for 30 minutes after refresh
      if (finishedAt && Date.now() - finishedAt < 30 * 60_000) {
        const progress = await getImportMatchingProgress(row.id);
        res.json(progress ?? { status: "none" });
        return;
      }
    }
    res.json({ status: "none" });
  }),
);

importsRouter.post(
  "/reset",
  requirePermission("settings:write"),
  h(async (req, res) => {
    try {
      const cleared = await clearImportedData();
      await audit(req.user!.id, "import.reset", "ImportBatch", "all", cleared);
      res.json({ ok: true, ...cleared });
    } catch (err) {
      throw new HttpError(
        500,
        `Could not reset imported data: ${err instanceof Error ? err.message : String(err)}`,
        "RESET_FAILED",
      );
    }
  }),
);

importsRouter.get(
  "/template/:kind",
  h(async (req, res) => {
    const kind = kindSchema.parse(req.params.kind);
    const buf = await templateWorkbook(kind);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="RAMP_${kind === "RGS" ? "RGS" : "Talent_Pool"}_template.xlsx"`);
    res.send(Buffer.from(buf as ArrayBuffer));
  }),
);

importsRouter.get(
  "/:id/matching",
  requirePermission("import:write", "requirement:read", "dashboard:read"),
  h(async (req, res) => {
    const progress = await getImportMatchingProgress(req.params.id);
    if (!progress) throw notFound();
    res.json(progress);
  }),
);

/** Poll deferred Talent Pool import progress (Safari-safe; no long-lived stream). */
importsRouter.get(
  "/:id/job",
  requirePermission("import:write"),
  h(async (req, res) => {
    const progress = await getImportJobProgress(req.params.id);
    if (!progress) throw notFound();
    res.json(progress);
  }),
);

importsRouter.get(
  "/:id",
  requirePermission("import:write", "audit:read"),
  h(async (req, res) => {
    const row = await prisma.importBatch.findUnique({ where: { id: req.params.id }, include: { createdBy: { select: { name: true } } } });
    if (!row) throw notFound();
    res.json(row);
  }),
);
