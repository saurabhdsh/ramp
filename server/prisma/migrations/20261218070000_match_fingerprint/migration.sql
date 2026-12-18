-- Existing rows are recomputed once. NULL also forces a rebuild after legacy scoring.
ALTER TABLE "Requirement" ADD COLUMN "matchFingerprint" TEXT;
