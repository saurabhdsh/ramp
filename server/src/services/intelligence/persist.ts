import { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../../lib/prisma.js";
import { interpretRequirement, sheetRecord } from "./interpret.js";
import { sourceFingerprint } from "./fingerprint.js";
import { NORMALIZATION_VERSION } from "./types.js";
import type { RequirementIntelligence } from "./types.js";

export type PersistResult = {
  id: string;
  rgsId: string;
  skipped: boolean;
  matchReady: boolean;
  needsReview: boolean;
  staffingContext: string | null;
};

function denorm(intel: RequirementIntelligence) {
  return {
    intelligence: intel as unknown as Prisma.InputJsonValue,
    intelligenceVersion: NORMALIZATION_VERSION,
    sourceFingerprint: intel.sourceFingerprint,
    functionalRole: intel.role.functionalRole.value,
    recordedRole: intel.role.recordedRole.value,
    demandStatus: intel.lifecycle.demandStatus.value,
    confirmationStatus: intel.lifecycle.demandConfirmation.value,
    commercialStatus: intel.lifecycle.commercial.value,
    proposalStatus: intel.lifecycle.resourceProposal.value,
    recruitmentStatus: intel.lifecycle.recruitment.value,
    staffingContext: intel.interpretation.staffingContext,
    matchReady: intel.interpretation.matchReady,
    needsReview:
      intel.quality.some((q) => q.severity !== "info") ||
      intel.role.functionalRole.needsReview ||
      intel.experience.structuredBand.needsReview ||
      intel.ambiguities.length > 3,
  };
}

/** Interpret and persist intelligence for one requirement. Idempotent via fingerprint + version. */
export async function persistRequirementIntelligence(
  requirementId: string,
  opts: { force?: boolean; importBatchId?: string | null } = {},
): Promise<PersistResult | null> {
  const req = await prisma.requirement.findUnique({ where: { id: requirementId } });
  if (!req) return null;
  const raw = sheetRecord(req.raw);
  const fp = sourceFingerprint(raw);
  if (!opts.force && req.sourceFingerprint === fp && req.intelligenceVersion === NORMALIZATION_VERSION && req.intelligence) {
    return {
      id: req.id,
      rgsId: req.rgsId,
      skipped: true,
      matchReady: req.matchReady,
      needsReview: req.needsReview,
      staffingContext: req.staffingContext,
    };
  }

  const { intelligence, operationalStatus } = interpretRequirement({
    raw,
    storedRgsId: req.rgsId,
    importBatchId: opts.importBatchId ?? req.importBatchId,
  });
  const fields = denorm(intelligence);

  // Do not overwrite manual ON_HOLD/CANCELLED/FULFILLED unless intelligence says cancelled/closed
  let statusUpdate: { status?: typeof operationalStatus } = {};
  if (operationalStatus === "CANCELLED" || operationalStatus === "FULFILLED") {
    statusUpdate = { status: operationalStatus };
  } else if (req.status === "OPEN" || req.status === "SOURCING" || req.status === "PROPOSED") {
    statusUpdate = { status: operationalStatus };
  }

  await prisma.requirement.update({
    where: { id: req.id },
    data: {
      ...fields,
      ...statusUpdate,
      // Prefer functional role for display title when recorded role was generic and functional differs
      title:
        intelligence.role.roleConflict && intelligence.role.functionalRole.value
          ? intelligence.role.functionalRole.value
          : req.title,
    },
  });

  return {
    id: req.id,
    rgsId: req.rgsId,
    skipped: false,
    matchReady: fields.matchReady,
    needsReview: fields.needsReview,
    staffingContext: fields.staffingContext,
  };
}

export async function persistIntelligenceForQuarter(
  quarterId: string,
  opts: {
    force?: boolean;
    /** Limit to these RGS IDs (e.g. rows just imported). */
    rgsIds?: string[];
    onProgress?: (p: { done: number; total: number }) => void | Promise<void>;
  } = {},
) {
  const rows = await prisma.requirement.findMany({
    where: {
      quarterId,
      ...(opts.rgsIds?.length ? { rgsId: { in: opts.rgsIds } } : {}),
    },
    select: { id: true },
  });
  let processed = 0;
  let skipped = 0;
  let matchReady = 0;
  let needsReview = 0;
  const total = rows.length;
  const progressEvery = total > 200 ? 10 : total > 50 ? 5 : 1;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const r = await persistRequirementIntelligence(row.id, opts);
    if (!r) continue;
    if (r.skipped) skipped += 1;
    else processed += 1;
    if (r.matchReady) matchReady += 1;
    if (r.needsReview) needsReview += 1;
    const done = i + 1;
    if (done === total || done % progressEvery === 0) {
      try {
        await opts.onProgress?.({ done, total });
      } catch {
        /* ignore */
      }
    }
  }
  return { total: rows.length, processed, skipped, matchReady, needsReview };
}
