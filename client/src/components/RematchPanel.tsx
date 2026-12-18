import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { History, RefreshCw } from "lucide-react";
import { api, qs } from "../lib/api";
import type { Tier } from "../lib/types";
import { Button, Card, ErrorState, Field, Pager, Skeleton, TierBadge, inputClass, selectClass } from "./ui";

export type SopRules = {
  location: "flexible" | "same_country" | "same_city";
  grade: "flexible" | "within_bands" | "exact";
  gradeBands: 1 | 2;
  experience: "flexible" | "in_band" | "tolerance";
  experienceYears: number;
  mandatoryDirectOnly: boolean;
  minProficiency: number | null;
  pool: "standard" | "bench_releasing" | "bench_only";
};
export type MatchConfig = {
  weights: Record<string, number>; thresholds: { exact: number; strong: number; partial: number }; minMandatoryCoverage: number; gradeLadder: string[];
  releaseWindowDays: number; includeAllocated: boolean; includeStretch: boolean;
  sop: SopRules; sopDocument: { fileName: string } | null;
};

export function criteriaLines(sop: SopRules): string[] {
  const lines: string[] = [];
  if (sop.location === "same_city") lines.push("Only people in the same city as the RGS. A remote role stays open.");
  if (sop.location === "same_country") lines.push("Only people in the same country as the RGS. Another city in that country still counts.");
  if (sop.grade === "exact") lines.push("Grade must be the grade on the RGS.");
  if (sop.grade === "within_bands") lines.push(`Grade may be up to ${sop.gradeBands} band${sop.gradeBands > 1 ? "s" : ""} above or below the RGS.`);
  if (sop.experience === "in_band") lines.push("Experience must overlap the band on the RGS.");
  if (sop.experience === "tolerance") lines.push(`Experience may sit up to ${sop.experienceYears} year${sop.experienceYears === 1 ? "" : "s"} outside the band.`);
  if (sop.mandatoryDirectOnly) lines.push("A mandatory skill counts only when the person holds that skill or a narrower one.");
  if (sop.minProficiency) lines.push(`A skill counts only at proficiency E${sop.minProficiency} or above.`);
  if (sop.pool === "bench_only") lines.push("Only people on the bench.");
  if (sop.pool === "bench_releasing") lines.push("Bench and releasing people. Allocated people are left out.");
  if (!lines.length) lines.push("Standard matching. Scores apply, and nobody is removed by an extra rule.");
  return lines;
}

type ImportOption = {
  id: string; kind: "RGS" | "POOL"; fileName: string; sheetName: string | null; finishedAt: string;
  totalRows: number; inserted: number; updated: number;
  rows: number; current: boolean; source: "IMPORT" | "BACKFILL";
};
type Run = {
  id: string; status: "QUEUED" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED"; publish: boolean;
  createdAt: string; startedAt: string | null; finishedAt: string | null; actor: string;
  rgs: ImportOption; pool: ImportOption; done: number; total: number; people: number;
  exact: number; strong: number; partial: number; stretch: number; covered: number; stored: number; topN: number;
  error: string | null; config: MatchConfig;
};
type HistoryPage = {
  quarter: { id: string; label: string }; busy: boolean; imports: ImportOption[]; runs: Run[]; total: number;
};
type Result = {
  rgsId: string; title: string; counts: Record<Tier, number>;
  matches: {
    employeeId: string; name: string; rank: number; score: number; tier: Tier; mandatoryCoverage: number;
    matched: string[]; partial: string[]; gaps: string[]; flags: string[];
  }[];
};
type Selection = { rgsBatchId: string; poolBatchId: string; publish: boolean };

