ALTER TYPE "ReportStatus" ADD VALUE 'PUBLISHED';
ALTER TYPE "DeliveryStatus" ADD VALUE 'SENDING';

ALTER TABLE "Report" ADD COLUMN "authorId" TEXT;

CREATE TABLE "ReportPublicationPdf" (
  "publicationId" UUID PRIMARY KEY REFERENCES "ReportPublication" (id) ON DELETE RESTRICT ON UPDATE CASCADE,
  bytes BYTEA NOT NULL,
  CONSTRAINT "ReportPublicationPdf_content" CHECK (octet_length(bytes) > 0)
);
CREATE TRIGGER "ReportPublicationPdf_immutable" BEFORE UPDATE OR DELETE ON "ReportPublicationPdf"
  FOR EACH ROW EXECUTE FUNCTION crm_protect_retained_history();

ALTER TABLE "ReportDeliveryAttempt" ADD COLUMN "linkId" UUID, ADD COLUMN "requestId" UUID, ADD COLUMN "startedAt" TIMESTAMP(3);
ALTER TABLE "ReportDeliveryAttempt" ADD CONSTRAINT "ReportDeliveryAttempt_linkId_fkey"
  FOREIGN KEY ("linkId") REFERENCES "ReportPublicationLink" (id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ReportDeliveryAttempt_publicationId_requestId_key" ON "ReportDeliveryAttempt" ("publicationId", "requestId");

CREATE OR REPLACE FUNCTION crm_protect_delivery_payload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (to_jsonb(OLD) - ARRAY['status', 'resolvedAt', 'failureCode', 'startedAt']) IS DISTINCT FROM
     (to_jsonb(NEW) - ARRAY['status', 'resolvedAt', 'failureCode', 'startedAt']) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Delivery history preserves its original recipient and context';
  END IF;
  RETURN NEW;
END;
$$;
