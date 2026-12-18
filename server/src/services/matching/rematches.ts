import { env } from "../../config/env.js";
import type { MatchRun, Prisma } from "../../generated/prisma/client.js";
import { badRequest, conflict, HttpError, notFound } from "../../lib/errors.js";
import { logger } from "../../lib/logger.js";
import { prisma } from "../../lib/prisma.js";
import { getMatchConfig } from "../settings/index.js";
import { getSkillIndex } from "../skills/index.js";
import type { MatchConfig } from "./engine.js";
import { runIndexed } from "./runIndexed.js";
import { ACTIVE_RGS_STATUSES, enqueueMatch, readProfiles, RematchCancelledError } from "./service.js";
import { readBatchRequirements, replayInputs } from "./snapshots.js";

type Selection = { rgsBatchId: string; poolBatchId: string; publish: boolean };
type DB = Prisma.TransactionClient;

// The last successful file is not necessarily live: a partial or interrupted
// import can have replaced some of its rows. Never publish into a mixed book.
async function catalog(quarterId: string, db: DB = prisma) {
  const [batches, requirements, profiles] = await Promise.all([
    db.importBatch.findMany({
      where: { quarterId },
      select: {
        id: true, kind: true, status: true, fileName: true, sheetName: true, finishedAt: true,
        totalRows: true, inserted: true, updated: true, failed: true,
        matchSnapshot: { select: { rows: true, source: true } },
      },
      orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
    }),
    db.requirement.groupBy({
      by: ["importBatchId"], where: { quarterId, status: { in: [...ACTIVE_RGS_STATUSES] } }, _count: true,
    }),
    db.profile.groupBy({
      by: ["importBatchId"], where: { quarterId, isActive: true }, _count: true, _max: { updatedAt: true },
    }),
  ]);
  const busy = batches.some((b) => b.status === "PROCESSING");
  const latest = new Set<string>();
  const imports = batches.flatMap(({ matchSnapshot, status, failed, ...batch }) => {
    if (!batch.finishedAt || !batch.totalRows || (!batch.inserted && !batch.updated)) return [];
    const active = batch.kind === "RGS" ? requirements : profiles;
    const current = !latest.has(batch.kind) && active.length === 1 && active[0].importBatchId === batch.id;
    if (status !== "FAILED") latest.add(batch.kind);
    if (status !== "COMPLETED" || failed || batch.inserted + batch.updated !== batch.totalRows || !matchSnapshot?.rows) return [];
    return [{ ...batch, ...matchSnapshot, current }];
  });
  return { busy, imports, profileVersion: profiles[0]?._max.updatedAt?.getTime(),
    activePeople: profiles[0]?._count, activeRgs: requirements[0]?._count };
}

type Catalog = Awaited<ReturnType<typeof catalog>>;
function validateSelection({ busy, imports }: Catalog, selection: Selection) {
  if (busy) throw conflict("An import is in progress. Wait for it to finish, then select the sheets again.");
  const rgs = imports.find((b) => b.kind === "RGS" && b.id === selection.rgsBatchId);
  const pool = imports.find((b) => b.kind === "POOL" && b.id === selection.poolBatchId);
  if (!rgs || !pool) throw badRequest("Select two successful, available imports from this quarter.");
  if (selection.publish !== (rgs.current && pool.current)) {
    throw conflict("The live imports have changed. Refresh and confirm the selected pair again.");
  }
  return { rgs, pool };
}

function describe(run: MatchRun, imports: Catalog["imports"]) {
  const { actorId, quarterId, rgsBatchId, poolBatchId, ...details } = run;
  return { ...details, rgs: imports.find((b) => b.id === rgsBatchId), pool: imports.find((b) => b.id === poolBatchId) };
}

export async function listRematches(quarterId: string, page: number) {
  const [quarter, { busy, imports }, runs, total] = await Promise.all([
    prisma.quarter.findUniqueOrThrow({ where: { id: quarterId }, select: { id: true, label: true } }),
    catalog(quarterId),
    prisma.matchRun.findMany({ where: { quarterId }, orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 10, skip: (page - 1) * 10 }),
    prisma.matchRun.count({ where: { quarterId } }),
  ]);
  return { quarter, busy, imports, runs: runs.map((run) => describe(run, imports)), total };
}

export async function rematchResults(quarterId: string, runId: string, page: number, search: string) {
  const run = await prisma.matchRun.findFirst({ where: { id: runId, quarterId, status: "COMPLETED" }, select: { id: true } });
  if (!run) throw notFound("Completed re-match not found in this quarter.");
  const contains = { contains: search.replace(/[\\%_]/g, "\\$&"), mode: "insensitive" as const };
  const where = { runId, ...(search && { OR: [{ rgsId: contains }, { title: contains }] }) };
  const [rows, total] = await Promise.all([
    prisma.matchRunRow.findMany({ where, orderBy: { rgsId: "asc" }, skip: (page - 1) * 20, take: 20,
      select: { rgsId: true, title: true, counts: true, matches: true } }),
    prisma.matchRunRow.count({ where }),
  ]);
  return { rows, total };
}

// Edits to pipeline stages can change eligibility without touching a profile.
async function pipelineVersion(quarterId: string, db: DB) {
  const entries = await db.pipelineEntry.aggregate({
    where: { profile: { quarterId } }, _count: true, _max: { updatedAt: true },
  });
  return `${entries._count}:${entries._max.updatedAt?.getTime()}`;
}

