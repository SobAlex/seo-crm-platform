ALTER TABLE "ProjectMetricFact" ADD COLUMN "manualFields" TEXT[] DEFAULT ARRAY[]::TEXT[];

UPDATE "ProjectMetricFact"
SET "manualFields" = array_remove(ARRAY[
  CASE WHEN "factTraffic" IS NOT NULL THEN 'traffic' END,
  CASE WHEN "factLeads" IS NOT NULL THEN 'leads' END,
  CASE WHEN "factTop10" IS NOT NULL THEN 'top10' END
], NULL)
WHERE "isManualInput";

CREATE TABLE "ProjectMetricObservation" (
  "runId" UUID NOT NULL,
  "periodMonth" DATE NOT NULL,
  "observedAt" TIMESTAMP(3) NOT NULL,
  "traffic" INTEGER,
  "leads" INTEGER,
  CONSTRAINT "ProjectMetricObservation_pkey" PRIMARY KEY ("runId"),
  CONSTRAINT "ProjectMetricObservation_runId_fkey" FOREIGN KEY ("runId")
    REFERENCES "IntegrationSyncRun" ("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "ProjectMetricObservation_period" CHECK (EXTRACT(day FROM "periodMonth") = 1),
  CONSTRAINT "ProjectMetricObservation_nonnegative" CHECK ("traffic" >= 0 AND "leads" >= 0)
);
