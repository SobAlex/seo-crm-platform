BEGIN;

ALTER TABLE "ProjectMember" ADD COLUMN "isPrimary" boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX "ProjectMember_projectId_userId_projectRole_key"
  ON "ProjectMember" ("projectId", "userId", "projectRole");
DROP INDEX "ProjectMember_projectId_userId_key";

WITH sole_role AS (
  SELECT min(id) AS id
  FROM "ProjectMember"
  WHERE "projectRole" IN ('PM', 'SEO_LEAD')
  GROUP BY "projectId", "projectRole"
  HAVING count(*) = 1
)
UPDATE "ProjectMember" item SET "isPrimary" = true
FROM sole_role WHERE item.id = sole_role.id;

ALTER TABLE "ProjectMember" ADD CONSTRAINT "ProjectMember_primary_responsibility"
  CHECK (NOT "isPrimary" OR "projectRole" IN ('PM', 'SEO_LEAD'));
CREATE UNIQUE INDEX "ProjectMember_one_primary_responsibility"
  ON "ProjectMember" ("projectId", "projectRole") WHERE "isPrimary";

COMMIT;
