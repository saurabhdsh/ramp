import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Download } from "lucide-react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../lib/api";
import { MatchingExtractPanel } from "../components/MatchingExtractPanel";
import { Card, ErrorState, MetricCard, PageHeader, PageLoading, PriorityBadge, fmtDate, Button } from "../components/ui";

type Dash = {
  metrics: {
    totalRgs: number; activeRgs: number; openPositions: number; pool: number; bench: number; releasing: number; allocated: number; notDeployable: number;
    rgsOpen: number; rgsInProgress: number; rgsProposed: number; offshore: number; onsite: number;
    exactCoverage: number; p1Open: number;
  };
  requirementStatuses?: { label: string; count: number }[];
  fulfillment: { label: string; count: number }[];
  poolStatus: { status: string; count: number }[];
  skillGap: { skill: string; demand: number; supply: number }[];
  atRisk: { id: string; rgsId: string; title: string; account: string | null; priority: string; open: number; best: number; fulfillable: string; startDate: string | null }[];
  aging: { bucket: string; count: number }[];
  pipeline: { stage: string; count: number }[];
  lastImports: { id: string; kind: string; fileName: string; status: string; inserted: number; updated: number; failed: number; createdAt: string }[];
  matching?: {
    requirements: number;
    people: number;
    exact: number;
    strong: number;
    partial: number;
    none: number;
    excludedLockedOrHold: number;
    lastMatchedAt: string | null;
  };
};

const FULFIL_COLORS: Record<string, string> = { EXACT: "var(--exact)", STRONG: "var(--strong)", PARTIAL: "var(--partial)", NONE: "#d1d1d6" };
const FULFIL_LABEL: Record<string, string> = { EXACT: "Exact profiles available", STRONG: "Strong fits only", PARTIAL: "Partial fits only", NONE: "No fit in pool" };

