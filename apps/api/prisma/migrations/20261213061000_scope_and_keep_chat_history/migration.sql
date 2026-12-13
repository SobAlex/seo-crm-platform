ALTER TABLE "ChatRoom" ADD COLUMN "directKey" TEXT;

WITH pairs AS (
  SELECT r.id, r."companyId", r."createdAt", concat(min(m."userId" COLLATE "C"), ':', max(m."userId" COLLATE "C")) pair
  FROM "ChatRoom" r JOIN "ChatMember" m ON m."roomId" = r.id
  WHERE r.type = 'DIRECT' GROUP BY r.id HAVING count(*) = 2
), ranked AS (
  SELECT id, pair, row_number() OVER (PARTITION BY "companyId", pair ORDER BY "createdAt", id) rank FROM pairs
)
UPDATE "ChatRoom" r SET "directKey" = ranked.pair FROM ranked WHERE r.id = ranked.id AND ranked.rank = 1;
CREATE UNIQUE INDEX "ChatRoom_companyId_directKey_key" ON "ChatRoom" ("companyId", "directKey");

ALTER TABLE "ChatMessage" ADD COLUMN "requestId" UUID, ADD COLUMN "deletedAt" TIMESTAMP(3), ADD COLUMN "deletedById" TEXT;
CREATE UNIQUE INDEX "ChatMessage_roomId_senderId_requestId_key" ON "ChatMessage" ("roomId", "senderId", "requestId");
