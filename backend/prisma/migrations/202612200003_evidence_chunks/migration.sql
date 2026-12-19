BEGIN;
SET LOCAL search_path = public, extensions;

ALTER TABLE "Evidence"
  ADD COLUMN IF NOT EXISTS "chunkIndex" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "contentHash" TEXT,
  ADD COLUMN IF NOT EXISTS "publishedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;

UPDATE "Evidence"
SET "contentHash" = md5(id || '|' || claim || '|' || "sourceUrl" || '|' || excerpt)
WHERE "contentHash" IS NULL;

ALTER TABLE "Evidence" ALTER COLUMN "contentHash" SET NOT NULL;

ALTER TABLE "Evidence" DROP CONSTRAINT IF EXISTS "Evidence_claim_sourceUrl_key";

CREATE UNIQUE INDEX IF NOT EXISTS "Evidence_contentHash_key" ON "Evidence"("contentHash");
CREATE UNIQUE INDEX IF NOT EXISTS "Evidence_sourceUrl_chunkIndex_key" ON "Evidence"("sourceUrl", "chunkIndex");
CREATE INDEX IF NOT EXISTS "Evidence_retrievedAt_idx" ON "Evidence"("retrievedAt");

COMMIT;
