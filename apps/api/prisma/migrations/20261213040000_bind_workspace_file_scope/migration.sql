BEGIN;

CREATE TYPE "WorkspaceFileScope" AS ENUM ('TASK', 'CLIENT', 'CHAT');

ALTER TABLE "WorkspaceFile"
  ADD COLUMN "scopeKind" "WorkspaceFileScope",
  ADD COLUMN "scopeId" text,
  ADD COLUMN "originalName" text,
  ADD COLUMN "contentType" text,
  ADD COLUMN size integer,
  ADD CONSTRAINT "WorkspaceFile_scope_pair" CHECK (("scopeKind" IS NULL) = ("scopeId" IS NULL));

-- Bind only unambiguous historical references. Files outside these known
-- surfaces, cross-company references and conflicting scopes stay on disk.
WITH legacy_references AS (
  SELECT c."companyId", 'CLIENT'::"WorkspaceFileScope" AS kind, c.id AS "scopeId",
         d."uploadedById" AS "authorId", d.url
  FROM "ClientDocument" d JOIN "Client" c ON c.id = d."clientId"
  UNION ALL
  SELECT c."companyId", 'CLIENT', c.id, m."authorId", a.value->>'url'
  FROM "ClientComment" m JOIN "Client" c ON c.id = m."clientId"
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(m.attachments) = 'array' THEN m.attachments ELSE '[]'::jsonb END
  ) a
  UNION ALL
  SELECT t."companyId", 'TASK', t.id, m."authorId", a.value->>'url'
  FROM "TaskComment" m JOIN "Task" t ON t.id = m."taskId"
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(m.attachments) = 'array' THEN m.attachments ELSE '[]'::jsonb END
  ) a
  UNION ALL
  SELECT r."companyId", 'CHAT', r.id, m."senderId", a.value->>'url'
  FROM "ChatMessage" m JOIN "ChatRoom" r ON r.id = m."roomId"
  CROSS JOIN LATERAL jsonb_array_elements(
    CASE WHEN jsonb_typeof(m.attachments) = 'array' THEN m.attachments ELSE '[]'::jsonb END
  ) a
),
confirmed AS (
  SELECT f.id, min(r.kind::text)::"WorkspaceFileScope" AS kind, min(r."scopeId") AS "scopeId"
  FROM "WorkspaceFile" f
  JOIN legacy_references r ON r.url = '/uploads/' || f.name
  GROUP BY f.id, f."companyId", f."uploaderId"
  HAVING count(DISTINCT (r."companyId", r.kind, r."scopeId")) = 1
    AND bool_and(r."companyId" = f."companyId")
    AND bool_and(f."uploaderId" IS NULL OR r."authorId" IS NOT DISTINCT FROM f."uploaderId")
)
UPDATE "WorkspaceFile" f SET "scopeKind" = c.kind, "scopeId" = c."scopeId"
FROM confirmed c WHERE f.id = c.id;

COMMIT;
