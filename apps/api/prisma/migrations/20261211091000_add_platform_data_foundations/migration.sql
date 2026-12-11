BEGIN;

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('QUEUED', 'ACCEPTED', 'DELIVERED', 'FAILED');

-- CreateEnum
CREATE TYPE "ReportDeliveryChannel" AS ENUM ('LINK', 'PDF');

-- CreateEnum
CREATE TYPE "CalendarEventKind" AS ENUM ('MEETING', 'CALL', 'TEAM_MEETING', 'REMINDER', 'OTHER');

-- CreateEnum
CREATE TYPE "IntegrationProvider" AS ENUM ('YANDEX_METRIKA', 'YANDEX_WEBMASTER', 'GOOGLE_SEARCH_CONSOLE', 'YANDEX_SEARCH_API');

-- CreateEnum
CREATE TYPE "IntegrationRunStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED');

-- CreateEnum
CREATE TYPE "AnalysisKind" AS ENUM ('TECHNICAL_SEO', 'SEO_PERFORMANCE');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELED');

-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "pricingPlanVersionId" UUID,
ALTER COLUMN "autoRenew" SET DEFAULT false;

-- CreateTable
CREATE TABLE "ReportPublication" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "reportId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "content" JSONB NOT NULL,
    "pdfRef" TEXT,
    "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publisherId" TEXT,

    CONSTRAINT "ReportPublication_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportPublicationLink" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "publicationId" UUID NOT NULL,
    "tokenDigest" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ReportPublicationLink_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReportDeliveryAttempt" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "publicationId" UUID NOT NULL,
    "recipient" TEXT NOT NULL,
    "channel" "ReportDeliveryChannel" NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "actorId" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "failureCode" TEXT,

    CONSTRAINT "ReportDeliveryAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BriefDeliveryAttempt" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "briefId" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "actorId" TEXT,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedAt" TIMESTAMP(3),
    "failureCode" TEXT,

    CONSTRAINT "BriefDeliveryAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarEvent" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" TEXT NOT NULL,
    "projectId" TEXT,
    "clientId" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "kind" "CalendarEventKind" NOT NULL,
    "startsAt" TIMESTAMPTZ(3) NOT NULL,
    "durationMin" INTEGER NOT NULL,
    "remindAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CalendarEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CalendarParticipant" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" TEXT NOT NULL,
    "eventId" UUID NOT NULL,
    "userId" TEXT NOT NULL,

    CONSTRAINT "CalendarParticipant_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "UserWorkspacePreference" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "screen" TEXT NOT NULL,
    "settings" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "UserWorkspacePreference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingPlan" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PricingPlanVersion" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "planId" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "maxActiveProjects" INTEGER,
    "maxActiveStaff" INTEGER,
    "trialDays" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "PricingPlanVersion_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Entitlement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "code" TEXT NOT NULL,
    "description" TEXT,

    CONSTRAINT "Entitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PlanVersionEntitlement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "planVersionId" UUID NOT NULL,
    "entitlementId" UUID NOT NULL,

    CONSTRAINT "PlanVersionEntitlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SubscriptionPeriod" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "subscriptionId" TEXT NOT NULL,
    "planVersionId" UUID,
    "legacyPlan" "PlanTier" NOT NULL,
    "status" "SubscriptionStatus" NOT NULL,
    "maxProjects" INTEGER NOT NULL,
    "maxMembers" INTEGER NOT NULL,
    "startsAt" TIMESTAMP(3) NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "autoRenew" BOOLEAN NOT NULL,
    "entitlements" JSONB,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SubscriptionPeriod_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationConnection" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" TEXT NOT NULL,
    "provider" "IntegrationProvider" NOT NULL,
    "accountKey" TEXT NOT NULL,
    "displayName" TEXT,
    "secretRef" TEXT,
    "status" "IntegrationStatus" NOT NULL DEFAULT 'DISCONNECTED',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IntegrationConnection_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectIntegrationResource" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "connectionId" UUID NOT NULL,
    "resourceKey" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectIntegrationResource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IntegrationSyncRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "resourceId" UUID NOT NULL,
    "operationKey" TEXT NOT NULL,
    "status" "IntegrationRunStatus" NOT NULL DEFAULT 'QUEUED',
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "failureCode" TEXT,

    CONSTRAINT "IntegrationSyncRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisRun" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" "AnalysisKind" NOT NULL,
    "status" "AnalysisStatus" NOT NULL DEFAULT 'QUEUED',
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),
    "result" JSONB,

    CONSTRAINT "AnalysisRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisRecommendation" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "runId" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "details" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalysisRecommendation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ReportPublication_reportId_version_key" ON "ReportPublication"("reportId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "ReportPublicationLink_tokenDigest_key" ON "ReportPublicationLink"("tokenDigest");

