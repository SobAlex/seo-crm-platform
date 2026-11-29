-- CreateTable
CREATE TABLE "ProjectMonthlyMetric" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "plannedTraffic" INTEGER,
    "plannedLeads" INTEGER,
    "plannedTop10" DOUBLE PRECISION,
    "actualTraffic" INTEGER,
    "actualLeads" INTEGER,
    "actualTop10" DOUBLE PRECISION,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ProjectMonthlyMetric_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectMonthlyMetric_projectId_month_idx" ON "ProjectMonthlyMetric"("projectId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMonthlyMetric_projectId_month_key" ON "ProjectMonthlyMetric"("projectId", "month");

-- AddForeignKey
ALTER TABLE "ProjectMonthlyMetric" ADD CONSTRAINT "ProjectMonthlyMetric_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Backfill existing ProjectMetricPlan rows into ProjectMonthlyMetric
INSERT INTO "ProjectMonthlyMetric" ("id", "projectId", "month", "plannedTraffic", "plannedLeads", "plannedTop10", "updatedAt")
SELECT
    'pmm_' || md5("projectId" || ':' || to_char("periodMonth", 'YYYY-MM')),
    "projectId",
    to_char("periodMonth", 'YYYY-MM'),
    NULLIF("targetTraffic", 0),
    NULLIF("targetLeads", 0),
    NULLIF("targetTop10"::double precision, 0),
    NOW()
FROM "ProjectMetricPlan"
WHERE "targetTraffic" > 0 OR "targetLeads" > 0 OR "targetTop10" > 0
ON CONFLICT ("projectId", "month") DO UPDATE SET
    "plannedTraffic" = COALESCE("ProjectMonthlyMetric"."plannedTraffic", EXCLUDED."plannedTraffic"),
    "plannedLeads" = COALESCE("ProjectMonthlyMetric"."plannedLeads", EXCLUDED."plannedLeads"),
    "plannedTop10" = COALESCE("ProjectMonthlyMetric"."plannedTop10", EXCLUDED."plannedTop10"),
    "updatedAt" = NOW();

-- Backfill existing ProjectMetricFact rows into ProjectMonthlyMetric
INSERT INTO "ProjectMonthlyMetric" ("id", "projectId", "month", "actualTraffic", "actualLeads", "actualTop10", "updatedAt")
SELECT
    'pmm_' || md5("projectId" || ':' || to_char("periodMonth", 'YYYY-MM')),
    "projectId",
    to_char("periodMonth", 'YYYY-MM'),
    "factTraffic",
    "factLeads",
    "factTop10"::double precision,
    NOW()
FROM "ProjectMetricFact"
ON CONFLICT ("projectId", "month") DO UPDATE SET
    "actualTraffic" = EXCLUDED."actualTraffic",
    "actualLeads" = EXCLUDED."actualLeads",
    "actualTop10" = EXCLUDED."actualTop10",
    "updatedAt" = NOW();
