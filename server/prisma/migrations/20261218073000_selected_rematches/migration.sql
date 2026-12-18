CREATE TABLE "MatchSnapshot" (
  "batchId" TEXT PRIMARY KEY REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "source" TEXT NOT NULL,
  "rows" INTEGER NOT NULL,
  "payload" BYTEA NOT NULL
);

CREATE TYPE "MatchRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TABLE "MatchRun" (
  "id" TEXT PRIMARY KEY,
  "quarterId" TEXT NOT NULL,
  "rgsBatchId" TEXT NOT NULL REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "poolBatchId" TEXT NOT NULL REFERENCES "ImportBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "actorId" TEXT NOT NULL,
  "actor" TEXT NOT NULL,
  "publish" BOOLEAN NOT NULL,
  "status" "MatchRunStatus" NOT NULL DEFAULT 'QUEUED',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "startedAt" TIMESTAMP(3),
  "finishedAt" TIMESTAMP(3),
  "config" JSONB NOT NULL,
  "topN" INTEGER NOT NULL,
  "total" INTEGER NOT NULL,
  "people" INTEGER NOT NULL,
  "done" INTEGER NOT NULL DEFAULT 0,
  "covered" INTEGER NOT NULL DEFAULT 0,
  "exact" INTEGER NOT NULL DEFAULT 0,
  "strong" INTEGER NOT NULL DEFAULT 0,
  "partial" INTEGER NOT NULL DEFAULT 0,
  "stretch" INTEGER NOT NULL DEFAULT 0,
  "stored" INTEGER NOT NULL DEFAULT 0,
  "error" TEXT
);
CREATE INDEX "MatchRun_quarterId_createdAt_idx" ON "MatchRun"("quarterId", "createdAt");
CREATE UNIQUE INDEX "MatchRun_active_quarter" ON "MatchRun"("quarterId") WHERE "status" IN ('QUEUED', 'RUNNING');

CREATE TABLE "MatchRunRow" (
  "runId" TEXT NOT NULL REFERENCES "MatchRun"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "rgsId" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "counts" JSONB NOT NULL,
  "matches" JSONB NOT NULL,
  PRIMARY KEY ("runId", "rgsId")
);
