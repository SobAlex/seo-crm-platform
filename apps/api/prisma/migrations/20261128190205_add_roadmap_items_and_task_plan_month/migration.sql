-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "planMonth" TEXT,
ADD COLUMN     "roadmapItemId" TEXT;

-- CreateTable
CREATE TABLE "ProjectRoadmapItem" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "stageId" TEXT NOT NULL,
    "sourceTemplateItemId" TEXT,
    "title" TEXT NOT NULL,
    "hours" DECIMAL(8,2) NOT NULL DEFAULT 0,
    "role" TEXT,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectRoadmapItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ProjectRoadmapItem_projectId_idx" ON "ProjectRoadmapItem"("projectId");

-- CreateIndex
CREATE INDEX "ProjectRoadmapItem_stageId_sortOrder_idx" ON "ProjectRoadmapItem"("stageId", "sortOrder");

-- CreateIndex
CREATE INDEX "ProjectRoadmapItem_sourceTemplateItemId_idx" ON "ProjectRoadmapItem"("sourceTemplateItemId");

-- CreateIndex
CREATE INDEX "Task_projectId_planMonth_idx" ON "Task"("projectId", "planMonth");

-- CreateIndex
CREATE INDEX "Task_roadmapItemId_idx" ON "Task"("roadmapItemId");

-- AddForeignKey
ALTER TABLE "ProjectRoadmapItem" ADD CONSTRAINT "ProjectRoadmapItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRoadmapItem" ADD CONSTRAINT "ProjectRoadmapItem_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectRoadmapStage"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_roadmapItemId_fkey" FOREIGN KEY ("roadmapItemId") REFERENCES "ProjectRoadmapItem"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Backfill ProjectRoadmapItem from existing ProjectRoadmapStage.items JSON
INSERT INTO "ProjectRoadmapItem" ("id", "projectId", "stageId", "sourceTemplateItemId", "title", "hours", "role", "sortOrder")
SELECT
  CONCAT(s."id", '_item_', elem.ord::text) AS "id",
  s."projectId",
  s."id" AS "stageId",
  NULLIF(elem.val->>'roadmapTaskTemplateId', '') AS "sourceTemplateItemId",
  COALESCE(NULLIF(elem.val->>'title', ''), 'Работа') AS "title",
  COALESCE(NULLIF(elem.val->>'hours', '')::numeric, 0) AS "hours",
  NULLIF(elem.val->>'role', '') AS "role",
  elem.ord AS "sortOrder"
FROM "ProjectRoadmapStage" s
CROSS JOIN LATERAL jsonb_array_elements(
  CASE WHEN jsonb_typeof(s."items"::jsonb) = 'array' THEN s."items"::jsonb ELSE '[]'::jsonb END
) WITH ORDINALITY AS elem(val, ord);

-- Backfill Task.planMonth for existing tasks
UPDATE "Task" t
SET "planMonth" = COALESCE(
  (SELECT to_char(mp."periodMonth", 'YYYY-MM') FROM "ProjectMonthlyPlan" mp WHERE mp."id" = t."monthlyPlanId"),
  (SELECT to_char(rs."periodMonth", 'YYYY-MM') FROM "ProjectRoadmapStage" rs WHERE rs."id" = t."roadmapStageId"),
  to_char(t."deadline", 'YYYY-MM'),
  (SELECT to_char(p."startDate", 'YYYY-MM') FROM "Project" p WHERE p."id" = t."projectId"),
  to_char(t."createdAt", 'YYYY-MM')
)
WHERE t."planMonth" IS NULL;

-- Backfill Task.roadmapItemId by matching stageId + title
UPDATE "Task" t
SET "roadmapItemId" = (
  SELECT ri."id"
  FROM "ProjectRoadmapItem" ri
  WHERE ri."stageId" = t."roadmapStageId" AND LOWER(TRIM(ri."title")) = LOWER(TRIM(t."title"))
  ORDER BY ri."sortOrder" ASC
  LIMIT 1
)
WHERE t."roadmapStageId" IS NOT NULL AND t."roadmapItemId" IS NULL;
