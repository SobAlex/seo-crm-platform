\set ON_ERROR_STOP on
\if :{?crm_database}
\else
DO $$ BEGIN RAISE EXCEPTION 'Run scripts/regression/run.py on a disposable cluster'; END $$;
\endif
SELECT current_database() ~ '^stage5_[a-z0-9_]+$'
  AND current_database() = :'crm_database'
  AND current_user ~ '^crm_test_[a-z0-9_]+$'
  AND current_user = :'crm_role'
  AND host(inet_server_addr()) = '127.0.0.1'
  AND system_identifier::text = :'crm_system_id'
  AS disposable_database FROM pg_control_system() \gset
\if :disposable_database
\else
DO $$ BEGIN RAISE EXCEPTION 'Disposable PostgreSQL identity does not match'; END $$;
\endif

BEGIN;

CREATE FUNCTION pg_temp.expect_failure(statement text, expected_code text, test_name text)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE statement;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE = expected_code THEN
      RAISE NOTICE 'PASS %', test_name;
      RETURN;
    END IF;
    RAISE;
  END;
  RAISE EXCEPTION 'Expected % for %', expected_code, test_name;
END;
$$;

CREATE FUNCTION pg_temp.assert_ok(ok boolean, test_name text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF ok IS DISTINCT FROM true THEN RAISE EXCEPTION 'Failed %', test_name; END IF;
  RAISE NOTICE 'PASS %', test_name;
END;
$$;

INSERT INTO "Company" (id, name, "updatedAt") VALUES
  ('stage5-test-ca', 'Fixture A', now()), ('stage5-test-cb', 'Fixture B', now());
INSERT INTO "User" (id, email, "passwordHash", "firstName", "lastName") VALUES
  ('stage5-test-u1', 'stage5-u1@example.invalid', 'fixture', 'Alice', 'Fixture'),
  ('stage5-test-u2', 'stage5-u2@example.invalid', 'fixture', 'Bob', 'Fixture'),
  ('stage5-test-u3', 'stage5-u3@example.invalid', 'fixture', 'Carol', 'Fixture'),
  ('stage5-test-u4', 'stage5-u4@example.invalid', 'fixture', 'Dan', 'Fixture');
INSERT INTO "CompanyMember" (id, "companyId", "userId", role) VALUES
  ('stage5-test-m1', 'stage5-test-ca', 'stage5-test-u1', 'owner'),
  ('stage5-test-m2', 'stage5-test-ca', 'stage5-test-u2', 'seo_specialist'),
  ('stage5-test-m3', 'stage5-test-cb', 'stage5-test-u3', 'seo_specialist'),
  ('stage5-test-m4', 'stage5-test-ca', 'stage5-test-u4', 'contractor');
INSERT INTO "Client" (id, "companyId", name) VALUES
  ('stage5-test-client-a', 'stage5-test-ca', 'Client A'),
  ('stage5-test-client-b', 'stage5-test-cb', 'Client B');
INSERT INTO "ProjectType" (id, "companyId", name) VALUES
  ('stage5-test-pt1', 'stage5-test-ca', 'Type A'),
  ('stage5-test-pt2', 'stage5-test-ca', 'Type A2'),
  ('stage5-test-pt3', 'stage5-test-cb', 'Type B');
INSERT INTO "RoadmapTemplate" (id, "projectTypeId", name) VALUES
  ('stage5-test-template', 'stage5-test-pt1', 'Fixture');
INSERT INTO "Project" (id, "companyId", name, "clientId", "projectTypeId", "roadmapTemplateId") VALUES
  ('stage5-test-p1', 'stage5-test-ca', 'Project A1', 'stage5-test-client-a', 'stage5-test-pt1', 'stage5-test-template'),
  ('stage5-test-p2', 'stage5-test-ca', 'Project A2', NULL, NULL, NULL),
  ('stage5-test-p3', 'stage5-test-cb', 'Project B', 'stage5-test-client-b', 'stage5-test-pt3', NULL);
INSERT INTO "ProjectMember" (id, "projectId", "userId", "projectRole")
  VALUES ('stage5-test-pm1','stage5-test-p1','stage5-test-u1','PM');
INSERT INTO "ProjectRoadmapStage" (id,"projectId","roadmapTemplateId",title,"monthIndex","periodMonth") VALUES
  ('stage5-test-s1','stage5-test-p1','stage5-test-template','Stage A',1,DATE '2026-12-01'),
  ('stage5-test-s2','stage5-test-p2',NULL,'Stage A2',1,DATE '2026-12-01');
INSERT INTO "ProjectRoadmapItem" (id,"projectId","stageId",title)
  VALUES ('stage5-test-item','stage5-test-p1','stage5-test-s1','Own work');
INSERT INTO "ProjectMonthlyPlan" (id,"projectId",name,"monthIndex","periodMonth")
  VALUES ('stage5-test-plan','stage5-test-p1','Manual',1,DATE '2026-12-01'),
         ('stage5-test-plan-b','stage5-test-p2','Manual B',1,DATE '2026-12-01');
INSERT INTO "WorkflowCategory" (id,"companyId",name,color) VALUES
  ('stage5-test-workflow','stage5-test-ca','Process','#000000'),
  ('stage5-test-workflow2','stage5-test-ca','Process 2','#000000');
INSERT INTO "WorkflowStatus" (id,"categoryId",name)
  VALUES ('stage5-test-status','stage5-test-workflow','Work'),
         ('stage5-test-status2','stage5-test-workflow2','Work 2');
INSERT INTO "Task" (id,"projectId","creatorId","assigneeId",title,"updatedAt")
  VALUES ('stage5-test-task1','stage5-test-p1','stage5-test-u1','stage5-test-u2','One',now()),
         ('stage5-test-task2','stage5-test-p2','stage5-test-u1','stage5-test-u1','Other project',now()),
         ('stage5-test-task3','stage5-test-p1','stage5-test-u1',NULL,'Unassigned planned',now()),
         ('stage5-test-task4','stage5-test-p1','stage5-test-u1','stage5-test-u2','Same project',now());
INSERT INTO "TaskAssignee" (id,"taskId","userId",role)
  VALUES ('stage5-test-watch','stage5-test-task1','stage5-test-u2','WATCHER'),
         ('stage5-test-co','stage5-test-task1','stage5-test-u4','COLLABORATOR');
INSERT INTO "TaskComment" (id,"taskId","authorId",text)
  VALUES ('stage5-test-comment','stage5-test-task1','stage5-test-u2','Existing comment');
INSERT INTO "TaskTimeLog" (id,"taskId","userId",hours,"loggedAt")
  VALUES ('stage5-test-hours','stage5-test-task1','stage5-test-u2',2,now());
INSERT INTO "Report" (id,"projectId","companyId","periodMonth",month,title,status,"publicToken","updatedAt")
  VALUES ('stage5-test-report','stage5-test-p1','stage5-test-ca',DATE '2026-12-01','2026-12','Report','SENT','stage5-report-token',now());
INSERT INTO "ReportTask" (id,"reportId","taskId")
  VALUES ('stage5-test-rt','stage5-test-report','stage5-test-task1');
INSERT INTO "ClientBrief" (id,"clientId","publicToken") VALUES
  ('stage5-test-brief1','stage5-test-client-a','stage5-brief-a'),
  ('stage5-test-brief2','stage5-test-client-b','stage5-brief-b');
INSERT INTO "ClientBriefQuestion" (id,"briefId",question,"fieldType") VALUES
  ('stage5-test-question','stage5-test-brief1','Question','TEXT');
INSERT INTO "BriefAnswer" (id,"briefId","clientQuestionId","answerText")
  VALUES ('stage5-test-answer','stage5-test-brief1','stage5-test-question','Fixture answer');
INSERT INTO "ClientContact" (id,"clientId",name,"isPrimary") VALUES
  ('stage5-test-contact1','stage5-test-client-a','Primary',true),
  ('stage5-test-contact2','stage5-test-client-a','Secondary',false);
INSERT INTO "ProjectSource" (id,"projectId","updatedAt")
  VALUES ('stage5-test-source','stage5-test-p1',now());

SET CONSTRAINTS ALL IMMEDIATE;
SELECT pg_temp.assert_ok((SELECT "companyId" = 'stage5-test-ca' FROM "ProjectMember" WHERE id = 'stage5-test-pm1'), 'derive project membership scope');
SELECT pg_temp.assert_ok((SELECT "companyId" = 'stage5-test-ca' AND "reporterId" = 'stage5-test-u1'
  FROM "Task" WHERE id = 'stage5-test-task1'), 'derive task tenant and reporter');
SELECT pg_temp.assert_ok((SELECT "projectId" = 'stage5-test-p1' FROM "ReportTask" WHERE id = 'stage5-test-rt'), 'derive report link scope');
SELECT pg_temp.expect_failure($q$ UPDATE "Project" SET "clientId" = 'stage5-test-client-b' WHERE id = 'stage5-test-p1' $q$, '23503', 'client from another company rejected');
SELECT pg_temp.expect_failure($q$ UPDATE "Project" SET "projectTypeId" = 'stage5-test-pt2' WHERE id = 'stage5-test-p1' $q$, '23503', 'template from another project type rejected');
SELECT pg_temp.expect_failure($q$ UPDATE "ProjectMember" SET "userId" = 'stage5-test-u3' WHERE id = 'stage5-test-pm1' $q$, '23503', 'project member without company membership rejected');
SELECT pg_temp.expect_failure($q$ UPDATE "Report" SET "companyId" = 'stage5-test-cb' WHERE id = 'stage5-test-report' $q$, '23503', 'report tenant must equal project tenant');
SELECT pg_temp.expect_failure($q$ INSERT INTO "ReportTask" (id,"reportId","taskId") VALUES ('stage5-test-invalid','stage5-test-report','stage5-test-task2') $q$, '23503', 'task link belongs to report project');
SELECT pg_temp.expect_failure($q$ INSERT INTO "ClientApproval" (id,"companyId","projectId","taskId",title,"updatedAt")
  VALUES ('stage5-test-invalid','stage5-test-ca','stage5-test-p1','stage5-test-task2','bad scope',now()) $q$, '23503', 'approval task must belong to project');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "roadmapStageId" = 'stage5-test-s2' WHERE id = 'stage5-test-task1' $q$, '23503', 'task stage from another project rejected');
