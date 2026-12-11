BEGIN;

-- CreateEnum
CREATE TYPE "RegistrationOrigin" AS ENUM ('LEGACY', 'SELF_SERVICE', 'INVITATION');

-- CreateEnum
CREATE TYPE "EmailTokenPurpose" AS ENUM ('REGISTER', 'RESET_PASSWORD', 'CHANGE_EMAIL');

-- AlterEnum
ALTER TYPE "InvitationStatus" ADD VALUE 'REVOKED';

-- Rename enum labels in place, preserving columns, indexes and trigger references.
ALTER TYPE "Role" RENAME VALUE 'pm' TO 'account_manager';
ALTER TYPE "Role" RENAME VALUE 'employee' TO 'seo_specialist';

-- DropIndex
DROP INDEX "Client_portalUserId_key";

-- DropIndex
DROP INDEX "Invitation_token_key";

-- AlterTable
ALTER TABLE "CompanyMember" ADD COLUMN     "blockedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Invitation"
ADD COLUMN     "acceptedAt" TIMESTAMP(3),
ADD COLUMN     "clientId" TEXT,
ADD COLUMN     "issuedById" TEXT,
ADD COLUMN     "revokedAt" TIMESTAMP(3),
ADD COLUMN     "tokenDigest" TEXT;

-- Historical links lacked enforced email proof for existing accounts. Reissue pending
-- invitations through the new workflow. Retain historical rows and only a digest.
UPDATE "Invitation"
SET "tokenDigest" = encode(sha256(convert_to(token, 'UTF8')), 'hex'),
    "revokedAt" = CASE WHEN status = 'PENDING' THEN CURRENT_TIMESTAMP END,
    status = CASE WHEN status = 'PENDING' THEN 'EXPIRED'::"InvitationStatus" ELSE status END;
ALTER TABLE "Invitation" DROP COLUMN "token";

-- AlterTable
ALTER TABLE "Subscription" ALTER COLUMN "maxProjects" DROP NOT NULL,
ALTER COLUMN "maxMembers" DROP NOT NULL,
ALTER COLUMN "expiresAt" DROP NOT NULL;

-- AlterTable
ALTER TABLE "SubscriptionPeriod" ALTER COLUMN "maxProjects" DROP NOT NULL,
ALTER COLUMN "maxMembers" DROP NOT NULL,
ALTER COLUMN "expiresAt" DROP NOT NULL;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "blockedAt" TIMESTAMP(3),
ADD COLUMN     "companyCreatedAt" TIMESTAMP(3),
ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3),
ADD COLUMN     "registrationOrigin" "RegistrationOrigin" NOT NULL DEFAULT 'LEGACY';

-- CreateTable
CREATE TABLE "WorkspaceSlug" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "slug" TEXT NOT NULL,
    "companyId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WorkspaceSlug_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "GlobalSession" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "digest" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "GlobalSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceSession" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "digest" TEXT NOT NULL,
    "globalSessionId" UUID NOT NULL,
    "memberId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "seenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "WorkspaceSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WorkspaceCode" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "digest" TEXT NOT NULL,
    "globalSessionId" UUID NOT NULL,
    "memberId" TEXT NOT NULL,
    "host" TEXT NOT NULL,
    "callback" TEXT NOT NULL,
    "state" TEXT NOT NULL,
    "challenge" TEXT NOT NULL,
    "returnPath" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "WorkspaceCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AccountEmailToken" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "purpose" "EmailTokenPurpose" NOT NULL,
    "email" TEXT NOT NULL,
    "digest" TEXT NOT NULL,
    "userId" TEXT,
    "binding" TEXT,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),

    CONSTRAINT "AccountEmailToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuthRateLimit" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "key" TEXT NOT NULL,
    "windowStart" TIMESTAMP(3) NOT NULL,
    "hits" INTEGER NOT NULL,

    CONSTRAINT "AuthRateLimit_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceSlug_slug_key" ON "WorkspaceSlug"("slug");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceSlug_companyId_key" ON "WorkspaceSlug"("companyId");

-- CreateIndex
CREATE UNIQUE INDEX "GlobalSession_digest_key" ON "GlobalSession"("digest");

