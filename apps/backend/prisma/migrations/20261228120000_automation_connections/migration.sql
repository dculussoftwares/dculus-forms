-- Accounts and per-step state for the merged Automations feature. Only adds tables.
CREATE TABLE IF NOT EXISTS "connection" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "accountEmail" TEXT NOT NULL,
    "credentials" JSONB NOT NULL,
    "shared" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "connectedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "connection_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "automation_step_state" (
    "automationId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "data" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "automation_step_state_pkey" PRIMARY KEY ("automationId", "nodeId")
);

CREATE TABLE IF NOT EXISTS "automation_step_receipt" (
    "automationId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "responseId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "automation_step_receipt_pkey" PRIMARY KEY ("automationId", "nodeId", "responseId")
);

CREATE TABLE IF NOT EXISTS "automation_backfill_job" (
    "id" TEXT NOT NULL,
    "automationId" TEXT NOT NULL,
    "nodeId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "totalCount" INTEGER NOT NULL,
    "processedCount" INTEGER NOT NULL DEFAULT 0,
    "succeededCount" INTEGER NOT NULL DEFAULT 0,
    "failedCount" INTEGER NOT NULL DEFAULT 0,
    "errorMessage" TEXT,
    "startedById" TEXT,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "automation_backfill_job_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "connection_organizationId_provider_accountEmail_connectedBy_key"
    ON "connection"("organizationId", "provider", "accountEmail", "connectedById");
CREATE INDEX IF NOT EXISTS "connection_connectedById_idx" ON "connection"("connectedById");
CREATE INDEX IF NOT EXISTS "automation_step_receipt_responseId_idx" ON "automation_step_receipt"("responseId");
CREATE INDEX IF NOT EXISTS "automation_backfill_job_automationId_nodeId_startedAt_idx"
    ON "automation_backfill_job"("automationId", "nodeId", "startedAt");
CREATE INDEX IF NOT EXISTS "automation_backfill_job_status_idx" ON "automation_backfill_job"("status");

DO $$ BEGIN
  ALTER TABLE "connection" ADD CONSTRAINT "connection_organizationId_fkey"
    FOREIGN KEY ("organizationId") REFERENCES "organization"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "connection" ADD CONSTRAINT "connection_connectedById_fkey"
    FOREIGN KEY ("connectedById") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "automation_step_state" ADD CONSTRAINT "automation_step_state_automationId_fkey"
    FOREIGN KEY ("automationId") REFERENCES "automation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "automation_step_receipt" ADD CONSTRAINT "automation_step_receipt_automationId_fkey"
    FOREIGN KEY ("automationId") REFERENCES "automation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  ALTER TABLE "automation_backfill_job" ADD CONSTRAINT "automation_backfill_job_automationId_fkey"
    FOREIGN KEY ("automationId") REFERENCES "automation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
