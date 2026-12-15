import { Fragment, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, ChevronRight, Download, Loader2, RefreshCw, Search, SlidersHorizontal, Sparkles, X } from "lucide-react";
import { api, downloadFile, qs } from "../lib/api";
import type { MatchItem, Stage, Tier } from "../lib/types";
import { useAuth } from "../stores/auth";
import { MatchingExtractPanel } from "../components/MatchingExtractPanel";
import {
  AvailabilityBadge, Avatar, Button, Card, EmptyState, ErrorState, MetricCard, PageHeader, Pager, PriorityBadge, REQUIREMENT_STATUS_LABEL, RgsStatusBadge, ScoreBar,
  PageLoading, Skeleton, SkillChip, StageBadge, TierBadge, Toggle, fmtDate, inputClass, selectClass, td, th,
} from "../components/ui";

/* ── List ─────────────────────────────────────────────────────────── */

/** Split stored multi-location text ("Hyderabad · Pune" or "A / B"). */
function splitLocationPlaces(location: string | null | undefined): string[] {
  if (!location?.trim()) return [];
  return location
    .split(/\s*[·•|,/;]\s*|\s+and\s+/i)
    .map((x) => x.trim())
    .filter(Boolean);
}

function LocationPlaces({ location, empty = "Any" }: { location: string | null | undefined; empty?: string }) {
  const places = splitLocationPlaces(location);
  if (!places.length) return <span>{empty}</span>;
  if (places.length === 1) return <span>{places[0]}</span>;
  return (
    <span className="flex flex-wrap gap-1">
      {places.map((place) => (
        <span key={place} className="chip border border-[var(--line)] bg-[var(--bg-muted)] text-[11px] font-medium text-[var(--ink)]">
          {place}
        </span>
      ))}
    </span>
  );
}

type SkillChipRow = { name: string; label?: string; proficiency?: string | null; matched?: boolean };

type RgsRow = {
  id: string; rgsId: string; title: string; account: string | null; location: string | null; experience: string; grade: string | null;
  positions: number; filled: number; startDate: string | null; priority: string; status: string; requirementStatus?: string;
  primary?: SkillChipRow[];
  microskills?: SkillChipRow[];
  secondary?: SkillChipRow[];
  extractedProficiency?: SkillChipRow[];
  mandatory: SkillChipRow[];
  desired: SkillChipRow[];
  exact: number; strong: number; partial: number; bestScore: number | null; pipeline: number;
};

