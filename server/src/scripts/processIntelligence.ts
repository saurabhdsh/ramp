/**
 * Process Semantic Requirement Intelligence for all requirements in the active (or given) quarter.
 * Usage: npx tsx src/scripts/processIntelligence.ts [--force] [--audit]
 */
import { prisma } from "../lib/prisma.js";
import { persistIntelligenceForQuarter, generateIntelligenceAudit } from "../services/intelligence/index.js";
import { resolveQuarter } from "../services/quarters/service.js";

async function main() {
  const force = process.argv.includes("--force");
  const wantAudit = process.argv.includes("--audit");
  const quarter = await resolveQuarter(null);
  console.log(`Processing intelligence for quarter ${quarter.label} (${quarter.id}), force=${force}`);
  const result = await persistIntelligenceForQuarter(quarter.id, { force });
  console.log(JSON.stringify(result, null, 2));
  if (wantAudit) {
    const audit = await generateIntelligenceAudit(quarter.id);
    console.log(JSON.stringify(audit, null, 2));
  }
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
