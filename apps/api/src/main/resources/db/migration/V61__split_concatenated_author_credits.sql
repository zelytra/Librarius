-- Credits that name several people with no separator (#783).
--
-- A provider sometimes drops the separators of a credit line: « John Tiffany Jack Thorne
-- Joanne Kathleen Rowling », « Adam Silvera Becky Albertalli ». The split of V13 kept each of
-- these as one author, who never resolves to a real author page. The text alone cannot tell
-- where one person ends (« Joanne Kathleen Rowling » is one person of three words), so a
-- credit is cut only when its words read EXACTLY as two or more authors the catalog already
-- holds, each of at least two words; anything else is left as it is.
--
-- The runtime applies the same rule to every title recorded from now on
-- (AuthorService.splitIntoKnownAuthors): fewest authors, ties to the longest first one.
-- This file is replayed by SplitAuthorCreditsBackfillTest, so it stays re-runnable.

DROP TABLE IF EXISTS author_split;

-- One cut per concatenated author: the known authors its words read as, in order.
CREATE TEMP TABLE author_split AS
WITH RECURSIVE combined AS (
    SELECT a.id, string_to_array(a.name_key, '-') AS words
    FROM author a
    WHERE a.name_key ~ '^[a-z0-9]+(-[a-z0-9]+){3,15}$'
),
cut (id, words, pos, parts, lens) AS (
    SELECT id, words, 1, ARRAY[]::uuid[], ARRAY[]::int[] FROM combined
    UNION ALL
    SELECT c.id, c.words, c.pos + len, c.parts || p.id, c.lens || len
    FROM cut c
    CROSS JOIN LATERAL generate_series(2, cardinality(c.words) - c.pos + 1) AS len
    JOIN author p ON p.name_key = array_to_string(c.words[c.pos : c.pos + len - 1], '-')
    WHERE p.id <> c.id
)
SELECT DISTINCT ON (id) id, parts
FROM cut
WHERE pos = cardinality(words) + 1 AND cardinality(parts) >= 2
ORDER BY id, cardinality(parts), lens DESC;

-- Each work credited to the concatenation is credited to each of its authors…
INSERT INTO work_author (work_id, author_id)
SELECT wa.work_id, part
FROM author_split s
JOIN work_author wa ON wa.author_id = s.id
CROSS JOIN LATERAL unnest(s.parts) AS part
ON CONFLICT DO NOTHING;

-- …and a reader who followed it follows each of them.
INSERT INTO author_follow (user_id, author_id, created_at)
SELECT f.user_id, part, f.created_at
FROM author_split s
JOIN author_follow f ON f.author_id = s.id
CROSS JOIN LATERAL unnest(s.parts) AS part
ON CONFLICT DO NOTHING;

-- The concatenation names nobody: its credits and follows go with it (ON DELETE CASCADE).
DELETE FROM author a USING author_split s WHERE a.id = s.id;

DROP TABLE author_split;
