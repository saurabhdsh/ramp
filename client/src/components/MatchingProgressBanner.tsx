import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../lib/api";

export const MATCHING_BATCH_KEY = "ramp_matching_batch";

export type MatchingProgress = {
  batchId?: string;
  status: "none" | "running" | "done" | "failed" | "queued";
  done?: number;
  total?: number;
  poolSize?: number;
  matches?: number | null;
  ms?: number | null;
  error?: string | null;
};

export function rememberMatchingBatch(batchId: string) {
  try {
    sessionStorage.setItem(MATCHING_BATCH_KEY, batchId);
  } catch {
    /* ignore */
  }
}

export function clearRememberedMatchingBatch() {
  try {
    sessionStorage.removeItem(MATCHING_BATCH_KEY);
  } catch {
    /* ignore */
  }
}

async function fetchMatchingProgress(): Promise<MatchingProgress> {
  const active = await api<MatchingProgress>("/api/imports/matching/active");
  if (active.status && active.status !== "none") return active;
  const remembered = sessionStorage.getItem(MATCHING_BATCH_KEY);
  if (!remembered) return { status: "none" };
  try {
    return await api<MatchingProgress>(`/api/imports/${remembered}/matching`);
  } catch {
    return { status: "none" };
  }
}

/** Full card for Imports page. */
export function MatchingProgressCard({
  batchId,
  deactivated = 0,
  closed = 0,
  pollActive = false,
}: {
  batchId?: string;
  deactivated?: number;
  closed?: number;
  pollActive?: boolean;
}) {
  const qc = useQueryClient();
  const progress = useQuery({
    queryKey: pollActive ? ["import-matching", "active"] : ["import-matching", batchId],
    queryFn: () =>
      pollActive
        ? fetchMatchingProgress()
        : api<MatchingProgress>(`/api/imports/${batchId}/matching`),
    enabled: pollActive || Boolean(batchId),
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "running" || s === "queued" ? 2000 : false;
    },
  });

  const data = progress.data;
  if (!data || data.status === "none") return null;

  const done = data.done ?? 0;
  const total = data.total ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : data.status === "done" ? 100 : 8;

  if (data.status === "done") {
    clearRememberedMatchingBatch();
    return (
      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-3 text-[12px] text-emerald-800">
        <div className="font-semibold">Matching complete</div>
        <div className="mt-1">
          Matched <span className="tabular font-semibold">{(done || total).toLocaleString()}</span>
          {total ? <> of <span className="tabular font-semibold">{total.toLocaleString()}</span></> : null} open RGS
          {data.poolSize ? <> against <span className="tabular font-semibold">{data.poolSize.toLocaleString()}</span> people</> : null}
          {data.matches != null ? <> · {data.matches.toLocaleString()} ranked match rows</> : null}
          {data.ms != null ? <> · {(data.ms / 1000).toFixed(0)}s</> : null}. Exact / Strong / Partial counts are ready.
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
            void qc.invalidateQueries({ queryKey: ["import-matching"] });
          }}
        >
          Refresh coverage numbers
        </button>
      </div>
    );
  }

  if (data.status === "failed") {
    clearRememberedMatchingBatch();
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
        {total > 0
          ? `Matched ${done.toLocaleString()} of ${total.toLocaleString()} open RGS${data.poolSize ? ` against ${data.poolSize.toLocaleString()} people` : ""}. You can leave this page — progress stays visible in the header.`
          : "Sheet saved — starting match against the talent pool…"}
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/80">
        <div className="h-full rounded-full bg-[#0071e3] transition-[width] duration-500 ease-out" style={{ width: `${pct}%` }} />
      </div>
      <StopMatchingButton className="mt-3" />
    </div>
  );
}

function StopMatchingButton({ className = "" }: { className?: string }) {
  const qc = useQueryClient();
  const stop = useMutation({
    mutationFn: () => api<{ ok: boolean }>("/api/imports/matching/stop", { method: "POST" }),
    onSuccess: () => {
      clearRememberedMatchingBatch();
      void qc.invalidateQueries({ queryKey: ["import-matching"] });
    },
  });
  return (
    <button
      type="button"
      className={`rounded-lg border border-[#0058ae]/30 bg-white px-2.5 py-1 text-[12px] font-medium text-[#0058ae] hover:bg-[#e8f1fb] disabled:opacity-50 ${className}`}
      disabled={stop.isPending}
      onClick={() => {
        if (!confirm("Stop background matching now? Exact / Strong / Partial counts may be incomplete until you rematch again.")) return;
        stop.mutate();
      }}
    >
      {stop.isPending ? "Stopping…" : "Stop matching"}
    </button>
  );
}

/** Compact sticky strip in the app header — visible on every page while matching runs. */
export function MatchingProgressHeaderStrip() {
  const progress = useQuery({
    queryKey: ["import-matching", "active"],
    queryFn: fetchMatchingProgress,
    refetchInterval: (q) => {
      const s = q.state.data?.status;
      return s === "running" || s === "queued" ? 2000 : 15_000;
    },
  });

  const data = progress.data;
  if (!data || data.status === "none" || data.status === "done" || data.status === "failed") return null;

  const done = data.done ?? 0;
  const total = data.total ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 8;

  return (
    <div className="border-b border-[#c3daf8] bg-[#f3f8fe] px-8 py-2">
      <div className="flex flex-wrap items-center gap-3 text-[12px] text-[#0058ae]">
        <span className="font-semibold">Matching</span>
        <span className="tabular">
          {total > 0 ? `${done.toLocaleString()} / ${total.toLocaleString()} RGS` : "Starting…"}
        </span>
        <div className="h-1.5 min-w-[120px] flex-1 overflow-hidden rounded-full bg-white/80 sm:max-w-[240px]">
          <div className="h-full rounded-full bg-[#0071e3] transition-[width] duration-500" style={{ width: `${pct}%` }} />
        </div>
        <StopMatchingButton />
        <Link to="/imports" className="font-medium underline-offset-2 hover:underline">
          View on Imports
        </Link>
      </div>
    </div>
  );
}
