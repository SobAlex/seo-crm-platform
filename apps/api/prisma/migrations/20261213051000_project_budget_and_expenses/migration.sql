BEGIN;
CREATE TYPE "ProjectExpenseCategory" AS ENUM ('DEVELOPMENT','COPYWRITING','PROMOTION','SERVICES','DESIGN','OTHER');
CREATE TYPE "ProjectExpenseSource" AS ENUM ('PROJECT_BUDGET','CLIENT_SEPARATE');
ALTER TYPE "WorkspaceFileScope" ADD VALUE 'EXPENSE';

CREATE TABLE "ProjectBudgetPeriod" (
  "companyId" text NOT NULL,
  "projectId" text NOT NULL,
  "periodMonth" date NOT NULL CHECK (EXTRACT(DAY FROM "periodMonth") = 1),
  budget decimal(12,2) CHECK (budget >= 0),
  "hourlyRate" decimal(10,2) CHECK ("hourlyRate" >= 0),
  currency char(3) NOT NULL DEFAULT 'RUB' CHECK (currency = 'RUB'),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("companyId", "projectId", "periodMonth"),
  FOREIGN KEY ("companyId","projectId") REFERENCES "Project" ("companyId",id) ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE TABLE "ProjectExpense" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "companyId" text NOT NULL,
  "projectId" text NOT NULL,
  "periodMonth" date NOT NULL,
  "taskId" text,
  "incurredOn" date NOT NULL CHECK (date_trunc('month', "incurredOn")::date = "periodMonth"),
  category "ProjectExpenseCategory" NOT NULL,
  source "ProjectExpenseSource" NOT NULL,
  description text NOT NULL,
  amount decimal(12,2) NOT NULL CHECK (amount >= 0),
  attachment jsonb,
  "authorId" text NOT NULL REFERENCES "User"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestId" uuid,
  "voidedAt" timestamp(3),
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("companyId","projectId","periodMonth") REFERENCES "ProjectBudgetPeriod" ("companyId","projectId","periodMonth") ON DELETE RESTRICT ON UPDATE NO ACTION,
  FOREIGN KEY ("projectId","taskId") REFERENCES "Task" ("projectId",id) ON DELETE RESTRICT ON UPDATE NO ACTION
);
CREATE INDEX "ProjectExpense_companyId_projectId_periodMonth_incurredOn_idx"
  ON "ProjectExpense" ("companyId","projectId","periodMonth","incurredOn");
CREATE INDEX "ProjectExpense_projectId_taskId_idx" ON "ProjectExpense" ("projectId","taskId");
CREATE UNIQUE INDEX "ProjectExpense_companyId_authorId_requestId_key" ON "ProjectExpense" ("companyId","authorId","requestId");
COMMIT;