const endpoint = "/api/admin/rematches";
const isActive = (run: Run) => run.status === "QUEUED" || run.status === "RUNNING";
const time = (iso: string) => new Date(iso).toLocaleString();
const count = (n: number) => n.toLocaleString();
const percent = (n: number) => `${Math.round(n * 100)}%`;
const version = (file: ImportOption) => `${time(file.finishedAt)} · ${count(file.rows)} ${file.kind === "RGS" ? "open RGS" : "people"} · #${file.id.slice(-8)}`;
const fileName = (file: ImportOption) => `${file.fileName}${file.sheetName ? ` / ${file.sheetName}` : ""}`;

function elapsed(run: Run) {
  const end = run.finishedAt ? Date.parse(run.finishedAt) : Date.now();
  const seconds = Math.max(0, Math.floor((end - Date.parse(run.startedAt ?? run.createdAt)) / 1000));
  return seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function Retry({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div role="alert" className="space-y-2">
      <ErrorState error={error} />
      <Button size="sm" variant="ghost" onClick={retry}>Try again</Button>
    </div>
  );
}

export function RematchPanel({ unsaved, saving }: { unsaved: boolean; saving: boolean }) {
  const qc = useQueryClient();
  const [choosing, setChoosing] = useState(false);
  const [historyPage, setHistoryPage] = useState(0);
  // Keep watching the newest run even when history is closed or showing an older page.
  const latest = useQuery({
    queryKey: ["rematches", 1],
    queryFn: () => api<HistoryPage>(endpoint),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchInterval: ({ state: { data } }) => data?.busy || data?.runs.some(isActive) ? 2000 : false,
  });
  const data = latest.data;
  const active = data?.runs.find(isActive);
  const watching = useRef<string | undefined>();
  useEffect(() => {
    const previous = data?.runs.find((r) => r.id === watching.current);
    if (previous?.status === "COMPLETED" && previous.publish) {
      for (const key of ["dashboard", "requirements", "rgs", "matches", "pipeline"]) void qc.invalidateQueries({ queryKey: [key] });
    }
    watching.current = active?.id;
  }, [active?.id, data, qc]);

  const start = useMutation({
    mutationFn: (body: Selection) => api<Run>(endpoint, { method: "POST", body: JSON.stringify(body) }),
    onSuccess: (run) => {
      watching.current = run.id;
      qc.setQueryData<HistoryPage>(["rematches", 1], (old) => old && !old.runs.some((r) => r.id === run.id)
        ? { ...old, runs: [run, ...old.runs].slice(0, 10), total: old.total + 1 } : old);
      setChoosing(false);
      setHistoryPage(1);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ["rematches"] }),
  });

  const blocked = !data || !!latest.error || latest.isFetching || data.busy || !!active || saving || start.isPending;
  const last = data?.runs[0];
  return (
    <Card className="space-y-4 text-[12px] [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[15px] font-semibold">Match imports{data && ` · ${data.quarter.label}`}</h2>
          <p className="text-[var(--ink-muted)]">Run the saved matching rules on an RGS and talent pool pair.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" aria-expanded={!!historyPage} onClick={() => setHistoryPage(historyPage ? 0 : 1)}>
            <History size={15} aria-hidden /> Match History{data && ` (${count(data.total)})`}
          </Button>
          <Button
            aria-expanded={choosing}
            disabled={choosing ? start.isPending : blocked}
            onClick={async () => {
              start.reset();
              if (choosing) return setChoosing(false);
              // Select defaults from fresh data, not a cached catalog from before an import.
              const fresh = await latest.refetch();
              if (fresh.data && !fresh.error && !fresh.data.busy && !fresh.data.runs.some(isActive)) setChoosing(true);
            }}
          >
            <RefreshCw size={15} aria-hidden /> {choosing ? "Cancel" : "Re-Match"}
          </Button>
        </div>
      </div>
      {latest.error && <Retry error={latest.error} retry={latest.refetch} />}
      {latest.isLoading && <Skeleton className="h-5" />}
      <div role="status" className="empty:hidden">
        {data?.busy && <p>Import in progress. Re-Match will be available when it finishes.</p>}
        {active && (
          <div className="space-y-1 rounded-xl bg-[var(--accent-soft)] p-3 text-[#0058ae]">
            <p className="tabular font-medium">
              {active.status === "QUEUED" ? "Queued" : "Matching"} · {active.total ? `${count(active.done)} / ${count(active.total)} RGS` : "Preparing data"} · {elapsed(active)}
            </p>
            <progress className="block h-1.5 w-full" aria-label="RGS matched" value={active.total ? active.done : undefined} max={active.total || 1} />
          </div>
        )}
        {!active && last && (
          <p className={historyPage ? "sr-only" : ""}>Last run · {time(last.createdAt)} · {last.status} · {last.publish ? "Live" : "History only"}</p>
        )}
      </div>
      {choosing && data && (
        <ImportPicker key={data.quarter.id} imports={data.imports} unsaved={unsaved} disabled={blocked}
          pending={start.isPending} onConfirm={start.mutate} />
      )}
      {choosing && start.error && <ErrorState error={start.error} />}
      {!!historyPage && data && (
        <MatchHistory first={data} page={Math.min(historyPage, Math.ceil(data.total / 10) || 1)} onPage={setHistoryPage} />
      )}
    </Card>
  );
}

