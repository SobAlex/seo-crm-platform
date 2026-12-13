BEGIN;

ALTER TABLE "Task"
  ADD COLUMN "requestId" uuid,
  ADD COLUMN "legacyActualHours" decimal(8,2),
  ALTER COLUMN "actualHours" TYPE decimal(12,2);
ALTER TABLE "TaskComment" ADD COLUMN "requestId" uuid;
ALTER TABLE "TaskTimeLog"
  ADD COLUMN "enteredById" text,
  ADD COLUMN "requestId" uuid,
  ADD CONSTRAINT "TaskTimeLog_enteredById_fkey" FOREIGN KEY ("enteredById") REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "TaskTimeLog_hours_nonnegative" CHECK (hours >= 0) NOT VALID;
CREATE UNIQUE INDEX "Task_companyId_creatorId_requestId_key" ON "Task" ("companyId", "creatorId", "requestId");
CREATE UNIQUE INDEX "TaskComment_taskId_authorId_requestId_key" ON "TaskComment" ("taskId", "authorId", "requestId");
CREATE UNIQUE INDEX "TaskTimeLog_taskId_userId_requestId_key" ON "TaskTimeLog" ("taskId", "userId", "requestId");

WITH totals AS (
  SELECT t.id, COALESCE(SUM(l.hours), 0) AS hours
  FROM "Task" t LEFT JOIN "TaskTimeLog" l ON l."taskId" = t.id
  GROUP BY t.id
)
UPDATE "Task" t SET "legacyActualHours" = t."actualHours", "actualHours" = totals.hours
FROM totals WHERE t.id = totals.id AND t."actualHours" <> totals.hours;

CREATE FUNCTION crm_apply_task_time_delta() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD."taskId" = NEW."taskId" THEN
    UPDATE "Task" SET "actualHours" = "actualHours" + NEW.hours - OLD.hours WHERE id = NEW."taskId";
  ELSE
    IF TG_OP <> 'INSERT' THEN
      UPDATE "Task" SET "actualHours" = "actualHours" - OLD.hours WHERE id = OLD."taskId";
    END IF;
    IF TG_OP <> 'DELETE' THEN
      UPDATE "Task" SET "actualHours" = "actualHours" + NEW.hours WHERE id = NEW."taskId";
    END IF;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER "TaskTimeLog_update_total"
AFTER INSERT OR UPDATE OF "taskId", hours OR DELETE ON "TaskTimeLog"
FOR EACH ROW EXECUTE FUNCTION crm_apply_task_time_delta();

COMMIT;
