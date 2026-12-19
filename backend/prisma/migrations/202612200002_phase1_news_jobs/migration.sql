BEGIN;
SET LOCAL search_path = public, extensions;

CREATE INDEX IF NOT EXISTS "Article_topic_published_idx" ON "Article" (topic, published);

CREATE TABLE IF NOT EXISTS "ReadingHistory" (
  "userId" TEXT NOT NULL REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  url TEXT NOT NULL REFERENCES "Article"(url) ON DELETE CASCADE ON UPDATE CASCADE,
  "readAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("userId", url)
);
CREATE INDEX IF NOT EXISTS "ReadingHistory_userId_readAt_idx" ON "ReadingHistory" ("userId", "readAt");

CREATE TABLE IF NOT EXISTS "UserPreference" (
  "userId" TEXT PRIMARY KEY REFERENCES "User"(id) ON DELETE CASCADE ON UPDATE CASCADE,
  "preferredTopics" TEXT[] NOT NULL DEFAULT '{}',
  "digestEnabled" BOOLEAN NOT NULL DEFAULT false,
  language TEXT NOT NULL DEFAULT 'en',
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS "BackgroundJob" (
  id TEXT PRIMARY KEY,
  "userId" TEXT REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "taskType" TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'running', 'completed', 'failed')),
  payload JSONB,
  result JSONB,
  error TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "BackgroundJob_userId_createdAt_idx" ON "BackgroundJob" ("userId", "createdAt");
CREATE INDEX IF NOT EXISTS "BackgroundJob_status_idx" ON "BackgroundJob" (status);

-- pgvector HNSW cosine index for semantic evidence retrieval
CREATE INDEX IF NOT EXISTS "Evidence_embedding_hnsw_idx"
  ON "Evidence" USING hnsw (embedding vector_cosine_ops);

DO $$
DECLARE t TEXT;
BEGIN
  FOREACH t IN ARRAY ARRAY['ReadingHistory', 'UserPreference', 'BackgroundJob'] LOOP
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
