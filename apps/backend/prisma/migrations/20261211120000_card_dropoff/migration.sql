-- Card-mode drop-off: furthest card reached per view session
ALTER TABLE "form_view_analytics" ADD COLUMN IF NOT EXISTS "furthestStepKey" TEXT;
ALTER TABLE "form_view_analytics" ADD COLUMN IF NOT EXISTS "furthestStepIndex" INTEGER;
ALTER TABLE "form_view_analytics" ADD COLUMN IF NOT EXISTS "stepCount" INTEGER;