SELECT pg_temp.expect_failure($q$ UPDATE "ProjectRoadmapItem" SET "stageId" = 'stage5-test-s2' WHERE id = 'stage5-test-item' $q$, '23503', 'roadmap item stage must share project');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "monthlyPlanId" = 'stage5-test-plan-b' WHERE id = 'stage5-test-task1' $q$, '23503', 'task plan from another project rejected');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "monthlyPlanId" = 'stage5-test-plan', "planMonth" = '2027-01' WHERE id = 'stage5-test-task1' $q$, '23514', 'task month must match the linked plan');
UPDATE "Task" SET "monthlyPlanId" = 'stage5-test-plan', "planMonth" = '2026-12' WHERE id = 'stage5-test-task1';
UPDATE "Task" SET "deadline" = TIMESTAMP '2027-01-20' WHERE id = 'stage5-test-task1';
SELECT pg_temp.assert_ok((SELECT "monthlyPlanId" = 'stage5-test-plan' AND "planMonth" = '2026-12'
  AND "deadline" = TIMESTAMP '2027-01-20' FROM "Task" WHERE id = 'stage5-test-task1'), 'deadline change preserves plan membership');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "planMonth" = '2027-01' WHERE id = 'stage5-test-task1' $q$, '23514', 'linked task month is immutable');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "monthlyPlanId" = NULL WHERE id = 'stage5-test-task1' $q$, '23514', 'linked task cannot be detached');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "createdAt" = TIMESTAMP '2027-01-01' WHERE id = 'stage5-test-task1' $q$, '23514', 'original task creation date is immutable');
