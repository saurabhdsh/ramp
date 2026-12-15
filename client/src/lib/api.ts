const TOKEN_KEY = "ramp_access";

export const getToken = () => sessionStorage.getItem(TOKEN_KEY);
export function setToken(token: string | null) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

let refreshing: Promise<string | null> | null = null;
async function refreshAccess() {
  refreshing ??= fetch("/api/auth/refresh", { method: "POST", credentials: "include" })
    .then(async (r) => {
      if (!r.ok) return null;
      const data = await r.json();
      setToken(data.accessToken);
      return data.accessToken as string;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

async function authedFetch(path: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body && !(init.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const token = getToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const quarter = sessionStorage.getItem("ramp_quarter");
  if (quarter) headers.set("X-Ramp-Quarter", quarter);
  let res = await fetch(path, { ...init, headers, credentials: "include" });
  if (res.status === 401 && !path.includes("/api/auth/login")) {
    const next = await refreshAccess();
    if (next) {
      headers.set("Authorization", `Bearer ${next}`);
      res = await fetch(path, { ...init, headers, credentials: "include" });
    }
  }
  return res;
}

export class ApiError extends Error {
  constructor(message: string, public status: number, public code?: string) {
    super(message);
  }
}

export async function api<T>(path: string, init: RequestInit = {}): Promise<T> {
  const res = await authedFetch(path, init);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new ApiError(body.error || res.statusText, res.status, body.code);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

export type ImportStreamProgress = {
  phase: "reading" | "importing" | "intelligence" | "matching" | "done";
  done: number;
  total: number;
  inserted: number;
  updated: number;
  failed: number;
  message: string;
};

type DeferredImportResult = {
  importDeferred?: boolean;
  matchingDeferred?: boolean;
  batch: { id: string };
};

async function pollDeferredImport<T>(batchId: string, onProgress: (p: ImportStreamProgress) => void): Promise<T> {
  for (;;) {
    await new Promise((r) => setTimeout(r, 1500));
    const snap = await api<{
      status: "running" | "done" | "failed";
      phase?: ImportStreamProgress["phase"];
      done?: number;
      total?: number;
      inserted?: number;
      updated?: number;
      failed?: number;
      message?: string;
      error?: string;
      result?: T;
    }>(`/api/imports/${batchId}/job`);
    if (snap.status === "running") {
      onProgress({
        phase: snap.phase || "importing",
        done: snap.done ?? 0,
        total: snap.total ?? 0,
        inserted: snap.inserted ?? 0,
        updated: snap.updated ?? 0,
        failed: snap.failed ?? 0,
        message: snap.message || "Importing…",
      });
      continue;
    }
    if (snap.status === "failed") {
      throw new ApiError(snap.error || snap.message || "Import failed", 500, "IMPORT_FAILED");
    }
    if (snap.result !== undefined) return snap.result;
    throw new ApiError("Import finished without a result", 500);
  }
}

/** POST /api/imports/commit with NDJSON progress lines. Talent Pool continues via /job poll. */
export async function commitImportWithProgress<T>(
  body: FormData,
  onProgress: (p: ImportStreamProgress) => void,
): Promise<T> {
  let res: Response;
  try {
    res = await authedFetch("/api/imports/commit?stream=1", {
      method: "POST",
      body,
      headers: { Accept: "application/x-ndjson" },
    });
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    // Safari: TypeError "Load failed"; Chromium: "Failed to fetch"
    if (/load failed|failed to fetch|networkerror/i.test(raw)) {
      throw new ApiError(
        "Network dropped during import (common on Safari with large Talent Pool files). Pull the latest build — Talent Pool now imports in the background. Check Imports history before retrying.",
        0,
        "NETWORK",
      );
    }
    throw err;
  }
  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new ApiError((errBody as { error?: string }).error || res.statusText, res.status, (errBody as { code?: string }).code);
  }
  if (!res.body) throw new ApiError("No response body from import", 500);

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let result: T | undefined;
  let streamError: ApiError | undefined;
  let lastPhase: ImportStreamProgress["phase"] | undefined;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg: { type?: string; result?: T; error?: string; code?: string } & Partial<ImportStreamProgress>;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      return;
    }
    if (msg.type === "progress") {
      lastPhase = (msg.phase as ImportStreamProgress["phase"]) || "importing";
      onProgress({
        phase: lastPhase,
        done: msg.done ?? 0,
        total: msg.total ?? 0,
        inserted: msg.inserted ?? 0,
        updated: msg.updated ?? 0,
        failed: msg.failed ?? 0,
        message: msg.message || "",
      });
    } else if (msg.type === "done" && msg.result !== undefined) {
      result = msg.result;
    } else if (msg.type === "error") {
      streamError = new ApiError(msg.error || "Import failed", 500, msg.code);
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (value) {
        buffer += decoder.decode(value, { stream: true });
        const parts = buffer.split("\n");
        buffer = parts.pop() ?? "";
        for (const line of parts) handleLine(line);
      }
      if (done) break;
    }
  } catch {
    // Browser / proxy dropped the stream (common during long matching).
    if (result !== undefined) {
      const deferred = result as DeferredImportResult;
      if (deferred.importDeferred && deferred.batch?.id) {
        return pollDeferredImport<T>(deferred.batch.id, onProgress);
      }
      return result;
    }
    const hint =
      lastPhase === "matching"
        ? "Connection dropped while matching. The sheet was usually imported already — open Requirements to confirm, or re-import / rematch if coverage looks empty."
        : lastPhase === "intelligence" || lastPhase === "importing"
          ? "Connection dropped during import. Check Imports history — the batch may still have completed on the server."
          : "Network error during import (Safari often shows this as “Load failed”). Check Imports history and try again after redeploying the background import fix.";
    throw new ApiError(hint, 0, "NETWORK");
  }
  if (buffer.trim()) handleLine(buffer);

  if (streamError) throw streamError;
  if (result === undefined) {
    if (lastPhase === "matching") {
      throw new ApiError(
        "Connection closed during matching. The sheet was usually imported — check Requirements, then rematch if needed.",
        0,
        "NETWORK",
      );
    }
    throw new ApiError("Import finished without a result", 500);
  }

  const deferred = result as DeferredImportResult;
  if (deferred.importDeferred && deferred.batch?.id) {
    onProgress({
      phase: "reading",
      done: 0,
      total: 0,
      inserted: 0,
      updated: 0,
      failed: 0,
      message: "Import running in the background…",
    });
    return pollDeferredImport<T>(deferred.batch.id, onProgress);
  }
  return result;
}

export async function downloadFile(path: string, fallbackName: string) {
  const res = await authedFetch(path);
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error((body as { error?: string }).error || res.statusText);
  }
  const blob = await res.blob();
  const match = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "");
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = match?.[1] ?? fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export const qs = (o: Record<string, string | number | boolean | undefined | null>) =>
  Object.entries(o)
    .filter(([, v]) => v !== undefined && v !== null && v !== "")
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
    .join("&");
