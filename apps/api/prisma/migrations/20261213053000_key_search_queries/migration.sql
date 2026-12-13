ALTER TABLE "SearchQuery" ADD COLUMN "normalizedKey" TEXT, ADD COLUMN "archivedAt" TIMESTAMP(3);

CREATE FUNCTION crm_search_query_key(value TEXT) RETURNS TEXT
LANGUAGE SQL IMMUTABLE STRICT PARALLEL SAFE
RETURN lower(btrim(regexp_replace(normalize(value, NFKC), '[[:space:]]+', ' ', 'g')));

WITH normalized AS (
  SELECT id, "projectId", crm_search_query_key(query) AS phrase
  FROM "SearchQuery"
), ranked AS (
  SELECT normalized.id, phrase, row_number() OVER (
    PARTITION BY normalized."projectId", phrase ORDER BY q."createdAt", normalized.id
  ) AS rank
  FROM normalized JOIN "SearchQuery" q USING (id)
)
UPDATE "SearchQuery" q
SET "normalizedKey" = CASE WHEN ranked.rank = 1 AND ranked.phrase <> '' THEN ranked.phrase END,
    "archivedAt" = CASE WHEN ranked.rank > 1 OR ranked.phrase = '' THEN CURRENT_TIMESTAMP END
FROM ranked WHERE q.id = ranked.id;

CREATE UNIQUE INDEX "SearchQuery_projectId_normalizedKey_key" ON "SearchQuery" ("projectId", "normalizedKey");
