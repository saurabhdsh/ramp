# RAMP — Architecture

## 1. Problem

The RMG team receives open requirements as **RGS** rows: role, mandatory and desired skills, experience, grade, location, start date and positions. They also hold a **deployable pool** export. Today, matching one to the other is manual: people grep spreadsheets for "Spring Boot" and miss "SpringBoot", "Spring-Boot" and "Java Microservices". RAMP makes that match exact, explainable and conversational, keyed on the RGS ID.

## 2. System context

```
 RGS .xlsx ─┐                                     ┌──────────────┐
 Pool .xlsx ─┤   ┌──────────────┐  /api   ┌──────────────────┐   │ OpenAI/Azure │
            └──►│  React SPA    │◄──────►│  Express API      │──►│ or Anthropic │  (optional)
                 │  (nginx)      │        │  Node 20 + TS     │   └──────────────┘
                 └──────────────┘        └───┬──────────────┘
                                             │ Prisma 7 (pg adapter)
                                             ▼
                                       ┌────────────┐
                                       │ PostgreSQL │  system of record
                                       └────────────┘
```

- The browser never holds an AI key. Access JWT is in memory/session; refresh JWT is an httpOnly cookie rotated on every use, and reuse of a revoked token revokes the whole family.
- Role is resolved server-side on every request; the UI hides what the server would refuse anyway.

## 3. Processing pipeline

```
Excel/CSV ─► readGrid ─► autoMap ─► preview (user fixes mapping)
                                       │
                                       ▼
                     row parsers (dates, exp ranges, status, priority)
                                       │
                     SkillIndex.split + resolve  ──► unknown skill? create & flag needsReview
                                       │                (JD-only rows: AI or deterministic scan)
                                       ▼
                     upsert Requirement / Profile (+ skills) in a transaction per row
                                       │
                                       ▼
                     rematch(): engine ranks pool for every active RGS
                     → MatchResult (top-N, breakdown JSON)  ◄── dashboard / lists read this
```

The workbench, Ask RAMP and the allocation planner always rank **live** against the current pool, so what-if toggles and weight sliders respond instantly. The `MatchResult` table is a materialised top-N that keeps list pages and the dashboard fast. It is refreshed after imports, skill edits, policy changes and RGS edits.

## 4. Matching engine (`server/src/services/matching/engine.ts`)

The engine is pure and deterministic, with unit tests. Full detail is in `docs/MATCHING.md`. In short:

- **Skill credit** per required skill: exact 1.0 · specialisation (has AWS Lambda, needs AWS) 0.9 · broader parent 0.6/0.4 · transferable relation (Angular↔React 0.45) · missing 0. Proficiency scales the credit.
- **Components**: mandatory, desired, experience, grade, location and availability. Weights are normalised over the components the RGS actually specifies.
- **Gates**: below the minimum mandatory coverage → excluded; selected on another RGS → excluded; allocated with no roll-off in the window → excluded unless the user includes allocated people.
- **Tiers**: *Exact* means every mandatory skill is held directly, score ≥ 80, experience in range, available by the start date, and not proposed elsewhere. Then *Strong*, *Partial* and *Stretch*.
- **Explainability**: every outcome carries component scores with human-readable details, per-skill evidence (held / via X / missing) and flags (relocation, overqualified, proposed for RGS Y).

## 5. Ask RAMP (`services/ask`)

```
question ─► rule parser (IDs, skills via SkillIndex.scanText, city, exp, status, "exact")
         ─► IDs resolved against DB (RGS vs employee decided by data, not by guess)
         ─► optional LLM refines intent (JSON, zod-validated; IDs from DB stay authoritative)
         ─► intent handler calls the engine:
               MATCH_RGS · RGS_STATUS · PROFILE_FIT · SEARCH_PROFILES · GAP_RGS · SKILL_SUPPLY · OVERVIEW
         ─► answer composed from engine facts (template) ─► optional LLM narrative
               ↳ rejected if it cites any ID not in the result set
         ─► AskLog (question, intent, IDs returned, latency, provider)
```

An unknown RGS ID gets an explicit "not found", never a near match.

## 6. Allocation planner (`matching/allocation.ts`)

For all active RGS with open slots (positions − filled − selected), it builds (RGS, profile) pairs from the engine's top 40 and values each as `score + priority bonus (P1 +6, P3 −4) + tier bonus`. It then assigns greedily, best pair first, with one RGS per person and capacity per RGS. People already proposed or selected are not re-planned. The output shows contested picks and why slots stayed unfilled. Applying the plan only creates *shortlisted* pipeline entries; people make the proposals.

## 7. Security & governance

| Concern | Control |
|---|---|
| AuthN | Argon2id passwords; 5 failures → 15 min lock; JWT access 30 min; rotating refresh |
| AuthZ | Permission matrix (`services/rbac/permissions.ts`): SUPER_ADMIN, ADMIN, RMG_MANAGER, RMG_ANALYST, VIEWER |
| Audit | Imports, pipeline moves, skill edits/merges, policy changes, exports, sign-ins → `AuditEvent` |
| Input | zod validation on every body; uploads capped (`UPLOAD_MAX_MB`) and parsed in memory; .xls rejected |
| Prompt injection | Sheet text wrapped as data; LLM output schema-validated; ID allow-list on narratives |
| Rate limits | Login 100/15 min; API 900/min; Ask 60/min per IP |
| Data lineage | Every RGS/profile keeps its raw row JSON and import batch |

## 8. Deployment & scale

- `docker compose up` runs Postgres 16, the API (migrate → seed → serve) and nginx serving the SPA and proxying `/api`.
- The engine scores roughly 10⁵ profile×RGS pairs per second in-process. A 5,000-person pool against 300 RGS re-matches in well under a minute. Past that, move `rematch()` into a BullMQ worker (as SEAL does for generation) and shard by RGS.
- Stateless API: scale horizontally behind the proxy. The pool cache is per process with a 60 s TTL and is invalidated on writes.
- Azure: same compose file on a VM, as for SEAL, or ACA/AKS with Azure Database for PostgreSQL and Azure OpenAI.

## 9. Roadmap hooks

- Connectors: pull RGS and pool directly from the RMG portal / HRMS instead of Excel (the importer already takes a buffer + mapping).
- Résumé ingestion: parse CVs into `ProfileSkill` with `SkillSource`-style lineage.
- Embedding similarity as an additional skill-credit source for skills without taxonomy relations.
- Notifications to DMs when an RGS gets an exact match or a pipeline stage changes.
