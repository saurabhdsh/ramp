import type { ConfidenceClass, EvidenceField, ExtractionMethod } from "./types.js";

export function blank(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\u00a0/g, " ").trim();
  if (!s || /^(not available|n\/a|na|nil|none|tbd|-+|null)$/i.test(s)) return null;
  return s;
}

export function cell(raw: Record<string, unknown> | null | undefined, ...keys: string[]): string | null {
  if (!raw) return null;
  for (const key of keys) {
    if (key in raw) {
      const v = blank(raw[key]);
      if (v) return v;
    }
  }
  // case-insensitive fallback
  const lower = new Map(Object.keys(raw).map((k) => [k.toLowerCase(), k]));
  for (const key of keys) {
    const actual = lower.get(key.toLowerCase());
    if (actual) {
      const v = blank(raw[actual]);
      if (v) return v;
    }
  }
  return null;
}

export function evid<T>(
  value: T,
  opts: {
    original?: string | null;
    sourceColumn?: string | null;
    sourceRowId?: string | null;
    method?: ExtractionMethod;
    evidence?: string[];
    confidence?: ConfidenceClass;
    conflict?: boolean;
    needsReview?: boolean;
  } = {},
): EvidenceField<T> {
  return {
    value,
    original: opts.original ?? (value == null ? null : String(value)),
    sourceColumn: opts.sourceColumn ?? null,
    sourceRowId: opts.sourceRowId ?? null,
    method: opts.method ?? (value == null || value === "" ? "unresolved" : "explicit"),
    evidence: opts.evidence ?? [],
    confidence: opts.confidence ?? (value == null || value === "" ? "low" : "high"),
    conflict: opts.conflict ?? false,
    needsReview: opts.needsReview ?? false,
  };
}

export function yn(v: string | null): boolean | null {
  if (!v) return null;
  if (/^(y|yes|true|1)$/i.test(v)) return true;
  if (/^(n|no|false|0)$/i.test(v)) return false;
  return null;
}

export function num(v: string | null): number | null {
  if (!v) return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

export function titleCaseCity(s: string): string {
  return s
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}
