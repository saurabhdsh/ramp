import { Card, CardBody, CardHeader, Code, CollapsibleSection, Divider, H1, H2, Link, Row, Stack, Table, Text, useHostTheme, useState } from "cursor/canvas";

const source = "https://github.com/saurabhdsh/ramp/blob/0a5ce19/server/src/";
const stages = [
  ["Find everyone who could earn credit", "indexed.ts",
    "Build lists of employee positions by skill, then combine the lists into a bitmap. Include exact skills, specializations, ancestors, related skills and proficiency variants of the same base name. Use a union, not an intersection: partial coverage can qualify. Positions are visited in pool order to preserve ties."],
  ["Calculate mandatory coverage before full scoring", "indexed.ts",
    "Each worker caches skill evidence by requested competency and minimum proficiency under the current rules. Add credits in the same order as the exhaustive scorer, with no extra rounding. Enforce direct-only and proficiency rules. If no mandatory skills exist, use desired skills instead. If neither exists, return no matches. At a zero minimum, people with no overlap must still be considered."],
  ["Reuse work without changing eligibility", "fingerprint.ts",
    "A SHA-256 fingerprint covers scoring inputs, skill relationships, policy, shortlist limit, relative candidate order, release timing, and pipeline engagements. It includes people below the cutoff. Equivalent RGS can share a computation within one run, unless engagement exclusions differ. Ordinary indexed jobs can reuse an unchanged persisted result if the stored count also agrees. Manual Re-Match always refreshes."],
  ["Distribute the work", "workers.ts",
    "One queue per API process orders jobs. Within a large compiled job, workers score batches of eight distinct requests, one outstanding batch per worker. The default is two workers, constrained by capacity and batch count. Under 100,000 distinct request–person pairs, the main process scores in batches. More workers consume more memory."],
  ["Rank and explain", "engine.ts",
    "Both paths apply the same availability, engagement, SOP, experience, grade, location and skill rules. Default weights: mandatory 45, desired 10, experience 15, grade 10, location 10, availability 10. Only applicable components contribute to the denominator. Rank by tier, score, mandatory coverage, primary direct hits, then availability status. Complete ties retain input order."],
  ["Count all eligible matches; retain the best N", "indexed.ts",
    "Increment the appropriate tier counter for every result allowed by policy, including those below the shortlist cutoff. Use binary insertion into the ordered shortlist and discard excess entries. Build final explanations only for retained candidates. A requirement is covered if at least one Exact, Strong or Partial fit exists. Counts are person–RGS pairs, not unique people."],
  ["Publish safely", "publish.ts",
    "Stage up to 256 MiB of live output. Use PostgreSQL batches of at most 500 RGS or 4 MiB inside one publication transaction. Check requirement versions, replace affected rankings and update counts together. Transient failures get up to four attempts. A failed publication rolls back; readers do not see a half-replaced shortlist."],
  ["Record a selected run", "rematches.ts",
    "The server checks the quarter, both imports and the requested publishing mode. Current pairs use live edits and pipeline information. For an older selection, restore both saved versions and apply the current pipeline, taxonomy and saved rules. Write history in groups of 50 RGS and expose results only after completion. Interrupted manual jobs are marked failed on restart, while eligible automatic import jobs are requeued."],
];

