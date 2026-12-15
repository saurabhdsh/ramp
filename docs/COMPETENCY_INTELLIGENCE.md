# Competency Intelligence Enhancement

RAMP now extracts, normalizes, and matches competencies with proficiency and experience as independent attributes. This document records what was implemented, what was preserved, and known assumptions.

## Architecture principle

**Extract once at upload → normalize → match against requirement constraints → explain with source evidence.**

One competency parser and one matching engine serve Imports, Requirements, Ask, and Allocation.

## Authoritative columns

| Dataset | Letter | Header | Field |
| --- | --- | --- | --- |
| Talent Pool | AA | Primary Competency | `primarySkill` |
| Talent Pool | AB | Secondary Competency | `secondarySkills` |
| Open RGS | C | Primary Competency Proficiency Details | `primarySkill` |
| Open RGS | BA | Total Experience | `experience` |

Headers are validated on import; letter positions are used as a fallback check when headers drift.

## New / changed modules

| Path | Role |
| --- | --- |
| `server/src/services/competency/` | Centralized parser, normalization, proficiency/experience eval, explain |
| `server/src/services/skills/normalizer.ts` | Delegates competency cells to the parser; never invents proficiency from years |
| `server/src/services/ingest/importer.ts` | AA/AB structured persist; Column C proficiency; upload intelligence summary |
| `server/src/services/matching/engine.ts` | E0-aware proficiency; null = unverified; primary ranking preference only |
| `server/src/services/ask/intent.ts` + `askService.ts` | Skill-specific years and E/L band filters (no cross-skill leakage) |
| `client/src/pages/requirements.tsx` | Competency comparison table on match breakdown |
| `client/src/pages/operations.tsx` | Post-upload competency intelligence summary |
| `server/prisma/migrations/20261215120000_competency_intelligence/` | ProfileSkill evidence columns + ImportBatch.intelligenceSummary |

## Behaviour guarantees

- **E0** is proficiency level 0, never “zero years”.
- Years of experience never upgrade proficiency.
- Missing experience stays **unknown**, not zero.
- Duplicate competencies collapse for scoring; conflicting proficiency evidence is retained on `ProfileSkill.evidence`.
- Secondary competencies fully participate in matching.
- Related skills (AWS ↔ Azure) never satisfy mandatory exact eligibility alone.
- Total professional experience and competency-specific experience are separate dimensions.

## Migration

Apply with the normal API boot / `prisma migrate deploy` path:

`20261215120000_competency_intelligence`

Re-import Talent Pool (and Open RGS if needed) so `ProfileSkill` rows pick up proficiency codes, experience operators, and source columns. Existing rows remain matchable with legacy fields until re-import.

## Tests

`server/src/services/competency/parser.test.ts` covers the specification extraction examples, Open RGS Column C/BA cases, proficiency independence, false semantic equivalence guards, and end-to-end explanation scenarios.

## Assumptions / open items

- E-series and L-series are not cross-mapped without an approved organizational mapping (none shipped).
- Soft word labels (`Expert`, `Advanced`) still map to numeric bands for legacy free-text cells only.
- Weighted scoring still uses the existing MatchConfig weights; the proposed 40/25/20/10/5 split is available via settings conceptually but not forced as a breaking default.
- Full ASK natural-language coverage for every sample prompt relies on the shared engine + structured filters; the LLM only classifies/explains and does not invent skills.
