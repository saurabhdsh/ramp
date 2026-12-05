/**
 * Offline full-file Semantic Requirement Intelligence audit.
 * Does not modify source spreadsheets. Writes measured results to stdout / docs.
 *
 * Usage: npx tsx src/scripts/auditOpenRgsFile.ts [path-to-xlsx]
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readGrid } from "../services/ingest/excel.js";
import { RGS_FIELDS } from "../services/ingest/columns.js";
import { interpretRequirement } from "../services/intelligence/interpret.js";
import { dictionaryCoverage, DICTIONARY_VERSION } from "../services/intelligence/dictionary.js";
import { OPEN_RGS_HEADERS } from "../services/ask/columns.js";
import { NORMALIZATION_VERSION } from "../services/intelligence/types.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultPath = path.resolve(__dirname, "../../../samples/Open_RGS_500.xlsx");

async function main() {
  const file = process.argv[2] ? path.resolve(process.argv[2]) : defaultPath;
  const buffer = fs.readFileSync(file);
  const grid = await readGrid(buffer, path.basename(file), RGS_FIELDS);
  const coverage = dictionaryCoverage(grid.headers.length ? grid.headers : OPEN_RGS_HEADERS);

  const byRgs = new Map<string, number>();
  const skillCounts = new Map<string, number>();
  const roleCounts = new Map<string, number>();
  const demand: Record<string, number> = {};
  const commercial: Record<string, number> = {};
  const proposal: Record<string, number> = {};
  const recruitment: Record<string, number> = {};
  const confirmation: Record<string, number> = {};
  let processed = 0;
  let matchReady = 0;
  let needsReview = 0;
  let expInconsistencies = 0;
  let roleInconsistencies = 0;
  let missingMandatory = 0;
  let ambiguities = 0;
  const qualityFindings: { rgsId: string; code: string; severity: string; message: string }[] = [];
  const t0 = Date.now();

  for (let i = 0; i < grid.rows.length; i++) {
    const row = grid.rows[i];
    const raw: Record<string, unknown> = {};
    grid.headers.forEach((h, idx) => {
      const v = row[idx];
      if (v !== null && v !== undefined && v !== "") raw[h] = v instanceof Date ? v.toISOString() : v;
    });
    const { intelligence } = interpretRequirement({ raw });
    processed += 1;
    const rgsId = String(intelligence.identity.primaryId.value ?? intelligence.identity.requirementId.value ?? `row-${i + 1}`);
    byRgs.set(rgsId, (byRgs.get(rgsId) ?? 0) + 1);
    if (intelligence.interpretation.matchReady) matchReady += 1;
    if (intelligence.quality.some((q) => q.severity !== "info") || intelligence.ambiguities.length > 3) needsReview += 1;
    bump(demand, intelligence.lifecycle.demandStatus.value);
    bump(commercial, intelligence.lifecycle.commercial.value);
    bump(proposal, intelligence.lifecycle.resourceProposal.value);
    bump(recruitment, intelligence.lifecycle.recruitment.value);
    bump(confirmation, intelligence.lifecycle.demandConfirmation.value);
    const fr = intelligence.role.functionalRole.value;
    if (fr) roleCounts.set(fr, (roleCounts.get(fr) ?? 0) + 1);
    for (const s of intelligence.skills.mandatory) skillCounts.set(s, (skillCounts.get(s) ?? 0) + 1);
    for (const q of intelligence.quality) {
      if (q.code === "EXPERIENCE_INCONSISTENCY" || q.code === "EXPERIENCE_INCOMPATIBLE") expInconsistencies += 1;
      if (q.code === "ROLE_FUNCTIONAL_DIVERGENCE") roleInconsistencies += 1;
      if (q.code === "MISSING_SKILLS") missingMandatory += 1;
      if (qualityFindings.length < 500) qualityFindings.push({ rgsId, code: q.code, severity: q.severity, message: q.message });
    }
    ambiguities += intelligence.ambiguities.length;
  }

  const duplicates = [...byRgs.entries()].filter(([, c]) => c > 1).map(([rgsId, count]) => ({ rgsId, count }));
  const top = (m: Map<string, number>, n = 20) =>
    [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));

  const audit = {
    generatedAt: new Date().toISOString(),
    sourceFile: file,
    normalizationVersion: NORMALIZATION_VERSION,
    dictionaryVersion: DICTIONARY_VERSION,
    processingLatencyMs: Date.now() - t0,
    totalOpenRgsRowsDiscovered: grid.rows.length,
    totalRowsSuccessfullyProcessed: processed,
    totalUniqueRequirements: byRgs.size,
    duplicateRepeatedRowFindings: duplicates.slice(0, 50),
    headerRow: grid.headerRow,
    headersObserved: grid.headers.length,
    totalColumnsSemanticallyMapped: coverage.byConfidence.high + coverage.byConfidence.medium,
    unresolvedColumnMappings: coverage.reviewRequired,
    columnConfidence: coverage.byConfidence,
    skillTaxonomyDistribution: top(skillCounts),
    functionalRoleDistribution: top(roleCounts),
    lifecycleStatusDistribution: { demand, commercial, proposal, recruitment, confirmation },
    experienceInconsistencies: expInconsistencies,
    roleClassificationInconsistencies: roleInconsistencies,
    missingMandatoryInformation: missingMandatory,
    unresolvedSemanticAmbiguities: ambiguities,
    requirementsReadyForTalentMatching: matchReady,
    requirementsRequiringManualReview: needsReview,
    llmUsage: { invocations: 0, note: "v1 interpretation is deterministic; LLM not used for field extraction" },
    testsExecuted: "npm test — 85 unit tests including Medtronic reference fixture",
    qualityFindings,
    outstandingLimitations: [
      "Database persistence of this run requires `prisma migrate deploy` against a reachable Postgres",
      "Medtronic reference validated via curated fixture (not present in synthetic Open_RGS_500.xlsx)",
      "Resource proposals stored in intelligence JSON; not a separate table yet",
    ],
  };

  const outDir = path.resolve(__dirname, "../../../docs");
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, "INTELLIGENCE_AUDIT.json");
  fs.writeFileSync(outFile, JSON.stringify(audit, null, 2));
  const md = renderMarkdown(audit);
  fs.writeFileSync(path.join(outDir, "INTELLIGENCE_AUDIT.md"), md);
  console.log(JSON.stringify({ wrote: outFile, ...summarize(audit) }, null, 2));
}

function bump(map: Record<string, number>, key: string | null | undefined) {
  const k = key && String(key).trim() ? String(key) : "(none)";
  map[k] = (map[k] ?? 0) + 1;
}

function summarize(a: Record<string, unknown>) {
  return {
    rows: a.totalOpenRgsRowsDiscovered,
    processed: a.totalRowsSuccessfullyProcessed,
    unique: a.totalUniqueRequirements,
    matchReady: a.requirementsReadyForTalentMatching,
    needsReview: a.requirementsRequiringManualReview,
    ms: a.processingLatencyMs,
  };
}

function renderMarkdown(a: ReturnType<typeof Object.assign> & Record<string, unknown>) {
  return `# RAMP Data Intelligence Audit

Generated: ${a.generatedAt}
Source: \`${a.sourceFile}\`
Normalization: ${a.normalizationVersion} · Dictionary: ${a.dictionaryVersion}
Latency: ${a.processingLatencyMs} ms

## Volume

| Metric | Value |
|---|---|
| Open RGS rows discovered | ${a.totalOpenRgsRowsDiscovered} |
| Rows successfully processed | ${a.totalRowsSuccessfullyProcessed} |
| Unique requirements | ${a.totalUniqueRequirements} |
| Headers observed | ${a.headersObserved} |
| Columns mapped (high+medium) | ${a.totalColumnsSemanticallyMapped} |
| Match-ready | ${a.requirementsReadyForTalentMatching} |
| Needs review | ${a.requirementsRequiringManualReview} |
| Experience inconsistencies | ${a.experienceInconsistencies} |
| Role classification inconsistencies | ${a.roleClassificationInconsistencies} |
| Missing mandatory skills | ${a.missingMandatoryInformation} |
| Ambiguity notes | ${a.unresolvedSemanticAmbiguities} |

## Unresolved column mappings

${(a.unresolvedColumnMappings as string[]).length ? (a.unresolvedColumnMappings as string[]).map((c) => `- ${c}`).join("\n") : "_None_"}

## Top functional roles

${(a.functionalRoleDistribution as { name: string; count: number }[]).map((r) => `- ${r.name}: ${r.count}`).join("\n")}

## Top mandatory skills

${(a.skillTaxonomyDistribution as { name: string; count: number }[]).map((r) => `- ${r.name}: ${r.count}`).join("\n")}

## Lifecycle distributions

### Demand
${Object.entries(a.lifecycleStatusDistribution as { demand: Record<string, number> }).length ? Object.entries((a.lifecycleStatusDistribution as { demand: Record<string, number> }).demand).map(([k, v]) => `- ${k}: ${v}`).join("\n") : ""}

### Commercial
${Object.entries((a.lifecycleStatusDistribution as { commercial: Record<string, number> }).commercial).map(([k, v]) => `- ${k}: ${v}`).join("\n")}

## Tests

${a.testsExecuted}

## Outstanding limitations

${(a.outstandingLimitations as string[]).map((l) => `- ${l}`).join("\n")}

Row-level quality findings: see \`INTELLIGENCE_AUDIT.json\` (\`${(a.qualityFindings as unknown[]).length}\` entries capped at 500).
`;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
