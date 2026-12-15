import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Download, Loader2, X } from "lucide-react";
import { api, downloadFile, qs } from "../lib/api";
import { Button, selectClass } from "./ui";

type ExtractFilters = {
  topN: string;
  rgsMatchCount: string;
  minTier: string;
  priority: string;
  includeAllocated: boolean;
};

type ExtractPreview = {
  quarterLabel: string;
  filters: { topN: number; rgsMatchCount: string; minTier: string; priority?: string; includeAllocated: boolean };
  rgsInScope: number;
  rgsIncluded: number;
  matchRows: number;
  distribution: { label: string; count: number }[];
};

export function MatchingExtractPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [filters, setFilters] = useState<ExtractFilters>({
    topN: "3",
    rgsMatchCount: "gte1",
    minTier: "PARTIAL",
    priority: "",
    includeAllocated: false,
  });
  const [downloading, setDownloading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const query = useMemo(
    () =>
      qs({
        topN: filters.topN,
        rgsMatchCount: filters.rgsMatchCount,
        minTier: filters.minTier,
        priority: filters.priority || undefined,
        includeAllocated: filters.includeAllocated ? "true" : undefined,
      }),
    [filters],
  );

  const preview = useQuery({
    queryKey: ["matching-extract-preview", query],
    queryFn: () => api<ExtractPreview>(`/api/dashboard/matching-extract/preview?${query}`),
    enabled: open,
  });

  if (!open) return null;

  const runDownload = async () => {
    setError(null);
    setDownloading(true);
    try {
      const label = preview.data?.quarterLabel?.replace(/[^\w.-]+/g, "_") ?? "quarter";
      await downloadFile(`/api/dashboard/matching-extract?${query}`, `RAMP_Matching_${label}.xlsx`);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Extract failed");
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-black/35 px-4 pt-16 sm:pt-24" onClick={onClose}>
      <div
        className="w-full max-w-lg rounded-2xl border border-[var(--line)] bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="matching-extract-title"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="matching-extract-title" className="text-[16px] font-semibold text-[var(--ink)]">
              Extract matching sheet
            </h2>
            <p className="mt-1 text-[12px] text-[var(--ink-muted)]">
              Quarter-wise export of stored matches. Set how many profiles per RGS and which RGS to include before downloading.
            </p>
          </div>
          <button type="button" className="rounded-lg p-1 text-[var(--ink-faint)] hover:bg-[var(--bg-muted)] hover:text-[var(--ink)]" onClick={onClose} aria-label="Close">
            <X size={16} />
          </button>
        </div>

        <div className="mt-4 space-y-3">
          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[var(--ink-muted)]">Matches to extract per RGS</span>
            <select className={selectClass + " w-full"} value={filters.topN} onChange={(e) => setFilters((f) => ({ ...f, topN: e.target.value }))}>
              <option value="1">Top 1 match only</option>
              <option value="3">Top 3 matches</option>
              <option value="5">Top 5 matches</option>
              <option value="10">Top 10 matches</option>
              <option value="20">Top 20 matches</option>
            </select>
            <span className="block text-[11px] text-[var(--ink-faint)]">Example: an RGS with 5 fits still exports only this many rows.</span>
          </label>

          <label className="block space-y-1">
            <span className="text-[12px] font-medium text-[var(--ink-muted)]">Which RGS to include</span>
            <select
              className={selectClass + " w-full"}
              value={filters.rgsMatchCount}
              onChange={(e) => setFilters((f) => ({ ...f, rgsMatchCount: e.target.value }))}
            >
              <option value="gte1">Any RGS with at least 1 match</option>
              <option value="eq1">Only RGS with exactly 1 match</option>
              <option value="gte3">Only RGS with 3+ matches</option>
              <option value="gte5">Only RGS with 5+ matches</option>
            </select>
            <span className="block text-[11px] text-[var(--ink-faint)]">Filters on how many qualifying people that RGS already has.</span>
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[var(--ink-muted)]">Minimum fit tier</span>
              <select className={selectClass + " w-full"} value={filters.minTier} onChange={(e) => setFilters((f) => ({ ...f, minTier: e.target.value }))}>
                <option value="PARTIAL">Exact + Strong + Partial</option>
                <option value="STRONG">Exact + Strong</option>
                <option value="EXACT">Exact only</option>
              </select>
            </label>
            <label className="block space-y-1">
              <span className="text-[12px] font-medium text-[var(--ink-muted)]">Priority</span>
              <select className={selectClass + " w-full"} value={filters.priority} onChange={(e) => setFilters((f) => ({ ...f, priority: e.target.value }))}>
                <option value="">Any priority</option>
                <option value="P1">P1 only</option>
                <option value="P2">P2 only</option>
                <option value="P3">P3 only</option>
              </select>
            </label>
          </div>

          <label className="flex items-center gap-2 text-[13px] text-[var(--ink)]">
            <input
              type="checkbox"
              className="rounded border-[var(--line)]"
              checked={filters.includeAllocated}
              onChange={(e) => setFilters((f) => ({ ...f, includeAllocated: e.target.checked }))}
            />
            Include allocated people
          </label>
        </div>

        <div className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--bg-raised)] px-4 py-3">
          {preview.isFetching ? (
            <div className="flex items-center gap-2 text-[13px] text-[var(--ink-muted)]">
              <Loader2 size={14} className="animate-spin" /> Updating preview…
            </div>
          ) : preview.error ? (
            <p className="text-[13px] text-red-600">{preview.error instanceof Error ? preview.error.message : "Preview failed"}</p>
          ) : preview.data ? (
            <div className="space-y-2">
              <div className="text-[12px] text-[var(--ink-muted)]">
                Quarter <span className="font-semibold text-[var(--ink)]">{preview.data.quarterLabel}</span>
                {" · "}
                {preview.data.rgsInScope.toLocaleString()} open RGS in scope
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
                <span>
                  <span className="tabular font-semibold">{preview.data.rgsIncluded.toLocaleString()}</span> RGS included
                </span>
                <span>
                  <span className="tabular font-semibold">{preview.data.matchRows.toLocaleString()}</span> match rows
                </span>
              </div>
              <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-[var(--ink-faint)]">
                {preview.data.distribution
                  .filter((d) => d.label !== "No qualifying match")
                  .map((d) => (
                    <span key={d.label}>
                      {d.label}: {d.count}
                    </span>
                  ))}
              </div>
            </div>
          ) : null}
        </div>

        {error ? <p className="mt-3 text-[13px] text-red-600">{error}</p> : null}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onClose} disabled={downloading}>
            Cancel
          </Button>
          <Button onClick={runDownload} disabled={downloading || preview.isFetching || !preview.data?.matchRows}>
            {downloading ? (
              <>
                <Loader2 size={14} className="animate-spin" /> Extracting…
              </>
            ) : (
              <>
                <Download size={14} /> Download Excel
              </>
            )}
          </Button>
        </div>
      </div>
    </div>
  );
}
