import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../stores/auth";
import type { ProfileCard } from "../lib/types";
import { AvailabilityBadge, PriorityBadge, RgsStatusBadge, ScoreBar, SkillChip, TierBadge, Avatar, Toggle } from "../components/ui";

type Block =
  | { type: "requirement"; requirement: { id: string; rgsId: string; title: string; account: string | null; location: string | null; experience: string; grade: string | null; positions: number; status: string; requirementStatus?: string; priority: string; mandatory: string[]; desired: string[] } }
  | { type: "profiles"; title: string; rgsId?: string; requirementId?: string; items: ProfileCard[] }
  | { type: "requirements"; title: string; items: { id: string; rgsId: string; title: string; score?: number; tier?: string; detail?: string; priority?: string }[] }
  | { type: "stats"; title: string; items: { label: string; value: number | string }[] };

type AskResponse = { answer: string; reading?: string; blocks: Block[]; provider: string; latencyMs: number; intent: { kind: string } };
type AskMode = { enabled: boolean; active: boolean; keyReady: boolean; provider: string };
type Turn = { q: string; r?: AskResponse; error?: string };

const SUGGESTIONS = [
  "How many people in the talent pool are available?",
  "How many can be mapped to RGS RGS-2026-10482?",
  "Which offshore open RGS does the pool not cover?",
  "Bench Java profiles in Pune with 5+ years",
  "How many Azure people are available?",
  "Status of RGS 4519911",
];

function md(text: string) {
  // minimal **bold** + paragraph rendering (answers are generated server-side from engine facts)
  return text.split(/\n\n+/).map((p, i) => (
    <p key={i} className="mb-2 last:mb-0">
      {p.split(/(\*\*[^*]+\*\*)/g).map((part, j) => (part.startsWith("**") ? <strong key={j}>{part.slice(2, -2)}</strong> : <span key={j}>{part}</span>))}
    </p>
  ));
}

