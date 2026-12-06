-- Field Insights: per-form dashboard layout and the public live-results link.
-- IF NOT EXISTS: dev environments may already have these via `prisma db push`.
ALTER TABLE "form" ADD COLUMN IF NOT EXISTS "insightsLayout" JSONB;
ALTER TABLE "form" ADD COLUMN IF NOT EXISTS "liveResultsEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "form" ADD COLUMN IF NOT EXISTS "liveResultsToken" TEXT;

-- CreateIndex (NULLs are distinct in Postgres, so forms without a token never collide)
CREATE UNIQUE INDEX IF NOT EXISTS "form_liveResultsToken_key" ON "form"("liveResultsToken");