export function RequirementsPage() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [extractOpen, setExtractOpen] = useState(false);
  const requirementStatus = params.get("requirementStatus") ?? "";
  const status = params.get("status") ?? (requirementStatus ? "ALL" : "ACTIVE");
  const priority = params.get("priority") ?? "";
  const coverage = params.get("coverage") ?? "";
  const page = Number(params.get("page") ?? 1);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const activeQ = params.get("q") ?? "";
  const list = useQuery({
    queryKey: ["requirements", status, requirementStatus, priority, coverage, page, activeQ],
    queryFn: () => api<{ total: number; page: number; pageSize: number; items: RgsRow[] }>(`/api/requirements?${qs({ status, requirementStatus, priority, coverage, page, q: activeQ })}`),
  });
  const searching = list.isFetching;
  const runSearch = () => set("q", q.trim());
  const clearSearch = () => {
    setQ("");
    set("q", "");
  };

  return (
    <div className="space-y-6">
      <MatchingExtractPanel open={extractOpen} onClose={() => setExtractOpen(false)} />
      <PageHeader
        eyebrow="Demand"
        title="Requirements (RGS)"
        subtitle="Every open RGS, and how many people are a staffable Exact / Strong / Partial fit under current matching rules — not the size of the talent pool."
        actions={
          <>
            <Button variant="ghost" onClick={() => setExtractOpen(true)}>
              <Download size={14} /> Extract matches
            </Button>
            <Link to="/imports">
              <Button>Import RGS sheet</Button>
            </Link>
          </>
        }
      />
      <p className="text-[12px] text-[var(--ink-muted)]">
        Staffable fits are people who pass skill, location, and availability gates for this RGS. Pool headcount is on{" "}
        <Link to="/dashboard" className="text-[var(--accent)] hover:underline">
          Command center
        </Link>{" "}
        and{" "}
        <Link to="/profiles" className="text-[var(--accent)] hover:underline">
          Talent pool
        </Link>
        .
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runSearch();
          }}
          className="flex min-w-[20rem] max-w-full flex-1 items-center gap-2 sm:max-w-[36rem]"
        >
          <div className="relative min-w-0 flex-1">
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[var(--ink-faint)]" aria-hidden />
            <input
              className={inputClass + " pl-9 pr-9"}
              placeholder="RGS ID, account, or skills (Python, Dynatrace)"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              aria-busy={searching}
              disabled={searching && list.isPending}
            />
            {(q || activeQ) && !searching ? (
              <button
                type="button"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[var(--ink-faint)] hover:text-[var(--ink)]"
                onClick={clearSearch}
                aria-label="Clear search"
              >
                <X size={14} />
              </button>
            ) : null}
            {searching ? (
              <Loader2 size={15} className="absolute right-3 top-1/2 -translate-y-1/2 animate-spin text-[var(--accent)]" aria-hidden />
            ) : null}
          </div>
          <Button type="submit" disabled={searching}>
            {searching ? (
              <>
                <Loader2 size={14} className="animate-spin" /> {activeQ || q.trim() ? "Searching…" : "Updating…"}
              </>
            ) : (
              <>
                <Search size={14} /> Search
              </>
            )}
          </Button>
        </form>
        <select
          className={selectClass + " w-64"}
          value={requirementStatus ? `sheet:${requirementStatus}` : status}
          onChange={(e) => {
            const value = e.target.value;
            const next = new URLSearchParams(params);
            next.delete("page");
            if (value.startsWith("sheet:")) {
              next.set("requirementStatus", value.slice(6));
              next.delete("status");
            } else {
              next.delete("requirementStatus");
              if (value && value !== "ACTIVE") next.set("status", value);
              else next.delete("status");
            }
            setParams(next, { replace: true });
          }}
        >
          <option value="ACTIVE">All active</option>
          <option value="ALL">All requirement statuses</option>
          {requirementStatus && !["Open", "In Progress", "Proposed", "On Hold", "Fulfilled", "Cancelled"].includes(requirementStatus) && (
            <option value={`sheet:${requirementStatus}`}>Requirement Status {requirementStatus}</option>
          )}
          {Object.entries(REQUIREMENT_STATUS_LABEL).map(([value, label]) => (
            <option key={value} value={`sheet:${label.replace("Requirement Status ", "")}`}>
              {label}
            </option>
          ))}
        </select>
        <select className={selectClass + " w-32"} value={priority} onChange={(e) => set("priority", e.target.value)}>
          <option value="">Any priority</option>
          <option>P1</option>
          <option>P2</option>
          <option>P3</option>
        </select>
        <select className={selectClass + " w-52"} value={coverage} onChange={(e) => set("coverage", e.target.value)}>
          <option value="">Any coverage</option>
          <option value="EXACT">Has an exact match</option>
          <option value="NO_EXACT">No exact match</option>
          <option value="NONE">No fit at all</option>
        </select>
      </div>

      {searching && list.data ? (
        <div
          className="flex items-center gap-2 rounded-xl border border-[var(--accent)]/25 bg-[var(--accent)]/8 px-3 py-2 text-[13px] text-[var(--ink)]"
          role="status"
          aria-live="polite"
        >
          <Loader2 size={15} className="shrink-0 animate-spin text-[var(--accent)]" />
          <span>
            {activeQ ? (
              <>
                Searching for <span className="font-medium">“{activeQ}”</span>…
              </>
            ) : (
              <>Updating results…</>
            )}
          </span>
        </div>
      ) : null}

      {list.isPending && !list.data ? (
        <PageLoading label={activeQ ? `Searching for “${activeQ}”…` : "Loading requirements…"} />
      ) : list.error && !list.data ? (
        <ErrorState error={list.error} />
      ) : !list.data!.items.length ? (
        <EmptyState
          title={activeQ ? "No RGS matched that search" : "No RGS here"}
          body={activeQ ? "Try another RGS ID, account, or skill, or clear the search." : "Import an RGS sheet, or loosen the filters."}
          action={
            activeQ ? (
              <Button variant="soft" onClick={clearSearch}>Clear search</Button>
            ) : (
              <Link to="/imports"><Button>Import</Button></Link>
            )
          }
        />
      ) : (
        <div className={`relative overflow-hidden rounded-2xl border border-[var(--line)] bg-white ${searching ? "opacity-70" : ""}`}>
          {searching ? (
            <div className="pointer-events-none absolute inset-0 z-10 bg-white/40" aria-hidden />
          ) : null}
          <div className="overflow-x-auto">
          <table className="w-full min-w-[1280px]">
            <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
              <tr>
                <th className={th}>RGS</th>
                <th className={th}>Account</th>
                <th className={th}>Priority</th>
                <th className={th}>Role</th>
                <th className={th}>Primary Skills</th>
                <th className={th}>Secondary Skills</th>
                <th className={th}>Extracted Proficiency</th>
                <th className={th}>Location</th>
                <th className={th}>Experience</th>
                <th className={th}>Grade</th>
                <th className={th}>Need by</th>
                <th className={th}>Exact</th>
                <th className={th}>Strong</th>
                <th className={th}>Partial</th>
                <th className={th}>Best</th>
                <th className={th}>Pipeline</th>
                <th className={th}>Requirement Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {list.data!.items.map((r) => {
                // Column C "Core Java E2" → Primary = Core Java, Extracted Proficiency = E2
                const primarySkills = r.primary?.length ? r.primary : r.mandatory.slice(0, 1);
                const secondarySkills = r.secondary?.length ? r.secondary : r.desired;
                const proficiencyRows =
                  r.extractedProficiency?.length
                    ? r.extractedProficiency
                    : [...primarySkills, ...(r.microskills ?? []), ...secondarySkills].filter((s) => s.proficiency);
                const skillText = (skills: SkillChipRow[], format: (s: SkillChipRow) => string) => {
                  const text = skills.map(format).filter(Boolean).join(", ");
                  return text || null;
                };
                const primaryText = skillText(primarySkills, (s) => s.name);
                const secondaryText = skillText(secondarySkills, (s) => s.name);
                const proficiencyText = skillText(proficiencyRows, (s) =>
                  proficiencyRows.length === 1
                    ? (s.proficiency ?? s.label ?? "")
                    : `${s.name} ${s.proficiency ?? ""}`.trim(),
                );
                const textCell = (text: string | null, title?: string) => (
                  <td className={td}>
                    {text ? (
                      <div className="max-w-[180px] whitespace-normal text-[12px] leading-snug text-[var(--ink)]" title={title ?? text}>
                        {text}
                      </div>
                    ) : (
                      <span className="text-[12px] text-[var(--ink-faint)]">—</span>
                    )}
                  </td>
                );
                return (
                <tr key={r.id} className="table-row cursor-pointer" onClick={() => nav(`/requirements/${r.id}`)}>
                  <td className={td}>
                    <Link to={`/requirements/${r.id}`} className="font-mono text-[13px] font-semibold text-[var(--accent)]" onClick={(e) => e.stopPropagation()}>
                      {r.rgsId}
                    </Link>
                  </td>
                  <td className={td}>
                    <div className="max-w-[140px] text-[12px] text-[var(--ink)]" title={r.account ?? undefined}>
                      {r.account ?? "—"}
                    </div>
                  </td>
                  <td className={td}>
                    <PriorityBadge priority={r.priority} />
                  </td>
                  <td className={td}>
                    <div className="max-w-[200px] text-[13px] font-medium" title={r.title}>{r.title}</div>
                  </td>
                  {textCell(primaryText)}
                  {textCell(secondaryText)}
                  {textCell(
                    proficiencyText,
                    proficiencyRows.map((s) => `${s.name} ${s.proficiency ?? ""}`.trim()).join(", "),
                  )}
                  <td className={td}>
                    <div className="max-w-[140px] text-[12px]">
                      <LocationPlaces location={r.location} />
                    </div>
                  </td>
                  <td className={td + " whitespace-nowrap text-[12px]"}>{r.experience}</td>
                  <td className={td + " whitespace-nowrap text-[12px]"}>{r.grade ?? "—"}</td>
                  <td className={td + " whitespace-nowrap text-[12px]"}>{fmtDate(r.startDate)}</td>
                  <td className={td}>
                    <span className={`tabular text-[13px] font-semibold ${r.exact ? "text-emerald-700" : "text-[var(--ink-faint)]"}`}>{r.exact}</span>
                  </td>
                  <td className={td}>
                    <span className={`tabular text-[13px] font-semibold ${r.strong ? "text-[#0058ae]" : "text-[var(--ink-faint)]"}`}>{r.strong}</span>
                  </td>
                  <td className={td}>
                    <span className={`tabular text-[13px] font-semibold ${r.partial ? "text-amber-700" : "text-[var(--ink-faint)]"}`}>{r.partial}</span>
                  </td>
                  <td className={td}>{r.bestScore !== null ? <span className="tabular font-semibold">{r.bestScore.toFixed(0)}</span> : <span className="text-[var(--ink-faint)]">—</span>}</td>
                  <td className={td}>
                    <span className={`tabular text-[13px] ${r.pipeline ? "font-semibold text-[var(--ink)]" : "text-[var(--ink-faint)]"}`}>{r.pipeline}</span>
                  </td>
                  <td className={td}>
                    <RgsStatusBadge status={r.status} sheet={r.requirementStatus} />
                  </td>
                </tr>
                );
              })}
            </tbody>
          </table>
          </div>
          <div className="border-t border-[var(--line)] px-4 pb-3">
            <Pager page={list.data!.page} pageSize={list.data!.pageSize} total={list.data!.total} onPage={(p) => set("page", String(p))} />
          </div>
        </div>
      )}
    </div>
  );
}

