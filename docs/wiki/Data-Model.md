# Data model

Librarius keeps two kinds of data apart on purpose: a **shared catalog** — the books and
manga themselves — and **per-user ownership** — who owns or wants which one. Two readers of
the same novel point at the same catalog row; each still has their own, private answer to
"do I own it, have I read it, what did I think of it."

## The shared catalog

| Entity | What it is |
|---|---|
| `series` | An ordered grouping of works — "One Piece", a novel trilogy. `total_volumes` is the count published so far: filled and refreshed off the request path by `SeriesVolumeRefresher` (#429, #602), asked again weekly (`volumes_checked_at`), raised when it grew, never lowered. One series per kind and folded title: the lookup folds accents, case and punctuation (#642, « Toilet Bound » = « Toilet-Bound »), and V58 (#767) merged the spellings founded before it into the oldest — volumes, follows, reviews, views, releases, reports and edits moved, the gaps of the one kept filled from the others. Two titles of one run (« Berserk » / « Berserk Edition Prestige ») are merged through a reviewed `duplicateOf` proposal (#782), the same moves for one pair |
| `work` | The intellectual content: a novel, or *one volume* of a manga. Its `kind` is `BOOK`, `MANGA`, `COMIC`, `GRAPHIC_NOVEL`, `AUDIOBOOK` or `POETRY` (V62, #818: a poetry collection, estimated at 128 pages; no provider files a title there, a reader moves it with `PUT /api/library/{id}/kind`) |
| `edition` | One materialisation of a work: a specific publisher, ISBN, language, format |
| `genre` | A normalised genre, decoupled from whatever free-text wording a provider used |
| `edition_sale_link` | Where an edition can be bought (V50, #619): one `url` per `store` (`contribution.SaleStore`, a closed list recognised by host), written only by applying a reviewed `catalog_edit`; cascades away with the edition |
| `catalog_edit` | A member's proposed change to an edition (with its work) or a series (V50, #618): `changes` is a JSONB diff `{"field": {"before", "after"}}` of canonical strings, so an applied edit can be reverted; `status` `PENDING`/`APPLIED`/`REJECTED`/`REVERTED`, `verification` `NOT_RUN`/`PASSED`/`FAILED` with its detail and the store URL read (#620), the reviewer and their note. `submitter_id` and `reviewer_id` are `ON DELETE SET NULL` — the history of a shared catalog outlives an account. A partial unique index keeps one pending proposal per member per record. `applied_by_trust` (V52, #631) marks one applied on its author's trusted standing |
| `uploaded_cover` | A cover a member sent (V63, #198): a JPEG of 600 px at most the API wrote itself, never the upload, served at `/api/covers/uploads/{id}`. Who sent it is on the `catalog_edit` that carries the address; refused or reverted, the picture is deleted unless a record still shows it |

An `edition` with no known length carries a `page_count_estimate` (V28) — its series' average,
else a typical length for its kind — that every figure falls back on, and the publisher's
`list_price` read from the BnF record (V29), from which the library value is computed. The
price is only ever read for a valid ISBN-13, matched exactly (#772); V59 cleared the ones a
missing or malformed ISBN had picked up from another book.

A work credits its people through `work_author` → `author` (V13), split from the credit line on
its separators. A credit with none — « Adam Silvera Becky Albertalli » — credits each author it
reads as when its words are exactly two or more authors already in the catalog, of at least two
words each (#783): at runtime in `AuthorService`, and by V61 for the credits already stored.

A `work` can have several `edition`s — a paperback and a hardcover of the same novel, say —
because entries are matched against the existing catalog before a new one is created. See
[Catalog & book search](https://github.com/zelytra/Librarius/wiki/Catalog-and-Book-Search)
for how that matching happens on the way in.

## What belongs to a user

| Entity | What it is |
|---|---|
| `app_user` | A Keycloak identity, provisioned on first login, with its Keycloak `username` (V40, #499, kept in step at each request) and `avatar_version` (V39) while it has a picture, the `country` the member chose to give (V44, #573, ISO 3166-1 alpha-2, nullable — the admins only see a count per country), and the `terms_version` and `terms_accepted_at` of the terms they last accepted (V45, #74, both nullable until the first acceptance), the display `preferences` that follow the account across devices (V47, #613, JSONB: `theme`, `bottomBar`, `libraryKind`, `sheetTheme`, an absent key meaning nothing chosen), and the push opt-ins `push_releases`, `push_wishlist`, `push_goal` (V49, #69, all `false` by default). No credential is stored here — Keycloak owns those. `trusted` is computed daily by `TrustEvaluator` (3 months of tenure, 10 titles read, fewer than 3 upheld reports over 180 days), unless an admin set `trust_override` (V51, #625: true or false, NULL = automatic); `admin` (V51) mirrors the Keycloak role on each of the member's requests |
| `user_avatar` | The member's profile picture (V39, #500): a 256 px JPEG the API wrote itself from the upload, never the upload. In the database like the cover thumbnails — a few tens of kB each, covered by the backups and the erasure with nothing else to run; one service (`AvatarService`) owns it, should it move to object storage one day |
| `library_item` | A title of the user's library: its own `price` (V30), `page_count` and `format` (V32), the `language` it was read in (V43, #566), all private to the reader, reading status (`TO_READ`, `READING`, `READ`, `ABANDONED`), ownership (`OWNED`, `BORROWED`, `EBOOK`, `AUDIOBOOK`, `WISHLIST`, `NOT_OWNED` — V27, V33), rating (0.5 to 5 by half stars, a double checked in V34), review (private unless `review_shared`), acquisition date, rank (`rank_category_id`: a built-in shelf, at most one) and the reader's own categories (`library_item_category`, V54, #646: as many as they like — Or + Polar) |
| `library_view`, `library_view_entry` | A reader's saved library layouts (V33, #451) — kind, shelf, sort, `layout`, `group_by_category` — and the manual order of each: one entry per placed title (`item_id`) or series block (`series_id`), by `position`, cascading away with the view, the title or the series |
| `reading_progress` | Current page or percentage, start and finish dates — one row per `library_item`; a title marked read stands on its last page at 100 % (#777, V60 for the rows already there) |
| `wishlist_item` | Priority, estimated price, a note |
| `series_follow` | "Tell me about the next volumes of this series" |
| `reading_goal` | An annual target for one kind of book (`kind`, unique per user, year and kind — V25), in books, volumes or pages |
| `cover_cache` | Resized BnF cover thumbnails by ark (`content` NULL = known miss) — V26 |
| `user_achievement` | One unlocked achievement tier (V31), `seen_at` once announced; the catalogue, XP and levels live in code |
| `user_activity` | One row per member and day they used the instance (V36, #491), `last_seen_at` moved forward at most once a minute, after the response — the monitoring's active members |
| `feed_event` | What a member did that the feed shows (V38, #209): `FINISHED_READING`, `WISHLIST_ADDED` or `REVIEW_SHARED` on an `edition`, once per member, type and **work** (#761: another edition of a work already finished posts nothing, and a copy moved to another edition — another printing, a change of kind — carries its events along; V57 merged the duplicates already there). Logged where the action happens — finishing a title, adding a wish, sharing a review — never by an import or a bulk edit. Removing the title or the wish takes its events with it (#775); achievements already unlocked stay |
| `notification` | One line of a member's bell (V41, #516): `type` `ACTIVITY`, `REACTION`, `COMMENT`, `FOLLOW` (V42, #544: a new follower — no event; a follow after an unfollow replaces the earlier row) or `RELEASE` (V48, #615: a volume announced for a followed series or author — no actor, an `upcoming_release_id` instead, unique per reader and announcement, cascading with the announcement) or `EDIT` (V50, #618: an admin's decision on the member's `catalog_edit`, which `catalog_edit_id` names; `edit_outcome` (V53, #634) keeps the outcome as sent), the `actor`, the `feed_event` and the `feed_comment` it is about, the `emote`, `read_at` once seen; cascades away with either account, the event or the comment. A new reaction from the same member replaces the previous notification. `user_follow.notify` (default true) and `app_user.notify_comments` (default true) say who wants which |
| `feed_reaction`, `feed_comment` | A member's reaction to a feed event (one per member and event, `PRIMARY KEY (feed_event_id, user_id)`) and their flat comments (V38, #210); both cascade away with the event or the account |
| `push_device` | One app install that receives push notifications (V49, #69): its FCM `token` (the key), the `platform` (`android`, `ios`) and the account it belongs to — the last one to register it |
| `push_sent` | What the daily push run already sent (V49, #69): one row per member and message key (`release:<id>:week`, `release:<id>:day`, `wish:<id>`, `goal:<yyyy-m>`), so a re-run sends nothing twice |
| `rank_category` | Platinum (V46) / Gold / Silver / Bronze / Abandon, built in and shared, plus any category a user defines |

`feedback` (V35, #489, #490) is the one table read across users, by the admins only: the
members' reports and the errors recorded by the web app and the API, one row per error
fingerprint with its `occurrences`, and where an admin stands with each (`status`, V37, #495:
`NEW`, `SEEN`, `HANDLED`, `IRRELEVANT`; an error marked handled that comes back is `NEW`
again). Its `user_id` is `ON DELETE SET NULL`: a report outlives
its author's account, which only forgets who sent it.

Every one of these carries a `user_id`, and every API resource filters on it: no query ever
returns another user's row. That is also what makes account deletion a single cascading
`DELETE` — see [Deployment](https://github.com/zelytra/Librarius/wiki/Deployment).

## How the schema is allowed to change

Hibernate runs in **validate** mode: it checks the schema matches the code and refuses to
start if it does not, but it never generates SQL itself. The schema exists only as
[Flyway](https://flywaydb.org/) migrations —
`apps/api/src/main/resources/db/migration/V<n>__description.sql` — applied in order and
never edited once merged, since Flyway checksums the whole file and touching an old one
breaks every database that already ran it. Changing the model always means a new migration,
generally shaped as: add the column **nullable**, backfill the data, then constrain it — in
that order, so a large table is never locked on a column that is not there yet.

The full table-by-table reference, including exactly which migration introduced which
column and what is still only planned, is
[`.claude/docs/DATA-MODEL.md`](https://github.com/zelytra/Librarius/blob/main/.claude/docs/DATA-MODEL.md)
— the file a pull request that changes the schema is expected to update in the same commit.
