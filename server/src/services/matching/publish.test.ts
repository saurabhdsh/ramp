import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { SkillIndex } from "../skills/normalizer.js";
import { DEFAULT_CONFIG, type ProfileInput, type RequirementInput } from "./engine.js";
import { createPublisher, type MatchWrite } from "./publish.js";
import { runIndexed } from "./runIndexed.js";

const transaction = vi.hoisted(() => vi.fn());
vi.mock("../../lib/prisma.js", () => ({ prisma: { $transaction: transaction } }));
vi.mock("../../lib/logger.js", () => ({ logger: { info: vi.fn() } }));

// Exercise SQL and transaction boundaries without connecting to an application DB.
const db = new PGlite();
let statements: string[];

beforeAll(async () => {
  await db.exec(`
    CREATE TYPE "MatchTier" AS ENUM ('EXACT', 'STRONG', 'PARTIAL', 'STRETCH');
    CREATE TABLE "Requirement" (
      id text PRIMARY KEY, country text, "matchFingerprint" text, "updatedAt" timestamp(3) NOT NULL DEFAULT '2000-01-01',
      "poolExact" int DEFAULT 0, "poolStrong" int DEFAULT 0, "poolPartial" int DEFAULT 0
    );
    CREATE TABLE "Profile" (id text PRIMARY KEY);
    INSERT INTO "Profile" VALUES ('old'), ('a'), ('b');
    CREATE TABLE "MatchResult" (
      id text PRIMARY KEY, "requirementId" text REFERENCES "Requirement", "profileId" text REFERENCES "Profile",
      score float8 NOT NULL, tier "MatchTier" NOT NULL, rank int NOT NULL, breakdown jsonb NOT NULL,
      "computedAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, UNIQUE ("requirementId", "profileId")
    );
  `);
}, 15_000);

afterAll(async () => db.close());

beforeEach(async () => {
  statements = [];
  transaction.mockReset().mockImplementation((work) => db.transaction((tx) => work({
    async $executeRaw(parts: TemplateStringsArray, ...values: string[]) {
      const sql = parts.reduce((text, part, i) => `${text}$${i}${part}`);
      statements.push(sql);
      return (await tx.query(sql, values)).affectedRows;
    },
  })));
  await db.exec(`
    TRUNCATE "Requirement", "MatchResult";
    INSERT INTO "Requirement" (id, country) VALUES ('r1', 'US'), ('r2', 'UK'), ('other', 'IN');
    INSERT INTO "MatchResult" SELECT id, id, 'old', 1, 'STRETCH', 1, '{}' FROM "Requirement";
  `);
});

function row(id: string, ...profiles: string[]): MatchWrite {
  return {
    id,
    expectedUpdatedAt: new Date("2000-01-01T00:00:00.000Z"),
    fingerprint: `digest:${profiles.length}`,
    counts: { EXACT: 12, STRONG: 34, PARTIAL: 56, STRETCH: 78 },
    top: profiles.map((profileId, i) => ({
      profileId, score: 95.5 - i, tier: i ? "STRONG" : "EXACT", mandatoryCoverage: 0.75,
      matched: ["SQL"], partial: ["JS"], gaps: ["Java"], flags: ["won't relocate"], components: [], skills: [],
    })),
  };
}

async function originalResults() {
  const { rows } = await db.query(`SELECT id FROM "MatchResult" ORDER BY id`);
  expect(rows).toEqual([{ id: "other" }, { id: "r1" }, { id: "r2" }]);
  expect((await db.query(`SELECT id FROM "Requirement" WHERE "poolExact" <> 0`)).rows).toEqual([]);
  expect((await db.query(`SELECT id FROM "Requirement" WHERE "matchFingerprint" IS NOT NULL`)).rows).toEqual([]);
}

