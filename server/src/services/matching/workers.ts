import { availableParallelism } from "node:os";
import { setImmediate } from "node:timers/promises";
import { Worker } from "node:worker_threads";
import { SkillIndex } from "../skills/normalizer.js";
import type { MatchConfig, ProfileInput, RequirementInput } from "./engine.js";
import { IndexedMatcher, type IndexedResult } from "./indexed.js";

type Row = { id: string; result: IndexedResult };
type MatchData = {
  pool: ProfileInput[];
  index: Pick<SkillIndex, "meta" | "children" | "related">;
  cfg: MatchConfig;
  now: Date;
  limit: number;
};

export function createBatchMatcher({ pool, index, cfg, now, limit }: MatchData) {
  // Structured clone preserves Map/Set insertion order, including tied skill evidence.
  // Prepared inputs need no aliases, regexes or memoized traversals from the parent.
  const skills = Object.assign(new SkillIndex([], []), index);
  const matcher = new IndexedMatcher(pool, skills, cfg, now);
  return (batch: RequirementInput[]): Row[] => batch.map((req) => ({ id: req.id, result: matcher.match(req, limit) }));
}

const BATCH_SIZE = 8;

export async function runWorkers(
  pool: ProfileInput[], index: SkillIndex, cfg: MatchConfig, now: Date,
  requests: RequirementInput[], limit: number, workerCount: number,
  onBatch: (rows: Row[]) => Promise<void>, checkCancelled: () => void,
): Promise<void> {
  checkCancelled();
  if (!requests.length) return;
  const { meta, children, related } = index;
  const data = { pool, index: { meta, children, related }, cfg, now, limit };
  const count = Math.min(Math.floor(workerCount), availableParallelism(), Math.ceil(requests.length / BATCH_SIZE));
  if (!import.meta.url.endsWith(".js") || !(count > 0)) {
    const match = createBatchMatcher(data);
    for (let i = 0; i < requests.length; i += BATCH_SIZE) {
      await setImmediate();
      checkCancelled();
      await onBatch(match(requests.slice(i, i + BATCH_SIZE)));
      checkCancelled();
    }
    return;
  }

  const workers: Worker[] = [];
  let next = 0;
  let completed = 0;
  let stopped = false;
  let writes = Promise.resolve();
  function dispatch(worker: Worker) {
    if (next >= requests.length) return;
    worker.postMessage(requests.slice(next, next + BATCH_SIZE));
    next += BATCH_SIZE;
  }

  try {
    await new Promise<void>((resolve, reject) => {
      for (let i = 0; i < count; i++) {
        // Compiled worker files must not inherit eval-only flags such as --input-type.
        const worker = new Worker(new URL("./matchWorker.js", import.meta.url), { workerData: data, execArgv: [] });
        workers.push(worker);
        worker.on("error", reject);
        worker.on("messageerror", reject);
        worker.on("exit", (code) => {
          if (!stopped) reject(new Error(`Matching worker exited unexpectedly (${code})`));
        });
        worker.on("message", (rows: Row[]) => {
          // One outstanding batch per worker, including time queued behind a slow writer.
          writes = writes.then(async () => {
            if (stopped) return;
            checkCancelled();
            await onBatch(rows);
            if (stopped) return;
            checkCancelled();
            completed += rows.length;
            if (completed === requests.length) resolve();
            else dispatch(worker);
          }).catch(reject);
        });
        dispatch(worker);
      }
    });
  } finally {
    stopped = true;
    await Promise.allSettled([writes, ...workers.map((worker) => worker.terminate())]);
  }
}
