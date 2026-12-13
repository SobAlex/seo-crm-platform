BEGIN;
ALTER TABLE "Task" ADD COLUMN "planSourceKey" text;
CREATE UNIQUE INDEX "Task_projectId_planMonth_planSourceKey_key"
  ON "Task" ("projectId", "planMonth", "planSourceKey");
COMMIT;
