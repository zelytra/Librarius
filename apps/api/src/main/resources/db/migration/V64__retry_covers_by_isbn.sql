-- #845: an imported edition was looked up by title and author only, never by its ISBN, and one the
-- catalogue had no image for kept an address guessed from that ISBN, most often a 404. Both are
-- stamped as looked up, which holds them back for a week: the stamp is cleared so that the import
-- enricher asks again now, by ISBN. The guessed address stays until a real cover replaces it.
UPDATE edition
SET enrich_attempted_at = NULL
WHERE provider IS NULL
  AND isbn13 IS NOT NULL
  AND (cover_url IS NULL OR cover_url LIKE 'https://covers.openlibrary.org/b/isbn/%');
