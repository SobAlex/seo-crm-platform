ALTER TABLE "ProjectRoadmap" ADD COLUMN "defaultWorkflowId" TEXT;

CREATE INDEX "ProjectRoadmap_defaultWorkflowId_idx" ON "ProjectRoadmap"("defaultWorkflowId");

ALTER TABLE "ProjectRoadmap" ADD CONSTRAINT "ProjectRoadmap_defaultWorkflowId_fkey"
FOREIGN KEY ("defaultWorkflowId") REFERENCES "WorkflowCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;