function ImportPicker({ imports, unsaved, disabled, pending, onConfirm }: {
  imports: ImportOption[]; unsaved: boolean; disabled: boolean; pending: boolean; onConfirm: (selection: Selection) => void;
}) {
  const [ids, setIds] = useState(() => ({ RGS: imports.find((i) => i.kind === "RGS")?.id, POOL: imports.find((i) => i.kind === "POOL")?.id }));
  const rgs = imports.find((i) => i.id === ids.RGS);
  const pool = imports.find((i) => i.id === ids.POOL);
  const publish = !!(rgs?.current && pool?.current);
  return (
    <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] p-4">
      <div className="grid gap-3 md:grid-cols-2">
        {(["RGS", "POOL"] as const).map((kind) => {
          const selected = kind === "RGS" ? rgs : pool;
          const options = imports.filter((i) => i.kind === kind);
          return (
            <div key={kind} className="min-w-0">
              <Field label={kind === "RGS" ? "RGS import" : "Talent pool import"}>
                <select className={selectClass} disabled={pending || !options.length} value={selected?.id ?? ""}
                  onChange={(e) => setIds({ ...ids, [kind]: e.target.value })}>
                  {!selected && <option value="">{options.length ? "Select an import…" : "No saved imports"}</option>}
                  {options.map((i) => (
                    <option key={i.id} value={i.id}>{i.current ? "Current" : "Historical"} · {fileName(i)} · {version(i)}</option>
                  ))}
                </select>
              </Field>
              {selected && (
                <p className="mt-1">{fileName(selected)}{selected.source === "BACKFILL" && " · Backfilled"}<br />{version(selected)}</p>
              )}
            </div>
          );
        })}
      </div>
      <p className="text-[var(--ink-muted)]">Only successful, complete imports with saved data are available. Older imports overwritten before data was saved cannot be selected.</p>
      {unsaved && <p role="alert" className="font-medium text-amber-800">You have unsaved changes. Re-Match uses the last saved policy and won’t save your edits.</p>}
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
        <p className="grow basis-72" aria-live="polite">
          {!rgs || !pool ? "Import both sheets for this quarter, then select one version of each."
            : publish ? <><strong>Update live matches.</strong> Both imports are current. This uses current edits and the current pipeline.</>
            : <><strong>History only.</strong> This uses both frozen imports and the current pipeline. Live matches won’t change.</>}
        </p>
        <Button disabled={disabled || !rgs || !pool} onClick={() => rgs && pool && onConfirm({ rgsBatchId: rgs.id, poolBatchId: pool.id, publish })}>
          {pending ? "Starting…" : publish ? "Confirm & update live matches" : "Confirm Re-Match"}
        </Button>
      </div>
    </div>
  );
}