-- CreateIndex
CREATE INDEX "ReportPublicationLink_publicationId_idx" ON "ReportPublicationLink"("publicationId");

-- CreateIndex
CREATE INDEX "ReportDeliveryAttempt_publicationId_queuedAt_idx" ON "ReportDeliveryAttempt"("publicationId", "queuedAt");

-- CreateIndex
CREATE INDEX "BriefDeliveryAttempt_briefId_queuedAt_idx" ON "BriefDeliveryAttempt"("briefId", "queuedAt");

-- CreateIndex
CREATE INDEX "CalendarEvent_companyId_startsAt_idx" ON "CalendarEvent"("companyId", "startsAt");

-- CreateIndex
CREATE INDEX "CalendarEvent_projectId_idx" ON "CalendarEvent"("projectId");

-- CreateIndex
CREATE INDEX "CalendarEvent_clientId_idx" ON "CalendarEvent"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarEvent_companyId_id_key" ON "CalendarEvent"("companyId", "id");

-- CreateIndex
CREATE INDEX "CalendarParticipant_companyId_userId_idx" ON "CalendarParticipant"("companyId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "CalendarParticipant_eventId_userId_key" ON "CalendarParticipant"("eventId", "userId");

-- CreateIndex
CREATE UNIQUE INDEX "UserWorkspacePreference_companyId_userId_screen_key" ON "UserWorkspacePreference"("companyId", "userId", "screen");

-- CreateIndex
CREATE UNIQUE INDEX "PricingPlan_code_key" ON "PricingPlan"("code");

-- CreateIndex
CREATE UNIQUE INDEX "PricingPlanVersion_planId_version_key" ON "PricingPlanVersion"("planId", "version");

-- CreateIndex
CREATE UNIQUE INDEX "Entitlement_code_key" ON "Entitlement"("code");

-- CreateIndex
CREATE INDEX "PlanVersionEntitlement_entitlementId_idx" ON "PlanVersionEntitlement"("entitlementId");

-- CreateIndex
CREATE UNIQUE INDEX "PlanVersionEntitlement_planVersionId_entitlementId_key" ON "PlanVersionEntitlement"("planVersionId", "entitlementId");

-- CreateIndex
CREATE INDEX "SubscriptionPeriod_subscriptionId_recordedAt_idx" ON "SubscriptionPeriod"("subscriptionId", "recordedAt");

-- CreateIndex
CREATE INDEX "SubscriptionPeriod_planVersionId_idx" ON "SubscriptionPeriod"("planVersionId");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationConnection_companyId_provider_accountKey_key" ON "IntegrationConnection"("companyId", "provider", "accountKey");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationConnection_companyId_id_key" ON "IntegrationConnection"("companyId", "id");

-- CreateIndex
CREATE INDEX "ProjectIntegrationResource_connectionId_idx" ON "ProjectIntegrationResource"("connectionId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectIntegrationResource_projectId_connectionId_resourceK_key" ON "ProjectIntegrationResource"("projectId", "connectionId", "resourceKey");

-- CreateIndex
CREATE INDEX "IntegrationSyncRun_resourceId_queuedAt_idx" ON "IntegrationSyncRun"("resourceId", "queuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "IntegrationSyncRun_resourceId_operationKey_key" ON "IntegrationSyncRun"("resourceId", "operationKey");

-- CreateIndex
CREATE INDEX "AnalysisRun_projectId_kind_queuedAt_idx" ON "AnalysisRun"("projectId", "kind", "queuedAt");

-- CreateIndex
CREATE INDEX "AnalysisRecommendation_runId_idx" ON "AnalysisRecommendation"("runId");

-- CreateIndex
CREATE INDEX "Subscription_pricingPlanVersionId_idx" ON "Subscription"("pricingPlanVersionId");

-- AddForeignKey
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_pricingPlanVersionId_fkey" FOREIGN KEY ("pricingPlanVersionId") REFERENCES "PricingPlanVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportPublication" ADD CONSTRAINT "ReportPublication_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "Report"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportPublicationLink" ADD CONSTRAINT "ReportPublicationLink_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "ReportPublication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ReportDeliveryAttempt" ADD CONSTRAINT "ReportDeliveryAttempt_publicationId_fkey" FOREIGN KEY ("publicationId") REFERENCES "ReportPublication"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BriefDeliveryAttempt" ADD CONSTRAINT "BriefDeliveryAttempt_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "ClientBrief"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_companyId_clientId_fkey" FOREIGN KEY ("companyId", "clientId") REFERENCES "Client"("companyId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "CalendarParticipant" ADD CONSTRAINT "CalendarParticipant_companyId_eventId_fkey" FOREIGN KEY ("companyId", "eventId") REFERENCES "CalendarEvent"("companyId", "id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "CalendarParticipant" ADD CONSTRAINT "CalendarParticipant_companyId_userId_fkey" FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "UserWorkspacePreference" ADD CONSTRAINT "UserWorkspacePreference_companyId_userId_fkey" FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PricingPlanVersion" ADD CONSTRAINT "PricingPlanVersion_planId_fkey" FOREIGN KEY ("planId") REFERENCES "PricingPlan"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersionEntitlement" ADD CONSTRAINT "PlanVersionEntitlement_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "PricingPlanVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PlanVersionEntitlement" ADD CONSTRAINT "PlanVersionEntitlement_entitlementId_fkey" FOREIGN KEY ("entitlementId") REFERENCES "Entitlement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPeriod" ADD CONSTRAINT "SubscriptionPeriod_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SubscriptionPeriod" ADD CONSTRAINT "SubscriptionPeriod_planVersionId_fkey" FOREIGN KEY ("planVersionId") REFERENCES "PricingPlanVersion"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IntegrationConnection" ADD CONSTRAINT "IntegrationConnection_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectIntegrationResource" ADD CONSTRAINT "ProjectIntegrationResource_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectIntegrationResource" ADD CONSTRAINT "ProjectIntegrationResource_companyId_connectionId_fkey" FOREIGN KEY ("companyId", "connectionId") REFERENCES "IntegrationConnection"("companyId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "IntegrationSyncRun" ADD CONSTRAINT "IntegrationSyncRun_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "ProjectIntegrationResource"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AnalysisRun" ADD CONSTRAINT "AnalysisRun_companyId_projectId_fkey" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "AnalysisRecommendation" ADD CONSTRAINT "AnalysisRecommendation_runId_fkey" FOREIGN KEY ("runId") REFERENCES "AnalysisRun"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "PricingPlanVersion" ADD CONSTRAINT "PricingPlanVersion_conditions_check" CHECK (
  version > 0 AND ("maxActiveProjects" IS NULL OR "maxActiveProjects" >= 0)
  AND ("maxActiveStaff" IS NULL OR "maxActiveStaff" >= 0) AND ("trialDays" IS NULL OR "trialDays" > 0));
ALTER TABLE "Subscription" ADD CONSTRAINT "Subscription_period_and_quota_check"
  CHECK ("expiresAt" > "startsAt" AND "maxProjects" >= 0 AND "maxMembers" >= 0);
ALTER TABLE "SubscriptionPeriod" ADD CONSTRAINT "SubscriptionPeriod_period_and_quota_check"
  CHECK ("expiresAt" > "startsAt" AND "maxProjects" >= 0 AND "maxMembers" >= 0);
ALTER TABLE "ReportPublication" ADD CONSTRAINT "ReportPublication_version_check" CHECK (version > 0);
ALTER TABLE "ReportPublicationLink" ADD CONSTRAINT "ReportPublicationLink_digest_and_dates_check"
  CHECK ("tokenDigest" ~ '^[0-9a-f]{64}$' AND ("expiresAt" IS NULL OR "expiresAt" > "createdAt")
    AND ("revokedAt" IS NULL OR "revokedAt" >= "createdAt"));
ALTER TABLE "ReportDeliveryAttempt" ADD CONSTRAINT "ReportDeliveryAttempt_recipient_check"
  CHECK (length(btrim(recipient)) > 0 AND ("resolvedAt" IS NULL OR "resolvedAt" >= "queuedAt"));
ALTER TABLE "BriefDeliveryAttempt" ADD CONSTRAINT "BriefDeliveryAttempt_recipient_check"
  CHECK (length(btrim(recipient)) > 0 AND ("resolvedAt" IS NULL OR "resolvedAt" >= "queuedAt"));
ALTER TABLE "CalendarEvent" ADD CONSTRAINT "CalendarEvent_duration_and_scope_check"
  CHECK ("durationMin" > 0 AND num_nonnulls("projectId", "clientId") <= 1
    AND ("remindAt" IS NULL OR "remindAt" <= "startsAt"));
ALTER TABLE "UserWorkspacePreference" ADD CONSTRAINT "UserWorkspacePreference_settings_object_check"
  CHECK (jsonb_typeof(settings) = 'object' AND length(btrim(screen)) > 0);

CREATE TRIGGER "ReportPublication_immutable" BEFORE UPDATE OR DELETE ON "ReportPublication"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "ReportPublicationLink_keep_history" BEFORE DELETE ON "ReportPublicationLink"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "ReportDeliveryAttempt_keep_history" BEFORE DELETE ON "ReportDeliveryAttempt"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "BriefDeliveryAttempt_keep_history" BEFORE DELETE ON "BriefDeliveryAttempt"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "PricingPlanVersion_immutable" BEFORE UPDATE OR DELETE ON "PricingPlanVersion"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "SubscriptionPeriod_immutable" BEFORE UPDATE OR DELETE ON "SubscriptionPeriod"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();

CREATE FUNCTION crm_protect_delivery_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - ARRAY['status', 'resolvedAt', 'failureCode']) IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['status', 'resolvedAt', 'failureCode']) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Delivery history preserves its original recipient and context';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ReportDeliveryAttempt_keep_payload" BEFORE UPDATE ON "ReportDeliveryAttempt"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_delivery_payload();
CREATE TRIGGER "BriefDeliveryAttempt_keep_payload" BEFORE UPDATE ON "BriefDeliveryAttempt"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_delivery_payload();

-- Copy known terms from actual existing subscriptions. Do not infer a published
-- version, a period transition date, a provider or old entitlements.
INSERT INTO "SubscriptionPeriod" ("subscriptionId", "legacyPlan", status, "maxProjects", "maxMembers", "startsAt", "expiresAt", "autoRenew")
SELECT id, plan, status, "maxProjects", "maxMembers", "startsAt", "expiresAt", "autoRenew"
FROM "Subscription";

CREATE FUNCTION crm_snapshot_subscription() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE capabilities jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD."pricingPlanVersionId", OLD.plan, OLD.status, OLD."maxProjects", OLD."maxMembers",
      OLD."startsAt", OLD."expiresAt", OLD."autoRenew") IS NOT DISTINCT FROM
      (NEW."pricingPlanVersionId", NEW.plan, NEW.status, NEW."maxProjects", NEW."maxMembers",
      NEW."startsAt", NEW."expiresAt", NEW."autoRenew") THEN RETURN NULL; END IF;
  END IF;
  IF NEW."pricingPlanVersionId" IS NOT NULL THEN
    PERFORM 1 FROM "PricingPlanVersion" WHERE id = NEW."pricingPlanVersionId" FOR UPDATE;
    SELECT COALESCE(jsonb_agg(e.code ORDER BY e.code), '[]'::jsonb) INTO capabilities
    FROM "PlanVersionEntitlement" p JOIN "Entitlement" e ON e.id = p."entitlementId"
    WHERE p."planVersionId" = NEW."pricingPlanVersionId";
  END IF;
  INSERT INTO "SubscriptionPeriod" ("subscriptionId", "planVersionId", "legacyPlan", status,
    "maxProjects", "maxMembers", "startsAt", "expiresAt", "autoRenew", entitlements)
  VALUES (NEW.id, NEW."pricingPlanVersionId", NEW.plan, NEW.status, NEW."maxProjects",
    NEW."maxMembers", NEW."startsAt", NEW."expiresAt", NEW."autoRenew", capabilities);
  RETURN NULL;
END;
$$;
CREATE TRIGGER "Subscription_capture_period" AFTER INSERT OR UPDATE ON "Subscription"
  FOR EACH ROW EXECUTE FUNCTION crm_snapshot_subscription();

CREATE FUNCTION crm_protect_used_plan_entitlements() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE plan_version uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Remove and add a feature association before using a plan version';
  END IF;
  plan_version := CASE WHEN TG_OP = 'DELETE' THEN OLD."planVersionId" ELSE NEW."planVersionId" END;
  PERFORM 1 FROM "PricingPlanVersion" WHERE id = plan_version FOR UPDATE;
  IF EXISTS (SELECT FROM "SubscriptionPeriod" WHERE "planVersionId" = plan_version) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Published plan conditions require a new version';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "PlanVersionEntitlement_freeze_used" BEFORE INSERT OR UPDATE OR DELETE ON "PlanVersionEntitlement"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_used_plan_entitlements();

COMMIT;
