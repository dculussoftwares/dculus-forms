-- Response.submissionKey: client-generated idempotency key for submitResponse.
-- A respondent's retry after a dropped connection carries the same key, and
-- the server returns the response it already stored instead of a duplicate.
-- IF NOT EXISTS: dev environments may already have these via `prisma db push`.
ALTER TABLE "response" ADD COLUMN IF NOT EXISTS "submissionKey" TEXT;

-- CreateIndex (NULLs are distinct in Postgres, so existing rows never collide)
CREATE UNIQUE INDEX IF NOT EXISTS "response_formId_submissionKey_key" ON "response"("formId", "submissionKey");