-- CreateIndex
CREATE INDEX "GlobalSession_userId_revokedAt_idx" ON "GlobalSession"("userId", "revokedAt");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceSession_digest_key" ON "WorkspaceSession"("digest");

-- CreateIndex
CREATE INDEX "WorkspaceSession_memberId_idx" ON "WorkspaceSession"("memberId");

-- CreateIndex
CREATE INDEX "WorkspaceSession_globalSessionId_idx" ON "WorkspaceSession"("globalSessionId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceCode_digest_key" ON "WorkspaceCode"("digest");

-- CreateIndex
CREATE INDEX "WorkspaceCode_memberId_idx" ON "WorkspaceCode"("memberId");

-- CreateIndex
CREATE UNIQUE INDEX "WorkspaceCode_globalSessionId_host_state_key" ON "WorkspaceCode"("globalSessionId", "host", "state");

-- CreateIndex
CREATE UNIQUE INDEX "AccountEmailToken_digest_key" ON "AccountEmailToken"("digest");

-- CreateIndex
CREATE INDEX "AccountEmailToken_userId_idx" ON "AccountEmailToken"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "AccountEmailToken_purpose_email_key" ON "AccountEmailToken"("purpose", "email");

-- CreateIndex
CREATE UNIQUE INDEX "AuthRateLimit_key_key" ON "AuthRateLimit"("key");

-- CreateIndex
CREATE INDEX "AuthRateLimit_windowStart_idx" ON "AuthRateLimit"("windowStart");

-- CreateIndex
CREATE UNIQUE INDEX "Client_companyId_portalUserId_key" ON "Client"("companyId", "portalUserId");

-- CreateIndex
CREATE UNIQUE INDEX "Invitation_tokenDigest_key" ON "Invitation"("tokenDigest");

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_issuedById_fkey" FOREIGN KEY ("issuedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_companyId_clientId_fkey" FOREIGN KEY ("companyId", "clientId") REFERENCES "Client"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Client" ADD CONSTRAINT "Client_companyId_portalUserId_fkey" FOREIGN KEY ("companyId", "portalUserId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE NO ACTION ON UPDATE NO ACTION NOT VALID;

-- AddForeignKey
ALTER TABLE "WorkspaceSlug" ADD CONSTRAINT "WorkspaceSlug_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "GlobalSession" ADD CONSTRAINT "GlobalSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceSession" ADD CONSTRAINT "WorkspaceSession_globalSessionId_fkey" FOREIGN KEY ("globalSessionId") REFERENCES "GlobalSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceSession" ADD CONSTRAINT "WorkspaceSession_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "CompanyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceCode" ADD CONSTRAINT "WorkspaceCode_globalSessionId_fkey" FOREIGN KEY ("globalSessionId") REFERENCES "GlobalSession"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WorkspaceCode" ADD CONSTRAINT "WorkspaceCode_memberId_fkey" FOREIGN KEY ("memberId") REFERENCES "CompanyMember"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AccountEmailToken" ADD CONSTRAINT "AccountEmailToken_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Fail with a reconciliation instruction instead of guessing which identity to keep.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "User" GROUP BY lower(btrim(email)) HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Stage 6: normalized email collision. Reconcile grouped lower(btrim(email)) before retrying.';
  END IF;
  IF EXISTS (SELECT 1 FROM "User" WHERE btrim(email) = '') THEN
    RAISE EXCEPTION 'Stage 6: blank global email. Reconcile before retrying.';
  END IF;
END;
$$;

UPDATE "User" SET email = lower(btrim(email)) WHERE email IS DISTINCT FROM lower(btrim(email));
UPDATE "Invitation" SET email = lower(btrim(email)) WHERE email IS DISTINCT FROM lower(btrim(email));
ALTER TABLE "User" ADD CONSTRAINT "User_email_normalized"
  CHECK (email = lower(btrim(email)) AND length(email) > 0);
CREATE UNIQUE INDEX "Invitation_one_pending_email" ON "Invitation" ("companyId", email) WHERE status = 'PENDING';
ALTER TABLE "Invitation" ADD CONSTRAINT "Invitation_pending_context"
  CHECK (status <> 'PENDING' OR ("tokenDigest" IS NOT NULL AND "issuedById" IS NOT NULL
    AND (role = 'client') = ("clientId" IS NOT NULL) AND role <> 'owner' AND email = lower(btrim(email))));

-- Preserve any unmapped legacy cards for review. New or updated bindings always require
-- a tenant membership. Validate the physical FK automatically on clean copies.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT FROM "Client" c WHERE c."portalUserId" IS NOT NULL AND NOT EXISTS (
      SELECT FROM "CompanyMember" m WHERE (m."companyId", m."userId") = (c."companyId", c."portalUserId")
    )
  ) THEN
    ALTER TABLE "Client" VALIDATE CONSTRAINT "Client_companyId_portalUserId_fkey";
  END IF;
END;
$$;

ALTER TABLE "WorkspaceSlug" ADD CONSTRAINT "WorkspaceSlug_dns_label"
  CHECK (slug ~ '^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$' AND slug NOT IN (
    'admin', 'api', 'app', 'assets', 'auth', 'billing', 'cdn', 'dashboard', 'dev', 'ftp', 'help',
    'localhost', 'login', 'mail', 'portal', 'profile', 'register', 'smtp', 'staging', 'static',
    'status', 'support', 'test', 'uploads', 'web', 'workspaces', 'www'
  ));

-- Build readable, stable reservations for existing companies, including archived rows.
DO $$
DECLARE
  company_row record;
  original text;
  base text;
  candidate text;
  number integer;
  i integer;
  letters text := 'абвгдеёжзийклмнопрстуфхцчшщъыьэюя';
  latin text[] := ARRAY['a','b','v','g','d','e','yo','zh','z','i','y','k','l','m','n','o','p','r','s','t','u','f','kh','ts','ch','sh','shch','','y','','e','yu','ya'];
BEGIN
  FOR company_row IN SELECT id, name FROM "Company" ORDER BY "createdAt", id LOOP
    original := lower(company_row.name);
    FOR i IN 1..length(letters) LOOP
      original := replace(original, substr(letters, i, 1), latin[i]);
    END LOOP;
    base := trim(BOTH '-' FROM left(regexp_replace(original, '[^a-z0-9]+', '-', 'g'), 63));
    IF base = '' THEN base := 'company'; END IF;
    candidate := base;
    number := 1;
    LOOP
      BEGIN
        INSERT INTO "WorkspaceSlug" (slug, "companyId") VALUES (candidate, company_row.id);
        EXIT;
      EXCEPTION WHEN unique_violation OR check_violation THEN
        number := number + 1;
        candidate := rtrim(left(base, 62 - length(number::text)), '-') || '-' || number;
      END;
    END LOOP;
  END LOOP;
END;
$$;

CREATE FUNCTION crm_keep_workspace_slug() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND NEW."companyId" IS NULL AND OLD."companyId" IS NOT NULL AND
    (NEW.id, NEW.slug, NEW."createdAt") = (OLD.id, OLD.slug, OLD."createdAt") THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Workspace slug reservations are permanent';
END;
$$;
CREATE TRIGGER "WorkspaceSlug_keep_reservation" BEFORE UPDATE OR DELETE ON "WorkspaceSlug"
  FOR EACH ROW EXECUTE FUNCTION crm_keep_workspace_slug();

INSERT INTO "PricingPlan" (code) VALUES ('trial'), ('internal-test');
INSERT INTO "PricingPlanVersion" ("planId", version, "maxActiveProjects", "maxActiveStaff", "trialDays")
SELECT id, 1, CASE WHEN code = 'trial' THEN 100 END,
  CASE WHEN code = 'trial' THEN 100 END, CASE WHEN code = 'trial' THEN 14 END
FROM "PricingPlan" WHERE code IN ('trial', 'internal-test');

INSERT INTO "Entitlement" (code, description) VALUES
  ('integrations', 'Access to implemented integrations'),
  ('ai', 'Access to implemented AI features')
ON CONFLICT (code) DO NOTHING;
INSERT INTO "PlanVersionEntitlement" ("planVersionId", "entitlementId")
SELECT v.id, e.id FROM "PricingPlanVersion" v JOIN "PricingPlan" p ON p.id = v."planId"
CROSS JOIN "Entitlement" e
WHERE p.code IN ('trial', 'internal-test') AND v.version = 1 AND e.code IN ('integrations', 'ai');

COMMIT;
