import { clsx } from "clsx";
import type { ReactNode } from "react";
import type { Availability, Stage, Tier } from "../lib/types";

/* ── SEAL primitives ──────────────────────────────────────────────── */

export function MetricCard({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className="rounded-2xl border border-[var(--line)] bg-white p-5 shadow-[var(--shadow-sm)]">
      <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--ink-muted)]">{label}</div>
      <div
        className={clsx(
          "tabular mt-3 text-3xl font-semibold tracking-tightish",
          tone === "good" ? "text-[var(--exact)]" : tone === "warn" ? "text-[var(--partial)]" : tone === "bad" ? "text-red-600" : "text-[var(--ink)]",
        )}
      >
        {value}
      </div>
      {hint && <div className="mt-1 text-xs text-[var(--ink-muted)]">{hint}</div>}
    </div>
  );
}

export function Button({
  children,
  variant = "primary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger" | "soft" | "dark"; size?: "sm" | "md" }) {
  const styles = {
    primary: "bg-[#0071e3] text-white hover:bg-[#0077ed] active:bg-[#0058ae]",
    ghost: "bg-white text-[var(--ink)] hover:bg-[var(--bg-muted)] border border-[var(--line)]",
    danger: "bg-red-500 text-white hover:bg-red-600",
    soft: "bg-[var(--accent-soft)] text-[var(--accent)] hover:opacity-90",
    dark: "bg-[#1d1d1f] text-white hover:bg-black",
  };
  return (
    <button
      className={clsx(
        "inline-flex items-center justify-center gap-2 rounded-lg font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40",
        size === "sm" ? "px-2.5 py-1 text-[12px]" : "px-4 py-2 text-[13px]",
        styles[variant],
        className,
      )}
      {...props}
    >
      {children}
    </button>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-[12px] font-medium text-[var(--ink-muted)]">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-[var(--ink-faint)]">{hint}</span>}
    </label>
  );
}

export const inputClass =
  "w-full rounded-lg border border-[var(--line)] bg-white px-3 py-2 text-[13px] text-[var(--ink)] placeholder-[var(--ink-faint)] outline-none transition focus:border-[var(--accent)] focus:ring-2 focus:ring-[var(--accent-soft)]";

export const selectClass = inputClass + " pr-8";

export function EmptyState({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--line)] p-14 text-center">
      <div className="text-lg font-semibold text-[var(--ink)]">{title}</div>
      <p className="mx-auto mt-2 max-w-md text-[13px] text-[var(--ink-muted)]">{body}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ error }: { error: unknown }) {
  const msg = error instanceof Error ? error.message : "Something went wrong";
  return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-[13px] text-red-700">{msg}</div>;
}

