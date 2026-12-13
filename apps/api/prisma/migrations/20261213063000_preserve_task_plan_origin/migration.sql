BEGIN;

-- The existing scoped foreign key identifies the original plan. Repair only its redundant month.
DROP INDEX "Task_projectId_planMonth_planSourceKey_key";

UPDATE "Task" AS task
SET "planMonth" = to_char(plan."periodMonth", 'YYYY-MM')
FROM "ProjectMonthlyPlan" AS plan
WHERE plan.id = task."monthlyPlanId" AND plan."projectId" = task."projectId"
  AND task."planMonth" IS DISTINCT FROM to_char(plan."periodMonth", 'YYYY-MM');

-- A legacy edit could move the generation key to another month and permit a second task.
-- Keep both task histories, and reserve the original generation key for the earliest task.
WITH duplicates AS (
  SELECT id, row_number() OVER (
    PARTITION BY "projectId", "planMonth", "planSourceKey" ORDER BY "createdAt", id
  ) AS position
  FROM "Task"
  WHERE "planMonth" IS NOT NULL AND "planSourceKey" IS NOT NULL
)
UPDATE "Task" AS task
SET "planSourceKey" = 'legacy-duplicate:' || task.id || ':' || task."planSourceKey"
FROM duplicates
WHERE task.id = duplicates.id AND duplicates.position > 1;

CREATE UNIQUE INDEX "Task_projectId_planMonth_planSourceKey_key"
ON "Task" ("projectId", "planMonth", "planSourceKey");

CREATE FUNCTION crm_preserve_task_plan_origin() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  original_month text;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW."createdAt" IS DISTINCT FROM OLD."createdAt" THEN
      RAISE EXCEPTION 'Task creation date is immutable' USING ERRCODE = '23514';
    END IF;
    IF OLD."monthlyPlanId" IS NOT NULL AND
       (NEW."monthlyPlanId", NEW."planMonth") IS DISTINCT FROM (OLD."monthlyPlanId", OLD."planMonth") THEN
      RAISE EXCEPTION 'Original task plan is immutable' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NEW."monthlyPlanId" IS NOT NULL THEN
    SELECT to_char(plan."periodMonth", 'YYYY-MM') INTO original_month
    FROM "ProjectMonthlyPlan" AS plan
    WHERE plan.id = NEW."monthlyPlanId" AND plan."projectId" = NEW."projectId"
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Task plan is outside its project' USING ERRCODE = '23503';
    END IF;
    IF NEW."planMonth" IS DISTINCT FROM original_month THEN
      RAISE EXCEPTION 'Task month must match its original plan' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "Task_preserve_plan_origin"
BEFORE INSERT OR UPDATE OF "projectId", "monthlyPlanId", "planMonth", "createdAt" ON "Task"
FOR EACH ROW EXECUTE FUNCTION crm_preserve_task_plan_origin();

CREATE FUNCTION crm_preserve_monthly_plan_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."periodMonth" IS DISTINCT FROM OLD."periodMonth" AND
     EXISTS (SELECT FROM "Task" WHERE "monthlyPlanId" = OLD.id) THEN
    RAISE EXCEPTION 'A monthly plan with tasks cannot change period' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "ProjectMonthlyPlan_preserve_period"
BEFORE UPDATE OF "periodMonth" ON "ProjectMonthlyPlan"
FOR EACH ROW EXECUTE FUNCTION crm_preserve_monthly_plan_period();

COMMIT;
