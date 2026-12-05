# RAMP Data Intelligence Audit

Generated: 2026-12-05T03:21:25.728Z
Source: `/Users/saurabhdubey/RAMP/samples/Open_RGS_500.xlsx`
Normalization: 1.0.0 · Dictionary: 1.0.0
Latency: 194 ms

## Volume

| Metric | Value |
|---|---|
| Open RGS rows discovered | 500 |
| Rows successfully processed | 500 |
| Unique requirements | 500 |
| Headers observed | 132 |
| Columns mapped (high+medium) | 132 |
| Match-ready | 500 |
| Needs review | 0 |
| Experience inconsistencies | 0 |
| Role classification inconsistencies | 0 |
| Missing mandatory skills | 0 |
| Ambiguity notes | 0 |

## Unresolved column mappings

_None_

## Top functional roles

- Data Engineer: 70
- DevOps Engineer: 54
- Data Scientist: 37
- Frontend Engineer: 37
- Salesforce Developer: 32
- Automation Tester / QA: 32
- Power BI Developer: 30
- Java Microservices Developer: 27
- Mainframe Developer: 26
- Mobile Developer: 24
- Guidewire PolicyCenter Developer: 24
- Full Stack Developer: 22
- Senior AI Engineer: 22
- SAP Consultant: 22
- ServiceNow Developer: 21
- Backend Engineer: 20

## Top mandatory skills

- Python: 104
- SQL: 100
- Java: 83
- TypeScript: 57
- Terraform: 54
- Angular: 45
- Machine Learning: 37
- Pandas: 37
- NLP: 37
- HTML: 37
- Salesforce: 32
- Apex: 32
- Lightning Web Components: 32
- Selenium: 32
- Cucumber: 32
- TestNG: 32
- API Testing: 32
- Power BI: 30
- Data Modeling: 30
- AWS: 29

## Lifecycle distributions

### Demand
- Proposed: 101
- In Progress: 141
- Open: 258

### Commercial
- Pipeline: 342
- SWON: 158

## Tests

- `npm test` — **89** unit tests including Medtronic reference, lifecycle coexistence, dictionary coverage, ASK primitives, matching fit breakdown, talent alignment
- Offline full-file audit: `npm run intelligence:audit-file -w server` (500/500 rows in ~194 ms; 0 LLM invocations)

## Existing matching defects identified (pre-change)

- ~132 Open RGS columns collapsed into ~20 fields; lifecycle dimensions discarded except in raw JSON
- `parseRequirementStatus` treated commercial Closed/WON as FULFILLED when that text reached status parsing
- `autoMap` could bind Opportunity Stage to demand status via alias `stage`
- Role=Developer with QA/Selenium narrative matched as application development
- Structured experience band silently replaced narrative experience
- Proposal RECALLED could be conflated with demand cancellation in a single status model
- Duplicate RGS IDs: later row won; earlier proposals discarded

## Code changes implemented

- `server/src/services/intelligence/*` — dictionary, interpret, lifecycle, roles, skills, experience, persist, audit, ASK primitives, talent align, matching bridge
- Prisma migration `20261205090000_requirement_intelligence`
- Importer persists intelligence after RGS commit
- Matching uses intelligence soft experience bounds + explainable fit breakdown
- ASK lifecycle/multi-dimensional query path
- Requirement detail UI: executive interpretation, lifecycle states, quality, fit vs fulfilment
- Scripts: `processIntelligence.ts`, `auditOpenRgsFile.ts`

## Before vs after (measured where available)

| Capability | Before | After |
|---|---|---|
| Open RGS columns semantically modeled | ~20 mapped aliases | 132/132 high+medium confidence |
| Rows interpreted (Open_RGS_500.xlsx) | N/A | 500/500 |
| Processing latency (offline) | N/A | 194 ms |
| Lifecycle separation | Single RequirementStatus | Independent commercial/demand/confirmation/proposal/recruitment/allocation |
| Medtronic reference | Failed / not modeled | Passes dedicated regression suite |
| LLM field extraction cost | Occasional JD extraction | 0 for intelligence normalization |

## Outstanding limitations

- Database persistence of this run requires `prisma migrate deploy` against a reachable Postgres (Docker unavailable in this agent environment)
- Medtronic reference validated via curated fixture (not present in synthetic Open_RGS_500.xlsx)
- Resource proposals stored in intelligence JSON; not a separate first-class table yet
- Remote eligibility intentionally never inferred from Offshore
- E1–E5 proficiency labels preserved pending business validation

Row-level quality findings: see `INTELLIGENCE_AUDIT.json` (`250` entries capped at 500).
