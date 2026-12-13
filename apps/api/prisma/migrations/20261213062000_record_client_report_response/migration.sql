CREATE TYPE "ReportClientResponse" AS ENUM ('APPROVED', 'REJECTED');

CREATE TABLE "ReportPublicationResponse" (
  "publicationId" UUID PRIMARY KEY REFERENCES "ReportPublication"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  status "ReportClientResponse" NOT NULL,
  comment TEXT,
  "respondedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "respondedById" TEXT NOT NULL,
  CONSTRAINT "ReportPublicationResponse_rejection_reason" CHECK (
    status <> 'REJECTED' OR NULLIF(BTRIM(comment), '') IS NOT NULL
  )
);
CREATE TRIGGER "ReportPublicationResponse_immutable" BEFORE UPDATE OR DELETE ON "ReportPublicationResponse"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();
