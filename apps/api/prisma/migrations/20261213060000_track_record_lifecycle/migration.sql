ALTER TABLE "Project" ADD COLUMN "statusBeforeArchive" "ProjectStatus";
ALTER TABLE "Report" ADD COLUMN "trashedAt" TIMESTAMP(3);
ALTER TABLE "ClientBrief" ADD COLUMN "trashedAt" TIMESTAMP(3);
ALTER TABLE "WorkflowCategory" ADD COLUMN "archivedAt" TIMESTAMP(3);
ALTER TABLE "WorkflowStatus" ADD COLUMN "archivedAt" TIMESTAMP(3);
