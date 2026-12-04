-- CreateTable: PendingResponseUpload (respondent files uploaded when picked; swept if never used)
-- IF NOT EXISTS: dev environments may already have this table via `prisma db push`
CREATE TABLE IF NOT EXISTS "pending_response_upload" (
    "key" TEXT NOT NULL,
    "formId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pending_response_upload_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "pending_response_upload_createdAt_idx" ON "pending_response_upload"("createdAt");
