# RAMP Matching V2: performance and Re-Match guide

Applies to [Matching V2, commit `0a5ce19`](https://github.com/saurabhdsh/ramp/commit/0a5ce19). Benchmarks recorded on 18 December 2026.

V2 speeds up matching by finding which employees could qualify before doing a full evaluation. It uses the same scoring rules as the exhaustive engine. It also avoids repeating equivalent calculations and replaces thousands of independent database transactions with a single batched publication.

**Read this page on GitHub** or use the [interactive guide source](RAMP-matching-V2.canvas.tsx) to experiment with the mandatory coverage threshold. GitHub displays the source, not the interactive controls. To run it in a Canvas-enabled Cursor workspace, copy the file into that workspace's managed `canvases/` directory and open it there. The example runs locally and does not change RAMP settings.

## Running Re-Match on existing imports

1. Select the quarter in RAMP and open **Matching settings → Re-Match**. This requires `match:run` permission.
2. Check the RGS and Talent Pool filenames, sheet names, dates, version IDs and counts. The latest available successful version of each sheet is preselected.
3. Check whether the confirmation says **Update live matches** or **History only**. Unsaved policy edits do not apply.
4. Confirm the run. It continues on the server. You can leave the page and return to **Matching settings → Match History**.
5. Expand the run to see the actor, timestamps, file versions, policy, coverage, tier counts and stored rankings. Search by RGS ID or title, then expand a candidate to inspect the score, mandatory coverage, matched skills, partial credit, gaps and flags.

### Which results change?

- **Both imports are current:** RAMP refreshes active requirements using current edits and pipeline information. It updates live matches and saves a history entry.
- **Either import is historical:** RAMP restores both saved input versions, applies the saved rules for the new run and uses the current pipeline and skill taxonomy. It writes only to history. This answers “how would these inputs match today?” To inspect a previous decision, open that original run instead.
- **Automatic matching:** Imports and other regular matching triggers can reuse unchanged results. The Re-Match button deliberately requests a fresh calculation, even for an unchanged pair. Match History lists button-triggered runs, not automatic ones.

Only complete, successful imports with usable saved data are selectable. RAMP saves compressed matching inputs, not entire workbooks. It can backfill intact current imports from earlier installations, but it cannot reconstruct rows overwritten before snapshots existed. A backfilled version represents the data available at backfill time. If a required version is missing, check the quarter and import status before uploading again. Uploads can replace the current list.

## What changed in the engine

With 5,160 open requirements and 14,428 active employees, an exhaustive pass considers **74,448,480 requirement–employee pairs**. V2 reduces work at several stages.

### 1. Look up employees by skill

The [candidate index](../server/src/services/matching/indexed.ts) maps each held competency to employee positions in the pool. For each requested skill it also looks up specializations, ancestors, related skills and proficiency variants of the same base competency. A bitmap combines those lists without duplicating people and preserves pool order for ties.

RAMP takes the **union** of possible candidates, not the intersection. Someone missing one of several mandatory skills can still qualify when the policy permits partial coverage. There is no arbitrary candidate cap before scoring.

### 2. Check mandatory coverage first

Coverage is the average of proficiency-adjusted mandatory skill credits. V2 adds credits in the same order as the exhaustive scorer and compares the result to the saved minimum before evaluating the remaining factors.

For example, a role asks for Java and SQL. A candidate earns 1.0 for Java and 0 for SQL. Their coverage is `(1 + 0) / 2 = 50%`. At a 50% minimum they continue to full scoring. At 51% they cannot qualify. Passing this check does not guarantee a match.

If the minimum is zero, even employees with no skill overlap must be considered. If there are only desired skills, those become the effective mandatory set. A requirement without either type returns no matches.

### 3. Cache repeated calculations

Within a job, each worker reuses skill evidence for the same requested competency and minimum proficiency. The cache uses a target of 150,000 retained credit entries and a limit of 4,096 tables, evicting older tables as needed. It does not carry skill credits between jobs. Location scores are reused for employees with the same location and country within a requirement. Desired skill lookups are deferred until needed.

### 4. Group equivalent requirements

[Fingerprints](../server/src/services/matching/fingerprint.ts) summarize the inputs that affect scoring. When multiple RGS have equivalent inputs and engagement exclusions, the engine computes one ranking and records the result separately for each RGS. Matching titles alone are not enough. A different grade, location, start date or relevant pipeline exclusion can require a different calculation.

### 5. Recalculate only affected results on automatic runs

The SHA-256 fingerprint covers policy, taxonomy, shortlist size, requirement inputs and the ordered set of potentially relevant profiles. Those profiles include people below the previous shortlist cutoff. Changes to skills, experience, location, grade, availability, release timing or pipeline engagements can invalidate affected results.

The [job planner](../server/src/services/matching/runIndexed.ts) also checks the stored shortlist count before reuse. Explicit single-RGS refreshes, selected Re-Match runs and verification runs bypass persisted-result reuse. Equivalent requests may still be grouped within a run.

### 6. Score independent work in parallel

The API process queues matching jobs so their publications do not compete. Within a large compiled job, [worker threads](../server/src/services/matching/workers.ts) score batches of eight distinct requests. Each worker has one outstanding batch at a time and does not open its own database pool. Jobs with fewer than 100,000 distinct request–person pairs run in-process. More workers require more memory and do not necessarily improve database throughput.

### 7. Count all fits and keep an ordered shortlist

The engine counts every eligible pair allowed by the policy, then maintains the best `MATCH_TOP_N` candidates using binary insertion. It builds final explanations only for retained candidates. **The default 50 is a storage limit per RGS, not an evaluation limit.**

Rank order is tier, score, mandatory coverage, primary direct competency hits and availability preference. Complete ties retain input order. Counts represent employee–RGS pairs, not unique employees. An RGS is covered if it has at least one Exact, Strong or Partial fit; Stretch alone does not count.

### 8. Publish results together

The [publisher](../server/src/services/matching/publish.ts) stages live output outside the publication transaction. It limits each PostgreSQL batch to 500 RGS or 4 MiB and caps staged live output at 256 MiB. It checks requirement versions and replaces affected counts and shortlists in one transaction, with up to four attempts for transient failures.

[Manual runs](../server/src/services/matching/rematches.ts) write history rows in groups of 50 RGS. Rankings are available only after completion. A live run rechecks the selected imports, active counts, profile and pipeline changes before committing. If publication fails, the prior live results remain. A second manual job for the same quarter cannot start while another is queued or running.

After an API restart, interrupted manual runs are marked failed and can be submitted again. Eligible interrupted automatic import matches are requeued.

## Scoring and accuracy

The [shared scorer](../server/src/services/matching/engine.ts) applies the same availability, pipeline, proficiency, experience, grade, location and SOP rules in both paths. No language model ranks candidates. See also the [matching model](MATCHING.md).

Default weights are mandatory skills 45, desired skills 10, experience 15, grade 10, location 10 and availability 10. The score is 100 times the weighted average of applicable components. An unspecified component does not dilute the score. Saved settings take precedence.

The engine evaluates tiers in order. Under the default policy:

- **Exact:** score at least 80, mandatory direct or specialization credit of at least 0.85 per mandatory skill, experience score of at least 0.75 when applicable, availability of at least 0.75 and no active proposal or interview on another RGS.
- **Strong:** score at least 68 and mandatory coverage of at least 75%.
- **Partial:** score at least 50 after passing eligibility and minimum mandatory coverage.
- **Stretch:** lower scoring eligible results, only if enabled.

The [parity tests](../server/src/services/matching/indexed.test.ts) compare indexed results with exhaustive scoring, including complete rankings, tier counts, cutoff ties, proficiency bands, zero coverage, release dates, engagements and randomized policies. [Publication tests](../server/src/services/matching/publish.test.ts) cover rollback, cancellation, retries and history-only runs. [Snapshot tests](../server/src/services/matching/snapshots.test.ts) cover replay and incomplete older imports.

## Measured performance

These are **local synthetic observations, not Azure forecasts**. The two tests below use different datasets. Neither measures workbook parsing or importing. Do not divide a production upload time by a local scoring time to estimate deployment speedup.

### CPU-only scoring benchmark

On the same 120 RGS and 14,428 employees, exhaustive scoring took 7,303.9 ms for 1,731,360 calls. Indexed scoring took 75.1 ms including index construction, with 8,781 full scoring calls. That is **97.2× faster in this sample**. Tier counts and the ordered top 50 agreed for every sampled RGS.

Across all 5,160 synthetic RGS, indexed matching took 1.71 seconds. Of 74,448,480 possible pairs, 376,862 reached full scoring, 330,801 qualified and 218,296 appeared in shortlists. The **99.49% reduction in full scoring calls** is not a percentage reduction in elapsed time. Index construction and skill checks still take work.

Reproduce the CPU benchmark from the repository root after installing dependencies:

```bash
cd server
node --import tsx src/scripts/benchmarkMatching.ts 14428 5160 120
```

The [benchmark script](../server/src/scripts/benchmarkMatching.ts) accepts employee count, RGS count and exhaustive comparison sample size. Set the final argument to `5160` to compare tier counts and ordered top 50 for every RGS. This takes substantially longer. The script uses seed `20260401`, the default policy, 256 specialties and no pipeline engagements. It excludes data generation, database I/O and worker overhead.

### PostgreSQL tests including result writes

In a separate local fixture with 5,160 RGS and 14,428 employees:

- **5.24 s:** full automatic matching and publication.
- **0.30 s:** unchanged automatic rerun.
- **0.44 s:** removing one employee triggered recalculation of 51 RGS; 5,109 were reused.
- **9.66 s:** manual live Re-Match, including history for 258,000 rankings, from creation to completion.

An exhaustive verification pass on synthetic data found no differences across the tested 74,448,480 combinations. A separate check compared 1,000 archived rankings with live results, including scores and explanations. These tests establish agreement on the tested inputs, not a guarantee for every production dataset.

## Azure configuration and monitoring

Defaults in [the API configuration](../server/src/config/env.ts):

```dotenv
MATCH_ENGINE=indexed
MATCH_WORKERS=2
MATCH_TOP_N=50
```

`indexed` is the normal mode. `verify` compares the full indexed ranking, tier counts and worker shortlist against exhaustive scoring before publication. It is intentionally expensive. `legacy` restores exhaustive scoring for the standard rematch path; the selected-import Re-Match button calls the indexed path directly. `MATCH_WORKERS` accepts 0–8; 0 keeps scoring in-process. Start with two and measure CPU and memory before increasing it.

For a production baseline, record the quarter, file versions, saved rules, active counts, coverage and stored ranks. In **Match History**, distinguish queue wait (queued to started) from execution (started to finished). Compare equivalent runs rather than comparing a manual history run with an unchanged automatic rerun.

On the Docker host, inspect recent matching logs:

```bash
docker logs --since 1h ramp-api 2>&1 | grep -E 'matching plan|indexed matching complete|rematch loaded'
```

- `total`, `people`, `reused`, `distinct`, `workerCount`: input size, reuse and planned parallelism. `reused: 0` is expected for manual Re-Match.
- `prepareMs`: fingerprinting, grouping and preparation after input loading.
- `scoringAndStageMs`: worker execution, staging and most history writes.
- `publishMs`: final database publication. High values warrant checking PostgreSQL load and disk performance.
- `evaluated`, `matches`, `verified`: full scoring calls, shortlist entries and whether exhaustive verification ran.

The phase timings exclude queue wait and initial input loading. Broad skills, low coverage thresholds, VM memory pressure, large shortlists and slow database writes can all increase elapsed time. If the delay is during **Reading workbook** or row import, investigate ingestion separately from matching.
