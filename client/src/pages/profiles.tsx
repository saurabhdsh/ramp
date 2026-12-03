import { Fragment, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, qs } from "../lib/api";
import type { Availability, Stage, Tier } from "../lib/types";
import { useAuth } from "../stores/auth";
import {
  AvailabilityBadge, Avatar, Button, Card, EmptyState, ErrorState, MetricCard, PageHeader, Pager, PriorityBadge, ScoreBar, Skeleton,
  SkillChip, StageBadge, TierBadge, fmtDate, inputClass, selectClass, td, th,
} from "../components/ui";

type ProfileRow = {
  id: string; employeeId: string; name: string; grade: string | null; designation: string | null; totalExperience: number | null; location: string | null;
  status: Availability; availableFrom: string | null; skills: { name: string; proficiency: number; isPrimary: boolean }[]; rgsMatches: number;
  engagements: { stage: Stage; rgsId: string }[];
};

export function ProfilesPage() {
  const [params, setParams] = useSearchParams();
  const nav = useNavigate();
  const [q, setQ] = useState(params.get("q") ?? "");
  const [skill, setSkill] = useState(params.get("skill") ?? "");
  const status = params.get("status") ?? "";
  const page = Number(params.get("page") ?? 1);
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    if (k !== "page") next.delete("page");
    setParams(next, { replace: true });
  };
  const list = useQuery({
    queryKey: ["profiles", params.toString()],
    queryFn: () =>
      api<{ total: number; page: number; pageSize: number; items: ProfileRow[] }>(
        `/api/profiles?${qs({ q: params.get("q") ?? "", skill: params.get("skill") ?? "", status, location: params.get("location") ?? "", page })}`,
      ),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Supply"
        title="Talent pool"
        subtitle="Deployable profiles with normalised skills. Open a profile to see which RGS it fits best."
        actions={
          <Link to="/imports">
            <Button variant="ghost">Import pool sheet</Button>
          </Link>
        }
      />
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const next = new URLSearchParams(params);
          q ? next.set("q", q) : next.delete("q");
          skill ? next.set("skill", skill) : next.delete("skill");
          next.delete("page");
          setParams(next, { replace: true });
        }}
      >
        <input className={inputClass + " w-72"} placeholder="Name, employee ID, designation…" value={q} onChange={(e) => setQ(e.target.value)} />
        <input className={inputClass + " w-56"} placeholder="Skill (e.g. k8s, ReactJS)" value={skill} onChange={(e) => setSkill(e.target.value)} />
        <select className={selectClass + " w-44"} value={status} onChange={(e) => set("status", e.target.value)}>
          <option value="">Any availability</option>
          <option value="BENCH">Bench</option>
          <option value="RELEASING">Releasing</option>
          <option value="ALLOCATED">Allocated</option>
          <option value="NOTICE">Notice</option>
          <option value="UNAVAILABLE">Unavailable</option>
        </select>
        <Button variant="ghost">Apply</Button>
      </form>

      {list.isLoading ? (
        <Skeleton className="h-96" />
      ) : list.error ? (
        <ErrorState error={list.error} />
      ) : !list.data!.items.length ? (
        <EmptyState title="No profiles" body="Import a talent pool sheet, or loosen the filters." />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
          <table className="w-full">
            <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
              <tr>
                <th className={th}>Profile</th>
                <th className={th}>Skills</th>
                <th className={th}>Grade / exp</th>
                <th className={th}>Location</th>
                <th className={th}>Availability</th>
                <th className={th}>RGS fits</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {list.data!.items.map((p) => (
                <tr key={p.id} className="table-row cursor-pointer" onClick={() => nav(`/profiles/${p.id}`)}>
                  <td className={td}>
                    <div className="flex items-center gap-3">
                      <Avatar name={p.name} size={32} />
                      <div>
                        <div className="font-semibold">{p.name}</div>
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          <span className="font-mono">{p.employeeId}</span> · {p.designation}
                        </div>
                      </div>
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex max-w-[380px] flex-wrap gap-1">
                      {p.skills.map((s) => (
                        <SkillChip key={s.name} name={s.name} kind={s.isPrimary ? "mandatory" : "neutral"} title={`L${s.proficiency}`} />
                      ))}
                    </div>
                  </td>
                  <td className={td}>
                    {p.grade} <span className="text-[var(--ink-muted)]">· {p.totalExperience ?? "—"} yrs</span>
                  </td>
                  <td className={td}>{p.location}</td>
                  <td className={td}>
                    <AvailabilityBadge status={p.status} from={p.availableFrom} />
                    {p.engagements.map((e) => (
                      <div key={e.rgsId} className="mt-1 text-[11px] text-[var(--ink-muted)]">
                        {e.stage.toLowerCase()} · {e.rgsId}
                      </div>
                    ))}
                  </td>
                  <td className={td + " tabular"}>{p.rgsMatches}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="border-t border-[var(--line)] px-4 pb-3">
            <Pager page={list.data!.page} pageSize={list.data!.pageSize} total={list.data!.total} onPage={(p) => set("page", String(p))} />
          </div>
        </div>
      )}
    </div>
  );
}

function sheetCell(raw: Record<string, unknown> | null | undefined, key: string): string | null {
  const v = raw?.[key];
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || /^(not available|n\/a|na|nil|none|tbd|-)$/i.test(s)) return null;
  return s;
}