/* ── Detail / match workbench ─────────────────────────────────────── */

type Intelligence = {
  interpretation?: { executiveSummary?: string; staffingContext?: string; matchReady?: boolean };
  role?: { recordedRole?: { value?: string | null }; functionalRole?: { value?: string | null; evidence?: string[] }; roleConflict?: boolean };
  skills?: { hierarchy?: string[]; mandatory?: string[]; preferred?: string[]; primary?: string | null; serviceArea?: string | null };
  experience?: {
    structuredBand?: { value?: { min?: number | null; max?: number | null; raw?: string | null }; original?: string | null; conflict?: boolean };
    narrativeMin?: { value?: number | null };
    policyNote?: string;
  };
  location?: { workLocation?: { value?: string | null }; city?: { value?: string | null }; country?: { value?: string | null }; deliveryModel?: { value?: string | null }; branch?: { value?: string | null } };
  lifecycle?: {
    commercial?: { value?: string | null; original?: string | null; sourceColumn?: string | null };
    demandStatus?: { value?: string | null; sourceColumn?: string | null };
    demandConfirmation?: { value?: string | null };
    demandFulfilment?: { value?: string | null };
    resourceProposal?: { value?: string | null };
    recruitment?: { value?: string | null };
    allocation?: { value?: string | null };
  };
  proposals?: { resourceId?: string | null; resourceName?: string | null; proposalStatus?: string | null; recalled?: boolean }[];
  quality?: { code: string; severity: string; message: string; columns: string[] }[];
  ambiguities?: string[];
};

type RgsDetail = {
  id: string; rgsId: string; title: string; account: string | null; project: string | null; businessUnit: string | null; location: string | null;
  country: string | null; workMode: string | null; experience: string; grade: string | null; positions: number; filled: number; startDate: string | null;
  priority: string; status: string; description: string | null; mandatorySkillsRaw: string | null; desiredSkillsRaw: string | null;
  raw: Record<string, unknown> | null;
  intelligence?: Intelligence | null;
  functionalRole?: string | null;
  recordedRole?: string | null;
  demandStatus?: string | null;
  confirmationStatus?: string | null;
  commercialStatus?: string | null;
  proposalStatus?: string | null;
  recruitmentStatus?: string | null;
  staffingContext?: string | null;
  matchReady?: boolean;
  needsReview?: boolean;
  skills: { skillId: string; importance: "MANDATORY" | "DESIRED"; source: string; minProficiency?: number | null; skill: { name: string } }[];
  pipeline: { id: string; stage: Stage; notes: string | null; updatedAt: string; profile: { id: string; employeeId: string; name: string; grade: string | null }; owner: { name: string } | null }[];
  importBatch: { fileName: string; createdAt: string } | null;
};
type MatchSop = {
  location: string; grade: string; gradeBands: number; experience: string; experienceYears: number;
  mandatoryDirectOnly: boolean; minProficiency: number | null; pool: string;
};
type Matches = {
  poolSize: number;
  eligibleSize?: number;
  mappable: number;
  blockers?: { reason: string; count: number }[];
  counts: Record<Tier, number>;
  items: MatchItem[];
  config: { weights: Record<string, number>; sop?: MatchSop };
  staffingContext?: string | null;
};

function criteriaLine(sop?: MatchSop | null) {
  if (!sop) return null;
  const bits: string[] = [];
  if (sop.location === "same_city") bits.push("same city");
  if (sop.location === "same_country") bits.push("same country");
  if (sop.grade === "exact") bits.push("exact grade");
  if (sop.grade === "within_bands") bits.push(`grade within ${sop.gradeBands} band${sop.gradeBands > 1 ? "s" : ""}`);
  if (sop.experience === "in_band") bits.push("experience inside the band");
  if (sop.experience === "tolerance") bits.push(`experience within ${sop.experienceYears} year${sop.experienceYears === 1 ? "" : "s"} of the band`);
  if (sop.mandatoryDirectOnly) bits.push("mandatory skills held directly");
  if (sop.minProficiency) bits.push(`proficiency E${sop.minProficiency}+`);
  if (sop.pool === "bench_only") bits.push("bench only");
  if (sop.pool === "bench_releasing") bits.push("bench and releasing");
  return bits.length ? bits.join(" · ") : null;
}

/** Exact open-RGS columns that feed the three skill cards. */
const SKILL_SHEET = {
  primary: "Primary Competency Proficiency Details",
  mandatory: "Microskill Proficiency Dtls",
  desired: "Secondary Competency",
} as const;

function sheetCell(raw: Record<string, unknown> | null | undefined, key: string): string | null {
  const v = raw?.[key];
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || /^(not available|n\/a|na|nil|none|tbd|-)$/i.test(s)) return null;
  return s;
}

const KIND_LABEL: Record<string, string> = { exact: "held", specialization: "held (specialised)", parent: "broader skill", related: "transferable", missing: "missing" };
const WEIGHT_LABEL: Record<string, string> = { mandatory: "Mandatory skills", desired: "Desired skills", experience: "Experience", grade: "Grade", location: "Location", availability: "Availability" };

function SkillSourceCard({
  title,
  column,
  sheet,
  empty,
  actions,
  children,
}: {
  title: string;
  column: string;
  sheet: string | null;
  empty: string;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card title={title} actions={actions}>
      <div className="mb-3 text-[11px] font-medium text-[var(--ink-muted)]">{column}</div>
      <p className="mb-3 text-[13px] leading-snug text-[var(--ink)]">{sheet ?? <span className="text-[var(--ink-faint)]">{empty}</span>}</p>
      {children}
    </Card>
  );
}

