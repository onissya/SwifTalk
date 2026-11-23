DO $$
DECLARE
  duplicate_groups TEXT;
BEGIN
  SELECT string_agg(format('%s (chats: %s)', pair_key, chat_ids), '; ')
  INTO duplicate_groups
  FROM (
    SELECT pair_key, string_agg(chat_id::text, ', ' ORDER BY chat_id) AS chat_ids
    FROM (
      SELECT
        cp1."chatId" AS chat_id,
        LEAST(cp1."userId", cp2."userId") || ':' || GREATEST(cp1."userId", cp2."userId") AS pair_key
      FROM "ChatParticipants" cp1
      JOIN "ChatParticipants" cp2
        ON cp1."chatId" = cp2."chatId"
       AND cp1."userId" < cp2."userId"
      WHERE (SELECT count(*) FROM "ChatParticipants" cp WHERE cp."chatId" = cp1."chatId") = 2
    ) direct_pairs
    GROUP BY pair_key
    HAVING count(*) > 1
  ) direct_pairs;

  IF duplicate_groups IS NOT NULL THEN
    RAISE EXCEPTION 'Duplicate direct chats found: %', duplicate_groups;
  END IF;
END $$;

ALTER TABLE "Chat" ADD COLUMN "directPairKey" TEXT;

UPDATE "Chat" c
SET "directPairKey" = pair.user_id || ':' || pair.other_user_id
FROM (
  SELECT cp1."chatId",
    LEAST(cp1."userId", cp2."userId")::text AS user_id,
    GREATEST(cp1."userId", cp2."userId")::text AS other_user_id
  FROM "ChatParticipants" cp1
  JOIN "ChatParticipants" cp2
    ON cp1."chatId" = cp2."chatId"
   AND cp1."userId" < cp2."userId"
  GROUP BY cp1."chatId", cp1."userId", cp2."userId"
  HAVING count(*) = 1
) pair
WHERE c.id = pair."chatId"
  AND (SELECT count(*) FROM "ChatParticipants" cp WHERE cp."chatId" = c.id) = 2;

CREATE UNIQUE INDEX "Chat_directPairKey_key" ON "Chat"("directPairKey");
