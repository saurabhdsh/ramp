# RAMP — Data model

PostgreSQL via Prisma 7 (`server/prisma/schema.prisma`). The initial migration is `server/prisma/migrations/20261203000000_init`.

```
User ─┬─< RefreshToken
      ├─< ImportBatch ─┬─< Requirement ─┬─< RequirementSkill >── Skill ──< ProfileSkill >─┬── Profile ─┐
      │                │                ├─< MatchResult >────────────────────────────────┘           │
      │                │                └─< PipelineEntry >──────────────────────────────────────────┘
      │                └─< Profile
      ├─< AuditEvent
      └─< AskLog                     Skill ─< SkillRelation (adjacency, weighted, symmetric)
                                     Skill ─ parent/children (hierarchy)
Setting (key → JSON)  e.g. match.config
```

| Table | Purpose | Key fields |
|---|---|---|
| **Requirement** | One RGS | `rgsId` (unique, the business key), title, account, project, BU, location, country, workMode, min/maxExperience, grade, positions, filled, startDate, priority P1–P3, status OPEN→SOURCING→PROPOSED→FULFILLED (or ON_HOLD/CANCELLED), raw skill text, description, `raw` row JSON, plus Semantic Requirement Intelligence: `intelligence` JSON, `intelligenceVersion`, `sourceFingerprint`, `functionalRole`, `recordedRole`, independent lifecycle denorms (`demandStatus`, `confirmationStatus`, `commercialStatus`, `proposalStatus`, `recruitmentStatus`), `staffingContext`, `matchReady`, `needsReview` |
| **RequirementSkill** | Normalised skill demand | importance MANDATORY/DESIRED, source SHEET/TEXT/AI/MANUAL, minProficiency |
| **Profile** | One person in the pool | `employeeId` (unique), grade, designation, totalExperience, location, status BENCH/RELEASING/ALLOCATED/NOTICE/UNAVAILABLE, availableFrom, currentProject, certifications[], isActive, `raw` |
| **ProfileSkill** | Normalised skill supply | proficiency 1–5, years, isPrimary |
| **Skill** | Canonical skill | name, key, category, aliases[], parentId, needsReview (auto-created from a sheet) |
| **SkillRelation** | Transferable skills | from, to, weight 0–1 (stored both directions) |
| **MatchResult** | Materialised top-N per RGS | score, tier, rank, breakdown JSON (components, skill evidence, flags) |
| **PipelineEntry** | Person × RGS fulfilment | stage SHORTLISTED→PROPOSED→INTERVIEW→SELECTED (or REJECTED/WITHDRAWN), scoreAtAdd, owner, notes; unique per pair |
| **ImportBatch** | Every upload | kind RGS/POOL, file, sheet, mapping JSON, counts, row errors JSON |
| **AuditEvent** | Immutable log | actor, action, entity, entityId, meta |
| **AskLog** | Every Ask RAMP question | intent JSON, answer, profileIds[], rgsIds[], provider, latency |
| **Setting** | Policy | `match.config` = weights, thresholds, min coverage, grade ladder, release window |

## Invariants enforced in code

- A profile can be **SELECTED** for at most one RGS; selecting sets the profile to ALLOCATED and recomputes the RGS `filled` and status.
- RGS status follows its pipeline automatically unless it is ON_HOLD or CANCELLED.
- Re-importing an RGS replaces SHEET/TEXT/AI skills but keeps MANUAL edits.
- Merging skills moves all profile and requirement links, folds aliases into the target, and deletes the duplicate.
