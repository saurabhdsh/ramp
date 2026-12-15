import { useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FileSpreadsheet, Upload } from "lucide-react";
import { api, commitImportWithProgress, downloadFile, type ImportStreamProgress } from "../lib/api";
import { useAuth } from "../stores/auth";
import type { Tier } from "../lib/types";
import {
  Button, Card, EmptyState, ErrorState, MetricCard, PageHeader, PageLoading, PriorityBadge, ScoreBar, Skeleton, TierBadge, Toggle, inputClass, selectClass, td, th,
} from "../components/ui";

/* ── Allocation planner ───────────────────────────────────────────── */

type Plan = {
  assignments: {
    requirementId: string; rgsId: string; title: string; priority: string; openSlots: number; unfilled: number; reason?: string;
    picks: { profileId: string; employeeId: string; name: string; location: string | null; status: string; score: number; tier: Tier; contested: number }[];
  }[];
  summary: { requirements: number; slots: number; filled: number; exact: number; contested: number; avgScore: number; people: number };
};

type AppliedPlan = {
  appliedAt: string;
  appliedBy: { id: string; name: string; email: string };
  minTier: "EXACT" | "STRONG" | "PARTIAL" | null;
  created: number;
  skipped: number;
  picks: { requirementId: string; profileId: string; rgsId?: string; employeeId?: string; name?: string }[];
  resetAt?: string | null;
};

type AppliedStatus = {
  applied: AppliedPlan | null;
  activeShortlists: number;
  canReset: boolean;
};

