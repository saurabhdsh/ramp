import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";
import { useAuth } from "../stores/auth";
import { Button, Card, ErrorState, Field, MetricCard, PageHeader, Skeleton, SkillChip, Toggle, inputClass, selectClass, td, th } from "../components/ui";

/* ── Skill taxonomy ───────────────────────────────────────────────── */

type SkillRow = {
  id: string; name: string; category: string; aliases: string[]; parent: { id: string; name: string } | null; needsReview: boolean;
  related: { id: string; name: string; weight: number }[]; profiles: number; requirements: number;
};

export function TaxonomyPage() {
  const qc = useQueryClient();
  const { can } = useAuth();
  const [q, setQ] = useState("");
  const [review, setReview] = useState(false);
  const [category, setCategory] = useState("");
  const [edit, setEdit] = useState<SkillRow | null>(null);
  const list = useQuery({ queryKey: ["skills", q, review], queryFn: () => api<SkillRow[]>(`/api/skills?q=${encodeURIComponent(q)}&needsReview=${review}`) });
  const all = useQuery({ queryKey: ["skills-all"], queryFn: () => api<SkillRow[]>(`/api/skills`) });
  const reviewCount = all.data?.filter((s) => s.needsReview).length ?? 0;
  const categories = [...new Set(all.data?.map((s) => s.category) ?? [])].sort();
  const shown = (list.data ?? []).filter((s) => !category || s.category === category);
  const onOpenRgs = all.data?.filter((s) => s.requirements > 0).length ?? 0;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Intelligence"
        title="Skill taxonomy"
        subtitle="One skill for every spelling on the sheets. K8s, Kubernetes and kube are the same skill. Counts are available people and open RGS."
      />
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <MetricCard label="Skills" value={all.data?.length ?? "—"} />
        <MetricCard label="Needs review" value={reviewCount} tone={reviewCount ? "warn" : "good"} hint="Created from a sheet and not confirmed" />
        <MetricCard label="Uncategorized" value={all.data?.filter((s) => s.category === "Uncategorized").length ?? "—"} />
        <MetricCard label="On open RGS" value={all.isLoading ? "—" : onOpenRgs} hint="Used as a mandatory or desired skill" />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <input className={inputClass + " w-72"} placeholder="Name, alias, or category…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={selectClass + " w-52"} value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">Any category</option>
          {categories.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>
        <Toggle checked={review} onChange={setReview} label={`Needs review (${reviewCount})`} />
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
        <div>{edit && can("skill:write") ? <SkillEditor key={edit.id} skill={edit} all={all.data ?? []} onSaved={() => { qc.invalidateQueries({ queryKey: ["skills"] }); qc.invalidateQueries({ queryKey: ["skills-all"] }); setEdit(null); }} /> : <Card title="Edit a skill"><p className="text-[12px] text-[var(--ink-muted)]">Select a skill to edit its aliases, parent, category, transferable skills, or merge a duplicate into it.</p></Card>}</div>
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

type Config = {
  weights: Record<string, number>; thresholds: { exact: number; strong: number; partial: number }; minMandatoryCoverage: number; gradeLadder: string[];
  releaseWindowDays: number; includeAllocated: boolean; includeStretch: boolean;
};
const WEIGHT_LABEL: Record<string, string> = { mandatory: "Mandatory skills", desired: "Desired skills", experience: "Experience", grade: "Grade", location: "Location", availability: "Availability" };

export function SettingsPage() {
  const { can } = useAuth();
  const q = useQuery({ queryKey: ["settings"], queryFn: () => api<{ config: Config; ai: { enabled: boolean; provider: string; configured: string; asks: number; avgLatencyMs: number } }>("/api/admin/settings") });
  const [cfg, setCfg] = useState<Config | null>(null);
  useEffect(() => {
    if (q.data) setCfg(q.data.config);
  }, [q.data]);
  const save = useMutation({ mutationFn: () => api<{ rematch: { requirements: number; matches: number } }>("/api/admin/settings", { method: "PUT", body: JSON.stringify(cfg) }) });
  if (q.isLoading || !cfg) return <Skeleton className="h-96" />;
  if (q.error) return <ErrorState error={q.error} />;
  const editable = can("settings:write");
  const total = Object.values(cfg.weights).reduce((a, b) => a + b, 0);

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
          Set AI_PROVIDER=openai (Azure OpenAI via OPENAI_BASE_URL) or anthropic on the server to enable JD skill extraction, intent parsing and recruiter-style rationale. Ranking is always done by the deterministic engine.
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
