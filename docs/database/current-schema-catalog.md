# Исходный каталог Prisma и PostgreSQL

Срез `02d7987`. Каталог PostgreSQL 17.12 получен из изолированной копии исходной тестовой БД при `transaction_read_only=on`. Содержимое прикладных записей и токены здесь не публикуются. Подтверждено совпадение SHA-256 и успешное применение всех 16 исторических миграций. [Исходный аудит](../audit/database-audit.md) · [Целевая схема](target-schema-design.md).

В колонке Prisma приведено объявление поля из исходной схемы. «Отношение» означает виртуальное поле Prisma. SQL DEFAULT указан отдельно от генераторов Prisma. Статус уникальности поля и составных ключей следует из ограничений и индексов конкретной таблицы. У каждого FK указаны колонки и физические типы на обеих сторонах, обязательность и действия удаления и обновления.

## Company

Организация и область владения.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `name` | `String` | `text` NOT NULL |
| `inn` | `String?` | `text` NULL |
| `address` | `String?` | `text` NULL |
| `city` | `String?` | `text` NULL |
| `email` | `String?` | `text` NULL |
| `logo` | `String?` | `text` NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `updatedAt` | `DateTime @updatedAt` | `timestamp(3) without time zone` NOT NULL |
| `members` | `CompanyMember[]` | Отношение Prisma |
| `invitations` | `Invitation[]` | Отношение Prisma |
| `vacations` | `EmployeeVacation[]` | Отношение Prisma |
| `projectTypes` | `ProjectType[]` | Отношение Prisma |
| `workflowCategories` | `WorkflowCategory[]` | Отношение Prisma |
| `briefTemplates` | `BriefTemplate[]` | Отношение Prisma |
| `clients` | `Client[]` | Отношение Prisma |
| `projects` | `Project[]` | Отношение Prisma |
| `integrations` | `CompanyIntegration[]` | Отношение Prisma |
| `subscription` | `Subscription?` | Отношение Prisma |
| `reports` | `Report[]` | Отношение Prisma |
| `notifications` | `Notification[]` | Отношение Prisma |
| `approvals` | `ClientApproval[]` | Отношение Prisma |
| `activityLogs` | `ActivityLog[]` | Отношение Prisma |
| `chatRooms` | `ChatRoom[]` | Отношение Prisma |

Ключи и индексы.

- `Company_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "Company_inn_idx" ON public."Company" USING btree (inn)`.
- `CREATE UNIQUE INDEX "Company_pkey" ON public."Company" USING btree (id)`.

## User