export default function MatchingV2() {
  const t = useHostTheme();
  const [threshold, setThreshold] = useState(50);
  return <Stack gap={18} style={{padding:18, maxWidth:920, margin:"0 auto"}}>
    <Stack gap={6}>
      <Text size="small" tone="secondary">RAMP · Matching V2 · 18 December 2026 · <Link href="https://github.com/saurabhdsh/ramp/commit/0a5ce19">0a5ce19</Link></Text>
      <H1>How RAMP reduces matching time</H1>
      <Text>5,160 open requirements × 14,428 active people = 74,448,480 possible pairs. The index checks skill coverage before invoking the full scoring function.</Text>
    </Stack>
    <Stack gap={5}>
      <H2 style={{color:t.accent.primary}}>99.49% fewer full scoring calls</H2>
      <Text>376,862 pairs reached full scoring. Of those, 330,801 met the configured rules, and 218,296 made a top-50 shortlist.</Text>
      <Text size="small" tone="secondary">Local synthetic CPU test, 18 Dec 2026. This is a reduction in scoring calls, not a percentage reduction in elapsed time. Skill lookups still occur.</Text>
    </Stack>
    <Stack gap={8}>
      <H2>Like-for-like CPU comparison · 120 RGS</H2>
      <Table headers={["Scorer","Calls","Elapsed (ms)"]} columnAlign={["left","right","right"]} rows={[
        ["Exhaustive","1,731,360","7,303.9"],["Indexed, including index build","8,781","75.1"],
      ]}/>
      <Text>97.2× faster in this sample. All four tier counts and the ordered top 50 agreed for each of the 120 RGS. The indexed run over all 5,160 RGS took 1.71 seconds of CPU benchmark wall time.</Text>
      <Text size="small" tone="secondary">Source: <Link href={source+"scripts/benchmarkMatching.ts"}>benchmarkMatching.ts</Link> · 18 Dec 2026 · seed 20260401, default policy, 256 specialties, no pipeline engagements. Excludes database I/O, worker overhead and data generation.</Text>
    </Stack>
    <Stack gap={8}>
      <H2>Local PostgreSQL runs · 5,160 RGS</H2>
      <Table headers={["Operation","Work performed","Elapsed (s)"]} columnAlign={["left","left","right"]} rows={[
        ["Full automatic run","Publish live results","5.24"],
        ["Unchanged automatic rerun","Validate and reuse","0.30"],
        ["One employee removed","51 rescored, 5,109 reused","0.44"],
        ["Manual live Re-Match","Refresh and archive 258,000 ranks","9.66"],
      ]}/>
      <Text size="small" tone="secondary">Source: local synthetic PostgreSQL tests, 18 Dec 2026. Separate fixture from the CPU benchmark. Single observations, not Azure timings. The manual time spans creation to completion; it includes history writes.</Text>
    </Stack>
    <Card>
      <CardHeader>Try the coverage gate · illustrative, not a live setting</CardHeader>
      <CardBody>
        <Stack gap={8}>
          <Text>Two mandatory skills: Java and SQL. A candidate receives full Java credit and no SQL credit. Their mandatory coverage is (1 + 0) ÷ 2 = 50%.</Text>
          <Row justify="space-between" wrap><Text>Minimum mandatory coverage</Text><Text weight="semibold">{threshold}%</Text></Row>
          <input type="range" min={0} max={100} step={1} value={threshold} onChange={e=>setThreshold(Number(e.target.value))} aria-label="Illustrative minimum mandatory coverage" style={{width:"100%",accentColor:t.accent.primary}}/>
          <Text weight="semibold">{threshold > 50 ? "Skip full scoring: coverage is below the threshold." : "Continue to full scoring: the candidate meets the minimum."}</Text>
          <Text tone="secondary" size="small">{threshold === 0 ? "At 0%, even a person holding neither skill must be evaluated." : "Equality passes. A candidate who passes can still be excluded by availability, the pipeline or another saved rule."}</Text>
        </Stack>
      </CardBody>
    </Card>
    <Stack gap={8}>
      <H2>Implementation walkthrough</H2>
      {stages.map(([title,file,body],i)=><CollapsibleSection key={title} title={`${i+1}. ${title}`} defaultOpen={i===0}>
        <Stack gap={5}><Text>{body}</Text><Text size="small"><Link href={source+"services/matching/"+file}>{file}</Link></Text></Stack>
      </CollapsibleSection>)}
    </Stack>
    <Divider/>
    <Stack gap={9}>
      <H2>Reading an Azure run</H2>
      <Text>In Matching Settings → Match History, compare queued, started and finished timestamps separately. Check both file versions, saved policy, RGS count, people, coverage and stored ranks. Only runs launched from Re-Match appear there.</Text>
      <Text>The API’s <Code>matching plan</Code> log shows total, reused, distinct and workerCount. The <Code>indexed matching complete</Code> log gives prepareMs, scoringAndStageMs, publishMs and evaluated. Input loading and queue wait are outside these three phase timings. A manual run should show zero reused RGS, but it can group equivalent requirements.</Text>
      <Text>Defaults: <Code>MATCH_ENGINE=indexed</Code>, <Code>MATCH_WORKERS=2</Code>, <Code>MATCH_TOP_N=50</Code>. Verify mode compares full rankings, counts and worker output before publication. Legacy mode affects the standard rematch path; the import-selection button invokes indexed matching directly.</Text>
      <Text tone="secondary">A broad skill taxonomy, low mandatory threshold, limited CPU, memory pressure or slow PostgreSQL writes can change the outcome substantially. The earlier two-hour report is not a controlled baseline for these local timings.</Text>
    </Stack>
  </Stack>;
}