async function execute(run: MatchRun, cfg: MatchConfig, checkCancelled: () => void) {
  const { id, quarterId, publish, rgsBatchId, poolBatchId } = run;
  await prisma.matchRun.update({ where: { id, status: "QUEUED" }, data: { status: "RUNNING", startedAt: new Date() } });
  const before = await catalog(quarterId);
  validateSelection(before, run);
  const pipeline = publish ? await pipelineVersion(quarterId, prisma) : null;
  const index = await getSkillIndex(true);
  const { pool, targets } = publish
    ? { pool: await readProfiles(quarterId, poolBatchId), targets: await readBatchRequirements(quarterId, rgsBatchId, index) }
    : await replayInputs(quarterId, rgsBatchId, poolBatchId, index);
  checkCancelled();
  const total = targets.length;
  if (!total || !pool.length) throw conflict("No open requirements or active people remain for this selection.");
  const running = { id, status: "RUNNING" as const };
  await prisma.matchRun.update({ where: running, data: { total, people: pool.length } });
  const byId = new Map(pool.map((p) => [p.id, p]));
  const totals = { exact: 0, strong: 0, partial: 0, stretch: 0, covered: 0, stored: 0 };
  const buffer: Prisma.MatchRunRowCreateManyInput[] = [];
  let lastUpdate = 0;
  await runIndexed({
    pool, index, cfg, limit: run.topN, workers: env.MATCH_WORKERS, verify: env.MATCH_ENGINE === "verify",
    targets: targets.map((target) => ({ ...target, previous: null, stored: 0 })),
    checkCancelled,
    async progress(done) {
      if (done === total || Date.now() - lastUpdate < 750) return;
      lastUpdate = Date.now();
      await prisma.matchRun.update({ where: running, data: { done } });
    },
    history: {
      publishLive: publish,
      async record({ rgsId, title }, { counts, top }) {
        totals.exact += counts.EXACT;
        totals.strong += counts.STRONG;
        totals.partial += counts.PARTIAL;
        totals.stretch += counts.STRETCH;
        if (counts.EXACT + counts.STRONG + counts.PARTIAL) totals.covered++;
        totals.stored += top.length;
        const matches = top.map(({ profileId, score, tier, mandatoryCoverage, matched, partial, gaps, flags }, i) => {
          const { name, employeeId } = byId.get(profileId)!;
          return { employeeId, name, rank: i + 1, score, tier, mandatoryCoverage, matched, partial, gaps, flags };
        });
        buffer.push({ runId: id, rgsId, title, counts, matches });
        // Incomplete rows are private until finish commits, even after a restart.
        if (buffer.length >= 50) {
          checkCancelled();
          await prisma.matchRunRow.createMany({ data: buffer.splice(0) });
        }
      },
      async finish(tx) {
        if (publish) {
          const after = await catalog(quarterId, tx);
          validateSelection(after, run);
          if (after.activeRgs !== total || after.activePeople !== pool.length || before.profileVersion !== after.profileVersion
            || pipeline !== await pipelineVersion(quarterId, tx)) {
            throw conflict("The active book changed during matching. Please run Re-Match again.");
          }
        }
        // Keep the final buffer intact in case the publisher retries its transaction.
        if (buffer.length) await tx.matchRunRow.createMany({ data: buffer });
        await tx.matchRun.update({ where: running, data: { ...totals, done: total, status: "COMPLETED", finishedAt: new Date() } });
      },
    },
  });
}

async function failRuns(id?: string, err?: unknown) {
  const cancelled = err instanceof RematchCancelledError;
  const error = !id ? "Server restarted before completion. Please run Re-Match again."
    : cancelled ? "Re-match cancelled." : err instanceof HttpError ? err.message
    : "Re-match failed. Previous results were retained. Refresh the imports and retry.";
  await prisma.$transaction(async (tx) => {
    const failed = await tx.matchRun.updateManyAndReturn({
      where: { id, status: { in: ["RUNNING", "QUEUED"] } },
      data: { status: cancelled ? "CANCELLED" : "FAILED", error, finishedAt: new Date() }, select: { id: true },
    });
    if (failed.length) await tx.matchRunRow.deleteMany({ where: { runId: { in: failed.map((r) => r.id) } } });
  });
}

/** Jobs share the API process's single matching queue. Nothing survives a process restart in that queue. */
export async function recoverSelectedRematches() {
  await failRuns();
}

export async function startRematch(quarterId: string, selection: Selection, user: { id: string; name: string }) {
  const [available, cfg] = await Promise.all([catalog(quarterId), getMatchConfig()]);
  const { rgs, pool } = validateSelection(available, selection);
  const config = { ...cfg, sopDocument: cfg.sopDocument ? { fileName: cfg.sopDocument.fileName } : null };
  const run = await prisma.matchRun.create({
    data: {
      quarterId, rgsBatchId: rgs.id, poolBatchId: pool.id, publish: selection.publish, actorId: user.id, actor: user.name,
      config, topN: env.MATCH_TOP_N, total: rgs.rows, people: pool.rows,
    },
  }).catch((err) => {
    if (err.code === "P2002") throw conflict("A re-match is already queued or running for this quarter.");
    throw err;
  });
  void enqueueMatch((check) => execute(run, cfg, check)).catch(async (err) => {
    logger.error("selected re-match stopped", { id: run.id, err: String(err) });
    await failRuns(run.id, err);
  }).catch((err) => logger.error("re-match cleanup failed", { id: run.id, err: String(err) }));
  return describe(run, available.imports);
}