SELECT pg_temp.expect_failure($q$ UPDATE "ProjectMonthlyPlan" SET "periodMonth" = DATE '2027-01-01' WHERE id = 'stage5-test-plan' $q$, '23514', 'plan with tasks cannot move to another month');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "categoryId" = 'stage5-test-workflow', "workflowStatusId" = 'stage5-test-status2' WHERE id = 'stage5-test-task1' $q$, '23503', 'workflow status must belong to category');
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "parentTaskId" = 'stage5-test-task2' WHERE id = 'stage5-test-task1' $q$, '23503', 'parent from another project rejected');
UPDATE "Task" SET "parentTaskId" = 'stage5-test-task4' WHERE id = 'stage5-test-task1';
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "parentTaskId" = 'stage5-test-task1' WHERE id = 'stage5-test-task4' $q$, '23514', 'parent cycle rejected');
UPDATE "Task" SET "lifecycleStatus" = 'IN_PROGRESS' WHERE id = 'stage5-test-task3';
SELECT pg_temp.assert_ok((SELECT "lifecycleStatus" = 'IN_PROGRESS' FROM "Task" WHERE id = 'stage5-test-task3'), 'status is independent of assignment');
UPDATE "Task" SET "lifecycleStatus" = 'PLANNED' WHERE id = 'stage5-test-task3';
SELECT pg_temp.expect_failure($q$ UPDATE "Task" SET "reporterId" = 'stage5-test-u4' WHERE id = 'stage5-test-task1' $q$, '23514', 'external reporter rejected');
SELECT pg_temp.expect_failure($q$ INSERT INTO "TaskAssignee" (id,"taskId","userId") VALUES ('stage5-test-invalid','stage5-test-task1','stage5-test-u2') $q$, '23514', 'primary assignee cannot duplicate collaborator');
SELECT pg_temp.expect_failure($q$ INSERT INTO "TaskAssignee" (id,"taskId","userId",role)
  VALUES ('stage5-test-invalid','stage5-test-task1','stage5-test-u2','WATCHER') $q$, '23505', 'duplicate watcher role rejected');