function MatchHistory({ first, page, onPage }: { first: HistoryPage; page: number; onPage: (page: number) => void }) {
  const older = useQuery({
    queryKey: ["rematches", page, first.quarter.id],
    queryFn: () => api<HistoryPage>(`${endpoint}?page=${page}`),
    enabled: page > 1,
    placeholderData: undefined,
  });
  const data = page === 1 ? first : older.data;
  return (
    <div className="space-y-3 border-t border-[var(--line)] pt-4">
      <p className="text-[var(--ink-muted)]">Only runs started with Re-Match appear here. Coverage counts RGS with at least one Exact, Strong or Partial fit in the full pool.</p>
      {older.error && <Retry error={older.error} retry={older.refetch} />}
      {older.isLoading && <Skeleton className="h-24" />}
      {data?.total === 0 && <p>No Re-Match runs yet for {first.quarter.label}.</p>}
      {data?.runs.map((run) => <RunDetails key={run.id} run={run} />)}
      {first.total > 10 && <Pager page={page} pageSize={10} total={first.total} onPage={onPage} />}
    </div>
  );
}

function TierCounts({ counts }: { counts: Record<Tier, number> }) {
  return (
    <span className="tabular inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      Full pool
      {(["EXACT", "STRONG", "PARTIAL", "STRETCH"] as const).map((tier) => (
        <span key={tier} className="inline-flex items-center gap-1"><TierBadge tier={tier} /> {count(counts[tier])}</span>
      ))}
    </span>
  );
}

function RunDetails({ run }: { run: Run }) {
  const [open, setOpen] = useState(false);
  const completed = run.status === "COMPLETED";
  const cfg = run.config;
  const tone = completed ? "bg-emerald-50 text-emerald-700" : run.status === "FAILED" ? "bg-red-50 text-red-700" : "bg-[var(--bg-muted)]";
  return (
    <details className="rounded-xl border border-[var(--line)] p-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer">
        <span className={"chip mr-2 " + tone}>{run.status}</span>
        <strong>{time(run.createdAt)}</strong> · {run.actor} · {elapsed(run)} · {run.publish ? "Live" : "History only"}
        {completed ? (
          <span className="mt-2 block space-y-2">
            <span className="block">
              <strong>{count(run.covered)} / {count(run.total)}</strong> RGS covered {run.total > 0 && `(${percent(run.covered / run.total)})`} · {count(run.total - run.covered)} no fit · {count(run.people)} people
            </span>
            <TierCounts counts={{ EXACT: run.exact, STRONG: run.strong, PARTIAL: run.partial, STRETCH: run.stretch }} />
            <span className="block">Stored shortlist: {count(run.stored)} matches · top {run.topN} per RGS</span>
          </span>
        ) : <span className="mt-1 block">{count(run.done)} / {count(run.total)} RGS processed</span>}
        {run.error && <span className="block text-red-700">{run.error}</span>}
      </summary>
      {open && (
        <div className="mt-3 space-y-3 border-t border-[var(--line-soft)] pt-3">
          <p className="text-[var(--ink-muted)]">
            Run #{run.id.slice(-8)} · Queued {time(run.createdAt)}
            {run.startedAt && ` · Started ${time(run.startedAt)}`}
            {run.finishedAt && ` · Finished ${time(run.finishedAt)}`}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {[run.rgs, run.pool].map((i) => (
              <div key={i.id}>
                <strong>{i.kind === "RGS" ? "RGS" : "Talent pool"}</strong> · {fileName(i)}
                <p className="text-[var(--ink-muted)]">{version(i)}{i.source === "BACKFILL" && " · Backfilled"}</p>
                <p>{count(i.totalRows)} input rows · {count(i.inserted)} inserted · {count(i.updated)} updated</p>
              </div>
            ))}
          </div>
          <details className="space-y-1 rounded-lg bg-[var(--bg-raised)] p-3">
            <summary className="cursor-pointer font-medium">Saved rules at run time{cfg.sopDocument && ` · ${cfg.sopDocument.fileName}`}</summary>
            <p>Weights: {Object.entries(cfg.weights).map(([k, v]) => `${k} ${v}`).join(" · ")}</p>
            <p>Exact ≥ {cfg.thresholds.exact} · Strong ≥ {cfg.thresholds.strong} · Partial ≥ {cfg.thresholds.partial} · Mandatory coverage ≥ {percent(cfg.minMandatoryCoverage)}</p>
            <p>Release window: {cfg.releaseWindowDays} days · Allocated: {cfg.includeAllocated ? "included" : "excluded"} · Store stretch: {cfg.includeStretch ? "yes" : "no"}</p>
            <p>Grade ladder: {cfg.gradeLadder.join(" → ")}</p>
            <p>{criteriaLines(cfg.sop).join(" ")}</p>
          </details>
          {completed && <RunResults runId={run.id} />}
        </div>
      )}
    </details>
  );
}

