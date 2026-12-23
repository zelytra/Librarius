# Data model — Librarius

Source of truth: `apps/api/src/main/resources/db/migration/`.
Hibernate runs in `validate` — the Flyway schema **is** the model.

## 1. Current schema (V1 + V2 + V3 + V4 + V5 + V6 + V7 + V8 + V9 + V10 + V11 + V12 + V13 + V14 + V15 + V16 + V17 + V18 + V19 + V20 + V21 + V22 + V23)

```text
app_user ──┬─< library_item >── edition >── work >── series >── upcoming_release
           ├─< wishlist_item >──┘             │        ▲
           ├─< reading_goal                   ├─< work_genre >── genre >─< genre_alias
           ├─< series_follow >────────────────┼────────┘
           ├─< series_review >─────────────────────────┘
           ├─< author_follow >── author >─────┴─< work_author
           ├─< user_follow >──── app_user (self, #200)
           ├─< user_block >───── app_user (self, #203)
           ├─< rank_category (custom)          library_item ──1:1─ reading_progress
           │        ▲                                │
           │  rank_category (built-ins, user_id NULL)┘
           └─< dashboard_layout
```

### Tables

| Table | Key | Notable columns | Constraints |
|---|---|---|---|
| `app_user` | `id VARCHAR(255)` = Keycloak `sub` | `email`, `display_name`, `locale` (defaults to `fr`), `time_zone` **nullable** (V14), `trusted BOOLEAN NOT NULL DEFAULT false` + `trusted_at TIMESTAMPTZ` **nullable** (V16), `public_account BOOLEAN NOT NULL DEFAULT false` (V20) | No credential stored. `time_zone` is an IANA id (`Europe/Paris`); NULL falls back to the client zone. `trusted` is **server-computed** (V16, #180), never client input. `public_account` is the caller's own visibility preference (V20, #201), set through `PATCH /api/me`. `terms_version INTEGER` + `terms_accepted_at TIMESTAMPTZ`, both **nullable** (V45, #74): the terms the member last accepted, written by `PUT /api/me/terms` on the server's clock |
| `work` | `id UUID` | `kind` (BOOK\|MANGA\|COMIC\|GRAPHIC_NOVEL\|AUDIOBOOK\|POETRY, COMIC to AUDIOBOOK V15/#178, POETRY V62/#818), `title`, `authors` (raw credit line, normalised into `work_author` in V13), `series_title`, `series_id` FK **nullable** (V4), `volume_number`, `synopsis`, `genres` (raw wording, normalised into `work_genre` in V6), `original_year`, `provider`, `provider_ref` (V12) | idx on `kind` and on `lower(title)`, `lower(authors)`, `lower(genres)` (V3), `(series_id, volume_number)` (V4). `CHECK ((provider IS NULL) = (provider_ref IS NULL))` (V12) |
| `series` | `id UUID` | `kind` (BOOK\|MANGA\|COMIC\|GRAPHIC_NOVEL\|AUDIOBOOK\|POETRY, COMIC to AUDIOBOOK V15/#178, POETRY V62/#818), `title`, `original_title`, `total_volumes`, `status` (ONGOING\|COMPLETED\|HIATUS), `cover_url`, `synopsis`, `provider`, `provider_ref` | `UNIQUE(kind, lower(title))` — the key the import path attaches a new volume by |
| `series_follow` | `(user_id, series_id)` | `created_at` | No surrogate key: the pair is the identity, and doubles as the index |
| `series_review` | `id UUID` | `user_id` FK, `series_id` FK, `rating DOUBLE PRECISION NOT NULL` (0.5–5 by halves, V34), `review TEXT` **nullable**, `created_at`, `updated_at` (V22) | `UNIQUE(user_id, series_id)`, idx `(series_id)`. Both FKs `ON DELETE CASCADE`. Surrogate key rather than the `series_follow` shape, since a review is edited and deleted as a row of its own — the unique constraint keeps "one opinion per reader per series" |
| `edition` | `id UUID` | `work_id` FK, `isbn13`, `isbn10`, `publisher`, `language`, `page_count`, `page_count_estimate` (V28), `cover_url`, `format`, `release_date`, `provider`, `provider_ref`, `enrich_attempted_at` (V23), `list_price NUMERIC(8,2)` + `list_price_currency` + `price_checked_at` (V29) | idx on `work_id`, `isbn13`. `CHECK ((provider IS NULL) = (provider_ref IS NULL))` (V12) |
| `library_item` | `id UUID` | `user_id` FK, `edition_id` FK, `status` (TO_READ\|READING\|READ\|ABANDONED — `OWNED` renamed `TO_READ` in V27), `ownership` (OWNED\|BORROWED\|EBOOK\|WISHLIST\|NOT_OWNED, V27, default OWNED), `rating`, `review TEXT` (V7), `acquired_at`, `rank_category_id` FK — the **rank**, a built-in shelf only since V54 | `UNIQUE(user_id, edition_id)`, idx `(user_id, status)` and `(user_id, created_at DESC)` (V3), `(user_id, rating DESC NULLS LAST)` (V7), `(user_id, ownership)` (V27) |
| `reading_progress` | `id UUID` | `library_item_id` **UNIQUE** FK, `current_page`, `percent`, `started_at`, `finished_at` | 1:1 with `library_item` |
| `wishlist_item` | `id UUID` | `user_id` FK, `edition_id` FK, `priority` (PRIORITY\|SOON\|SOMEDAY), `estimated_price NUMERIC(8,2)`, `note` | `UNIQUE(user_id, edition_id)`, idx `(user_id, priority)` and `(user_id, created_at DESC)` (V3) |

The `priority` is stored as its name, so it is **not** what the wishlist is ordered by: the
default ordering maps it to an urgency rank in the query, otherwise `SOMEDAY` sorts ahead of
`SOON` ([#114](https://github.com/zelytra/Librarius/issues/114)). The `(user_id, priority)`
index therefore serves the `priority=` filter and the budget grouping, not the sort — which
is fine: it runs on one user's wishes, a set small enough for the sort to be free. Storing
the rank in a column of its own would buy an index the ordering does not need, at the price
of a denormalised field to keep in step on every write.
| `reading_goal` | `id UUID` | `user_id` FK, `year`, `target_count`, `unit` (BOOKS\|VOLUMES\|PAGES) | `UNIQUE(user_id, year)` |
| `rank_category` | `id UUID` | `user_id` FK **nullable**, `code`, `label`, `color`, `sort_order`, `is_builtin` | `user_id NULL` = shared built-in. `UNIQUE(user_id, code)` (V9) |
| `dashboard_layout` | `user_id VARCHAR(255)` | `sections JSONB` — `[{"code": "...", "hidden": false}, …]` | No surrogate key: one layout per user, so `user_id` is the identity. No row until the first `PUT` (V10) |
| `catalog_cache` | `(provider, query_hash)` | `payload JSONB`, `fetched_at`, `expires_at` | Owned by no user: it caches provider answers, not data. idx on `expires_at` for the purge |
| `genre` | `id UUID` | `code` **UNIQUE**, `label` | `code` is the identity, `label` only what a screen shows (V6) |
| `genre_alias` | `alias VARCHAR(64)` | `code` FK → `genre(code)` | Provider wording → canonical genre. Seed data, never written at runtime (V6) |
| `work_genre` | `(work_id, genre_id)` | — | Both FKs `ON DELETE CASCADE`. idx `(genre_id, work_id)` for the reverse walk (V6) |
| `author` | `id UUID` | `name`, `name_key` **UNIQUE**, `photo_url`, `provider`, `provider_ref`, `created_at` | `name_key` (the fold of `name`) is the identity, `name` only what a screen shows. No `kind`. idx on `lower(name)` for the search of [#196](https://github.com/zelytra/Librarius/issues/196). `CHECK ((provider IS NULL) = (provider_ref IS NULL))` (V13) |
| `work_author` | `(work_id, author_id)` | — | Both FKs `ON DELETE CASCADE`. idx `(author_id, work_id)` — the bibliography walks it that way (V13) |
| `author_follow` | `(user_id, author_id)` | `created_at` | No surrogate key: the pair is the identity, exactly like `series_follow` (V13) |
| `user_follow` | `(follower_id, followee_id)` | `created_at` | Both FKs → `app_user`, `ON DELETE CASCADE`. `CHECK (follower_id <> followee_id)` — no self-follow. PK doubles as the "who this user follows" index; separate idx on `followee_id` for "who follows this user" (V18/#200) |
| `user_block` | `(blocker_id, blocked_id)` | `created_at` | Both FKs → `app_user`, `ON DELETE CASCADE`. `CHECK (blocker_id <> blocked_id)` — no self-block. Stored one-directionally but read symmetrically. PK doubles as the "who this user blocks" index; separate idx on `blocked_id` for the reverse half of the block-between predicate (V21/#203) |
| `upcoming_release` | `id UUID` | `series_id` FK, `volume_number`, `title`, `release_date`, `date_precision` (DAY\|MONTH\|QUARTER\|YEAR), `region` (FR\|JP\|EN), `publisher`, `source` (`manual`\|`catalog`\|provider name), `confidence` (CONFIRMED\|ESTIMATED) | `UNIQUE(series_id, coalesce(volume_number, -1), region)`. No `user_id`: catalog data, like `series` (V8) |
| `edition_sale_link` | `id UUID` | `edition_id` FK `ON DELETE CASCADE`, `store` (`contribution.SaleStore`), `url`, `created_at` (V50/#619) | `UNIQUE(edition_id, store)`. Catalog data, written only by applying a reviewed `catalog_edit` |
| `catalog_edit` | `id UUID` | `submitter_id` and `reviewer_id` FK `app_user` **nullable**, `ON DELETE SET NULL`; `target_type` (EDITION\|SERIES), `target_id UUID`, `changes JSONB` (`{"field": {"before", "after"}}`, canonical strings, sale links one URL per line under `saleLinks`), `status` (PENDING\|APPLIED\|REJECTED\|REVERTED), `verification` (NOT_RUN\|PASSED\|FAILED) + `verification_detail` + `verification_url`, `review_note`, `created_at`, `reviewed_at` (V50/#618, #620) | idx `(status, created_at DESC)` for the admin list; partial `UNIQUE(submitter_id, target_type, target_id) WHERE status = 'PENDING'`. No FK on `target_id`, as for `report`. `notification.catalog_edit_id` (V50) points at it for the `EDIT` notifications |
| `uploaded_cover` | `id UUID` | `content BYTEA`, `created_at` (V63/#198) | A member's cover, always the API's own JPEG of 600 px at most. No user id: the `catalog_edit` whose `coverUrl` carries `/api/covers/uploads/{id}` says who. No FK from `cover_url`, which also holds provider addresses |
| `report` | `id UUID` | `reporter_id` FK `app_user`, `contributor_id` FK `app_user` **nullable** (V19), `target_type` (WORK\|EDITION\|SERIES), `target_id UUID`, `reason` (WRONG_COVER\|WRONG_INFO\|DUPLICATE\|OTHER), `comment TEXT` **nullable**, `status` (OPEN\|DISMISSED\|UPHELD, default OPEN), `created_at` | idx `(target_type, target_id)`, `(reporter_id)` and `(contributor_id)` (V19). No FK on `target_id`: it spans three tables, resolved in the service (V17/#192). `contributor_id` `ON DELETE SET NULL`, read by the trust revocation (V19/#195) |

Built-ins inserted in V1: `or` (#d9b94e), `argent` (#b3b7bf), `bronze` (#c08a5a); `abandon`
(#8f8579) joins them in V11, and `platine` (#8fa9bd, `sort_order` 0, above Or) in V46 (#608).

`V3__pagination_indexes.sql` adds no column: it only backs the server-side pagination of
`/api/library` and `/api/wishlist` with the indexes their default ordering (newest first,
per user) and their `kind` / `title` / `author` / `genre` orderings need. The free-text
search deliberately has no trigram index — it runs on a set already narrowed down to one
user's items; installing `pg_trgm` would need privileges the API role may not have.

`V4__series.sql` turns the series into a first-class object and backfills it: one `series`
row per distinct (`kind`, `series_title`) already in the catalog — folded
case-insensitively, mirroring the `toLowerCase()` deduplication the statistics used to do
— then every matching `work` is attached. `work.series_title` **stays and stays
populated**: `BookView` still exposes it and the deployed front end reads it. It is now the
denormalised label of `series.title`, and is dropped once the front end goes through the
series identifier.

`V5__catalog_cache.sql` adds the second level of the catalog cache. Caffeine stays in front
of it, but it dies with the pod and there is a deployment on every merge to `main`, so the
searches went back out to Open Library and AniList several times a day on quotas the whole
instance shares. A row holds one provider's answer to one canonical request, hashed;
`expires_at` carries the time-to-live — six hours for a search, twelve for the upcoming
releases — because the request type is inside the hash and cannot be read back from the
row. It belongs to no user and holds nothing private: it is a copy of a public catalog.

`V6__normalized_genres.sql` turns the genres into rows and backfills them from the
free-text `work.genres`. It also creates two SQL functions, `genre_parts()` and
`genre_code()`, which define what "the same genre" means:

- a value is **split** on `,` `;` `/` `|` and line breaks — never on a space, "Science
  fiction" being one genre and not two;
- each wording is **folded** into a code: ligatures expanded, accents and macrons mapped
  onto ASCII through an explicit `translate()` table, lower case, every other run of
  characters collapsed into a single hyphen, truncated to the 64 characters of the column.
  `Science-Fiction`, `science fiction` and `SCIENCE FICTION` therefore share the code
  `science-fiction`, and `Poésie` becomes `poesie`;
- what differs by more than spelling — another language, a plural, an abbreviation, a
  publishing category — goes through `genre_alias` (`shounen` → `shonen`,
  `juvenile-fiction` → `jeunesse`, `polar` → `policier`, …);
- a wording holding nothing usable once folded yields no code and is dropped, rather than
  filed under a meaningless one every such wording would share.

`unaccent` would read better than the `translate()` table, but it lives in an extension the
API role may not be allowed to install — the same reason V3 does without `pg_trgm`. The
explicit table also makes the fold independent of the database collation, where `lower()`
alone leaves accented letters untouched under a C locale.

The functions are ported verbatim into `GenreNormalizer`, which every row written after the
migration goes through, and `GenreNormalizerSqlParityTest` runs both over the same wordings
to keep them in step. The two backfill statements are **re-runnable** — both end on
`ON CONFLICT DO NOTHING` — and `GenreBackfillTest` replays them, twice, on a database seeded
with the values the providers actually return.

`work.genres` **stays and stays populated**: `BookView` exposes it and the deployed front
end shows it. It is now the denormalised label list of `work_genre`, and is dropped once the
front end reads the codes. `sort=genre` still orders on it: a work carries several genres, so
there is no such thing as "its" genre to order on.

### How a work comes to hold several editions

No migration is involved, but the rule that fills these two tables changed with
[#49](https://github.com/zelytra/Librarius/issues/49) and it is what makes the 1→N usable.
`CatalogEntryService` used to create a brand-new `work` for every entry, so a work never
held more than one `edition` and two readers of the same novel never shared a catalog row —
the opposite of what [PRODUCT](PRODUCT.md) § 3 promises. It now **matches the work** on
(`kind`, `lower(title)`, `lower(authors)`, `volume_number`) — the key the import path already
deduplicated on — and **always creates the edition**, since the publisher, the ISBN, the page
count and the format are precisely what tells two editions apart.

The lookup rides on `idx_work_title_lower` (V3), which is why it folds `lower(title)` and not
`lower(trim(title))`: an expression the index does not carry would turn every add into a
sequential scan over the catalog. A matched work is only ever **completed** with the columns
it left null (`synopsis`, `original_year`, `genres`, `series_id`, and since V12 the
`provider` / `provider_ref` pair), never overwritten: the row belongs to everyone owning the
title.

Rows created before the change keep the work they founded, duplicates included; nothing
back-fills them. The lookup returns the **oldest** match, so the editions entered from now on
gather on the first of them rather than scattering.

`V7__library_item_review.sql` adds `library_item.review`. It sits on the ownership row
rather than on the shared `work` on purpose: an opinion belongs to one user's copy of a
book, and on `work` it would have been readable by everyone owning the title — the one
thing [PRODUCT](PRODUCT.md) § 6 rule 6 forbids. The index it ships,
`(user_id, rating DESC NULLS LAST)`, backs the "my favourites" filter (`rating >= 4`) and
the ordering by rating; `NULLS LAST` matches the ordering the API applies, so unrated
titles sort after the rated ones rather than ahead of them.

`V8__upcoming_release.sql` adds the table personalised upcoming releases read from
([#57](https://github.com/zelytra/Librarius/issues/57)). It is catalog data — one row per
series and per market, never per user — filled off the request path by
`UpcomingReleaseRefresher` from two feeds (the providers behind their existing 12 h cache,
and the editions of the catalog already dated ahead) and by curated rows (`source =
manual`), which the refresher never overwrites. `release_date` is always stored on the
first day of the window `date_precision` opens, so a provider that only knows the month
never invents a day; `region` says which edition the date belongs to, the one label
`GET /api/releases/upcoming` never drops. The unique index folds a `NULL` volume number
through `coalesce(..., -1)`, since an announcement naming no volume must still collide with
a second refresh of itself, where `NULL` never equals `NULL`.

This migration was implemented ahead of the two placeholders `§ 3` had reserved for it —
the personalisation half of the planned V9 below — and takes **V8** rather than either of
those numbers, being the first version free on `main` at the time it landed. The two
planned entries were renumbered down to keep the roadmap contiguous; neither had been
implemented yet, so nothing shipped needed to move.

`V9__rank_category_unique_code.sql` makes a category name unique per user. `code` is derived
from the label and is what `/api/library?rank=` filters on, so two categories sharing one
code are two shelves a filter cannot tell apart — and nothing stopped `POST /api/categories`
from creating them, since it never looked at what the user already had. PostgreSQL treats
NULLs as distinct, so the constraint does not reach the built-ins (`user_id NULL`): those are
seed data written once by V1. What it cannot express either is a custom code shadowing a
built-in one, the two rows differing by `user_id`; `CategoryService` covers that by refusing
a label whose code is already visible to the user, built-ins included.

Rows that were already duplicated are **renamed, not deleted** — a category carries the rank
of every title filed under it, and dropping the row would unrank them for the sake of a
constraint. The rewrite suffixes the code with `~n`, a separator no generated code can
contain (they are `[a-z0-9-]`), so it can collide neither with an existing code nor with
another rewrite. `idx_rank_category_user` goes away with the same migration: the constraint's
index leads on `user_id` and covers what it was for.

`V10__dashboard_layout.sql` adds `dashboard_layout` ([#54](https://github.com/zelytra/Librarius/issues/54)): the sections the Home screen
shows, and in which order. `sections` is a JSONB array of `{"code": "...", "hidden": false}`
rather than one column per section, because the set is meant to grow — a section added
later is missing from a layout saved before it existed, and `DashboardLayoutService.get`
fills the gap in rather than the client needing to know the defaults itself. No JPA entity
maps the table: `DashboardLayoutService` reads and writes the JSONB column through plain
JDBC and a Jackson `ObjectMapper`, the same choice `V5__catalog_cache.sql` made and for the
same reason — mapping a JSONB column through Hibernate buys nothing for a table nothing
else joins against. No row exists until the first `PUT`: `GET` computes the default order
in memory when it finds none, so an account that never touches the feature costs this
table exactly one indexed lookup that finds nothing.

`V11__abandoned_status.sql` opens the fourth reading status,
[#163](https://github.com/zelytra/Librarius/issues/163), and **changes no structure**.
`library_item.status` is a bare `VARCHAR(16)` holding the name of the enum — no database
enum type, no `CHECK` constraint — so `ABANDONED` was storable before the migration existed,
and `idx_library_user_status` already covers it. What the migration does is say so: a
`COMMENT ON COLUMN` carrying the four values, because the inline comment `V1__init.sql`
wrote next to the column names three and cannot be corrected — Flyway checksums the whole
file, comments included, and that migration has run on every database.

The second half is data: a fourth built-in `rank_category`, `abandon` / *Abandon*, the shelf
a title given up on is filed under and the one the post-abandon screen
([#165](https://github.com/zelytra/Librarius/issues/165)) pre-selects. Built-in, i.e.
`user_id NULL`, for the same reason the three metals are: one shared row every account sees,
that `CategoryService` refuses to rename or delete, and that `/api/library?rank=abandon`
turns into a shelf. The identifier continues V1's series, which also makes the insert
re-runnable through its primary key — `UNIQUE(user_id, code)` from V9 never fires on these
rows, PostgreSQL treating NULLs as distinct.

**What the status does to `reading_progress` is the part worth knowing.** Abandoning stamps
`finished_at` — the day tracking stopped is as worth keeping as a finish date — and touches
neither `percent` nor `current_page`: a book put down at page 120 was read up to page 120,
and completing the position the way `READ` does would erase the one thing the status has to
record. The consequence is that `finished_at` alone **no longer means "read to the end"**,
so the four aggregations counted from it — the annual goal, the timeline buckets, the
average days per book and the author/publisher/language/rank breakdowns, all in
`ReadingProgressRepository` — filter the abandoned out through a single shared clause. Left
out, a book given up on would have advanced the goal and inflated every figure on the Stats
screen. See [API](API.md#reading-progress).

`V12__work_provider_reference.sql` gives `work` the `provider` / `provider_ref` pair
`edition` has carried since V1 and `series` since V4
([#184](https://github.com/zelytra/Librarius/issues/184)). The work is the level the
question is asked at: "the other editions of *this* title" is about the work, not about the
copy somebody owns, so without it no provider could be queried and
[API](API.md) gap A12 could not be closed.

**The two columns are one value**, and a `CHECK` on each table says so —
`(provider IS NULL) = (provider_ref IS NULL)`, the same shape as `ck_upcoming_release_dated`
(V8). A provider name with no reference resolves to nothing and a reference with no provider
belongs to no catalog, so half a pair is refused rather than stored: `provider IS NOT NULL`
can then be read as "there is a record to ask about", with no second column to re-test, and
a half-filled row cannot sit there blocking `CatalogEntryService.complete` against a later
entry that knows the whole thing.

The same migration **clears `edition.provider`** wherever it has no reference next to it.
Every edition row held `'manual'`: `CatalogEntryService` stamped it unconditionally, on
entries typed into the form *and* on titles picked straight off a live Open Library or
AniList hit, and never wrote `provider_ref` at all. The value therefore marked nothing — it
did not say the entry was manual, and it could not be resolved. It is written as "clear
every half-reference", mirroring the constraint, so it is re-runnable and true whatever a
database holds.

**Nothing is backfilled, and nothing can be.** An entry recorded which fields the user saw,
never which search result they came from; re-matching a stored title against a provider
would be a guess dressed up as data. Every work and every edition that exists today
therefore reads as "typed by hand", and only entries added from Discover after this
migration carry a reference — so an absent reference is the normal case for a long while
yet, not an exception, and [#197](https://github.com/zelytra/Librarius/issues/197) has to
treat it as such.

`OpenLibraryProvider` used to put `"openlibrary"` on its results and **no reference**, so a
book added from Discover recorded neither half. Since 2026-11 its search requests the work
key and carries it (`OL45804W`), which is what `/works/{ref}/editions.json` is keyed on.

Neither pair is indexed. Nothing looks a work up *by* its reference: the work is matched on
(`kind`, `lower(title)`, `lower(authors)`, `volume_number`) as it always was, and whoever
reads the reference already holds the row.

`V13__author_entities.sql` turns the authors into rows
([#182](https://github.com/zelytra/Librarius/issues/182)): `author`, `work_author` and
`author_follow`, the same three shapes the series already had. It is the third time the
project makes this move, after the series (V4) and the genres (V6), and it follows the same
plan — add the structure, backfill it from the free-text column, keep that column populated.

**What it reuses from V6, and what it deliberately does not.** Reused: the split of a
free-text list and a fold of each part into a key, through `author_parts()` and
`author_key()`, ported verbatim into `AuthorNormalizer` and kept in step by
`AuthorNormalizerSqlParityTest`. The fold is V6's — ligatures expanded, diacritics mapped
onto ASCII through an explicit `translate()` table, lower case, every other run of characters
collapsed into a single hyphen — at the width of `author.name` rather than of `genre.code`,
and with a longer character table: a genre list is written in French or English, a credit
line in every language that has a writer, and without the Latin Extended-A rows
"Stanisław Lem" and "Stanislaw Lem" would be two people. Collapsing punctuation is what earns
the fold its keep here: the catalogues disagree on the spacing of initials, and
`J.R.R. Tolkien` and `J. R. R. Tolkien` have to land on one row.

**Not reused: `genre_alias`.** That table works because the genres are a closed vocabulary of
a few dozen entries somebody can curate; the authors are not, its author counterpart would
have to hold the world's writers, and a wrong row there does not mis-file a tag — it merges
two people's bibliographies. Two spellings are therefore related **only** when they fold
alike, never by curated fiat. Which is worth stating as a list of what this cannot do, rather
than leaving it to be discovered from the data:

- `Damasio, Alain` splits on the comma into two authors — the accepted cost of splitting on
  the character the providers join with, the same trade-off V6 made for the genres.
- `A. Damasio` and `Alain Damasio` are two rows: nothing expands an initial.
- `Neil Gaiman and Terry Pratchett` is one row: `,` `;` `/` `|` `&` and line breaks separate
  names, words do not, and a rule cutting on " and " would also cut "Bell and Sons".
- Two writers sharing a name are one row. `author.provider` / `author.provider_ref` is where
  the eventual answer lands — a catalogue identifier tells namesakes apart, a spelling never
  will — and both columns are **empty today**: a name folded out of free text names no
  record, and `work.provider_ref` (V12) identifies the work, not the person who wrote it.
  Filling them is a provider change, like the rest of V12's story.

One difference from `genre_code()` in the fold itself: a name the table cannot read at all —
a script it does not cover — keeps its own trimmed text as the key instead of being dropped.
An unreadable genre is noise the statistics are better off without; this is somebody's name,
and it is the only credit that work carries. Such a key can collide with no folded one, those
being `[a-z0-9-]` and never empty by construction. It is not lower-cased either: `lower()` on
a script the table ignores is the database's collation talking, which V6 went out of its way
not to depend on — so two cases of one Cyrillic name are two rows.

The backfill is **re-runnable**, both statements ending on `ON CONFLICT DO NOTHING`, and
`AuthorBackfillTest` replays them twice on a database seeded with the values the providers
actually return. `AuthorService` is its runtime counterpart, called by `CatalogEntryService`
on every entry recorded: without it the backfill would cover the catalog as it stood on
migration day and `work_author` would stop growing the day it was created.

`work.authors` **stays and stays populated**: `BookView` exposes it, the deployed front end
and both export formats read it, and — unlike the two other denormalised labels —
`WorkRepository.findMatch` still deduplicates works on it. It is now the denormalised credit
line of `work_author`, and is dropped once the front end goes through the author identifiers
([#199](https://github.com/zelytra/Librarius/issues/199)). `sort=author` still orders on it:
a work carries several authors, so there is no such thing as "its" author to order on — the
same reasoning as `sort=genre`.

`V14__user_time_zone.sql` adds one nullable column, `app_user.time_zone`
([#75](https://github.com/zelytra/Librarius/issues/75)). It carries an IANA identifier
(`Europe/Paris`), which `PATCH /api/me` validates as a `java.time.ZoneId` before storing, and
is left NULL for everyone who never sets one — a null zone means "use the device's", the
right default, so there is nothing to backfill. It joins the `display_name` and `locale` the
row already held, completing the three editable profile fields the Settings screen now owns.

`V16__app_user_trust_flag.sql` adds the server-computed trust flag
([#180](https://github.com/zelytra/Librarius/issues/180)): `app_user.trusted BOOLEAN NOT NULL
DEFAULT false` and `app_user.trusted_at TIMESTAMPTZ` (NULL until the flag is first earned).
Trust is a private signal — "this account's catalog contributions can be trusted" — and it is
**never** set by a user, on themselves or on anyone else: only the application decides, from the
account's own activity. So it lives entirely off the request path. `TrustEvaluator` is the one
writer, run from a daily `@Scheduled` job, and **no endpoint accepts `trusted` as input** —
`PATCH /api/me` ignores a body that carries it, which a test pins down. The default is `false`
and there is nothing to backfill: an account earns the flag the first time an evaluation finds
it over the criteria, and `trusted_at` records that day.

**Why the criteria are a single method, not a column.** What counts as trustworthy is an open
product question — a blend of tenure, of how much the account has finished reading, and of a
record clean of upheld reports — meant to be retuned. It lives in `TrustEvaluator.qualifies`
behind thresholds read from `application.properties`
(`librarius.trust.min-account-months`, `librarius.trust.min-read-titles`), so retuning it moves
a number rather than touching an endpoint or the schema. The evaluation **only ever grants**:
an account that already earned the flag is left alone. Showing the flag as a badge
([#186](https://github.com/zelytra/Librarius/issues/186)) and revoking it on an upheld report
([#195](https://github.com/zelytra/Librarius/issues/195)) — which is what would feed a non-zero
`upheldReports` signal — are their own issues; the second is why the `MeDto` is deliberately
**not** extended here.

`V17__report_catalog_errors.sql` adds `report`, letting any member flag an error in a shared
catalog object — a swapped cover, a wrong author, a duplicate work
([#192](https://github.com/zelytra/Librarius/issues/192)). It is the write-only foundation the
automatic trust revocation ([#195](https://github.com/zelytra/Librarius/issues/195)) consumes:
a report is created and **never read back through the API**, so nothing here needs a read index
per caller. `reporter_id` carries its author, `ON DELETE CASCADE` like every other row hanging
off `app_user`, so erasing an account erases the reports it filed.

**`target_id` has no foreign key, on purpose.** It points at `work`, `edition` or `series`
depending on `target_type`, and a single column cannot reference three tables — so `report`
resolves the target against the matching table in `ReportService` before inserting, and an
unknown target is a **400** rather than a report filed against nothing. That is the one
integrity check a real FK would have given for free, moved into the service. `status` is
`OPEN` for every row this issue writes; the column exists for what a report feeds later — the
revocation logic and a possible admin view — not for a screen #192 builds, and `DISMISSED` is
declared alongside it as the one transition that milestone names, written by no code yet. The
two indexes serve the two ways a report is reached: `(target_type, target_id)` for "the reports
on this object" (the revocation consumer), `(reporter_id)` for the account-deletion cascade and
a future "who filed the most reports" view.

`V18__user_follow.sql` draws the **first link between two accounts**
([#200](https://github.com/zelytra/Librarius/issues/200)). Until it, no row pointed one
`app_user` at another — `CurrentUser` only ever reads the caller's own id, and every table is
scoped by a single `user_id`. `user_follow` adds the missing edge: `(follower_id,
followee_id)`, both FK `app_user` `ON DELETE CASCADE`, `created_at`, the identity-is-the-key
shape `series_follow` (V4) already uses. It is the **social** follow, deliberately distinct
from `series_follow` and `author_follow`: those link a user to a catalog entity, this links a
user to another user. Following is one-directional and immediate — no request/accept step —
and "friends" is simply the case where both sides did it (the mutual-follow visibility gate is
[#201](https://github.com/zelytra/Librarius/issues/201), and reads off that pair; this
migration is silent on what following *unlocks*). A `CHECK (follower_id <> followee_id)`
refuses a self-follow in the schema, backing the 400 the API returns; the primary key indexes
"who this user follows", and a separate index on `followee_id` covers the reverse, "who
follows this user".

`V19__report_contributor.sql` closes the loop between the report table (V17) and the trust flag
(V16): it lets `TrustEvaluator` **revoke** and not only grant
([#195](https://github.com/zelytra/Librarius/issues/195)). A trusted account that repeatedly
contributes bad data used to keep its badge forever; now an account carrying too many *upheld*
reports against its contributions, over a rolling window, loses it. Two things the report table
lacked feed that verdict:

- **`contributor_id`** — who a report reflects on. `report` already carried `reporter_id` (who
  filed it); the revocation needs the other side, the account that contributed the flagged
  object. It is **nullable** and stays NULL until the contribution attribution
  ([#198](https://github.com/zelytra/Librarius/issues/198)) records who contributed a catalog
  object and stamps it at report time — so **no real row triggers a revocation yet**, and the
  mechanism is exercised by tests that set it directly. `ON DELETE SET NULL`, not `CASCADE` like
  `reporter_id`: erasing the contributor's account forgets who a report was against, it does not
  erase catalog feedback about the object. Indexed for the per-contributor count.
- **`UPHELD`** joins the `status` picklist (`domain.ReportStatus`). `status` is a `VARCHAR` with
  no `CHECK`, so the new value needs no column change — only the enum in code. A report counts
  against a contributor **only once it is `UPHELD`**, never while `OPEN`, so filing reports is
  not a way to strip a stranger of their trust. Nothing writes `UPHELD` yet: that is a
  moderation action behind an admin surface a maintainer must set up (a Keycloak-gated role,
  deliberately **not** built here). Until it exists the count stays zero and the evaluator only
  grants, exactly as V16 shipped it.

The threshold and the window are configuration (`librarius.trust.max-upheld-reports`,
`librarius.trust.report-window-days`), read alongside the grant thresholds in the same single
`TrustEvaluator.qualifies` — grant and revocation are the two directions of one verdict, not two
criteria. Revocation is a state, not a ban: an account whose upheld reports age out of the window
or are dismissed earns the flag back on a later run through the very same gate.

`V20__app_user_public_account.sql` adds the **per-account visibility preference**
([#201](https://github.com/zelytra/Librarius/issues/201)): `app_user.public_account BOOLEAN NOT
NULL DEFAULT false`. It is the first time one account's content becomes readable by another, and
this column is the opt-out of the default rule. A **private** account — the default — is visible
only through a *mutual* `user_follow` (V18): another member sees the caller's shared reviews,
reading activity and library when, and only when, both directions of the follow exist. A
**public** account waives that entirely: its shared content is visible to any signed-in member,
no follow required either way. The column is only the per-account input; the rule itself lives in
one place, the `VisibilityGate` service (`social.VisibilityGate.canView(viewerId, targetId)`),
which every cross-account endpoint in the milestone calls rather than re-deriving it — and which
is the single site the block check ([#203](https://github.com/zelytra/Librarius/issues/203)) will
be added to. It defaults to `false`, so every existing account stays private with no backfill,
and it is the account's own choice, set through `PATCH /api/me` alongside the display name and
locale. What the gate *reveals* — reviews, the reading feed — is other issues; this migration and
service are the mechanism only.

`V21__user_block.sql` draws the **second** link between two accounts
([#203](https://github.com/zelytra/Librarius/issues/203)), the block, on the same shape as the
follow (V18): `(blocker_id, blocked_id)`, both FK `app_user` `ON DELETE CASCADE`, `created_at`,
the pair-is-the-key form, and a `CHECK (blocker_id <> blocked_id)` refusing a self-block in the
schema behind the 400 the API returns. It **takes V21**, right after the visibility gate's V20
above (#201) — the two land in that order, gate then block, with no gap between them.

**Stored one-directionally, read symmetrically.** Only the blocker's row exists — alice blocking
bob writes `(alice, bob)` and nothing else, so only alice ever learns of the block — but a block
hides content **both ways**. Whoever gates one member's content on another therefore reads the
table through `UserBlockRepository.isBlockBetween(a, b)`, which tests *either* ordering, never
`isBlocking`: the blocked party is as cut off from the blocker's shared content as the reverse.
That predicate is the reusable one the visibility gate ([#201](https://github.com/zelytra/Librarius/issues/201))
and later the feed and reviews consult, and it runs **before** #201's own rule and
short-circuits it.

**A block overrides a follow, without touching the follow rows.** Existing `user_follow` edges
are left as-is — no silent unfollow — and `UserFollowService.follow` refuses a **new** follow
with 400 for as long as a block stands between the two accounts, in either direction. Unblocking
removes the one row and restores whatever the follow and (future) public-account rules would
otherwise grant. The primary key indexes "who this user blocks"; the separate index on
`blocked_id` covers the reverse ordering the symmetric predicate needs. The author-specific
clause the specification also names — a blocked author barred from reviewing a book about them —
is **out of scope** until an account can be tied to an author identity (the v0.8 milestone);
this migration ships the generic block only.

`V23__import_completeness.sql` repairs what imports left behind. It adds
`edition.enrich_attempted_at`, stamped by the import enricher on every lookup, matched or not,
so an edition the catalog cannot complete goes to the back of the queue for a week instead of
holding its head: before it, the newest 25 unmatched titles were picked again on every run and
the rest of a large import was never looked up. (`V64__retry_covers_by_isbn.sql` clears that stamp
on imported editions with an ISBN and no real cover, so that they are looked up by ISBN, #845.) It also gives every `READ` item with no
`reading_progress` one at 100 % (page = page count when known), with **no** `finished_at`: the
import used to record none, so the Detail screen read "not started" on a read book, and the
reading date it lost is not invented. Imports now record it themselves (`ImportService`).

`V22__series_review.sql` adds `series_review`, letting a member rate and review a series as a
whole ([#190](https://github.com/zelytra/Librarius/issues/190)), on top of the per-title review
`library_item.rating`/`review` already carry (V7, #48). The two never mix: a title review sits on
one owned edition and a series review sits on the run as a whole, so a reader with three volumes
of a series in the collection still has only one opinion of the series, independent of the three
they may hold of each volume. Kept exactly as private as the title review — returned to nobody
but its author, scoped by `CurrentUser.id()` on every read and write, and never aggregated into
anything the title review reports on. Making a review visible to other members and rolling
reviews up into a public score are both explicitly out of scope here —
[#205](https://github.com/zelytra/Librarius/issues/205) and
[#206](https://github.com/zelytra/Librarius/issues/206) respectively — so the migration and the
API built on it only ever read and write the caller's own row.

A surrogate `id` is the primary key here, unlike `series_follow`'s `(user_id, series_id)`: a
follow is a flag with nothing else to carry, where a review is edited and deleted as a row in
its own right, which reads better against an identifier of its own.
`UNIQUE(user_id, series_id)` keeps the "one opinion per reader per series" rule the follow table
gets for free from its composite key. `rating` is `NOT NULL` — unlike
`library_item.rating`, which can sit unrated on an owned title that exists regardless — because
the row itself only exists once the caller has chosen to leave one; removing the opinion is a
`DELETE`, not a `PUT` carrying a null rating.

### V27–V29 — status families, estimated lengths, prices (#411, #414, #421)

**V27** splits what `library_item.status` used to mix. The column keeps the **reading
status**, its `OWNED` value renamed `TO_READ` (the to-read pile); a new `ownership` column says
whether the reader has the book: `OWNED` (on the shelves), `BORROWED`, `EBOOK`, `WISHLIST`,
`NOT_OWNED`. `WISHLIST` is the library side of a `wishlist_item` on the same edition —
`OwnershipService` creates the wish when it is set and deletes it when it is left, and the
wishlist's acquire and delete paths move the ownership back (`OWNED`, `NOT_OWNED`). The enum
still reads `OWNED` from a query string or an older archive (`LibraryStatus.fromString`,
`@JsonAlias`).

**V28** adds `edition.page_count_estimate`, filled for every edition without a `page_count`:
the average of the known volumes of its series, else a per-kind figure
(`PageCountEstimator.defaultFor`: book 320, manga 192, comic 56, graphic novel 160). The real
count stays in `page_count` and always wins; every aggregation reads
`coalesce(page_count, page_count_estimate)` and `BookView.pageCountEstimated` flags a guess. A
new edition gets the per-kind figure on insert (`@PrePersist`), and an hourly pass refines it
from the series.

**V29** adds the publisher's price, from UNIMARC `010$d` of the BnF record. `PriceRefresher`
looks up, in batches of 40 every 10 minutes, the editions with an ISBN that sit in a library or
a wishlist, and stamps `price_checked_at` whether a price was found or not (retry after 60
days).

### V30 — series checks and the reader's own price (#429, #431)

`series.volumes_checked_at` stamps every series whose volume count was asked of the providers,
found or not: `SeriesRepository.needingVolumeCount` takes the never-asked first and retries
after `VOLUME_RETRY_DAYS` (7), so a series no provider knows no longer holds the others back.
The BnF now answers `seriesVolumes` too (highest volume number among the records of that series
title). The refresher runs hourly, for the reader's series right after an import
(`ImportFollowUp`), and for a series opened by an add once its transaction commits.

`library_item.price` is the reader's own price for their copy, private to their row; the
shared `edition.list_price` is never written by it. The library value counts it first.

### V31 — achievements (#287)

`user_achievement(user_id, code, tier, unlocked_at, seen_at)`, primary key `(user_id, code,
tier)`, `ON DELETE CASCADE` from `app_user`. The catalogue is code
(`achievement.Achievement`): only unlocks are stored, so an earned tier stays earned when the
data behind it changes. XP (the unlocked tiers' rewards + 10 per book read) and the level
(`50 × (L − 1)^1.5` XP for level L) are derived, never stored.
`app_user.achievements_evaluated_at` makes the first evaluation retroactive and silent
(unlocks stored as seen). `library_item.was_abandoned` remembers a title was given up on, so
finishing it later unlocks `COMEBACK`, the one event-borne achievement. The library reset
deletes the unlocks and clears the evaluation stamp.

### V32 — the reader's own page count and format (#446, #447)

`library_item.page_count` (positive, nullable) is the reader's length for their copy, private
like `price`; `LibraryItem.effectivePageCount()` and every aggregation read
`coalesce(li.page_count, e.page_count, e.page_count_estimate)`. `library_item.format`
(`BookFormat`: POCKET, PAPERBACK, HARDCOVER, LARGE, DELUXE, BOX_SET, nullable) is the format of
the copy. Both travel in the export.

### V33 — library views and the audiobook ownership (#451, #455)

`library_view` holds a reader's saved layouts of the library: `name`, `position`, `kind`,
`shelf` (the screen's `shelf` parameter, e.g. `rank:or`), `sort` (a `LibrarySort` name or
`manual`), `layout` (`grouped`/`flat`, checked) and `group_by_category`. `library_view_entry`
is the manual order: one row per placed entry, either a title (`item_id`) or a series block
(`series_id`) — exactly one of the two, checked — at a `position`; unique per view and target,
`ON DELETE CASCADE` from the view, the item and the series. `LibrarySort.MANUAL` orders by the
entry's position through a subquery bound to `:view`, the unplaced titles after by activity.
`Ownership.AUDIOBOOK` joins the enum; the column's comment is updated (no constraint to
change, the column is a plain `VARCHAR(16)`).

### V34 — half-star ratings (#484)

`library_item.rating` and `series_review.rating` become `DOUBLE PRECISION` (a double holds
every half exactly), checked `BETWEEN 0.5 AND 5` and on the half step (`rating * 2 =
floor(rating * 2)`); `library_item`, which had no check, first loses any value outside 1–5.
The API mirrors the check with `@HalfStar`; the CSV export writes a whole rating as `5`.

### V35 — reports (#489, #490)

`feedback`: `id`, `user_id` (→ `app_user`, `ON DELETE SET NULL`), `kind` (`BUG`, `IDEA`,
`OTHER`, `ERROR`, checked), `source` (`USER`, `WEB`, `API`, checked), `message`, `details`
(logs or stack trace), `page`, `app_version`, `user_agent`, `fingerprint` (unique where not
null — one row per error), `occurrences`, `created_at`, `last_seen_at` (indexed desc). Read
by the admins only.

### V36 — user activity (#491)

`user_activity(user_id → app_user ON DELETE CASCADE, day, last_seen_at)`, PK `(user_id,
day)`, idx `last_seen_at`. Active per day = rows per day; active now = `last_seen_at` within
5 minutes.

### V37 — report triage status (#495)

`feedback.status VARCHAR(10) NOT NULL DEFAULT 'NEW'` checked in (`NEW`, `SEEN`, `HANDLED`,
`IRRELEVANT`), `feedback.status_changed_at TIMESTAMPTZ`, idx `(status, last_seen_at DESC)`.

### V38 — social feed (#209, #210)

`feed_event(id, user_id → app_user CASCADE, type FINISHED_READING|WISHLIST_ADDED|REVIEW_SHARED,
edition_id → edition CASCADE, created_at)`, unique `(user_id, type, edition_id)`, idx
`(user_id, created_at DESC)`. `feed_reaction(feed_event_id → feed_event CASCADE, user_id →
app_user CASCADE, emote LOVE|FUNNY|WOW|CLAP|SAD, created_at)`, PK `(feed_event_id, user_id)`.
`feed_comment(id, feed_event_id → feed_event CASCADE, user_id → app_user CASCADE, comment,
created_at)`, idx `(feed_event_id, created_at)`. An edition rather than a generic
`target_type/target_id`: every event is about a book, and a real foreign key keeps the log
from pointing at a row that is gone.

The unique key is per edition, yet the rule is **one event per member, type and work** (#761):
`FeedService.record` inserts nothing when an event of that type exists on another edition of
the work, and `followEdition` moves a member's events to the edition their copy moved to
(`EditionService.switchEdition`, `moveToKind`). **V57** merged the duplicates that predate it:
the event on the member's current copy is kept (else the oldest), the others' comments,
reactions and reaction/comment notifications move to it, their `ACTIVITY` notifications go.

### V58 — folded duplicate series merged (#767)

Since #642 `SeriesRepository.findByKindAndTitle` falls back on `genre_code(title)` (accents,
case and punctuation folded), so « Toilet-Bound » finds « Toilet Bound ». V58 merges the
spellings founded before that, per kind, into the oldest series: works (and their
`series_title`), follows, series reviews, view entries and announced releases move unless the
reader / view / volume already has one on the series kept; `report` and `catalog_edit` targets
are repointed; the kept series takes the cover, synopsis, original title and status it lacked
and the longest announced run. Distinct titles (« Berserk » / « Berserk Edition Prestige ») are
not touched.

### V59 — prices of invalid ISBNs cleared (#772)

`BnfProvider.priceByIsbn` only reads a price for a valid ISBN-13, and the record must carry that
very ISBN (no fallback on another printing). V59 sets `list_price` (and its currency) to NULL on
every edition whose `isbn13` is NULL or not `97[89]` + 10 digits, the prices such entries had
borrowed from an unrelated book. Replayed by `InvalidIsbnPriceCleanupTest`.

### V60 — a read title stands on its last page (#777)

`reading_progress` of every `READ` item gets `percent = 100` and `current_page` = the edition's
`page_count`, else its `page_count_estimate`, else the page it was on. At runtime
`ProgressView.of(…, finished)` and the export say the same for a read title, whatever is stored.
Replayed by `FinishedProgressTest`.

### V61 — credits that name several people with no separator (#783)

An author whose `name_key` has 4–16 words and reads exactly as two or more other authors (each of
at least two words) is split: a recursive CTE walks the words, joining each prefix on
`author.name_key`; the cut with the fewest authors wins, ties to the longest first one — the
rule `AuthorService.splitIntoKnownAuthors` applies when a title is recorded. Each work credited
to the concatenation is credited to its authors, each follow of it becomes a follow of each,
then the concatenated row is deleted (`work_author` and `author_follow` cascade). A name only
partly made of known authors is left as it is. Replayed by `SplitAuthorCreditsBackfillTest`.

### Series merged on a proposal (#782, no migration)

`SeriesRepository.mergeInto(duplicate, kept)` runs the statements of V58 for one pair. It is
the `write` of the `duplicateOf` series field (`CatalogFields`), reached only through an
applied `catalog_edit`; the edit is then repointed at the series kept. Not revertable.

### V39 — profile pictures (#500)

`app_user.avatar_version BIGINT` (null = no picture; epoch millis of the last upload, so a
screen keys its cache on it) and `user_avatar(user_id PK → app_user CASCADE, content BYTEA,
updated_at)`. The content is always the API's own 256 px JPEG, never the upload.

### V40 — Keycloak username (#499)

`app_user.username VARCHAR(255)`, written at creation and refreshed by `CurrentUser.require()`
when the token's `preferred_username` (else the principal name) differs. Shown to admins only.

### V41 — notifications (#516, #211)

`notification(id, user_id → app_user CASCADE, type ACTIVITY|REACTION|COMMENT, actor_id →
app_user CASCADE, feed_event_id → feed_event CASCADE, comment_id → feed_comment CASCADE, emote,
created_at, read_at)`, idx `(user_id, created_at DESC)` and the unread ones.
`user_follow.notify BOOLEAN NOT NULL DEFAULT true` (a follow notifies of activity unless switched
off on the profile) and `app_user.notify_comments BOOLEAN NOT NULL DEFAULT true`.

### V43 — the copy's reading language (#566)

`library_item.language VARCHAR(8)`, nullable: the ISO 639 code of the language the reader read
their copy in — theirs, beside `edition.language` from the catalog. Exported and re-imported
with the archive.

### V42 — follow notification (#544)

`notification.type` also takes `FOLLOW` — someone started following the recipient — and
`feed_event_id` becomes nullable for it alone (`ck_notification_event`: every other type keeps
its event). A new follow from the same member replaces their earlier `FOLLOW` row.

### Cascades

Nearly every FK pointing at `app_user` is `ON DELETE CASCADE`: deleting an `app_user` wipes all
of their data — handy for GDPR account deletion. `user_follow` points at `app_user` **twice**, so
deleting an account removes both the follows it issued (`follower_id`) and the follows aimed at
it (`followee_id`) in the same statement, leaving no dangling edge behind (#200). `user_block`
(V21) points at `app_user` **twice** the same way, so erasing an account removes both the blocks
it issued (`blocker_id`) and the blocks aimed at it (`blocked_id`), leaving nothing dangling
either (#203). The one deliberate exception is `report.contributor_id` (V19),
`ON DELETE SET NULL`: a report is feedback
about a shared catalog object that outlives its contributor's account, so erasing that account
forgets who the report was against rather than erasing the report. `report.reporter_id`, on the
same table, stays `CASCADE` — erasing an account still erases the reports it *filed*.
`library_item.rank_category_id` is `ON DELETE SET NULL` and `library_item_category` cascades
(V54). **Deleting a category detaches the
titles, it never deletes them**: a rank is a label stuck on a book, so dropping the label
cannot drop the book. `CategoryService.delete` clears the column itself before removing the
row, so the intent is readable from the code and not only from a DDL clause.

`V56__reading_month_only.sql` ([#651](https://github.com/zelytra/Librarius/issues/651)) adds
`reading_progress.finished_month_only BOOLEAN NOT NULL DEFAULT false`: Booknode's reading
history names the month of a reading, never the day, so such a finish is stored on the first
of the month and flagged. `ReadingProgressService` keeps the flag only while the finish stays
that very date: a day the reader gives, today's, or none clears it. The export carries it
(`ExportProgressDto.finishedMonthOnly`, absent when false).

`V55__imported_category_color.sql` ([#648](https://github.com/zelytra/Librarius/issues/648))
gives every custom `rank_category` without a colour the default one (`#9a8fa6`,
`CategoryService.DEFAULT_COLOR`): an import created its categories colourless, and a selected
one then looked unselected. `ImportService` now colours what it creates.

`V54__library_item_categories.sql` ([#646](https://github.com/zelytra/Librarius/issues/646))
adds `library_item_category (library_item_id, category_id)`, primary key on both, each column
`ON DELETE CASCADE`, indexed on `category_id`: the reader's own categories a title is filed
under, as many as they like ("Or + Polar"). `library_item.rank_category_id` keeps the **rank**,
a built-in shelf (Platine, Or, Argent, Bronze, Abandon), at most one. The migration moves every
custom category held in the column into the join table and clears the column for it.
`CategoryService.delete` removes the join rows with the rank, like the column.

`V53__notification_edit_outcome.sql` ([#634](https://github.com/zelytra/Librarius/issues/634)) adds
`notification.edit_outcome VARCHAR(16)`: what an `EDIT` notification said when it was sent —
`APPLIED`, `REJECTED`, `REVERTED`, `VERIFIED`, `TRUSTED` or `UNVERIFIED` — rather than the
proposal's current status. No migration accompanies #636: `library_item.price` and
`library_item.page_count` stay in place for the export and the archive import, but no figure
reads them any more — the edition's `page_count` (or estimate) and `list_price` are the only
ones.

`V52__catalog_edit_trusted.sql` ([#631](https://github.com/zelytra/Librarius/issues/631)) adds
`catalog_edit.applied_by_trust BOOLEAN NOT NULL DEFAULT false`: a trusted member's proposal is
applied on their standing, like an admin's, and the flag tells the admin view why it went
through without review.

`V51__trust_override_and_admin_flag.sql` ([#625](https://github.com/zelytra/Librarius/issues/625))
adds `app_user.trust_override BOOLEAN` — NULL leaves trust to `TrustEvaluator`, true or false is an
admin's choice it keeps — and `app_user.admin BOOLEAN NOT NULL DEFAULT false`, the Keycloak role
mirrored on each of the member's requests (like `username`, V40) so another member's profile can
show it. `trusted` stays the one column every screen reads.

`V50__catalog_edits.sql` opens the shared catalog to member edits
([#618](https://github.com/zelytra/Librarius/issues/618)). A proposal is stored as a **diff**
rather than as a copy of the record: only the fields that differ, each with the value it
replaces, so the admin view reads it at a glance and a revert writes back exactly what was there.
The values are canonical strings (`contribution.CatalogFields`) — a JSONB column rather than a
table of field rows, since nothing queries inside a diff. The submitter is `SET NULL` on account
erasure, unlike the `CASCADE` of personal rows: the history of what changed in a catalog every
reader shares is not the member's personal data. `edition_sale_link` holds the store pages of an
edition ([#619](https://github.com/zelytra/Librarius/issues/619)), one per store; the store is
derived from the URL host against a closed list, which is also what keeps the server-side fetch
of the automatic check ([#620](https://github.com/zelytra/Librarius/issues/620)) off arbitrary
hosts. `notification` gains the `EDIT` type and its `catalog_edit_id`.

## 2. Known limits of the current model

| # | Limit | Impact |
|---|---|---|
| L1 | ✅ Lifted by V4 — `series` table, `work.series_id`, `series_follow` | — |
| L2 | ✅ Lifted by V6 — `genre`, `genre_alias`, `work_genre` | — |
| L3 | ✅ Lifted by V13 — `author`, `work_author`, `author_follow` ([#182](https://github.com/zelytra/Librarius/issues/182)) | — |
| L4 | **No reading history** | A re-read overwrites `started_at`/`finished_at` |
| L5 | ✅ Lifted by V5 — `catalog_cache` behind Caffeine | — |
| L6 | ✅ Lifted by V10 — `dashboard_layout` ([#54](https://github.com/zelytra/Librarius/issues/54)) | — |
| L7 | **No `notification_pref`** and no notification channel | No alerting possible |
| L8 | ✅ Lifted by V8 — `upcoming_release`, read through `GET /api/releases/upcoming` | — |
| L9 | ✅ Lifted by V4 — `series_follow` | — |
| L10 | **`work.series_title` still duplicates `series.title`** | Two sources of truth for one label until the front end reads `series_id`; dropped in a later migration |
| L11 | **`work.genres` still duplicates `work_genre`** | Same, for the genres: the raw wording stays until the front end reads the codes |
| L12 | **`work.authors` still duplicates `work_author`** | Same, for the authors — and one step further behind the two others: `WorkRepository.findMatch` deduplicates works on the raw credit line, so it cannot be dropped on the front end's say-so alone |
| L13 | **No author is disambiguated beyond their spelling** | Two writers of one name share a row, and an initial never resolves to the name it stands for. `author.provider_ref` is the way out and nothing fills it — see V13 above |

## 3. Planned changes

> table (V17, #192), the member follow (V18, #200), the report contributor (V19, #195), the
> visibility gate (V20, #201), the member block (V21, #203) and the series review (V22, #190).
> The plan below therefore starts at **V23**. Both planned entries have been renumbered up as
> each migration landed — as they were at V22, V21, V20, V19, V16, V15, V14, V13, V12 and V11 —
> and since neither is implemented, nothing that shipped had to move.

### V23 — Drop the denormalised labels & reading history

`work.series_title` and `work.genres` go away as soon as the front end reads `series_id`
(#45, #46) and the genre codes:

```sql
ALTER TABLE work DROP COLUMN series_title;
ALTER TABLE work DROP COLUMN genres;
DROP INDEX idx_work_genres_lower;             -- V3, on the dropped column
```

`work.authors` is a third denormalised label and is **not** on that list yet: the front end
reading author identifiers (#199) is only half of what holds it up, `WorkRepository.findMatch`
deduplicating works on it being the other half. Dropping it means giving the work match
another key first.

A re-read stops overwriting the previous one:

```sql
CREATE TABLE reading_session (
    id              UUID PRIMARY KEY,
    library_item_id UUID NOT NULL REFERENCES library_item (id) ON DELETE CASCADE,
    started_at      DATE,
    finished_at     DATE,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

### V24 — Notifications

`notification_pref (user_id PK, prefs JSONB)`, the last table this slot still reserves.
The two others it used to hold have shipped ahead of it: `upcoming_release` as V8 (#57) and
`dashboard_layout` as V10 (#54) — see § 1. It moved from V21 to V24 as the visibility gate
(V20, #201), the member block (V21, #203) and the series review (V22, #190) each took a real
number ahead of it.

## 4. Rules for writing migrations

1. Naming `V<n>__snake_case_description.sql`, strictly increasing numbering.
2. **Never modify a migration already merged into `main`** — Flyway fails on a diverging
   checksum. Fix it with a new migration instead.
3. The data migration goes in the same migration file as the structural change.
4. Add the column as **nullable**, backfill it, then constrain it — in three steps if the
   table is large.
5. Update the Panache entity **and** this document in the same PR.
6. Check it locally: `pnpm infra:up && cd apps/api && ./mvnw quarkus:dev` must start with no
   Hibernate validation error.

> The comments inside the already-shipped migrations (`V1__init.sql`,
> `V2__progress_and_ranks.sql`) are in French and stay that way: Flyway checksums the whole
> file, comments included. New migrations are written in English.
