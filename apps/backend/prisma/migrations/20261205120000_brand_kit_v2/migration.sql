-- Brand kit v2: several kits per organisation, linked forms, brand lock.
-- Guarded with IF (NOT) EXISTS: dev databases may already have these via `prisma db push`.

-- One organisation can now hold several kits
DROP INDEX IF EXISTS "organization_brand_kit_organizationId_key";
CREATE INDEX IF NOT EXISTS "organization_brand_kit_organizationId_idx" ON "organization_brand_kit"("organizationId");

ALTER TABLE "organization_brand_kit" ADD COLUMN IF NOT EXISTS "name" TEXT NOT NULL DEFAULT 'Brand kit';
ALTER TABLE "organization_brand_kit" ADD COLUMN IF NOT EXISTS "isDefault" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "organization_brand_kit" ADD COLUMN IF NOT EXISTS "thankYouContent" TEXT;
ALTER TABLE "organization_brand_kit" ADD COLUMN IF NOT EXISTS "emailSenderName" TEXT;
ALTER TABLE "organization_brand_kit" ADD COLUMN IF NOT EXISTS "sourceUrl" TEXT;

-- The single kit each organisation had before becomes its default
UPDATE "organization_brand_kit" SET "isDefault" = true
WHERE "id" IN (
  SELECT DISTINCT ON ("organizationId") "id" FROM "organization_brand_kit"
  ORDER BY "organizationId", "createdAt" ASC
)
AND NOT EXISTS (
  SELECT 1 FROM "organization_brand_kit" k2
  WHERE k2."organizationId" = "organization_brand_kit"."organizationId" AND k2."isDefault" = true
);

ALTER TABLE "organization" ADD COLUMN IF NOT EXISTS "brandLocked" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "form" ADD COLUMN IF NOT EXISTS "brandKitId" TEXT;
CREATE INDEX IF NOT EXISTS "form_brandKitId_idx" ON "form"("brandKitId");
DO $$ BEGIN
  ALTER TABLE "form" ADD CONSTRAINT "form_brandKitId_fkey"
    FOREIGN KEY ("brandKitId") REFERENCES "organization_brand_kit"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
