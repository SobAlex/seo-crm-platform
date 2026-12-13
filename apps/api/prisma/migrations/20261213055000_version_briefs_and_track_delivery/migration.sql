ALTER TYPE "BriefStatus" ADD VALUE 'CLOSED';

ALTER TABLE "ClientBrief"
  ADD COLUMN title TEXT,
  ADD COLUMN revision INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "priorBriefId" TEXT,
  ADD COLUMN "linkNonce" UUID,
  ADD COLUMN "linkDigest" TEXT,
  ADD COLUMN "linkExpiresAt" TIMESTAMP(3),
  ADD COLUMN "linkRevokedAt" TIMESTAMP(3),
  ADD COLUMN "controlledLink" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "ClientBrief" ADD CONSTRAINT "ClientBrief_priorBriefId_fkey"
  FOREIGN KEY ("priorBriefId") REFERENCES "ClientBrief" (id) ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE UNIQUE INDEX "ClientBrief_priorBriefId_key" ON "ClientBrief" ("priorBriefId");
CREATE UNIQUE INDEX "ClientBrief_linkDigest_key" ON "ClientBrief" ("linkDigest");
ALTER TABLE "ClientBrief" ADD CONSTRAINT "ClientBrief_link_pair" CHECK (
  ("linkNonce" IS NULL AND "linkDigest" IS NULL AND "linkExpiresAt" IS NULL)
  OR ("linkNonce" IS NOT NULL AND "linkDigest" ~ '^[a-f0-9]{64}$' AND "linkExpiresAt" IS NOT NULL AND "controlledLink")
);
ALTER TABLE "BriefDeliveryAttempt"
  ADD COLUMN "requestId" UUID, ADD COLUMN "linkNonce" UUID, ADD COLUMN "startedAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "BriefDeliveryAttempt_briefId_requestId_key" ON "BriefDeliveryAttempt" ("briefId", "requestId");