SELECT pg_temp.expect_failure($q$ INSERT INTO "TaskAssignee" (id,"taskId","userId",role)
  VALUES ('stage5-test-invalid','stage5-test-task1','stage5-test-u3','WATCHER') $q$, '23503', 'cross-company task participant rejected');
SELECT pg_temp.expect_failure($q$ INSERT INTO "BriefAnswer" (id,"briefId","clientQuestionId")
  VALUES ('stage5-test-invalid','stage5-test-brief2','stage5-test-question') $q$, '23503', 'brief question cannot belong to another brief');
SELECT pg_temp.expect_failure($q$ INSERT INTO "BriefAnswer" (id,"briefId","clientQuestionId")
  VALUES ('stage5-test-invalid','stage5-test-brief1','stage5-test-question') $q$, '23505', 'working question has one answer per brief');
UPDATE "ClientBrief" SET status = 'COMPLETED', "completedAt" = now() WHERE id = 'stage5-test-brief1';
SELECT pg_temp.expect_failure($q$ DELETE FROM "BriefAnswer" WHERE id = 'stage5-test-answer' $q$,
  '23503', 'answers of a completed brief cannot be deleted');
SELECT pg_temp.expect_failure($q$ UPDATE "BriefAnswer" SET "answerText" = 'replacement' WHERE id = 'stage5-test-answer' $q$,
  '23503', 'answers of a completed brief cannot be replaced');
