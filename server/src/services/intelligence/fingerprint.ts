import { createHash } from "node:crypto";
import { NORMALIZATION_VERSION } from "./types.js";
import { DICTIONARY_VERSION } from "./dictionary.js";

/** Stable fingerprint of source row + normalization version for incremental reprocessing. */
export function sourceFingerprint(raw: Record<string, unknown> | null | undefined): string {
  const entries = Object.entries(raw ?? {})
    .map(([k, v]) => [k, v == null ? "" : String(v)] as const)
    .sort(([a], [b]) => a.localeCompare(b));
  const payload = JSON.stringify({
    v: NORMALIZATION_VERSION,
    d: DICTIONARY_VERSION,
    row: entries,
  });
  return createHash("sha256").update(payload).digest("hex").slice(0, 40);
}