describe("match publisher", () => {
  it("verifies grouped RGS, skips an unchanged run, and promotes the next candidate after a removal", async () => {
    const index = new SkillIndex([{ id: "sql", name: "SQL", category: "db", parentId: null, aliases: [] }], []);
    const pool: ProfileInput[] = ["a", "b"].map((id) => ({
      id, employeeId: id, name: id, designation: null, grade: null, totalExperience: null, experienceMax: null,
      location: null, country: null, status: "BENCH", isActive: true, availableFrom: null, engagements: [],
      skills: new Map([["sql", { proficiency: 4, isPrimary: true, years: 2 }]]),
    }));
    const requests: RequirementInput[] = ["r1", "r2"].map((id) => ({
      id, rgsId: id, title: id, location: null, country: null, workMode: null, minExperience: null,
      maxExperience: null, grade: null, startDate: null,
      skills: [{ skillId: "sql", importance: "MANDATORY", minProficiency: null }],
    }));
    async function run(verify: boolean, history?: Parameters<typeof runIndexed>[0]["history"]) {
      const { rows } = await db.query<{ updatedAt: Date; matchFingerprint: string | null }>(
        `SELECT "updatedAt" AT TIME ZONE 'UTC' AS "updatedAt", "matchFingerprint"
         FROM "Requirement" WHERE id IN ('r1','r2') ORDER BY id`,
      );
      const targets = requests.map((input, i) => ({
        input, expectedUpdatedAt: rows[i].updatedAt, previous: rows[i].matchFingerprint, stored: 1,
      }));
      return runIndexed({ pool, index, cfg: DEFAULT_CONFIG, targets, verify, history, workers: 0, limit: 1,
        checkCancelled: () => {}, progress: async () => {} });
    }
    const published = async () => (await db.query(`
      SELECT "profileId", "poolExact" FROM "MatchResult" m JOIN "Requirement" r ON r.id = m."requirementId"
      WHERE r.id IN ('r1','r2') ORDER BY r.id`)).rows;
    expect(await run(true)).toBe(2);
    expect(await published()).toEqual(Array(2).fill({ profileId: "a", poolExact: 2 }));
    expect(await run(false)).toBe(2);
    expect(transaction).toHaveBeenCalledOnce();
    // File replay must record each grouped RGS, even if the live digest is unchanged.
    const record = vi.fn(async () => {});
    const finish = vi.fn(async () => {});
    statements.length = 0;
    await run(false, { publishLive: false, record, finish });
    expect(record).toHaveBeenCalledTimes(2);
    expect(finish).toHaveBeenCalledOnce();
    expect(statements).toEqual([]);
    pool.shift();
    await run(false, { publishLive: false, record, finish });
    expect(await published()).toEqual(Array(2).fill({ profileId: "a", poolExact: 2 }));
    expect(await run(false)).toBe(2);
    expect(await published()).toEqual(Array(2).fill({ profileId: "b", poolExact: 1 }));
  });

  it("rolls back the live shortlist if the selected pair goes stale before history commits", async () => {
    const job = createPublisher(() => {}, async () => { throw new Error("Imports changed"); });
    await job.stage([row("r1", "a")]);
    await expect(job.publish()).rejects.toThrow("Imports changed");
    await originalResults();
  });

  it("snapshots lean shortlists and replaces only staged IDs, including empty shortlists", async () => {
    const job = createPublisher(() => {});
    const first = row("r1", "b", "a");
    await job.stage([first]);
    first.top[0].matched.length = 0;
    first.counts.EXACT = 0;
    await job.stage([{ ...row("r2"), country: "Côte d'Ivoire" }]);
    expect(transaction).not.toHaveBeenCalled();
    await originalResults();

    await job.publish();
    expect(transaction).toHaveBeenCalledOnce();
    expect(statements).toHaveLength(3);
    expect(statements.join(" ")).not.toContain("Côte d'Ivoire");
    expect((await db.query(`SELECT "matchFingerprint" FROM "Requirement" WHERE id = 'r1'`)).rows)
      .toEqual([{ matchFingerprint: "digest:2" }]);
    const requirements = await db.query(`
      SELECT id, country, "poolExact", "poolStrong", "poolPartial", "updatedAt" > '2000-01-01' AS touched
      FROM "Requirement" ORDER BY id`);
    expect(requirements.rows).toEqual([
      { id: "other", country: "IN", poolExact: 0, poolStrong: 0, poolPartial: 0, touched: false },
      { id: "r1", country: "US", poolExact: 12, poolStrong: 34, poolPartial: 56, touched: true },
      { id: "r2", country: "Côte d'Ivoire", poolExact: 12, poolStrong: 34, poolPartial: 56, touched: true },
    ]);
    const results = await db.query<{ breakdown: unknown }>(`SELECT * FROM "MatchResult" ORDER BY "requirementId", rank`);
    expect(results.rows).toMatchObject([
      { id: "other", profileId: "old" },
      { id: expect.stringMatching(/^[0-9a-f-]{36}$/), requirementId: "r1", profileId: "b", score: 95.5, tier: "EXACT", rank: 1 },
      { requirementId: "r1", profileId: "a", score: 94.5, tier: "STRONG", rank: 2 },
    ]);
    expect(results.rows[1].breakdown).toEqual({
      matched: ["SQL"], partial: ["JS"], gaps: ["Java"], flags: ["won't relocate"],
      score: 95.5, tier: "EXACT", mandatoryCoverage: 0.75,
    });
  });

  it("skips empty jobs and skips inserts when all shortlists are empty", async () => {
    await createPublisher(() => {}).publish();
    expect(transaction).not.toHaveBeenCalled();
    const job = createPublisher(() => {});
    await job.stage([row("r1"), row("r2")]);
    await job.publish();
    expect(statements).toHaveLength(2);
    expect((await db.query(`SELECT id FROM "MatchResult"`)).rows).toEqual([{ id: "other" }]);
  });

  it("rolls back earlier batches if a later requirement is missing", async () => {
    await db.exec(`INSERT INTO "Requirement" (id) SELECT 'extra' || n FROM generate_series(1, 499) n`);
    const job = createPublisher(() => {});
    await job.stage([row("r1", "a"), ...Array.from({ length: 499 }, (_, i) => row(`extra${i + 1}`))]);
    await job.stage([row("missing")]);
    await expect(job.publish()).rejects.toThrow(/changed or disappeared/);
    expect(transaction).toHaveBeenCalledOnce();
    expect(statements).toHaveLength(4);
    await originalResults();
  });

  it("rejects newer requirements and deleted profiles without committing counts or deletes", async () => {
    const stale = createPublisher(() => {});
    await stale.stage([row("r1", "a"), row("r2")]);
    await db.exec(`UPDATE "Requirement" SET "updatedAt" = '2100-01-01' WHERE id = 'r2'`);
    await expect(stale.publish()).rejects.toThrow(/changed or disappeared/);
    const missing = createPublisher(() => {});
    await missing.stage([row("r1", "gone")]);
    await expect(missing.publish()).rejects.toMatchObject({ code: "23503" });
    expect(transaction).toHaveBeenCalledTimes(2);
    await originalResults();
  });

  it("checks cancellation after the last insert before committing", async () => {
    const job = createPublisher(() => {
      if (statements.length === 3) throw new Error("cancelled");
    });
    await job.stage([row("r1", "a")]);
    await expect(job.publish()).rejects.toThrow("cancelled");
    await originalResults();
  });

  it("retries a transaction conflict with the original staged data", async () => {
    transaction.mockRejectedValueOnce({ code: "P2010", meta: { code: "40P01" } });
    const job = createPublisher(() => {});
    await job.stage([row("r1", "a")]);
    await job.publish();
    expect(transaction).toHaveBeenCalledTimes(2);
    expect((await db.query(`SELECT "profileId" FROM "MatchResult" WHERE "requirementId" = 'r1'`)).rows)
      .toEqual([{ profileId: "a" }]);
  });

  it("cannot publish a prefix after a failed stage or disposal", async () => {
    const job = createPublisher(() => {});
    await job.stage([row("r1")]);
    await expect(job.stage([row("r1")])).rejects.toThrow(/duplicate/);
    await expect(job.publish()).rejects.toThrow(/disposed/);
    const discarded = createPublisher(() => {});
    await discarded.stage([row("r2")]);
    await discarded.dispose();
    await expect(discarded.publish()).rejects.toThrow(/disposed/);
    expect(transaction).not.toHaveBeenCalled();
  });

  it("rejects an oversized payload before starting a transaction", async () => {
    const job = createPublisher(() => {});
    const oversized = row("r1", "a");
    oversized.top[0].flags = ["x".repeat(4 * 1024 * 1024)];
    await expect(job.stage([oversized])).rejects.toThrow(/capacity/);
    expect(transaction).not.toHaveBeenCalled();
  });
});
