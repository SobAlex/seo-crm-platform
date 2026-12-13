ALTER TABLE "Report" ADD COLUMN "dueAt" TIMESTAMPTZ(3);
ALTER TABLE "CalendarEvent" ADD COLUMN "createdById" TEXT, ADD COLUMN "canceledAt" TIMESTAMPTZ(3);
ALTER TABLE "Notification" ADD COLUMN "eventKey" TEXT, ADD COLUMN "actorId" TEXT, ADD COLUMN category TEXT, ADD COLUMN "objectId" TEXT;
CREATE UNIQUE INDEX "Notification_companyId_userId_eventKey_key" ON "Notification" ("companyId", "userId", "eventKey");

ALTER TYPE "NotificationType" ADD VALUE 'TASK_PARTICIPANTS';
ALTER TYPE "NotificationType" ADD VALUE 'TASK_DEADLINE';
ALTER TYPE "NotificationType" ADD VALUE 'TASK_REASSIGNMENT';
ALTER TYPE "NotificationType" ADD VALUE 'BRIEF_COMPLETED';
ALTER TYPE "NotificationType" ADD VALUE 'CHAT_MESSAGE';
ALTER TYPE "NotificationType" ADD VALUE 'CALENDAR_REMINDER';
