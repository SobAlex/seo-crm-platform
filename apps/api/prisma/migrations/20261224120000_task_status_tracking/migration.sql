ALTER TYPE "TaskLifecycleStatus" ADD VALUE 'REWORK';

ALTER TABLE "Task" DROP CONSTRAINT "Task_active_assignee_check";

ALTER TABLE "TaskComment" ADD CONSTRAINT "TaskComment_taskId_id_key" UNIQUE ("taskId", "id");
ALTER TABLE "TaskTimeLog" ADD COLUMN "commentId" TEXT;
ALTER TABLE "TaskTimeLog" ADD CONSTRAINT "TaskTimeLog_taskId_commentId_fkey"
  FOREIGN KEY ("taskId", "commentId") REFERENCES "TaskComment"("taskId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "TaskTimeLog_taskId_commentId_idx" ON "TaskTimeLog"("taskId", "commentId");

ALTER TABLE "ProjectExpense" ADD COLUMN "commentId" TEXT;
ALTER TABLE "ProjectExpense" ADD CONSTRAINT "ProjectExpense_comment_task_check" CHECK ("commentId" IS NULL OR "taskId" IS NOT NULL);
ALTER TABLE "ProjectExpense" ADD CONSTRAINT "ProjectExpense_taskId_commentId_fkey"
  FOREIGN KEY ("taskId", "commentId") REFERENCES "TaskComment"("taskId", "id") ON DELETE RESTRICT ON UPDATE NO ACTION;
CREATE INDEX "ProjectExpense_taskId_commentId_idx" ON "ProjectExpense"("taskId", "commentId");
