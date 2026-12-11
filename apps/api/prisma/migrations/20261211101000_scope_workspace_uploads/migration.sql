BEGIN;

CREATE TABLE "WorkspaceFile" (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE,
  "companyId" text NOT NULL REFERENCES "Company"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "uploaderId" text REFERENCES "User"(id) ON DELETE SET NULL ON UPDATE CASCADE,
  "createdAt" timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "WorkspaceFile_companyId_idx" ON "WorkspaceFile" ("companyId");

-- Establish ownership once from pre-migration records. Ambiguous or unreferenced
-- physical files stay on disk and require reconciliation before they can be read.
WITH references_at_cutover AS (
  SELECT c."companyId", d.url
  FROM "ClientDocument" d JOIN "Client" c ON c.id = d."clientId"
  UNION ALL
  SELECT c."companyId", a.value->>'url'
  FROM "ClientComment" m JOIN "Client" c ON c.id = m."clientId"
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.attachments) = 'array' THEN m.attachments ELSE '[]'::jsonb END) a
  UNION ALL
  SELECT t."companyId", a.value->>'url'
  FROM "TaskComment" m JOIN "Task" t ON t.id = m."taskId"
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.attachments) = 'array' THEN m.attachments ELSE '[]'::jsonb END) a
  UNION ALL
  SELECT r."companyId", a.value->>'url'
  FROM "ChatMessage" m JOIN "ChatRoom" r ON r.id = m."roomId"
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(m.attachments) = 'array' THEN m.attachments ELSE '[]'::jsonb END) a
)
INSERT INTO "WorkspaceFile" (name, "companyId")
SELECT substr(url, length('/uploads/') + 1), min("companyId")
FROM references_at_cutover
WHERE url ~ '^/uploads/[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}(\.[a-z0-9]{1,12})?$'
GROUP BY url
HAVING count(DISTINCT "companyId") = 1;

COMMIT;