export function DashboardPage() {
  const [extractOpen, setExtractOpen] = useState(false);
  const q = useQuery({
    queryKey: ["dashboard"],
    queryFn: () => api<Dash>("/api/dashboard"),
    staleTime: 60_000,
  });
  if (q.isPending && !q.data) return <PageLoading label="Loading command center…" />;
  if (q.error && !q.data) return <ErrorState error={q.error} />;
  const d = q.data!;
  const totalF = d.fulfillment.reduce((a, b) => a + b.count, 0) || 1;
  const m = d.metrics;

  return (
    <div className="space-y-8">
      <MatchingExtractPanel open={extractOpen} onClose={() => setExtractOpen(false)} />
      <PageHeader
        eyebrow="Operations"
        title="Command center"
        subtitle="Open RGS and the talent pool, taken from the sheets you imported."
        actions={
          <>
            <Button variant="ghost" onClick={() => setExtractOpen(true)}>
              <Download size={14} /> Extract matches
            </Button>
            <Link to="/imports">
              <Button variant="ghost">Import sheets</Button>
            </Link>
            <Link to="/ask">
              <Button>Ask RAMP</Button>
            </Link>
          </>
        }
      />

      <section className="space-y-3">
        <h2 className="text-[13px] font-semibold">Open RGS</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Link to="/requirements?status=ALL" className="block">
            <MetricCard
              label="Total RGS"
              value={m.totalRgs ?? m.activeRgs}
              hint="Every row still on the Open RGS book for this quarter, including Locked / On Hold. Matches the imported sheet total. Requirement Status cards below add up to this."
            />
          </Link>
          <Link to="/requirements" className="block">
            <MetricCard
              label="Open RGS"
              value={m.activeRgs}
              hint="Active open demand excluding Locked / On Hold. Matching and coverage use this set."
            />
          </Link>
          {(d.requirementStatuses ?? []).map((status) => (
            <Link key={status.label} to={`/requirements?requirementStatus=${encodeURIComponent(status.label)}`} className="block">
              <MetricCard label={`Requirement Status ${status.label}`} value={status.count} hint="Requirement Status column on the Open RGS sheet. Included in Total RGS." />
            </Link>
          ))}
          <MetricCard label="Offshore" value={m.offshore} hint="Onsite / Offshore = Offshore" />
          <MetricCard label="Onsite" value={m.onsite} hint="Onsite / Offshore = Onsite" />
          <MetricCard label="Pool can cover" value={`${m.exactCoverage}%`} hint="Open RGS the available pool can fill exactly" tone={m.exactCoverage >= 70 ? "good" : "warn"} />
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-[13px] font-semibold">Talent pool</h2>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
          <Link to="/profiles" className="block"><MetricCard label="Talent pool" value={m.pool} hint="People on the talent pool sheet" /></Link>
          <Link to="/profiles?status=BENCH" className="block"><MetricCard label="Available" value={m.bench} hint="Allocation status: Unallocated" tone="good" /></Link>
          <Link to="/profiles?status=RELEASING" className="block"><MetricCard label="Releasing" value={m.releasing} hint="Rolling off a project" /></Link>
          <Link to="/profiles?status=ALLOCATED" className="block"><MetricCard label="Allocated" value={m.allocated} hint="Allocation status: Allocated" /></Link>
          <MetricCard label="Not deployable" value={m.notDeployable} hint="Notice or not deployable" tone={m.notDeployable ? "warn" : undefined} />
        </div>
      </section>

      {d.matching && (
        <Card
          title="Matching details"
          actions={
            <button type="button" className="text-[12px] text-[var(--accent)] hover:underline" onClick={() => setExtractOpen(true)}>
              Extract matching sheet
            </button>
          }
        >
          <p className="text-[13px] text-[var(--ink-muted)]">
            Matching{" "}
            <span className="font-semibold text-[var(--ink)] tabular">{d.matching.requirements.toLocaleString()}</span>{" "}
            open requirements against{" "}
            <span className="font-semibold text-[var(--ink)] tabular">{d.matching.people.toLocaleString()}</span>{" "}
            people in the talent pool.
          </p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              ["Exact fit", d.matching.exact, "good" as const],
              ["Strong fit", d.matching.strong, undefined],
              ["Partial fit", d.matching.partial, "warn" as const],
              ["No fit", d.matching.none, d.matching.none ? ("bad" as const) : undefined],
            ].map(([label, count, tone]) => (
              <div key={String(label)} className="rounded-xl bg-[var(--bg-raised)] px-4 py-3">
                <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">{label}</div>
                <div
                  className={
                    tone === "good"
                      ? "tabular mt-1 text-2xl font-semibold text-[var(--exact)]"
                      : tone === "warn"
                        ? "tabular mt-1 text-2xl font-semibold text-[var(--partial)]"
                        : tone === "bad"
                          ? "tabular mt-1 text-2xl font-semibold text-red-600"
                          : "tabular mt-1 text-2xl font-semibold text-[var(--ink)]"
                  }
                >
                  {Number(count).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-[var(--ink-faint)]">
            {d.matching.excludedLockedOrHold > 0 && (
              <span>{d.matching.excludedLockedOrHold.toLocaleString()} locked / on-hold requirements are not rematched</span>
            )}
            <span>
              Last matched{" "}
              {d.matching.lastMatchedAt
                ? new Date(d.matching.lastMatchedAt).toLocaleString(undefined, {
                    day: "2-digit",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })
                : "—"}
            </span>
          </div>
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-[1.1fr_1fr]">
        <Card title="Open RGS the talent pool can fill">
          <div className="flex h-3 overflow-hidden rounded-full bg-[var(--bg-muted)]">
            {d.fulfillment.map((f) => (
              <div key={f.label} style={{ width: `${(f.count / totalF) * 100}%`, background: FULFIL_COLORS[f.label] }} title={`${f.label}: ${f.count}`} />
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            {d.fulfillment.map((f) => (
              <Link
                key={f.label}
                to={f.label === "EXACT" ? "/requirements?coverage=EXACT" : f.label === "NONE" ? "/requirements?coverage=NONE" : "/requirements?coverage=NO_EXACT"}
                className="flex items-center justify-between rounded-xl border border-[var(--line)] px-4 py-3 hover:bg-[var(--bg-raised)]"
              >
                <span className="flex items-center gap-2 text-[13px]">
                  <span className="h-2.5 w-2.5 rounded-full" style={{ background: FULFIL_COLORS[f.label] }} />
                  {FULFIL_LABEL[f.label]}
                </span>
                <span className="tabular text-xl font-semibold">{f.count}</span>
              </Link>
            ))}
          </div>
        </Card>

        <Card title="Skills on open RGS vs available talent">
          <p className="mb-3 text-[12px] text-[var(--ink-muted)]">Open RGS counts each requirement once under a mandatory skill. Available talent is people who are available or releasing and hold that skill at the asked level or above.</p>
          <div className="h-[330px]">
            <ResponsiveContainer>
              <BarChart data={d.skillGap} layout="vertical" margin={{ left: 10, right: 10 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--line)" horizontal={false} />
                <XAxis type="number" tick={{ fontSize: 11, fill: "#86868b" }} />
                <YAxis type="category" dataKey="skill" width={110} tick={{ fontSize: 11, fill: "#1d1d1f" }} />
                <Tooltip cursor={{ fill: "rgba(0,0,0,0.03)" }} contentStyle={{ borderRadius: 12, border: "1px solid #e8e8ed", fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="demand" name="Open RGS" fill="#1d1d1f" radius={[0, 4, 4, 0]} barSize={8} />
                <Bar dataKey="supply" name="Available + releasing" fill="#0071e3" radius={[0, 4, 4, 0]} barSize={8} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card title="Open RGS the pool cannot cover" actions={<Link className="text-[12px] text-[var(--accent)]" to="/requirements?coverage=NO_EXACT">View all</Link>}>
          {d.atRisk.length ? (
            <ul className="divide-y divide-[var(--line-soft)]">
              {d.atRisk.map((r) => (
                <li key={r.id}>
                  <Link to={`/requirements/${r.id}`} className="flex items-center gap-3 py-3 hover:bg-[var(--bg-raised)]">
                    <PriorityBadge priority={r.priority} />
                    <span className="font-mono text-[12px] text-[var(--accent)]">{r.rgsId}</span>
                    <span className="min-w-0 flex-1 truncate text-[13px]">
                      {r.title} <span className="text-[var(--ink-muted)]">· {r.account}</span>
                    </span>
                    <span className="text-[12px] text-[var(--ink-muted)]">need by {fmtDate(r.startDate)}</span>
                    <span className="chip" style={{ background: r.fulfillable === "NONE" ? "#fef2f2" : "#fffbeb", color: r.fulfillable === "NONE" ? "#dc2626" : "#b45309" }}>
                      {r.fulfillable === "NONE" ? "no fit" : `best ${r.best.toFixed(0)}`}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[13px] text-[var(--ink-muted)]">{m.activeRgs === 0 ? "No open RGS loaded." : "Every open RGS has an exact or strong person in the talent pool."}</p>
          )}
      </Card>
    </div>
  );
}
