ALTER TYPE "ApprovalStatus" ADD VALUE 'DRAFT';
ALTER TYPE "ApprovalStatus" ADD VALUE 'REVOKED';
ALTER TYPE "NotificationType" ADD VALUE 'CLIENT_APPROVAL';
ALTER TYPE "WorkspaceFileScope" ADD VALUE 'APPROVAL';

ALTER TABLE "ClientApproval"
  ADD COLUMN "clientId" TEXT,
  ADD COLUMN "recipientUserId" TEXT,
  ADD COLUMN "priorApprovalId" TEXT,
  ADD COLUMN version INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN materials JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "readyAt" TIMESTAMP(3),
  ADD COLUMN "readyById" TEXT,
  ADD COLUMN "sentAt" TIMESTAMP(3),
  ADD COLUMN "revokedAt" TIMESTAMP(3);

ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_companyId_clientId_fkey"
  FOREIGN KEY ("companyId", "clientId") REFERENCES "Client" ("companyId", id) ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_companyId_recipientUserId_fkey"
  FOREIGN KEY ("companyId", "recipientUserId") REFERENCES "CompanyMember" ("companyId", "userId") ON DELETE NO ACTION ON UPDATE NO ACTION;
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_priorApprovalId_fkey"
  FOREIGN KEY ("priorApprovalId") REFERENCES "ClientApproval" (id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ClientApproval" ADD CONSTRAINT "ClientApproval_version_check" CHECK (version > 0 AND jsonb_typeof(materials) = 'array');
CREATE INDEX "ClientApproval_companyId_clientId_recipientUserId_idx" ON "ClientApproval" ("companyId", "clientId", "recipientUserId");
CREATE UNIQUE INDEX "ClientApproval_priorApprovalId_key" ON "ClientApproval" ("priorApprovalId");
CREATE UNIQUE INDEX "ClientApproval_one_pending_task" ON "ClientApproval" ("taskId") WHERE status = 'PENDING' AND "sentAt" IS NOT NULL;

CREATE FUNCTION crm_preserve_sent_approval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."sentAt" IS NOT NULL THEN
    IF TG_OP = 'DELETE' THEN RAISE EXCEPTION USING ERRCODE = '23503', MESSAGE = 'Sent approval history is protected'; END IF;
    IF OLD.status::text <> 'PENDING' OR (to_jsonb(OLD) - ARRAY['status','respondedById','clientComment','respondedAt','revokedAt','updatedAt'])
       IS DISTINCT FROM (to_jsonb(NEW) - ARRAY['status','respondedById','clientComment','respondedAt','revokedAt','updatedAt']) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Sent approval contents are immutable';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER "ClientApproval_preserve_sent" BEFORE UPDATE OR DELETE ON "ClientApproval"
  FOR EACH ROW EXECUTE FUNCTION crm_preserve_sent_approval();