function RunResults({ runId }: { runId: string }) {
  const [input, setInput] = useState("");
  const [{ page, search }, setFilters] = useState({ page: 1, search: "" });
  useEffect(() => {
    if (input.trim() === search) return;
    const timer = setTimeout(() => setFilters({ page: 1, search: input.trim() }), 250);
    return () => clearTimeout(timer);
  }, [input, search]);
  const results = useQuery({
    queryKey: ["rematch-results", runId, page, search],
    queryFn: ({ signal }) => api<{ total: number; rows: Result[] }>(`${endpoint}/${runId}/results?${qs({ page, search })}`, { signal }),
    placeholderData: undefined,
  });
  return (
    <div className="space-y-2">
      <Field label="Search results by RGS ID or title">
        <input type="search" maxLength={200} className={inputClass} value={input} onChange={(e) => setInput(e.target.value)} />
      </Field>
      {results.isLoading && <Skeleton className="h-20" />}
      {results.error && <Retry error={results.error} retry={results.refetch} />}
      {results.data && (
        <>
          {!results.data.total && <p>No RGS found for this search.</p>}
          <div className="divide-y divide-[var(--line-soft)]">
            {results.data.rows.map((row) => <RgsResult key={row.rgsId} row={row} />)}
          </div>
          <Pager page={page} pageSize={20} total={results.data.total} onPage={(page) => setFilters({ page, search })} />
        </>
      )}
    </div>
  );
}

function RgsResult({ row }: { row: Result }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="py-3" onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="cursor-pointer">
        <strong>{row.rgsId}</strong> · {row.title}
        {!row.counts.EXACT && !row.counts.STRONG && !row.counts.PARTIAL && <span className="chip ml-2 bg-amber-50 text-amber-800">No fit</span>}
        <span className="mt-1 flex flex-wrap items-center justify-between gap-2">
          <TierCounts counts={row.counts} />
          <span>{count(row.matches.length)} stored</span>
        </span>
      </summary>
      {!row.matches.length && <p className="mt-2 text-[var(--ink-muted)]">No stored matches for this RGS.</p>}
      {open && row.matches.map((m) => (
        <details key={m.employeeId} className="mt-2 space-y-1 rounded-lg bg-[var(--bg-raised)] p-3">
          <summary className="cursor-pointer">
            <strong>#{m.rank} {m.name}</strong> · {m.employeeId} · <TierBadge tier={m.tier} /> · Score {m.score} · Mandatory coverage {percent(m.mandatoryCoverage)}
          </summary>
          <p>Matched: {m.matched.join(", ") || "—"}</p>
          <p>Partial: {m.partial.join(", ") || "—"}</p>
          <p>Gaps: {m.gaps.join(", ") || "—"}</p>
          <p>Flags: {m.flags.join(" · ") || "—"}</p>
        </details>
      ))}
    </details>
  );
}
