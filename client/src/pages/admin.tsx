import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../stores/auth";
import { Link } from "react-router-dom";
import { Button, Card, ErrorState, Field, MetricCard, PageHeader, PriorityBadge, Skeleton, SkillChip, TierBadge, Toggle, inputClass, selectClass, td, th } from "../components/ui";
import type { Tier } from "../lib/types";

/* ── Skill taxonomy ───────────────────────────────────────────────── */

type SkillRow = {
  id: string; name: string; category: string; aliases: string[]; parent: { id: string; name: string } | null; needsReview: boolean;
  related: { id: string; name: string; weight: number }[]; profiles: number; requirements: number;
};

type SkillStats = { total: number; needsReview: number; uncategorized: number; onOpenRgs: number };

export function TaxonomyPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [q, setQ] = useState("");
  const [review, setReview] = useState(false);
  const [category, setCategory] = useState("");
  const [edit, setEdit] = useState<SkillRow | null>(null);
  const stats = useQuery({ queryKey: ["skills-stats"], queryFn: () => api<SkillStats>("/api/skills/stats") });
  // Default list = confirmed taxonomy. Toggle shows the sheet-created review backlog.
  const list = useQuery({
    queryKey: ["skills", q, review],
    queryFn: () =>
      api<SkillRow[]>(
        `/api/skills?q=${encodeURIComponent(q)}&needsReview=${review ? "true" : "false"}&take=${review ? 2000 : 1000}`,
      ),
  });
  const parents = useQuery({
    queryKey: ["skills-parents"],
    queryFn: () => api<SkillRow[]>(`/api/skills?needsReview=false&take=1000`),
  });
  const reviewCount = stats.data?.needsReview ?? 0;
  const categories = [...new Set((review ? list.data : parents.data)?.map((s) => s.category) ?? [])].sort();
  const shown = (list.data ?? []).filter((s) => !category || s.category === category);
  const editorSkills = parents.data ?? list.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Skill taxonomy"
        subtitle="One skill for every spelling on the sheets. K8s, Kubernetes and kube are the same skill. Counts are available people and open RGS."
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Skills" value={stats.isLoading ? "—" : stats.data?.total ?? "—"} />
        <MetricCard
          label="Needs review"
          value={stats.isLoading ? "—" : reviewCount}
          tone={reviewCount ? "warn" : "good"}
          hint="Created from a sheet and not confirmed"
        />
        <MetricCard label="Uncategorized" value={stats.isLoading ? "—" : stats.data?.uncategorized ?? "—"} />
        <MetricCard
          label="On open RGS"
          value={stats.isLoading ? "—" : stats.data?.onOpenRgs ?? "—"}
          hint="Used as a mandatory or desired skill"
        />
      </div>
      <p className="text-[12px] text-[var(--ink-muted)]">
        The list below shows the <span className="font-medium text-[var(--ink)]">confirmed taxonomy</span> by default. Turn on{" "}
        <span className="font-medium text-[var(--ink)]">Needs review</span> to work through sheet-created duplicates (for example Core Java E2 or Digital : Kubernetes) — merge them into the canonical skill.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <input className={inputClass + " w-72"} placeholder="Name, alias, or category…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={selectClass + " w-52"} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Any category</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <Toggle checked={review} onChange={setReview} label={`Needs review (${reviewCount.toLocaleString()})`} />
      </div>
      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
          {list.isLoading ? (
            <Skeleton className="m-4 h-64" />
          ) : list.error ? (
            <div className="p-4"><ErrorState error={list.error} /></div>
          ) : (
            <table className="w-full">
              <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
                <tr>
                  <th className={th}>Skill</th>
                  <th className={th}>Aliases</th>
                  <th className={th}>Parent</th>
                  <th className={th}>Transferable</th>
                  <th className={th}>Available · open RGS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--line-soft)]">
                {!shown.length && (
                  <tr>
                    <td className={td} colSpan={5}>No skill matches.</td>
                  </tr>
                )}
                {shown.map((s) => (
                  <tr key={s.id} className={`table-row cursor-pointer ${edit?.id === s.id ? "bg-[var(--bg-raised)]" : ""}`} onClick={() => setEdit(s)}>
                    <td className={td}>
                      <div className="font-medium">
                        {s.name} {s.needsReview && <span className="chip ml-1 bg-amber-50 text-amber-700">review</span>}
                      </div>
                      <div className="text-[11px] text-[var(--ink-muted)]">{s.category}</div>
                    </td>
                    <td className={td}>
                      <div className="flex max-w-[260px] flex-wrap gap-1">
                        {s.aliases.slice(0, 6).map((a) => (
                          <SkillChip key={a} name={a} />
                        ))}
                        {s.aliases.length > 6 && <span className="text-[11px] text-[var(--ink-muted)]">+{s.aliases.length - 6}</span>}
                      </div>
                    </td>
                    <td className={td + " text-[var(--ink-muted)]"}>{s.parent?.name ?? "—"}</td>
                    <td className={td}>
                      <div className="text-[11px] text-[var(--ink-muted)]">{s.related.map((r) => `${r.name} ${Math.round(r.weight * 100)}%`).join(", ") || "—"}</div>
                    </td>
                    <td className={td + " tabular text-[12px] text-[var(--ink-muted)]"}>
                      {s.profiles} available · {s.requirements} open RGS
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div>
          {edit && can("skill:write") ? (
            <SkillEditor
              key={edit.id}
              skill={edit}
              all={editorSkills}
              onSaved={() => {
                qc.invalidateQueries({ queryKey: ["skills"] });
                qc.invalidateQueries({ queryKey: ["skills-stats"] });
                qc.invalidateQueries({ queryKey: ["skills-parents"] });
                setEdit(null);
              }}
            />
          ) : (
            <Card title="Edit a skill">
              <p className="text-[12px] text-[var(--ink-muted)]">
                Select a skill to edit its aliases, parent, category, transferable skills, or merge a duplicate into it.
              </p>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}

function SkillEditor({ skill, all, onSaved }: { skill: SkillRow; all: SkillRow[]; onSaved: () => void }) {
  const [name, setName] = useState(skill.name);
  const [category, setCategory] = useState(skill.category);
  const [aliases, setAliases] = useState(skill.aliases.join(", "));
  const [parentId, setParentId] = useState(skill.parent?.id ?? "");
  const [mergeInto, setMergeInto] = useState("");
  const [relTo, setRelTo] = useState("");
  const [relW, setRelW] = useState(0.5);
  const save = useMutation({
    mutationFn: () =>
      api(`/api/skills/${skill.id}`, {
        method: "PATCH",
        body: JSON.stringify({ name, category, aliases: aliases.split(",").map((a) => a.trim()).filter(Boolean), parentId: parentId || null, needsReview: false }),
      }),
    onSuccess: onSaved,
  });
  const merge = useMutation({ mutationFn: () => api(`/api/skills/${skill.id}/merge`, { method: "POST", body: JSON.stringify({ intoId: mergeInto }) }), onSuccess: onSaved });
  const relate = useMutation({ mutationFn: () => api(`/api/skills/relations`, { method: "POST", body: JSON.stringify({ fromId: skill.id, toId: relTo, weight: relW }) }), onSuccess: onSaved });
  const cats = [...new Set(all.map((s) => s.category))].sort();
  const others = all.filter((s) => s.id !== skill.id).sort((a, b) => a.name.localeCompare(b.name));
  return (
    <Card title={`Edit · ${skill.name}`}>
      <div className="space-y-3">
        <Field label="Canonical name">
          <input className={inputClass} value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Category">
          <input className={inputClass} list="cats" value={category} onChange={(e) => setCategory(e.target.value)} />
          <datalist id="cats">
            {cats.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
        <Field label="Aliases (comma separated)" hint="Every spelling seen in sheets that should resolve to this skill.">
          <textarea className={inputClass} rows={3} value={aliases} onChange={(e) => setAliases(e.target.value)} />
        </Field>
        <Field label="Parent skill" hint="Having a child skill counts as 90% of the parent (e.g. AWS Lambda → AWS).">
          <select className={selectClass} value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">— none —</option>
            {others.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Button onClick={() => save.mutate()} disabled={save.isPending} className="w-full">
          Save {skill.needsReview ? "& mark reviewed" : ""}
        </Button>
        {save.error && <ErrorState error={save.error} />}

        <div className="border-t border-[var(--line-soft)] pt-3">
          <div className="mb-2 text-[12px] font-semibold">Add transferable skill</div>
          <div className="flex gap-2">
            <select className={selectClass} value={relTo} onChange={(e) => setRelTo(e.target.value)}>
              <option value="">Choose skill…</option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <input type="number" min={0.05} max={0.95} step={0.05} className={inputClass + " w-20"} value={relW} onChange={(e) => setRelW(Number(e.target.value))} />
            <Button variant="ghost" disabled={!relTo || relate.isPending} onClick={() => relate.mutate()}>
              Add
            </Button>
          </div>
        </div>
        <div className="border-t border-[var(--line-soft)] pt-3">
          <div className="mb-2 text-[12px] font-semibold">Merge this skill into…</div>
          <div className="flex gap-2">
            <select className={selectClass} value={mergeInto} onChange={(e) => setMergeInto(e.target.value)}>
              <option value="">Choose canonical skill…</option>
              {others.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <Button variant="danger" disabled={!mergeInto || merge.isPending} onClick={() => confirm(`Merge “${skill.name}” into the selected skill? Its aliases move across and it is deleted.`) && merge.mutate()}>
              Merge
            </Button>
          </div>
        </div>
      </div>
    </Card>
  );
}

/* ── Matching settings ─────────────────────────────────────────────── */

type SopRules = {
  location: "flexible" | "same_country" | "same_city";
  grade: "flexible" | "within_bands" | "exact";
  gradeBands: 1 | 2;
  experience: "flexible" | "in_band" | "tolerance";
  experienceYears: number;
  mandatoryDirectOnly: boolean;
  minProficiency: number | null;
  pool: "standard" | "bench_releasing" | "bench_only";
};
type SopDocument = { fileName: string; uploadedAt: string; excerpt: string; rulesRead: string[]; notApplied: string[] };
type NoFitRecovery = {
  enabled: boolean;
  sop: SopRules;
  minMandatoryCoverage: number;
  includeAllocated: boolean;
  includeStretch: boolean;
};
type Config = {
  weights: Record<string, number>; thresholds: { exact: number; strong: number; partial: number }; minMandatoryCoverage: number; gradeLadder: string[];
  releaseWindowDays: number; includeAllocated: boolean; includeStretch: boolean;
  sop: SopRules; sopDocument: SopDocument | null;
  noFitRecovery: NoFitRecovery;
};

type RecoveryPreview = {
  enabled: boolean;
  totalNoFit: number;
  reviewed: number;
  rgsQuery?: string | null;
  portfolioGuidance: { action: string; why: string; count: number }[];
  rows: {
    requirementId: string;
    rgsId: string;
    title: string;
    account: string | null;
    location: string | null;
    priority: string;
    staffableFits?: number;
    blockers: { reason: string; count: number }[];
    guidance: string[];
    candidates: {
      profileId: string;
      employeeId: string;
      name: string;
      location: string | null;
      status: string;
      score: number;
      tier: string;
      gaps: string[];
    }[];
  }[];
};

function criteriaLines(sop: SopRules): string[] {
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
const WEIGHT_LABEL: Record<string, string> = { mandatory: "Mandatory skills", desired: "Desired skills", experience: "Experience", grade: "Grade", location: "Location", availability: "Availability" };

export function SettingsPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const fileRef = useRef<HTMLInputElement>(null);
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<{ config: Config; ai: { enabled: boolean; provider: string; configured: string; asks: number; avgLatencyMs: number } }>("/api/admin/settings") });
  const [cfg, setCfg] = useState<Config | null>(null);
  const [sopNote, setSopNote] = useState("");
  useEffect(() => {
    if (!q.data) return;
    const c = q.data.config;
    setCfg({
      ...c,
      noFitRecovery: c.noFitRecovery ?? {
        enabled: true,
        sop: {
          location: "flexible",
          grade: "flexible",
          gradeBands: 2,
          experience: "tolerance",
          experienceYears: 2,
          mandatoryDirectOnly: false,
          minProficiency: null,
          pool: "standard",
        },
        minMandatoryCoverage: 0.35,
        includeAllocated: true,
        includeStretch: true,
      },
    });
  }, [q.data]);
  const refresh = (config: Config) => {
    setCfg(config);
    qc.invalidateQueries({ queryKey: ["settings"] });
    qc.invalidateQueries({ queryKey: ["pipeline"] });
    qc.invalidateQueries({ queryKey: ["matches"] });
  };
  const save = useMutation({
    mutationFn: () => api<{ rematch: { requirements: number; matches: number }; config: Config }>("/api/admin/settings", { method: "PUT", body: JSON.stringify(cfg) }),
    onSuccess: (d) => refresh(d.config),
  });
  const upload = useMutation({
    mutationFn: (file: File) => {
      const fd = new FormData();
      fd.append("file", file);
      return api<{ config: Config; rematch: { requirements: number }; recognized: number; note: string }>("/api/admin/sop", { method: "POST", body: fd });
    },
    onSuccess: (d) => {
      setSopNote(d.note);
      refresh(d.config);
    },
  });
  const clearSop = useMutation({
    mutationFn: () => api<{ config: Config; rematch: { requirements: number } }>("/api/admin/sop", { method: "DELETE" }),
    onSuccess: (d) => {
      setSopNote("SOP removed. Matching is back to the criteria on this page, which are now the standard rules.");
      refresh(d.config);
    },
  });
  const [recoveryRun, setRecoveryRun] = useState(0);
  const [recoveryRgsId, setRecoveryRgsId] = useState("");
  const recovery = useQuery({
    queryKey: ["no-fit-recovery", recoveryRun, recoveryRgsId],
    queryFn: () =>
      api<RecoveryPreview>(
        `/api/requirements/no-fit-recovery?limit=40${recoveryRgsId.trim() ? `&rgsId=${encodeURIComponent(recoveryRgsId.trim())}` : ""}`,
      ),
    enabled: recoveryRun > 0,
  });
  const saveRecovery = useMutation({
    mutationFn: () =>
      api<{ config: Config }>("/api/admin/settings/no-fit-recovery", {
        method: "PUT",
        body: JSON.stringify(cfg!.noFitRecovery),
      }),
    onSuccess: (d) => {
      setCfg(d.config);
      qc.invalidateQueries({ queryKey: ["settings"] });
    },
  });
  const applyRecovery = useMutation({
    mutationFn: () => {
      const picks = (recovery.data?.rows ?? []).flatMap((row) =>
        row.candidates.slice(0, 1).map((c) => ({ requirementId: row.requirementId, profileId: c.profileId, score: c.score })),
      );
      return api<{ created: number; skipped: number }>("/api/requirements/no-fit-recovery/apply", {
        method: "POST",
        body: JSON.stringify({ picks }),
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["pipeline"] });
      qc.invalidateQueries({ queryKey: ["requirements"] });
      setRecoveryRun((n) => n + 1);
    },
  });
  if (q.isLoading || !cfg) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorState error={q.error} />;
  const editable = can("settings:write");
  const total = Object.values(cfg.weights).reduce((a, b) => a + b, 0);
  const recoveryPicks = (recovery.data?.rows ?? []).reduce((n, r) => n + (r.candidates.length ? 1 : 0), 0);

  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Control" title="Matching settings" subtitle="The policy behind every score. Changes re-match all active RGS and are audited." />
      <div className="grid gap-6 xl:grid-cols-2">
        <Card title={`Score weights · total ${total}`}>
          <div className="space-y-4">
            {Object.keys(WEIGHT_LABEL).map((k) => (
              <label key={k} className="block text-[12px]">
                <div className="flex justify-between">
                  <span>{WEIGHT_LABEL[k]}</span>
                  <span className="tabular font-semibold">
                    {cfg.weights[k]} <span className="font-normal text-[var(--ink-muted)]">({total ? Math.round((cfg.weights[k] / total) * 100) : 0}%)</span>
                  </span>
                </div>
                <input disabled={!editable} type="range" min={0} max={60} value={cfg.weights[k]} onChange={(e) => setCfg({ ...cfg, weights: { ...cfg.weights, [k]: Number(e.target.value) } })} className="w-full accent-[#0071e3]" />
              </label>
            ))}
            <p className="text-[11px] text-[var(--ink-muted)]">Weights are normalised over the components an RGS actually specifies — an RGS with no grade does not lose the grade weight.</p>
          </div>
        </Card>
        <Card title="Tiers & eligibility">
          <div className="grid grid-cols-3 gap-3">
            {(["exact", "strong", "partial"] as const).map((t) => (
              <Field key={t} label={`${t[0].toUpperCase() + t.slice(1)} ≥`}>
                <input disabled={!editable} type="number" className={inputClass} value={cfg.thresholds[t]} onChange={(e) => setCfg({ ...cfg, thresholds: { ...cfg.thresholds, [t]: Number(e.target.value) } })} />
              </Field>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <Field label="Min. mandatory coverage" hint="Below this, a profile is not shown at all.">
              <input disabled={!editable} type="number" step={0.05} min={0} max={1} className={inputClass} value={cfg.minMandatoryCoverage} onChange={(e) => setCfg({ ...cfg, minMandatoryCoverage: Number(e.target.value) })} />
            </Field>
            <Field label="Release window (days)" hint="How late a releasing/allocated person may roll off.">
              <input disabled={!editable} type="number" className={inputClass} value={cfg.releaseWindowDays} onChange={(e) => setCfg({ ...cfg, releaseWindowDays: Number(e.target.value) })} />
            </Field>
          </div>
          <div className="mt-4">
            <Field label="Grade ladder (low → high)">
              <input disabled={!editable} className={inputClass} value={cfg.gradeLadder.join(", ")} onChange={(e) => setCfg({ ...cfg, gradeLadder: e.target.value.split(",").map((g) => g.trim()).filter(Boolean) })} />
            </Field>
          </div>
          <div className="mt-4 flex gap-6">
            <Toggle checked={cfg.includeAllocated} onChange={(v) => editable && setCfg({ ...cfg, includeAllocated: v })} label="Include allocated by default" />
            <Toggle checked={cfg.includeStretch} onChange={(v) => editable && setCfg({ ...cfg, includeStretch: v })} label="Store stretch fits" />
          </div>
        </Card>
      </div>
      <Card
        title="Matching criteria"
        actions={
          editable ? (
            <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()} disabled={upload.isPending}>
              {upload.isPending ? "Reading SOP…" : "Upload SOP"}
            </Button>
          ) : undefined
        }
      >
        <input
          ref={fileRef}
          type="file"
          accept=".pdf,.docx,.txt,.md,application/pdf"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) upload.mutate(file);
          }}
        />
        <p className="-mt-2 text-[12.5px] leading-relaxed text-[var(--ink-muted)]">
          Set the rules yourself, or upload an SOP as Word, PDF, or text. RAMP reads the rules it can apply — city, grade, experience, mandatory skills, proficiency, and who is eligible — and re-matches every open RGS. A sentence it cannot apply is shown and is not used. The score itself stays calculated here, not by the document.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Field label="Where they can be mapped">
            <select disabled={!editable} className={selectClass} value={cfg.sop.location} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, location: e.target.value as SopRules["location"] } })}>
              <option value="flexible">Any city — location only affects the score</option>
              <option value="same_country">Same country as the RGS</option>
              <option value="same_city">Same city as the RGS</option>
            </select>
          </Field>
          <Field label="Grade">
            <select disabled={!editable} className={selectClass} value={cfg.sop.grade} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, grade: e.target.value as SopRules["grade"] } })}>
              <option value="flexible">Any grade — it only affects the score</option>
              <option value="within_bands">Within a set number of bands</option>
              <option value="exact">Exact grade on the RGS</option>
            </select>
          </Field>
          {cfg.sop.grade === "within_bands" && (
            <Field label="Bands above or below">
              <select disabled={!editable} className={selectClass} value={cfg.sop.gradeBands} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, gradeBands: Number(e.target.value) as 1 | 2 } })}>
                <option value={1}>1 band</option>
                <option value={2}>2 bands</option>
              </select>
            </Field>
          )}
          <Field label="Experience">
            <select disabled={!editable} className={selectClass} value={cfg.sop.experience} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, experience: e.target.value as SopRules["experience"] } })}>
              <option value="flexible">Any experience — it only affects the score</option>
              <option value="in_band">Must overlap the band on the RGS</option>
              <option value="tolerance">Allow a set number of years outside the band</option>
            </select>
          </Field>
          {cfg.sop.experience === "tolerance" && (
            <Field label="Years outside the band">
              <select disabled={!editable} className={selectClass} value={cfg.sop.experienceYears} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, experienceYears: Number(e.target.value) } })}>
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Mandatory skills">
            <select disabled={!editable} className={selectClass} value={cfg.sop.mandatoryDirectOnly ? "direct" : "related"} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, mandatoryDirectOnly: e.target.value === "direct" } })}>
              <option value="related">A broader or related skill can count</option>
              <option value="direct">Must hold the skill, or a narrower one</option>
            </select>
          </Field>
          <Field label="Minimum proficiency">
            <select disabled={!editable} className={selectClass} value={cfg.sop.minProficiency ?? ""} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, minProficiency: e.target.value ? Number(e.target.value) : null } })}>
              <option value="">Any level</option>
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>E{n} or above</option>
              ))}
            </select>
          </Field>
          <Field label="Who can be mapped">
            <select disabled={!editable} className={selectClass} value={cfg.sop.pool} onChange={(e) => setCfg({ ...cfg, sop: { ...cfg.sop, pool: e.target.value as SopRules["pool"] } })}>
              <option value="standard">Bench, releasing, and allocated when the policy allows</option>
              <option value="bench_releasing">Bench and releasing only</option>
              <option value="bench_only">Bench only</option>
            </select>
          </Field>
        </div>
        <ul className="mt-4 space-y-1 text-[12.5px] text-[var(--ink)]">
          {criteriaLines(cfg.sop).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        {editable && !cfg.sopDocument && criteriaLines(cfg.sop)[0] !== "Standard matching. Scores apply, and nobody is removed by an extra rule." && (
          <Button size="sm" variant="ghost" className="mt-3" disabled={clearSop.isPending} onClick={() => confirm("Clear these criteria and go back to standard matching?") && clearSop.mutate()}>
            Reset criteria
          </Button>
        )}
        {cfg.sopDocument && (
          <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] p-3 text-[12px]">
            <div className="font-semibold">{cfg.sopDocument.fileName}</div>
            <div className="text-[var(--ink-muted)]">Uploaded {new Date(cfg.sopDocument.uploadedAt).toLocaleString()}</div>
            {cfg.sopDocument.rulesRead.length > 0 && (
              <ul className="mt-2 space-y-1">
                {cfg.sopDocument.rulesRead.map((line) => (
                  <li key={line}>Applied: {line}</li>
                ))}
              </ul>
            )}
            {cfg.sopDocument.notApplied.length > 0 && (
              <ul className="mt-2 space-y-1 text-[var(--ink-muted)]">
                {cfg.sopDocument.notApplied.map((line) => (
                  <li key={line}>Read, not applied: {line}</li>
                ))}
              </ul>
            )}
            {editable && (
              <Button
                size="sm"
                variant="danger"
                className="mt-3"
                disabled={clearSop.isPending}
                onClick={() => confirm("Remove this SOP and clear the criteria back to standard matching?") && clearSop.mutate()}
              >
                {clearSop.isPending ? "Removing…" : "Remove SOP"}
              </Button>
            )}
          </div>
        )}
        {sopNote && <p className="mt-3 text-[12px] text-emerald-700">{sopNote}</p>}
        {(upload.error || clearSop.error) && <div className="mt-3"><ErrorState error={upload.error || clearSop.error} /></div>}
      </Card>

      <Card
        title="No staffable fit recovery"
        actions={
          <div className="flex flex-wrap gap-2">
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                setRecoveryRun((n) => n + 1);
              }}
            >
              <input
                className={inputClass + " w-44"}
                placeholder="RGS ID from Requirements"
                value={recoveryRgsId}
                onChange={(e) => setRecoveryRgsId(e.target.value)}
                title="Paste an RGS ID from the Requirements list to recover that demand"
              />
              <Button
                size="sm"
                variant="ghost"
                type="submit"
                title="Scores only people who already share a mandatory skill — does not rematch the whole talent pool"
                disabled={recovery.isFetching}
              >
                {recovery.isFetching ? "Finding matches…" : "Find recovery matches"}
              </Button>
            </form>
            {editable && (
              <Button size="sm" variant="soft" onClick={() => saveRecovery.mutate()} disabled={saveRecovery.isPending}>
                {saveRecovery.isPending ? "Saving…" : "Save recovery settings"}
              </Button>
            )}
          </div>
        }
      >
        <p className="-mt-2 text-[12.5px] leading-relaxed text-[var(--ink-muted)]">
          Separate from the main policy above. Use these looser rules only for RGS that currently show{" "}
          <span className="font-medium text-[var(--ink)]">No staffable fit</span>. Main rematch totals stay under the primary criteria.{" "}
          <span className="font-medium text-[var(--ink)]">Find recovery matches</span> only scores people who already share a mandatory skill with that RGS — it does not rematch the whole talent pool.
        </p>
        <div className="mt-3">
          <Toggle
            checked={cfg.noFitRecovery.enabled}
            onChange={(v) => editable && setCfg({ ...cfg, noFitRecovery: { ...cfg.noFitRecovery, enabled: v } })}
            label="Enable recovery matching for no-fit RGS"
          />
        </div>
        <div className="mt-4 grid gap-3 md:grid-cols-2">
          <Field label="Where they can be mapped (recovery)">
            <select
              disabled={!editable}
              className={selectClass}
              value={cfg.noFitRecovery.sop.location}
              onChange={(e) =>
                setCfg({ ...cfg, noFitRecovery: { ...cfg.noFitRecovery, sop: { ...cfg.noFitRecovery.sop, location: e.target.value as SopRules["location"] } } })
              }
            >
              <option value="flexible">Any city — location only affects the score</option>
              <option value="same_country">Same country as the RGS</option>
              <option value="same_city">Same city as the RGS</option>
            </select>
          </Field>
          <Field label="Grade (recovery)">
            <select
              disabled={!editable}
              className={selectClass}
              value={cfg.noFitRecovery.sop.grade}
              onChange={(e) =>
                setCfg({ ...cfg, noFitRecovery: { ...cfg.noFitRecovery, sop: { ...cfg.noFitRecovery.sop, grade: e.target.value as SopRules["grade"] } } })
              }
            >
              <option value="flexible">Any grade</option>
              <option value="within_bands">Within bands</option>
              <option value="exact">Exact grade</option>
            </select>
          </Field>
          <Field label="Experience (recovery)">
            <select
              disabled={!editable}
              className={selectClass}
              value={cfg.noFitRecovery.sop.experience}
              onChange={(e) =>
                setCfg({
                  ...cfg,
                  noFitRecovery: { ...cfg.noFitRecovery, sop: { ...cfg.noFitRecovery.sop, experience: e.target.value as SopRules["experience"] } },
                })
              }
            >
              <option value="flexible">Any experience</option>
              <option value="in_band">Must overlap the band</option>
              <option value="tolerance">Allow years outside the band</option>
            </select>
          </Field>
          {cfg.noFitRecovery.sop.experience === "tolerance" && (
            <Field label="Years outside the band">
              <select
                disabled={!editable}
                className={selectClass}
                value={cfg.noFitRecovery.sop.experienceYears}
                onChange={(e) =>
                  setCfg({
                    ...cfg,
                    noFitRecovery: { ...cfg.noFitRecovery, sop: { ...cfg.noFitRecovery.sop, experienceYears: Number(e.target.value) } },
                  })
                }
              >
                {[0, 1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Mandatory skills (recovery)">
            <select
              disabled={!editable}
              className={selectClass}
              value={cfg.noFitRecovery.sop.mandatoryDirectOnly ? "direct" : "related"}
              onChange={(e) =>
                setCfg({
                  ...cfg,
                  noFitRecovery: { ...cfg.noFitRecovery, sop: { ...cfg.noFitRecovery.sop, mandatoryDirectOnly: e.target.value === "direct" } },
                })
              }
            >
              <option value="related">Broader or related skill can count</option>
              <option value="direct">Must hold the skill, or a narrower one</option>
            </select>
          </Field>
          <Field label="Min. mandatory coverage (recovery)" hint="Lower than the main policy so near-fits still appear.">
            <input
              disabled={!editable}
              type="number"
              step={0.05}
              min={0}
              max={1}
              className={inputClass}
              value={cfg.noFitRecovery.minMandatoryCoverage}
              onChange={(e) => setCfg({ ...cfg, noFitRecovery: { ...cfg.noFitRecovery, minMandatoryCoverage: Number(e.target.value) } })}
            />
          </Field>
          <Field label="Who can be mapped (recovery)">
            <select
              disabled={!editable}
              className={selectClass}
              value={cfg.noFitRecovery.sop.pool}
              onChange={(e) =>
                setCfg({ ...cfg, noFitRecovery: { ...cfg.noFitRecovery, sop: { ...cfg.noFitRecovery.sop, pool: e.target.value as SopRules["pool"] } } })
              }
            >
              <option value="standard">Bench, releasing, and allocated when allowed</option>
              <option value="bench_releasing">Bench and releasing only</option>
              <option value="bench_only">Bench only</option>
            </select>
          </Field>
        </div>
        <div className="mt-4 flex flex-wrap gap-6">
          <Toggle
            checked={cfg.noFitRecovery.includeAllocated}
            onChange={(v) => editable && setCfg({ ...cfg, noFitRecovery: { ...cfg.noFitRecovery, includeAllocated: v } })}
            label="Include allocated in recovery"
          />
          <Toggle
            checked={cfg.noFitRecovery.includeStretch}
            onChange={(v) => editable && setCfg({ ...cfg, noFitRecovery: { ...cfg.noFitRecovery, includeStretch: v } })}
            label="Include stretch fits in recovery"
          />
        </div>
        <ul className="mt-4 space-y-1 text-[12.5px] text-[var(--ink)]">
          {criteriaLines(cfg.noFitRecovery.sop).map((line) => (
            <li key={`rec-${line}`}>{line}</li>
          ))}
          <li>Mandatory coverage floor for recovery: {Math.round(cfg.noFitRecovery.minMandatoryCoverage * 100)}%.</li>
        </ul>
        {saveRecovery.data && <p className="mt-3 text-[12px] text-emerald-700">Recovery settings saved (main rematch unchanged).</p>}
        {saveRecovery.error && (
          <div className="mt-3">
            <ErrorState error={saveRecovery.error} />
          </div>
        )}

        {recovery.error && (
          <div className="mt-4">
            <ErrorState error={recovery.error} />
          </div>
        )}
        {recovery.data && (
          <div className="mt-5 space-y-4 border-t border-[var(--line-soft)] pt-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <MetricCard label="No staffable fit RGS" value={recovery.data.totalNoFit} tone={recovery.data.totalNoFit ? "warn" : "good"} />
              <MetricCard
                label="Reviewed here"
                value={recovery.data.reviewed}
                hint={recovery.data.rgsQuery ? `Search: ${recovery.data.rgsQuery}` : "Priority-ordered sample"}
              />
              <MetricCard label="With a recovery pick" value={recoveryPicks} tone={recoveryPicks ? "good" : "warn"} />
            </div>
            {recovery.data.rgsQuery && recovery.data.reviewed === 0 && (
              <p className="text-[13px] text-[#b42318]">
                No active RGS matched “{recovery.data.rgsQuery}”. Check the ID on Requirements (RGS) and try again.
              </p>
            )}
            <div>
              <div className="mb-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-[var(--ink-muted)]">What you should do</div>
              <ul className="space-y-2 text-[13px]">
                {(recovery.data.portfolioGuidance.length ? recovery.data.portfolioGuidance : [{ action: "No common blocker pattern — open individual RGS below.", why: "", count: 0 }]).map((g) => (
                  <li key={g.action} className="rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] px-3 py-2">
                    <div className="font-medium text-[var(--ink)]">{g.action}</div>
                    {g.why ? <div className="text-[11px] text-[var(--ink-muted)]">{g.why}</div> : null}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[12px] text-[var(--ink-muted)]">
                Typical fixes: edit mandatory skills on the RGS, merge taxonomy aliases, or loosen recovery location / grade / experience above — then find matches again.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-[13px] text-[var(--ink-muted)]">
                Apply shortlists the <span className="font-medium text-[var(--ink)]">top recovery pick</span> on each RGS that has one ({recoveryPicks} RGS).
              </div>
              {(can("allocation:run") || can("pipeline:write")) && (
                <Button
                  onClick={() => applyRecovery.mutate()}
                  disabled={applyRecovery.isPending || !recoveryPicks || !cfg.noFitRecovery.enabled}
                >
                  {applyRecovery.isPending ? "Applying…" : `Apply ${recoveryPicks} shortlists`}
                </Button>
              )}
            </div>
            {applyRecovery.data && (
              <p className="text-[12px] text-emerald-700">
                Applied — {applyRecovery.data.created} shortlisted
                {applyRecovery.data.skipped ? `, ${applyRecovery.data.skipped} skipped` : ""}.
              </p>
            )}
            <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
              <table className="w-full">
                <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
                  <tr>
                    <th className={th}>RGS</th>
                    <th className={th}>Why unfit (main rules)</th>
                    <th className={th}>Recovery pick</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--line-soft)]">
                  {recovery.data.rows.map((row) => (
                    <tr key={row.requirementId}>
                      <td className={td + " w-[28%]"}>
                        <div className="flex items-center gap-2">
                          <PriorityBadge priority={row.priority} />
                          <Link className="font-mono font-semibold text-[var(--accent)]" to={`/requirements/${row.requirementId}`}>
                            {row.rgsId}
                          </Link>
                        </div>
                        <div className="mt-0.5 text-[12px]">{row.title}</div>
                        <div className="text-[11px] text-[var(--ink-muted)]">
                          {[row.account, row.location].filter(Boolean).join(" · ") || "—"}
                          {typeof row.staffableFits === "number" && row.staffableFits > 0
                            ? ` · ${row.staffableFits} staffable under main rules`
                            : ""}
                        </div>
                      </td>
                      <td className={td}>
                        <ul className="space-y-1 text-[12px] text-[var(--ink)]">
                          {row.blockers.slice(0, 3).map((b) => (
                            <li key={b.reason}>
                              {b.reason} <span className="text-[var(--ink-muted)]">({b.count.toLocaleString()})</span>
                            </li>
                          ))}
                        </ul>
                        {row.guidance[0] && <div className="mt-2 text-[11px] text-[#b42318]">{row.guidance[0]}</div>}
                      </td>
                      <td className={td}>
                        {row.candidates[0] ? (
                          <div className="space-y-1">
                            <Link to={`/profiles/${row.candidates[0].profileId}`} className="font-medium hover:text-[var(--accent)]">
                              {row.candidates[0].name}{" "}
                              <span className="font-mono text-[11px] text-[var(--ink-muted)]">{row.candidates[0].employeeId}</span>
                            </Link>
                            <div className="flex flex-wrap items-center gap-2">
                              <TierBadge tier={row.candidates[0].tier as Tier} />
                              <span className="tabular text-[12px]">{row.candidates[0].score.toFixed(0)}</span>
                              {row.candidates[0].location && (
                                <span className="text-[11px] text-[var(--ink-muted)]">{row.candidates[0].location}</span>
                              )}
                            </div>
                            {row.candidates[0].gaps.length > 0 && (
                              <div className="text-[11px] text-[var(--ink-muted)]">Gaps: {row.candidates[0].gaps.join(", ")}</div>
                            )}
                          </div>
                        ) : (
                          <span className="text-[12px] text-[var(--ink-faint)]">Still no candidate under recovery rules</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Card>

      <Card title="AI assistant">
        <div className="grid gap-3 text-[13px] md:grid-cols-4">
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">Mode</div>
            <div className="font-semibold">{q.data!.ai.enabled ? "LLM-assisted" : "Deterministic"}</div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">Provider</div>
            <div className="font-mono text-[12px]">{q.data!.ai.provider}</div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">Questions answered</div>
            <div className="tabular font-semibold">{q.data!.ai.asks}</div>
          </div>
          <div>
            <div className="text-[11px] text-[var(--ink-muted)]">Avg latency</div>
            <div className="tabular font-semibold">{q.data!.ai.avgLatencyMs} ms</div>
          </div>
        </div>
        <p className="mt-3 text-[11px] text-[var(--ink-muted)]">
          Ask stays on this server unless Azure OpenAI is switched on from the Ask page. That switch sends only the question and the answer already calculated here. Ranking stays on the matching engine. A job description with no skill columns, an uploaded SOP, and Explain on one RGS can still call the model when a key is set.
        </p>
      </Card>
      {editable && (
        <div className="flex items-center gap-3">
          <Button onClick={() => save.mutate()} disabled={save.isPending}>
            {save.isPending ? "Saving & re-matching…" : "Save policy & re-match"}
          </Button>
          {save.data && <span className="text-[12px] text-emerald-700">Saved. Re-matched {save.data.rematch.requirements} RGS.</span>}
          {save.error && <ErrorState error={save.error} />}
        </div>
      )}
    </div>
  );
}

/* ── Audit ─────────────────────────────────────────────────────────── */

export function AuditPage() {
  const q = useQuery({ queryKey: ["audit"], queryFn: () => api<{ id: string; action: string; entity: string; entityId: string | null; meta: unknown; createdAt: string; actor: { name: string } | null }[]>("/api/admin/audit") });
  return (
    <div className="space-y-6">
      <PageHeader eyebrow="Control" title="Audit" subtitle="Immutable log of imports, pipeline moves, skill edits, policy changes and sign-ins." />
      {q.isLoading ? (
        <Skeleton className="h-96" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
          <table className="w-full">
            <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
              <tr>
                <th className={th}>When</th>
                <th className={th}>Who</th>
                <th className={th}>Action</th>
                <th className={th}>Entity</th>
                <th className={th}>Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {q.data!.map((e) => (
                <tr key={e.id}>
                  <td className={td + " whitespace-nowrap"}>{new Date(e.createdAt).toLocaleString()}</td>
                  <td className={td}>{e.actor?.name ?? "system"}</td>
                  <td className={td + " font-mono text-[12px]"}>{e.action}</td>
                  <td className={td + " text-[var(--ink-muted)]"}>{e.entity}</td>
                  <td className={td + " max-w-[420px] truncate font-mono text-[11px] text-[var(--ink-muted)]"}>{e.meta ? JSON.stringify(e.meta) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/* ── Users ─────────────────────────────────────────────────────────── */

const ROLES = ["SUPER_ADMIN", "ADMIN", "RMG_MANAGER", "RMG_ANALYST", "VIEWER"];

export function UsersPage() {
  const qc = useQueryClient();
  const me = useAuth((s) => s.user);
  const superAdmin = me?.role === "SUPER_ADMIN";
  const q = useQuery({ queryKey: ["users"], queryFn: () => api<{ id: string; email: string; name: string; role: string; isActive: boolean; lastLoginAt: string | null }[]>("/api/admin/users") });
  const [form, setForm] = useState({ email: "", name: "", role: "RMG_ANALYST", password: "" });
  const [passwords, setPasswords] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState("");
  const create = useMutation({
    mutationFn: () => api("/api/admin/users", { method: "POST", body: JSON.stringify(form) }),
    onSuccess: () => {
      setForm({ email: "", name: "", role: "RMG_ANALYST", password: "" });
      setNotice("User created. You can reset that password at any time.");
      qc.invalidateQueries({ queryKey: ["users"] });
    },
  });
  const update = useMutation({
    mutationFn: (b: { id: string; body: Record<string, unknown> }) => api(`/api/admin/users/${b.id}`, { method: "PATCH", body: JSON.stringify(b.body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["users"] }),
  });
  const resetPassword = useMutation({
    mutationFn: (b: { id: string; name: string; password: string }) => api(`/api/admin/users/${b.id}`, { method: "PATCH", body: JSON.stringify({ password: b.password }) }),
    onSuccess: (_d, b) => {
      setPasswords((p) => ({ ...p, [b.id]: "" }));
      setNotice(`Password reset for ${b.name}.`);
    },
  });
  const remove = useMutation({
    mutationFn: (id: string) => api(`/api/admin/users/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setNotice("User deleted.");
      qc.invalidateQueries({ queryKey: ["users"] });
    },
  });
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Control"
        title="Users"
        subtitle={superAdmin ? "As super admin you can reset your own password and the password of any user you create, and you can delete other users." : "Role-based access. RMG managers own imports and pipeline; analysts match and shortlist; viewers read."}
      />
      {notice && <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-[13px] text-emerald-800">{notice}</div>}
      <div className="grid gap-6 xl:grid-cols-[1fr_340px]">
        <div className="overflow-hidden rounded-2xl border border-[var(--line)] bg-white">
          <table className="w-full">
            <thead className="border-b border-[var(--line)] bg-[var(--bg-raised)]">
              <tr>
                <th className={th}>User</th>
                <th className={th}>Role</th>
                <th className={th}>Last sign-in</th>
                <th className={th}>Active</th>
                {superAdmin && <th className={th}>Password</th>}
                {superAdmin && <th className={th} />}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--line-soft)]">
              {q.data?.map((u) => (
                <tr key={u.id}>
                  <td className={td}>
                    <div className="font-medium">{u.name}{u.id === me?.id ? " · you" : ""}</div>
                    <div className="text-[11px] text-[var(--ink-muted)]">{u.email}</div>
                  </td>
                  <td className={td}>
                    <select className={selectClass + " w-44"} value={u.role} onChange={(e) => update.mutate({ id: u.id, body: { role: e.target.value } })}>
                      {ROLES.map((r) => (
                        <option key={r}>{r}</option>
                      ))}
                    </select>
                  </td>
                  <td className={td + " text-[var(--ink-muted)]"}>{u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString() : "never"}</td>
                  <td className={td}>
                    <Toggle checked={u.isActive} onChange={(v) => update.mutate({ id: u.id, body: { isActive: v } })} label="" />
                  </td>
                  {superAdmin && (
                    <td className={td}>
                      <div className="flex items-center gap-2">
                        <input
                          type="password"
                          className={inputClass + " w-40"}
                          placeholder={u.id === me?.id ? "New password" : "Reset password"}
                          value={passwords[u.id] ?? ""}
                          onChange={(e) => setPasswords((p) => ({ ...p, [u.id]: e.target.value }))}
                        />
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={resetPassword.isPending || (passwords[u.id] ?? "").length < 10}
                          onClick={() => resetPassword.mutate({ id: u.id, name: u.name, password: passwords[u.id] ?? "" })}
                        >
                          Reset
                        </Button>
                      </div>
                    </td>
                  )}
                  {superAdmin && (
                    <td className={td + " text-right"}>
                      {u.id !== me?.id && (
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={remove.isPending}
                          onClick={() => {
                            if (confirm(`Delete ${u.name}? They will no longer be able to sign in.`)) remove.mutate(u.id);
                          }}
                        >
                          Delete
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {(update.error || resetPassword.error || remove.error) && (
            <div className="p-3"><ErrorState error={update.error || resetPassword.error || remove.error} /></div>
          )}
        </div>
        <Card title="Add user">
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <Field label="Username or email">
              <input className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Name">
              <input className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Role">
              <select className={selectClass} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {ROLES.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </Field>
            <Field label="Initial password" hint="10+ characters with an upper-case letter and a digit.">
              <input type="password" className={inputClass} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <Button className="w-full" disabled={create.isPending}>
              Create user
            </Button>
            {create.error && <ErrorState error={create.error} />}
          </form>
        </Card>
      </div>
    </div>
  );
}
