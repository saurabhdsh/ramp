-- Semantic Requirement Intelligence denormalized fields + JSON blob
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "intelligence" JSONB;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "intelligenceVersion" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "sourceFingerprint" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "functionalRole" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "recordedRole" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "demandStatus" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "confirmationStatus" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "commercialStatus" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "proposalStatus" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "recruitmentStatus" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "staffingContext" TEXT;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "matchReady" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Requirement" ADD COLUMN IF NOT EXISTS "needsReview" BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS "Requirement_matchReady_idx" ON "Requirement"("matchReady");
CREATE INDEX IF NOT EXISTS "Requirement_needsReview_idx" ON "Requirement"("needsReview");
CREATE INDEX IF NOT EXISTS "Requirement_functionalRole_idx" ON "Requirement"("functionalRole");
CREATE INDEX IF NOT EXISTS "Requirement_demandStatus_idx" ON "Requirement"("demandStatus");
CREATE INDEX IF NOT EXISTS "Requirement_commercialStatus_idx" ON "Requirement"("commercialStatus");
CREATE INDEX IF NOT EXISTS "Requirement_proposalStatus_idx" ON "Requirement"("proposalStatus");
CREATE INDEX IF NOT EXISTS "Requirement_recruitmentStatus_idx" ON "Requirement"("recruitmentStatus");
CREATE INDEX IF NOT EXISTS "Requirement_staffingContext_idx" ON "Requirement"("staffingContext");
