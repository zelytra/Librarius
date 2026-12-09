-- #777: a read title kept the page estimate of the day it was marked read (320 for a novel,
-- 192 for a manga), never the real length once known: « 100 % · page 320 sur 477 », and 189
-- titles of one account stood past their last page. The screens and the export now put a read
-- title on its last page; this aligns the stored rows with them: 100 %, and the edition's page
-- count — the real one, else the current estimate — wherever one is known.
UPDATE reading_progress rp
SET percent = 100,
    current_page = COALESCE(e.page_count, e.page_count_estimate, rp.current_page)
FROM library_item li
  JOIN edition e ON e.id = li.edition_id
WHERE rp.library_item_id = li.id
  AND li.status = 'READ';