function ProfilesBlock({ b }: { b: Extract<Block, { type: "profiles" }> }) {
  if (!b.items.length) return null;
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-white">
      <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
        <div className="text-[13px] font-semibold">{b.title}</div>
        {b.requirementId && (
          <Link to={`/requirements/${b.requirementId}`} className="text-[12px] text-[var(--accent)]">
            Open match workbench →
          </Link>
        )}
      </div>
      <ul className="divide-y divide-[var(--line-soft)]">
        {b.items.map((p) => (
          <li key={p.profileId} className="flex flex-wrap items-start gap-4 px-4 py-3">
            <Avatar name={p.name} size={34} />
            <div className="min-w-[200px] flex-1">
              <Link to={`/profiles/${p.profileId}`} className="text-[13px] font-semibold hover:text-[var(--accent)]">
                {p.name}
              </Link>
              <div className="text-[12px] text-[var(--ink-muted)]">
                <span className="font-mono">{p.employeeId}</span> · {p.grade ?? "—"} · {p.experience ?? "—"} yrs · {p.location ?? "—"}
              </div>
              <div className="mt-1.5 flex flex-wrap gap-1">
                {p.matched.map((s) => (
                  <SkillChip key={s} name={s} kind="matched" />
                ))}
                {p.partial.map((s) => (
                  <SkillChip key={s} name={s} kind="partial" />
                ))}
                {p.gaps.map((s) => (
                  <SkillChip key={s} name={s} kind="gap" title="Missing" />
                ))}
              </div>
              {p.flags.length > 0 && <div className="mt-1 text-[11px] text-amber-700">{p.flags.join(" · ")}</div>}
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <ScoreBar score={p.score} tier={p.tier} width={90} />
              <div className="flex gap-1">
                <TierBadge tier={p.tier} />
                <AvailabilityBadge status={p.status} from={p.availableFrom} />
              </div>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function BlockView({ b }: { b: Block }) {
  if (b.type === "profiles") return <ProfilesBlock b={b} />;
  if (b.type === "requirement") {
    const r = b.requirement;
    return (
      <div className="rounded-2xl border border-[var(--line)] bg-[var(--bg-raised)] p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Link to={`/requirements/${r.id}`} className="font-mono text-[13px] font-semibold text-[var(--accent)]">
            RGS {r.rgsId}
          </Link>
          <span className="text-[13px] font-semibold">{r.title}</span>
          <PriorityBadge priority={r.priority} />
          <RgsStatusBadge status={r.status} sheet={r.requirementStatus} />
        </div>
        <div className="mt-1 text-[12px] text-[var(--ink-muted)]">
          {r.account} · {r.location ?? "Any location"} · {r.experience} · Grade {r.grade ?? "any"}
        </div>
        <div className="mt-2 flex flex-wrap gap-1">
          {r.mandatory.map((s) => (
            <SkillChip key={s} name={s} kind="mandatory" />
          ))}
          {r.desired.map((s) => (
            <SkillChip key={s} name={s} kind="desired" />
          ))}
        </div>
      </div>
    );
  }
  if (b.type === "requirements") {
    return (
      <div className="rounded-2xl border border-[var(--line)] bg-white">
        <div className="border-b border-[var(--line)] px-4 py-3 text-[13px] font-semibold">{b.title}</div>
        <ul className="divide-y divide-[var(--line-soft)]">
          {b.items.map((r) => (
            <li key={r.id}>
              <Link to={`/requirements/${r.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-[var(--bg-raised)]">
                {r.priority && <PriorityBadge priority={r.priority} />}
                <span className="font-mono text-[12px] text-[var(--accent)]">{r.rgsId}</span>
                <span className="min-w-0 flex-1 truncate text-[13px]">{r.title}</span>
                {r.detail && <span className="hidden max-w-[45%] truncate text-[12px] text-[var(--ink-muted)] md:inline">{r.detail}</span>}
                {r.score !== undefined && <ScoreBar score={r.score} tier={r.tier as never} width={60} />}
                {r.tier && <TierBadge tier={r.tier as never} />}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return (
    <div>
      {b.title && <div className="mb-2 text-[13px] font-semibold">{b.title}</div>}
      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {b.items.map((s) => (
          <div key={s.label} className="rounded-xl border border-[var(--line)] bg-white p-3">
            <div className="text-[11px] text-[var(--ink-muted)]">{s.label}</div>
            <div className="tabular mt-1 text-xl font-semibold">{s.value}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function AskPage() {
  const { can } = useAuth();
  const qc = useQueryClient();
  const [params, setParams] = useSearchParams();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const history = useQuery({ queryKey: ["ask-history"], queryFn: () => api<{ id: string; question: string }[]>("/api/ask/history") });
  const mode = useQuery({ queryKey: ["ask-mode"], queryFn: () => api<AskMode>("/api/ask/mode") });
  const setMode = useMutation({
    mutationFn: (enabled: boolean) => api<AskMode>("/api/ask/mode", { method: "PUT", body: JSON.stringify({ enabled }) }),
    onSuccess: (next) => qc.setQueryData(["ask-mode"], next),
  });

  const ask = useMutation({
    mutationFn: (question: string) => api<AskResponse>("/api/ask", { method: "POST", body: JSON.stringify({ question }) }),
    onSuccess: (r, question) => {
      setTurns((t) => t.map((x) => (x.q === question && !x.r ? { ...x, r } : x)));
      history.refetch();
    },
    onError: (e, question) => setTurns((t) => t.map((x) => (x.q === question && !x.r ? { ...x, error: (e as Error).message } : x))),
  });

  const submit = (question: string) => {
    const text = question.trim();
    if (!text || ask.isPending) return;
    setTurns((t) => [...t, { q: text }]);
    setQ("");
    ask.mutate(text);
  };

  useEffect(() => {
    const initial = params.get("q");
    if (initial) {
      submit(initial);
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [turns]);

  return (
    <div className="mx-auto grid max-w-6xl gap-8 xl:grid-cols-[1fr_240px]">
      <div className="flex min-h-[calc(100vh-170px)] flex-col">
        <header className="mb-6">
          <div className="text-[11px] uppercase tracking-[0.18em] text-[var(--ink-muted)]">Assistant</div>
          <h1 className="mt-1 flex items-center gap-2 text-[32px] font-semibold tracking-tightish">
            Ask RAMP <Sparkles size={22} className="text-[var(--accent)]" />
          </h1>
          <p className="mt-1 text-[13px] text-[var(--ink-muted)]">
            Ask in plain language about open RGS or the talent pool. Counts and people come from the sheets on this server.
          </p>
          <div className="mt-3 max-w-xl rounded-xl border border-[var(--line)] bg-white px-4 py-3">
            {can("settings:write") && mode.data?.keyReady ? (
              <Toggle
                checked={Boolean(mode.data?.enabled)}
                label="Use Azure OpenAI"
                onChange={(v) => {
                  if (v && !confirm("Azure OpenAI will receive each question, the column titles used to read it, and the answer already calculated here. Sheet rows, the talent pool, and the SOP are not sent. A reply that adds a number or an ID is discarded.")) return;
                  setMode.mutate(v);
                }}
              />
            ) : (
              <div className="text-[12px] font-semibold">{mode.data?.active ? "Azure OpenAI is on" : "Answers stay on this server"}</div>
            )}
            <p className="mt-1.5 text-[12px] leading-relaxed text-[var(--ink-muted)]">
              {mode.data?.active
                ? "On for Ask. Each question, the column titles used to read it, and the short answer already calculated here go to your Azure OpenAI. Sheet rows, the talent pool, and the SOP stay on this server."
                : mode.data && !mode.data.keyReady
                  ? "The Azure OpenAI key is not set, so Ask cannot call it. Answers stay on this server."
                  : "Off. Nothing from Ask is sent to Azure OpenAI."}
            </p>
          </div>
        </header>

        <div className="flex-1 space-y-8">
          {!turns.length && (
            <div className="grid gap-2 md:grid-cols-2">
              {SUGGESTIONS.map((s) => (
                <button key={s} onClick={() => submit(s)} className="rounded-xl border border-[var(--line)] bg-white px-4 py-3 text-left text-[13px] hover:border-[var(--accent)] hover:bg-[var(--bg-raised)]">
                  {s}
                </button>
              ))}
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className="rise space-y-3">
              <div className="flex justify-end">
                <div className="max-w-[80%] rounded-2xl rounded-br-md bg-[#1d1d1f] px-4 py-2.5 text-[14px] text-white">{t.q}</div>
              </div>
              {!t.r && !t.error && <div className="text-[13px] text-[var(--ink-muted)]">Matching against the pool…</div>}
              {t.error && <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-[13px] text-red-700">{t.error}</div>}
              {t.r && (
                <div className="space-y-3">
                  {t.r.reading && <div className="text-[12px] text-[var(--ink-muted)]">{t.r.reading}</div>}
                  <div className="prose-answer text-[14px] leading-relaxed text-[var(--ink)]">{md(t.r.answer)}</div>
                  {t.r.blocks.map((b, j) => (
                    <BlockView key={j} b={b} />
                  ))}
                  <div className="text-[11px] text-[var(--ink-faint)]">
                    {t.r.intent.kind.replace("_", " ").toLowerCase()} · {t.r.provider} · {t.r.latencyMs} ms
                  </div>
                </div>
              )}
            </div>
          ))}
          <div ref={bottom} />
        </div>

        <form
          className="sticky bottom-4 mt-6 flex items-end gap-2 rounded-2xl border border-[var(--line)] bg-white p-2 shadow-lift"
          onSubmit={(e) => {
            e.preventDefault();
            submit(q);
          }}
        >
          <textarea
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                submit(q);
              }
            }}
            rows={1}
            placeholder="e.g. exact profiles for RGS 4519209, or bench React developers in Chennai"
            className="max-h-40 min-h-[40px] flex-1 resize-none bg-transparent px-3 py-2 text-[14px] outline-none"
          />
          <button disabled={!q.trim() || ask.isPending} className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0071e3] text-white disabled:opacity-30">
            <ArrowUp size={16} />
          </button>
        </form>
      </div>

      <aside className="hidden xl:block">
        <div className="sticky top-24">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">Recent questions</div>
          <ul className="space-y-1">
            {history.data?.map((h) => (
              <li key={h.id}>
                <button onClick={() => submit(h.question)} className="w-full truncate rounded-lg px-2 py-1.5 text-left text-[12px] text-[var(--ink-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--ink)]">
                  {h.question}
                </button>
              </li>
            ))}
            {!history.data?.length && <li className="text-[12px] text-[var(--ink-faint)]">Nothing yet.</li>}
          </ul>
        </div>
      </aside>
    </div>
  );
}
