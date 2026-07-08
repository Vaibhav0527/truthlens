BEGIN;
CREATE EXTENSION IF NOT EXISTS vector;
SET LOCAL search_path = public, extensions;
CREATE TABLE "User" (
 id TEXT PRIMARY KEY, fullname TEXT NOT NULL, email TEXT NOT NULL UNIQUE,
 password TEXT, "authProvider" TEXT NOT NULL DEFAULT 'local' CHECK ("authProvider" IN ('google','local')),
 "resetOtp" TEXT, "otpExpires" TIMESTAMP(3), "isOtpVerified" BOOLEAN NOT NULL DEFAULT false,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "History" (
 id TEXT PRIMARY KEY, "userId" TEXT REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 input_type TEXT NOT NULL CHECK (input_type IN ('text','image','ai_image','voice')),
 original_input TEXT NOT NULL DEFAULT '', verdict TEXT NOT NULL,
 confidence DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (confidence BETWEEN 0 AND 100),
 explanation TEXT NOT NULL DEFAULT '', sources TEXT[] NOT NULL DEFAULT '{}',
 visual_inconsistencies TEXT[] NOT NULL DEFAULT '{}', ai_generation_indicators TEXT[] NOT NULL DEFAULT '{}',
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "History_userId_createdAt_idx" ON "History" ("userId","createdAt");
CREATE TABLE "ApiKey" (
 id TEXT PRIMARY KEY, "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 name TEXT NOT NULL, "keyPrefix" TEXT NOT NULL, "keyHash" TEXT NOT NULL UNIQUE,
 "usageCount" INTEGER NOT NULL DEFAULT 0, "dailyLimit" INTEGER NOT NULL DEFAULT 200,
 "lastUsedAt" TIMESTAMP(3), "isActive" BOOLEAN NOT NULL DEFAULT true,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "ApiKey_userId_idx" ON "ApiKey" ("userId");
CREATE TABLE "Upload" (
 id TEXT PRIMARY KEY, title TEXT NOT NULL, description TEXT, "imageUrl" TEXT NOT NULL,
 "cloudinaryId" TEXT, "uploadedBy" TEXT REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE CASCADE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE TABLE "Article" (
 url TEXT PRIMARY KEY, title TEXT NOT NULL, topic TEXT NOT NULL, publisher TEXT NOT NULL,
 summary TEXT NOT NULL, published TIMESTAMP(3) NOT NULL, "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Article_published_idx" ON "Article"(published);
CREATE TABLE "Bookmark" (
 "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
 url TEXT NOT NULL REFERENCES "Article"(url) ON DELETE CASCADE ON UPDATE CASCADE,
 "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY ("userId",url)
);
CREATE TABLE "Evidence" (
 id TEXT PRIMARY KEY, claim TEXT NOT NULL, "sourceUrl" TEXT NOT NULL, excerpt TEXT NOT NULL,
 "reviewedAt" TIMESTAMP(3), embedding vector(384), UNIQUE(claim,"sourceUrl")
);
-- Only the server-side table owner accesses these tables. No browser policies.
DO $$
DECLARE t TEXT;
BEGIN
 FOREACH t IN ARRAY ARRAY['User','History','ApiKey','Upload','Bookmark','Article','Evidence'] LOOP
   EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
   EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC', t);
   IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
     EXECUTE format('REVOKE ALL ON public.%I FROM anon', t);
   END IF;
   IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
     EXECUTE format('REVOKE ALL ON public.%I FROM authenticated', t);
   END IF;
 END LOOP;
END $$;
COMMIT;
