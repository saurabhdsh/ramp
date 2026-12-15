import { prisma } from "../../lib/prisma.js";
import { logger } from "../../lib/logger.js";
import { cancelRematch, invalidatePool } from "../matching/service.js";
import { invalidateSkillIndex } from "../skills/index.js";
import { markDataCleared } from "../settings/index.js";

/**
 * Remove every imported RGS, person, match, and import.
 * Users, quarters, skills taxonomy, and matching rules stay.
 *
 * Uses TRUNCATE … CASCADE so large books do not hit Prisma’s default
 * interactive-transaction timeout (which surfaced as HTTP 500).
 */
export async function clearImportedData() {
  // Stop any in-flight background rematch before wiping rows it is writing.
  cancelRematch();

  const [requirements, profiles, imports] = await Promise.all([
    prisma.requirement.count(),
    prisma.profile.count(),
    prisma.importBatch.count(),
  ]);

  try {
    await prisma.$executeRawUnsafe(`
      TRUNCATE TABLE
        "MatchResult",
        "PipelineEntry",
        "RequirementSkill",
        "ProfileSkill",
        "Requirement",
        "Profile",
        "ImportBatch",
        "AskLog"
      RESTART IDENTITY CASCADE
    `);
  } catch (err) {
    logger.error("truncate reset failed; falling back to deleteMany", { err: String(err) });
    // Fallback for environments where TRUNCATE is restricted
    await prisma.$transaction(
      async (tx) => {
        await tx.matchResult.deleteMany();
        await tx.pipelineEntry.deleteMany();
        await tx.requirementSkill.deleteMany();
        await tx.profileSkill.deleteMany();
        await tx.requirement.deleteMany();
        await tx.profile.deleteMany();
        await tx.importBatch.deleteMany();
        await tx.askLog.deleteMany();
      },
      { timeout: 180_000, maxWait: 30_000 },
    );
  }

  // Clear portfolio allocation bookmark (IDs would be stale)
  await prisma.setting.deleteMany({ where: { key: "allocation.lastApplied" } }).catch(() => undefined);
  await markDataCleared();
  invalidatePool();
  invalidateSkillIndex();
  return { requirements, profiles, imports };
}