type ProfileDetail = {
  id: string; employeeId: string; name: string; email: string | null; grade: string | null; designation: string | null; totalExperience: number | null;
  location: string | null; country: string | null; status: Availability; availableFrom: string | null; currentProject: string | null; certifications: string[];
  summary: string | null; primarySkillRaw: string | null; skillsRaw: string | null; isActive: boolean;
  raw: Record<string, unknown> | null;
  skills: { id: string; proficiency: number; years: number | null; isPrimary: boolean; skill: { name: string; category: string } }[];
  pipeline: { id: string; stage: Stage; updatedAt: string; requirement: { id: string; rgsId: string; title: string; status: string } }[];
  fits: { requirementId: string; rgsId: string; title: string; account: string | null; priority: string; score: number; tier: Tier; gaps: string[]; matched: string[]; flags: string[] }[];
  importBatch: { fileName: string; createdAt: string } | null;
};

export function ProfileDetailPage() {
  const { id } = useParams();
  const qc = useQueryClient();
  const { can } = useAuth();
  const p = useQuery({ queryKey: ["profile", id], queryFn: () => api<ProfileDetail>(`/api/profiles/${id}`) });
  const patch = useMutation({
    mutationFn: (body: Record<string, unknown>) => api(`/api/profiles/${p.data!.id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["profile", id] }),
  });
  const shortlist = useMutation({
    mutationFn: (b: { requirementId: string; score: number }) =>
      api("/api/pipeline", { method: "POST", body: JSON.stringify({ requirementId: b.requirementId, profileId: p.data!.id, stage: "SHORTLISTED", score: b.score }) }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["profile", id] });
      qc.invalidateQueries({ queryKey: ["pipeline"] });
    },
  });
  if (p.isLoading) return <Skeleton className="h-96" />;
  if (p.error) return <ErrorState error={p.error} />;
  const d = p.data!;
  const inPipeline = new Set(d.pipeline.map((x) => x.requirement.id));
  const byCat = d.skills.reduce<Record<string, ProfileDetail["skills"]>>((acc, s) => {
    (acc[s.skill.category] ??= []).push(s);
    return acc;
  }, {});

  return (
    <div className="space-y-6">
      <div className="text-[12px] text-[var(--ink-muted)]">
        <Link to="/profiles" className="hover:text-[var(--ink)]">Talent pool</Link> / {d.employeeId}
      </div>
      <div className="flex flex-wrap items-center gap-5">
        <Avatar name={d.name} size={64} />
        <div className="flex-1">
          <div className="text-[11px] uppercase tracking-[0.18em] text-[var(--ink-muted)]">
            {d.employeeId} · {d.designation}
          </div>
          <h1 className="text-[32px] font-semibold tracking-tightish">{d.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-[var(--ink-muted)]">
            <AvailabilityBadge status={d.status} from={d.availableFrom} />
            <span>
              Grade {d.grade ?? "—"} · {d.totalExperience ?? "—"} yrs · {d.location}
              {d.country ? `, ${d.country}` : ""} · {d.email}
            </span>
          </div>
        </div>
        {can("profile:write") && (
          <div className="flex items-center gap-2">
            <select className={selectClass + " w-40"} value={d.status} onChange={(e) => patch.mutate({ status: e.target.value })}>
              {["BENCH", "RELEASING", "ALLOCATED", "NOTICE", "UNAVAILABLE"].map((s) => (
                <option key={s} value={s}>
                  {s.toLowerCase()}
                </option>
              ))}
            </select>
            <input
              type="date"
              className={inputClass + " w-40"}
              value={d.availableFrom ? d.availableFrom.slice(0, 10) : ""}
              onChange={(e) => patch.mutate({ availableFrom: e.target.value || null })}
              title="Available from"
            />
          </div>
        )}
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card title="Best-fit open RGS">
          {d.fits.length ? (
            <table className="w-full">
              <thead>
                <tr className="border-b border-[var(--line)]">
                  <th className={th}>RGS</th>
                  <th className={th}>Fit</th>
                  <th className={th}>Gaps</th>
                  <th className={th} />
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-soft)]">
                {d.fits.map((f) => (
                  <tr key={f.requirementId}>
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <PriorityBadge priority={f.priority} />
                        <Link to={`/requirements/${f.requirementId}`} className="font-mono font-semibold text-[var(--accent)]">
                          {f.rgsId}
                        </Link>
                      </div>
                      <div className="mt-0.5">
                        {f.title} <span className="text-[var(--ink-muted)]">· {f.account}</span>
                      </div>
                      {f.flags.length > 0 && <div className="mt-0.5 text-[11px] text-amber-700">⚑ {f.flags.join(" · ")}</div>}
                    </td>
                    <td className={td}>
                      <ScoreBar score={f.score} tier={f.tier} width={70} />
                      <div className="mt-1">
                        <TierBadge tier={f.tier} />
                      </div>
                    </td>
                    <td className={td}>
                      <div className="flex flex-wrap gap-1">
                        {f.gaps.length ? f.gaps.map((g) => <SkillChip key={g} name={g} kind="gap" />) : <span className="text-[12px] text-emerald-700">None</span>}
                      </div>
                    </td>
                    <td className={td + " text-right"}>
                      {inPipeline.has(f.requirementId) ? (
                        <span className="text-[12px] text-[var(--ink-muted)]">In pipeline</span>
                      ) : (
                        can("pipeline:write") && (
                          <Button size="sm" variant="ghost" onClick={() => shortlist.mutate({ requirementId: f.requirementId, score: f.score })}>
                            Shortlist
                          </Button>
                        )
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-[13px] text-[var(--ink-muted)]">This profile doesn't meet the mandatory skills of any active RGS right now.</p>
          )}
          {shortlist.error && <ErrorState error={shortlist.error} />}
        </Card>

        <div className="space-y-4">
          {(
            [
              ["Primary skill", "Primary Competency", sheetCell(d.raw, "Primary Competency") ?? d.primarySkillRaw],
              ["Secondary skills", "Secondary Competency", sheetCell(d.raw, "Secondary Competency") ?? d.skillsRaw],
              ["Assessed & trained", "Assessed & Trained", sheetCell(d.raw, "Assessed & Trained") ?? (d.certifications.join("; ") || null)],
            ] as const
          ).map(([title, column, text]) => (
            <Card key={column} title={title}>
              <div className="mb-2 text-[11px] font-medium text-[var(--ink-muted)]">{column}</div>
              <p className="text-[13px] leading-snug">{text ?? <span className="text-[var(--ink-faint)]">Not on the sheet</span>}</p>
            </Card>
          ))}
          <Card title={`Skills · ${d.skills.length}`}>
            <div className="space-y-3">
              {Object.entries(byCat).map(([cat, ss]) => (
                <div key={cat}>
                  <div className="mb-1 text-[11px] text-[var(--ink-muted)]">{cat}</div>
                  <div className="space-y-1">
                    {ss.map((s) => (
                      <div key={s.id} className="flex items-center gap-2 text-[12px]">
                        <span className={`w-36 truncate ${s.isPrimary ? "font-semibold" : ""}`}>{s.skill.name}</span>
                        <div className="flex gap-0.5">
                          {[1, 2, 3, 4, 5].map((i) => (
                            <span key={i} className="h-1.5 w-4 rounded-full" style={{ background: i <= s.proficiency ? "#0071e3" : "var(--bg-muted)" }} />
                          ))}
                        </div>
                        <span className="text-[11px] text-[var(--ink-muted)]">{s.years ? `${s.years}y` : ""}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </Card>
          <Card title="Pipeline history">
            {d.pipeline.length ? (
              <ul className="space-y-2 text-[12px]">
                {d.pipeline.map((e) => (
                  <li key={e.id} className="flex items-center justify-between gap-2">
                    <Link to={`/requirements/${e.requirement.id}`} className="truncate hover:text-[var(--accent)]">
                      <span className="font-mono">{e.requirement.rgsId}</span> {e.requirement.title}
                    </Link>
                    <StageBadge stage={e.stage} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-[12px] text-[var(--ink-muted)]">Not in any pipeline.</p>
            )}
          </Card>
          <Card title="Profile">
            <dl className="grid grid-cols-[110px_1fr] gap-x-3 gap-y-2 text-[12px]">
              {[
                ["Current project", d.currentProject],
                ["Available from", fmtDate(d.availableFrom)],
                ["Certifications", d.certifications.join(", ")],
                ["Summary", d.summary],
                ["Source", d.importBatch?.fileName],
              ].map(([k, v]) => (
                <Fragment key={k}>
                  <dt className="text-[var(--ink-muted)]">{k}</dt>
                  <dd>{v || "—"}</dd>
                </Fragment>
              ))}
            </dl>
          </Card>
        </div>
      </div>
    </div>
  );
}

type PipePerson = { id: string; employeeId: string; name: string; grade: string | null; location: string | null; status: Availability };
type PipeRow = {
  id: string; stage: Stage; updatedAt: string; scoreAtAdd: number | null; notes: string | null;
  profile: PipePerson;
  requirement: { id: string; rgsId: string; title: string; account: string | null; priority: string; status?: string };
  owner: { name: string } | null;
};
type BoardCard = {
  id: string; rgsId: string; title: string; account: string | null; priority: string; status: string;
  open: number; positions: number; location: string | null; workMode: string | null;
  exact: number; strong: number; partial: number; mappable: number;
  people: { id: string; stage: Stage; scoreAtAdd: number | null; profile: PipePerson }[];
};
type Board = {
  counts: { open: number; inProgress: number; proposed: number; seats: number; mappable: number; people: Record<string, number> };
  columns: { OPEN: BoardCard[]; SOURCING: BoardCard[]; PROPOSED: BoardCard[] };
};

const RGS_COLUMNS: { key: keyof Board["columns"]; label: string; hint: string }[] = [
  { key: "OPEN", label: "Open", hint: "Requirement status: Open" },
  { key: "SOURCING", label: "In progress", hint: "Requirement status: In Progress" },
  { key: "PROPOSED", label: "Proposed", hint: "Requirement status: Proposed" },
];
const PERSON_STAGES: Stage[] = ["SHORTLISTED", "PROPOSED", "INTERVIEW", "SELECTED", "REJECTED", "WITHDRAWN"];

export function PipelinePage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [q, setQ] = useState("");
  const board = useQuery({ queryKey: ["pipeline", "board"], queryFn: () => api<Board>("/api/pipeline/board") });
  const people = useQuery({ queryKey: ["pipeline", "people"], queryFn: () => api<PipeRow[]>("/api/pipeline") });
  const move = useMutation({
    mutationFn: (b: { id: string; stage: Stage }) => api(`/api/pipeline/${b.id}`, { method: "PATCH", body: JSON.stringify({ stage: b.stage }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["pipeline"] }),
  });
  const needle = q.trim().toLowerCase();
  const columns = useMemo(() => {
    const src = board.data?.columns;
    if (!src) return null;
    if (!needle) return src;
    const hit = (c: BoardCard) =>
      [c.rgsId, c.title, c.account, c.location, ...c.people.flatMap((p) => [p.profile.name, p.profile.employeeId])].some((v) => v?.toLowerCase().includes(needle));
    return { OPEN: src.OPEN.filter(hit), SOURCING: src.SOURCING.filter(hit), PROPOSED: src.PROPOSED.filter(hit) };
  }, [board.data, needle]);

  if (board.isLoading || people.isLoading) return <Skeleton className="h-96" />;
  if (board.error) return <ErrorState error={board.error} />;
  if (people.error) return <ErrorState error={people.error} />;
  const counts = board.data!.counts;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Fulfilment"
        title="Pipeline"
        subtitle="Open, in progress, and proposed RGS from the sheet, and the people shortlisted against them."
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Link to="/requirements?status=OPEN" className="block"><MetricCard label="Open" value={counts.open} hint="Not yet being worked" /></Link>
        <Link to="/requirements?status=SOURCING" className="block"><MetricCard label="In progress" value={counts.inProgress} hint="Sourcing from the talent pool" /></Link>
        <Link to="/requirements?status=PROPOSED" className="block"><MetricCard label="Proposed" value={counts.proposed} hint="A person has been proposed" /></Link>
        <MetricCard label="Can be mapped" value={counts.mappable} hint={`Exact or strong fit, each person once · ${counts.seats} open seats`} tone={counts.mappable ? "good" : undefined} />
      </div>
      <input className={inputClass + " w-full max-w-md"} placeholder="Search an RGS, account, or person…" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="grid items-start gap-4 xl:grid-cols-3">
        {RGS_COLUMNS.map((col) => {
          const cards = columns?.[col.key] ?? [];
          return (
            <section key={col.key} className="rounded-2xl bg-[var(--bg-muted)] p-3">
              <div className="mb-3 flex items-center justify-between px-1">
                <div>
                  <div className="text-[13px] font-semibold">{col.label}</div>
                  <div className="text-[11px] text-[var(--ink-muted)]">{col.hint}</div>
                </div>
                <span className="tabular text-[12px] text-[var(--ink-muted)]">{cards.length}</span>
              </div>
              <div className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
                {cards.map((c) => (
                  <div key={c.id} className="rounded-xl border border-[var(--line)] bg-white p-3">
                    <div className="flex items-center gap-2">
                      <PriorityBadge priority={c.priority} />
                      <Link to={`/requirements/${c.id}`} className="font-mono text-[13px] font-semibold text-[var(--accent)]">{c.rgsId}</Link>
                      <span className="ml-auto tabular text-[11px] text-[var(--ink-muted)]">{c.open} open</span>
                    </div>
                    <div className="mt-1 text-[13px] font-medium leading-snug">{c.title}</div>
                    <div className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">{[c.account, c.location].filter(Boolean).join(" · ") || "—"}</div>
                    <div className="mt-2 text-[11px] text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink)]">{c.mappable}</span> can be mapped
                      <span className="text-[var(--ink-faint)]"> · {c.exact} exact · {c.strong} strong{c.partial ? ` · ${c.partial} partial` : ""}</span>
                    </div>
                    {c.people.length > 0 && (
                      <ul className="mt-2 space-y-1 border-t border-[var(--line-soft)] pt-2">
                        {c.people.map((p) => (
                          <li key={p.id} className="flex items-center gap-2 text-[12px]">
                            <Link to={`/profiles/${p.profile.id}`} className="min-w-0 flex-1 truncate font-medium hover:text-[var(--accent)]">{p.profile.name}</Link>
                            <StageBadge stage={p.stage} />
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
                {!cards.length && <div className="px-1 py-6 text-center text-[12px] text-[var(--ink-muted)]">No RGS in this stage.</div>}
              </div>
            </section>
          );
        })}
      </div>

      <div className="space-y-3">
        <h2 className="text-[13px] font-semibold">People moving through an RGS</h2>
        {!people.data!.length ? (
          <EmptyState title="No one is shortlisted yet" body="Open an RGS and shortlist a person, or apply the allocation plan. The columns above are the RGS statuses from the sheet." />
        ) : (
          <div className="grid items-start gap-3 xl:grid-cols-3 2xl:grid-cols-6">
            {PERSON_STAGES.map((s) => {
              const col = people.data!.filter((r) => r.stage === s);
              return (
                <section key={s} className="rounded-2xl bg-[var(--bg-muted)] p-3">
                  <div className="mb-3 flex items-center justify-between px-1">
                    <StageBadge stage={s} />
                    <span className="tabular text-[12px] text-[var(--ink-muted)]">{col.length}</span>
                  </div>
                  <div className="max-h-[50vh] space-y-2 overflow-y-auto">
                    {col.map((r) => (
                      <div key={r.id} className="rounded-xl border border-[var(--line)] bg-white p-3">
                        <Link to={`/profiles/${r.profile.id}`} className="block text-[13px] font-semibold hover:text-[var(--accent)]">{r.profile.name}</Link>
                        <div className="text-[11px] text-[var(--ink-muted)]">{r.profile.employeeId} · {r.profile.grade} · {r.profile.location}</div>
                        <div className="mt-2 flex items-center gap-1.5 text-[11px]">
                          <PriorityBadge priority={r.requirement.priority} />
                          <Link to={`/requirements/${r.requirement.id}`} className="truncate font-mono text-[var(--accent)]">{r.requirement.rgsId}</Link>
                        </div>
                        <div className="mt-0.5 truncate text-[11px] text-[var(--ink-muted)]">{r.requirement.title}</div>
                        <div className="mt-1 text-[10px] text-[var(--ink-faint)]">
                          {r.scoreAtAdd != null ? `fit ${r.scoreAtAdd.toFixed(0)} · ` : ""}
                          {r.owner?.name} · {fmtDate(r.updatedAt)}
                        </div>
                        {can("pipeline:write") && (
                          <select
                            className={selectClass + " mt-2 w-full"}
                            value={r.stage}
                            onChange={(e) => move.mutate({ id: r.id, stage: e.target.value as Stage })}
                          >
                            {PERSON_STAGES.map((st) => (
                              <option key={st} value={st}>{st.charAt(0) + st.slice(1).toLowerCase()}</option>
                            ))}
                          </select>
                        )}
                      </div>
                    ))}
                    {!col.length && <div className="px-1 py-4 text-center text-[12px] text-[var(--ink-faint)]">None</div>}
                  </div>
                </section>
              );
            })}
          </div>
        )}
        {move.error && <ErrorState error={move.error} />}
      </div>
    </div>
  );
}
