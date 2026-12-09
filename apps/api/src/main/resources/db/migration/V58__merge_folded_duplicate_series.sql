-- #767: one run under two spellings (« Toilet Bound Hanako-Kun » / « Toilet-Bound Hanako-kun »).
-- Since #642 the lookup folds accents, case and punctuation through genre_code (V6), so no new
-- duplicate is founded; the series founded before it are merged here, each group into its
-- oldest series, the one the lookup already returns.

CREATE TEMP TABLE series_merge ON COMMIT DROP AS
SELECT s.id AS duplicate_id, k.id AS kept_id
FROM series s
JOIN (
    SELECT DISTINCT ON (kind, genre_code(title)) id, kind, genre_code(title) AS code
    FROM series
    WHERE genre_code(title) <> ''
    ORDER BY kind, genre_code(title), created_at, id
) k ON k.kind = s.kind AND k.code = genre_code(s.title)
WHERE s.id <> k.id;

-- What only a duplicate knew fills the gaps of the series kept; the longest run announced wins.
UPDATE series kept
SET cover_url      = coalesce(kept.cover_url, d.cover_url),
    synopsis       = coalesce(kept.synopsis, d.synopsis),
    original_title = coalesce(kept.original_title, d.original_title),
    status         = coalesce(kept.status, d.status),
    total_volumes  = greatest(kept.total_volumes, d.total_volumes)
FROM (
    SELECT m.kept_id,
           max(s.cover_url)      AS cover_url,
           max(s.synopsis)       AS synopsis,
           max(s.original_title) AS original_title,
           max(s.status)         AS status,
           max(s.total_volumes)  AS total_volumes
    FROM series_merge m
    JOIN series s ON s.id = m.duplicate_id
    GROUP BY m.kept_id
) d
WHERE kept.id = d.kept_id;

-- The volumes, under the kept spelling.
UPDATE work w
SET series_id = m.kept_id,
    series_title = (SELECT title FROM series WHERE id = m.kept_id)
FROM series_merge m
WHERE w.series_id = m.duplicate_id;

-- Per-reader rows move unless the reader already has one on the series kept; the rest goes
-- with the duplicate (ON DELETE CASCADE).
UPDATE series_follow f
SET series_id = m.kept_id
FROM series_merge m
WHERE f.series_id = m.duplicate_id
  AND NOT EXISTS (SELECT 1 FROM series_follow o WHERE o.user_id = f.user_id AND o.series_id = m.kept_id);

UPDATE series_review r
SET series_id = m.kept_id
FROM series_merge m
WHERE r.series_id = m.duplicate_id
  AND NOT EXISTS (SELECT 1 FROM series_review o WHERE o.user_id = r.user_id AND o.series_id = m.kept_id);

UPDATE library_view_entry e
SET series_id = m.kept_id
FROM series_merge m
WHERE e.series_id = m.duplicate_id
  AND NOT EXISTS (SELECT 1 FROM library_view_entry o WHERE o.view_id = e.view_id AND o.series_id = m.kept_id);

UPDATE upcoming_release u
SET series_id = m.kept_id
FROM series_merge m
WHERE u.series_id = m.duplicate_id
  AND NOT EXISTS (
      SELECT 1 FROM upcoming_release o
      WHERE o.series_id = m.kept_id
        AND coalesce(o.volume_number, -1) = coalesce(u.volume_number, -1)
        AND o.region = u.region);

-- Reports and proposed edits name their series without a foreign key (V17, V50).
UPDATE report r
SET target_id = m.kept_id
FROM series_merge m
WHERE r.target_type = 'SERIES' AND r.target_id = m.duplicate_id;

UPDATE catalog_edit c
SET target_id = m.kept_id
FROM series_merge m
WHERE c.target_type = 'SERIES' AND c.target_id = m.duplicate_id
  AND NOT (c.status = 'PENDING' AND EXISTS (
      SELECT 1 FROM catalog_edit o
      WHERE o.status = 'PENDING' AND o.submitter_id = c.submitter_id
        AND o.target_type = 'SERIES' AND o.target_id = m.kept_id));

DELETE FROM series s
USING series_merge m
WHERE s.id = m.duplicate_id;
