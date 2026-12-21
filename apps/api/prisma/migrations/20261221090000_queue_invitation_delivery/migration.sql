ALTER TABLE "Invitation" ADD COLUMN "requestId" UUID;

CREATE TABLE "InvitationDeliveryAttempt" (
    "id" UUID NOT NULL,
    "invitationId" TEXT NOT NULL,
    "requestId" UUID,
    "status" "DeliveryStatus" NOT NULL DEFAULT 'QUEUED',
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "resolvedAt" TIMESTAMP(3),
    "failureCode" TEXT,

    CONSTRAINT "InvitationDeliveryAttempt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Invitation_companyId_issuedById_requestId_key" ON "Invitation"("companyId", "issuedById", "requestId");
CREATE UNIQUE INDEX "InvitationDeliveryAttempt_invitationId_requestId_key" ON "InvitationDeliveryAttempt"("invitationId", "requestId");
CREATE INDEX "InvitationDeliveryAttempt_invitationId_queuedAt_idx" ON "InvitationDeliveryAttempt"("invitationId", "queuedAt");
CREATE INDEX "InvitationDeliveryAttempt_status_queuedAt_idx" ON "InvitationDeliveryAttempt"("status", "queuedAt");

ALTER TABLE "InvitationDeliveryAttempt" ADD CONSTRAINT "InvitationDeliveryAttempt_invitationId_fkey"
    FOREIGN KEY ("invitationId") REFERENCES "Invitation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