function fmtWhen(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function AllocationPage() {
  const qc = useQueryClient();
  const [minTier, setMinTier] = useState<"EXACT" | "STRONG" | "PARTIAL">("STRONG");
  const [run, setRun] = useState(0);
  const plan = useQuery({ queryKey: ["plan", minTier, run], queryFn: () => api<Plan>(`/api/allocation/plan?minTier=${minTier}`), enabled: run > 0 });
  const applied = useQuery({ queryKey: ["allocation-applied"], queryFn: () => api<AppliedStatus>("/api/allocation/applied") });
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const apply = useMutation({
    mutationFn: () => {
      const picks = (plan.data?.assignments ?? []).flatMap((a) =>
        a.picks.filter((p) => !excluded.has(`${a.requirementId}:${p.profileId}`)).map((p) => ({ requirementId: a.requirementId, profileId: p.profileId, score: p.score })),
      );
      return api<{ created: number; skipped: number; applied: AppliedPlan }>("/api/allocation/apply", {
        method: "POST",
        body: JSON.stringify({ picks, minTier }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["allocation-applied"] });
      qc.invalidateQueries({ queryKey: ["pipeline"] });
      qc.invalidateQueries({ queryKey: ["requirements"] });
    },
  });
  const reset = useMutation({
    mutationFn: () => api<{ removed: number; reverted: number; applied: AppliedStatus }>("/api/allocation/reset", { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["allocation-applied"] });
      qc.invalidateQueries({ queryKey: ["pipeline"] });
      qc.invalidateQueries({ queryKey: ["requirements"] });
      qc.invalidateQueries({ queryKey: ["plan"] });
    },
  });
  const selectedCount = useMemo(
    () => (plan.data?.assignments ?? []).reduce((s, a) => s + a.picks.filter((p) => !excluded.has(`${a.requirementId}:${p.profileId}`)).length, 0),
    [plan.data, excluded],
  );
  const last = applied.data?.applied;
  const planApplied = Boolean(last && !last.resetAt);
  const canReset = Boolean(applied.data?.canReset);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Fulfilment"
        title="Allocation planner"
        subtitle="Each person is assigned once. Open seats on a P1 are filled before a P2, and an exact fit is chosen before a strong one. Uses the latest rematched shortlists (already scored against the full pool)."
        actions={
          <>
            <select className={selectClass + " w-52"} value={minTier} onChange={(e) => setMinTier(e.target.value as never)}>
              <option value="EXACT">Exact profiles only</option>
              <option value="STRONG">Exact + strong</option>
              <option value="PARTIAL">Exact + strong + partial</option>
            </select>
            <Button onClick={() => setRun((r) => r + 1)} disabled={plan.isFetching}>
              {plan.isFetching ? "Planning…" : "Run planner"}
            </Button>
          </>
        }
      />

      <Card title="Last applied plan">
        {applied.isLoading ? (
          <Skeleton className="h-16" />
        ) : planApplied && last ? (
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-1 text-[13px]">
              <div>
                Applied on <span className="font-semibold">{fmtWhen(last.appliedAt)}</span>
                {last.appliedBy?.name ? (
                  <>
                    {" "}
                    by <span className="font-semibold">{last.appliedBy.name}</span>
                  </>
                ) : null}
              </div>
              <div className="text-[var(--ink-muted)]">
                {last.created} people shortlisted
                {last.skipped ? ` · ${last.skipped} skipped` : ""}
                {last.minTier ? ` · minimum tier ${last.minTier === "EXACT" ? "Exact" : last.minTier === "STRONG" ? "Exact + strong" : "Exact + strong + partial"}` : ""}
                {applied.data?.activeShortlists != null ? ` · ${applied.data.activeShortlists} still shortlisted from this plan` : ""}
              </div>
              {last.picks.length > 0 && (
                <div className="pt-1 text-[12px] text-[var(--ink-muted)]">
                  Sample:{" "}
                  {last.picks
                    .slice(0, 5)
                    .map((p) => `${p.name ?? p.employeeId ?? "person"} → RGS ${p.rgsId ?? p.requirementId.slice(0, 8)}`)
                    .join("; ")}
                  {last.picks.length > 5 ? ` · +${last.picks.length - 5} more` : ""}
                </div>
              )}
            </div>
            <Button
              variant="ghost"
              disabled={!canReset || reset.isPending}
              onClick={() => {
                if (!confirm("Reset the applied allocation plan? This removes planner shortlists that are still at Shortlisted. People already Proposed / Interview / Selected stay.")) return;
                reset.mutate();
              }}
            >
              {reset.isPending ? "Resetting…" : "Reset plan"}
            </Button>
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3 text-[13px]">
            <div className="text-[var(--ink-muted)]">
              {last?.resetAt
                ? `Last plan was reset on ${fmtWhen(last.resetAt)}.${applied.data?.activeShortlists ? ` ${applied.data.activeShortlists} planner shortlists are still active.` : ""}`
                : applied.data?.activeShortlists
                  ? `${applied.data.activeShortlists} shortlists from Allocation planner are still active (applied before history was saved).`
                  : "No allocation plan is currently applied."}
            </div>
            {canReset && (
              <Button
                variant="ghost"
                disabled={reset.isPending}
                onClick={() => {
                  if (!confirm("Reset planner shortlists that are still at Shortlisted?")) return;
                  reset.mutate();
                }}
              >
                {reset.isPending ? "Resetting…" : "Reset plan"}
              </Button>
            )}
          </div>
        )}
        {reset.data && (
          <div className="mt-3 text-[12px] text-emerald-700">
            Reset done — removed {reset.data.removed} shortlists
            {reset.data.reverted ? `, reopened ${reset.data.reverted} RGS` : ""}.
          </div>
        )}
      </Card>

      {!run && (
        <EmptyState
          title="Plan the whole open portfolio in one pass"
          body="Run the planner to propose one profile per open position across every active RGS from the latest rematch. Nothing changes until you apply the plan. If fits look stale, rematch from Imports or Matching settings first."
        />
      )}
      {plan.error && <ErrorState error={plan.error} />}
      {plan.data && (
        <>
          <div className="grid gap-4 md:grid-cols-3 xl:grid-cols-6">
            <MetricCard label="RGS planned" value={plan.data.summary.requirements} />
            <MetricCard label="Open slots" value={plan.data.summary.slots} />
            <MetricCard label="Filled by plan" value={plan.data.summary.filled} tone={plan.data.summary.filled >= plan.data.summary.slots ? "good" : "warn"} />
            <MetricCard label="Exact picks" value={plan.data.summary.exact} tone="good" />
            <MetricCard label="Contested picks" value={plan.data.summary.contested} hint="person fitted 2+ RGS" />
            <MetricCard label="Average fit" value={plan.data.summary.avgScore} hint={`of ${plan.data.summary.people} in the pool`} />
          </div>
          <div className="flex items-center justify-between rounded-2xl border border-[var(--line)] bg-[var(--bg-raised)] px-4 py-3">
            <div className="text-[13px]">
                {apply.data ? (
                <span className="text-emerald-700">
                  {apply.data.created} people shortlisted{apply.data.skipped ? `, ${apply.data.skipped} already in a pipeline` : ""}. Applied {fmtWhen(apply.data.applied?.appliedAt)}.
                </span>
              ) : (
                <>
                  <span className="font-semibold">{selectedCount}</span> picks selected. Applying shortlists each person on one RGS. People already in a pipeline are left as they are.
                </>
              )}
            </div>
            <Button onClick={() => apply.mutate()} disabled={apply.isPending || !selectedCount || Boolean(apply.data)}>
              {apply.isPending ? "Applying…" : "Apply plan"}
            </Button>
          </div>
          <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
            <table className="w-full">
              <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
                <tr>
                  <th className={th}>RGS</th>
                  <th className={th}>Slots</th>
                  <th className={th}>Planned profiles</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-soft)]">
                {plan.data.assignments.map((a) => (
                  <tr key={a.requirementId}>
                    <td className={td + " w-[34%]"}>
                      <div className="flex items-center gap-2">
                        <PriorityBadge priority={a.priority} />
                        <Link className="font-mono font-semibold text-[var(--accent)]" to={`/requirements/${a.requirementId}`}>
                          {a.rgsId}
                        </Link>
                      </div>
                      <div className="mt-0.5">{a.title}</div>
                    </td>
                    <td className={td + " tabular"}>
                      {a.picks.length}/{a.openSlots}
                      {a.unfilled > 0 && <div className="mt-1 max-w-[180px] text-[11px] text-amber-700">{a.reason}</div>}
                    </td>
                    <td className={td}>
                      <div className="space-y-1.5">
                        {a.picks.map((p) => {
                          const key = `${a.requirementId}:${p.profileId}`;
                          return (
                            <div key={key} className="flex items-center gap-3">
                              <Toggle
                                checked={!excluded.has(key)}
                                onChange={(v) =>
                                  setExcluded((s) => {
                                    const n = new Set(s);
                                    v ? n.delete(key) : n.add(key);
                                    return n;
                                  })
                                }
                                label=""
                              />
                              <Link to={`/profiles/${p.profileId}`} className="w-56 truncate font-medium hover:text-[var(--accent)]">
                                {p.name} <span className="font-mono text-[11px] text-[var(--ink-muted)]">{p.employeeId}</span>
                                {p.location && <span className="block truncate text-[11px] font-normal text-[var(--ink-muted)]">{p.location}</span>}
                              </Link>
                              <ScoreBar score={p.score} tier={p.tier} width={60} />
                              <TierBadge tier={p.tier} />
                              {p.status !== "BENCH" && (
                                <span className="chip bg-[var(--bg-muted)] text-[var(--ink-muted)]">
                                  {p.status === "RELEASING" ? "Releasing" : p.status === "ALLOCATED" ? "Rolls off in window" : p.status}
                                </span>
                              )}
                              {p.contested > 1 && <span className="chip bg-[var(--bg-muted)] text-[var(--ink-muted)]">fits {p.contested} RGS</span>}
                            </div>
                          );
                        })}
                        {!a.picks.length && <span className="text-[12px] text-[var(--ink-faint)]">—</span>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}

/* ── Skill demand & supply ─────────────────────────────────────────── */

type Insights = {
  openSeats: number;
  rows: { skillId: string; name: string; category: string; demand: number; wanted: number; rgs: number; supply: number; allocated: number; gap: number }[];
  upskill: { skill: string; gap: number; feeders: { name: string; weight: number; bench: number }[] }[];
};

export function InsightsPage() {
  const [qtext, setQtext] = useState("");
  const q = useQuery({ queryKey: ["insights"], queryFn: () => api<Insights>("/api/skills/insights") });
  if (q.isPending && !q.data) return <PageLoading label="Loading skill demand & supply…" />;
  if (q.error) return <ErrorState error={q.error} />;
  const d = q.data!;
  const demanded = d.rows.filter((r) => r.demand > 0);
  const shortages = demanded.filter((r) => r.gap > 0);
  const widest = shortages[0];
  const needle = qtext.trim().toLowerCase();
  const table = needle ? d.rows.filter((r) => r.name.toLowerCase().includes(needle) || r.category.toLowerCase().includes(needle)) : d.rows;
  const chart = [...demanded].sort((a, b) => b.demand - a.demand || b.supply - a.supply).slice(0, 12);
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Skill demand & supply"
        subtitle="Mandatory skills on open RGS, against people who are available or releasing. Each open RGS is counted once under a skill. The bars are RGS, not a headcount from the sheet."
      />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Open RGS" value={d.openSeats} hint="One count per row on the open RGS sheet" />
        <MetricCard label="Skills on open RGS" value={demanded.length} hint="Mandatory skills" />
        <MetricCard label="Short of people" value={shortages.length} tone={shortages.length ? "warn" : "good"} hint="Available people are fewer than the open RGS asking" />
        <MetricCard label="Widest gap" value={widest ? widest.gap : 0} tone={widest ? "bad" : "good"} hint={widest ? `${widest.name} · more open RGS than available people` : "Available people cover every skill"} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1.3fr_1fr]">
        <Card title="Demand vs supply">
          <p className="mb-3 text-[12px] text-[var(--ink-muted)]">Black is open RGS asking for the skill. Blue is available or releasing people who hold it at the asked level or above. The twelve skills with the most open RGS are shown.</p>
          <div className="h-[420px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ bottom: 64, left: 0, right: 8 }} barGap={2} barCategoryGap="20%">
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11, fill: "#1d1d1f" }} angle={-35} textAnchor="end" interval={0} />
                <YAxis tick={{ fontSize: 11, fill: "#86868b" }} allowDecimals={false} />
                <Tooltip contentStyle={{ borderRadius: 12, border: "1px solid #e8e8ed", fontSize: 12 }} />
                <Legend verticalAlign="top" wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="demand" name="Open RGS" fill="#1d1d1f" radius={[4, 4, 0, 0]} />
                <Bar dataKey="supply" name="Available people" fill="#0071e3" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
        <Card title="Upskilling levers for shortages">
          {d.upskill.length ? (
            <ul className="space-y-3">
              {d.upskill.map((u) => (
                <li key={u.skill} className="rounded-xl border border-[var(--line)] p-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[13px] font-semibold">{u.skill}</span>
                    <span className="chip bg-red-50 text-red-600">short by {u.gap}</span>
                  </div>
                  <div className="mt-1.5 text-[12px] text-[var(--ink-muted)]">
                    {u.feeders.length
                      ? u.feeders.map((f) => `${f.bench} on bench with ${f.name} (${Math.round(f.weight * 100)}% transferable)`).join(" · ")
                      : "No adjacent skill on bench — external hiring candidate."}
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-[var(--ink-muted)]">No shortages — supply covers every demanded skill.</p>
          )}
        </Card>
      </div>
      <input className={inputClass + " w-full max-w-md"} placeholder="Search a skill or category…" value={qtext} onChange={(e) => setQtext(e.target.value)} />
      <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
        <table className="w-full">
          <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
            <tr>
              <th className={th}>Skill</th>
              <th className={th}>Category</th>
              <th className={th}>Open RGS</th>
              <th className={th}>Also listed</th>
              <th className={th}>Available</th>
              <th className={th}>Allocated</th>
              <th className={th}>Gap</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--line-soft)]">
            {table.map((r) => (
              <tr key={r.skillId} className="table-row">
                <td className={td + " font-medium"}>
                  <Link to={`/profiles?skill=${encodeURIComponent(r.name)}`} className="hover:text-[var(--accent)]">
                    {r.name}
                  </Link>
                </td>
                <td className={td + " text-[var(--ink-muted)]"}>{r.category}</td>
                <td className={td + " tabular"}>{r.rgs}</td>
                <td className={td + " tabular text-[var(--ink-muted)]"}>{r.wanted || "—"}</td>
                <td className={td + " tabular"}>{r.supply}</td>
                <td className={td + " tabular text-[var(--ink-muted)]"}>{r.allocated}</td>
                <td className={td + " tabular font-semibold"} style={{ color: r.gap > 0 ? "#dc2626" : "var(--exact)" }}>
                  {r.gap > 0 ? `−${r.gap}` : `+${-r.gap}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/* ── Imports ───────────────────────────────────────────────────────── */

type Preview = {
  kind: "RGS" | "POOL"; sheetName: string; sheetNames: string[]; headerRow: number; headers: string[]; totalRows: number;
  skippedEmptyRows?: number;
  skippedClosedRows?: number;
  sheetHint?: string | null;
  sample: (string | number | boolean | null)[][]; fields: { field: string; label: string; required: boolean }[];
  mapping: Record<string, number | null>; missingRequired: string[]; unknownSkills: { token: string; count: number }[];
};
type ImportResult = {
  batch: {
    id: string;
    status: string;
    totalRows: number;
    inserted: number;
    updated: number;
    failed: number;
    newSkills: number;
    errors: { row: number; key?: string; message: string }[] | null;
    intelligenceSummary?: {
      employeesProcessed?: number;
      primaryCompetencyRecords?: number;
      secondaryCompetencyRecords?: number;
      uniqueNormalizedCompetencies?: number;
      competencyRecordsWithProficiency?: number;
      malformedCompetencyRecords?: number;
      employeeTotalExperienceUnavailable?: number;
      rgsProcessed?: number;
      competencyRequirementsExtracted?: number;
      proficiencyRequirementsExtracted?: number;
      totalExperienceRangesExtracted?: number;
      requirementsRequiringVerification?: number;
      columnWarnings?: string[];
    } | null;
  };
  deactivated: number;
  closed: number;
  rematch: { requirements: number; matches: number; ms: number } | null;
  matchingDeferred?: boolean;
};
type Batch = { id: string; kind: string; fileName: string; sheetName: string | null; status: string; totalRows: number; inserted: number; updated: number; failed: number; newSkills: number; createdAt: string; createdBy: { name: string } | null; quarter?: { label: string } | null };
type QuarterBook = {
  id: string;
  label: string;
  range: string;
  openRgs: number;
  people: number;
  rgsImport: { fileName: string; createdAt: string } | null;
  poolImport: { fileName: string; createdAt: string } | null;
};
type QuarterList = { selectedId: string; quarters: QuarterBook[] };

type MatchingProgress = {
  batchId: string;
  status: "none" | "running" | "done" | "failed" | "queued";
  done: number;
  total: number;
  poolSize: number;
  matches: number | null;
  ms: number | null;
  error: string | null;
};

/** Live “Matched X of Y RGS” while background rematch runs after Talent Pool / large imports. */
function BackgroundMatchingProgress({
  batchId,
  deactivated = 0,
  closed = 0,
  useActiveEndpoint = false,
}: {
  batchId?: string;
  deactivated?: number;
  closed?: number;
  /** After refresh, poll the active-quarter matching job instead of a remembered batch id. */
  useActiveEndpoint?: boolean;
}) {
  const qc = useQueryClient();
  const progress = useQuery({
    queryKey: useActiveEndpoint ? ["import-matching", "active"] : ["import-matching", batchId],
    queryFn: () =>
      useActiveEndpoint
        ? api<MatchingProgress | { status: "none" }>("/api/imports/matching/active")
        : api<MatchingProgress>(`/api/imports/${batchId}/matching`),
    enabled: useActiveEndpoint || Boolean(batchId),
    refetchInterval: (q) => {
      const s = q.state.data && "status" in q.state.data ? q.state.data.status : undefined;
      return s === "running" || s === "queued" ? 2000 : false;
    },
  });

  const raw = progress.data;
  if (!raw || raw.status === "none") return null;
  const data = raw as MatchingProgress;
  const done = data.done ?? 0;
  const total = data.total ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : data.status === "done" ? 100 : 8;
  const running = data.status === "running" || data.status === "queued";

  if (data.status === "done") {
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-[12px] text-emerald-800">
        <div className="font-semibold">Matching complete</div>
        <div className="mt-1">
          Matched <span className="tabular font-semibold">{(data.done || total).toLocaleString()}</span>
          {total ? <> of <span className="tabular font-semibold">{total.toLocaleString()}</span></> : null} open RGS
          {data.poolSize ? <> against <span className="tabular font-semibold">{data.poolSize.toLocaleString()}</span> people</> : null}
          {data.matches != null ? <> · {data.matches.toLocaleString()} ranked match rows</> : null}
          {data.ms != null ? <> · {(data.ms / 1000).toFixed(0)}s</> : null}.
          Exact / Strong / Partial counts are ready on Command center and Requirements.
        </div>
        {(deactivated > 0 || closed > 0) && (
          <div className="mt-1 text-emerald-700/80">
            {deactivated ? `${deactivated} people left the pool (not in file). ` : ""}
            {closed ? `${closed} RGS closed (not in file).` : ""}
          </div>
        )}
        <button
          type="button"
          className="mt-2 text-[12px] font-medium text-[var(--accent)] hover:underline"
          onClick={() => {
            void qc.invalidateQueries({ queryKey: ["dashboard"] });
            void qc.invalidateQueries({ queryKey: ["requirements"] });
          }}
        >
          Refresh coverage numbers
        </button>
      </div>
    );
  }

  if (data.status === "failed") {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-[12px] text-red-800">
        Sheet was saved, but background matching failed{data.error ? `: ${data.error}` : "."} Re-import the pool or rematch from Matching settings.
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-[#c3daf8] bg-[#f3f8fe] px-3 py-3 text-[12px] text-[#0058ae]">
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-semibold">Matching in background</span>
        <span className="tabular shrink-0 font-medium text-[#0058ae]/80">
          {total > 0 ? `${done.toLocaleString()} / ${total.toLocaleString()} RGS` : "Starting…"}
        </span>
      </div>
      <div className="mt-1 text-[#0058ae]/90">
        {running
          ? total > 0
            ? `Matched ${done.toLocaleString()} of ${total.toLocaleString()} open RGS${data.poolSize ? ` against ${data.poolSize.toLocaleString()} people` : ""}. Exact / Strong / Partial counts update as this finishes.`
            : "Sheet saved — starting match against the talent pool…"
          : null}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/80">
        <div className="h-full rounded-full bg-[#0071e3] transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
      </div>
      {(deactivated > 0 || closed > 0) && (
        <div className="mt-2 text-[11px] text-[#0058ae]/75">
          {deactivated ? `${deactivated} people left the pool (not in file). ` : ""}
          {closed ? `${closed} RGS closed (not in file).` : ""}
        </div>
      )}
    </div>
  );
}

function ImportWizard({ kind, quarterId, quarterLabel, onDone }: { kind: "RGS" | "POOL"; quarterId: string; quarterLabel: string; onDone: () => void }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [mapping, setMapping] = useState<Record<string, number | null>>({});
  const [sheet, setSheet] = useState<string | undefined>();
  const [result, setResult] = useState<ImportResult | null>(null);
  const [progress, setProgress] = useState<ImportStreamProgress | null>(null);

  const doPreview = useMutation({
    mutationFn: async (args: { f: File; sheetName?: string }) => {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", args.f);
      if (args.sheetName) fd.append("sheetName", args.sheetName);
      return api<Preview>("/api/imports/preview", { method: "POST", body: fd });
    },
    onSuccess: (p) => {
      setPreview(p);
      setMapping(p.mapping);
      setSheet(p.sheetName);
      setResult(null);
      setProgress(null);
    },
  });
  const commit = useMutation({
    mutationFn: async () => {
      const fd = new FormData();
      fd.append("kind", kind);
      fd.append("file", file!);
      fd.append("mapping", JSON.stringify(mapping));
      if (sheet) fd.append("sheetName", sheet);
      if (quarterId) fd.append("quarterId", quarterId);
      fd.append("replaceMode", "true");
      setProgress({
        phase: "reading",
        done: 0,
        total: preview?.totalRows ?? 0,
        inserted: 0,
        updated: 0,
        failed: 0,
        message: "Starting import…",
      });
      return commitImportWithProgress<ImportResult>(fd, setProgress);
    },
    onSuccess: (r) => {
      setProgress(null);
      setResult(r);
      onDone();
    },
    onError: () => {
      setProgress(null);
    },
  });
  const pick = (f: File | undefined) => {
    if (!f) return;
    setFile(f);
    doPreview.mutate({ f });
  };
  const missing = preview?.fields.filter((f) => f.required && (mapping[f.field] === null || mapping[f.field] === undefined)) ?? [];
  const title = kind === "RGS" ? "RGS sheet (open requirements)" : "Talent pool sheet (bench / releasing / allocated)";

  return (
    <Card
      title={
        <span className="flex items-center gap-2">
          <FileSpreadsheet size={15} /> {title}
        </span>
      }
      actions={
        <button className="text-[12px] text-[var(--accent)]" onClick={() => downloadFile(`/api/imports/template/${kind}`, `RAMP_${kind}_template.xlsx`)}>
          Template
        </button>
      }
    >
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files[0]);
        }}
        onClick={() => fileRef.current?.click()}
        className="flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed border-[var(--line)] bg-[var(--bg-raised)] px-4 py-8 text-center hover:border-[var(--accent)]"
      >
        <Upload size={18} className="text-[var(--ink-muted)]" />
        <div className="mt-2 text-[13px] font-medium">{file ? file.name : "Drop .xlsx or .csv here, or click to choose"}</div>
        <div className="mt-1 text-[11px] text-[var(--ink-muted)]">
          This file becomes the {kind === "RGS" ? "open RGS book" : "talent pool"} for {quarterLabel || "the selected quarter"} only. Other quarters stay as they are. Rows already in this quarter are updated by {kind === "RGS" ? "RGS ID" : "employee ID"}. {kind === "RGS" ? "Open RGS in this quarter that are not in the file are closed." : "People in this quarter who are not in the file drop out of this quarter's pool."}
        </div>
        <input ref={fileRef} type="file" accept=".xlsx,.xlsm,.csv" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      {doPreview.isPending && <div className="mt-3 text-[12px] text-[var(--ink-muted)]">Reading workbook…</div>}
      {doPreview.error && <div className="mt-3"><ErrorState error={doPreview.error} /></div>}

      {preview && !result && (
        <div className="rise mt-4 space-y-4">
          <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--ink-muted)]">
            <span>
              Sheet
              <select
                className="ml-2 rounded-md border border-[var(--line)] px-2 py-1 text-[12px] text-[var(--ink)]"
                value={sheet}
                onChange={(e) => {
                  setSheet(e.target.value);
                  doPreview.mutate({ f: file!, sheetName: e.target.value });
                }}
              >
                {preview.sheetNames.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </span>
            <span>Header row {preview.headerRow}</span>
            <span className="font-semibold text-[var(--ink)]">
              {preview.totalRows.toLocaleString()} {kind === "RGS" ? "open requirements" : "people"} will import
            </span>
            {(preview.skippedClosedRows ?? 0) > 0 && (
              <span>{preview.skippedClosedRows!.toLocaleString()} closed / fulfilled ignored</span>
            )}
            {(preview.skippedEmptyRows ?? 0) > 0 && (
              <span>{preview.skippedEmptyRows!.toLocaleString()} blank / no-ID ignored</span>
            )}
          </div>
          {preview.sheetHint && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-[12px] text-amber-900">
              {preview.sheetHint} Use the Sheet dropdown above to switch.
            </div>
          )}
          {(kind === "RGS" || kind === "POOL") && (
            <div className="grid gap-3 md:grid-cols-3">
              {(kind === "RGS"
                ? ([
                    ["primarySkill", "Primary Competency Proficiency Details"],
                    ["mandatorySkills", "Microskill Proficiency Dtls"],
                    ["desiredSkills", "Secondary Competency"],
                  ] as const)
                : ([
                    ["primarySkill", "Primary Competency"],
                    ["secondarySkills", "Secondary Competency"],
                    ["certifications", "Assessed & Trained"],
                  ] as const)
              ).map(([field, column]) => {
                const f = preview.fields.find((x) => x.field === field);
                if (!f) return null;
                const selected = mapping[field];
                const header = selected === null || selected === undefined ? "" : preview.headers[selected] ?? "";
                return (
                  <div key={field} className="rounded-xl border border-[var(--line)] bg-white p-3">
                    <div className="text-[13px] font-semibold">{f.label}</div>
                    <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{column}</div>
                    <select
                      className={`mt-2 w-full rounded-md border px-2 py-1 text-[12px] ${selected === null || selected === undefined ? "border-[var(--line)] text-[var(--ink-faint)]" : "border-[#c3daf8] bg-[#f3f8fe]"}`}
                      value={selected ?? ""}
                      onChange={(e) => setMapping({ ...mapping, [field]: e.target.value === "" ? null : Number(e.target.value) })}
                    >
                      <option value="">— not in sheet —</option>
                      {preview.headers.map((h, i) => (
                        <option key={i} value={i}>
                          {h}
                        </option>
                      ))}
                    </select>
                    <div className={`mt-2 text-[11px] ${header === column ? "font-medium text-emerald-700" : "text-[var(--ink-faint)]"}`}>
                      {header ? (header === column ? "Mapped" : `Using “${header}”`) : "Not mapped"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          <div>
            <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Column mapping</div>
            <div className="grid gap-2 md:grid-cols-2">
              {preview.fields.filter((f) => {
                const lifted = kind === "RGS" ? ["primarySkill", "mandatorySkills", "desiredSkills"] : kind === "POOL" ? ["primarySkill", "secondarySkills", "certifications"] : [];
                return !lifted.includes(f.field);
              }).map((f) => (
                <label key={f.field} className="flex items-center gap-2 text-[12px]">
                  <span className="w-36 shrink-0">
                    {f.label}
                    {f.required && <span className="text-red-500"> *</span>}
                  </span>
                  <select
                    className={`w-full rounded-md border px-2 py-1 text-[12px] ${mapping[f.field] === null ? "border-[var(--line)] text-[var(--ink-faint)]" : "border-[#c3daf8] bg-[#f3f8fe]"}`}
                    value={mapping[f.field] ?? ""}
                    onChange={(e) => setMapping({ ...mapping, [f.field]: e.target.value === "" ? null : Number(e.target.value) })}
                  >
                    <option value="">— not in sheet —</option>
                    {preview.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </div>
          <div className="overflow-x-auto rounded-xl border border-[var(--line)]">
            <table className="w-full text-[11px]">
              <thead className="bg-[var(--bg-raised)]">
                <tr>
                  {preview.headers.map((h, i) => (
                    <th key={i} className="whitespace-nowrap px-2 py-1.5 text-left font-semibold text-[var(--ink-muted)]">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {preview.sample.slice(0, 4).map((r, i) => (
                  <tr key={i} className="border-t border-[var(--line-soft)]">
                    {preview.headers.map((_, j) => (
                      <td key={j} className="max-w-[200px] truncate whitespace-nowrap px-2 py-1.5">
                        {String(r[j] ?? "")}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {preview.unknownSkills.length > 0 && (
            <div className="rounded-xl bg-amber-50 p-3 text-[12px] text-amber-800">
              <span className="font-semibold">New skills not in the taxonomy</span> — they will be created and flagged for review:{" "}
              {preview.unknownSkills.slice(0, 15).map((u) => `${u.token} (${u.count})`).join(", ")}
            </div>
          )}
          {missing.length > 0 && <div className="text-[12px] text-red-600">Map the required column(s): {missing.map((m) => m.label).join(", ")}</div>}
          <div className="flex gap-2">
            <Button onClick={() => commit.mutate()} disabled={commit.isPending || missing.length > 0}>
              {commit.isPending
                ? "Importing & patching…"
                : `Import ${preview.totalRows.toLocaleString()} ${kind === "RGS" ? "requirements" : "people"}`}
            </Button>
            <Button
              variant="ghost"
              disabled={commit.isPending}
              onClick={() => {
                setPreview(null);
                setFile(null);
                setProgress(null);
              }}
            >
              Cancel
            </Button>
          </div>
          {commit.isPending && progress && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] px-3 py-3">
              <div className="flex items-baseline justify-between gap-3 text-[12px] text-[var(--ink-muted)]">
                <span>{progress.message || "Importing…"}</span>
                <span className="tabular shrink-0 font-medium text-[var(--ink-faint)]">
                  {progress.total > 0 ? `${progress.done.toLocaleString()} / ${progress.total.toLocaleString()}` : progress.phase === "matching" ? "—" : "…"}
                </span>
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-[var(--line-soft)]">
                <div
                  className="h-full rounded-full bg-[var(--ink-faint)] transition-[width] duration-300 ease-out"
                  style={{
                    width: `${
                      progress.total > 0
                        ? Math.min(100, Math.round((progress.done / progress.total) * 100))
                        : progress.message.includes("skipped")
                          ? 100
                          : progress.phase === "reading"
                            ? 8
                            : 35
                    }%`,
                  }}
                />
              </div>
              {progress.phase === "importing" && (progress.inserted > 0 || progress.updated > 0 || progress.failed > 0) && (
                <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-[var(--ink-faint)]">
                  <span>New {progress.inserted.toLocaleString()}</span>
                  <span>Updated {progress.updated.toLocaleString()}</span>
                  {progress.failed > 0 && <span>Failed {progress.failed.toLocaleString()}</span>}
                </div>
              )}
            </div>
          )}
          {commit.error && <ErrorState error={commit.error} />}
        </div>
      )}

      {result && (
        <div className="rise mt-4 space-y-3">
          <div className="grid grid-cols-4 gap-2">
            {[
              ["Inserted", result.batch.inserted],
              ["Updated", result.batch.updated],
              ["Failed", result.batch.failed],
              ["New skills", result.batch.newSkills],
            ].map(([k, v]) => (
              <div key={k} className="rounded-xl bg-[var(--bg-muted)] p-3">
                <div className="text-[11px] text-[var(--ink-muted)]">{k}</div>
                <div className="tabular text-xl font-semibold">{v}</div>
              </div>
            ))}
          </div>
          {result.matchingDeferred && (
            <BackgroundMatchingProgress
              batchId={result.batch.id}
              deactivated={result.deactivated}
              closed={result.closed}
            />
          )}
          {result.rematch && !result.matchingDeferred && (
            <div className="text-[12px] text-emerald-700">
              Re-matched {result.rematch.requirements} active RGS → {result.rematch.matches} ranked matches in {result.rematch.ms} ms.
              {result.closed ? ` ${result.closed} RGS were not in this file and are no longer counted as open.` : ""}
              {result.deactivated ? ` ${result.deactivated} people were not in this file and are no longer in the pool.` : ""}
            </div>
          )}
          {result.batch.intelligenceSummary && (
            <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] p-4 text-[12px] text-[var(--ink)]">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Competency intelligence</div>
              {kind === "POOL" ? (
                <ul className="grid gap-1 sm:grid-cols-2">
                  <li>Employees processed: {(result.batch.intelligenceSummary.employeesProcessed ?? 0).toLocaleString()}</li>
                  <li>Primary competency records: {(result.batch.intelligenceSummary.primaryCompetencyRecords ?? 0).toLocaleString()}</li>
                  <li>Secondary competency records: {(result.batch.intelligenceSummary.secondaryCompetencyRecords ?? 0).toLocaleString()}</li>
                  <li>Unique normalized competencies: {(result.batch.intelligenceSummary.uniqueNormalizedCompetencies ?? 0).toLocaleString()}</li>
                  <li>With proficiency: {(result.batch.intelligenceSummary.competencyRecordsWithProficiency ?? 0).toLocaleString()}</li>
                  <li>Malformed competency records: {(result.batch.intelligenceSummary.malformedCompetencyRecords ?? 0).toLocaleString()}</li>
                  <li>Total experience unavailable: {(result.batch.intelligenceSummary.employeeTotalExperienceUnavailable ?? 0).toLocaleString()}</li>
                </ul>
              ) : (
                <ul className="grid gap-1 sm:grid-cols-2">
                  <li>RGS processed: {(result.batch.intelligenceSummary.rgsProcessed ?? 0).toLocaleString()}</li>
                  <li>Competency requirements: {(result.batch.intelligenceSummary.competencyRequirementsExtracted ?? 0).toLocaleString()}</li>
                  <li>Proficiency requirements: {(result.batch.intelligenceSummary.proficiencyRequirementsExtracted ?? 0).toLocaleString()}</li>
                  <li>Total experience ranges: {(result.batch.intelligenceSummary.totalExperienceRangesExtracted ?? 0).toLocaleString()}</li>
                  <li>Requiring verification: {(result.batch.intelligenceSummary.requirementsRequiringVerification ?? 0).toLocaleString()}</li>
                </ul>
              )}
              {(result.batch.intelligenceSummary.columnWarnings?.length ?? 0) > 0 && (
                <ul className="mt-2 list-disc pl-4 text-[11px] text-amber-700">
                  {result.batch.intelligenceSummary.columnWarnings!.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {result.batch.errors && result.batch.errors.length > 0 && (
            <div className="max-h-48 overflow-y-auto rounded-xl border border-red-200 bg-red-50 p-3 text-[12px] text-red-700">
              {result.batch.errors.slice(0, 50).map((e, i) => (
                <div key={i}>
                  Row {e.row}
                  {e.key ? ` (${e.key})` : ""}: {e.message}
                </div>
              ))}
            </div>
          )}
          <div className="flex gap-2">
            <Link to={kind === "RGS" ? "/requirements" : "/profiles"}>
              <Button>{kind === "RGS" ? "View requirements" : "View talent pool"}</Button>
            </Link>
            <Button
              variant="ghost"
              onClick={() => {
                setResult(null);
                setPreview(null);
                setFile(null);
              }}
            >
              Import another
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

export function ImportsPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const history = useQuery({ queryKey: ["imports"], queryFn: () => api<Batch[]>("/api/imports") });
  const quarters = useQuery({ queryKey: ["quarters"], queryFn: () => api<QuarterList>("/api/quarters") });
  const [year, setYear] = useState("27");
  const [part, setPart] = useState("4");
  const selectedId = sessionStorage.getItem("ramp_quarter") || quarters.data?.selectedId || "";
  const selected = quarters.data?.quarters.find((quarter) => quarter.id === selectedId) ?? quarters.data?.quarters[0];
  const choose = (id: string) => {
    sessionStorage.setItem("ramp_quarter", id);
    qc.invalidateQueries();
  };
  const createQuarter = useMutation({
    mutationFn: (label: string) => api<{ id: string }>(`/api/quarters`, { method: "POST", body: JSON.stringify({ label }) }),
    onSuccess: (quarter) => choose(quarter.id),
  });
  const done = () => qc.invalidateQueries();
  const reset = useMutation({
    mutationFn: () => api<{ requirements: number; profiles: number }>("/api/imports/reset", { method: "POST" }),
    onSuccess: () => done(),
  });
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Data"
        title="Imports"
        subtitle="Each financial quarter keeps its own open RGS sheet and talent pool. Q3 27 is October–December 2026. Importing a quarter does not change the others."
        actions={
          can("settings:write") ? (
            <Button
              variant="danger"
              disabled={reset.isPending}
              onClick={() => {
                if (!confirm("Delete every open RGS and every person in every quarter? Every count goes to 0. The quarters stay. Users and matching rules stay.")) return;
                reset.mutate();
              }}
            >
              {reset.isPending ? "Clearing…" : "Reset all data"}
            </Button>
          ) : undefined
        }
      />
      {reset.data && !reset.isPending && (
        <p className="text-[12px] text-emerald-700">
          Cleared {reset.data.requirements} RGS and {reset.data.profiles} people. Every count is 0.
        </p>
      )}
      {reset.error && <ErrorState error={reset.error} />}
      {/* Survives browser refresh — matching keeps running on the server */}
      <BackgroundMatchingProgress useActiveEndpoint />
      <Card title="Quarters">
        <p className="mb-4 text-[12px] text-[var(--ink-muted)]">The year is the financial year. Q1 is April–June, Q2 July–September, Q3 October–December, and Q4 January–March. The sheets already in RAMP are Q3 27.</p>
        <div className="mb-4 flex flex-wrap items-end gap-2">
          <label className="text-[12px] text-[var(--ink-muted)]">
            Quarter
            <select className={selectClass + " mt-1 block w-24"} value={part} onChange={(e) => setPart(e.target.value)}>
              <option value="1">Q1</option>
              <option value="2">Q2</option>
              <option value="3">Q3</option>
              <option value="4">Q4</option>
            </select>
          </label>
          <label className="text-[12px] text-[var(--ink-muted)]">
            FY
            <input className={inputClass + " mt-1 w-20"} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, "").slice(0, 4))} />
          </label>
          <Button disabled={createQuarter.isPending || !year} onClick={() => createQuarter.mutate(`Q${part} ${year}`)}>
            {createQuarter.isPending ? "Creating…" : `Create Q${part} ${year}`}
          </Button>
        </div>
        {createQuarter.error && <div className="mb-3"><ErrorState error={createQuarter.error} /></div>}
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {quarters.data?.quarters.map((quarter) => (
            <button
              key={quarter.id}
              type="button"
              onClick={() => choose(quarter.id)}
              className={`rounded-xl border p-3 text-left ${quarter.id === selected?.id ? "border-[var(--accent)] bg-[var(--bg-raised)]" : "border-[var(--line)]"}`}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-[15px] font-semibold">{quarter.label}</span>
                <span className="text-[11px] text-[var(--ink-muted)]">{quarter.range}</span>
              </div>
              <div className="mt-2 text-[12px]">Open RGS {quarter.openRgs} · Talent pool {quarter.people}</div>
              <div className="mt-1 text-[11px] text-[var(--ink-muted)]">Open RGS sheet: {quarter.rgsImport?.fileName ?? "not imported yet"}</div>
              <div className="text-[11px] text-[var(--ink-muted)]">Talent pool sheet: {quarter.poolImport?.fileName ?? "not imported yet"}</div>
            </button>
          ))}
        </div>
      </Card>
      <div className="grid gap-6 xl:grid-cols-2">
        <ImportWizard kind="RGS" quarterId={selected?.id ?? ""} quarterLabel={selected?.label ?? ""} onDone={done} />
        <ImportWizard kind="POOL" quarterId={selected?.id ?? ""} quarterLabel={selected?.label ?? ""} onDone={done} />
      </div>
      <Card title="Import history">
        {history.isLoading ? (
          <Skeleton className="h-32" />
        ) : (
          <table className="w-full">
            <thead className="border-b border-[var(--line)]">
              <tr>
                <th className={th}>When</th>
                <th className={th}>Quarter</th>
                <th className={th}>Type</th>
                <th className={th}>File</th>
                <th className={th}>Rows</th>
                <th className={th}>Result</th>
                <th className={th}>By</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {history.data?.map((b) => (
                <tr key={b.id}>
                  <td className={td}>{new Date(b.createdAt).toLocaleString()}</td>
                  <td className={td}>{b.quarter?.label ?? "—"}</td>
                  <td className={td}>
                    <span className="rounded bg-[var(--bg-muted)] px-1.5 py-0.5 font-mono text-[11px]">{b.kind}</span>
                  </td>
                  <td className={td}>
                    {b.fileName}
                    {b.sheetName && <span className="text-[var(--ink-muted)]"> · {b.sheetName}</span>}
                  </td>
                  <td className={td + " tabular"}>{b.totalRows}</td>
                  <td className={td + " tabular"}>
                    +{b.inserted} ~{b.updated} {b.failed > 0 && <span className="text-red-600">✗{b.failed}</span>} {b.newSkills > 0 && <span className="text-amber-700">· {b.newSkills} new skills</span>}
                  </td>
                  <td className={td}>{b.createdBy?.name ?? "system"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!history.isLoading && !history.data?.length && <p className="text-[13px] text-[var(--ink-muted)]">No imports yet.</p>}
      </Card>
    </div>
  );
}
