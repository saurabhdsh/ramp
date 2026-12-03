import { prisma } from "../../lib/prisma.js";
import { invalidatePool } from "../matching/service.js";
import { invalidateSkillIndex } from "../skills/index.js";
import { markDataCleared } from "../settings/index.js";

/** Remove every imported RGS, person, match, and import. Users and matching rules stay. */
export async function clearImportedData() {
  const [requirements, profiles, imports] = await prisma.$transaction(async (tx) => {
    const requirements = await tx.requirement.deleteMany();
    const profiles = await tx.profile.deleteMany();
    const imports = await tx.importBatch.deleteMany();
    await tx.askLog.deleteMany();
    return [requirements.count, profiles.count, imports.count] as const;
  });
  await markDataCleared();
  invalidatePool();
  invalidateSkillIndex();
  return { requirements, profiles, imports };
}
