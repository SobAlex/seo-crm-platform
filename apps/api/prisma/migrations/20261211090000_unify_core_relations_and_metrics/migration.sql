BEGIN;

-- Fail before changing the structure if the source has no unambiguous representation.
LOCK TABLE "BriefAnswer", "ClientContact", "CompanyMember", "Project", "ProjectMember",
  "ProjectMetricFact", "ProjectMetricPlan", "ProjectMonthlyMetric", "ProjectMonthlyPlan", "ProjectSource",
  "Report", "ReportTask", "Task", "TaskAssignee" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT FROM "Task" t JOIN "Project" p ON p.id = t."projectId"
      LEFT JOIN "CompanyMember" m ON m."companyId" = p."companyId" AND m."userId" = t."creatorId"
      WHERE m.id IS NULL OR m.role IN ('client', 'contractor')) THEN
    RAISE EXCEPTION 'Stage 5: missing or ineligible legacy Reporter. Reconcile Task.creatorId and the company membership.';
  END IF;
  IF EXISTS (SELECT FROM "Task" WHERE "assigneeId" IS NULL AND "lifecycleStatus" <> 'PLANNED') THEN
    RAISE EXCEPTION 'Stage 5: working task without Assignee. Reconcile assignments before retrying.';
  END IF;
  IF EXISTS (SELECT FROM "TaskAssignee" a JOIN "Task" t ON t.id = a."taskId" AND t."assigneeId" = a."userId") THEN
    RAISE EXCEPTION 'Stage 5: primary Assignee also appears in TaskAssignee. Reconcile extra roles before retrying.';
  END IF;
  IF EXISTS (SELECT FROM "ClientContact" GROUP BY "clientId" HAVING count(*) FILTER (WHERE "isPrimary") <> 1) THEN
    RAISE EXCEPTION 'Stage 5: client with missing or multiple primary contacts. Choose the intended contact before retrying.';
  END IF;
  IF EXISTS (SELECT FROM "ProjectMonthlyPlan" GROUP BY "projectId", "periodMonth" HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Stage 5: more than one legacy monthly plan for a project and period. Confirm the active revision before retrying.';
  END IF;
  IF EXISTS (SELECT FROM "BriefAnswer" WHERE "clientQuestionId" IS NOT NULL GROUP BY "briefId", "clientQuestionId" HAVING count(*) > 1)
     OR EXISTS (SELECT FROM "BriefAnswer" WHERE "questionTemplateId" IS NOT NULL GROUP BY "briefId", "questionTemplateId" HAVING count(*) > 1) THEN
    RAISE EXCEPTION 'Stage 5: duplicate BriefAnswer business key. Reconcile replies before retrying.';
  END IF;
  IF EXISTS (SELECT FROM "ProjectMonthlyMetric" s
      LEFT JOIN "ProjectMetricPlan" p ON p."projectId" = s."projectId" AND to_char(p."periodMonth", 'YYYY-MM') = s.month
      LEFT JOIN "ProjectMetricFact" f ON f."projectId" = s."projectId" AND to_char(f."periodMonth", 'YYYY-MM') = s.month
      WHERE s.month !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' OR left(s.month, 4) = '0000'
        OR (s."plannedTraffic" IS NOT NULL AND s."plannedTraffic" IS DISTINCT FROM p."targetTraffic")
        OR (s."plannedLeads" IS NOT NULL AND s."plannedLeads" IS DISTINCT FROM p."targetLeads")
        OR (s."plannedTop10" IS NOT NULL AND s."plannedTop10" IS DISTINCT FROM p."targetTop10"::double precision)
        OR (s."actualTraffic" IS NOT NULL AND s."actualTraffic" IS DISTINCT FROM f."factTraffic")
        OR (s."actualLeads" IS NOT NULL AND s."actualLeads" IS DISTINCT FROM f."factLeads")
        OR (s."actualTop10" IS NOT NULL AND s."actualTop10" IS DISTINCT FROM f."factTop10"::double precision)) THEN
    RAISE EXCEPTION 'Stage 5: ProjectMonthlyMetric has a period or value without a matching canonical Plan/Fact. Review the original values before retrying.';
  END IF;
END;
$$;

-- CreateEnum
CREATE TYPE "TaskParticipantRole" AS ENUM ('REPORTER', 'ASSIGNEE', 'COLLABORATOR', 'WATCHER');

-- CreateEnum
CREATE TYPE "TaskParticipantChangeOrigin" AS ENUM ('LIVE', 'MIGRATION');

-- CreateEnum
CREATE TYPE "MetricRevisionKind" AS ENUM ('PLAN', 'FACT', 'LEGACY_PROJECTION');

-- DropForeignKey
ALTER TABLE "ActivityLog" DROP CONSTRAINT "ActivityLog_actorId_fkey";

-- DropForeignKey
ALTER TABLE "ActivityLog" DROP CONSTRAINT "ActivityLog_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ClientBrief" DROP CONSTRAINT "ClientBrief_clientId_fkey";

-- DropForeignKey
ALTER TABLE "ClientComment" DROP CONSTRAINT "ClientComment_authorId_fkey";

-- DropForeignKey
ALTER TABLE "ClientComment" DROP CONSTRAINT "ClientComment_clientId_fkey";

-- DropForeignKey
ALTER TABLE "ClientDocument" DROP CONSTRAINT "ClientDocument_clientId_fkey";

-- DropForeignKey
ALTER TABLE "ClientDocument" DROP CONSTRAINT "ClientDocument_uploadedById_fkey";

-- DropForeignKey
ALTER TABLE "Invoice" DROP CONSTRAINT "Invoice_subscriptionId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectMonthlyPlan" DROP CONSTRAINT "ProjectMonthlyPlan_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectRoadmapItem" DROP CONSTRAINT "ProjectRoadmapItem_projectId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectRoadmapItem" DROP CONSTRAINT "ProjectRoadmapItem_stageId_fkey";

-- DropForeignKey
ALTER TABLE "ProjectRoadmapStage" DROP CONSTRAINT "ProjectRoadmapStage_projectId_fkey";

-- DropForeignKey
ALTER TABLE "Report" DROP CONSTRAINT "Report_projectId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_categoryId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_creatorId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_projectId_fkey";

-- DropForeignKey
ALTER TABLE "Task" DROP CONSTRAINT "Task_workflowStatusId_fkey";

-- DropForeignKey
ALTER TABLE "TaskComment" DROP CONSTRAINT "TaskComment_authorId_fkey";

-- DropForeignKey
ALTER TABLE "TaskComment" DROP CONSTRAINT "TaskComment_taskId_fkey";

-- DropForeignKey
ALTER TABLE "TaskStatusHistory" DROP CONSTRAINT "TaskStatusHistory_changedById_fkey";

-- DropForeignKey
ALTER TABLE "TaskStatusHistory" DROP CONSTRAINT "TaskStatusHistory_taskId_fkey";

-- DropForeignKey
ALTER TABLE "TaskTimeLog" DROP CONSTRAINT "TaskTimeLog_taskId_fkey";

-- DropForeignKey
ALTER TABLE "TaskTimeLog" DROP CONSTRAINT "TaskTimeLog_userId_fkey";

-- DropIndex
DROP INDEX "ProjectMonthlyMetric_projectId_month_idx";

-- DropIndex
DROP INDEX "Report_publicToken_idx";

-- DropIndex
DROP INDEX "TaskAssignee_taskId_userId_key";

-- AlterTable
ALTER TABLE "Client" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "trashedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ClientBrief" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Company" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "trashedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ProjectMember" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "ProjectMetricFact" ADD COLUMN     "observedAt" TIMESTAMP(3),
ADD COLUMN     "sourceRef" TEXT,
ALTER COLUMN "factTraffic" DROP NOT NULL,
ALTER COLUMN "factTraffic" DROP DEFAULT,
ALTER COLUMN "factLeads" DROP NOT NULL,
ALTER COLUMN "factLeads" DROP DEFAULT,
ALTER COLUMN "factTop10" DROP NOT NULL,
ALTER COLUMN "factTop10" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ProjectMetricPlan" ALTER COLUMN "targetTraffic" DROP NOT NULL,
ALTER COLUMN "targetTraffic" DROP DEFAULT,
ALTER COLUMN "targetLeads" DROP NOT NULL,
ALTER COLUMN "targetLeads" DROP DEFAULT,
ALTER COLUMN "targetTop10" DROP NOT NULL,
ALTER COLUMN "targetTop10" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ProjectMonthlyPlan" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "trashedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ProjectRoadmapItem" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "trashedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ProjectRoadmapStage" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "roadmapId" UUID,
ADD COLUMN     "trashedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ProjectSource" ALTER COLUMN "goalIds" SET DEFAULT ARRAY[]::TEXT[];

-- AlterTable
ALTER TABLE "Report" ADD COLUMN     "archivedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "ReportTask" ADD COLUMN     "projectId" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "archivedAt" TIMESTAMP(3),
ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "reporterId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "trashedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "TaskAssignee" ADD COLUMN     "companyId" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "role" "TaskParticipantRole" NOT NULL DEFAULT 'COLLABORATOR';

-- Backfill only values determined by existing foreign keys or an explicit author.
UPDATE "ProjectMember" m SET "companyId" = p."companyId" FROM "Project" p WHERE m."projectId" = p.id;
UPDATE "Task" t SET "companyId" = p."companyId", "reporterId" = t."creatorId"
FROM "Project" p WHERE t."projectId" = p.id;
UPDATE "TaskAssignee" a SET "companyId" = t."companyId" FROM "Task" t WHERE a."taskId" = t.id;
UPDATE "ReportTask" rt SET "projectId" = r."projectId" FROM "Report" r WHERE rt."reportId" = r.id;
UPDATE "ProjectSource" SET "goalIds" = ARRAY[]::text[] WHERE "goalIds" IS NULL;
ALTER TABLE "ProjectSource" ALTER COLUMN "goalIds" SET NOT NULL;

-- CreateTable
CREATE TABLE "TaskParticipantHistory" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "taskId" TEXT NOT NULL,
    "role" "TaskParticipantRole" NOT NULL,
    "actorId" TEXT,
    "previousUserId" TEXT,
    "nextUserId" TEXT,
    "origin" "TaskParticipantChangeOrigin" NOT NULL DEFAULT 'LIVE',
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TaskParticipantHistory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectRoadmap" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "projectId" TEXT NOT NULL,
    "sourceTemplateId" TEXT,
    "archivedAt" TIMESTAMP(3),
    "trashedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectRoadmap_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMetricRevision" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "projectId" TEXT NOT NULL,
    "periodMonth" DATE NOT NULL,
    "kind" "MetricRevisionKind" NOT NULL,
    "sourceRowId" TEXT NOT NULL,
    "values" JSONB NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectMetricRevision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TaskParticipantHistory_taskId_recordedAt_idx" ON "TaskParticipantHistory"("taskId", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRoadmap_projectId_id_key" ON "ProjectRoadmap"("projectId", "id");

-- CreateIndex
CREATE INDEX "ProjectMetricRevision_projectId_periodMonth_kind_recordedAt_idx" ON "ProjectMetricRevision"("projectId", "periodMonth", "kind", "recordedAt");

-- CreateIndex
CREATE UNIQUE INDEX "BriefAnswer_briefId_clientQuestionId_key" ON "BriefAnswer"("briefId", "clientQuestionId");

-- CreateIndex
CREATE UNIQUE INDEX "BriefAnswer_briefId_questionTemplateId_key" ON "BriefAnswer"("briefId", "questionTemplateId");

-- CreateIndex
CREATE UNIQUE INDEX "Client_companyId_id_key" ON "Client"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ClientBriefQuestion_briefId_id_key" ON "ClientBriefQuestion"("briefId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Project_companyId_id_key" ON "Project"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectMonthlyPlan_projectId_id_key" ON "ProjectMonthlyPlan"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRoadmapItem_projectId_id_key" ON "ProjectRoadmapItem"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRoadmapItem_stageId_id_key" ON "ProjectRoadmapItem"("stageId", "id");

-- CreateIndex
CREATE INDEX "ProjectRoadmapStage_roadmapId_idx" ON "ProjectRoadmapStage"("roadmapId");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectRoadmapStage_projectId_id_key" ON "ProjectRoadmapStage"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "ProjectType_companyId_id_key" ON "ProjectType"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Report_projectId_id_key" ON "Report"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "RoadmapTemplate_projectTypeId_id_key" ON "RoadmapTemplate"("projectTypeId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Task_projectId_id_key" ON "Task"("projectId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "Task_companyId_id_key" ON "Task"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "TaskAssignee_taskId_userId_role_key" ON "TaskAssignee"("taskId", "userId", "role");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowCategory_companyId_id_key" ON "WorkflowCategory"("companyId", "id");

-- CreateIndex
CREATE UNIQUE INDEX "WorkflowStatus_categoryId_id_key" ON "WorkflowStatus"("categoryId", "id");

-- AddForeignKey
ALTER TABLE "ClientComment" ADD CONSTRAINT "ClientComment_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientComment" ADD CONSTRAINT "ClientComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientDocument" ADD CONSTRAINT "ClientDocument_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientDocument" ADD CONSTRAINT "ClientDocument_uploadedById_fkey" FOREIGN KEY ("uploadedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientBrief" ADD CONSTRAINT "ClientBrief_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BriefAnswer" ADD CONSTRAINT "BriefAnswerScopedQuestion_fk" FOREIGN KEY ("briefId", "clientQuestionId") REFERENCES "ClientBriefQuestion"("briefId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "ProjectScopedClient_fk" FOREIGN KEY ("companyId", "clientId") REFERENCES "Client"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "ProjectScopedType_fk" FOREIGN KEY ("companyId", "projectTypeId") REFERENCES "ProjectType"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "ProjectScopedTemplate_fk" FOREIGN KEY ("projectTypeId", "roadmapTemplateId") REFERENCES "RoadmapTemplate"("projectTypeId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRoadmapStage" ADD CONSTRAINT "ProjectRoadmapStage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRoadmapStage" ADD CONSTRAINT "ProjectRoadmapStage_projectId_roadmapId_fkey" FOREIGN KEY ("projectId", "roadmapId") REFERENCES "ProjectRoadmap"("projectId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectRoadmapItem" ADD CONSTRAINT "ProjectRoadmapItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRoadmapItem" ADD CONSTRAINT "ProjectRoadmapItem_stageId_fkey" FOREIGN KEY ("stageId") REFERENCES "ProjectRoadmapStage"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRoadmapItem" ADD CONSTRAINT "ProjectRoadmapItemProjectStage_fk" FOREIGN KEY ("projectId", "stageId") REFERENCES "ProjectRoadmapStage"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectMonthlyPlan" ADD CONSTRAINT "ProjectMonthlyPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMemberCompanyProject_fk" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMemberMembership_fk" FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "WorkflowCategory"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_workflowStatusId_fkey" FOREIGN KEY ("workflowStatusId") REFERENCES "WorkflowStatus"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_creatorId_fkey" FOREIGN KEY ("creatorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskCompanyProject_fk" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskReporterMembership_fk" FOREIGN KEY ("companyId", "reporterId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskPrimaryMembership_fk" FOREIGN KEY ("companyId", "assigneeId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskScopedStage_fk" FOREIGN KEY ("projectId", "roadmapStageId") REFERENCES "ProjectRoadmapStage"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskScopedItem_fk" FOREIGN KEY ("projectId", "roadmapItemId") REFERENCES "ProjectRoadmapItem"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskStageItem_fk" FOREIGN KEY ("roadmapStageId", "roadmapItemId") REFERENCES "ProjectRoadmapItem"("stageId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskScopedPlan_fk" FOREIGN KEY ("projectId", "monthlyPlanId") REFERENCES "ProjectMonthlyPlan"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskScopedParent_fk" FOREIGN KEY ("projectId", "parentTaskId") REFERENCES "Task"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskScopedCategory_fk" FOREIGN KEY ("companyId", "categoryId") REFERENCES "WorkflowCategory"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "TaskScopedWorkflowStatus_fk" FOREIGN KEY ("categoryId", "workflowStatusId") REFERENCES "WorkflowStatus"("categoryId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TaskAssignee" ADD CONSTRAINT "TaskAssigneeScopedTask_fk" FOREIGN KEY ("companyId", "taskId") REFERENCES "Task"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TaskAssignee" ADD CONSTRAINT "TaskAssigneeMembership_fk" FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTimeLog" ADD CONSTRAINT "TaskTimeLog_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskTimeLog" ADD CONSTRAINT "TaskTimeLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskStatusHistory" ADD CONSTRAINT "TaskStatusHistory_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskStatusHistory" ADD CONSTRAINT "TaskStatusHistory_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "ReportCompanyProject_fk" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReportTask" ADD CONSTRAINT "ReportTaskProjectReport_fk" FOREIGN KEY ("projectId", "reportId") REFERENCES "Report"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ReportTask" ADD CONSTRAINT "ReportTaskProjectTask_fk" FOREIGN KEY ("projectId", "taskId") REFERENCES "Task"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApprovalCompanyProject_fk" FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApprovalProjectTask_fk" FOREIGN KEY ("projectId", "taskId") REFERENCES "Task"("projectId", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TaskParticipantHistory" ADD CONSTRAINT "TaskParticipantHistory_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRoadmap" ADD CONSTRAINT "ProjectRoadmap_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMetricRevision" ADD CONSTRAINT "ProjectMetricRevision_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- PostgreSQL invariants not expressible as Prisma annotations.
-- Exactly one of the existing SET NULL actions may run first when deleting a type.
-- Check the final row, not the intermediate state of that cascading statement.
DO $$
BEGIN
  IF EXISTS (SELECT FROM "Project" WHERE "roadmapTemplateId" IS NOT NULL AND "projectTypeId" IS NULL) THEN
    RAISE EXCEPTION 'Stage 5: project has a roadmap template without its project type.';
  END IF;
END;
$$;
CREATE FUNCTION crm_check_project_template_type() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT FROM "Project" WHERE id = NEW.id AND "roadmapTemplateId" IS NOT NULL AND "projectTypeId" IS NULL) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'Project_template_requires_type',
      MESSAGE = 'A project with a roadmap template requires its project type';
  END IF;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "Project_template_requires_type"
  AFTER INSERT OR UPDATE ON "Project" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION crm_check_project_template_type();
ALTER TABLE "Task" ADD CONSTRAINT "Task_reporter_check" CHECK ("reporterId" <> ''),
  ADD CONSTRAINT "Task_active_assignee_check" CHECK ("assigneeId" IS NOT NULL OR "lifecycleStatus" = 'PLANNED'),
  ADD CONSTRAINT "Task_item_requires_stage_check" CHECK ("roadmapItemId" IS NULL OR "roadmapStageId" IS NOT NULL),
  ADD CONSTRAINT "Task_workflow_requires_category_check" CHECK ("workflowStatusId" IS NULL OR "categoryId" IS NOT NULL),
  ADD CONSTRAINT "Task_not_own_parent_check" CHECK ("parentTaskId" IS DISTINCT FROM id),
  ADD CONSTRAINT "Task_month_check" CHECK ("planMonth" IS NULL OR
    ("planMonth" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND left("planMonth", 4) <> '0000'));
ALTER TABLE "TaskAssignee" ADD CONSTRAINT "TaskAssignee_secondary_role_check"
  CHECK (role IN ('COLLABORATOR', 'WATCHER'));
ALTER TABLE "TaskParticipantHistory" ADD CONSTRAINT "TaskParticipantHistory_actual_change_check"
  CHECK ("previousUserId" IS DISTINCT FROM "nextUserId");
ALTER TABLE "ProjectMetricPlan" ADD CONSTRAINT "ProjectMetricPlan_period_check" CHECK (
  EXTRACT(DAY FROM "periodMonth") = 1 AND EXTRACT(YEAR FROM "periodMonth") BETWEEN 1 AND 9999);
ALTER TABLE "ProjectMetricFact" ADD CONSTRAINT "ProjectMetricFact_period_check" CHECK (
  EXTRACT(DAY FROM "periodMonth") = 1 AND EXTRACT(YEAR FROM "periodMonth") BETWEEN 1 AND 9999);
ALTER TABLE "ProjectMonthlyMetric" ADD CONSTRAINT "ProjectMonthlyMetric_period_check"
  CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$' AND left(month, 4) <> '0000');
ALTER TABLE "ProjectMonthlyPlan" ADD CONSTRAINT "ProjectMonthlyPlan_period_check" CHECK (
  EXTRACT(DAY FROM "periodMonth") = 1 AND EXTRACT(YEAR FROM "periodMonth") BETWEEN 1 AND 9999);
ALTER TABLE "Report" ADD CONSTRAINT "Report_period_check" CHECK (
  EXTRACT(DAY FROM "periodMonth") = 1 AND EXTRACT(YEAR FROM "periodMonth") BETWEEN 1 AND 9999
  AND month = to_char("periodMonth", 'YYYY-MM'));

CREATE UNIQUE INDEX "ClientContact_one_primary" ON "ClientContact" ("clientId") WHERE "isPrimary";
CREATE UNIQUE INDEX "ProjectMonthlyPlan_one_active_period" ON "ProjectMonthlyPlan" ("projectId", "periodMonth")
  WHERE "archivedAt" IS NULL AND "trashedAt" IS NULL;
CREATE UNIQUE INDEX "ProjectRoadmap_one_active" ON "ProjectRoadmap" ("projectId")
  WHERE "archivedAt" IS NULL AND "trashedAt" IS NULL;

-- These pairs share columns with older nullable single-column links. Run after the
-- original FK's SET NULL actions; those actions must never clear a scope column.
ALTER TABLE "Project" ALTER CONSTRAINT "ProjectScopedClient_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Project" ALTER CONSTRAINT "ProjectScopedType_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Project" ALTER CONSTRAINT "ProjectScopedTemplate_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Task" ALTER CONSTRAINT "TaskScopedStage_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Task" ALTER CONSTRAINT "TaskScopedItem_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Task" ALTER CONSTRAINT "TaskStageItem_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Task" ALTER CONSTRAINT "TaskScopedPlan_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Task" ALTER CONSTRAINT "TaskScopedParent_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "Task" ALTER CONSTRAINT "TaskPrimaryMembership_fk" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "ClientApproval" ALTER CONSTRAINT "ClientApprovalProjectTask_fk" DEFERRABLE INITIALLY DEFERRED;

-- Preserve compatibility for old Prisma clients that provide only IDs of parents.
-- An explicitly supplied non-empty scope is still checked by the composite FK.
CREATE FUNCTION crm_fill_work_scope() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  CASE TG_TABLE_NAME
    WHEN 'ProjectMember', 'Task' THEN
      IF NEW."companyId" = '' THEN
        SELECT "companyId" INTO NEW."companyId" FROM "Project" WHERE id = NEW."projectId";
      END IF;
    WHEN 'ReportTask' THEN
      IF NEW."projectId" = '' THEN
        SELECT "projectId" INTO NEW."projectId" FROM "Report" WHERE id = NEW."reportId";
      END IF;
  END CASE;
  IF TG_TABLE_NAME = 'Task' THEN
    IF NEW."reporterId" = '' THEN
      NEW."reporterId" := NEW."creatorId";
    END IF;
    IF NEW."roadmapStageId" IS NULL AND NEW."roadmapItemId" IS NOT NULL THEN
      SELECT "stageId" INTO NEW."roadmapStageId" FROM "ProjectRoadmapItem" WHERE id = NEW."roadmapItemId";
    END IF;
    IF NEW."assigneeId" IS NOT NULL AND EXISTS (
      SELECT FROM "TaskAssignee" WHERE "taskId" = NEW.id AND "userId" = NEW."assigneeId" AND role = 'COLLABORATOR'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'Task_participant_no_primary_duplicate',
        MESSAGE = 'Remove the collaborator role before assigning the same user as primary Assignee';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ProjectMember_fill_scope" BEFORE INSERT OR UPDATE OF "projectId", "companyId" ON "ProjectMember"
  FOR EACH ROW EXECUTE FUNCTION crm_fill_work_scope();
CREATE TRIGGER "ReportTask_fill_scope" BEFORE INSERT OR UPDATE OF "reportId", "projectId" ON "ReportTask"
  FOR EACH ROW EXECUTE FUNCTION crm_fill_work_scope();
CREATE TRIGGER "Task_fill_scope" BEFORE INSERT OR UPDATE OF "companyId", "projectId", "reporterId", "assigneeId", "roadmapItemId", "roadmapStageId" ON "Task"
  FOR EACH ROW EXECUTE FUNCTION crm_fill_work_scope();

CREATE FUNCTION crm_check_secondary_task_role() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE parent_company text;
DECLARE primary_user text;
BEGIN
  IF TG_OP = 'UPDATE' AND
    (OLD."taskId", OLD."userId", OLD.role) IS DISTINCT FROM (NEW."taskId", NEW."userId", NEW.role) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Task participant roles are changed by removing and adding the assignment';
  END IF;

  -- Touch a non-key column so a concurrent assignment with an older snapshot
  -- must retry, while leaving the task's public timestamp unchanged.
  UPDATE "Task" SET "updatedAt" = "updatedAt" WHERE id = NEW."taskId"
  RETURNING "companyId", "assigneeId" INTO parent_company, primary_user;
  IF NEW."companyId" = '' THEN NEW."companyId" := parent_company; END IF;
  IF NEW.role = 'COLLABORATOR' AND NEW."userId" = primary_user THEN
    RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'Task_participant_no_primary_duplicate',
      MESSAGE = 'The primary Assignee cannot also be a Collaborator';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "TaskAssignee_check_secondary_role" BEFORE INSERT OR UPDATE ON "TaskAssignee"
  FOR EACH ROW EXECUTE FUNCTION crm_check_secondary_task_role();

INSERT INTO "TaskParticipantHistory" ("taskId", role, "nextUserId", origin)
SELECT id, 'REPORTER'::"TaskParticipantRole", "reporterId", 'MIGRATION'::"TaskParticipantChangeOrigin" FROM "Task"
UNION ALL SELECT id, 'ASSIGNEE', "assigneeId", 'MIGRATION' FROM "Task" WHERE "assigneeId" IS NOT NULL
UNION ALL SELECT "taskId", role, "userId", 'MIGRATION' FROM "TaskAssignee";

CREATE FUNCTION crm_record_task_participants() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE actor text := NULLIF(current_setting('crm.task_actor_id', true), '');
BEGIN
  IF TG_TABLE_NAME = 'TaskAssignee' THEN
    IF TG_OP = 'INSERT' THEN
      INSERT INTO "TaskParticipantHistory" ("taskId", role, "actorId", "nextUserId")
      VALUES (NEW."taskId", NEW.role, actor, NEW."userId");
    ELSE
      INSERT INTO "TaskParticipantHistory" ("taskId", role, "actorId", "previousUserId")
      VALUES (OLD."taskId", OLD.role, actor, OLD."userId");
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    INSERT INTO "TaskParticipantHistory" ("taskId", role, "actorId", "nextUserId")
    VALUES (NEW.id, 'REPORTER', COALESCE(actor, NEW."creatorId"), NEW."reporterId");
    IF NEW."assigneeId" IS NOT NULL THEN
      INSERT INTO "TaskParticipantHistory" ("taskId", role, "actorId", "nextUserId")
      VALUES (NEW.id, 'ASSIGNEE', COALESCE(actor, NEW."creatorId"), NEW."assigneeId");
    END IF;
  ELSE
    INSERT INTO "TaskParticipantHistory" ("taskId", role, "actorId", "previousUserId", "nextUserId")
    SELECT NEW.id, step.role, actor, step.previous_user, step.next_user
    FROM (VALUES
      ('REPORTER'::"TaskParticipantRole", OLD."reporterId", NEW."reporterId"),
      ('ASSIGNEE'::"TaskParticipantRole", OLD."assigneeId", NEW."assigneeId")
    ) step(role, previous_user, next_user) WHERE step.previous_user IS DISTINCT FROM step.next_user;
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER "Task_record_participants" AFTER INSERT OR UPDATE OF "reporterId", "assigneeId" ON "Task"
  FOR EACH ROW EXECUTE FUNCTION crm_record_task_participants();
CREATE TRIGGER "TaskAssignee_record_change" AFTER INSERT OR DELETE ON "TaskAssignee"
  FOR EACH ROW EXECUTE FUNCTION crm_record_task_participants();

-- An exact-one policy is checked at commit, so a transaction may demote and
-- then replace a primary contact. The partial UNIQUE handles at most one.
CREATE FUNCTION crm_check_client_primary_contact() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE client_key text;
BEGIN
  FOR client_key IN
    SELECT DISTINCT key FROM (VALUES
      (CASE WHEN TG_OP <> 'INSERT' THEN OLD."clientId" END),
      (CASE WHEN TG_OP <> 'DELETE' THEN NEW."clientId" END)
    ) keys(key) WHERE key IS NOT NULL ORDER BY key
  LOOP
    -- Serialize contact checks even when a writer has a repeatable-read snapshot.
    UPDATE "Client" SET "createdAt" = "createdAt" WHERE id = client_key;
    IF FOUND AND EXISTS (SELECT FROM "ClientContact" WHERE "clientId" = client_key)
      AND NOT EXISTS (SELECT FROM "ClientContact" WHERE "clientId" = client_key AND "isPrimary") THEN
      RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'ClientContact_required_primary',
        MESSAGE = 'A client with contacts must have one primary contact';
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;
CREATE CONSTRAINT TRIGGER "ClientContact_require_primary"
  AFTER INSERT OR UPDATE OR DELETE ON "ClientContact" DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION crm_check_client_primary_contact();

CREATE FUNCTION crm_protect_retained_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'Report' AND TG_OP = 'DELETE' THEN
    IF OLD.status NOT IN ('SENT', 'APPROVED') AND OLD."sentAt" IS NULL THEN RETURN OLD; END IF;
  ELSIF TG_TABLE_NAME = 'ClientBrief' AND TG_OP = 'DELETE' THEN
    IF OLD.status <> 'COMPLETED' AND OLD."completedAt" IS NULL THEN RETURN OLD; END IF;
  END IF;
  RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = format('Protected %I history cannot be changed by this operation', TG_TABLE_NAME);
END;
$$;
CREATE TRIGGER "Company_protect_delete" BEFORE DELETE ON "Company" FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "Report_protect_retained" BEFORE DELETE ON "Report" FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "ClientBrief_protect_retained" BEFORE DELETE ON "ClientBrief" FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "TaskParticipantHistory_append_only" BEFORE UPDATE OR DELETE ON "TaskParticipantHistory"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "ProjectMetricRevision_append_only" BEFORE UPDATE OR DELETE ON "ProjectMetricRevision"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
CREATE TRIGGER "ActivityLog_append_only" BEFORE DELETE ON "ActivityLog"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();

-- Preserve the three original representations before refreshing the projection.
INSERT INTO "ProjectMetricRevision" ("projectId", "periodMonth", kind, "sourceRowId", "values")
SELECT "projectId", "periodMonth", 'PLAN'::"MetricRevisionKind", id, to_jsonb(p) FROM "ProjectMetricPlan" p
UNION ALL
SELECT "projectId", "periodMonth", 'FACT'::"MetricRevisionKind", id, to_jsonb(f) FROM "ProjectMetricFact" f
UNION ALL
SELECT "projectId", (month || '-01')::date, 'LEGACY_PROJECTION'::"MetricRevisionKind", id, to_jsonb(s) FROM "ProjectMonthlyMetric" s;

INSERT INTO "ProjectMonthlyMetric" (id, "projectId", month, "plannedTraffic", "plannedLeads", "plannedTop10", "updatedAt")
SELECT gen_random_uuid()::text, "projectId", to_char("periodMonth", 'YYYY-MM'), "targetTraffic", "targetLeads", "targetTop10", CURRENT_TIMESTAMP
FROM "ProjectMetricPlan"
ON CONFLICT ("projectId", month) DO UPDATE SET
  "plannedTraffic" = EXCLUDED."plannedTraffic", "plannedLeads" = EXCLUDED."plannedLeads",
  "plannedTop10" = EXCLUDED."plannedTop10", "updatedAt" = EXCLUDED."updatedAt";

INSERT INTO "ProjectMonthlyMetric" (id, "projectId", month, "actualTraffic", "actualLeads", "actualTop10", "updatedAt")
SELECT gen_random_uuid()::text, "projectId", to_char("periodMonth", 'YYYY-MM'), "factTraffic", "factLeads", "factTop10", CURRENT_TIMESTAMP
FROM "ProjectMetricFact"
ON CONFLICT ("projectId", month) DO UPDATE SET
  "actualTraffic" = EXCLUDED."actualTraffic", "actualLeads" = EXCLUDED."actualLeads",
  "actualTop10" = EXCLUDED."actualTop10", "updatedAt" = EXCLUDED."updatedAt";

CREATE FUNCTION crm_project_monthly_metric() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE period date;
DECLARE project_key text;
DECLARE row_key text;
DECLARE metric_values jsonb;
DECLARE source_kind "MetricRevisionKind" := TG_ARGV[0];
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (OLD."projectId", OLD."periodMonth", OLD.id) IS DISTINCT FROM (NEW."projectId", NEW."periodMonth", NEW.id) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A canonical metric period key is immutable';
    END IF;
    IF to_jsonb(OLD) = to_jsonb(NEW) THEN RETURN NULL; END IF;
  END IF;

  IF TG_OP = 'DELETE' THEN
    project_key := OLD."projectId";
    period := OLD."periodMonth";
    row_key := OLD.id;
    metric_values := to_jsonb(OLD) || jsonb_build_object('operation', 'DELETE');
  ELSE
    project_key := NEW."projectId";
    period := NEW."periodMonth";
    row_key := NEW.id;
    metric_values := to_jsonb(NEW);
  END IF;

  INSERT INTO "ProjectMetricRevision" ("projectId", "periodMonth", kind, "sourceRowId", "values")
    VALUES (project_key, period, source_kind, row_key, metric_values);
  IF TG_OP = 'DELETE' THEN metric_values := '{}'::jsonb; END IF;

  -- Each writer updates its own side of the projection, including when another
  -- transaction is creating the same project/month from the other side.
  IF source_kind = 'PLAN' THEN
    INSERT INTO "ProjectMonthlyMetric" (id, "projectId", month, "plannedTraffic", "plannedLeads", "plannedTop10", "updatedAt")
    VALUES (gen_random_uuid()::text, project_key, to_char(period, 'YYYY-MM'), (metric_values->>'targetTraffic')::integer,
      (metric_values->>'targetLeads')::integer, (metric_values->>'targetTop10')::numeric, CURRENT_TIMESTAMP)
    ON CONFLICT ("projectId", month) DO UPDATE SET
      "plannedTraffic" = EXCLUDED."plannedTraffic", "plannedLeads" = EXCLUDED."plannedLeads",
      "plannedTop10" = EXCLUDED."plannedTop10", "updatedAt" = EXCLUDED."updatedAt";
  ELSE
    INSERT INTO "ProjectMonthlyMetric" (id, "projectId", month, "actualTraffic", "actualLeads", "actualTop10", "updatedAt")
    VALUES (gen_random_uuid()::text, project_key, to_char(period, 'YYYY-MM'), (metric_values->>'factTraffic')::integer,
      (metric_values->>'factLeads')::integer, (metric_values->>'factTop10')::numeric, CURRENT_TIMESTAMP)
    ON CONFLICT ("projectId", month) DO UPDATE SET
      "actualTraffic" = EXCLUDED."actualTraffic", "actualLeads" = EXCLUDED."actualLeads",
      "actualTop10" = EXCLUDED."actualTop10", "updatedAt" = EXCLUDED."updatedAt";
  END IF;
  RETURN NULL;
END;
$$;

CREATE FUNCTION crm_protect_metric_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() = 1 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'ProjectMonthlyMetric is a derived projection; write ProjectMetricPlan or ProjectMetricFact';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ProjectMonthlyMetric_projection_only" BEFORE INSERT OR UPDATE OR DELETE ON "ProjectMonthlyMetric"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_metric_projection();
CREATE TRIGGER "ProjectMetricPlan_project_month" AFTER INSERT OR UPDATE OR DELETE ON "ProjectMetricPlan"
  FOR EACH ROW EXECUTE FUNCTION crm_project_monthly_metric('PLAN');
CREATE TRIGGER "ProjectMetricFact_project_month" AFTER INSERT OR UPDATE OR DELETE ON "ProjectMetricFact"
  FOR EACH ROW EXECUTE FUNCTION crm_project_monthly_metric('FACT');

COMMIT;
