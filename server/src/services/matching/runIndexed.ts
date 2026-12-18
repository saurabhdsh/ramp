import { availableParallelism } from "node:os";
import { isDeepStrictEqual } from "node:util";
import { setImmediate as yieldThread } from "node:timers/promises";
import { logger } from "../../lib/logger.js";
import type { SkillIndex } from "../skills/normalizer.js";
import { matchProfile, rankMatches, type MatchConfig, type ProfileInput, type RequirementInput } from "./engine.js";
import { fingerprintFor } from "./fingerprint.js";
import { IndexedMatcher, type IndexedResult } from "./indexed.js";
import { createPublisher } from "./publish.js";
import { runWorkers } from "./workers.js";

type Target = {
  input: RequirementInput;
  expectedUpdatedAt: Date;
  country?: string;
  previous: string | null;
  stored: number;
};

type Options = {
  pool: ProfileInput[];
  index: SkillIndex;
  cfg: MatchConfig;
  targets: Target[];
  limit: number;
  workers: number;
  verify: boolean;
  checkCancelled: () => void;
  progress: (done: number) => Promise<void>;
  history?: {
    publishLive: boolean;
    record: (req: RequirementInput, result: IndexedResult) => Promise<void>;
    finish: NonNullable<Parameters<typeof createPublisher>[1]>;
  };
};

/** Check every person below the cutoff AND the real worker output before publication. */
function createVerifier(opts: Options, now: Date) {
  const { pool, index, cfg } = opts;
  const matcher = new IndexedMatcher(pool, index, cfg, now);
  const byId = new Map(pool.map((p) => [p.id, p]));
  return async (input: RequirementInput, staged: IndexedResult) => {
    opts.checkCancelled();
    const expected = rankMatches(pool.map((p) => matchProfile(input, p, index, cfg, now)).filter((m) => m !== null), byId);
    const actual = matcher.match(input, pool.length);
    const counts = { EXACT: 0, STRONG: 0, PARTIAL: 0, STRETCH: 0 };
    for (const row of expected) counts[row.tier]++;
    if (!isDeepStrictEqual(actual.top, expected) || !isDeepStrictEqual(actual.counts, counts)
      || !isDeepStrictEqual(staged.top, expected.slice(0, opts.limit)) || !isDeepStrictEqual(staged.counts, counts)) {
      throw new Error(`Matching parity check failed for requirement ${input.id}. Previous results retained.`);
    }
    await yieldThread();
  };
}

export async function runIndexed(opts: Options) {
  const { pool, index, cfg, targets, limit, checkCancelled, progress } = opts;
  const now = new Date();
  const verify = opts.verify ? createVerifier(opts, now) : null;
  const fingerprint = fingerprintFor(pool, index, cfg, now, limit);
  const groups = new Map<string, Target[]>();
  const keys = new Map<string, string>();
  const requests: RequirementInput[] = [];
  let done = 0, matches = 0, evaluated = 0;
  for (const target of targets) {
    const key = fingerprint(target.input);
    if (!opts.history && !opts.verify && !target.country && target.previous === `${key}:${target.stored}`) {
      matches += target.stored;
      done++;
      continue;
    }
    let group = groups.get(key);
    if (!group) {
      groups.set(key, group = []);
      requests.push(target.input);
      keys.set(target.input.id, key);
    }
    group.push(target);
  }
  const reused = done;
  const workerCount = requests.length * pool.length < 100_000 ? 0
    : Math.min(opts.workers, Math.max(1, availableParallelism() - 1), requests.length);
  logger.info("matching plan", { total: targets.length, people: pool.length, reused, distinct: requests.length, workerCount });
  const publisher = createPublisher(checkCancelled, opts.history?.finish);
  const preparedAt = Date.now();
  const stage = async (rows: { id: string; result: IndexedResult }[]) => {
    for (const { id, result } of rows) {
      checkCancelled();
      const key = keys.get(id)!;
      const group = groups.get(key)!;
      evaluated += result.evaluated;
      if (verify) for (const target of group) await verify(target.input, result);
      for (let i = 0; i < group.length; i += 50) {
        const batch = group.slice(i, i + 50);
        if (opts.history) {
          for (const target of batch) await opts.history.record(target.input, result);
          if (i + batch.length < group.length) await progress(done + i + batch.length);
          if (!opts.history.publishLive) continue;
        }
        await publisher.stage(batch.map((target) => ({
          id: target.input.id, expectedUpdatedAt: target.expectedUpdatedAt,
          country: target.country, counts: result.counts, top: result.top,
          fingerprint: `${key}:${result.top.length}`,
        })));
      }
      matches += result.top.length * group.length;
      done += group.length;
    }
    // Do not advertise 100% until the new counts and shortlists have committed.
    if (done < targets.length) await progress(done);
  };
  try {
    if (reused && done < targets.length) await progress(done);
    if (requests.length) await runWorkers(pool, index, cfg, now, requests, limit, workerCount, stage, checkCancelled);
    checkCancelled();
    if (done !== targets.length) throw new Error("Matching incomplete. Previous results retained.");
    const scoredAt = Date.now();
    if (requests.length) await publisher.publish();
    const publishedAt = Date.now();
    logger.info("indexed matching complete", {
      prepareMs: preparedAt - +now, scoringAndStageMs: scoredAt - preparedAt, publishMs: publishedAt - scoredAt,
      evaluated, reused, requirements: done, matches, verified: opts.verify,
    });
    await progress(done);
    return matches;
  } finally {
    await publisher.dispose();
  }
}
