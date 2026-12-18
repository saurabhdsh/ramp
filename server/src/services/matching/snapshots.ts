import { promisify } from "node:util";
import { gzip, gunzip } from "node:zlib";
import type { ImportKind, MatchSnapshot } from "../../generated/prisma/client.js";
import { conflict } from "../../lib/errors.js";
import { prisma } from "../../lib/prisma.js";
import { getSkillIndex } from "../skills/index.js";
import type { SkillIndex } from "../skills/normalizer.js";
import { countryForStaffing, type ProfileInput, type ProfileSkillInput, type RequirementInput } from "./engine.js";
import { ACTIVE_RGS_STATUSES, readProfiles, toRequirementInput } from "./service.js";

const compress = promisify(gzip);
const decompress = promisify(gunzip);
type Batch = { id: string; kind: ImportKind; quarterId: string };
type FrozenProfile = Omit<ProfileInput, "skills" | "engagements"> & { skills: Array<[string, ProfileSkillInput]> };

export async function readBatchRequirements(quarterId: string, importBatchId: string, index: SkillIndex) {
  const rows = await prisma.requirement.findMany({
    where: { quarterId, importBatchId, status: { in: [...ACTIVE_RGS_STATUSES] } },
    include: { skills: true },
  });
  return rows.map((row) => {
    const country = countryForStaffing(row.workMode, row.location, row.country);
    const changed = country && country !== row.country ? country : undefined;
    if (changed) row.country = changed;
    return { input: toRequirementInput(row, index), expectedUpdatedAt: row.updatedAt, country: changed };
  });
}

/** Only inputs that participate in matching. No workbook bytes, raw rows or stale pipeline flags. */
export async function captureSnapshot(batch: Batch, expectedUnique: number, source: "IMPORT" | "BACKFILL") {
  const { quarterId, id, kind } = batch;
  const count = kind === "RGS"
    ? await prisma.requirement.count({ where: { quarterId, importBatchId: id } })
    : await prisma.profile.count({ where: { quarterId, importBatchId: id } });
  if (!expectedUnique || count !== expectedUnique) return null;
  const data = kind === "RGS"
    ? (await readBatchRequirements(quarterId, id, await getSkillIndex())).map((r) => r.input)
    : (await readProfiles(quarterId, id)).map(({ skills, engagements: _, ...p }) => ({ ...p, skills: [...skills] }));
  if (!data.length) return null;
  const bytes = await compress(JSON.stringify({ version: 1, kind, data }), { level: 1 });
  return { payload: new Uint8Array(bytes), source, rows: data.length };
}

/** Older uploads were upserts. Never pass the remaining subset of a replaced file off as the original. */
export async function backfillCurrentSnapshots() {
  const quarters = await prisma.quarter.findMany({ select: { id: true } });
  for (const { id: quarterId } of quarters) {
    for (const kind of ["RGS", "POOL"] as const) {
      const batch = await prisma.importBatch.findFirst({
        where: { quarterId, kind, status: "COMPLETED", failed: 0, finishedAt: { not: null }, totalRows: { gt: 0 } },
        orderBy: [{ finishedAt: "desc" }, { id: "desc" }],
        include: { matchSnapshot: { select: { rows: true } } },
      });
      if (!batch || batch.matchSnapshot || batch.inserted + batch.updated !== batch.totalRows) continue;
      const duplicates = Array.isArray(batch.errors)
        ? batch.errors.filter((e) => e && typeof e === "object" && "message" in e && String(e.message).startsWith("Duplicate")).length
        : 0;
      const snapshot = await captureSnapshot(batch, batch.totalRows - duplicates, "BACKFILL");
      if (snapshot) await prisma.matchSnapshot.createMany({ data: [{ batchId: batch.id, ...snapshot }], skipDuplicates: true });
    }
  }
}

async function unpack<T>(snapshot: MatchSnapshot, kind: ImportKind): Promise<T[]> {
  const { version, kind: savedKind, data } = JSON.parse((await decompress(snapshot.payload)).toString("utf8"));
  if (version !== 1 || savedKind !== kind || !Array.isArray(data) || data.length !== snapshot.rows) {
    throw conflict("This import version is incomplete. Select another import.");
  }
  return data;
}

export async function replayInputs(quarterId: string, rgsId: string, poolId: string, index: SkillIndex) {
  const [rgs, people] = await Promise.all([rgsId, poolId].map((batchId) =>
    prisma.matchSnapshot.findFirstOrThrow({ where: { batchId, batch: { quarterId } } })));
  const requests = await unpack<RequirementInput>(rgs, "RGS");
  const profiles = await unpack<FrozenProfile>(people, "POOL");
  // Employee and requirement IDs are stable within the quarter. Apply today's
  // pipeline constraints even when the person's original pool row is inactive.
  const entries = await prisma.pipelineEntry.findMany({
    where: {
      profile: { quarterId }, requirement: { quarterId, status: { notIn: ["CANCELLED", "FULFILLED"] } },
      stage: { in: ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED"] },
    },
    select: { profileId: true, requirementId: true, stage: true, requirement: { select: { rgsId: true } } },
  });
  const engagements = new Map<string, ProfileInput["engagements"]>();
  for (const e of entries) {
    const list = engagements.get(e.profileId) ?? [];
    list.push({ requirementId: e.requirementId, rgsId: e.requirement.rgsId, stage: e.stage });
    engagements.set(e.profileId, list);
  }
  function checkSkill(id: string) {
    if (!index.meta.has(id)) throw conflict("The skill taxonomy has changed since this import. Select a newer pair.");
  }
  const pool: ProfileInput[] = profiles.map((p) => {
    for (const [id] of p.skills) checkSkill(id);
    return { ...p, skills: new Map(p.skills), engagements: engagements.get(p.id) ?? [],
      availableFrom: p.availableFrom ? new Date(p.availableFrom) : null };
  });
  const targets = requests.map((input) => {
    for (const s of input.skills) checkSkill(s.skillId);
    input.startDate = input.startDate ? new Date(input.startDate) : null;
    return { input, expectedUpdatedAt: new Date(0) };
  });
  return { pool, targets };
}
