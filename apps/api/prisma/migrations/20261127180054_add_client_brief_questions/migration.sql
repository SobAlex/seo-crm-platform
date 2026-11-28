-- AlterTable
ALTER TABLE "BriefAnswer" ADD COLUMN     "clientQuestionId" TEXT;

-- CreateTable
CREATE TABLE "ClientBriefQuestion" (
    "id" TEXT NOT NULL,
    "briefId" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "description" TEXT,
    "fieldType" "BriefFieldType" NOT NULL,
    "options" JSONB,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isRequired" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ClientBriefQuestion_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ClientBriefQuestion_briefId_sortOrder_idx" ON "ClientBriefQuestion"("briefId", "sortOrder");

-- CreateIndex
CREATE INDEX "BriefAnswer_clientQuestionId_idx" ON "BriefAnswer"("clientQuestionId");

-- AddForeignKey
ALTER TABLE "ClientBriefQuestion" ADD CONSTRAINT "ClientBriefQuestion_briefId_fkey" FOREIGN KEY ("briefId") REFERENCES "ClientBrief"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BriefAnswer" ADD CONSTRAINT "BriefAnswer_clientQuestionId_fkey" FOREIGN KEY ("clientQuestionId") REFERENCES "ClientBriefQuestion"("id") ON DELETE CASCADE ON UPDATE CASCADE;