SELECT pg_temp.expect_failure($q$ DELETE FROM "ClientBriefQuestion" WHERE id = 'stage5-test-question' $q$,
  '23503', 'deleting a question cannot erase a completed answer');
SELECT pg_temp.expect_failure($q$ UPDATE "ClientContact" SET "isPrimary" = true WHERE id = 'stage5-test-contact2' $q$, '23505', 'second primary contact rejected');
SELECT pg_temp.expect_failure($q$ UPDATE "ClientContact" SET "isPrimary" = false WHERE id = 'stage5-test-contact1' $q$, '23514', 'missing primary contact rejected');
SET CONSTRAINTS "ClientContact_require_primary" DEFERRED;
UPDATE "ClientContact" SET "isPrimary" = false WHERE id = 'stage5-test-contact1';
UPDATE "ClientContact" SET "isPrimary" = true WHERE id = 'stage5-test-contact2';
SET CONSTRAINTS "ClientContact_require_primary" IMMEDIATE;
SELECT pg_temp.assert_ok((SELECT "isPrimary" FROM "ClientContact" WHERE id = 'stage5-test-contact2'), 'atomic primary contact replacement');
SELECT pg_temp.expect_failure($q$ INSERT INTO "ProjectMonthlyPlan" (id,"projectId",name,"monthIndex","periodMonth")
  VALUES ('stage5-test-invalid','stage5-test-p1','Second',1,DATE '2026-12-01') $q$, '23505', 'second active plan rejected');
UPDATE "ProjectMonthlyPlan" SET "archivedAt" = now() WHERE id = 'stage5-test-plan';
INSERT INTO "ProjectMonthlyPlan" (id,"projectId",name,"monthIndex","periodMonth")
  VALUES ('stage5-test-plan2','stage5-test-p1','Replacement',1,DATE '2026-12-01');
SELECT pg_temp.assert_ok((SELECT count(*) = 2 FROM "ProjectMonthlyPlan" WHERE "projectId" = 'stage5-test-p1'), 'archived plan survives replacement');
SET CONSTRAINTS ALL DEFERRED;
DELETE FROM "RoadmapTemplate" WHERE id = 'stage5-test-template';
SET CONSTRAINTS ALL IMMEDIATE;
SELECT pg_temp.assert_ok((SELECT "roadmapTemplateId" IS NULL FROM "Project" WHERE id = 'stage5-test-p1')
  AND (SELECT "roadmapTemplateId" = 'stage5-test-template' FROM "ProjectRoadmapStage" WHERE id = 'stage5-test-s1'),
  'template deletion preserves working stage and provenance');

SELECT set_config('crm.task_actor_id', 'stage5-test-u1', true);
UPDATE "Task" SET "assigneeId" = 'stage5-test-u1' WHERE id = 'stage5-test-task1';
DELETE FROM "TaskAssignee" WHERE id = 'stage5-test-watch';
UPDATE "CompanyMember" SET "isActive" = false WHERE id = 'stage5-test-m2';
SELECT pg_temp.assert_ok(EXISTS(SELECT FROM "TaskParticipantHistory" WHERE "taskId" = 'stage5-test-task1' AND role = 'ASSIGNEE'
  AND "previousUserId" = 'stage5-test-u2' AND "nextUserId" = 'stage5-test-u1' AND "actorId" = 'stage5-test-u1')
  AND EXISTS(SELECT FROM "TaskParticipantHistory" WHERE "taskId" = 'stage5-test-task1' AND role = 'WATCHER'
    AND "previousUserId" = 'stage5-test-u2' AND "nextUserId" IS NULL)
  AND (SELECT "userId" = 'stage5-test-u2' FROM "TaskTimeLog" WHERE id = 'stage5-test-hours')
  AND (SELECT "authorId" = 'stage5-test-u2' FROM "TaskComment" WHERE id = 'stage5-test-comment'),
  'assignment, removal and deactivation retain actor, hours and comments');