Глобальный аккаунт.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `email` | `String   @unique` | `text` NOT NULL |
| `passwordHash` | `String` | `text` NOT NULL |
| `firstName` | `String` | `text` NOT NULL |
| `lastName` | `String` | `text` NOT NULL |
| `phone` | `String?` | `text` NULL |
| `avatar` | `String?` | `text` NULL |
| `telegram` | `String?` | `text` NULL |
| `isSuperAdmin` | `Boolean  @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `memberships` | `CompanyMember[]` | Отношение Prisma |
| `vacations` | `EmployeeVacation[]      @relation("VacationSubject")` | Отношение Prisma |
| `covering` | `EmployeeVacation[]      @relation("VacationCover")` | Отношение Prisma |
| `portalClients` | `Client[]                @relation("ClientPortalUser")` | Отношение Prisma |
| `projectMembers` | `ProjectMember[]` | Отношение Prisma |
| `createdTasks` | `Task[]                  @relation("TaskCreator")` | Отношение Prisma |
| `assignedTasks` | `Task[]                  @relation("TaskPrimaryAssignee")` | Отношение Prisma |
| `taskAssignments` | `TaskAssignee[]` | Отношение Prisma |
| `comments` | `TaskComment[]` | Отношение Prisma |
| `timeLogs` | `TaskTimeLog[]` | Отношение Prisma |
| `statusChanges` | `TaskStatusHistory[]` | Отношение Prisma |
| `notifications` | `Notification[]` | Отношение Prisma |
| `requestedApprovals` | `ClientApproval[]        @relation("ApprovalRequester")` | Отношение Prisma |
| `respondedApprovals` | `ClientApproval[]        @relation("ApprovalResponder")` | Отношение Prisma |
| `activityLogs` | `ActivityLog[]           @relation("ActivityActor")` | Отношение Prisma |
| `uploadedDocuments` | `ClientDocument[]` | Отношение Prisma |
| `clientComments` | `ClientComment[]` | Отношение Prisma |
| `createdChatRooms` | `ChatRoom[]              @relation("ChatRoomCreator")` | Отношение Prisma |
| `chatMemberships` | `ChatMember[]` | Отношение Prisma |
| `chatMessages` | `ChatMessage[]           @relation("ChatMessageSender")` | Отношение Prisma |

Ключи и индексы.

- `User_pkey` · `PRIMARY KEY (id)`.
- `CREATE UNIQUE INDEX "User_email_key" ON public."User" USING btree (email)`.
- `CREATE UNIQUE INDEX "User_pkey" ON public."User" USING btree (id)`.

## CompanyMember

Членство и роль в компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `userId` | `String` | `text` NOT NULL |
| `role` | `Role` | `"Role"` NOT NULL |
| `department` | `String?` | `text` NULL |
| `hourlyRate` | `Decimal? @db.Decimal(10, 2)` | `numeric(10,2)` NULL |
| `monthlyHoursQuota` | `Int?` | `integer` NULL |
| `isActive` | `Boolean  @default(true)` | `boolean` NOT NULL DEFAULT `true` |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `user` | `User    @relation(fields: [userId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `CompanyMember_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CompanyMember_pkey` · `PRIMARY KEY (id)`.
- `CompanyMember_userId_fkey` · `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `userId` text NOT NULL. Цель `User` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE INDEX "CompanyMember_companyId_role_idx" ON public."CompanyMember" USING btree ("companyId", role)`.
- `CREATE UNIQUE INDEX "CompanyMember_companyId_userId_key" ON public."CompanyMember" USING btree ("companyId", "userId")`.
- `CREATE UNIQUE INDEX "CompanyMember_pkey" ON public."CompanyMember" USING btree (id)`.
- `CREATE INDEX "CompanyMember_userId_idx" ON public."CompanyMember" USING btree ("userId")`.

## Invitation

Приглашение в компанию.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String           @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `email` | `String` | `text` NOT NULL |
| `role` | `Role` | `"Role"` NOT NULL |
| `firstName` | `String?` | `text` NULL |
| `lastName` | `String?` | `text` NULL |
| `token` | `String           @unique` | `text` NOT NULL |
| `status` | `InvitationStatus @default(PENDING)` | `"InvitationStatus"` NOT NULL DEFAULT `'PENDING'::"InvitationStatus"` |
| `expiresAt` | `DateTime` | `timestamp(3) without time zone` NOT NULL |
| `createdAt` | `DateTime         @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `Invitation_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `Invitation_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "Invitation_companyId_email_idx" ON public."Invitation" USING btree ("companyId", email)`.
- `CREATE UNIQUE INDEX "Invitation_pkey" ON public."Invitation" USING btree (id)`.
- `CREATE INDEX "Invitation_status_idx" ON public."Invitation" USING btree (status)`.
- `CREATE UNIQUE INDEX "Invitation_token_key" ON public."Invitation" USING btree (token)`.

`email` сопоставляется с User при принятии, FK отсутствует. Токен не является ID аккаунта.

## EmployeeVacation

Сроки отпуска и замещение.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `userId` | `String` | `text` NOT NULL |
| `coverUserId` | `String?` | `text` NULL |
| `startDate` | `DateTime @db.Date` | `date` NOT NULL |
| `endDate` | `DateTime @db.Date` | `date` NOT NULL |
| `comment` | `String?` | `text` NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `user` | `User    @relation("VacationSubject", fields: [userId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `coverUser` | `User?   @relation("VacationCover", fields: [coverUserId], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `EmployeeVacation_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `EmployeeVacation_coverUserId_fkey` · `FOREIGN KEY ("coverUserId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `coverUserId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `EmployeeVacation_pkey` · `PRIMARY KEY (id)`.
- `EmployeeVacation_userId_fkey` · `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `userId` text NOT NULL. Цель `User` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE INDEX "EmployeeVacation_companyId_idx" ON public."EmployeeVacation" USING btree ("companyId")`.
- `CREATE INDEX "EmployeeVacation_coverUserId_idx" ON public."EmployeeVacation" USING btree ("coverUserId")`.
- `CREATE UNIQUE INDEX "EmployeeVacation_pkey" ON public."EmployeeVacation" USING btree (id)`.
- `CREATE INDEX "EmployeeVacation_startDate_endDate_idx" ON public."EmployeeVacation" USING btree ("startDate", "endDate")`.
- `CREATE INDEX "EmployeeVacation_userId_idx" ON public."EmployeeVacation" USING btree ("userId")`.

## ProjectType

Тип проектов компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String  @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `name` | `String` | `text` NOT NULL |
| `description` | `String?` | `text` NULL |
| `color` | `String  @default("violet")` | `text` NOT NULL DEFAULT `'violet'::text` |
| `isDefault` | `Boolean @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `company` | `Company               @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `roadmaps` | `RoadmapTemplate[]` | Отношение Prisma |
| `monthlyPlans` | `MonthlyPlanTemplate[]` | Отношение Prisma |
| `projects` | `Project[]` | Отношение Prisma |

Ключи и индексы.

- `ProjectType_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ProjectType_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "ProjectType_companyId_idx" ON public."ProjectType" USING btree ("companyId")`.
- `CREATE UNIQUE INDEX "ProjectType_pkey" ON public."ProjectType" USING btree (id)`.

## WorkflowCategory

Редактируемый процесс компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `name` | `String` | `text` NOT NULL |
| `color` | `String` | `text` NOT NULL |
| `sortOrder` | `Int    @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `company` | `Company          @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `statuses` | `WorkflowStatus[]` | Отношение Prisma |
| `tasks` | `Task[]` | Отношение Prisma |

Ключи и индексы.

- `WorkflowCategory_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `WorkflowCategory_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "WorkflowCategory_companyId_sortOrder_idx" ON public."WorkflowCategory" USING btree ("companyId", "sortOrder")`.
- `CREATE UNIQUE INDEX "WorkflowCategory_pkey" ON public."WorkflowCategory" USING btree (id)`.

## WorkflowStatus

Этап бизнес-процесса.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String  @id @default(cuid())` | `text` NOT NULL |
| `categoryId` | `String` | `text` NOT NULL |
| `name` | `String` | `text` NOT NULL |
| `sortOrder` | `Int     @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `isInitial` | `Boolean @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `isDone` | `Boolean @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `category` | `WorkflowCategory @relation(fields: [categoryId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `tasks` | `Task[]` | Отношение Prisma |

Ключи и индексы.

- `WorkflowStatus_categoryId_fkey` · `FOREIGN KEY ("categoryId") REFERENCES "WorkflowCategory"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `categoryId` text NOT NULL. Цель `WorkflowCategory` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `WorkflowStatus_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "WorkflowStatus_categoryId_sortOrder_idx" ON public."WorkflowStatus" USING btree ("categoryId", "sortOrder")`.
- `CREATE UNIQUE INDEX "WorkflowStatus_pkey" ON public."WorkflowStatus" USING btree (id)`.

## RoadmapTemplate

Шаблон дорожной карты.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `projectTypeId` | `String` | `text` NOT NULL |
| `name` | `String` | `text` NOT NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `projectType` | `ProjectType            @relation(fields: [projectTypeId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `stages` | `RoadmapStageTemplate[]` | Отношение Prisma |
| `projects` | `Project[]` | Отношение Prisma |

Ключи и индексы.

- `RoadmapTemplate_pkey` · `PRIMARY KEY (id)`.
- `RoadmapTemplate_projectTypeId_fkey` · `FOREIGN KEY ("projectTypeId") REFERENCES "ProjectType"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectTypeId` text NOT NULL. Цель `ProjectType` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "RoadmapTemplate_pkey" ON public."RoadmapTemplate" USING btree (id)`.
- `CREATE INDEX "RoadmapTemplate_projectTypeId_idx" ON public."RoadmapTemplate" USING btree ("projectTypeId")`.

## RoadmapStageTemplate

Этап шаблона карты.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String @id @default(cuid())` | `text` NOT NULL |
| `templateId` | `String` | `text` NOT NULL |
| `monthIndex` | `Int` | `integer` NOT NULL |
| `title` | `String` | `text` NOT NULL |
| `sortOrder` | `Int    @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `template` | `RoadmapTemplate       @relation(fields: [templateId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `tasks` | `RoadmapTaskTemplate[]` | Отношение Prisma |

Ключи и индексы.

- `RoadmapStageTemplate_pkey` · `PRIMARY KEY (id)`.
- `RoadmapStageTemplate_templateId_fkey` · `FOREIGN KEY ("templateId") REFERENCES "RoadmapTemplate"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `templateId` text NOT NULL. Цель `RoadmapTemplate` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "RoadmapStageTemplate_pkey" ON public."RoadmapStageTemplate" USING btree (id)`.
- `CREATE INDEX "RoadmapStageTemplate_templateId_sortOrder_idx" ON public."RoadmapStageTemplate" USING btree ("templateId", "sortOrder")`.

## RoadmapTaskTemplate

Работа шаблона этапа.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String  @id @default(cuid())` | `text` NOT NULL |
| `stageId` | `String` | `text` NOT NULL |
| `title` | `String` | `text` NOT NULL |
| `defaultHours` | `Decimal @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL |
| `assigneeRole` | `String?` | `text` NULL |
| `sortOrder` | `Int     @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `stage` | `RoadmapStageTemplate     @relation(fields: [stageId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `monthlyPlanTasks` | `MonthlyPlanTaskTemplate[]` | Отношение Prisma |

Ключи и индексы.

- `RoadmapTaskTemplate_pkey` · `PRIMARY KEY (id)`.
- `RoadmapTaskTemplate_stageId_fkey` · `FOREIGN KEY ("stageId") REFERENCES "RoadmapStageTemplate"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `stageId` text NOT NULL. Цель `RoadmapStageTemplate` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "RoadmapTaskTemplate_pkey" ON public."RoadmapTaskTemplate" USING btree (id)`.
- `CREATE INDEX "RoadmapTaskTemplate_stageId_sortOrder_idx" ON public."RoadmapTaskTemplate" USING btree ("stageId", "sortOrder")`.

## MonthlyPlanTemplate

Шаблон месячного плана.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String  @id @default(cuid())` | `text` NOT NULL |
| `projectTypeId` | `String` | `text` NOT NULL |
| `name` | `String` | `text` NOT NULL |
| `description` | `String?` | `text` NULL |
| `sortOrder` | `Int     @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `projectType` | `ProjectType               @relation(fields: [projectTypeId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `tasks` | `MonthlyPlanTaskTemplate[]` | Отношение Prisma |
| `projectMonthlyPlans` | `ProjectMonthlyPlan[]` | Отношение Prisma |

Ключи и индексы.

- `MonthlyPlanTemplate_pkey` · `PRIMARY KEY (id)`.
- `MonthlyPlanTemplate_projectTypeId_fkey` · `FOREIGN KEY ("projectTypeId") REFERENCES "ProjectType"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectTypeId` text NOT NULL. Цель `ProjectType` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "MonthlyPlanTemplate_pkey" ON public."MonthlyPlanTemplate" USING btree (id)`.
- `CREATE INDEX "MonthlyPlanTemplate_projectTypeId_sortOrder_idx" ON public."MonthlyPlanTemplate" USING btree ("projectTypeId", "sortOrder")`.

## MonthlyPlanTaskTemplate

Строка шаблона плана.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String  @id @default(cuid())` | `text` NOT NULL |
| `planId` | `String` | `text` NOT NULL |
| `roadmapTaskTemplateId` | `String?` | `text` NULL |
| `title` | `String` | `text` NOT NULL |
| `defaultHours` | `Decimal @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL |
| `assigneeRole` | `String?` | `text` NULL |
| `sortOrder` | `Int     @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `plan` | `MonthlyPlanTemplate  @relation(fields: [planId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `roadmapTaskTemplate` | `RoadmapTaskTemplate? @relation(fields: [roadmapTaskTemplateId], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `MonthlyPlanTaskTemplate_pkey` · `PRIMARY KEY (id)`.
- `MonthlyPlanTaskTemplate_planId_fkey` · `FOREIGN KEY ("planId") REFERENCES "MonthlyPlanTemplate"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `planId` text NOT NULL. Цель `MonthlyPlanTemplate` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `MonthlyPlanTaskTemplate_roadmapTaskTemplateId_fkey` · `FOREIGN KEY ("roadmapTaskTemplateId") REFERENCES "RoadmapTaskTemplate"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `roadmapTaskTemplateId` text NULL. Цель `RoadmapTaskTemplate` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "MonthlyPlanTaskTemplate_pkey" ON public."MonthlyPlanTaskTemplate" USING btree (id)`.
- `CREATE INDEX "MonthlyPlanTaskTemplate_planId_sortOrder_idx" ON public."MonthlyPlanTaskTemplate" USING btree ("planId", "sortOrder")`.
- `CREATE INDEX "MonthlyPlanTaskTemplate_roadmapTaskTemplateId_idx" ON public."MonthlyPlanTaskTemplate" USING btree ("roadmapTaskTemplateId")`.

## BriefTemplate

Шаблон брифа компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `title` | `String` | `text` NOT NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company                 @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `questions` | `BriefQuestionTemplate[]` | Отношение Prisma |
| `briefs` | `ClientBrief[]` | Отношение Prisma |

Ключи и индексы.

- `BriefTemplate_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `BriefTemplate_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "BriefTemplate_companyId_idx" ON public."BriefTemplate" USING btree ("companyId")`.
- `CREATE UNIQUE INDEX "BriefTemplate_pkey" ON public."BriefTemplate" USING btree (id)`.

## BriefQuestionTemplate

Вопрос шаблона.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String         @id @default(cuid())` | `text` NOT NULL |
| `briefTemplateId` | `String` | `text` NOT NULL |
| `question` | `String` | `text` NOT NULL |
| `description` | `String?` | `text` NULL |
| `fieldType` | `BriefFieldType` | `"BriefFieldType"` NOT NULL |
| `options` | `Json?` | `jsonb` NULL |
| `sortOrder` | `Int            @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `isRequired` | `Boolean        @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `briefTemplate` | `BriefTemplate @relation(fields: [briefTemplateId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `answers` | `BriefAnswer[]` | Отношение Prisma |

Ключи и индексы.

- `BriefQuestionTemplate_briefTemplateId_fkey` · `FOREIGN KEY ("briefTemplateId") REFERENCES "BriefTemplate"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `briefTemplateId` text NOT NULL. Цель `BriefTemplate` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `BriefQuestionTemplate_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "BriefQuestionTemplate_briefTemplateId_sortOrder_idx" ON public."BriefQuestionTemplate" USING btree ("briefTemplateId", "sortOrder")`.
- `CREATE UNIQUE INDEX "BriefQuestionTemplate_pkey" ON public."BriefQuestionTemplate" USING btree (id)`.

`options` — варианты ответа, не ссылки на строки.

## Client

Карточка клиента.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String       @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `portalUserId` | `String?      @unique` | `text` NULL |
| `name` | `String` | `text` NOT NULL |
| `inn` | `String?` | `text` NULL |
| `city` | `String?` | `text` NULL |
| `status` | `ClientStatus @default(ACTIVE)` | `"ClientStatus"` NOT NULL DEFAULT `'ACTIVE'::"ClientStatus"` |
| `hourlyRate` | `Decimal?     @db.Decimal(10, 2)` | `numeric(10,2)` NULL |
| `contactPerson` | `String?` | `text` NULL |
| `contactPosition` | `String?` | `text` NULL |
| `contactPhone` | `String?` | `text` NULL |
| `contactEmail` | `String?` | `text` NULL |
| `website` | `String?` | `text` NULL |
| `logo` | `String?` | `text` NULL |
| `createdAt` | `DateTime     @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company         @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `portalUser` | `User?            @relation("ClientPortalUser", fields: [portalUserId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `contacts` | `ClientContact[]` | Отношение Prisma |
| `briefs` | `ClientBrief[]` | Отношение Prisma |
| `projects` | `Project[]` | Отношение Prisma |
| `documents` | `ClientDocument[]` | Отношение Prisma |
| `comments` | `ClientComment[]` | Отношение Prisma |

Ключи и индексы.

- `Client_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `Client_pkey` · `PRIMARY KEY (id)`.
- `Client_portalUserId_fkey` · `FOREIGN KEY ("portalUserId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `portalUserId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE INDEX "Client_companyId_status_idx" ON public."Client" USING btree ("companyId", status)`.
- `CREATE INDEX "Client_inn_idx" ON public."Client" USING btree (inn)`.
- `CREATE UNIQUE INDEX "Client_pkey" ON public."Client" USING btree (id)`.
- `CREATE UNIQUE INDEX "Client_portalUserId_key" ON public."Client" USING btree ("portalUserId")`.

`contactEmail` и поля контакта дублируют проекцию ClientContact. Физический portalUserId указывает на User, членство в компании проверяется отдельно.

## ClientComment

Комментарии клиента.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `clientId` | `String` | `text` NOT NULL |
| `authorId` | `String?` | `text` NULL |
| `text` | `String   @db.Text` | `text` NOT NULL |
| `attachments` | `Json?` | `jsonb` NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `client` | `Client @relation(fields: [clientId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `author` | `User?  @relation(fields: [authorId], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `ClientComment_authorId_fkey` · `FOREIGN KEY ("authorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `authorId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `ClientComment_clientId_fkey` · `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `clientId` text NOT NULL. Цель `Client` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ClientComment_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "ClientComment_authorId_idx" ON public."ClientComment" USING btree ("authorId")`.
- `CREATE INDEX "ClientComment_clientId_createdAt_idx" ON public."ClientComment" USING btree ("clientId", "createdAt")`.
- `CREATE UNIQUE INDEX "ClientComment_pkey" ON public."ClientComment" USING btree (id)`.

`attachments` — метаданные файлов и URL.

## ClientDocument

Метаданные документа клиента.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `clientId` | `String` | `text` NOT NULL |
| `uploadedById` | `String?` | `text` NULL |
| `title` | `String` | `text` NOT NULL |
| `originalName` | `String` | `text` NOT NULL |
| `url` | `String` | `text` NOT NULL |
| `size` | `Int` | `integer` NOT NULL |
| `mimeType` | `String` | `text` NOT NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `client` | `Client @relation(fields: [clientId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `uploadedBy` | `User?  @relation(fields: [uploadedById], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `ClientDocument_clientId_fkey` · `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `clientId` text NOT NULL. Цель `Client` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ClientDocument_pkey` · `PRIMARY KEY (id)`.
- `ClientDocument_uploadedById_fkey` · `FOREIGN KEY ("uploadedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `uploadedById` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE INDEX "ClientDocument_clientId_createdAt_idx" ON public."ClientDocument" USING btree ("clientId", "createdAt")`.
- `CREATE UNIQUE INDEX "ClientDocument_pkey" ON public."ClientDocument" USING btree (id)`.

`url` — ссылка на файловый объект. PostgreSQL не проверяет наличие файла.

## ClientContact

Контакт клиента.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `clientId` | `String` | `text` NOT NULL |
| `name` | `String` | `text` NOT NULL |
| `position` | `String?` | `text` NULL |
| `phone` | `String?` | `text` NULL |
| `email` | `String?` | `text` NULL |
| `telegram` | `String?` | `text` NULL |
| `isPrimary` | `Boolean  @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `client` | `Client @relation(fields: [clientId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `ClientContact_clientId_fkey` · `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `clientId` text NOT NULL. Цель `Client` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ClientContact_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "ClientContact_clientId_idx" ON public."ClientContact" USING btree ("clientId")`.
- `CREATE UNIQUE INDEX "ClientContact_pkey" ON public."ClientContact" USING btree (id)`.

`email` может участвовать в портальном сопоставлении, это адрес для доставки, а не FK пользователя.

## ClientBrief

Рабочая копия брифа.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String      @id @default(cuid())` | `text` NOT NULL |
| `clientId` | `String` | `text` NOT NULL |
| `briefTemplateId` | `String?` | `text` NULL |
| `status` | `BriefStatus @default(DRAFT)` | `"BriefStatus"` NOT NULL DEFAULT `'DRAFT'::"BriefStatus"` |
| `publicToken` | `String      @unique` | `text` NOT NULL |
| `createdAt` | `DateTime    @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `completedAt` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `client` | `Client                @relation(fields: [clientId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `briefTemplate` | `BriefTemplate?        @relation(fields: [briefTemplateId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `questions` | `ClientBriefQuestion[]` | Отношение Prisma |
| `answers` | `BriefAnswer[]` | Отношение Prisma |

Ключи и индексы.

- `ClientBrief_briefTemplateId_fkey` · `FOREIGN KEY ("briefTemplateId") REFERENCES "BriefTemplate"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `briefTemplateId` text NULL. Цель `BriefTemplate` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `ClientBrief_clientId_fkey` · `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `clientId` text NOT NULL. Цель `Client` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ClientBrief_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "ClientBrief_briefTemplateId_idx" ON public."ClientBrief" USING btree ("briefTemplateId")`.
- `CREATE INDEX "ClientBrief_clientId_idx" ON public."ClientBrief" USING btree ("clientId")`.
- `CREATE UNIQUE INDEX "ClientBrief_pkey" ON public."ClientBrief" USING btree (id)`.
- `CREATE UNIQUE INDEX "ClientBrief_publicToken_key" ON public."ClientBrief" USING btree ("publicToken")`.
- `CREATE INDEX "ClientBrief_status_idx" ON public."ClientBrief" USING btree (status)`.

## ClientBriefQuestion

Вопрос рабочей копии.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String         @id @default(cuid())` | `text` NOT NULL |
| `briefId` | `String` | `text` NOT NULL |
| `question` | `String` | `text` NOT NULL |
| `description` | `String?` | `text` NULL |
| `fieldType` | `BriefFieldType` | `"BriefFieldType"` NOT NULL |
| `options` | `Json?` | `jsonb` NULL |
| `sortOrder` | `Int            @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `isRequired` | `Boolean        @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `brief` | `ClientBrief   @relation(fields: [briefId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `answers` | `BriefAnswer[]` | Отношение Prisma |

Ключи и индексы.

- `ClientBriefQuestion_briefId_fkey` · `FOREIGN KEY ("briefId") REFERENCES "ClientBrief"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `briefId` text NOT NULL. Цель `ClientBrief` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ClientBriefQuestion_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "ClientBriefQuestion_briefId_sortOrder_idx" ON public."ClientBriefQuestion" USING btree ("briefId", "sortOrder")`.
- `CREATE UNIQUE INDEX "ClientBriefQuestion_pkey" ON public."ClientBriefQuestion" USING btree (id)`.

`options` — скопированные варианты ответа, не ссылки на строки.

## BriefAnswer

Ответ на вопрос брифа.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String  @id @default(cuid())` | `text` NOT NULL |
| `briefId` | `String` | `text` NOT NULL |
| `questionTemplateId` | `String?` | `text` NULL |
| `clientQuestionId` | `String?` | `text` NULL |
| `answerText` | `String? @db.Text` | `text` NULL |
| `selectedOptions` | `Json?` | `jsonb` NULL |
| `brief` | `ClientBrief            @relation(fields: [briefId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `questionTemplate` | `BriefQuestionTemplate? @relation(fields: [questionTemplateId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `clientQuestion` | `ClientBriefQuestion?   @relation(fields: [clientQuestionId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `BriefAnswer_briefId_fkey` · `FOREIGN KEY ("briefId") REFERENCES "ClientBrief"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `briefId` text NOT NULL. Цель `ClientBrief` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `BriefAnswer_clientQuestionId_fkey` · `FOREIGN KEY ("clientQuestionId") REFERENCES "ClientBriefQuestion"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `clientQuestionId` text NULL. Цель `ClientBriefQuestion` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `BriefAnswer_pkey` · `PRIMARY KEY (id)`.
- `BriefAnswer_questionTemplateId_fkey` · `FOREIGN KEY ("questionTemplateId") REFERENCES "BriefQuestionTemplate"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `questionTemplateId` text NULL. Цель `BriefQuestionTemplate` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE INDEX "BriefAnswer_briefId_idx" ON public."BriefAnswer" USING btree ("briefId")`.
- `CREATE INDEX "BriefAnswer_clientQuestionId_idx" ON public."BriefAnswer" USING btree ("clientQuestionId")`.
- `CREATE UNIQUE INDEX "BriefAnswer_pkey" ON public."BriefAnswer" USING btree (id)`.
- `CREATE INDEX "BriefAnswer_questionTemplateId_idx" ON public."BriefAnswer" USING btree ("questionTemplateId")`.

`selectedOptions` — выбранные значения, не FK. Согласование briefId и clientQuestionId было сервисным.

## Project

Проект компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String        @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `clientId` | `String?` | `text` NULL |
| `projectTypeId` | `String?` | `text` NULL |
| `roadmapTemplateId` | `String?` | `text` NULL |
| `name` | `String` | `text` NOT NULL |
| `domain` | `String?` | `text` NULL |
| `status` | `ProjectStatus @default(ACTIVE)` | `"ProjectStatus"` NOT NULL DEFAULT `'ACTIVE'::"ProjectStatus"` |
| `startDate` | `DateTime?     @db.Date` | `date` NULL |
| `monthlyBudget` | `Decimal?      @db.Decimal(12, 2)` | `numeric(12,2)` NULL |
| `hourlyRate` | `Decimal?      @db.Decimal(10, 2)` | `numeric(10,2)` NULL |
| `monthlyHoursLimit` | `Decimal?      @db.Decimal(8, 2)` | `numeric(8,2)` NULL |
| `targetKpis` | `Json          @default("[]")` | `jsonb` NOT NULL DEFAULT `'[]'::jsonb` |
| `createdAt` | `DateTime      @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company               @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `client` | `Client?               @relation(fields: [clientId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `projectType` | `ProjectType?          @relation(fields: [projectTypeId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `roadmapTemplate` | `RoadmapTemplate?      @relation(fields: [roadmapTemplateId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `members` | `ProjectMember[]` | Отношение Prisma |
| `roadmapStages` | `ProjectRoadmapStage[]` | Отношение Prisma |
| `roadmapItems` | `ProjectRoadmapItem[]` | Отношение Prisma |
| `monthlyPlans` | `ProjectMonthlyPlan[]` | Отношение Prisma |
| `metricPlans` | `ProjectMetricPlan[]` | Отношение Prisma |
| `metricFacts` | `ProjectMetricFact[]` | Отношение Prisma |
| `monthlyMetrics` | `ProjectMonthlyMetric[]` | Отношение Prisma |
| `tasks` | `Task[]` | Отношение Prisma |
| `reports` | `Report[]` | Отношение Prisma |
| `source` | `ProjectSource?` | Отношение Prisma |
| `queries` | `SearchQuery[]` | Отношение Prisma |
| `approvals` | `ClientApproval[]` | Отношение Prisma |
| `activityLogs` | `ActivityLog[]` | Отношение Prisma |

Ключи и индексы.

- `Project_clientId_fkey` · `FOREIGN KEY ("clientId") REFERENCES "Client"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `clientId` text NULL. Цель `Client` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Project_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `Project_pkey` · `PRIMARY KEY (id)`.
- `Project_projectTypeId_fkey` · `FOREIGN KEY ("projectTypeId") REFERENCES "ProjectType"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `projectTypeId` text NULL. Цель `ProjectType` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Project_roadmapTemplateId_fkey` · `FOREIGN KEY ("roadmapTemplateId") REFERENCES "RoadmapTemplate"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `roadmapTemplateId` text NULL. Цель `RoadmapTemplate` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE INDEX "Project_clientId_idx" ON public."Project" USING btree ("clientId")`.
- `CREATE INDEX "Project_companyId_status_idx" ON public."Project" USING btree ("companyId", status)`.
- `CREATE INDEX "Project_domain_idx" ON public."Project" USING btree (domain)`.
- `CREATE UNIQUE INDEX "Project_pkey" ON public."Project" USING btree (id)`.
- `CREATE INDEX "Project_projectTypeId_idx" ON public."Project" USING btree ("projectTypeId")`.
- `CREATE INDEX "Project_roadmapTemplateId_idx" ON public."Project" USING btree ("roadmapTemplateId")`.

`targetKpis` — ключи показателей. URL-алиасы разрешаются API, отдельного физического FK нет.

## ProjectRoadmapStage

Рабочий этап карты проекта.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `roadmapTemplateId` | `String?` | `text` NULL |
| `stageTemplateId` | `String?` | `text` NULL |
| `title` | `String` | `text` NOT NULL |
| `monthIndex` | `Int` | `integer` NOT NULL |
| `periodMonth` | `DateTime @db.Date` | `date` NOT NULL |
| `sortOrder` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `items` | `Json     @default("[]")` | `jsonb` NOT NULL DEFAULT `'[]'::jsonb` |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `project` | `Project              @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `tasks` | `Task[]` | Отношение Prisma |
| `roadmapItems` | `ProjectRoadmapItem[]` | Отношение Prisma |

Ключи и индексы.

- `ProjectRoadmapStage_pkey` · `PRIMARY KEY (id)`.
- `ProjectRoadmapStage_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ProjectRoadmapStage_pkey" ON public."ProjectRoadmapStage" USING btree (id)`.
- `CREATE INDEX "ProjectRoadmapStage_projectId_monthIndex_sortOrder_idx" ON public."ProjectRoadmapStage" USING btree ("projectId", "monthIndex", "sortOrder")`.
- `CREATE INDEX "ProjectRoadmapStage_projectId_periodMonth_idx" ON public."ProjectRoadmapStage" USING btree ("projectId", "periodMonth")`.

`roadmapTemplateId/stageTemplateId` — происхождение, исторические ID. `items` — совместимое представление работ со ссылками на шаблон.

## ProjectRoadmapItem

Рабочая строка этапа.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `stageId` | `String` | `text` NOT NULL |
| `sourceTemplateItemId` | `String?` | `text` NULL |
| `title` | `String` | `text` NOT NULL |
| `hours` | `Decimal  @default(0) @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL DEFAULT `0` |
| `role` | `String?` | `text` NULL |
| `sortOrder` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `project` | `Project             @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `stage` | `ProjectRoadmapStage @relation(fields: [stageId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `tasks` | `Task[]` | Отношение Prisma |

Ключи и индексы.

- `ProjectRoadmapItem_pkey` · `PRIMARY KEY (id)`.
- `ProjectRoadmapItem_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ProjectRoadmapItem_stageId_fkey` · `FOREIGN KEY ("stageId") REFERENCES "ProjectRoadmapStage"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `stageId` text NOT NULL. Цель `ProjectRoadmapStage` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ProjectRoadmapItem_pkey" ON public."ProjectRoadmapItem" USING btree (id)`.
- `CREATE INDEX "ProjectRoadmapItem_projectId_idx" ON public."ProjectRoadmapItem" USING btree ("projectId")`.
- `CREATE INDEX "ProjectRoadmapItem_sourceTemplateItemId_idx" ON public."ProjectRoadmapItem" USING btree ("sourceTemplateItemId")`.
- `CREATE INDEX "ProjectRoadmapItem_stageId_sortOrder_idx" ON public."ProjectRoadmapItem" USING btree ("stageId", "sortOrder")`.

`sourceTemplateItemId` — историческое происхождение из RoadmapTaskTemplate.

## ProjectMonthlyPlan

Рабочий месячный план.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `monthlyPlanTemplateId` | `String?` | `text` NULL |
| `name` | `String` | `text` NOT NULL |
| `description` | `String?` | `text` NULL |
| `monthIndex` | `Int` | `integer` NOT NULL |
| `periodMonth` | `DateTime @db.Date` | `date` NOT NULL |
| `sortOrder` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `items` | `Json     @default("[]")` | `jsonb` NOT NULL DEFAULT `'[]'::jsonb` |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `project` | `Project              @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `monthlyPlanTemplate` | `MonthlyPlanTemplate? @relation(fields: [monthlyPlanTemplateId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `tasks` | `Task[]` | Отношение Prisma |

Ключи и индексы.

- `ProjectMonthlyPlan_monthlyPlanTemplateId_fkey` · `FOREIGN KEY ("monthlyPlanTemplateId") REFERENCES "MonthlyPlanTemplate"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `monthlyPlanTemplateId` text NULL. Цель `MonthlyPlanTemplate` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `ProjectMonthlyPlan_pkey` · `PRIMARY KEY (id)`.
- `ProjectMonthlyPlan_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE INDEX "ProjectMonthlyPlan_monthlyPlanTemplateId_idx" ON public."ProjectMonthlyPlan" USING btree ("monthlyPlanTemplateId")`.
- `CREATE UNIQUE INDEX "ProjectMonthlyPlan_pkey" ON public."ProjectMonthlyPlan" USING btree (id)`.
- `CREATE INDEX "ProjectMonthlyPlan_projectId_monthIndex_sortOrder_idx" ON public."ProjectMonthlyPlan" USING btree ("projectId", "monthIndex", "sortOrder")`.
- `CREATE INDEX "ProjectMonthlyPlan_projectId_periodMonth_idx" ON public."ProjectMonthlyPlan" USING btree ("projectId", "periodMonth")`.

`items` — копия строк плана, может хранить `id`, `roadmapTaskTemplateId` и `roadmapItemId`. Шаблон опционален.

## ProjectMember

Проектная роль пользователя.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String      @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `userId` | `String` | `text` NOT NULL |
| `projectRole` | `ProjectRole` | `"ProjectRole"` NOT NULL |
| `project` | `Project @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `user` | `User    @relation(fields: [userId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `ProjectMember_pkey` · `PRIMARY KEY (id)`.
- `ProjectMember_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ProjectMember_userId_fkey` · `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `userId` text NOT NULL. Цель `User` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ProjectMember_pkey" ON public."ProjectMember" USING btree (id)`.
- `CREATE INDEX "ProjectMember_projectId_projectRole_idx" ON public."ProjectMember" USING btree ("projectId", "projectRole")`.
- `CREATE UNIQUE INDEX "ProjectMember_projectId_userId_key" ON public."ProjectMember" USING btree ("projectId", "userId")`.
- `CREATE INDEX "ProjectMember_userId_idx" ON public."ProjectMember" USING btree ("userId")`.

## ProjectMetricPlan

План показателей периода.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `periodMonth` | `DateTime @db.Date` | `date` NOT NULL |
| `targetTraffic` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `targetLeads` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `targetTop10` | `Decimal  @default(0) @db.Decimal(5, 2)` | `numeric(5,2)` NOT NULL DEFAULT `0` |
| `plannedHours` | `Decimal  @default(0) @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL DEFAULT `0` |
| `project` | `Project @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `ProjectMetricPlan_pkey` · `PRIMARY KEY (id)`.
- `ProjectMetricPlan_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ProjectMetricPlan_pkey" ON public."ProjectMetricPlan" USING btree (id)`.
- `CREATE UNIQUE INDEX "ProjectMetricPlan_projectId_periodMonth_key" ON public."ProjectMetricPlan" USING btree ("projectId", "periodMonth")`.

## ProjectMetricFact

Факт показателей периода.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `periodMonth` | `DateTime @db.Date` | `date` NOT NULL |
| `factTraffic` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `factLeads` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `factTop10` | `Decimal  @default(0) @db.Decimal(5, 2)` | `numeric(5,2)` NOT NULL DEFAULT `0` |
| `acceptedTasksCount` | `Int      @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `spentHours` | `Decimal  @default(0) @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL DEFAULT `0` |
| `isManualInput` | `Boolean  @default(true)` | `boolean` NOT NULL DEFAULT `true` |
| `project` | `Project @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `ProjectMetricFact_pkey` · `PRIMARY KEY (id)`.
- `ProjectMetricFact_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ProjectMetricFact_pkey" ON public."ProjectMetricFact" USING btree (id)`.
- `CREATE UNIQUE INDEX "ProjectMetricFact_projectId_periodMonth_key" ON public."ProjectMetricFact" USING btree ("projectId", "periodMonth")`.

## ProjectMonthlyMetric

Совместимое месячное представление.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `month` | `String` | `text` NOT NULL |
| `plannedTraffic` | `Int?` | `integer` NULL |
| `plannedLeads` | `Int?` | `integer` NULL |
| `plannedTop10` | `Float?` | `double precision` NULL |
| `actualTraffic` | `Int?` | `integer` NULL |
| `actualLeads` | `Int?` | `integer` NULL |
| `actualTop10` | `Float?` | `double precision` NULL |
| `updatedAt` | `DateTime @updatedAt` | `timestamp(3) without time zone` NOT NULL |
| `project` | `Project @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `ProjectMonthlyMetric_pkey` · `PRIMARY KEY (id)`.
- `ProjectMonthlyMetric_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ProjectMonthlyMetric_pkey" ON public."ProjectMonthlyMetric" USING btree (id)`.
- `CREATE INDEX "ProjectMonthlyMetric_projectId_month_idx" ON public."ProjectMonthlyMetric" USING btree ("projectId", month)`.
- `CREATE UNIQUE INDEX "ProjectMonthlyMetric_projectId_month_key" ON public."ProjectMonthlyMetric" USING btree ("projectId", month)`.

## CompanyIntegration

Настройки сервиса компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String             @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `serviceType` | `IntegrationService` | `"IntegrationService"` NOT NULL |
| `status` | `IntegrationStatus  @default(DISCONNECTED)` | `"IntegrationStatus"` NOT NULL DEFAULT `'DISCONNECTED'::"IntegrationStatus"` |
| `config` | `Json?` | `jsonb` NULL |
| `lastSyncedAt` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `company` | `Company @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `CompanyIntegration_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CompanyIntegration_pkey` · `PRIMARY KEY (id)`.
- `CREATE UNIQUE INDEX "CompanyIntegration_companyId_serviceType_key" ON public."CompanyIntegration" USING btree ("companyId", "serviceType")`.
- `CREATE UNIQUE INDEX "CompanyIntegration_pkey" ON public."CompanyIntegration" USING btree (id)`.
- `CREATE INDEX "CompanyIntegration_status_idx" ON public."CompanyIntegration" USING btree (status)`.

`config` — legacy JSON. Возможны проектные ID и чувствительная конфигурация. Значения не извлекались в документы.

## Subscription

Текущее состояние подписки.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String             @id @default(uuid())` | `text` NOT NULL |
| `companyId` | `String             @unique` | `text` NOT NULL |
| `company` | `Company            @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `plan` | `PlanTier           @default(TRIAL)` | `"PlanTier"` NOT NULL DEFAULT `'TRIAL'::"PlanTier"` |
| `status` | `SubscriptionStatus @default(ACTIVE)` | `"SubscriptionStatus"` NOT NULL DEFAULT `'ACTIVE'::"SubscriptionStatus"` |
| `maxProjects` | `Int                @default(5)` | `integer` NOT NULL DEFAULT `5` |
| `maxMembers` | `Int                @default(5)` | `integer` NOT NULL DEFAULT `5` |
| `startsAt` | `DateTime           @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `expiresAt` | `DateTime` | `timestamp(3) without time zone` NOT NULL |
| `autoRenew` | `Boolean            @default(true)` | `boolean` NOT NULL DEFAULT `true` |
| `createdAt` | `DateTime           @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `updatedAt` | `DateTime           @updatedAt` | `timestamp(3) without time zone` NOT NULL |
| `invoices` | `Invoice[]` | Отношение Prisma |

Ключи и индексы.

- `Subscription_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `Subscription_pkey` · `PRIMARY KEY (id)`.
- `CREATE UNIQUE INDEX "Subscription_companyId_key" ON public."Subscription" USING btree ("companyId")`.
- `CREATE UNIQUE INDEX "Subscription_pkey" ON public."Subscription" USING btree (id)`.

`plan` — enum, конкретные исторические условия по одному названию тарифа восстановить нельзя.

## Invoice

Счёт подписки.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String       @id @default(uuid())` | `text` NOT NULL |
| `subscriptionId` | `String` | `text` NOT NULL |
| `subscription` | `Subscription @relation(fields: [subscriptionId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `amount` | `Int` | `integer` NOT NULL |
| `status` | `String       @default("PAID")` | `text` NOT NULL DEFAULT `'PAID'::text` |
| `description` | `String` | `text` NOT NULL |
| `paidAt` | `DateTime?    @default(now())` | `timestamp(3) without time zone` NULL DEFAULT `CURRENT_TIMESTAMP` |
| `createdAt` | `DateTime     @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |

Ключи и индексы.

- `Invoice_pkey` · `PRIMARY KEY (id)`.
- `Invoice_subscriptionId_fkey` · `FOREIGN KEY ("subscriptionId") REFERENCES "Subscription"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `subscriptionId` text NOT NULL. Цель `Subscription` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "Invoice_pkey" ON public."Invoice" USING btree (id)`.
- `CREATE INDEX "Invoice_subscriptionId_idx" ON public."Invoice" USING btree ("subscriptionId")`.

## ProjectSource

Выбранные ресурсы проекта.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String    @id @default(uuid())` | `text` NOT NULL |
| `projectId` | `String    @unique` | `text` NOT NULL |
| `project` | `Project   @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `metrikaCounter` | `String?` | `text` NULL |
| `goalIds` | `String[]` | `text[]` NULL |
| `searchEngine` | `String?   @default("YANDEX")` | `text` NULL DEFAULT `'YANDEX'::text` |
| `regionId` | `Int?` | `integer` NULL |
| `isAutoSync` | `Boolean   @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `lastSyncAt` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `createdAt` | `DateTime  @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `updatedAt` | `DateTime  @updatedAt` | `timestamp(3) without time zone` NOT NULL |

Ключи и индексы.

- `ProjectSource_pkey` · `PRIMARY KEY (id)`.
- `ProjectSource_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ProjectSource_pkey" ON public."ProjectSource" USING btree (id)`.
- `CREATE UNIQUE INDEX "ProjectSource_projectId_key" ON public."ProjectSource" USING btree ("projectId")`.

`metrikaCounter`, `goalIds`, `regionId` — внешние идентификаторы.

## SearchQuery

Поисковая фраза проекта.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String                @id @default(uuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `project` | `Project               @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `query` | `String` | `text` NOT NULL |
| `targetUrl` | `String?` | `text` NULL |
| `frequency` | `Int?` | `integer` NULL |
| `isMarker` | `Boolean               @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `createdAt` | `DateTime              @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `positions` | `SearchQueryPosition[]` | Отношение Prisma |

Ключи и индексы.

- `SearchQuery_pkey` · `PRIMARY KEY (id)`.
- `SearchQuery_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "SearchQuery_pkey" ON public."SearchQuery" USING btree (id)`.
- `CREATE INDEX "SearchQuery_projectId_idx" ON public."SearchQuery" USING btree ("projectId")`.
- `CREATE INDEX "SearchQuery_projectId_isMarker_idx" ON public."SearchQuery" USING btree ("projectId", "isMarker")`.

## SearchQueryPosition

Измерение позиции фразы.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String      @id @default(uuid())` | `text` NOT NULL |
| `queryId` | `String` | `text` NOT NULL |
| `searchQuery` | `SearchQuery @relation(fields: [queryId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `engine` | `String` | `text` NOT NULL |
| `position` | `Int` | `integer` NOT NULL |
| `checkedAt` | `DateTime    @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |

Ключи и индексы.

- `SearchQueryPosition_pkey` · `PRIMARY KEY (id)`.
- `SearchQueryPosition_queryId_fkey` · `FOREIGN KEY ("queryId") REFERENCES "SearchQuery"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `queryId` text NOT NULL. Цель `SearchQuery` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "SearchQueryPosition_pkey" ON public."SearchQueryPosition" USING btree (id)`.
- `CREATE INDEX "SearchQueryPosition_queryId_checkedAt_idx" ON public."SearchQueryPosition" USING btree ("queryId", "checkedAt")`.

## Task

Рабочая задача.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String              @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `roadmapStageId` | `String?` | `text` NULL |
| `roadmapItemId` | `String?` | `text` NULL |
| `monthlyPlanId` | `String?` | `text` NULL |
| `planMonth` | `String?` | `text` NULL |
| `categoryId` | `String?` | `text` NULL |
| `workflowStatusId` | `String?` | `text` NULL |
| `creatorId` | `String?` | `text` NULL |
| `assigneeId` | `String?` | `text` NULL |
| `parentTaskId` | `String?` | `text` NULL |
| `title` | `String` | `text` NOT NULL |
| `description` | `String?             @db.Text` | `text` NULL |
| `lifecycleStatus` | `TaskLifecycleStatus @default(PLANNED)` | `"TaskLifecycleStatus"` NOT NULL DEFAULT `'PLANNED'::"TaskLifecycleStatus"` |
| `plannedHours` | `Decimal             @default(0) @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL DEFAULT `0` |
| `actualHours` | `Decimal             @default(0) @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL DEFAULT `0` |
| `deadline` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `isInReport` | `Boolean             @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `reportNote` | `String?             @db.Text` | `text` NULL |
| `reviewComment` | `String?             @db.Text` | `text` NULL |
| `sortOrder` | `Int                 @default(0)` | `integer` NOT NULL DEFAULT `0` |
| `createdAt` | `DateTime            @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `updatedAt` | `DateTime            @updatedAt` | `timestamp(3) without time zone` NOT NULL |
| `project` | `Project              @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `roadmapStage` | `ProjectRoadmapStage? @relation(fields: [roadmapStageId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `roadmapItem` | `ProjectRoadmapItem?  @relation(fields: [roadmapItemId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `monthlyPlan` | `ProjectMonthlyPlan?  @relation(fields: [monthlyPlanId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `category` | `WorkflowCategory?    @relation(fields: [categoryId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `workflowStatus` | `WorkflowStatus?      @relation(fields: [workflowStatusId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `creator` | `User?                @relation("TaskCreator", fields: [creatorId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `assignee` | `User?                @relation("TaskPrimaryAssignee", fields: [assigneeId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `parentTask` | `Task?                @relation("TaskSubtasks", fields: [parentTaskId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `subtasks` | `Task[]               @relation("TaskSubtasks")` | Отношение Prisma |
| `assignees` | `TaskAssignee[]` | Отношение Prisma |
| `comments` | `TaskComment[]` | Отношение Prisma |
| `timeLogs` | `TaskTimeLog[]` | Отношение Prisma |
| `statusHistory` | `TaskStatusHistory[]` | Отношение Prisma |
| `reportLinks` | `ReportTask[]` | Отношение Prisma |
| `approvals` | `ClientApproval[]` | Отношение Prisma |
| `activityLogs` | `ActivityLog[]` | Отношение Prisma |

Ключи и индексы.

- `Task_assigneeId_fkey` · `FOREIGN KEY ("assigneeId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `assigneeId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Task_categoryId_fkey` · `FOREIGN KEY ("categoryId") REFERENCES "WorkflowCategory"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `categoryId` text NULL. Цель `WorkflowCategory` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Task_creatorId_fkey` · `FOREIGN KEY ("creatorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `creatorId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Task_monthlyPlanId_fkey` · `FOREIGN KEY ("monthlyPlanId") REFERENCES "ProjectMonthlyPlan"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `monthlyPlanId` text NULL. Цель `ProjectMonthlyPlan` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Task_parentTaskId_fkey` · `FOREIGN KEY ("parentTaskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `parentTaskId` text NULL. Цель `Task` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Task_pkey` · `PRIMARY KEY (id)`.
- `Task_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `Task_roadmapItemId_fkey` · `FOREIGN KEY ("roadmapItemId") REFERENCES "ProjectRoadmapItem"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `roadmapItemId` text NULL. Цель `ProjectRoadmapItem` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Task_roadmapStageId_fkey` · `FOREIGN KEY ("roadmapStageId") REFERENCES "ProjectRoadmapStage"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `roadmapStageId` text NULL. Цель `ProjectRoadmapStage` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `Task_workflowStatusId_fkey` · `FOREIGN KEY ("workflowStatusId") REFERENCES "WorkflowStatus"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `workflowStatusId` text NULL. Цель `WorkflowStatus` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE INDEX "Task_assigneeId_idx" ON public."Task" USING btree ("assigneeId")`.
- `CREATE INDEX "Task_categoryId_idx" ON public."Task" USING btree ("categoryId")`.
- `CREATE INDEX "Task_creatorId_idx" ON public."Task" USING btree ("creatorId")`.
- `CREATE INDEX "Task_deadline_idx" ON public."Task" USING btree (deadline)`.
- `CREATE INDEX "Task_isInReport_idx" ON public."Task" USING btree ("isInReport")`.
- `CREATE INDEX "Task_monthlyPlanId_idx" ON public."Task" USING btree ("monthlyPlanId")`.
- `CREATE INDEX "Task_parentTaskId_idx" ON public."Task" USING btree ("parentTaskId")`.
- `CREATE UNIQUE INDEX "Task_pkey" ON public."Task" USING btree (id)`.
- `CREATE INDEX "Task_projectId_lifecycleStatus_idx" ON public."Task" USING btree ("projectId", "lifecycleStatus")`.
- `CREATE INDEX "Task_projectId_planMonth_idx" ON public."Task" USING btree ("projectId", "planMonth")`.
- `CREATE INDEX "Task_roadmapItemId_idx" ON public."Task" USING btree ("roadmapItemId")`.
- `CREATE INDEX "Task_roadmapStageId_idx" ON public."Task" USING btree ("roadmapStageId")`.
- `CREATE INDEX "Task_workflowStatusId_idx" ON public."Task" USING btree ("workflowStatusId")`.

`planMonth` — строковый период, может существовать без monthlyPlanId. Согласованность этапа, работы, процесса и проекта в исходном состоянии частично проверяется API.

## TaskAssignee

Дополнительные назначения.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String @id @default(cuid())` | `text` NOT NULL |
| `taskId` | `String` | `text` NOT NULL |
| `userId` | `String` | `text` NOT NULL |
| `task` | `Task @relation(fields: [taskId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `user` | `User @relation(fields: [userId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `TaskAssignee_pkey` · `PRIMARY KEY (id)`.
- `TaskAssignee_taskId_fkey` · `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `taskId` text NOT NULL. Цель `Task` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `TaskAssignee_userId_fkey` · `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `userId` text NOT NULL. Цель `User` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "TaskAssignee_pkey" ON public."TaskAssignee" USING btree (id)`.
- `CREATE UNIQUE INDEX "TaskAssignee_taskId_userId_key" ON public."TaskAssignee" USING btree ("taskId", "userId")`.
- `CREATE INDEX "TaskAssignee_userId_idx" ON public."TaskAssignee" USING btree ("userId")`.

## TaskComment

Комментарий задачи.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `taskId` | `String` | `text` NOT NULL |
| `authorId` | `String?` | `text` NULL |
| `text` | `String   @db.Text` | `text` NOT NULL |
| `isInternal` | `Boolean  @default(true)` | `boolean` NOT NULL DEFAULT `true` |
| `isReportNote` | `Boolean  @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `attachments` | `Json?` | `jsonb` NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `task` | `Task  @relation(fields: [taskId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `author` | `User? @relation(fields: [authorId], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `TaskComment_authorId_fkey` · `FOREIGN KEY ("authorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `authorId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `TaskComment_pkey` · `PRIMARY KEY (id)`.
- `TaskComment_taskId_fkey` · `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `taskId` text NOT NULL. Цель `Task` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE INDEX "TaskComment_authorId_idx" ON public."TaskComment" USING btree ("authorId")`.
- `CREATE INDEX "TaskComment_isReportNote_idx" ON public."TaskComment" USING btree ("isReportNote")`.
- `CREATE UNIQUE INDEX "TaskComment_pkey" ON public."TaskComment" USING btree (id)`.
- `CREATE INDEX "TaskComment_taskId_createdAt_idx" ON public."TaskComment" USING btree ("taskId", "createdAt")`.

`attachments` — метаданные файлов и URL.

## TaskTimeLog

Фактические часы.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `taskId` | `String` | `text` NOT NULL |
| `userId` | `String?` | `text` NULL |
| `hours` | `Decimal  @db.Decimal(8, 2)` | `numeric(8,2)` NOT NULL |
| `comment` | `String?` | `text` NULL |
| `loggedAt` | `DateTime` | `timestamp(3) without time zone` NOT NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `task` | `Task  @relation(fields: [taskId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `user` | `User? @relation(fields: [userId], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `TaskTimeLog_pkey` · `PRIMARY KEY (id)`.
- `TaskTimeLog_taskId_fkey` · `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `taskId` text NOT NULL. Цель `Task` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `TaskTimeLog_userId_fkey` · `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `userId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "TaskTimeLog_pkey" ON public."TaskTimeLog" USING btree (id)`.
- `CREATE INDEX "TaskTimeLog_taskId_loggedAt_idx" ON public."TaskTimeLog" USING btree ("taskId", "loggedAt")`.
- `CREATE INDEX "TaskTimeLog_userId_idx" ON public."TaskTimeLog" USING btree ("userId")`.

## TaskStatusHistory

История lifecycle.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String               @id @default(cuid())` | `text` NOT NULL |
| `taskId` | `String` | `text` NOT NULL |
| `changedById` | `String?` | `text` NULL |
| `oldStatus` | `TaskLifecycleStatus?` | `"TaskLifecycleStatus"` NULL |
| `newStatus` | `TaskLifecycleStatus` | `"TaskLifecycleStatus"` NOT NULL |
| `reason` | `String?` | `text` NULL |
| `createdAt` | `DateTime             @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `task` | `Task  @relation(fields: [taskId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `changedBy` | `User? @relation(fields: [changedById], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `TaskStatusHistory_changedById_fkey` · `FOREIGN KEY ("changedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `changedById` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `TaskStatusHistory_pkey` · `PRIMARY KEY (id)`.
- `TaskStatusHistory_taskId_fkey` · `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `taskId` text NOT NULL. Цель `Task` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE INDEX "TaskStatusHistory_changedById_idx" ON public."TaskStatusHistory" USING btree ("changedById")`.
- `CREATE UNIQUE INDEX "TaskStatusHistory_pkey" ON public."TaskStatusHistory" USING btree (id)`.
- `CREATE INDEX "TaskStatusHistory_taskId_createdAt_idx" ON public."TaskStatusHistory" USING btree ("taskId", "createdAt")`.

## Report

Отчёт проекта за период.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String       @id @default(cuid())` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `periodMonth` | `DateTime     @db.Date` | `date` NOT NULL |
| `month` | `String` | `text` NOT NULL |
| `title` | `String` | `text` NOT NULL |
| `status` | `ReportStatus @default(DRAFT)` | `"ReportStatus"` NOT NULL DEFAULT `'DRAFT'::"ReportStatus"` |
| `publicToken` | `String       @unique @default(uuid())` | `text` NOT NULL |
| `summaryText` | `String?      @db.Text` | `text` NULL |
| `snapshot` | `Json         @default("{}")` | `jsonb` NOT NULL DEFAULT `'{}'::jsonb` |
| `sentAt` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `sentToEmail` | `String?` | `text` NULL |
| `approvedAt` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `createdAt` | `DateTime     @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `updatedAt` | `DateTime     @updatedAt` | `timestamp(3) without time zone` NOT NULL |
| `project` | `Project      @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `company` | `Company      @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `includedTasks` | `ReportTask[]` | Отношение Prisma |

Ключи и индексы.

- `Report_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `Report_pkey` · `PRIMARY KEY (id)`.
- `Report_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE INDEX "Report_companyId_status_idx" ON public."Report" USING btree ("companyId", status)`.
- `CREATE UNIQUE INDEX "Report_pkey" ON public."Report" USING btree (id)`.
- `CREATE UNIQUE INDEX "Report_projectId_month_key" ON public."Report" USING btree ("projectId", month)`.
- `CREATE UNIQUE INDEX "Report_projectId_periodMonth_key" ON public."Report" USING btree ("projectId", "periodMonth")`.
- `CREATE INDEX "Report_publicToken_idx" ON public."Report" USING btree ("publicToken")`.
- `CREATE UNIQUE INDEX "Report_publicToken_key" ON public."Report" USING btree ("publicToken")`.
- `CREATE INDEX "Report_status_idx" ON public."Report" USING btree (status)`.

`snapshot` может хранить исторические ID задач. `publicToken` — отдельный токен. `sentToEmail` — исторический адрес.

## ReportTask

Задача, включённая в отчёт.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String @id @default(cuid())` | `text` NOT NULL |
| `reportId` | `String` | `text` NOT NULL |
| `taskId` | `String` | `text` NOT NULL |
| `report` | `Report @relation(fields: [reportId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `task` | `Task   @relation(fields: [taskId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `ReportTask_pkey` · `PRIMARY KEY (id)`.
- `ReportTask_reportId_fkey` · `FOREIGN KEY ("reportId") REFERENCES "Report"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `reportId` text NOT NULL. Цель `Report` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ReportTask_taskId_fkey` · `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `taskId` text NOT NULL. Цель `Task` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ReportTask_pkey" ON public."ReportTask" USING btree (id)`.
- `CREATE UNIQUE INDEX "ReportTask_reportId_taskId_key" ON public."ReportTask" USING btree ("reportId", "taskId")`.
- `CREATE INDEX "ReportTask_taskId_idx" ON public."ReportTask" USING btree ("taskId")`.

## Notification

Уведомление пользователя в компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String           @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `userId` | `String` | `text` NOT NULL |
| `type` | `NotificationType` | `"NotificationType"` NOT NULL |
| `title` | `String` | `text` NOT NULL |
| `message` | `String` | `text` NOT NULL |
| `link` | `String?` | `text` NULL |
| `isRead` | `Boolean          @default(false)` | `boolean` NOT NULL DEFAULT `false` |
| `createdAt` | `DateTime         @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `user` | `User    @relation(fields: [userId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `Notification_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `Notification_pkey` · `PRIMARY KEY (id)`.
- `Notification_userId_fkey` · `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `userId` text NOT NULL. Цель `User` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE INDEX "Notification_companyId_userId_isRead_idx" ON public."Notification" USING btree ("companyId", "userId", "isRead")`.
- `CREATE UNIQUE INDEX "Notification_pkey" ON public."Notification" USING btree (id)`.
- `CREATE INDEX "Notification_type_idx" ON public."Notification" USING btree (type)`.
- `CREATE INDEX "Notification_userId_createdAt_idx" ON public."Notification" USING btree ("userId", "createdAt")`.
- `CREATE INDEX "Notification_userId_isRead_createdAt_idx" ON public."Notification" USING btree ("userId", "isRead", "createdAt")`.

`link` — строковый маршрут, не источник полномочий или FK.

## ClientApproval

Клиентское согласование.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String         @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `projectId` | `String` | `text` NOT NULL |
| `taskId` | `String?` | `text` NULL |
| `requestedById` | `String?` | `text` NULL |
| `respondedById` | `String?` | `text` NULL |
| `title` | `String` | `text` NOT NULL |
| `description` | `String?        @db.Text` | `text` NULL |
| `status` | `ApprovalStatus @default(PENDING)` | `"ApprovalStatus"` NOT NULL DEFAULT `'PENDING'::"ApprovalStatus"` |
| `clientComment` | `String?        @db.Text` | `text` NULL |
| `dueDate` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `respondedAt` | `DateTime?` | `timestamp(3) without time zone` NULL |
| `createdAt` | `DateTime       @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `updatedAt` | `DateTime       @updatedAt` | `timestamp(3) without time zone` NOT NULL |
| `company` | `Company @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `project` | `Project @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `task` | `Task?   @relation(fields: [taskId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `requestedBy` | `User?   @relation("ApprovalRequester", fields: [requestedById], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `respondedBy` | `User?   @relation("ApprovalResponder", fields: [respondedById], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `ClientApproval_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ClientApproval_pkey` · `PRIMARY KEY (id)`.
- `ClientApproval_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NOT NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ClientApproval_requestedById_fkey` · `FOREIGN KEY ("requestedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `requestedById` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `ClientApproval_respondedById_fkey` · `FOREIGN KEY ("respondedById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `respondedById` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `ClientApproval_taskId_fkey` · `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `taskId` text NULL. Цель `Task` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE INDEX "ClientApproval_companyId_status_idx" ON public."ClientApproval" USING btree ("companyId", status)`.
- `CREATE UNIQUE INDEX "ClientApproval_pkey" ON public."ClientApproval" USING btree (id)`.
- `CREATE INDEX "ClientApproval_projectId_status_idx" ON public."ClientApproval" USING btree ("projectId", status)`.
- `CREATE INDEX "ClientApproval_taskId_idx" ON public."ClientApproval" USING btree ("taskId")`.

## ActivityLog

История действий и полиморфные ссылки.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `projectId` | `String?` | `text` NULL |
| `taskId` | `String?` | `text` NULL |
| `actorId` | `String?` | `text` NULL |
| `action` | `String` | `text` NOT NULL |
| `entity` | `String` | `text` NOT NULL |
| `entityId` | `String?` | `text` NULL |
| `summary` | `String` | `text` NOT NULL |
| `metadata` | `Json?` | `jsonb` NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `company` | `Company  @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `project` | `Project? @relation(fields: [projectId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `task` | `Task?    @relation(fields: [taskId], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `actor` | `User?    @relation("ActivityActor", fields: [actorId], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `ActivityLog_actorId_fkey` · `FOREIGN KEY ("actorId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `actorId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `ActivityLog_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ActivityLog_pkey` · `PRIMARY KEY (id)`.
- `ActivityLog_projectId_fkey` · `FOREIGN KEY ("projectId") REFERENCES "Project"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `projectId` text NULL. Цель `Project` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ActivityLog_taskId_fkey` · `FOREIGN KEY ("taskId") REFERENCES "Task"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `taskId` text NULL. Цель `Task` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE INDEX "ActivityLog_actorId_idx" ON public."ActivityLog" USING btree ("actorId")`.
- `CREATE INDEX "ActivityLog_companyId_createdAt_idx" ON public."ActivityLog" USING btree ("companyId", "createdAt")`.
- `CREATE UNIQUE INDEX "ActivityLog_pkey" ON public."ActivityLog" USING btree (id)`.
- `CREATE INDEX "ActivityLog_projectId_createdAt_idx" ON public."ActivityLog" USING btree ("projectId", "createdAt")`.
- `CREATE INDEX "ActivityLog_taskId_createdAt_idx" ON public."ActivityLog" USING btree ("taskId", "createdAt")`.

`entity/entityId` — полиморфная историческая ссылка, `metadata` может хранить ссылки исходного события.

## ChatRoom

Диалог компании.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String       @id @default(cuid())` | `text` NOT NULL |
| `companyId` | `String` | `text` NOT NULL |
| `type` | `ChatRoomType @default(DIRECT)` | `"ChatRoomType"` NOT NULL DEFAULT `'DIRECT'::"ChatRoomType"` |
| `title` | `String?` | `text` NULL |
| `createdById` | `String?` | `text` NULL |
| `createdAt` | `DateTime     @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `updatedAt` | `DateTime     @updatedAt` | `timestamp(3) without time zone` NOT NULL |
| `company` | `Company       @relation(fields: [companyId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `createdBy` | `User?         @relation("ChatRoomCreator", fields: [createdById], references: [id], onDelete: SetNull)` | Отношение Prisma |
| `members` | `ChatMember[]` | Отношение Prisma |
| `messages` | `ChatMessage[]` | Отношение Prisma |

Ключи и индексы.

- `ChatRoom_companyId_fkey` · `FOREIGN KEY ("companyId") REFERENCES "Company"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `companyId` text NOT NULL. Цель `Company` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ChatRoom_createdById_fkey` · `FOREIGN KEY ("createdById") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `createdById` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `ChatRoom_pkey` · `PRIMARY KEY (id)`.
- `CREATE INDEX "ChatRoom_companyId_updatedAt_idx" ON public."ChatRoom" USING btree ("companyId", "updatedAt")`.
- `CREATE UNIQUE INDEX "ChatRoom_pkey" ON public."ChatRoom" USING btree (id)`.

## ChatMember

Участник диалога.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String         @id @default(cuid())` | `text` NOT NULL |
| `roomId` | `String` | `text` NOT NULL |
| `userId` | `String` | `text` NOT NULL |
| `role` | `ChatMemberRole @default(MEMBER)` | `"ChatMemberRole"` NOT NULL DEFAULT `'MEMBER'::"ChatMemberRole"` |
| `lastReadAt` | `DateTime       @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `room` | `ChatRoom @relation(fields: [roomId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `user` | `User     @relation(fields: [userId], references: [id], onDelete: Cascade)` | Отношение Prisma |

Ключи и индексы.

- `ChatMember_pkey` · `PRIMARY KEY (id)`.
- `ChatMember_roomId_fkey` · `FOREIGN KEY ("roomId") REFERENCES "ChatRoom"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `roomId` text NOT NULL. Цель `ChatRoom` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ChatMember_userId_fkey` · `FOREIGN KEY ("userId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `userId` text NOT NULL. Цель `User` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ChatMember_pkey" ON public."ChatMember" USING btree (id)`.
- `CREATE UNIQUE INDEX "ChatMember_roomId_userId_key" ON public."ChatMember" USING btree ("roomId", "userId")`.
- `CREATE INDEX "ChatMember_userId_idx" ON public."ChatMember" USING btree ("userId")`.

## ChatMessage

Сообщение диалога.

| Поле | Prisma | PostgreSQL и SQL DEFAULT |
| --- | --- | --- |
| `id` | `String   @id @default(cuid())` | `text` NOT NULL |
| `roomId` | `String` | `text` NOT NULL |
| `senderId` | `String?` | `text` NULL |
| `text` | `String   @db.Text` | `text` NOT NULL |
| `attachments` | `Json?` | `jsonb` NULL |
| `createdAt` | `DateTime @default(now())` | `timestamp(3) without time zone` NOT NULL DEFAULT `CURRENT_TIMESTAMP` |
| `room` | `ChatRoom @relation(fields: [roomId], references: [id], onDelete: Cascade)` | Отношение Prisma |
| `sender` | `User?    @relation("ChatMessageSender", fields: [senderId], references: [id], onDelete: SetNull)` | Отношение Prisma |

Ключи и индексы.

- `ChatMessage_pkey` · `PRIMARY KEY (id)`.
- `ChatMessage_roomId_fkey` · `FOREIGN KEY ("roomId") REFERENCES "ChatRoom"(id) ON UPDATE CASCADE ON DELETE CASCADE`. Источник `roomId` text NOT NULL. Цель `ChatRoom` (`id` text NOT NULL). ON DELETE CASCADE, ON UPDATE CASCADE.
- `ChatMessage_senderId_fkey` · `FOREIGN KEY ("senderId") REFERENCES "User"(id) ON UPDATE CASCADE ON DELETE SET NULL`. Источник `senderId` text NULL. Цель `User` (`id` text NOT NULL). ON DELETE SET NULL, ON UPDATE CASCADE.
- `CREATE UNIQUE INDEX "ChatMessage_pkey" ON public."ChatMessage" USING btree (id)`.
- `CREATE INDEX "ChatMessage_roomId_createdAt_idx" ON public."ChatMessage" USING btree ("roomId", "createdAt")`.
- `CREATE INDEX "ChatMessage_senderId_idx" ON public."ChatMessage" USING btree ("senderId")`.

`attachments` — метаданные файлов. Принадлежность отправителя к комнате проверяет API.

## Enum и значения

- `ApprovalStatus` · `PENDING`, `APPROVED`, `REJECTED`.
- `BriefFieldType` · `TEXT`, `SELECT`, `CHECKBOX`, `RADIO`.
- `BriefStatus` · `DRAFT`, `SENT`, `COMPLETED`.
- `ChatMemberRole` · `ADMIN`, `MEMBER`.
- `ChatRoomType` · `DIRECT`, `GROUP`.
- `ClientStatus` · `ACTIVE`, `PAUSED`, `LEAD`.
- `IntegrationService` · `YANDEX_METRIKA`, `YANDEX_WEBMASTER`, `GOOGLE_ANALYTICS`, `GOOGLE_SEARCH_CONSOLE`, `CALLIBRI`, `AMOCRM`.
- `IntegrationStatus` · `CONNECTED`, `DISCONNECTED`, `ERROR`.
- `InvitationStatus` · `PENDING`, `ACCEPTED`, `EXPIRED`.
- `NotificationType` · `TASK_ASSIGNED`, `TASK_SUBMITTED`, `TASK_REWORK`, `TASK_DONE`, `TASK_COMMENT`, `REPORT_READY`.
- `PlanTier` · `TRIAL`, `START`, `PRO`, `AGENCY`.
- `ProjectRole` · `PM`, `SEO_LEAD`, `EXECUTOR`, `GUEST`.
- `ProjectStatus` · `ACTIVE`, `ARCHIVED`, `ON_HOLD`.
- `ReportStatus` · `DRAFT`, `ON_REVIEW`, `SENT`, `APPROVED`.
- `Role` · `owner`, `seo_head`, `mgr_head`, `pm`, `employee`, `contractor`, `client`.
- `SubscriptionStatus` · `ACTIVE`, `PAST_DUE`, `CANCELED`, `EXPIRED`.
- `TaskLifecycleStatus` · `PLANNED`, `IN_PROGRESS`, `ON_REVIEW`, `WAITING_CLIENT`, `DONE`.

## Миграции исходного снимка

- `20261104061006_init` · `a1126e41987050497db79345dffe525d9c0471fd53ea83766ce7fbf067cadbbc`.
- `20261104140452_add_names_to_invitation` · `5e09596adbfc101871a622593c7acfa1479b79f638c4154c6f4fd737027bcabf`.
- `20261104145020_add_sources_and_search_queries` · `c96ca1f2f5b0a159aa4162661891a90fae7891042fc0aeda1f9d1ec97d09cc0a`.
- `20261104154330_add_subscriptions_and_invoices` · `3f53d03a00b8d194221b26b78623a236293b1017d69ba7d24a948ff86e92ae39`.
- `20261104164500_add_reports_and_snapshots` · `afb40a2adcb7c44fc5f6aba6d1c4c76cd894d128f7edddb04bcb7587f67f91d0`.
- `20261104170500_add_notifications_system` · `dfecf7a1b01ba932ee0d389a717c0d75438bc229d0f440befc397658469a2189`.
- `20261104172000_add_roadmap_work_role` · `bdfaa3f4d4fc990cdcffc442f9a03fa1ad0f67c932f4e4e9cb896887021be951`.
- `20261104221000_sync_project_type_color` · `5072d4a7ca43ffa19823eaba193ad613f88613bd060a9088737ebda998e5891c`.
- `20261125191704_add_missing_domain_models_and_roadmap_plans` · `2eb69bfb7f52c7a7c9e3f275a13c6759840ef4903065fd143964f4dbdbeae3e8`.
- `20261126053944_add_project_rate_member_dept_amocrm` · `e4208365cf01e54b9e6fa3582b21fc2fe47c212ef4c44472db3639edf143edd9`.
- `20261127180054_add_client_brief_questions` · `3d388da418b5f4ea171cc2b88b79fec0f24fa39ae5f9f539043f1ff15c464197`.
- `20261127200514_add_client_documents` · `44fd9d0baf31b29b41315298d42f9237f6bd6e616e7a6a8ba32dd8f9b4551fb1`.
- `20261128114023_add_client_comments` · `86430e57c1239de5c6ca6032727de220eb6ebeb6d609fb8af576b13cc53092af`.
- `20261128115322_add_internal_chat` · `c656d56c0c0ed0dd0a15312bacb6fd4312afbd39c3f3bc07f7ae5250775c11f8`.
- `20261128190205_add_roadmap_items_and_task_plan_month` · `a20a18cdb71096e6e6d195fb4f8732b00d35809704d4ae4047fdd9df7e458e04`.
- `20261129084729_add_project_monthly_metrics` · `3f27ae5e03db2265433f6e3b44cd82091d50bc919d04c4281d329a037f967b5b`.

Итого 49 таблиц, 575 полей Prisma, 399 физических колонок, 88 FK и 160 индексов включая уникальные и PK.