function Breakdown({ m }: { m: MatchItem }) {
  return (
    <div className="grid gap-6 bg-[var(--bg-raised)] px-6 py-5 lg:grid-cols-2">
      {m.fit && (
        <div className="lg:col-span-2 rounded-xl border border-[var(--line)] bg-white p-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Fit vs fulfilment</div>
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6 text-[12px]">
            {[
              ["Technical", m.fit.technicalFit],
              ["Functional role", m.fit.functionalRoleFit],
              ["Experience", m.fit.experienceAlignment],
              ["Location", m.fit.locationDeliveryAlignment],
              ["Availability", m.fit.availabilityFulfilment],
              ["Evidence", m.fit.evidenceCompleteness],
            ].map(([label, value]) => (
              <div key={label}>
                <div className="text-[var(--ink-muted)]">{label}</div>
                <div className="tabular font-semibold">{value}%</div>
              </div>
            ))}
          </div>
          {m.fit.mandatoryGaps.length > 0 && (
            <p className="mt-2 text-[12px] text-red-700">Mandatory gaps (not compensated by similarity): {m.fit.mandatoryGaps.join(", ")}</p>
          )}
          <p className="mt-2 text-[12px] text-[var(--ink-muted)]">{m.fit.rankReason}</p>
          {m.fit.verify.length > 0 && (
            <ul className="mt-2 list-disc pl-4 text-[12px] text-amber-700">
              {m.fit.verify.map((v) => (
                <li key={v}>{v}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Why this score</div>
        <div className="space-y-2">
          {m.components.map((c) => (
            <div key={c.key} className="grid grid-cols-[120px_1fr_44px] items-center gap-3 text-[12px]">
              <span className="text-[var(--ink-muted)]">
                {c.label} <span className="text-[var(--ink-faint)]">×{c.weight}</span>
              </span>
              <div>
                <div className="h-1.5 rounded-full bg-white">
                  <div className="h-1.5 rounded-full" style={{ width: `${c.score * 100}%`, background: c.score >= 0.85 ? "var(--exact)" : c.score >= 0.5 ? "var(--partial)" : "#ef4444" }} />
                </div>
                <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">{c.detail}</div>
              </div>
              <span className="tabular text-right font-semibold">{Math.round(c.score * 100)}%</span>
            </div>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Competency comparison</div>
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[10px] uppercase tracking-[0.08em] text-[var(--ink-muted)]">
              <th className="pb-1.5 pr-2 font-semibold">Competency</th>
              <th className="pb-1.5 pr-2 font-semibold">Match</th>
              <th className="pb-1.5 pr-2 font-semibold">Proficiency / exp</th>
              <th className="pb-1.5 text-right font-semibold">Credit</th>
            </tr>
          </thead>
          <tbody>
            {m.skills.map((s) => (
              <tr key={s.skillId} className="border-b border-[var(--line-soft)] last:border-0">
                <td className="py-1.5 pr-2">
                  <span className="font-medium">{s.name}</span>
                  {s.importance === "MANDATORY" && <span className="ml-1 text-[10px] text-[var(--ink-faint)]">must</span>}
                  {s.isPrimary === true && <span className="ml-1 text-[10px] text-[var(--ink-muted)]">primary</span>}
                  {s.isPrimary === false && s.kind !== "missing" && <span className="ml-1 text-[10px] text-[var(--ink-muted)]">secondary</span>}
                </td>
                <td className="py-1.5 pr-2 text-[var(--ink-muted)]">
                  {KIND_LABEL[s.kind]}
                  {s.via && ` · via ${s.via}`}
                </td>
                <td className="py-1.5 pr-2 text-[var(--ink-muted)]">
                  {s.proficiencyCode ?? (s.proficiency != null ? `E${s.proficiency}` : "unverified")}
                  {s.years != null ? ` · ${s.years}y skill` : ""}
                </td>
                <td className="tabular py-1.5 text-right font-semibold" style={{ color: s.credit >= 0.85 ? "var(--exact)" : s.credit > 0 ? "var(--partial)" : "#dc2626" }}>
                  {Math.round(s.credit * 100)}%
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {m.flags.length > 0 && (
          <ul className="mt-3 space-y-1 text-[12px] text-amber-700">
            {m.flags.map((f) => (
              <li key={f}>⚑ {f}</li>
            ))}
          </ul>
        )}
        <div className="mt-3 text-[11px] text-[var(--ink-muted)]">
          {m.profile.designation} · {m.profile.currentProject || "No current project"} · {m.profile.email}
        </div>
      </div>
    </div>
  );
}

export function RequirementDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { can } = useAuth();
  const [includeAllocated, setIncludeAllocated] = useState(false);
  const [includeStretch, setIncludeStretch] = useState(false);
  const [tierFilter, setTierFilter] = useState<Tier | "ALL">("ALL");
  const [open, setOpen] = useState<string | null>(null);
  const [tuning, setTuning] = useState(false);
  const [weights, setWeights] = useState<Record<string, number> | null>(null);
  const [editSkills, setEditSkills] = useState(false);
  const [mand, setMand] = useState("");
  const [des, setDes] = useState("");
  const [showJd, setShowJd] = useState(false);

  const rgs = useQuery({ queryKey: ["rgs", id], queryFn: () => api<RgsDetail>(`/api/requirements/${id}`) });
  const rid = rgs.data?.id;
  const matches = useQuery({
    queryKey: ["matches", rid, includeAllocated, includeStretch, weights],
    queryFn: () =>
      api<Matches>(`/api/requirements/${rid}/matches?${qs({ includeAllocated, includeStretch, limit: 60, weights: weights ? JSON.stringify(weights) : undefined })}`),
    enabled: Boolean(rid),
    placeholderData: (prev) => prev,
  });
  const explain = useMutation({
    mutationFn: () =>
      api<{ available: boolean; reason?: string; items: { employeeId: string; rationale: string }[]; recommendation: string | null }>(
        `/api/requirements/${rid}/explain`,
        { method: "POST" },
      ),
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["rgs", id] });
    qc.invalidateQueries({ queryKey: ["matches", rid] });
    qc.invalidateQueries({ queryKey: ["requirements"] });
    qc.invalidateQueries({ queryKey: ["dashboard"] });
    qc.invalidateQueries({ queryKey: ["pipeline"] });
  };
  const addToPipeline = useMutation({
    mutationFn: (b: { profileId: string; stage: Stage; score: number }) =>
      api("/api/pipeline", { method: "POST", body: JSON.stringify({ requirementId: rid, ...b }) }),
    onSuccess: refresh,
  });
  const moveStage = useMutation({
    mutationFn: (b: { id: string; stage: Stage }) => api(`/api/pipeline/${b.id}`, { method: "PATCH", body: JSON.stringify({ stage: b.stage }) }),
    onSuccess: refresh,
  });
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(`/api/requirements/${rid}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: refresh,
  });
  const saveSkills = useMutation({
    mutationFn: () => {
      const toList = (s: string, importance: "MANDATORY" | "DESIRED") =>
        s.split(/[,\n;]+/).map((x) => x.trim()).filter(Boolean).map((name) => ({ name, importance }));
      return api(`/api/requirements/${rid}/skills`, { method: "PUT", body: JSON.stringify({ skills: [...toList(mand, "MANDATORY"), ...toList(des, "DESIRED")] }) });
    },
    onSuccess: () => {
      setEditSkills(false);
      refresh();
    },
  });

  const items = useMemo(() => (matches.data?.items ?? []).filter((m) => tierFilter === "ALL" || m.tier === tierFilter), [matches.data, tierFilter]);
  const rationale = useMemo(() => new Map((explain.data?.items ?? []).map((i) => [i.employeeId, i.rationale])), [explain.data]);

  if (rgs.isPending && !rgs.data) return <PageLoading label="Loading requirement…" />;
  if (rgs.error) return <ErrorState error={rgs.error} />;
  const r = rgs.data!;
  const mandatory = r.skills.filter((s) => s.importance === "MANDATORY");
  const desired = r.skills.filter((s) => s.importance === "DESIRED");
  const primaryText = sheetCell(r.raw, SKILL_SHEET.primary);
  const mandatoryText = sheetCell(r.raw, SKILL_SHEET.mandatory) ?? r.mandatorySkillsRaw;
  const desiredText = sheetCell(r.raw, SKILL_SHEET.desired) ?? r.desiredSkillsRaw;
  const primaryChips = primaryText ? mandatory.filter((s) => primaryText.toLowerCase().includes(s.skill.name.toLowerCase())) : [];
  const mandatoryChips = mandatory.filter((s) => !primaryChips.some((p) => p.skillId === s.skillId));
  /** Pull E/L (or soft Expert/Proficient) proficiency from the sheet cell value for this skill. */
  const proficiencyLabel = (cell: string | null | undefined, skillName: string, minProficiency?: number | null) => {
    if (cell) {
      const softMap: Record<string, string> = {
        beginner: "E1", basic: "E1", intermediate: "E3", proficient: "E3", advanced: "E4", expert: "E5",
      };
      for (const piece of cell.split(/[,;|\n•·]+/).map((p) => p.trim()).filter(Boolean)) {
        const nameOnly = piece.replace(/\s*[\[({][^\]})]+[\])}]$/, "").replace(/\s+[eElL]\s*[0-5]\s*$/i, "").replace(/\s*(?:-|–|:)\s*[A-Za-z][A-Za-z ]{2,20}\s*$/, "").trim();
        if (!piece.toLowerCase().includes(skillName.toLowerCase()) && nameOnly.toLowerCase() !== skillName.toLowerCase()) continue;
        const code = /\b([eElL]\s*[0-5])\b/i.exec(piece)?.[1]?.replace(/\s+/g, "").toUpperCase();
        if (code) return `${skillName} ${code}`;
        const soft = /\s*(?:-|–|:)\s*(Expert|Proficient|Advanced|Intermediate|Beginner|Basic)\s*$/i.exec(piece);
        if (soft && softMap[soft[1].toLowerCase()]) return `${skillName} ${softMap[soft[1].toLowerCase()]}`;
      }
    }
    if (minProficiency != null) return `${skillName} E${minProficiency}`;
    return skillName;
  };
  const counts = matches.data?.counts;
  const effWeights = weights ?? matches.data?.config.weights ?? {};

  return (
    <div className="space-y-6">
      <div className="text-[12px] text-[var(--ink-muted)]">
        <Link to="/requirements" className="hover:text-[var(--ink)]">Requirements</Link> / RGS {r.rgsId}
      </div>
      <PageHeader
        eyebrow={`RGS ${r.rgsId} · ${r.account ?? "—"}`}
        title={r.title}
        subtitle={
          <span className="flex flex-wrap items-center gap-2">
            <PriorityBadge priority={r.priority} />
            <RgsStatusBadge status={r.status} sheet={sheetCell(r.raw, "Requirement Status")} />
            <span className="inline-flex flex-wrap items-center gap-x-1 gap-y-1">
              Need by {fmtDate(r.startDate)} · <LocationPlaces location={r.location} empty="Any location" /> · {r.experience} · grade {r.grade ?? "any"}
            </span>
          </span>
        }
        actions={
          <>
            <Button
              variant="ghost"
              title="Recompute the stored top matches used by lists and the dashboard"
              onClick={async () => {
                await api(`/api/requirements/${rid}/rematch`, { method: "POST" });
                refresh();
              }}
            >
              <RefreshCw size={14} />
            </Button>
            <Button variant="ghost" onClick={() => downloadFile(`/api/requirements/${rid}/export?${qs({ includeAllocated })}`, `RGS_${r.rgsId}.xlsx`)}>
              <Download size={14} /> Export shortlist
            </Button>
            {can("match:run") && (
              <Button variant="soft" onClick={() => explain.mutate()} disabled={explain.isPending}>
                <Sparkles size={14} /> {explain.isPending ? "Explaining…" : "AI rationale"}
              </Button>
            )}
          </>
        }
      />

      {matches.data && (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Staffable fits"
            value={matches.data.mappable}
            hint={`${(matches.data.eligibleSize ?? matches.data.poolSize).toLocaleString()} eligible · ${matches.data.poolSize.toLocaleString()} in pool (fits ≠ pool size)`}
            tone={matches.data.mappable > 0 ? "good" : "bad"}
          />
          <MetricCard label="Exact fit" value={counts?.EXACT ?? 0} hint="Every mandatory skill, experience and availability" tone="good" />
          <MetricCard label="Strong fit" value={counts?.STRONG ?? 0} hint="Most mandatory skills, small gaps" />
        </div>
      )}

      {explain.data && !explain.data.available && (
        <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] p-3 text-[12px] text-[var(--ink-muted)]">
          {explain.data.reason === "not_configured"
            ? "No AI provider is configured, so rationale is not available. Every score below is already fully explained by the matching engine."
            : explain.data.reason === "no_candidates"
              ? "No ranked candidates to explain yet. Rematch this RGS, then try AI rationale again."
              : "Azure OpenAI is configured, but rationale could not be generated for this shortlist (empty or invalid model reply). Scores below are still from the matching engine — try again in a moment."}
        </div>
      )}
      {explain.data?.recommendation && (
        <div className="rise rounded-2xl border border-[#c3daf8] bg-[#f3f8fe] p-4 text-[13px]">
          <div className="mb-1 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-[#0058ae]">
            <Sparkles size={12} /> Recommendation
          </div>
          {explain.data.recommendation}
        </div>
      )}

      {(r.intelligence?.interpretation?.executiveSummary || r.functionalRole || r.staffingContext) && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card title="Executive interpretation">
            <p className="text-[13px] leading-relaxed text-[var(--ink)]">
              {r.intelligence?.interpretation?.executiveSummary ??
                `${r.account ?? "Client"} needs ${r.functionalRole || r.title}${r.location ? ` in ${r.location}` : ""}.`}
            </p>
            {(r.staffingContext || r.intelligence?.interpretation?.staffingContext) && (
              <p className="mt-3 text-[12px] text-[var(--ink-muted)]">
                Staffing context:{" "}
                <span className="font-medium text-[var(--ink)]">
                  {(r.staffingContext || r.intelligence?.interpretation?.staffingContext || "").replace(/_/g, " ")}
                </span>
                {r.needsReview ? " · flagged for review" : ""}
                {r.matchReady ? " · ready for talent matching" : ""}
              </p>
            )}
          </Card>
          <Card title="Requirement intelligence">
            <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-[12px]">
              {[
                ["Recorded role", r.recordedRole || r.intelligence?.role?.recordedRole?.value],
                ["Functional role", r.functionalRole || r.intelligence?.role?.functionalRole?.value],
                ["Skill hierarchy", (r.intelligence?.skills?.hierarchy ?? []).join(" → ") || null],
                ["Primary skill", r.intelligence?.skills?.primary],
                ["Service area", r.intelligence?.skills?.serviceArea],
                ["Experience band", r.intelligence?.experience?.structuredBand?.original],
                ["Narrative experience", r.intelligence?.experience?.narrativeMin?.value != null ? `${r.intelligence.experience.narrativeMin.value}+ yrs` : null],
                ["Location", r.intelligence?.location?.workLocation?.value || r.location],
                ["Delivery", r.intelligence?.location?.deliveryModel?.value || r.workMode],
              ].map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-[var(--ink-muted)]">{k}</dt>
                  <dd>{v || "—"}</dd>
                </Fragment>
              ))}
            </dl>
          </Card>
          <Card title="Independent lifecycle states">
            <dl className="grid grid-cols-[140px_1fr] gap-x-3 gap-y-2 text-[12px]">
              {[
                ["Commercial", r.commercialStatus || r.intelligence?.lifecycle?.commercial?.value],
                ["Demand status", r.demandStatus || r.intelligence?.lifecycle?.demandStatus?.value],
                ["Confirmation", r.confirmationStatus || r.intelligence?.lifecycle?.demandConfirmation?.value],
                ["Fulfilment", r.intelligence?.lifecycle?.demandFulfilment?.value],
                ["Resource proposal", r.proposalStatus || r.intelligence?.lifecycle?.resourceProposal?.value],
                ["Recruitment", r.recruitmentStatus || r.intelligence?.lifecycle?.recruitment?.value],
                ["Allocation", r.intelligence?.lifecycle?.allocation?.value],
              ].map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-[var(--ink-muted)]">{k}</dt>
                  <dd>{v || "—"}</dd>
                </Fragment>
              ))}
            </dl>
            {(r.intelligence?.proposals?.length ?? 0) > 0 && (
              <p className="mt-3 text-[12px] text-[var(--ink-muted)]">
                Associated proposal: {r.intelligence!.proposals![0].resourceName || "—"}
                {r.intelligence!.proposals![0].resourceId ? ` (${r.intelligence!.proposals![0].resourceId})` : ""}
                {r.intelligence!.proposals![0].recalled ? " · recalled" : ""}
              </p>
            )}
          </Card>
          <Card title="Data quality & evidence">
            {(r.intelligence?.quality?.length ?? 0) > 0 ? (
              <ul className="space-y-2 text-[12px]">
                {r.intelligence!.quality!.map((q) => (
                  <li key={q.code + q.message} className={q.severity === "error" ? "text-red-700" : q.severity === "warning" ? "text-amber-700" : "text-[var(--ink-muted)]"}>
                    <span className="font-medium">{q.code}</span> — {q.message}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-[var(--ink-muted)]">No data-quality findings.</p>
            )}
            {(r.intelligence?.ambiguities?.length ?? 0) > 0 && (
              <ul className="mt-3 space-y-1 text-[11px] text-[var(--ink-faint)]">
                {r.intelligence!.ambiguities!.slice(0, 6).map((a) => (
                  <li key={a}>{a}</li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-3">
          <SkillSourceCard
            title="Primary skill"
            column={SKILL_SHEET.primary}
            sheet={primaryText}
            empty="No primary competency on the sheet"
          >
            <div className="flex flex-wrap gap-1">
              {primaryChips.map((s) => (
                <SkillChip
                  key={s.skillId}
                  name={proficiencyLabel(primaryText, s.skill.name, s.minProficiency)}
                  kind="mandatory"
                  title={`from ${s.source.toLowerCase()}`}
                />
              ))}
            </div>
          </SkillSourceCard>
          <SkillSourceCard
            title="Mandatory skills"
            column={SKILL_SHEET.mandatory}
            sheet={mandatoryText}
            empty="No microskills on the sheet"
            actions={
              can("requirement:write") &&
              !editSkills && (
                <button
                  className="text-[12px] text-[var(--accent)]"
                  onClick={() => {
                    setMand(mandatory.map((s) => s.skill.name).join(", "));
                    setDes(desired.map((s) => s.skill.name).join(", "));
                    setEditSkills(true);
                  }}
                >
                  Edit
                </button>
              )
            }
          >
            {editSkills ? (
              <div className="space-y-3">
                <label className="block text-[12px] text-[var(--ink-muted)]">
                  Mandatory
                  <textarea className={inputClass + " mt-1"} rows={3} value={mand} onChange={(e) => setMand(e.target.value)} />
                </label>
                <label className="block text-[12px] text-[var(--ink-muted)]">
                  Desired
                  <textarea className={inputClass + " mt-1"} rows={2} value={des} onChange={(e) => setDes(e.target.value)} />
                </label>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => saveSkills.mutate()} disabled={saveSkills.isPending}>
                    Save & re-match
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setEditSkills(false)}>
                    Cancel
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap gap-1">
                {mandatoryChips.map((s) => (
                  <SkillChip
                    key={s.skillId}
                    name={proficiencyLabel(mandatoryText, s.skill.name, s.minProficiency)}
                    kind="mandatory"
                    title={`from ${s.source.toLowerCase()}`}
                  />
                ))}
                {!mandatoryChips.length && <span className="text-[12px] text-[var(--ink-faint)]">None recorded</span>}
              </div>
            )}
          </SkillSourceCard>
          <SkillSourceCard title="Desired skills" column={SKILL_SHEET.desired} sheet={desiredText} empty="No secondary competency on the sheet">
            <div className="flex flex-wrap gap-1">
              {desired.map((s) => (
                <SkillChip
                  key={s.skillId}
                  name={proficiencyLabel(desiredText, s.skill.name, s.minProficiency)}
                  kind="desired"
                />
              ))}
              {!desired.length && <span className="text-[12px] text-[var(--ink-faint)]">None recorded</span>}
            </div>
          </SkillSourceCard>

          <Card title={`Pipeline · ${r.pipeline.length}`}>
            {r.pipeline.length ? (
              <ul className="space-y-2">
                {r.pipeline.map((p) => (
                  <li key={p.id} className="flex items-center gap-2 rounded-xl border border-[var(--line)] px-3 py-2">
                    <div className="min-w-0 flex-1">
                      <Link to={`/profiles/${p.profile.id}`} className="block truncate text-[13px] font-medium hover:text-[var(--accent)]">
                        {p.profile.name}
                      </Link>
                      <div className="text-[11px] text-[var(--ink-muted)]">
                        {p.profile.employeeId} · {p.owner?.name ?? "—"}
                      </div>
                    </div>
                    {can("pipeline:write") ? (
                      <select
                        value={p.stage}
                        onChange={(e) => moveStage.mutate({ id: p.id, stage: e.target.value as Stage })}
                        className="rounded-md border border-[var(--line)] bg-white px-1.5 py-1 text-[11px]"
                      >
                        {["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED", "REJECTED", "WITHDRAWN"].map((s) => (
                          <option key={s} value={s}>
                            {s.toLowerCase()}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <StageBadge stage={p.stage} />
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-[var(--ink-muted)]">Shortlist or propose profiles from the ranked list.</p>
            )}
            {moveStage.error && <div className="mt-2"><ErrorState error={moveStage.error} /></div>}
          </Card>

          <Card title="Details">
            <dl className="grid grid-cols-[100px_1fr] gap-x-3 gap-y-2 text-[12px]">
              {(
                [
                  ["Account", r.account],
                  ["Project", r.project],
                  ["Unit", r.businessUnit],
                  [
                    "Location",
                    splitLocationPlaces(r.location).length ? (
                      <span className="inline-flex flex-wrap items-center gap-1">
                        <LocationPlaces location={r.location} />
                        {r.country ? <span className="text-[var(--ink-muted)]">· {r.country}</span> : null}
                      </span>
                    ) : (
                      r.country || "—"
                    ),
                  ],
                  ["Work mode", r.workMode],
                  ["Experience", r.experience],
                  ["Grade", r.grade],
                  ["Need by", fmtDate(r.startDate)],
                  ["Source", r.importBatch ? `${r.importBatch.fileName}` : "—"],
                ] as [string, ReactNode][]
              ).map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-[var(--ink-muted)]">{k}</dt>
                  <dd>{v || "—"}</dd>
                </Fragment>
              ))}
            </dl>
            {can("requirement:write") && (
              <div className="mt-4 grid grid-cols-2 gap-2">
                <select className={selectClass} value={r.status} onChange={(e) => patch.mutate({ status: e.target.value })}>
                {Object.entries(REQUIREMENT_STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
                </select>
                <select className={selectClass} value={r.priority} onChange={(e) => patch.mutate({ priority: e.target.value })}>
                  <option>P1</option>
                  <option>P2</option>
                  <option>P3</option>
                </select>
              </div>
            )}
            {r.description && (
              <div className="mt-4 border-t border-[var(--line-soft)] pt-3">
                <button onClick={() => setShowJd((v) => !v)} className="text-[12px] text-[var(--accent)]">
                  {showJd ? "Hide" : "Show"} job description
                </button>
                {showJd && <p className="mt-2 whitespace-pre-wrap text-[12px] leading-relaxed text-[var(--ink-muted)]">{r.description}</p>}
              </div>
            )}
          </Card>
        </div>

        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {(["ALL", "EXACT", "STRONG", "PARTIAL", ...(includeStretch ? ["STRETCH"] : [])] as (Tier | "ALL")[]).map((t) => (
              <button
                key={t}
                onClick={() => setTierFilter(t)}
                className={`rounded-full px-3 py-1 text-[12px] font-medium transition ${tierFilter === t ? "bg-[#1d1d1f] text-white" : "bg-[var(--bg-muted)] text-[var(--ink-muted)] hover:text-[var(--ink)]"}`}
              >
                {t === "ALL" ? "All" : t.charAt(0) + t.slice(1).toLowerCase()}
                <span className="tabular ml-1.5 opacity-70">
                  {t === "ALL" ? (matches.data ? matches.data.mappable + (includeStretch ? counts?.STRETCH ?? 0 : 0) : "…") : counts?.[t] ?? 0}
                </span>
              </button>
            ))}
            <div className="flex-1" />
            <Toggle checked={includeAllocated} onChange={setIncludeAllocated} label="Include allocated" />
            <Toggle checked={includeStretch} onChange={setIncludeStretch} label="Show stretch" />
            <Button size="sm" variant="ghost" onClick={() => setTuning((v) => !v)}>
              <SlidersHorizontal size={13} /> Tune
            </Button>
          </div>
          {criteriaLine(matches.data?.config.sop) && (
            <p className="text-[12px] text-[var(--ink-muted)]">Matching criteria in effect: {criteriaLine(matches.data?.config.sop)}. Set these under Matching settings.</p>
          )}
          {matches.data && (
            <p className="text-[12px] text-[var(--ink-muted)]">
              {matches.data.mappable.toLocaleString()} staffable Exact / Strong / Partial fits
              {typeof matches.data.eligibleSize === "number"
                ? ` from ${matches.data.eligibleSize.toLocaleString()} eligible people`
                : ""}
              {` in a pool of ${matches.data.poolSize.toLocaleString()}`}. Fits are not the same as pool size.
            </p>
          )}
          {matches.data && items.length < (tierFilter === "ALL" ? matches.data.mappable + (includeStretch ? counts?.STRETCH ?? 0 : 0) : (counts?.[tierFilter as Tier] ?? 0)) && (
            <p className="text-[12px] text-[var(--ink-muted)]">
              Showing the best {items.length} in this view.
            </p>
          )}

          {tuning && (
            <Card title="What-if weights" actions={<Button size="sm" variant="ghost" onClick={() => setWeights(null)}>Reset to policy</Button>}>
              <p className="-mt-2 mb-4 text-[12px] text-[var(--ink-muted)]">Re-ranks live for this RGS only. The saved policy is unchanged.</p>
              <div className="grid gap-4 md:grid-cols-3">
                {Object.keys(WEIGHT_LABEL).map((k) => (
                  <label key={k} className="text-[12px]">
                    <div className="flex justify-between">
                      <span>{WEIGHT_LABEL[k]}</span>
                      <span className="tabular font-semibold">{effWeights[k] ?? 0}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={60}
                      value={effWeights[k] ?? 0}
                      onChange={(e) => setWeights({ ...(effWeights as Record<string, number>), [k]: Number(e.target.value) })}
                      className="w-full accent-[#0071e3]"
                    />
                  </label>
                ))}
              </div>
            </Card>
          )}

          <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
            {matches.isLoading ? (
              <Skeleton className="m-4 h-64" />
            ) : !items.length ? (
              <div className="space-y-4 p-8">
                <EmptyState
                  title={matches.data?.items.length ? "No profiles in this tier" : "No staffable fit under current rules"}
                  body={
                    matches.data?.items.length
                      ? "Pick another tier above."
                      : `Nobody in the ${matches.data?.eligibleSize?.toLocaleString() ?? matches.data?.poolSize?.toLocaleString() ?? "—"} eligible people is an Exact, Strong, or Partial fit. That is not the same as an empty talent pool — open reasons below, try including allocated or stretch, or review mandatory skills.`
                  }
                />
                {!matches.data?.items.length && (matches.data?.blockers?.length ?? 0) > 0 && (
                  <div className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] px-4 py-3">
                    <div className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">Why people were excluded</div>
                    <ul className="mt-2 space-y-1.5">
                      {matches.data!.blockers!.map((b) => (
                        <li key={b.reason} className="flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="text-[var(--ink)]">{b.reason}</span>
                          <span className="tabular shrink-0 text-[var(--ink-muted)]">{b.count.toLocaleString()}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <table className="w-full">
                <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
                  <tr>
                    <th className={th + " w-8"} />
                    <th className={th}>#</th>
                    <th className={th}>Profile</th>
                    <th className={th}>Fit</th>
                    <th className={th}>Skills</th>
                    <th className={th}>Availability</th>
                    <th className={th + " text-right"}>Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-soft)]">
                  {items.map((m) => (
                    <Fragment key={m.profileId}>
                      <tr className="table-row">
                        <td className={td}>
                          <button onClick={() => setOpen(open === m.profileId ? null : m.profileId)} className="text-[var(--ink-muted)] hover:text-[var(--ink)]">
                            {open === m.profileId ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                          </button>
                        </td>
                        <td className={td + " tabular text-[var(--ink-muted)]"}>{m.rank}</td>
                        <td className={td}>
                          <div className="flex items-center gap-3">
                            <Avatar name={m.profile.name} size={32} />
                            <div>
                              <Link to={`/profiles/${m.profile.id}`} className="whitespace-nowrap font-semibold hover:text-[var(--accent)]">
                                {m.profile.name}
                              </Link>
                              <div className="text-[11px] text-[var(--ink-muted)]">
                                <span className="font-mono">{m.profile.employeeId}</span> · {m.profile.grade} · {m.profile.totalExperience ?? "—"} yrs · {m.profile.location}
                              </div>
                            </div>
                          </div>
                          {rationale.get(m.profile.employeeId) && (
                            <div className="mt-2 max-w-md rounded-lg bg-[#f3f8fe] px-2.5 py-1.5 text-[12px] text-[#0058ae]">
                              <Sparkles size={11} className="mr-1 inline" />
                              {rationale.get(m.profile.employeeId)}
                            </div>
                          )}
                        </td>
                        <td className={td}>
                          <ScoreBar score={m.score} tier={m.tier} width={70} />
                          <div className="mt-1.5">
                            <TierBadge tier={m.tier} />
                          </div>
                        </td>
                        <td className={td}>
                          <div className="flex max-w-[520px] flex-wrap gap-1">
                            {m.matched.map((s) => (
                              <SkillChip key={s} name={s} kind="matched" />
                            ))}
                            {m.partial.map((s) => (
                              <SkillChip key={s} name={s} kind="partial" />
                            ))}
                            {m.gaps.map((s) => (
                              <SkillChip key={s} name={s} kind="gap" />
                            ))}
                          </div>
                          {m.flags.length > 0 && (
                            <div className="mt-1 max-w-[520px] truncate text-[11px] text-amber-700" title={m.flags.join(" · ")}>
                              ⚑ {m.flags[0]}
                              {m.flags.length > 1 && <span className="text-[var(--ink-muted)]"> +{m.flags.length - 1} more</span>}
                            </div>
                          )}
                        </td>
                        <td className={td}>
                          <AvailabilityBadge status={m.profile.status} from={m.profile.availableFrom} />
                        </td>
                        <td className={td + " whitespace-nowrap text-right"}>
                          {m.pipeline ? (
                            <StageBadge stage={m.pipeline.stage} />
                          ) : can("pipeline:write") ? (
                            <div className="flex justify-end gap-1">
                              <Button size="sm" variant="ghost" disabled={addToPipeline.isPending} onClick={() => addToPipeline.mutate({ profileId: m.profileId, stage: "SHORTLISTED", score: m.score })}>
                                Shortlist
                              </Button>
                              <Button size="sm" disabled={addToPipeline.isPending} onClick={() => addToPipeline.mutate({ profileId: m.profileId, stage: "PROPOSED", score: m.score })}>
                                Propose
                              </Button>
                            </div>
                          ) : null}
                        </td>
                      </tr>
                      {open === m.profileId && (
                        <tr>
                          <td colSpan={7} className="p-0">
                            <Breakdown m={m} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            )}
          </div>
          {addToPipeline.error && <ErrorState error={addToPipeline.error} />}
          <div className="text-[11px] text-[var(--ink-faint)]">
            Ranked live against {matches.data?.poolSize ?? "…"} active profiles. Exact = every mandatory skill held directly, experience in range, available by the start date.
          </div>
        </div>
    </div>
  );
}