SELECT pg_temp.expect_failure($q$ DELETE FROM "User" WHERE id = 'stage5-test-u2' $q$, '23503', 'author cannot be physically removed through cascade');
SELECT pg_temp.expect_failure($q$ DELETE FROM "Task" WHERE id = 'stage5-test-task1' $q$, '23503', 'working task history protected');
SELECT pg_temp.expect_failure($q$ DELETE FROM "Company" WHERE id = 'stage5-test-ca' $q$, '23503', 'company physical delete blocked');
SELECT pg_temp.expect_failure($q$ DELETE FROM "Report" WHERE id = 'stage5-test-report' $q$, '23503', 'sent legacy report retained');

INSERT INTO "ProjectMetricPlan" (id,"projectId","periodMonth","targetTraffic")
  VALUES ('stage5-test-metric-p','stage5-test-p1',DATE '2026-12-01',0);
INSERT INTO "ProjectMetricFact" (id,"projectId","periodMonth","factTraffic","isManualInput","sourceRef","observedAt")
  VALUES ('stage5-test-metric-f','stage5-test-p1',DATE '2026-12-01',32,false,'external-key',now());
UPDATE "ProjectMetricFact" SET "factTraffic" = 0, "isManualInput" = true, "sourceRef" = NULL
  WHERE id = 'stage5-test-metric-f';
SELECT pg_temp.assert_ok((SELECT "actualTraffic" = 0 AND "plannedTraffic" = 0 AND "actualLeads" IS NULL
  FROM "ProjectMonthlyMetric" WHERE "projectId" = 'stage5-test-p1' AND month = '2026-12')
  AND EXISTS (SELECT FROM "ProjectMetricRevision" WHERE "sourceRowId" = 'stage5-test-metric-f'
    AND "values"->>'sourceRef' = 'external-key' AND ("values"->>'factTraffic')::int = 32),
  'canonical Plan/Fact preserves zero, absent and prior automatic values');
SELECT pg_temp.expect_failure($q$ UPDATE "ProjectMonthlyMetric" SET "actualTraffic" = 50 WHERE "projectId" = 'stage5-test-p1' $q$,
  '23514', 'projection rejects direct writes');
SELECT pg_temp.expect_failure($q$ UPDATE "ProjectMetricPlan" SET "periodMonth" = DATE '2026-12-02' WHERE "projectId" = 'stage5-test-p1' $q$,
  '23514', 'period key immutable and month aligned');
SELECT pg_temp.assert_ok((SELECT "goalIds" = ARRAY[]::text[] FROM "ProjectSource" WHERE id = 'stage5-test-source'), 'unset goal list is empty');
SELECT pg_temp.expect_failure($q$ UPDATE "ProjectSource" SET "goalIds" = NULL WHERE id = 'stage5-test-source' $q$, '23502', 'NULL goal list rejected');

INSERT INTO "ReportPublication" ("reportId", version, content)
  VALUES ('stage5-test-report',1,'{"title":"Original"}') RETURNING id AS pub_id \gset
INSERT INTO "ReportDeliveryAttempt" ("publicationId",recipient,channel)
  VALUES (:'pub_id','report@example.invalid','PDF');
UPDATE "Report" SET title = 'Next draft content' WHERE id = 'stage5-test-report';
SELECT pg_temp.assert_ok((SELECT content->>'title' = 'Original' FROM "ReportPublication" WHERE id = :'pub_id'),
  'publication is independent of working report');
SELECT pg_temp.expect_failure(format('UPDATE "ReportPublication" SET content = %L WHERE id = %L', '{}', :'pub_id'),
  '23503', 'publication payload immutable');
SELECT pg_temp.expect_failure(format('UPDATE "ReportDeliveryAttempt" SET recipient = %L WHERE "publicationId" = %L', 'new@example.invalid', :'pub_id'),
  '23514', 'delivery preserves actual recipient');

