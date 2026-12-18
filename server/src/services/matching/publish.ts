import { prisma } from "../../lib/prisma.js";
import type { Prisma } from "../../generated/prisma/client.js";
import type { MatchOutcome } from "./engine.js";

export type MatchWrite = {
  id: string;
  fingerprint: string;
  expectedUpdatedAt: Date;
  country?: string;
  counts: { EXACT: number; STRONG: number; PARTIAL: number; STRETCH: number };
  top: MatchOutcome[];
};

// Bound both the retained JSON per job and the size of a single database request.
const MAX_STAGED_BYTES = 256 * 1024 * 1024;
const MAX_BATCH_BYTES = 4 * 1024 * 1024;
const MAX_BATCH_ROWS = 500;
type Batch = { headers: string[]; matches: string[]; bytes: number };

function leanMatch(o: MatchOutcome, index: number) {
  return {
    profileId: o.profileId,
    rank: index + 1,
    breakdown: {
      matched: o.matched,
      partial: o.partial,
      gaps: o.gaps,
      flags: o.flags,
      score: o.score,
      tier: o.tier,
      mandatoryCoverage: o.mandatoryCoverage,
    },
  };
}

function transient(error: unknown) {
  const e = error as { code?: string; meta?: { code?: string }; message?: string } | null;
  // Prisma can wrap a PostgreSQL SQLSTATE in P2010 for raw statements.
  const code = e?.meta?.code ?? e?.code;
  if (code && ["P2024", "P2034", "40001", "40P01", "55P03"].includes(code)) return true;
  return /deadlock detected|could not serialize access|unable to start a transaction|timed out fetching|transaction.*timeout/i.test(
    e?.message ?? "",
  );
}

/** One publisher per job. Scoring holds neither a connection nor a database lock. */
export function createPublisher(checkCancelled: () => void, finish?: (tx: Prisma.TransactionClient) => Promise<void>) {
  const batches: Batch[] = [];
  const ids = new Set<string>();
  let stagedBytes = 0;
  let publishing = false;
  let disposed = false;

  function checkActive() {
    checkCancelled();
    if (disposed) throw new Error("Match publisher disposed");
  }

  async function dispose() {
    disposed = true;
    batches.length = 0;
    ids.clear();
  }

  async function stage(rows: MatchWrite[]) {
    if (publishing) throw new Error("Match publication already started");
    try {
      checkActive();
      for (const { id, fingerprint, expectedUpdatedAt, country, counts, top } of rows) {
        checkCancelled();
        if (!id || ids.has(id)) throw new Error("Missing or duplicate staged requirement ID");
        const header = JSON.stringify({
          id, country, fingerprint, expected: expectedUpdatedAt, exact: counts.EXACT, strong: counts.STRONG, partial: counts.PARTIAL,
        });
        const matches = top.length ? JSON.stringify({ id, matches: top.map(leanMatch) }) : "";
        const bytes = Buffer.byteLength(header) + Buffer.byteLength(matches) + 4;
        if (bytes > MAX_BATCH_BYTES || stagedBytes + bytes > MAX_STAGED_BYTES) {
          throw new Error("Match staging capacity exceeded; reduce the shortlist size or rematch fewer requirements");
        }
        let batch = batches.at(-1);
        if (!batch || batch.bytes + bytes > MAX_BATCH_BYTES || batch.headers.length >= MAX_BATCH_ROWS) {
          batch = { headers: [], matches: [], bytes: 0 };
          batches.push(batch);
        }
        batch.headers.push(header);
        if (matches) batch.matches.push(matches);
        batch.bytes += bytes;
        stagedBytes += bytes;
        ids.add(id);
      }
    } catch (error) {
      await dispose(); // Never publish a prefix after a failed stage.
      throw error;
    }
  }

  async function writeAll() {
    await prisma.$transaction(async (tx) => {
      checkActive();
      const updatedAt = new Date().toISOString();
      for (const batch of batches) {
        const headers = `[${batch.headers.join(",")}]`;
        // Lock the target rows before replacing their results. A missing or newer
        // requirement invalidates this job, even if its shortlist is empty.
        const updated = await tx.$executeRaw`
          UPDATE "Requirement" AS r
          SET "poolExact" = s.exact, "poolStrong" = s.strong, "poolPartial" = s.partial,
              "matchFingerprint" = s.fingerprint, country = COALESCE(s.country, r.country), "updatedAt" = ${updatedAt}::timestamp
          FROM jsonb_to_recordset(${headers}::jsonb) AS s(
            id text, country text, fingerprint text, expected timestamp, exact int, strong int, partial int
          )
          WHERE r.id = s.id AND r."updatedAt" = s.expected
        `;
        checkActive();
        if (updated !== batch.headers.length) throw new Error("Requirements changed or disappeared during rematch");

        await tx.$executeRaw`
          DELETE FROM "MatchResult" AS m
          USING jsonb_to_recordset(${headers}::jsonb) AS s(id text)
          WHERE m."requirementId" = s.id
        `;
        checkActive();
        if (!batch.matches.length) continue;
        const matches = `[${batch.matches.join(",")}]`;
        // Use the FK to abort the whole transaction if a profile disappeared.
        await tx.$executeRaw`
          INSERT INTO "MatchResult" (id, "requirementId", "profileId", score, tier, rank, breakdown)
          SELECT gen_random_uuid()::text, s.id, m."profileId", (m.breakdown->>'score')::float8,
                 (m.breakdown->>'tier')::"MatchTier", m.rank, m.breakdown
          FROM jsonb_to_recordset(${matches}::jsonb) AS s(id text, matches jsonb)
          CROSS JOIN LATERAL jsonb_to_recordset(s.matches) AS m("profileId" text, rank int, breakdown jsonb)
        `;
        checkActive();
      }
      // History becomes visible in the same commit as the live shortlist.
      await finish?.(tx);
      checkActive();
    }, { maxWait: 60_000, timeout: 180_000 });
  }

  async function publish() {
    if (publishing) throw new Error("Match publication already started");
    publishing = true;
    try {
      checkActive();
      if (!batches.length && !finish) return;
      for (let attempt = 1; ; attempt++) {
        try {
          return await writeAll();
        } catch (error) {
          checkActive();
          if (attempt >= 4 || !transient(error)) throw error;
          await new Promise((resolve) => setTimeout(resolve, 200 * 2 ** (attempt - 1)));
          checkActive();
        }
      }
    } finally {
      await dispose();
    }
  }

  return { stage, publish, dispose };
}
