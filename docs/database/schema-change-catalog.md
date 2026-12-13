# Изменения физической схемы этапа 5

Физические изменения после исходных 19 миграций перечислены в [каталоге этапа 6](../auth/implementation.md#физические-изменения-и-перенос).

Сравнение `pg_catalog` PostgreSQL 17.12 исходной копии и восстановленной БД после 19 миграций. Указаны изменившиеся определения. Поля и ключи исходных таблиц перечислены в [исходном каталоге](current-schema-catalog.md). Поведение и результаты проверок собраны в [отчёте](verification-report.md).

## Колонки

Для каждой колонки указаны физический тип, nullable и серверный default, если он задан.

### `AnalysisRecommendation`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `runId` — `uuid` NOT NULL.
- `title` — `text` NOT NULL.
- `details` — `jsonb` NULL.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `AnalysisRun`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `companyId` — `text` NOT NULL.
- `projectId` — `text` NOT NULL.
- `kind` — `"AnalysisKind"` NOT NULL.
- `status` — `"AnalysisStatus"` NOT NULL · default `'QUEUED'::"AnalysisStatus"`.
- `queuedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.
- `completedAt` — `timestamp(3) without time zone` NULL.
- `result` — `jsonb` NULL.

### `BriefDeliveryAttempt`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `briefId` — `text` NOT NULL.
- `recipient` — `text` NOT NULL.
- `status` — `"DeliveryStatus"` NOT NULL · default `'QUEUED'::"DeliveryStatus"`.
- `actorId` — `text` NULL.
- `queuedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.
- `resolvedAt` — `timestamp(3) without time zone` NULL.
- `failureCode` — `text` NULL.

### `CalendarEvent`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `companyId` — `text` NOT NULL.
- `projectId` — `text` NULL.
- `clientId` — `text` NULL.
- `title` — `text` NOT NULL.
- `description` — `text` NULL.
- `kind` — `"CalendarEventKind"` NOT NULL.
- `startsAt` — `timestamp(3) with time zone` NOT NULL.
- `durationMin` — `integer` NOT NULL.
- `remindAt` — `timestamp(3) with time zone` NULL.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `CalendarParticipant`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `companyId` — `text` NOT NULL.
- `eventId` — `uuid` NOT NULL.
- `userId` — `text` NOT NULL.

### `Client`

- `archivedAt` — `timestamp(3) without time zone` NULL.
- `trashedAt` — `timestamp(3) without time zone` NULL.

### `ClientBrief`

- `archivedAt` — `timestamp(3) without time zone` NULL.

### `Company`

- `archivedAt` — `timestamp(3) without time zone` NULL.

### `Entitlement`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `code` — `text` NOT NULL.
- `description` — `text` NULL.

### `IntegrationConnection`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `companyId` — `text` NOT NULL.
- `provider` — `"IntegrationProvider"` NOT NULL.
- `accountKey` — `text` NOT NULL.
- `displayName` — `text` NULL.
- `secretRef` — `text` NULL.
- `status` — `"IntegrationStatus"` NOT NULL · default `'DISCONNECTED'::"IntegrationStatus"`.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `IntegrationSyncRun`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `resourceId` — `uuid` NOT NULL.
- `operationKey` — `text` NOT NULL.
- `status` — `"IntegrationRunStatus"` NOT NULL · default `'QUEUED'::"IntegrationRunStatus"`.
- `queuedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.
- `startedAt` — `timestamp(3) without time zone` NULL.
- `finishedAt` — `timestamp(3) without time zone` NULL.
- `failureCode` — `text` NULL.

### `PlanVersionEntitlement`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `planVersionId` — `uuid` NOT NULL.
- `entitlementId` — `uuid` NOT NULL.

### `PricingPlan`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `code` — `text` NOT NULL.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `PricingPlanVersion`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `planId` — `uuid` NOT NULL.
- `version` — `integer` NOT NULL.
- `maxActiveProjects` — `integer` NULL.
- `maxActiveStaff` — `integer` NULL.
- `trialDays` — `integer` NULL.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `Project`

- `archivedAt` — `timestamp(3) without time zone` NULL.
- `trashedAt` — `timestamp(3) without time zone` NULL.

### `ProjectIntegrationResource`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `companyId` — `text` NOT NULL.
- `projectId` — `text` NOT NULL.
- `connectionId` — `uuid` NOT NULL.
- `resourceKey` — `text` NOT NULL.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `ProjectMember`

- `companyId` — `text` NOT NULL · default `''::text`.

### `ProjectMetricFact`

- `factTraffic` — `integer` NULL (ранее `integer` NOT NULL · default `0`).
- `factLeads` — `integer` NULL (ранее `integer` NOT NULL · default `0`).
- `factTop10` — `numeric(5,2)` NULL (ранее `numeric(5,2)` NOT NULL · default `0`).
- `observedAt` — `timestamp(3) without time zone` NULL.
- `sourceRef` — `text` NULL.

### `ProjectMetricPlan`

- `targetTraffic` — `integer` NULL (ранее `integer` NOT NULL · default `0`).
- `targetLeads` — `integer` NULL (ранее `integer` NOT NULL · default `0`).
- `targetTop10` — `numeric(5,2)` NULL (ранее `numeric(5,2)` NOT NULL · default `0`).

### `ProjectMetricRevision`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `projectId` — `text` NOT NULL.
- `periodMonth` — `date` NOT NULL.
- `kind` — `"MetricRevisionKind"` NOT NULL.
- `sourceRowId` — `text` NOT NULL.
- `values` — `jsonb` NOT NULL.
- `recordedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `ProjectMonthlyPlan`

- `archivedAt` — `timestamp(3) without time zone` NULL.
- `trashedAt` — `timestamp(3) without time zone` NULL.

### `ProjectRoadmap`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `projectId` — `text` NOT NULL.
- `sourceTemplateId` — `text` NULL.
- `archivedAt` — `timestamp(3) without time zone` NULL.
- `trashedAt` — `timestamp(3) without time zone` NULL.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `ProjectRoadmapItem`

- `archivedAt` — `timestamp(3) without time zone` NULL.
- `trashedAt` — `timestamp(3) without time zone` NULL.

### `ProjectRoadmapStage`

- `archivedAt` — `timestamp(3) without time zone` NULL.
- `roadmapId` — `uuid` NULL.
- `trashedAt` — `timestamp(3) without time zone` NULL.

### `ProjectSource`

- `goalIds` — `text[]` NOT NULL · default `ARRAY[]::text[]` (ранее `text[]` NULL).

### `Report`

- `archivedAt` — `timestamp(3) without time zone` NULL.

### `ReportDeliveryAttempt`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `publicationId` — `uuid` NOT NULL.
- `recipient` — `text` NOT NULL.
- `channel` — `"ReportDeliveryChannel"` NOT NULL.
- `status` — `"DeliveryStatus"` NOT NULL · default `'QUEUED'::"DeliveryStatus"`.
- `actorId` — `text` NULL.
- `queuedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.
- `resolvedAt` — `timestamp(3) without time zone` NULL.
- `failureCode` — `text` NULL.

### `ReportPublication`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `reportId` — `text` NOT NULL.
- `version` — `integer` NOT NULL.
- `content` — `jsonb` NOT NULL.
- `pdfRef` — `text` NULL.
- `publishedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.
- `publisherId` — `text` NULL.

### `ReportPublicationLink`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `publicationId` — `uuid` NOT NULL.
- `tokenDigest` — `text` NOT NULL.
- `expiresAt` — `timestamp(3) without time zone` NULL.
- `revokedAt` — `timestamp(3) without time zone` NULL.
- `createdAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `ReportTask`

- `projectId` — `text` NOT NULL · default `''::text`.

### `Subscription`

- `autoRenew` — `boolean` NOT NULL · default `false` (ранее `boolean` NOT NULL · default `true`).
- `pricingPlanVersionId` — `uuid` NULL.

### `SubscriptionPeriod`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `subscriptionId` — `text` NOT NULL.
- `planVersionId` — `uuid` NULL.
- `legacyPlan` — `"PlanTier"` NOT NULL.
- `status` — `"SubscriptionStatus"` NOT NULL.
- `maxProjects` — `integer` NOT NULL.
- `maxMembers` — `integer` NOT NULL.
- `startsAt` — `timestamp(3) without time zone` NOT NULL.
- `expiresAt` — `timestamp(3) without time zone` NOT NULL.
- `autoRenew` — `boolean` NOT NULL.
- `entitlements` — `jsonb` NULL.
- `recordedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `Task`

- `archivedAt` — `timestamp(3) without time zone` NULL.
- `companyId` — `text` NOT NULL · default `''::text`.
- `reporterId` — `text` NOT NULL · default `''::text`.
- `trashedAt` — `timestamp(3) without time zone` NULL.

### `TaskAssignee`

- `companyId` — `text` NOT NULL · default `''::text`.
- `role` — `"TaskParticipantRole"` NOT NULL · default `'COLLABORATOR'::"TaskParticipantRole"`.

### `TaskParticipantHistory`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `taskId` — `text` NOT NULL.
- `role` — `"TaskParticipantRole"` NOT NULL.
- `actorId` — `text` NULL.
- `previousUserId` — `text` NULL.
- `nextUserId` — `text` NULL.
- `origin` — `"TaskParticipantChangeOrigin"` NOT NULL · default `'LIVE'::"TaskParticipantChangeOrigin"`.
- `recordedAt` — `timestamp(3) without time zone` NOT NULL · default `CURRENT_TIMESTAMP`.

### `UserWorkspacePreference`

- `id` — `uuid` NOT NULL · default `gen_random_uuid()`.
- `companyId` — `text` NOT NULL.
- `userId` — `text` NOT NULL.
- `screen` — `text` NOT NULL.
- `settings` — `jsonb` NOT NULL · default `'{}'::jsonb`.
- `updatedAt` — `timestamp(3) without time zone` NOT NULL.

## Ограничения

Составные FK указывают поля ссылки и цели в порядке соответствия. Если правило `NO ACTION` отсутствует в определении PostgreSQL, оно действует по умолчанию.

- `ActivityLog.ActivityLog_actorId_fkey` — `FOREIGN KEY ("actorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("actorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `ActivityLog.ActivityLog_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `AnalysisRecommendation.AnalysisRecommendation_pkey` — `PRIMARY KEY (id)`.
- `AnalysisRecommendation.AnalysisRecommendation_runId_fkey` — `FOREIGN KEY ("runId") REFERENCES "AnalysisRun"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `AnalysisRun.AnalysisRun_companyId_projectId_fkey` — `FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", id) ON DELETE RESTRICT`.
- `AnalysisRun.AnalysisRun_pkey` — `PRIMARY KEY (id)`.
- `BriefAnswer.BriefAnswerScopedQuestion_fk` — `FOREIGN KEY ("briefId", "clientQuestionId") REFERENCES "ClientBriefQuestion"("briefId", id)`.
- `BriefDeliveryAttempt.BriefDeliveryAttempt_briefId_fkey` — `FOREIGN KEY ("briefId") REFERENCES "ClientBrief"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `BriefDeliveryAttempt.BriefDeliveryAttempt_pkey` — `PRIMARY KEY (id)`.
- `BriefDeliveryAttempt.BriefDeliveryAttempt_recipient_check` — `CHECK (length(btrim(recipient)) > 0 AND ("resolvedAt" IS NULL OR "resolvedAt" >= "queuedAt"))`.
- `CalendarEvent.CalendarEvent_companyId_clientId_fkey` — `FOREIGN KEY ("companyId", "clientId") REFERENCES "Client"("companyId", id) ON DELETE RESTRICT`.
- `CalendarEvent.CalendarEvent_companyId_fkey` — `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `CalendarEvent.CalendarEvent_companyId_projectId_fkey` — `FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", id) ON DELETE RESTRICT`.
- `CalendarEvent.CalendarEvent_duration_and_scope_check` — `CHECK ("durationMin" > 0 AND num_nonnulls("projectId", "clientId") <= 1 AND ("remindAt" IS NULL OR "remindAt" <= "startsAt"))`.
- `CalendarEvent.CalendarEvent_pkey` — `PRIMARY KEY (id)`.
- `CalendarParticipant.CalendarParticipant_companyId_eventId_fkey` — `FOREIGN KEY ("companyId", "eventId") REFERENCES "CalendarEvent"("companyId", id) ON DELETE CASCADE`.
- `CalendarParticipant.CalendarParticipant_companyId_userId_fkey` — `FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId") ON DELETE RESTRICT`.
- `CalendarParticipant.CalendarParticipant_pkey` — `PRIMARY KEY (id)`.
- `ClientApproval.ClientApprovalCompanyProject_fk` — `FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", id)`.
- `ClientApproval.ClientApprovalProjectTask_fk` — `FOREIGN KEY ("projectId", "taskId") REFERENCES "Task"("projectId", id) DEFERRABLE INITIALLY DEFERRED`.
- `ClientBrief.ClientBrief_clientId_fkey` — `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ClientComment.ClientComment_authorId_fkey` — `FOREIGN KEY ("authorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("authorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `ClientComment.ClientComment_clientId_fkey` — `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ClientDocument.ClientDocument_clientId_fkey` — `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ClientDocument.ClientDocument_uploadedById_fkey` — `FOREIGN KEY ("uploadedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("uploadedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `Entitlement.Entitlement_pkey` — `PRIMARY KEY (id)`.
- `IntegrationConnection.IntegrationConnection_companyId_fkey` — `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `IntegrationConnection.IntegrationConnection_pkey` — `PRIMARY KEY (id)`.
- `IntegrationSyncRun.IntegrationSyncRun_pkey` — `PRIMARY KEY (id)`.
- `IntegrationSyncRun.IntegrationSyncRun_resourceId_fkey` — `FOREIGN KEY ("resourceId") REFERENCES "ProjectIntegrationResource"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `Invoice.Invoice_subscriptionId_fkey` — `FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `PlanVersionEntitlement.PlanVersionEntitlement_entitlementId_fkey` — `FOREIGN KEY ("entitlementId") REFERENCES "Entitlement"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `PlanVersionEntitlement.PlanVersionEntitlement_pkey` — `PRIMARY KEY (id)`.
- `PlanVersionEntitlement.PlanVersionEntitlement_planVersionId_fkey` — `FOREIGN KEY ("planVersionId") REFERENCES "PricingPlanVersion"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `PricingPlan.PricingPlan_pkey` — `PRIMARY KEY (id)`.
- `PricingPlanVersion.PricingPlanVersion_conditions_check` — `CHECK (version > 0 AND ("maxActiveProjects" IS NULL OR "maxActiveProjects" >= 0) AND ("maxActiveStaff" IS NULL OR "maxActiveStaff" >= 0) AND ("trialDays" IS NULL OR "trialDays" > 0))`.
- `PricingPlanVersion.PricingPlanVersion_pkey` — `PRIMARY KEY (id)`.
- `PricingPlanVersion.PricingPlanVersion_planId_fkey` — `FOREIGN KEY ("planId") REFERENCES "PricingPlan"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `Project.ProjectScopedClient_fk` — `FOREIGN KEY ("companyId", "clientId") REFERENCES "Client"("companyId", id) DEFERRABLE INITIALLY DEFERRED`.
- `Project.ProjectScopedTemplate_fk` — `FOREIGN KEY ("projectTypeId", "roadmapTemplateId") REFERENCES "RoadmapTemplate"("projectTypeId", id) DEFERRABLE INITIALLY DEFERRED`.
- `Project.ProjectScopedType_fk` — `FOREIGN KEY ("companyId", "projectTypeId") REFERENCES "ProjectType"("companyId", id) DEFERRABLE INITIALLY DEFERRED`.
- `ProjectIntegrationResource.ProjectIntegrationResource_companyId_connectionId_fkey` — `FOREIGN KEY ("companyId", "connectionId") REFERENCES "IntegrationConnection"("companyId", id) ON DELETE RESTRICT`.
- `ProjectIntegrationResource.ProjectIntegrationResource_companyId_projectId_fkey` — `FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", id) ON DELETE RESTRICT`.
- `ProjectIntegrationResource.ProjectIntegrationResource_pkey` — `PRIMARY KEY (id)`.
- `ProjectMember.ProjectMemberCompanyProject_fk` — `FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", id)`.
- `ProjectMember.ProjectMemberMembership_fk` — `FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId")`.
- `ProjectMetricFact.ProjectMetricFact_period_check` — `CHECK (EXTRACT(day FROM "periodMonth") = 1::numeric AND EXTRACT(year FROM "periodMonth") >= 1::numeric AND EXTRACT(year FROM "periodMonth") <= 9999::numeric)`.
- `ProjectMetricPlan.ProjectMetricPlan_period_check` — `CHECK (EXTRACT(day FROM "periodMonth") = 1::numeric AND EXTRACT(year FROM "periodMonth") >= 1::numeric AND EXTRACT(year FROM "periodMonth") <= 9999::numeric)`.
- `ProjectMetricRevision.ProjectMetricRevision_pkey` — `PRIMARY KEY (id)`.
- `ProjectMetricRevision.ProjectMetricRevision_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `ProjectMonthlyMetric.ProjectMonthlyMetric_period_check` — `CHECK (month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text AND "left"(month, 4) <> '0000'::text)`.
- `ProjectMonthlyPlan.ProjectMonthlyPlan_period_check` — `CHECK (EXTRACT(day FROM "periodMonth") = 1::numeric AND EXTRACT(year FROM "periodMonth") >= 1::numeric AND EXTRACT(year FROM "periodMonth") <= 9999::numeric)`.
- `ProjectMonthlyPlan.ProjectMonthlyPlan_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ProjectRoadmap.ProjectRoadmap_pkey` — `PRIMARY KEY (id)`.
- `ProjectRoadmap.ProjectRoadmap_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `ProjectRoadmapItem.ProjectRoadmapItemProjectStage_fk` — `FOREIGN KEY ("projectId", "stageId") REFERENCES "ProjectRoadmapStage"("projectId", id)`.
- `ProjectRoadmapItem.ProjectRoadmapItem_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ProjectRoadmapItem.ProjectRoadmapItem_stageId_fkey` — `FOREIGN KEY ("stageId") REFERENCES "ProjectRoadmapStage"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("stageId") REFERENCES "ProjectRoadmapStage"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ProjectRoadmapStage.ProjectRoadmapStage_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ProjectRoadmapStage.ProjectRoadmapStage_projectId_roadmapId_fkey` — `FOREIGN KEY ("projectId", "roadmapId") REFERENCES "ProjectRoadmap"("projectId", id) ON DELETE RESTRICT`.
- `Report.ReportCompanyProject_fk` — `FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", id)`.
- `Report.Report_period_check` — `CHECK (EXTRACT(day FROM "periodMonth") = 1::numeric AND EXTRACT(year FROM "periodMonth") >= 1::numeric AND EXTRACT(year FROM "periodMonth") <= 9999::numeric AND month = to_char("periodMonth"::timestamp with time zone, 'YYYY-MM'::text))`.
- `Report.Report_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `ReportDeliveryAttempt.ReportDeliveryAttempt_pkey` — `PRIMARY KEY (id)`.
- `ReportDeliveryAttempt.ReportDeliveryAttempt_publicationId_fkey` — `FOREIGN KEY ("publicationId") REFERENCES "ReportPublication"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `ReportDeliveryAttempt.ReportDeliveryAttempt_recipient_check` — `CHECK (length(btrim(recipient)) > 0 AND ("resolvedAt" IS NULL OR "resolvedAt" >= "queuedAt"))`.
- `ReportPublication.ReportPublication_pkey` — `PRIMARY KEY (id)`.
- `ReportPublication.ReportPublication_reportId_fkey` — `FOREIGN KEY ("reportId") REFERENCES "Report"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `ReportPublication.ReportPublication_version_check` — `CHECK (version > 0)`.
- `ReportPublicationLink.ReportPublicationLink_digest_and_dates_check` — `CHECK ("tokenDigest" ~ '^[0-9a-f]{64}$'::text AND ("expiresAt" IS NULL OR "expiresAt" > "createdAt") AND ("revokedAt" IS NULL OR "revokedAt" >= "createdAt"))`.
- `ReportPublicationLink.ReportPublicationLink_pkey` — `PRIMARY KEY (id)`.
- `ReportPublicationLink.ReportPublicationLink_publicationId_fkey` — `FOREIGN KEY ("publicationId") REFERENCES "ReportPublication"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `ReportTask.ReportTaskProjectReport_fk` — `FOREIGN KEY ("projectId", "reportId") REFERENCES "Report"("projectId", id)`.
- `ReportTask.ReportTaskProjectTask_fk` — `FOREIGN KEY ("projectId", "taskId") REFERENCES "Task"("projectId", id)`.
- `Subscription.Subscription_period_and_quota_check` — `CHECK ("expiresAt" > "startsAt" AND "maxProjects" >= 0 AND "maxMembers" >= 0)`.
- `Subscription.Subscription_pricingPlanVersionId_fkey` — `FOREIGN KEY ("pricingPlanVersionId") REFERENCES "PricingPlanVersion"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `SubscriptionPeriod.SubscriptionPeriod_period_and_quota_check` — `CHECK ("expiresAt" > "startsAt" AND "maxProjects" >= 0 AND "maxMembers" >= 0)`.
- `SubscriptionPeriod.SubscriptionPeriod_pkey` — `PRIMARY KEY (id)`.
- `SubscriptionPeriod.SubscriptionPeriod_planVersionId_fkey` — `FOREIGN KEY ("planVersionId") REFERENCES "PricingPlanVersion"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `SubscriptionPeriod.SubscriptionPeriod_subscriptionId_fkey` — `FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `Task.TaskCompanyProject_fk` — `FOREIGN KEY ("companyId", "projectId") REFERENCES "Project"("companyId", id)`.
- `Task.TaskPrimaryMembership_fk` — `FOREIGN KEY ("companyId", "assigneeId") REFERENCES "CompanyMember"("companyId", "userId") DEFERRABLE INITIALLY DEFERRED`.
- `Task.TaskReporterMembership_fk` — `FOREIGN KEY ("companyId", "reporterId") REFERENCES "CompanyMember"("companyId", "userId")`.
- `Task.TaskScopedCategory_fk` — `FOREIGN KEY ("companyId", "categoryId") REFERENCES "WorkflowCategory"("companyId", id)`.
- `Task.TaskScopedItem_fk` — `FOREIGN KEY ("projectId", "roadmapItemId") REFERENCES "ProjectRoadmapItem"("projectId", id) DEFERRABLE INITIALLY DEFERRED`.
- `Task.TaskScopedParent_fk` — `FOREIGN KEY ("projectId", "parentTaskId") REFERENCES "Task"("projectId", id) DEFERRABLE INITIALLY DEFERRED`.
- `Task.TaskScopedPlan_fk` — `FOREIGN KEY ("projectId", "monthlyPlanId") REFERENCES "ProjectMonthlyPlan"("projectId", id) DEFERRABLE INITIALLY DEFERRED`.
- `Task.TaskScopedStage_fk` — `FOREIGN KEY ("projectId", "roadmapStageId") REFERENCES "ProjectRoadmapStage"("projectId", id) DEFERRABLE INITIALLY DEFERRED`.
- `Task.TaskScopedWorkflowStatus_fk` — `FOREIGN KEY ("categoryId", "workflowStatusId") REFERENCES "WorkflowStatus"("categoryId", id)`.
- `Task.TaskStageItem_fk` — `FOREIGN KEY ("roadmapStageId", "roadmapItemId") REFERENCES "ProjectRoadmapItem"("stageId", id) DEFERRABLE INITIALLY DEFERRED`.
- `Task.Task_active_assignee_check` — `CHECK ("assigneeId" IS NOT NULL OR "lifecycleStatus" = 'PLANNED'::"TaskLifecycleStatus")`.
- `Task.Task_categoryId_fkey` — `FOREIGN KEY ("categoryId") REFERENCES "WorkflowCategory"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("categoryId") REFERENCES "WorkflowCategory"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `Task.Task_creatorId_fkey` — `FOREIGN KEY ("creatorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("creatorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `Task.Task_item_requires_stage_check` — `CHECK ("roadmapItemId" IS NULL OR "roadmapStageId" IS NOT NULL)`.
- `Task.Task_month_check` — `CHECK ("planMonth" IS NULL OR "planMonth" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'::text AND "left"("planMonth", 4) <> '0000'::text)`.
- `Task.Task_not_own_parent_check` — `CHECK ("parentTaskId" IS DISTINCT FROM id)`.
- `Task.Task_projectId_fkey` — `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `Task.Task_reporter_check` — `CHECK ("reporterId" <> ''::text)`.
- `Task.Task_workflowStatusId_fkey` — `FOREIGN KEY ("workflowStatusId") REFERENCES "WorkflowStatus"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("workflowStatusId") REFERENCES "WorkflowStatus"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `Task.Task_workflow_requires_category_check` — `CHECK ("workflowStatusId" IS NULL OR "categoryId" IS NOT NULL)`.
- `TaskAssignee.TaskAssigneeMembership_fk` — `FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId")`.
- `TaskAssignee.TaskAssigneeScopedTask_fk` — `FOREIGN KEY ("companyId", "taskId") REFERENCES "Task"("companyId", id)`.
- `TaskAssignee.TaskAssignee_secondary_role_check` — `CHECK (role = ANY (ARRAY['COLLABORATOR'::"TaskParticipantRole", 'WATCHER'::"TaskParticipantRole"]))`.
- `TaskComment.TaskComment_authorId_fkey` — `FOREIGN KEY ("authorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("authorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `TaskComment.TaskComment_taskId_fkey` — `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `TaskParticipantHistory.TaskParticipantHistory_actual_change_check` — `CHECK ("previousUserId" IS DISTINCT FROM "nextUserId")`.
- `TaskParticipantHistory.TaskParticipantHistory_pkey` — `PRIMARY KEY (id)`.
- `TaskParticipantHistory.TaskParticipantHistory_taskId_fkey` — `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE RESTRICT`.
- `TaskStatusHistory.TaskStatusHistory_changedById_fkey` — `FOREIGN KEY ("changedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("changedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `TaskStatusHistory.TaskStatusHistory_taskId_fkey` — `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `TaskTimeLog.TaskTimeLog_taskId_fkey` — `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`).
- `TaskTimeLog.TaskTimeLog_userId_fkey` — `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE RESTRICT` (ранее `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`).
- `UserWorkspacePreference.UserWorkspacePreference_companyId_userId_fkey` — `FOREIGN KEY ("companyId", "userId") REFERENCES "CompanyMember"("companyId", "userId") ON UPDATE CASCADE ON DELETE CASCADE`.
- `UserWorkspacePreference.UserWorkspacePreference_pkey` — `PRIMARY KEY (id)`.
- `UserWorkspacePreference.UserWorkspacePreference_settings_object_check` — `CHECK (jsonb_typeof(settings) = 'object'::text AND length(btrim(screen)) > 0)`.

## Индексы

Порядок колонок и фильтры приведены в виде определения. Индексы PK, составных целей FK и бизнес-ключей обосновывают их соответствующие ограничения. Назначение обычных индексов и планы запросов приведены в [отчёте](verification-report.md#индексы).

- `AnalysisRecommendation_pkey` — `CREATE UNIQUE INDEX "AnalysisRecommendation_pkey" ON public."AnalysisRecommendation" USING btree (id)`.
- `AnalysisRecommendation_runId_idx` — `CREATE INDEX "AnalysisRecommendation_runId_idx" ON public."AnalysisRecommendation" USING btree ("runId")`.
- `AnalysisRun_pkey` — `CREATE UNIQUE INDEX "AnalysisRun_pkey" ON public."AnalysisRun" USING btree (id)`.
- `AnalysisRun_projectId_kind_queuedAt_idx` — `CREATE INDEX "AnalysisRun_projectId_kind_queuedAt_idx" ON public."AnalysisRun" USING btree ("projectId", kind, "queuedAt")`.
- `BriefAnswer_briefId_clientQuestionId_key` — `CREATE UNIQUE INDEX "BriefAnswer_briefId_clientQuestionId_key" ON public."BriefAnswer" USING btree ("briefId", "clientQuestionId")`.
- `BriefAnswer_briefId_questionTemplateId_key` — `CREATE UNIQUE INDEX "BriefAnswer_briefId_questionTemplateId_key" ON public."BriefAnswer" USING btree ("briefId", "questionTemplateId")`.
- `BriefDeliveryAttempt_briefId_queuedAt_idx` — `CREATE INDEX "BriefDeliveryAttempt_briefId_queuedAt_idx" ON public."BriefDeliveryAttempt" USING btree ("briefId", "queuedAt")`.
- `BriefDeliveryAttempt_pkey` — `CREATE UNIQUE INDEX "BriefDeliveryAttempt_pkey" ON public."BriefDeliveryAttempt" USING btree (id)`.
- `CalendarEvent_clientId_idx` — `CREATE INDEX "CalendarEvent_clientId_idx" ON public."CalendarEvent" USING btree ("clientId")`.
- `CalendarEvent_companyId_id_key` — `CREATE UNIQUE INDEX "CalendarEvent_companyId_id_key" ON public."CalendarEvent" USING btree ("companyId", id)`.
- `CalendarEvent_companyId_startsAt_idx` — `CREATE INDEX "CalendarEvent_companyId_startsAt_idx" ON public."CalendarEvent" USING btree ("companyId", "startsAt")`.
- `CalendarEvent_pkey` — `CREATE UNIQUE INDEX "CalendarEvent_pkey" ON public."CalendarEvent" USING btree (id)`.
- `CalendarEvent_projectId_idx` — `CREATE INDEX "CalendarEvent_projectId_idx" ON public."CalendarEvent" USING btree ("projectId")`.
- `CalendarParticipant_companyId_userId_idx` — `CREATE INDEX "CalendarParticipant_companyId_userId_idx" ON public."CalendarParticipant" USING btree ("companyId", "userId")`.
- `CalendarParticipant_eventId_userId_key` — `CREATE UNIQUE INDEX "CalendarParticipant_eventId_userId_key" ON public."CalendarParticipant" USING btree ("eventId", "userId")`.
- `CalendarParticipant_pkey` — `CREATE UNIQUE INDEX "CalendarParticipant_pkey" ON public."CalendarParticipant" USING btree (id)`.
- `Client_companyId_id_key` — `CREATE UNIQUE INDEX "Client_companyId_id_key" ON public."Client" USING btree ("companyId", id)`.
- `ClientBriefQuestion_briefId_id_key` — `CREATE UNIQUE INDEX "ClientBriefQuestion_briefId_id_key" ON public."ClientBriefQuestion" USING btree ("briefId", id)`.
- `ClientContact_one_primary` — `CREATE UNIQUE INDEX "ClientContact_one_primary" ON public."ClientContact" USING btree ("clientId") WHERE "isPrimary"`.
- `Entitlement_code_key` — `CREATE UNIQUE INDEX "Entitlement_code_key" ON public."Entitlement" USING btree (code)`.
- `Entitlement_pkey` — `CREATE UNIQUE INDEX "Entitlement_pkey" ON public."Entitlement" USING btree (id)`.
- `IntegrationConnection_companyId_id_key` — `CREATE UNIQUE INDEX "IntegrationConnection_companyId_id_key" ON public."IntegrationConnection" USING btree ("companyId", id)`.
- `IntegrationConnection_companyId_provider_accountKey_key` — `CREATE UNIQUE INDEX "IntegrationConnection_companyId_provider_accountKey_key" ON public."IntegrationConnection" USING btree ("companyId", provider, "accountKey")`.
- `IntegrationConnection_pkey` — `CREATE UNIQUE INDEX "IntegrationConnection_pkey" ON public."IntegrationConnection" USING btree (id)`.
- `IntegrationSyncRun_pkey` — `CREATE UNIQUE INDEX "IntegrationSyncRun_pkey" ON public."IntegrationSyncRun" USING btree (id)`.
- `IntegrationSyncRun_resourceId_operationKey_key` — `CREATE UNIQUE INDEX "IntegrationSyncRun_resourceId_operationKey_key" ON public."IntegrationSyncRun" USING btree ("resourceId", "operationKey")`.
- `IntegrationSyncRun_resourceId_queuedAt_idx` — `CREATE INDEX "IntegrationSyncRun_resourceId_queuedAt_idx" ON public."IntegrationSyncRun" USING btree ("resourceId", "queuedAt")`.
- `PlanVersionEntitlement_entitlementId_idx` — `CREATE INDEX "PlanVersionEntitlement_entitlementId_idx" ON public."PlanVersionEntitlement" USING btree ("entitlementId")`.
- `PlanVersionEntitlement_pkey` — `CREATE UNIQUE INDEX "PlanVersionEntitlement_pkey" ON public."PlanVersionEntitlement" USING btree (id)`.
- `PlanVersionEntitlement_planVersionId_entitlementId_key` — `CREATE UNIQUE INDEX "PlanVersionEntitlement_planVersionId_entitlementId_key" ON public."PlanVersionEntitlement" USING btree ("planVersionId", "entitlementId")`.
- `PricingPlan_code_key` — `CREATE UNIQUE INDEX "PricingPlan_code_key" ON public."PricingPlan" USING btree (code)`.
- `PricingPlan_pkey` — `CREATE UNIQUE INDEX "PricingPlan_pkey" ON public."PricingPlan" USING btree (id)`.
- `PricingPlanVersion_pkey` — `CREATE UNIQUE INDEX "PricingPlanVersion_pkey" ON public."PricingPlanVersion" USING btree (id)`.
- `PricingPlanVersion_planId_version_key` — `CREATE UNIQUE INDEX "PricingPlanVersion_planId_version_key" ON public."PricingPlanVersion" USING btree ("planId", version)`.
- `Project_companyId_id_key` — `CREATE UNIQUE INDEX "Project_companyId_id_key" ON public."Project" USING btree ("companyId", id)`.
- `ProjectIntegrationResource_connectionId_idx` — `CREATE INDEX "ProjectIntegrationResource_connectionId_idx" ON public."ProjectIntegrationResource" USING btree ("connectionId")`.
- `ProjectIntegrationResource_pkey` — `CREATE UNIQUE INDEX "ProjectIntegrationResource_pkey" ON public."ProjectIntegrationResource" USING btree (id)`.
- `ProjectIntegrationResource_projectId_connectionId_resourceK_key` — `CREATE UNIQUE INDEX "ProjectIntegrationResource_projectId_connectionId_resourceK_key" ON public."ProjectIntegrationResource" USING btree ("projectId", "connectionId", "resourceKey")`.
- `ProjectMember_companyId_userId_idx` — `CREATE INDEX "ProjectMember_companyId_userId_idx" ON public."ProjectMember" USING btree ("companyId", "userId")`.
- `ProjectMetricRevision_pkey` — `CREATE UNIQUE INDEX "ProjectMetricRevision_pkey" ON public."ProjectMetricRevision" USING btree (id)`.
- `ProjectMetricRevision_projectId_periodMonth_kind_recordedAt_idx` — `CREATE INDEX "ProjectMetricRevision_projectId_periodMonth_kind_recordedAt_idx" ON public."ProjectMetricRevision" USING btree ("projectId", "periodMonth", kind, "recordedAt")`.
- `ProjectMonthlyPlan_one_active_period` — `CREATE UNIQUE INDEX "ProjectMonthlyPlan_one_active_period" ON public."ProjectMonthlyPlan" USING btree ("projectId", "periodMonth") WHERE (("archivedAt" IS NULL) AND ("trashedAt" IS NULL))`.
- `ProjectMonthlyPlan_projectId_id_key` — `CREATE UNIQUE INDEX "ProjectMonthlyPlan_projectId_id_key" ON public."ProjectMonthlyPlan" USING btree ("projectId", id)`.
- `ProjectRoadmap_one_active` — `CREATE UNIQUE INDEX "ProjectRoadmap_one_active" ON public."ProjectRoadmap" USING btree ("projectId") WHERE (("archivedAt" IS NULL) AND ("trashedAt" IS NULL))`.
- `ProjectRoadmap_pkey` — `CREATE UNIQUE INDEX "ProjectRoadmap_pkey" ON public."ProjectRoadmap" USING btree (id)`.
- `ProjectRoadmap_projectId_id_key` — `CREATE UNIQUE INDEX "ProjectRoadmap_projectId_id_key" ON public."ProjectRoadmap" USING btree ("projectId", id)`.
- `ProjectRoadmapItem_projectId_id_key` — `CREATE UNIQUE INDEX "ProjectRoadmapItem_projectId_id_key" ON public."ProjectRoadmapItem" USING btree ("projectId", id)`.
- `ProjectRoadmapItem_stageId_id_key` — `CREATE UNIQUE INDEX "ProjectRoadmapItem_stageId_id_key" ON public."ProjectRoadmapItem" USING btree ("stageId", id)`.
- `ProjectRoadmapStage_projectId_id_key` — `CREATE UNIQUE INDEX "ProjectRoadmapStage_projectId_id_key" ON public."ProjectRoadmapStage" USING btree ("projectId", id)`.
- `ProjectRoadmapStage_roadmapId_idx` — `CREATE INDEX "ProjectRoadmapStage_roadmapId_idx" ON public."ProjectRoadmapStage" USING btree ("roadmapId")`.
- `ProjectType_companyId_id_key` — `CREATE UNIQUE INDEX "ProjectType_companyId_id_key" ON public."ProjectType" USING btree ("companyId", id)`.
- `Report_projectId_id_key` — `CREATE UNIQUE INDEX "Report_projectId_id_key" ON public."Report" USING btree ("projectId", id)`.
- `ReportDeliveryAttempt_pkey` — `CREATE UNIQUE INDEX "ReportDeliveryAttempt_pkey" ON public."ReportDeliveryAttempt" USING btree (id)`.
- `ReportDeliveryAttempt_publicationId_queuedAt_idx` — `CREATE INDEX "ReportDeliveryAttempt_publicationId_queuedAt_idx" ON public."ReportDeliveryAttempt" USING btree ("publicationId", "queuedAt")`.
- `ReportPublication_pkey` — `CREATE UNIQUE INDEX "ReportPublication_pkey" ON public."ReportPublication" USING btree (id)`.
- `ReportPublication_reportId_version_key` — `CREATE UNIQUE INDEX "ReportPublication_reportId_version_key" ON public."ReportPublication" USING btree ("reportId", version)`.
- `ReportPublicationLink_pkey` — `CREATE UNIQUE INDEX "ReportPublicationLink_pkey" ON public."ReportPublicationLink" USING btree (id)`.
- `ReportPublicationLink_publicationId_idx` — `CREATE INDEX "ReportPublicationLink_publicationId_idx" ON public."ReportPublicationLink" USING btree ("publicationId")`.
- `ReportPublicationLink_tokenDigest_key` — `CREATE UNIQUE INDEX "ReportPublicationLink_tokenDigest_key" ON public."ReportPublicationLink" USING btree ("tokenDigest")`.
- `RoadmapTemplate_projectTypeId_id_key` — `CREATE UNIQUE INDEX "RoadmapTemplate_projectTypeId_id_key" ON public."RoadmapTemplate" USING btree ("projectTypeId", id)`.
- `Subscription_pricingPlanVersionId_idx` — `CREATE INDEX "Subscription_pricingPlanVersionId_idx" ON public."Subscription" USING btree ("pricingPlanVersionId")`.
- `SubscriptionPeriod_pkey` — `CREATE UNIQUE INDEX "SubscriptionPeriod_pkey" ON public."SubscriptionPeriod" USING btree (id)`.
- `SubscriptionPeriod_planVersionId_idx` — `CREATE INDEX "SubscriptionPeriod_planVersionId_idx" ON public."SubscriptionPeriod" USING btree ("planVersionId")`.
- `SubscriptionPeriod_subscriptionId_recordedAt_idx` — `CREATE INDEX "SubscriptionPeriod_subscriptionId_recordedAt_idx" ON public."SubscriptionPeriod" USING btree ("subscriptionId", "recordedAt")`.
- `Task_companyId_id_key` — `CREATE UNIQUE INDEX "Task_companyId_id_key" ON public."Task" USING btree ("companyId", id)`.
- `Task_companyId_reporterId_idx` — `CREATE INDEX "Task_companyId_reporterId_idx" ON public."Task" USING btree ("companyId", "reporterId")`.
- `Task_projectId_id_key` — `CREATE UNIQUE INDEX "Task_projectId_id_key" ON public."Task" USING btree ("projectId", id)`.
- `TaskAssignee_companyId_userId_idx` — `CREATE INDEX "TaskAssignee_companyId_userId_idx" ON public."TaskAssignee" USING btree ("companyId", "userId")`.
- `TaskAssignee_taskId_userId_role_key` — `CREATE UNIQUE INDEX "TaskAssignee_taskId_userId_role_key" ON public."TaskAssignee" USING btree ("taskId", "userId", role)`.
- `TaskParticipantHistory_pkey` — `CREATE UNIQUE INDEX "TaskParticipantHistory_pkey" ON public."TaskParticipantHistory" USING btree (id)`.
- `TaskParticipantHistory_taskId_recordedAt_idx` — `CREATE INDEX "TaskParticipantHistory_taskId_recordedAt_idx" ON public."TaskParticipantHistory" USING btree ("taskId", "recordedAt")`.
- `UserWorkspacePreference_companyId_userId_screen_key` — `CREATE UNIQUE INDEX "UserWorkspacePreference_companyId_userId_screen_key" ON public."UserWorkspacePreference" USING btree ("companyId", "userId", screen)`.
- `UserWorkspacePreference_pkey` — `CREATE UNIQUE INDEX "UserWorkspacePreference_pkey" ON public."UserWorkspacePreference" USING btree (id)`.
- `WorkflowCategory_companyId_id_key` — `CREATE UNIQUE INDEX "WorkflowCategory_companyId_id_key" ON public."WorkflowCategory" USING btree ("companyId", id)`.
- `WorkflowStatus_categoryId_id_key` — `CREATE UNIQUE INDEX "WorkflowStatus_categoryId_id_key" ON public."WorkflowStatus" USING btree ("categoryId", id)`.

### Удалённые индексы

- `ProjectMonthlyMetric_projectId_month_idx` — `CREATE INDEX "ProjectMonthlyMetric_projectId_month_idx" ON public."ProjectMonthlyMetric" USING btree ("projectId", month)`.
- `Report_publicToken_idx` — `CREATE INDEX "Report_publicToken_idx" ON public."Report" USING btree ("publicToken")`.
- `TaskAssignee_taskId_userId_key` — `CREATE UNIQUE INDEX "TaskAssignee_taskId_userId_key" ON public."TaskAssignee" USING btree ("taskId", "userId")`.

## FK без полного ведущего ключа

В список попадают FK, для которых дочерняя таблица не имеет индекса без предиката с полным набором полей FK в начальных позициях. Равенство допускает любой порядок внутри этого набора. Одиночный высокоселективный ID частично покрывает многие составные ограничения.

- `Project.ProjectScopedClient_fk` — `companyId, clientId`.
- `Project.ProjectScopedTemplate_fk` — `projectTypeId, roadmapTemplateId`.
- `Project.ProjectScopedType_fk` — `companyId, projectTypeId`.
- `ProjectMember.ProjectMemberCompanyProject_fk` — `companyId, projectId`.
- `Task.TaskCompanyProject_fk` — `companyId, projectId`.
- `Task.TaskPrimaryMembership_fk` — `companyId, assigneeId`.
- `Task.TaskScopedCategory_fk` — `companyId, categoryId`.
- `Task.TaskScopedItem_fk` — `projectId, roadmapItemId`.
- `Task.TaskScopedParent_fk` — `projectId, parentTaskId`.
- `Task.TaskScopedPlan_fk` — `projectId, monthlyPlanId`.
- `Task.TaskScopedStage_fk` — `projectId, roadmapStageId`.
- `Task.TaskScopedWorkflowStatus_fk` — `categoryId, workflowStatusId`.
- `Task.TaskStageItem_fk` — `roadmapStageId, roadmapItemId`.
- `TaskAssignee.TaskAssigneeScopedTask_fk` — `companyId, taskId`.
- `Report.ReportCompanyProject_fk` — `companyId, projectId`.
- `ReportTask.ReportTaskProjectReport_fk` — `projectId, reportId`.
- `ReportTask.ReportTaskProjectTask_fk` — `projectId, taskId`.
- `ProjectRoadmapStage.ProjectRoadmapStage_projectId_roadmapId_fkey` — `projectId, roadmapId`.
- `ClientApproval.ClientApprovalCompanyProject_fk` — `companyId, projectId`.
- `ClientApproval.ClientApprovalProjectTask_fk` — `projectId, taskId`.
- `ClientApproval.ClientApproval_requestedById_fkey` — `requestedById`.
- `ClientApproval.ClientApproval_respondedById_fkey` — `respondedById`.
- `ClientDocument.ClientDocument_uploadedById_fkey` — `uploadedById`.
- `ChatRoom.ChatRoom_createdById_fkey` — `createdById`.
- `ProjectRoadmapItem.ProjectRoadmapItemProjectStage_fk` — `projectId, stageId`.
- `CalendarEvent.CalendarEvent_companyId_clientId_fkey` — `companyId, clientId`.
- `CalendarEvent.CalendarEvent_companyId_projectId_fkey` — `companyId, projectId`.
- `CalendarParticipant.CalendarParticipant_companyId_eventId_fkey` — `companyId, eventId`.
- `ProjectIntegrationResource.ProjectIntegrationResource_companyId_connectionId_fkey` — `companyId, connectionId`.
- `ProjectIntegrationResource.ProjectIntegrationResource_companyId_projectId_fkey` — `companyId, projectId`.
- `AnalysisRun.AnalysisRun_companyId_projectId_fkey` — `companyId, projectId`.

## Дополнения этапа 7

- Миграция `20261213040000_bind_workspace_file_scope` добавляет к `WorkspaceFile` область привязки и метаданные. Однозначные исторические ссылки сопоставляются, остальные записи сохраняются без привязки. [SQL](../../apps/api/prisma/migrations/20261213040000_bind_workspace_file_scope/migration.sql)
- Миграция `20261213043000_allow_independent_project_team_roles` включает проектную роль в ключ уникальности назначения. Ограничение основного ответственного действует отдельно для PM и SEO_LEAD. Исторические назначения сохраняются. Отметка основного переносится только для однозначной роли. [SQL](../../apps/api/prisma/migrations/20261213043000_allow_independent_project_team_roles/migration.sql)
- Миграция `20261213050000_author_task_time_and_reconcile_totals` сохраняет прежний итог при расхождении с записями времени, закрепляет вычисление фактических часов и добавляет атрибуцию. [SQL](../../apps/api/prisma/migrations/20261213050000_author_task_time_and_reconcile_totals/migration.sql)
- Миграция `20261213051000_project_budget_and_expenses` добавляет условия бюджетного месяца, журнал расходов и область доступа к вложениям расходов. [SQL](../../apps/api/prisma/migrations/20261213051000_project_budget_and_expenses/migration.sql)
- Миграция `20261213052000_key_generated_plan_tasks` добавляет устойчивый ключ работы в календарном месяце. Старые строки сохраняются с прежними связями. [SQL](../../apps/api/prisma/migrations/20261213052000_key_generated_plan_tasks/migration.sql)
- Миграции `20261213052500_set_roadmap_workflow` и `20261213052700_archive_brief_templates` добавляют выбор процесса для новых задач карты и возможность архивирования шаблона брифа. [Процесс](../../apps/api/prisma/migrations/20261213052500_set_roadmap_workflow/migration.sql) · [Шаблон](../../apps/api/prisma/migrations/20261213052700_archive_brief_templates/migration.sql)
- Миграция `20261213053000_key_search_queries` добавляет нормализованный ключ фразы и дату архива. При совпадении ключей исходный экземпляр выбирается по дате создания и ID. Прочие строки и их измерения сохраняются в архиве. [SQL](../../apps/api/prisma/migrations/20261213053000_key_search_queries/migration.sql)
- Миграция `20261213053500_preserve_metric_measurements` сохраняет автоматические измерения с привязкой к запуску и переносит известные ручные поля старых фактов. [SQL](../../apps/api/prisma/migrations/20261213053500_preserve_metric_measurements/migration.sql)

## Дополнение ТЗ №5

В поставке этапа 7 содержится 19 последовательных миграций поверх 21 миграции этапа 6. Физический каталог пустого replay и восстановленной тестовой базы совпал после применения 40 миграций. Проверки дополняют Prisma diff и сверяют реальные ограничения, индексы и триггеры. [Отчёт](../implementation/stage-7-verification-report.md)

| Миграция | Назначение и физические ограничения |
| --- | --- |
| [20261213040000](../../apps/api/prisma/migrations/20261213040000_bind_workspace_file_scope/migration.sql) | Реестр вложений с областью рабочего объекта и однозначное историческое сопоставление. |
| [20261213043000](../../apps/api/prisma/migrations/20261213043000_allow_independent_project_team_roles/migration.sql) | Независимые назначения одного сотрудника и частичная уникальность основного исполнителя функции. |
| [20261213050000](../../apps/api/prisma/migrations/20261213050000_author_task_time_and_reconcile_totals/migration.sql) | Автор внесения времени, ключ повторной команды и согласование прежнего итога с журналом. |
| [20261213051000](../../apps/api/prisma/migrations/20261213051000_project_budget_and_expenses/migration.sql) | Период бюджета, составные связи проекта и задачи, журнал расходов, источники и проверки суммы. |
| [20261213052000](../../apps/api/prisma/migrations/20261213052000_key_generated_plan_tasks/migration.sql) | Ключ источника добавленной задачи и уникальность рабочей строки плана. |
| [20261213052500](../../apps/api/prisma/migrations/20261213052500_set_roadmap_workflow/migration.sql) | Процесс по умолчанию карты и принадлежность рабочей компании. |
| [20261213052700](../../apps/api/prisma/migrations/20261213052700_archive_brief_templates/migration.sql) | Жизненный цикл шаблонов брифов. |
| [20261213053000](../../apps/api/prisma/migrations/20261213053000_key_search_queries/migration.sql) | Нормализованный business key фразы, архив исторических дублей, перенос признаков и сохранение измерений. |
| [20261213053500](../../apps/api/prisma/migrations/20261213053500_preserve_metric_measurements/migration.sql) | Состояние ручных полей, сохранение наблюдений источника и производная месячная проекция. |
| [20261213054000](../../apps/api/prisma/migrations/20261213054000_publish_report_versions/migration.sql) | Неизменяемый PDF, ключ доставки, связь с выдаваемой ссылкой и фиксация попытки SMTP. |
| [20261213054500](../../apps/api/prisma/migrations/20261213054500_address_client_approvals/migration.sql) | Адресат согласования, связанная задача, контроль состояния, редакция и история. |
| [20261213055000](../../apps/api/prisma/migrations/20261213055000_version_briefs_and_track_delivery/migration.sql) | Версии брифа, контроль публичной ссылки, история почтовых попыток. |
| [20261213055500](../../apps/api/prisma/migrations/20261213055500_share_selected_portal_documents/migration.sql) | Явная выдача отдельных документов клиентскому порталу. |
| [20261213055700](../../apps/api/prisma/migrations/20261213055700_scope_report_portal_audience/migration.sql) | Привязка опубликованной версии к карточке клиента. |
| [20261213060000](../../apps/api/prisma/migrations/20261213060000_track_record_lifecycle/migration.sql) | Архив и корзина рабочих моделей, сохранение статуса архивированного проекта и адреса компании. |
| [20261213061000](../../apps/api/prisma/migrations/20261213061000_scope_and_keep_chat_history/migration.sql) | Уникальность канонической пары в компании, идемпотентность сообщения, удаление с атрибуцией. |
| [20261213061500](../../apps/api/prisma/migrations/20261213061500_connect_work_calendar_and_notifications/migration.sql) | Срок отчёта, создатель и отмена календарного события, ключ повторной обработки уведомления. |
| [20261213062000](../../apps/api/prisma/migrations/20261213062000_record_client_report_response/migration.sql) | Отдельная неизменяемая реакция на версию, внешний ключ и причина отклонения. |
| [20261213063000](../../apps/api/prisma/migrations/20261213063000_preserve_task_plan_origin/migration.sql) | Восстановление месяца по существующей ссылке, неизменяемость даты постановки и первого плана. При старом конфликте ключа генерации исходный ключ сохраняется у первой задачи, остальным назначаются отдельные ключи с исходным суффиксом. Все рабочие строки и связи сохраняются. |
