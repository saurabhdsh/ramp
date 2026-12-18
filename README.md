# RAMP — Resource Allocation & Matching Platform

An enterprise platform for resource management (RMG) teams. Load the **RGS sheet** (open requirements) and the **talent pool sheet** (bench, releasing and allocated people). RAMP then answers one question per RGS: **which profiles in our pool fulfil this RGS, exactly, and why?**

Built in the same stack and visual language as SEAL: Vite + React + Tailwind on the front, Express + Prisma + PostgreSQL behind it, and an optional LLM through the same provider pattern.

```
client/    Vite + React 18 + TypeScript SPA (SEAL design tokens)
server/    Express API, Prisma 7 (Rust-free, pg driver adapter), matching engine, Excel ingestion
samples/   RGS_Open_Requirements_Sample.xlsx, Talent_Pool_Sample.xlsx
scripts/   make_samples.py — regenerates the sample sheets
docs/      MATCHING.md — the scoring model in detail
```

See [`ARCHITECTURE.md`](ARCHITECTURE.md), [`DATA_MODEL.md`](DATA_MODEL.md) and [`docs/MATCHING.md`](docs/MATCHING.md).

**[Matching V2 performance and Re-Match guide](docs/MATCHING_V2_PERFORMANCE_GUIDE.md)** — select imports, read Match History, understand the optimizations, reproduce the benchmarks and monitor Azure runs.

## What it does

| Capability | Where |
|---|---|
| Import RGS / pool Excel. The header row is auto-detected under report banners, columns are mapped through aliases with a preview you can override, and every row is validated | **Imports** |
| Skill normalisation: "SpringBoot", "K8s", "ReactJS (5 yrs)", "Java - Expert" become canonical skills with proficiency | Taxonomy + importer |
| Live ranking of the whole pool for an RGS: Exact / Strong / Partial tiers with a per-component explanation | **Requirement → match workbench** |
| Ask in plain English: "exact profiles for RGS 4519209", "bench Kafka people in Pune 5+ yrs", "best RGS for employee 2001595", "which RGS have no fit?" | **Ask RAMP** (and the header bar) |
| Shortlist → Propose → Interview → Select pipeline with conflict guards (nobody is selected twice) | Workbench, **Pipeline** |
| Portfolio allocation: assigns contested people across RGS by fit × priority | **Allocation planner** |
| Demand vs supply per skill, shortage skills, upskilling feeders | **Skill demand & supply** |
| Excel export of the ranked shortlist for an RGS (for the account / DM) | Workbench → Export |
| RBAC, audit log, versioned imports, tunable scoring policy, and matching criteria from an uploaded SOP | **Users, Audit, Matching settings** |

## Run with Docker (recommended)

```bash
cp .env.example .env          # set JWT secrets; optionally AI_PROVIDER + keys
docker compose up --build
```

Open **http://localhost:3100**. Port 3100 is used so RAMP can run next to SEAL on 3000. On first boot the API applies migrations, seeds users and the skill taxonomy, and (with `SEED_SAMPLE_DATA=true`) imports the two sample sheets.

## Azure VM

Same machine as SEAL, SciNova, and Weave (`rapid-build-dev-server`, public IP `20.127.186.132`). After cloning:

```bash
git clone https://github.com/saurabhdsh/ramp.git
cd ramp
bash scripts/setup_azure.sh
```

The script installs Docker if it is missing, writes `.env` (new JWT secrets, `APP_URL` for this VM, Azure OpenAI endpoint `https://exxondemofdr.cognitiveservices.azure.com`, deployment `gpt-5-mini`), builds the stack, and waits until the site answers. It asks for the Azure OpenAI key and leaves the paste visible. After Enter it reports how many characters were saved. Press Enter with nothing pasted to skip; Ask RAMP then uses its built-in answers. If `.env` already exists and the key line is empty, the script asks again and fills that line. An Admin can set matching rules, the same as a Super Admin.

Open **http://20.127.186.132:3100**. Sign in as `admin` / `Ramp@12345`. The NSG on `rapid-build-dev-server999_z1` must allow inbound TCP **3100**. Re-running the script does not replace an existing `.env` and does not wipe Postgres.

## Run locally

```bash
npm install                   # postinstall runs prisma generate
cp .env.example server/.env   # point DATABASE_URL at a local Postgres 16
npm run db:up                 # or use your own Postgres
npm run db:deploy             # apply migrations
npm run db:seed
npm run dev                   # API :4100, web :5173
npm test                      # engine + parser unit tests
```

## Seed accounts

| Role | Username | Password |
|---|---|---|
| Super admin | `admin` | `Ramp@12345` (from `SEED_SUPERADMIN_PASSWORD`) |
| RMG manager | `rmg.manager` | `Manager@12345` |
| RMG analyst | `rmg.analyst` | `Analyst@12345` |
| Viewer (delivery) | `delivery.viewer` | `Viewer@12345` |

Change all of these before sharing the instance.

## Input sheets

The RGS and pool exports differ by account and month, so RAMP doesn't require a fixed layout. Download a template from the Imports page, or use your own export. These are recognised (aliases in `server/src/services/ingest/columns.ts`):

**RGS sheet** needs **RGS ID** and benefits from: Role/Title, Customer, Project, ISU/BU, Primary skill, Mandatory skills, Good-to-have skills, Experience ("5-8", "8+"), Grade ("C2/C3A"), Location, Country, Onsite/Offshore, No. of positions, Required by, Priority, RGS status and Job description. If the skill columns are empty, skills are extracted from the JD, with "nice to have" sentences treated as desired.

**Talent pool sheet** needs **Employee ID** and **Name**, and benefits from: Grade, Designation, Total experience ("6.5" or "6y 6m"), Base location, Allocation status (Bench / Releasing / Allocated / Notice…), Release date, Current project, Primary skill, Secondary skills, Certifications and Profile summary.

Each upload replaces that list. People missing from a talent-pool file leave the pool. Open RGS missing from an RGS file are closed. Matching IDs are updated. A file that fails on every row does not clear what is already loaded. The sample sheets loaded on first boot are replaced the same way, so they do not stay mixed into your counts.

## AI

Ask RAMP answers on the VM. An admin can turn on Azure OpenAI from the Ask page. Off is the default, and while it is off nothing is sent. On, Azure OpenAI receives only that question and the answer already calculated here, so it can phrase the reply. It does not receive the SOP, the workbooks, or anyone who was not already in that answer. A reply that adds a number or an ID is discarded and the local answer is kept.

With `openai`, `azure`, or `anthropic`, a model is used only outside Ask: reading skills from a job description that has no skill columns, turning an uploaded SOP into matching rules, and writing a short rationale on the workbench for people the engine has already ranked. It never ranks or selects people.
