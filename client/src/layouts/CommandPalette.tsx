import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/api";

let setOpenExternal: ((v: boolean) => void) | null = null;
export const openPalette = () => setOpenExternal?.(true);

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const nav = useNavigate();
  setOpenExternal = setOpen;
  const search = useQuery({
    queryKey: ["search", q],
    queryFn: () =>
      api<{ requirements: { id: string; rgsId: string; title: string; account: string | null }[]; profiles: { id: string; employeeId: string; name: string; designation: string | null }[] }>(
        `/api/search?q=${encodeURIComponent(q)}`,
      ),
    enabled: open && q.length >= 2,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!open) return null;
  const go = (path: string) => {
    setOpen(false);
    setQ("");
    nav(path);
  };
  const item = "block w-full rounded-lg px-3 py-2 text-left text-[13px] hover:bg-[var(--bg-muted)]";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/30 pt-28" onClick={() => setOpen(false)}>
      <div className="w-full max-w-xl rounded-2xl border border-[var(--line)] bg-white p-3 shadow-lift" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && q.trim().length > 3 && !search.data?.requirements.length && !search.data?.profiles.length) go(`/ask?q=${encodeURIComponent(q)}`);
          }}
          placeholder="RGS ID, employee ID, name, or a question…"
          className="w-full rounded-xl bg-[var(--bg-muted)] px-4 py-3 text-sm outline-none"
        />
        <div className="mt-3 max-h-[50vh] space-y-1 overflow-y-auto">
          {q.length >= 2 && (
            <button className={item} onClick={() => go(`/ask?q=${encodeURIComponent(q)}`)}>
              Ask RAMP: <span className="text-[var(--ink-muted)]">“{q}”</span>
            </button>
          )}
          {search.data?.requirements.map((r) => (
            <button key={r.id} className={item} onClick={() => go(`/requirements/${r.id}`)}>
              <span className="font-mono text-[12px] text-[var(--accent)]">RGS {r.rgsId}</span> {r.title}
              <span className="text-[var(--ink-muted)]"> · {r.account}</span>
            </button>
          ))}
          {search.data?.profiles.map((p) => (
            <button key={p.id} className={item} onClick={() => go(`/profiles/${p.id}`)}>
              <span className="font-mono text-[12px] text-[var(--ink-muted)]">{p.employeeId}</span> {p.name}
              <span className="text-[var(--ink-muted)]"> · {p.designation}</span>
            </button>
          ))}
          {q.length < 2 && (
            <>
              <button className={item} onClick={() => go("/imports")}>Import an RGS sheet</button>
              <button className={item} onClick={() => go("/requirements?coverage=NO_EXACT")}>RGS without an exact match</button>
              <button className={item} onClick={() => go("/allocation")}>Run the allocation planner</button>
            </>
          )}
        </div>
        <div className="mt-2 px-3 pb-1 text-[10px] uppercase tracking-[0.16em] text-[var(--ink-muted)]">⌘K · Enter to ask</div>
      </div>
    </div>
  );
}
