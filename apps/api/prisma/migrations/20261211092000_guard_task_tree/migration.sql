BEGIN;

LOCK TABLE "Task" IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    WITH RECURSIVE ancestors(next_id, ancestry, has_cycle) AS (
      SELECT "parentTaskId", ARRAY[id], false FROM "Task" WHERE "parentTaskId" IS NOT NULL
      UNION ALL
      SELECT parent."parentTaskId", ancestors.ancestry || parent.id, parent.id = ANY(ancestors.ancestry)
      FROM ancestors JOIN "Task" parent ON parent.id = ancestors.next_id
      WHERE NOT ancestors.has_cycle
    )
    SELECT FROM ancestors WHERE has_cycle
  ) THEN
    RAISE EXCEPTION 'Stage 5: cycle in existing task parent relationships. Reconcile the task hierarchy before retrying.';
  END IF;
END;
$$;

CREATE FUNCTION crm_validate_task_tree_and_reporter() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD."companyId", OLD."projectId") IS DISTINCT FROM (NEW."companyId", NEW."projectId") THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A working task cannot change its owning company or project';
  END IF;

  IF TG_OP = 'INSERT' OR NEW."reporterId" IS DISTINCT FROM OLD."reporterId" THEN
    IF NOT EXISTS (
      SELECT FROM "CompanyMember" m WHERE m."companyId" = NEW."companyId" AND m."userId" = NEW."reporterId"
        AND m."isActive" AND m.role NOT IN ('contractor', 'client')
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'Task_reporter_internal',
        MESSAGE = 'Reporter requires active internal membership in the task company';
    END IF;
  END IF;

  IF NEW."parentTaskId" IS NOT NULL AND
      (TG_OP = 'INSERT' OR NEW."parentTaskId" IS DISTINCT FROM OLD."parentTaskId") THEN
    -- Create a row version as a serialization point, including for writers in
    -- repeatable read. The business timestamp and the owning project stay intact.
    UPDATE "Project" SET "createdAt" = "createdAt" WHERE id = NEW."projectId";
    IF EXISTS (
      WITH RECURSIVE ancestors(id, parent_id) AS (
        SELECT id, "parentTaskId" FROM "Task" WHERE id = NEW."parentTaskId" AND "projectId" = NEW."projectId"
        UNION
        SELECT parent.id, parent."parentTaskId" FROM ancestors
        JOIN "Task" parent ON parent.id = ancestors.parent_id AND parent."projectId" = NEW."projectId"
      )
      SELECT FROM ancestors WHERE id = NEW.id
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', CONSTRAINT = 'Task_tree_acyclic',
        MESSAGE = 'The parent task would create a cycle';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "Task_validate_tree_and_reporter"
  BEFORE INSERT OR UPDATE OF "parentTaskId", "projectId", "companyId", "reporterId" ON "Task"
  FOR EACH ROW EXECUTE FUNCTION crm_validate_task_tree_and_reporter();

CREATE INDEX "ProjectMember_companyId_userId_idx" ON "ProjectMember" ("companyId", "userId");
CREATE INDEX "Task_companyId_reporterId_idx" ON "Task" ("companyId", "reporterId");
CREATE INDEX "TaskAssignee_companyId_userId_idx" ON "TaskAssignee" ("companyId", "userId");

CREATE FUNCTION crm_protect_completed_brief_answers() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  brief_ids text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    brief_ids := ARRAY[NEW."briefId"];
  ELSIF TG_OP = 'DELETE' THEN
    brief_ids := ARRAY[OLD."briefId"];
  ELSE
    brief_ids := ARRAY[OLD."briefId", NEW."briefId"];
  END IF;

  PERFORM id FROM "ClientBrief" WHERE id = ANY(brief_ids) ORDER BY id FOR SHARE;
  IF EXISTS (SELECT FROM "ClientBrief" WHERE id = ANY(brief_ids)
    AND (status = 'COMPLETED' OR "completedAt" IS NOT NULL)) THEN
    RAISE EXCEPTION USING ERRCODE = '23503', CONSTRAINT = 'BriefAnswer_protect_completed',
      MESSAGE = 'Answers of a completed brief are retained';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "BriefAnswer_protect_completed"
  BEFORE INSERT OR DELETE OR UPDATE OF id, "briefId", "clientQuestionId", "answerText", "selectedOptions"
  ON "BriefAnswer" FOR EACH ROW EXECUTE FUNCTION crm_protect_completed_brief_answers();

COMMIT;
