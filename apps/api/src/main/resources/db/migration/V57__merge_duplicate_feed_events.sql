-- #761: friends saw the same book finished several times. An event was unique per edition, and
-- a copy that changed edition (another printing, a change of kind) or was added again from
-- another printing posted a second one. From now on an event is one per reader, type and work,
-- and follows the copy to its new edition; this merges the events already duplicated.
--
-- The event kept is the one on the reader's current copy, else the oldest. The comments, the
-- reactions and the reaction and comment notifications of the others move to it (a reaction the
-- member already left on the kept event wins); their « a terminé » notifications go with them,
-- since the followers were already told once. Then the others are removed.
CREATE TEMPORARY TABLE feed_event_duplicate ON COMMIT DROP AS
SELECT id, keep_id
FROM (
    SELECT fe.id,
           first_value(fe.id) OVER (
               PARTITION BY fe.user_id, fe.type, e.work_id
               ORDER BY (li.id IS NOT NULL) DESC, fe.created_at, fe.id) AS keep_id
    FROM feed_event fe
      JOIN edition e ON e.id = fe.edition_id
      LEFT JOIN library_item li ON li.user_id = fe.user_id AND li.edition_id = fe.edition_id
) ranked
WHERE id <> keep_id;

UPDATE feed_comment c
SET feed_event_id = d.keep_id
FROM feed_event_duplicate d
WHERE c.feed_event_id = d.id;

INSERT INTO feed_reaction (feed_event_id, user_id, emote, created_at)
SELECT d.keep_id, r.user_id, r.emote, r.created_at
FROM feed_reaction r
  JOIN feed_event_duplicate d ON d.id = r.feed_event_id
ON CONFLICT (feed_event_id, user_id) DO NOTHING;

UPDATE notification n
SET feed_event_id = d.keep_id
FROM feed_event_duplicate d
WHERE n.feed_event_id = d.id AND n.type <> 'ACTIVITY';

DELETE FROM feed_event fe
USING feed_event_duplicate d
WHERE fe.id = d.id;
