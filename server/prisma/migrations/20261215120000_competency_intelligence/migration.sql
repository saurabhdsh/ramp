-- Competency intelligence: richer profile skill evidence + import summary
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "proficiencyCode" TEXT;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "proficiencyFramework" TEXT;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "experienceRaw" TEXT;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "experienceMin" DOUBLE PRECISION;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "experienceMax" DOUBLE PRECISION;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "experienceOperator" TEXT;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "originalName" TEXT;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "sourceColumn" TEXT;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "evidence" JSONB;
ALTER TABLE "ProfileSkill" ADD COLUMN IF NOT EXISTS "normalizationVersion" TEXT;

-- Allow E0 (0) and unknown (NULL) proficiency — stop inventing level 3 defaults at match time for missing evidence
ALTER TABLE "ProfileSkill" ALTER COLUMN "proficiency" DROP NOT NULL;
ALTER TABLE "ProfileSkill" ALTER COLUMN "proficiency" DROP DEFAULT;

ALTER TABLE "ImportBatch" ADD COLUMN IF NOT EXISTS "intelligenceSummary" JSONB;

CREATE INDEX IF NOT EXISTS "ProfileSkill_proficiencyCode_idx" ON "ProfileSkill"("proficiencyCode");
CREATE INDEX IF NOT EXISTS "ProfileSkill_sourceColumn_idx" ON "ProfileSkill"("sourceColumn");