export function PageLoading({ label = "Loading…" }: { label?: string }) {
  return (
    <div className="space-y-4" aria-busy="true" aria-live="polite">
      <div className="text-[12px] text-[var(--ink-muted)]">{label}</div>
      <div className="h-3 w-40 animate-pulse rounded bg-[var(--bg-muted)]" />
      <div className="h-40 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
      <div className="h-64 animate-pulse rounded-2xl bg-[var(--bg-muted)]" />
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={clsx("animate-pulse rounded-xl bg-[var(--bg-muted)]", className)} />;
}

export function PageHeader({ eyebrow, title, subtitle, actions }: { eyebrow: string; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <div className="text-[11px] uppercase tracking-[0.18em] text-[var(--ink-muted)]">{eyebrow}</div>
        <h1 className="mt-1 text-[32px] font-semibold leading-tight tracking-tightish">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-[var(--ink-muted)]">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}

export function Card({ title, children, className, actions }: { title?: ReactNode; children: ReactNode; className?: string; actions?: ReactNode }) {
  return (
    <section className={clsx("rounded-2xl border border-[var(--line)] bg-white p-5", className)}>
      {(title || actions) && (
        <div className="mb-4 flex items-center justify-between gap-3">
          {title && <h2 className="text-[13px] font-semibold text-[var(--ink)]">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

/* ── RAMP badges ───────────────────────────────────────────────────── */

const TIER_STYLE: Record<Tier, string> = {
  EXACT: "bg-emerald-50 text-emerald-700 border border-emerald-200",
  STRONG: "bg-[#e3f0fd] text-[#0058ae] border border-[#c3daf8]",
  PARTIAL: "bg-amber-50 text-amber-700 border border-amber-200",
  STRETCH: "border border-[var(--line)] text-[var(--ink-muted)]",
};
export function TierBadge({ tier }: { tier: Tier }) {
  return <span className={clsx("chip font-semibold", TIER_STYLE[tier])}>{tier.charAt(0) + tier.slice(1).toLowerCase()}</span>;
}

const AVAIL_STYLE: Record<Availability, string> = {
  BENCH: "bg-emerald-50 text-emerald-700",
  RELEASING: "bg-[#e3f0fd] text-[#0058ae]",
  ALLOCATED: "bg-[var(--bg-muted)] text-[var(--ink-muted)]",
  NOTICE: "bg-red-50 text-red-600",
  UNAVAILABLE: "bg-[var(--bg-muted)] text-[var(--ink-faint)]",
};
export function AvailabilityBadge({ status, from }: { status: Availability; from?: string | null }) {
  const label = status === "BENCH" ? "Bench" : status === "RELEASING" ? "Releasing" : status === "ALLOCATED" ? "Allocated" : status === "NOTICE" ? "Notice" : "Unavailable";
  return (
    <span className={clsx("chip", AVAIL_STYLE[status])}>
      {label}
      {from && status !== "BENCH" && <span className="opacity-70">· {fmtDate(from)}</span>}
    </span>
  );
}

export function PriorityBadge({ priority }: { priority: string }) {
  const s = priority === "P1" ? "bg-[#1d1d1f] text-white" : priority === "P2" ? "bg-[var(--bg-muted)] text-[var(--ink)]" : "border border-[var(--line)] text-[var(--ink-muted)]";
  return <span className={clsx("chip font-semibold", s)}>{priority}</span>;
}

export const REQUIREMENT_STATUS_LABEL: Record<string, string> = {
  OPEN: "Requirement Status Open",
  SOURCING: "Requirement Status In Progress",
  PROPOSED: "Requirement Status Proposed",
  ON_HOLD: "Requirement Status On Hold",
  FULFILLED: "Requirement Status Fulfilled",
  CANCELLED: "Requirement Status Cancelled",
};

export function requirementStatusLabel(status: string, sheet?: string | null) {
  const word = sheet?.trim();
  if (word) return `Requirement Status ${word}`;
  return REQUIREMENT_STATUS_LABEL[status] ?? `Requirement Status ${status.replaceAll("_", " ").toLowerCase()}`;
}

const RGS_STATUS: Record<string, string> = {
  OPEN: "bg-[#e3f0fd] text-[#0058ae]",
  SOURCING: "bg-amber-50 text-amber-700",
  PROPOSED: "bg-violet-50 text-violet-700",
  ON_HOLD: "bg-[var(--bg-muted)] text-[var(--ink-muted)]",
  FULFILLED: "bg-emerald-50 text-emerald-700",
  CANCELLED: "bg-[var(--bg-muted)] text-[var(--ink-faint)] line-through",
};
export function RgsStatusBadge({ status, sheet }: { status: string; sheet?: string | null }) {
  const word = (sheet ?? "").toLowerCase();
  const tone = word.includes("lock")
    ? "bg-[var(--bg-muted)] text-[var(--ink)]"
    : word.includes("progress")
      ? RGS_STATUS.SOURCING
      : word.includes("propos")
        ? RGS_STATUS.PROPOSED
        : RGS_STATUS[status] ?? "bg-[var(--bg-muted)]";
  return <span className={clsx("chip", tone)}>{requirementStatusLabel(status, sheet)}</span>;
}

const STAGE_STYLE: Record<Stage, string> = {
  SHORTLISTED: "bg-[var(--bg-muted)] text-[var(--ink)]",
  PROPOSED: "bg-[#e3f0fd] text-[#0058ae]",
  INTERVIEW: "bg-violet-50 text-violet-700",
  SELECTED: "bg-emerald-50 text-emerald-700",
  REJECTED: "bg-red-50 text-red-600",
  WITHDRAWN: "text-[var(--ink-faint)] border border-[var(--line)]",
};
export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={clsx("chip", STAGE_STYLE[stage])}>{stage.charAt(0) + stage.slice(1).toLowerCase()}</span>;
}

export function SkillChip({ name, kind, title }: { name: string; kind?: "matched" | "partial" | "gap" | "mandatory" | "desired" | "neutral"; title?: string }) {
  const s = {
    matched: "bg-emerald-50 text-emerald-700",
    partial: "bg-amber-50 text-amber-700",
    gap: "bg-red-50 text-red-600 line-through decoration-red-300",
    mandatory: "bg-[#1d1d1f] text-white",
    desired: "border border-[var(--line)] text-[var(--ink)]",
    neutral: "bg-[var(--bg-muted)] text-[var(--ink)]",
  }[kind ?? "neutral"];
  return (
    <span className={clsx("chip", s)} title={title}>
      {name}
    </span>
  );
}

export function ScoreBar({ score, tier, width = 120 }: { score: number; tier?: Tier; width?: number }) {
  const color = tier === "EXACT" ? "var(--exact)" : tier === "STRONG" ? "var(--strong)" : tier === "PARTIAL" ? "var(--partial)" : "var(--stretch)";
  return (
    <div className="flex items-center gap-2">
      <div className="h-1.5 overflow-hidden rounded-full bg-[var(--bg-muted)]" style={{ width }}>
        <div className="h-full rounded-full transition-all" style={{ width: `${Math.max(2, Math.min(100, score))}%`, background: color }} />
      </div>
      <span className="tabular w-9 text-right text-[13px] font-semibold">{score.toFixed(0)}</span>
    </div>
  );
}

export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} className="inline-flex items-center gap-2 text-[12px] text-[var(--ink)]">
      <span className={clsx("relative inline-block h-[18px] w-8 rounded-full transition", checked ? "bg-[#0071e3]" : "bg-[var(--line)]")}>
        <span className={clsx("absolute top-[2px] h-[14px] w-[14px] rounded-full bg-white shadow transition-all", checked ? "left-[16px]" : "left-[2px]")} />
      </span>
      {label}
    </button>
  );
}

export function Pager({ page, pageSize, total, onPage }: { page: number; pageSize: number; total: number; onPage: (p: number) => void }) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex items-center justify-between pt-3 text-[12px] text-[var(--ink-muted)]">
      <span className="tabular">
        {total === 0 ? "No results" : `${(page - 1) * pageSize + 1}–${Math.min(total, page * pageSize)} of ${total}`}
      </span>
      <div className="flex gap-1">
        <Button size="sm" variant="ghost" disabled={page <= 1} onClick={() => onPage(page - 1)}>
          Previous
        </Button>
        <Button size="sm" variant="ghost" disabled={page >= pages} onClick={() => onPage(page + 1)}>
          Next
        </Button>
      </div>
    </div>
  );
}

export const th = "px-3 py-2.5 text-left text-[11px] font-semibold uppercase tracking-[0.1em] text-[var(--ink-muted)]";
export const td = "px-3 py-3 align-top text-[13px]";

export function fmtDate(d: string | Date | null | undefined) {
  if (!d) return "—";
  const x = typeof d === "string" ? new Date(d) : d;
  return x.toLocaleDateString(undefined, { day: "2-digit", month: "short", year: "2-digit" });
}

export function initials(name: string) {
  const p = name.split(/\s+/).filter(Boolean);
  return (p.length > 1 ? p[0][0] + p[p.length - 1][0] : name.slice(0, 2)).toUpperCase();
}

export function Avatar({ name, size = 32 }: { name: string; size?: number }) {
  return (
    <div
      className="flex shrink-0 items-center justify-center rounded-full bg-[#1d1d1f] font-semibold uppercase text-white"
      style={{ width: size, height: size, fontSize: size * 0.34 }}
    >
      {initials(name)}
    </div>
  );
}
