-- Financial-year quarters. Existing rows are the Q3 27 book (Oct–Dec 2026).
CREATE TABLE "Quarter" (
    "id" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "fiscalYear" INTEGER NOT NULL,
    "quarter" INTEGER NOT NULL,
    "startsOn" TIMESTAMP(3) NOT NULL,
    "endsOn" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Quarter_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Quarter_label_key" ON "Quarter"("label");
CREATE UNIQUE INDEX "Quarter_fiscalYear_quarter_key" ON "Quarter"("fiscalYear", "quarter");

INSERT INTO "Quarter" ("id", "label", "fiscalYear", "quarter", "startsOn", "endsOn", "createdAt")
VALUES (
    'q3270000-0000-4000-8000-000000000327',
    'Q3 27',
    2027,
    3,
    TIMESTAMP '2026-10-01 00:00:00',
    TIMESTAMP '2026-12-31 23:59:59',
    CURRENT_TIMESTAMP
);

ALTER TABLE "Requirement" ADD COLUMN "quarterId" TEXT;
UPDATE "Requirement" SET "quarterId" = 'q3270000-0000-4000-8000-000000000327' WHERE "quarterId" IS NULL;
ALTER TABLE "Requirement" ALTER COLUMN "quarterId" SET NOT NULL;

ALTER TABLE "Profile" ADD COLUMN "quarterId" TEXT;
UPDATE "Profile" SET "quarterId" = 'q3270000-0000-4000-8000-000000000327' WHERE "quarterId" IS NULL;
ALTER TABLE "Profile" ALTER COLUMN "quarterId" SET NOT NULL;

ALTER TABLE "ImportBatch" ADD COLUMN "quarterId" TEXT;
UPDATE "ImportBatch" SET "quarterId" = 'q3270000-0000-4000-8000-000000000327' WHERE "quarterId" IS NULL;
ALTER TABLE "ImportBatch" ALTER COLUMN "quarterId" SET NOT NULL;

DROP INDEX "Requirement_rgsId_key";
DROP INDEX "Profile_employeeId_key";

CREATE UNIQUE INDEX "Requirement_quarterId_rgsId_key" ON "Requirement"("quarterId", "rgsId");
CREATE INDEX "Requirement_quarterId_status_idx" ON "Requirement"("quarterId", "status");
CREATE UNIQUE INDEX "Profile_quarterId_employeeId_key" ON "Profile"("quarterId", "employeeId");
CREATE INDEX "Profile_quarterId_status_idx" ON "Profile"("quarterId", "status");

ALTER TABLE "Requirement" ADD CONSTRAINT "Requirement_quarterId_fkey" FOREIGN KEY ("quarterId") REFERENCES "Quarter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Profile" ADD CONSTRAINT "Profile_quarterId_fkey" FOREIGN KEY ("quarterId") REFERENCES "Quarter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ImportBatch" ADD CONSTRAINT "ImportBatch_quarterId_fkey" FOREIGN KEY ("quarterId") REFERENCES "Quarter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