INSERT INTO "PricingPlan" (code) VALUES ('stage5-test-package') RETURNING id AS pricing_id \gset
INSERT INTO "PricingPlanVersion" ("planId",version,"maxActiveStaff","maxActiveProjects","trialDays")
  VALUES (:'pricing_id',1,5,9,14) RETURNING id AS version_id \gset
INSERT INTO "Entitlement" (code) VALUES ('stage5-AI') RETURNING id AS entitlement_id \gset
INSERT INTO "PlanVersionEntitlement" ("planVersionId","entitlementId") VALUES (:'version_id',:'entitlement_id');
INSERT INTO "Subscription" (id,"companyId","pricingPlanVersionId","expiresAt","updatedAt")
  VALUES ('stage5-test-sub','stage5-test-ca',:'version_id',now() + INTERVAL '14 days',now());
UPDATE "Subscription" SET "maxMembers" = 7 WHERE id = 'stage5-test-sub';
SELECT pg_temp.assert_ok((SELECT count(*) = 2 FROM "SubscriptionPeriod" WHERE "subscriptionId" = 'stage5-test-sub')
  AND EXISTS (SELECT FROM "SubscriptionPeriod" WHERE "subscriptionId" = 'stage5-test-sub'
    AND "maxMembers" = 5 AND entitlements = '["stage5-AI"]' AND NOT "autoRenew"),
  'subscription snapshots previous terms and actual entitlements with opt-in renewal default');
SELECT pg_temp.expect_failure(format('DELETE FROM "PlanVersionEntitlement" WHERE "planVersionId" = %L', :'version_id'),
  '23514', 'entitlements of a used version are frozen');

INSERT INTO "CalendarEvent" ("companyId", "projectId", title, kind, "startsAt", "durationMin")
  VALUES ('stage5-test-ca', 'stage5-test-p1', 'Meeting', 'MEETING', now(), 20) RETURNING id AS event_id \gset
INSERT INTO "CalendarParticipant" ("companyId","eventId","userId") VALUES ('stage5-test-ca',:'event_id','stage5-test-u1');
SELECT pg_temp.expect_failure(format('INSERT INTO "CalendarParticipant" ("companyId","eventId","userId") VALUES (%L,%L,%L)', 'stage5-test-ca', :'event_id', 'stage5-test-u3'),
  '23503', 'calendar membership scope');
INSERT INTO "IntegrationConnection" ("companyId",provider,"accountKey") VALUES
  ('stage5-test-ca','YANDEX_METRIKA','first') RETURNING id AS conn_id \gset
INSERT INTO "IntegrationConnection" ("companyId",provider,"accountKey") VALUES ('stage5-test-ca','YANDEX_METRIKA','second');
INSERT INTO "ProjectIntegrationResource" ("companyId","projectId","connectionId","resourceKey")
  VALUES ('stage5-test-ca','stage5-test-p1',:'conn_id','counter-1') RETURNING id AS resource_id \gset
SELECT pg_temp.expect_failure(format('INSERT INTO "ProjectIntegrationResource" ("companyId","projectId","connectionId","resourceKey") VALUES (%L,%L,%L,%L)', 'stage5-test-cb','stage5-test-p3',:'conn_id','counter-1'),
  '23503', 'integration connection and resource must share tenant');
INSERT INTO "IntegrationSyncRun" ("resourceId","operationKey") VALUES (:'resource_id','run-once');
SELECT pg_temp.expect_failure(format('INSERT INTO "IntegrationSyncRun" ("resourceId","operationKey") VALUES (%L,%L)', :'resource_id','run-once'),
  '23505', 'repeat sync operation cannot create a duplicate');
SELECT pg_temp.expect_failure($q$ INSERT INTO "AnalysisRun" ("companyId","projectId",kind)
  VALUES ('stage5-test-cb','stage5-test-p1','SEO_PERFORMANCE') $q$, '23503', 'analysis project belongs to its tenant');

ROLLBACK;
