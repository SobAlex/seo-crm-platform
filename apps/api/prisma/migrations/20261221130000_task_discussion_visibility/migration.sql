ALTER TABLE "Task" ADD COLUMN "descriptionFiles" JSONB;

ALTER TABLE "TaskComment"
  ADD COLUMN "clientVisible" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "editedAt" TIMESTAMP(3),
  ADD COLUMN "removedAt" TIMESTAMP(3),
  ADD CONSTRAINT "TaskComment_client_visibility_check"
    CHECK (NOT "clientVisible" OR (NOT "isInternal" AND "isReportNote" AND "removedAt" IS NULL));

ALTER TABLE "TaskStatusHistory" ADD COLUMN "commentId" TEXT;
CREATE UNIQUE INDEX "TaskStatusHistory_commentId_key" ON "TaskStatusHistory"("commentId");
ALTER TABLE "TaskStatusHistory" ADD CONSTRAINT "TaskStatusHistory_commentId_fkey"
  FOREIGN KEY ("commentId") REFERENCES "TaskComment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ClientApproval" ADD COLUMN "requestId" UUID;
CREATE UNIQUE INDEX "ClientApproval_companyId_projectId_requestId_key"
  ON "ClientApproval"("companyId", "projectId", "requestId");
