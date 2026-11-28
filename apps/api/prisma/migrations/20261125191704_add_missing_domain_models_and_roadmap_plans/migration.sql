-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- DropIndex
DROP INDEX "MonthlyPlanTaskTemplate_planId_idx";

-- AlterTable
ALTER TABLE "MonthlyPlanTaskTemplate" ADD COLUMN     "assigneeRole" TEXT,
ADD COLUMN     "sortOrder" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "MonthlyPlanTemplate" ADD COLUMN     "description" TEXT;

-- AlterTable
ALTER TABLE "Project" ADD COLUMN     "roadmapTemplateId" TEXT;

-- AlterTable
ALTER TABLE "Task" ADD COLUMN     "monthlyPlanId" TEXT,
ADD COLUMN     "roadmapStageId" TEXT;

-- AlterTable
ALTER TABLE "User" ADD COLUMN     "isSuperAdmin" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ClientContact" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" TEXT,
    "phone" TEXT,
    "email" TEXT,
    "telegram" TEXT,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ClientContact_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectRoadmapStage" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "roadmapTemplateId" TEXT,
    "stageTemplateId" TEXT,
    "title" TEXT NOT NULL,
    "monthIndex" INTEGER NOT NULL,
    "periodMonth" DATE NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "items" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectRoadmapStage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProjectMonthlyPlan" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "monthlyPlanTemplateId" TEXT,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "monthIndex" INTEGER NOT NULL,
    "periodMonth" DATE NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "items" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProjectMonthlyPlan_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ClientApproval" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "taskId" TEXT,
    "requestedById" TEXT,
    "respondedById" TEXT,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "clientComment" TEXT,
    "dueDate" TIMESTAMP(3),
    "respondedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ClientApproval_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "companyId" TEXT NOT NULL,
    "projectId" TEXT,
    "taskId" TEXT,
    "actorId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "summary" TEXT NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientContact_clientId_idx" ON "ClientContact"("clientId");

-- CreateIndex
CREATE INDEX "ProjectRoadmapStage_projectId_monthIndex_sortOrder_idx" ON "ProjectRoadmapStage"("projectId", "monthIndex", "sortOrder");

-- CreateIndex
CREATE INDEX "ProjectRoadmapStage_projectId_periodMonth_idx" ON "ProjectRoadmapStage"("projectId", "periodMonth");

-- CreateIndex
CREATE INDEX "ProjectMonthlyPlan_projectId_monthIndex_sortOrder_idx" ON "ProjectMonthlyPlan"("projectId", "monthIndex", "sortOrder");

-- CreateIndex
CREATE INDEX "ProjectMonthlyPlan_projectId_periodMonth_idx" ON "ProjectMonthlyPlan"("projectId", "periodMonth");

-- CreateIndex
CREATE INDEX "ProjectMonthlyPlan_monthlyPlanTemplateId_idx" ON "ProjectMonthlyPlan"("monthlyPlanTemplateId");

-- CreateIndex
CREATE INDEX "ClientApproval_companyId_status_idx" ON "ClientApproval"("companyId", "status");

-- CreateIndex
CREATE INDEX "ClientApproval_projectId_status_idx" ON "ClientApproval"("projectId", "status");

-- CreateIndex
CREATE INDEX "ClientApproval_taskId_idx" ON "ClientApproval"("taskId");

-- CreateIndex
CREATE INDEX "ActivityLog_companyId_createdAt_idx" ON "ActivityLog"("companyId", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_projectId_createdAt_idx" ON "ActivityLog"("projectId", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_taskId_createdAt_idx" ON "ActivityLog"("taskId", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_actorId_idx" ON "ActivityLog"("actorId");

-- CreateIndex
CREATE INDEX "MonthlyPlanTaskTemplate_planId_sortOrder_idx" ON "MonthlyPlanTaskTemplate"("planId", "sortOrder");

-- CreateIndex
CREATE INDEX "Project_roadmapTemplateId_idx" ON "Project"("roadmapTemplateId");

-- CreateIndex
CREATE INDEX "Task_roadmapStageId_idx" ON "Task"("roadmapStageId");

-- CreateIndex
CREATE INDEX "Task_monthlyPlanId_idx" ON "Task"("monthlyPlanId");

-- AddForeignKey
ALTER TABLE "ClientContact" ADD CONSTRAINT "ClientContact_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "Client"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Project" ADD CONSTRAINT "Project_roadmapTemplateId_fkey" FOREIGN KEY ("roadmapTemplateId") REFERENCES "RoadmapTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectRoadmapStage" ADD CONSTRAINT "ProjectRoadmapStage_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMonthlyPlan" ADD CONSTRAINT "ProjectMonthlyPlan_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProjectMonthlyPlan" ADD CONSTRAINT "ProjectMonthlyPlan_monthlyPlanTemplateId_fkey" FOREIGN KEY ("monthlyPlanTemplateId") REFERENCES "MonthlyPlanTemplate"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_roadmapStageId_fkey" FOREIGN KEY ("roadmapStageId") REFERENCES "ProjectRoadmapStage"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Task" ADD CONSTRAINT "Task_monthlyPlanId_fkey" FOREIGN KEY ("monthlyPlanId") REFERENCES "ProjectMonthlyPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_respondedById_fkey" FOREIGN KEY ("respondedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_companyId_fkey" FOREIGN KEY ("companyId") REFERENCES "Company"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
