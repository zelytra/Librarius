# REST API — Librarius

Base path: `/api`. Every resource is `@Authenticated` (Keycloak JWT in
`Authorization: Bearer …`), with two documented exceptions: the covers under
`/api/covers` (`@PermitAll`, an `<img>` sends no token) and the agents' reports endpoint (`@PermitAll`
behind an `X-Api-Key`, #518).
Reference contract: `openapi/openapi.yaml` (generated at build time).

> ⚠️ Any change to a resource or a DTO requires regenerating the schema **and** the TS
> client, otherwise the `openapi-sync` CI job fails:
> `cd apps/api && ./mvnw -B package -DskipTests && cd ../web && pnpm gen:api`

## Inventory

| Method | Path | Role |
|---|---|---|
| GET | `/api/me` | Current profile (`MeDto`) — creates the `app_user` on the fly |
| PATCH | `/api/me` | Updates the caller's own profile (`UpdateMeDto`) — display name, language, time zone, visibility preference. See [Profile](#profile) |
| PUT | `/api/me/terms` | Records the caller's acceptance of the terms of service and privacy policy (`AcceptTermsDto {version}` → `MeDto`) — see [Terms acceptance](#terms-acceptance) |
| DELETE | `/api/me` | Deletes the account and everything in it (`AccountDeletionDto`) — see [Account deletion](#account-deletion) |
| GET | `/api/me/following` | The members the caller follows (`MemberSummaryDto`) — see [Following members](#following-members) |
| GET | `/api/me/followers` | The members that follow the caller (`MemberSummaryDto`) |
| GET | `/api/me/blocked` | The members the caller blocks (`MemberSummaryDto`) — see [Blocking members](#blocking-members) |
| GET | `/api/users/{id}/shelf?shelf=&page=&size=&q=` | A member's shelf (#514): `library`, `toRead` (status `TO_READ`) or `wishlist`, by lower(title); `MemberShelfPageDto` of `ProfileTitleDto(book: MemberBookDto, status, rating if shared, review null, finishedAt, percent)`. `VisibilityGate.canView` else 404; another shelf 400 |
| GET | `/api/users/{id}/profile` | A member's profile (`MemberProfileDto`, #497) — public surface for anyone signed in, `reading` (`ProfileReadingDto`) only when `VisibilityGate.canView`; 404 unknown or across a block either way |
| PUT | `/api/users/{id}/follow` | Follow another member — 204, idempotent. 400 on self, 400 while a block stands, 404 on an unknown id |
| DELETE | `/api/users/{id}/follow` | Unfollow another member — 204, idempotent. 400 on self, 404 on an unknown id |
| PUT | `/api/users/{id}/follow/notify` | `FollowNotifyDto(notifyActivity @NotNull)` → 204; sets `user_follow.notify` (#516). 404 when the caller does not follow them |
| PUT | `/api/users/{id}/block` | Block another member — 204, idempotent. 400 on self, 404 on an unknown id |
| DELETE | `/api/users/{id}/block` | Unblock another member — 204, idempotent. 400 on self, 404 on an unknown id |
| GET | `/api/export?format=csv\|json` | Everything the caller entered — see [Export](#export) |
| GET | `/api/export/{jobId}` | A deferred export: the file, or 202 while it is being built |
| GET | `/api/admin/pending` | `@RolesAllowed("admin")` — `AdminPendingDto(unreadTickets, pendingEdits, openReports, total)` (#635): the Admin badge and the tabs' numbers |
| DELETE | `/api/notifications/{id}` | Deletes one of the caller's notifications (#629) — 204; 404 for an unknown id or another member's |
| DELETE | `/api/notifications` | Deletes every notification of the caller (#629) — 204 |
| GET | `/api/catalog-edits/fields?targetType=&targetId=` | The edit form's starting point (#618): `CatalogEditFieldsDto(fields: name → canonical value, saleLinks, pendingByMe)`; 404 unknown record — see [Catalog edits](#catalog-edits) |
| POST | `/api/catalog-edits` | `CatalogEditCreateDto(targetType EDITION\|SERIES, targetId, fields, saleLinks?)` → 201 `CatalogEditDto` |
| POST | `/api/catalog-edits/covers` | A member's cover (#198), `image/jpeg` or `image/png` body of 2 MB at most → 201 `UploadedCoverDto(url)`, the `coverUrl` to propose or to give a hand-typed book; 400 empty, 413 too heavy or too large, 415 anything else, 429 past 30 an hour — see [Catalog edits](#catalog-edits) |
| GET | `/api/editions/{id}/sale-links` | `SaleLinkDto(store, url)[]` (#619), for any member; 404 unknown edition |
| GET | `/api/admin/catalog-edits?page=&size=&status=` | `@RolesAllowed("admin")` — `CatalogEditPageDto`, newest first |
| POST | `/api/admin/catalog-edits/{id}/approve\|reject\|revert` | `CatalogEditDecisionDto(note ≤1000)` → `CatalogEditDto`; 404 unknown, 409 wrong state |
| GET | `/api/admin/reports?page=&size=&status=` | `@RolesAllowed("admin")` — `AdminReportPageDto` (#621) |
| PUT | `/api/admin/reports/{id}/status` | `ReportStatusDto(status OPEN\|UPHELD\|DISMISSED)` → 204; 400, 404 |
| GET | `/api/catalog/search?q=&author=&year=&language=&publisher=&isbn=&kind=&limit=` | External catalog search — see [Catalog search](#catalog-search). `kind` is repeatable and optional (omitted = every medium), `limit` clamped to 1–40 |
| GET | `/api/catalog/upcoming?kind=&limit=` | Generic provider trends, same answer to every caller. `kind` defaults to `MANGA`, `limit` clamped to 1–50. No longer read by the Home screen — see `/api/releases/upcoming` |
| GET | `/api/releases/upcoming?kind=&seriesId=&authorId=&limit=` | Personalised upcoming releases — see [Upcoming releases](#upcoming-releases). `kind` unrestricted by default, `limit` clamped to 1–50 |
| POST, DELETE | `/api/admin/releases`, `/api/admin/releases/{id}` | Admin only: a checked French date (`CurateReleaseDto`), or its withdrawal (#614) |
| PATCH | `/api/me/preferences` | Merges the display preferences that follow the account (`PreferencesDto`, #613) |
| GET, PUT | `/api/me/push` | The three push opt-ins (`PushPrefsDto`, #69) |
| PUT, DELETE | `/api/me/push/devices`, `/api/me/push/devices/{token}` | Registers / forgets an FCM device token (#69) |
| GET | `/api/library?page=&size=&sort=&kind=&status=&rank=&genre=&minRating=&q=&ownership=` | One page of the owned titles (`LibraryPageDto`) — see [Pagination](#pagination). `status` is `TO_READ` (`OWNED` still accepted), `READING`, `READ` or `ABANDONED`; `ownership` is `OWNED`, `BORROWED`, `EBOOK`, `AUDIOBOOK` (#455), `WISHLIST` or `NOT_OWNED` (#411); `sort=manual&view=<id>` follows one of the caller's views (#451), 400 without one |
| GET | `/api/library/{id}` | A single owned title (`LibraryItemDto`), 404 if it is not the caller's |
| POST | `/api/library/matches` | Which search results the caller already holds (#757): `{items: [CatalogRefDto(kind, title, isbn13, seriesTitle, volumeNumber)]}`, at most 40 → `LibraryMatchDto(index, libraryItemId, status, ownership, match)` for the held ones only. `match` is `EDITION` (same ISBN) or `VOLUME` (same volume of the same series, the series title folded like `genre_code`, read out of the title when not given), else `TITLE` (#816: same kind and title folded by `GenreNormalizer.code` = `genre_code`, one query per kind — another printing of a standalone book, or a copy held with no ISBN). Discover and the catalog fiche say « Dans ta bibliothèque » instead of a blind add |
| POST | `/api/library` | Adds a title (`LibraryCreateDto`: `book`, `status`, `ownership`, `rating`, `acquiredAt`) — creates `work`+`edition` if needed; `ownership: WISHLIST` also creates the wish |
| PUT | `/api/library/{id}/kind` | Files the title under another kind for this reader (`KindDto`, #454): the copy moves to an edition of a work of that kind (found or created), keeping ISBN, publisher, length, cover and every field of the item; other readers' copies are untouched |
| GET/POST | `/api/views` | The caller's saved library views (`LibraryViewDto`), or a new one (`LibraryViewInput`: `name`, `kind`, `shelf`, `sort` incl. `manual`, `layout`, `groupByCategory`) — 201, 409 past 20 views (#451) |
| PUT/DELETE | `/api/views/{id}` | Updates / deletes a view of the caller's; 404 for anyone else's |
| PUT | `/api/views/{id}/order` | Replaces the view's manual order (`LibraryViewOrderDto.keys`: `item:<id>` / `series:<id>`, at most 5 000); duplicates, malformed keys and titles not the caller's are dropped |
| PUT | `/api/series/{id}/rank` | Files every volume of the series the caller holds under one category (`RankAssignDto`, null clears the rank), 204 — a built-in sets their rank, one of the reader's own is added to each volume's categories (#646); 404 when they hold none (#451). `SeriesSummaryDto.rankCode` is the category most of their volumes carry |
| GET | `/api/stats/readings/months` | The Stats calendar's months (#790): `ReadingMonthsDto(months, undated)` — each `YYYY-MM` a finished reading ends in, newest first, with its `readings` count (abandoned left out), and `undated`, the titles marked read with no finish date |
| GET | `/api/stats/readings?from=&to=` | The finished readings that **overlap** a window (`finishedAt >= from` and its start, or its finish alone, `<= to` — a reading that runs on into the next month is in both, #786), oldest finish first (`ReadingSpanDto`: item, title, cover, kind, `startedAt`, `finishedAt`, `days` both ends counted, null without a start, `finishedMonthOnly` — #651, only the month of the finish is known, `finishedAt` being its first day; the reader's `rating` and the edition's `pageCount`, both nullable, for the reading list #661); abandoned titles left out; current month by default, 400 for a window ending before it starts (#479) |
| GET | `/api/works/{id}/friends` | People the caller follows who read, own or wish for the title (`FriendOnWorkDto`), each through `VisibilityGate`; same work, or a work with the same title and authors; rating only when shared (#452) |
| GET | `/api/works/{id}/external` | Other communities' ratings (`ExternalRatingDto`): Open Library by work key or ISBN, AniList for a manga by id or exact title; credited, linked, cached 12 h (#453) |
| GET | `/api/authors/{id}/external` | The opening of the author's French Wikipedia article (`ExternalAuthorDto`, CC BY-SA 4.0), zero or one; a disambiguation page gives none (#453) |
| PUT | `/api/library/{id}/language` | The language the copy was read in (`LanguageDto(language)`, `[a-z]{2,3}`, 400 otherwise; null clears it) (#566); `LibraryItemDto.language` carries it |
| PUT | `/api/library/{id}/format` | The format of the copy (`FormatDto`, null clears it) (#447); `GET /api/library?format=` filters on it |
| POST | `/api/library/{id}/edition` | Moves the title onto an edition that is not a row yet (`EditionChoiceDto`): a provider's printing or one described by hand, created under the title's work; a known ISBN reuses that edition (#445) |
| PUT | `/api/library/{id}/ownership` | Sets the ownership (`OwnershipDto`) — `WISHLIST` puts the edition on the wishlist, any other value takes it off (#411) |
| PUT | `/api/library/{id}/rank` | Files the title under a category (`RankAssignDto`): a built-in becomes its rank, replacing the one it had; one of the reader's own is **added** to its categories (#646); a null `categoryId` clears the rank only. 400 on another user's category |
| PUT | `/api/library/{id}/categories` | The reader's own categories the title is filed under, replacing those it had (`CategoriesAssignDto(categoryIds)`, at most 100, #646) → `LibraryItemDto`; 400 on a built-in or another user's category, 404 on another user's title. `LibraryItemDto.categoryCodes` lists them; `rankCode` is the rank alone. The `rank=` filter of `GET /api/library` matches either |
| PUT | `/api/library/{id}/progress` | Status and reading progress (`ProgressDto`) — 204, see [Reading progress](#reading-progress) |
| PUT | `/api/library/{id}/review` | Private rating and review (`ReviewDto`) — returns the updated `LibraryItemDto` |
| PUT | `/api/library/{id}/edition` | "This is the edition I own" (`EditionSwitchDto`) — see [Editions](#editions) |
| DELETE | `/api/library/{id}` | Removes a title from the collection |
| GET | `/api/works/{id}/editions` | Known editions of a work (`EditionDto`), the caller's own flagged `owned`. A stored edition with no `releaseDate` takes the date of the provider's printing of the same ISBN, and keeps it (#568: search results carry none); `BookView.releaseDate` then shows it |
| GET | `/api/wishlist?page=&size=&sort=&kind=&priority=&q=` | One page of the wishlist, with the budget of the whole filtered set (`WishlistPageDto`) |
| POST | `/api/wishlist` | Adds a wish (`WishlistCreateDto`) |
| PUT | `/api/wishlist/{id}` | Replaces the priority, the estimated price and the note (`WishlistUpdateDto`) |
| POST | `/api/wishlist/{id}/acquire` | "I bought it": creates the owned title and drops the wish, in one transaction (`WishlistAcquireDto`, body optional). An edition already in the library (ownership `WISHLIST`) becomes `OWNED` on that same title, its reading history kept |
| DELETE | `/api/wishlist/{id}` | Removes a wish; a library title that pointed at it becomes `NOT_OWNED` |
| GET | `/api/series` | Series the user owns a volume of or follows (`SeriesSummaryDto`) |
| GET | `/api/series/{id}` | A series and the state of each of its volumes (`SeriesDetailDto`) |
| GET | `/api/series/{id}/missing` | Holes in the owned run (`SeriesMissingDto`) |
| PUT | `/api/series/{id}/follow` | Starts following the series — 204, idempotent |
| DELETE | `/api/series/{id}/follow` | Stops following the series — 204, idempotent |
| GET | `/api/series/{id}/review` | The caller's own rating and review of the series (`SeriesReviewDto`) — 204 until they write one (#765), 404 for a series out of reach, see [Series](#series) |
| PUT | `/api/series/{id}/review` | Creates or replaces it (`SeriesReviewUpsertDto`) — returns the stored `SeriesReviewDto` |
| DELETE | `/api/series/{id}/review` | Removes it — 204, idempotent |
| GET | `/api/series/{id}/volume-ratings` | Per volume, the average of the shared ratings the caller may see (`VolumeRatingDto[]`: `workId`, `average` to a tenth, `count`) — private ratings and authors behind a block or a private account excluded, unrated volumes absent, an unknown series `[]` (#379) |
| GET | `/api/authors?q=` | Local author search over the shared catalog (`AuthorSummaryDto`) — see [Authors](#authors). A blank `q` returns nothing |
| GET | `/api/authors/{id}` | An author, their bibliography and the caller's `followed` flag (`AuthorDetailDto`) — 404 on an unknown id |
| PUT | `/api/authors/{id}/follow` | Starts following the author — 204, idempotent |
| DELETE | `/api/authors/{id}/follow` | Stops following the author — 204, idempotent |
| GET | `/api/genres` | Genres present in the caller's collection, most frequent first (`GenreCount`) — see [Genres](#genres) |
| GET | `/api/categories` | Built-in ranks + the user's own categories |
| POST | `/api/categories` | Creates a custom category (`CategoryCreateDto`) — 409 on a name already used |
| PUT | `/api/categories/{id}` | Renames one of the caller's categories and, when `color` is sent, recolors it (`CategoryUpdateDto(label, color)`, #599) — see [Categories](#categories). On create and update, `color` is `#rrggbb` or a 400 |
| DELETE | `/api/categories/{id}` | Deletes it and unranks its titles — 204 |
| GET | `/api/goals` | Reading goals |
| PUT | `/api/goals/{year}` | Creates or updates a year's goal (`GoalUpsertDto`) |
| GET | `/api/dashboard/layout` | The caller's Home screen layout, always complete (`DashboardLayoutDto`) — see [Dashboard layout](#dashboard-layout) |
| PUT | `/api/dashboard/layout` | Replaces it — full replace, same convention as `ProgressDto` |
| GET | `/api/stats` | Aggregated statistics (`StatsDto`) |
| GET | `/api/stats/timeline?from=&to=&granularity=` | Reading over time (`TimelineDto`) — see [Timeline](#timeline). Points carry `pagesByKind` (#420); `booksPerMonth` replaces `daysPerBook` on screen (#418); `byRank` lists every rank |
| GET | `/api/achievements` | The caller's progression (`AchievementsDto`, #287): XP, level and its XP bounds, every achievement with its tier, progress and next threshold, and `unseen` unlocks. Evaluates on read: newly reached tiers are stored then |
| POST | `/api/achievements/seen` | Marks the unseen unlocks as shown — 204 |
| GET | `/api/stats/breakdown` | Everything read, all time (`BreakdownDto`): every `READ` title, dated or not, by author, publisher, language and every rank (#419) — the top 20 authors and publishers, the top 6 languages (#745); the Stats screen shows six and folds the rest behind « Voir plus » |
| GET | `/api/stats/value` | What the library (`ownership = OWNED`, publisher's price) and the wishlist (market price, else the reader's estimate) are worth (`ValueDto`, #421) |
| POST | `/api/import/{source}` | Import by handle — `{ "handle": "…" }`. Only `booknode` fetches anything: `babelio` is registered but answers 400 on every handle, since Babelio publishes no library ([Import](#import)) |
| POST | `/api/import/csv` | CSV import (the body is the raw content) |
| POST | `/api/import/mangacollec` | Removed by #503: answers a job that fails, saying where the import screen shows the steps (`MangacollecUserImporter`, #839) |
| PUT | `/api/me/avatar` | Profile picture (#500): raw `image/jpeg`, `image/png` or `application/octet-stream` body → 204. 400 empty, 413 over 2 MB or 8000 px a side / 40 MP, 415 not a JPEG/PNG by magic bytes or undecodable. `AvatarService` crops to the centre square and re-encodes a 256 px JPEG |
| DELETE | `/api/me/avatar` | 204, idempotent |
| GET | `/api/users/{id}/avatar` | `image/jpeg`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'`, `Cache-Control: private, max-age=86400`; 404 none, unknown or across a block |
| GET | `/api/admin/users?page=&size=&q=` | `@RolesAllowed("admin")` — `AdminUserPageDto` of `AdminUserDto(id, username, displayName, email, createdAt, avatarVersion, libraryItems, lastSeenAt)`, newest first; `q` = case-insensitive substring of username, display name or email (#499) |
| DELETE | `/api/admin/users/{id}` | `AccountDeletionService.delete` (Keycloak, then `AccountEraser`) → 204; 400 on the caller, 404 unknown, 503 when Keycloak refuses (nothing erased) |
| POST | `/api/library/bulk` | Several changes at once on up to 500 of the caller's titles (`ids`) and every volume held of up to 200 series (`seriesIds`, #467) (`BulkUpdateDto`, #457); nothing selected is a 400: `status`, `ownership`, `format`, `kind` (#508: `EditionService.moveToKind` per title), `categoryId`/`clearCategory`, `rating`/`clearRating`, `remove`; others' ids skipped, a foreign category 400; answers `BulkResultDto.updated` |
| POST | `/api/import/collected` | Import of a library collected in the reader's browser — `{ "source": "booknode" \| "babelio", "pages": ["<html>", …] }`, answers a job to poll ([Import](#import)) |
| POST | `/api/import/json` | Restores a JSON export (`ExportDto`) — see [Export](#export) |
| POST | `/api/reports` | Flags an error in a shared catalog object (`ReportCreateDto`) — write-only, see [Reports](#reports). 201 with the created report, **400** on an unknown target |

Outside `/api`: `/q/health` and `/q/metrics`, **cluster-internal only** — the ingress does not route `/q`. Swagger UI is served in dev and test, and absent from the production build.

## Main DTOs

```java
MeDto(String id, String email, String displayName, String locale, String timeZone, boolean trusted, boolean publicAccount)
UpdateMeDto(String displayName, String locale, String timeZone, Boolean publicAccount)   // locale in {fr,en}; timeZone an IANA id or blank; publicAccount required
MemberSummaryDto(String id, String displayName, boolean trusted)   // another member in a follow list — no email nor any reach-them field

BookView(/* read projection of an edition and its work; carries editionId and workId */,
         UUID seriesId,               // #817: the run the work is filed in, null when standalone; Detail opens /series/{id} from it
         List<AuthorRef> authorRefs)   // #756: the credit line's resolved authors {id, name}, batch-loaded; a card links them with no /api/authors?q= lookup

EditionDto(UUID id, String isbn13, String publisher, String language, Integer pageCount,
           String format, LocalDate releaseDate, String coverUrl, boolean owned)
EditionSwitchDto(UUID editionId)

ManualBookDto(Kind kind, String title, String authors, String seriesTitle,
              Integer volumeNumber, String isbn13, String publisher, String language,
              Integer pageCount, String coverUrl, String format, LocalDate releaseDate,
              Integer originalYear, String synopsis, String genres,
              String provider, String providerRef)   // where the entry came from, or null
// #771: volumeNumber @PositiveOrZero, pageCount @Positive, isbn13 @IsbnCode (ISBN-10 or -13 with a
// valid check digit, stored as the ISBN-13), coverUrl blank, https:// or an app path — 400 naming the field

LibraryCreateDto(ManualBookDto book, LibraryStatus status, Double rating, LocalDate acquiredAt)
LibraryItemDto(UUID id, String status, Double rating, String review, LocalDate acquiredAt,
               String rankCode, ProgressView progress, BookView book)
LibraryPageDto(List<LibraryItemDto> items, int page, int size, long total)

ProgressView(Integer currentPage, Integer percent, LocalDate startedAt, LocalDate finishedAt,
             boolean finishedMonthOnly)   // #651: finishedAt is the 1st of the month, the day unknown
ProgressDto(Integer currentPage, Integer percent, LibraryStatus status,
            LocalDate startedAt, LocalDate finishedAt)
ReviewDto(@HalfStar Double rating, String review)   // 0.5-5 by halves (#484)
RankAssignDto(UUID categoryId)

WishlistCreateDto(ManualBookDto book, WishPriority priority, BigDecimal estimatedPrice, String note)
WishlistUpdateDto(WishPriority priority, BigDecimal estimatedPrice, String note)
WishlistAcquireDto(LibraryStatus status, Double rating, LocalDate acquiredAt)
WishlistItemDto(UUID id, String priority, BigDecimal estimatedPrice, String note, BookView book)
WishlistPageDto(List<WishlistItemDto> items, int page, int size, long total,
                WishlistBudgetDto budget)
WishlistBudgetDto(BigDecimal total, long pricedCount, List<WishlistBudgetLineDto> byPriority)
WishlistBudgetLineDto(String priority, long count, long pricedCount, BigDecimal total)

CategoryDto(UUID id, String code, String label, String color, boolean builtin)
CategoryCreateDto(String label, String color)
CategoryUpdateDto(String label)

GoalDto(UUID id, int year, int targetCount, String unit)
GoalUpsertDto(Integer targetCount, GoalUnit unit)

DashboardSectionDto(String code, boolean hidden)
DashboardLayoutDto(List<DashboardSectionDto> sections)

ReportCreateDto(ReportTargetType targetType, UUID targetId, ReportReason reason, String comment)
ReportDto(UUID id, ReportTargetType targetType, UUID targetId, ReportReason reason,
          String comment, ReportStatus status, OffsetDateTime createdAt)   // echoed on create

ExportDto(int schemaVersion, OffsetDateTime exportedAt, ExportUserDto user,
          List<ExportCategoryDto> categories, List<ExportGoalDto> goals,
          List<ExportCollectionItemDto> collection, List<ExportWishDto> wishlist,
          List<ExportSeriesFollowDto> followedSeries)
ExportCollectionItemDto(ManualBookDto book, LibraryStatus status, Double rating,
                        String review, LocalDate acquiredAt, String rankCode,
                        ExportProgressDto progress)
ExportWishDto(ManualBookDto book, WishPriority priority, BigDecimal estimatedPrice, String note)
ExportProgressDto(Integer currentPage, Integer percent, LocalDate startedAt, LocalDate finishedAt)
ExportCategoryDto(String code, String label, String color, int sortOrder)
ExportGoalDto(int year, int targetCount, GoalUnit unit)
ExportSeriesFollowDto(Kind kind, String title)
ExportJobDto(UUID id, String status, String format, int rows, OffsetDateTime createdAt)

AccountDeletionDto(int libraryItems, int wishlistItems, int goals, int categories,
                   int seriesFollows)

SeriesSummaryDto(UUID id, String kind, String title, String coverUrl, Integer totalVolumes,
                 String status, long ownedCount, long readCount, long heldCount, boolean followed)
SeriesVolumeDto(Integer volumeNumber, String title, UUID workId, UUID libraryItemId,
                boolean owned, boolean read, boolean missing, boolean upcoming)
SeriesDetailDto(UUID id, String kind, String title, String originalTitle, String coverUrl,
                String synopsis, Integer totalVolumes, String status, long ownedCount,
                long readCount, long heldCount, boolean followed, List<SeriesVolumeDto> volumes)
// heldCount (#766): volumes on hand (OWNED, EBOOK, AUDIOBOOK), apart from those only read
SeriesMissingDto(UUID seriesId, String title, List<Integer> volumes)
SeriesReviewDto(UUID id, UUID seriesId, double rating, String review,
                OffsetDateTime createdAt, OffsetDateTime updatedAt)
SeriesReviewUpsertDto(Double rating, String review)   // rating required, 0.5-5 by halves

AuthorSummaryDto(UUID id, String name, String photoUrl, long workCount, boolean followed)
AuthorWorkDto(UUID workId, String kind, String title, String authors, String seriesTitle,
              Integer volumeNumber, Integer originalYear, String coverUrl)
AuthorDetailDto(UUID id, String name, String photoUrl, boolean followed,
                List<AuthorWorkDto> works)

UpcomingReleaseDto(UUID id, UUID seriesId, String seriesTitle, String kind, String coverUrl,
                   Integer volumeNumber, String title, LocalDate releaseDate,
                   String datePrecision, String region, String publisher, String source,
                   String confidence)

StatsDto(long read, long reading, long toRead, long abandoned, long pagesRead,
         long seriesCount, Integer goalTarget, String goalUnit, long goalCurrent,
         List<GenreCount> byGenre)
GenreCount(String code, String genre, long count)

TimelineDto(LocalDate from, LocalDate to, String granularity, List<TimelinePointDto> points,
            long books, long pages, double pagesPerDay, Double daysPerBook,
            String bestPeriod, long bestPeriodBooks,
            List<BreakdownCountDto> byAuthor, byPublisher, byLanguage, byRank)
TimelinePointDto(String period, long books, long pages)
BreakdownCountDto(String label, long count)
```

Enums: `Kind {BOOK, MANGA}` · `LibraryStatus {TO_READ, READING, READ, ABANDONED}` · `Ownership {OWNED, BORROWED, EBOOK, WISHLIST, NOT_OWNED}` ·
`WishPriority {PRIORITY, SOON, SOMEDAY}` · `GoalUnit {BOOKS, VOLUMES, PAGES}` ·
`SeriesStatus {ONGOING, COMPLETED, HIATUS}` · `DatePrecision {DAY, MONTH, QUARTER, YEAR}` ·
`ReleaseRegion {FR, JP, EN}` · `ReleaseConfidence {CONFIRMED, ESTIMATED}` ·
`ReportTargetType {WORK, EDITION, SERIES}` ·
`ReportReason {WRONG_COVER, WRONG_INFO, DUPLICATE, OTHER}` ·
`ReportStatus {OPEN, DISMISSED, UPHELD}`.

## Terms acceptance

[#74](https://github.com/zelytra/Librarius/issues/74). `MeDto` carries `termsVersion` and
`termsAcceptedAt` — the version of the terms of service and privacy policy the caller last
accepted, and when, both `null` until the first acceptance — and `currentTermsVersion`, the
version in force (`legal/LegalTerms.CURRENT_VERSION`). The web app asks for an acceptance
whenever `termsVersion` is below `currentTermsVersion`, so raising the constant is all it
takes to ask every member again.

`PUT /api/me/terms {version}` records it: 200 with the profile, the date taken from the
server's clock, never from the client. Only the version in force is accepted — 400 for any
other, or for a missing one — so an acceptance always names the text that was shown. Like
`PATCH /api/me` it takes no identifier; `TermsAcceptanceApiTest` checks that one member's
acceptance never reaches another's row.

The documents themselves are pages of the web app (`/legal/terms`, `/legal/privacy`,
`/legal/notice`), public, with no API behind them.

## Profile

`GET /api/me` returns the caller's profile and provisions the `app_user` on the first
authenticated call; `PATCH /api/me` edits the fields the user owns — `displayName`, `locale`,
`timeZone` and `publicAccount`. Like `DELETE /api/me`, it takes **no identifier and accepts
none**: a caller only ever edits their own row, which is the one shape of the endpoint that
cannot be pointed at anybody else. The isolation guarantee is therefore not an id answering 404
but that one account's edit never reaches another's — `MeApiTest` pins it down with two accounts.

`UpdateMeDto` is a full replacement of those fields, not a sparse patch: the profile form
always sends every one, so a field left out is a mistake rather than "leave it as it was".
`locale` must be one of the two the interface ships (`fr` \| `en`); `timeZone` is optional — a
blank value clears it, back to the client's own zone — and when present must parse as a
`java.time.ZoneId`; `publicAccount` is a **required** boolean (a missing value is a 400, not a
silent no-op). Bean Validation covers the name, the locale and the presence of the preference;
the resource checks the zone, and a bad identifier is a **400**, like any other malformed input.

`publicAccount` is the account's own **visibility preference** (V20, #201): `true` opens the
caller's shared content to any signed-in member, `false` — the default — keeps it behind a
mutual follow. It is the one per-account input the visibility gate below reads; toggling it is
the only writable path, and it never affects another account. `MeApiTest` pins the round-trip,
the default-false, and the required-field 400.

**The trust flag is read-only everywhere (#180, #186).** `app_user.trusted` is a private,
server-computed signal filled off the request path by `TrustEvaluator` (see
[DATA-MODEL](DATA-MODEL.md) § 1). **No endpoint accepts it as input** — `UpdateMeDto` carries
only the three fields above, and `PATCH /api/me` silently ignores a body that adds `trusted`,
which `MeApiTest` verifies leaves the row untrusted. `MeDto.trusted` and
`MemberSummaryDto.trusted` read the same column straight off `AppUser` and exist only to be
displayed: the Settings screen shows a small badge next to the caller's own display name when
it is `true`, and nothing — no placeholder — when it is not.

`TrustEvaluator` both grants and, since [#195](https://github.com/zelytra/Librarius/issues/195),
revokes: one verdict recomputed daily off the request path, promoting an account that clears the
bar and taking the flag back from one that no longer does — too many `UPHELD` reports against its
contributions over a rolling window (see [Reports](#reports)). Grant and revocation share the one
`qualifies` method, so retuning either is a number in configuration, never an endpoint.

**The one exception is an admin (#625).** `PUT /api/admin/users/{id}/trust {mode}` (realm role
`admin`; 204, 400 another mode, 404 unknown) sets `app_user.trust_override` (V51): `AUTO` (NULL)
leaves the account to the criteria, `TRUSTED` / `UNTRUSTED` keeps it so; `TrustEvaluator.evaluate`
reads the override in place of the criteria, and the call applies the verdict at once — `AUTO`
included. `AdminUserDto` carries `trusted`, `trustMode` and `admin`. A member still never sets it on
themselves. `MemberProfileDto.admin` is `app_user.admin`, the Keycloak role mirrored by
`CurrentUser.require()` on each of the member's requests (it reads false until their first request
after V51), so a profile shows an Admin badge next to the trusted one.

## Following members

The **social** follow (#200), distinct from the series and author follows: those link a
caller to a catalog entity, this links a caller to another member. It is the first endpoint
that touches another `app_user`.

`PUT /api/users/{id}/follow` and `DELETE /api/users/{id}/follow` start and stop following the
member `{id}`, always as the caller (`CurrentUser.id()`) — a caller cannot follow on anybody
else's behalf. Both are **idempotent** and answer **204**: a repeated `PUT`, or a `DELETE` of
a follow that is not there, is a no-op, not an error. Following **yourself** is refused with a
**400** — the `user_follow` row is impossible to store anyway, a `CHECK` in the schema — and
an id that is **nobody** is a **404**, never a 403: an unknown account and an unreachable one
give the same answer, so the endpoint confirms nothing about who exists.

`GET /api/me/following` and `GET /api/me/followers` return the caller's own two lists as
`MemberSummaryDto` — `id`, `displayName` and `trusted` (#186), and deliberately no email or
other reach-them field: a follow list says *who*, not how to contact them. These are relationship metadata
about the caller's **own** account, not another member's content, so they are **not** gated by
the mutual-follow visibility rule [#201](https://github.com/zelytra/Librarius/issues/201)
adds — a caller always sees who they follow and who follows them. `UserFollowApiTest` pins the
round-trip, idempotence, self-refusal, the unknown-id 404, and the alice/bob/carol isolation:
one member's follow never surfaces in a third's lists.

Following immediately unlocks nothing on its own here — what a mutual follow *reveals* is #201,
and the find-people screens are [#202](https://github.com/zelytra/Librarius/issues/202); this
is the relationship and its API only.

## Visibility gate

The one authorization primitive that decides **"may this caller read that member's shared
content?"** ([#201](https://github.com/zelytra/Librarius/issues/201)) — the rule the whole v1.2
social milestone leans on. It lives in one place, `social.VisibilityGate`, exposed as
`boolean canView(viewerId, targetId)`, and **every** cross-account endpoint in the milestone
calls it rather than re-deriving the rule locally (grep-able: the rule has a single home). It is
also the single site the block check ([#203](https://github.com/zelytra/Librarius/issues/203))
will be added to — one line, no caller touched a second time.

The rule, top to bottom:

- a caller always sees their **own** content, whatever the preference or the follow state;
- a **public** account (`app_user.public_account = true`, V20) is visible to any signed-in
  member — no follow required either way;
- a **private** account (the default) is visible only through a **mutual** follow: the caller
  follows the target **and** the target follows the caller back. A one-way follow reveals
  nothing;
- an id that is **nobody**, or a null on either side, is not visible.

`canView` returns a boolean; a caller turns a `false` into a **404**, never a 403 — the
404-not-403 convention (see [Conventions](#conventions)), so an endpoint confirms nothing about
who exists. Always visible **regardless** of the gate, to anyone signed in: the display name and
the trusted badge (#186) — the minimal surface a find-people screen searches on. Never visible
to anyone but the account itself: email, locale, time zone and the private rating/review.

This issue ships the **preference and the gate mechanism only**. What the gate actually reveals
— another member's reviews ([#205](https://github.com/zelytra/Librarius/issues/205)), the
reading feed ([#209](https://github.com/zelytra/Librarius/issues/209)) — is other issues, and
each will call `canView` and apply the 404 at its own read endpoint. `VisibilityGateTest`
covers the full matrix (self, public, mutual, one-way, none, unknown, null).

## Blocking members

The block ([#203](https://github.com/zelytra/Librarius/issues/203)) is the second link the
schema draws between two accounts, and the one that **hides content**: it lets a member stop
another from seeing its shared reviews, activity and comments, and from following it — both
ways, whatever follow or public-account setting stands between them.

`PUT /api/users/{id}/block` and `DELETE /api/users/{id}/block` start and stop blocking the
member `{id}`, always as the caller (`CurrentUser.id()`). Both are **idempotent** and answer
**204**: a repeated `PUT`, or a `DELETE` of a block that is not there, is a no-op. Blocking
**yourself** is a **400** — the `user_block` row is impossible to store anyway, a `CHECK` in
the schema — and an id that is **nobody** is a **404**, never a 403, exactly like the follow
endpoints: the answer says nothing about who exists.

`GET /api/me/blocked` returns the caller's own blocked list as `MemberSummaryDto` — the same
shape the follow lists use, `id`/`displayName`/`trusted`, no reach-them field. **Whether an
account is blocked is visible only to the blocker**: the block is stored one-directionally
(`blocker → blocked`), only the blocker's row exists, and the blocked party is never told — it
sees the blocker's content become unavailable, no more than that, the same as any private
account. So there is no "who blocks me" list, on purpose.

**A block is symmetric in effect though asymmetric in storage, and it overrides a follow.** The
reusable predicate `UserBlockRepository.isBlockBetween(a, b)` tests *either* ordering — it is
what the visibility gate ([#201](https://github.com/zelytra/Librarius/issues/201)) and later the
feed and reviews read a block through, running **before** #201's own rule and short-circuiting
it either way. Existing `user_follow` rows are left untouched (no silent unfollow), but
`PUT /api/users/{id}/follow` is refused with **400** while a block stands between the two
accounts, in **either** direction; unblocking lifts the refusal and restores whatever the follow
rule would otherwise grant. `UserBlockApiTest` pins the round-trip, idempotence, self-refusal,
the unknown-id 404, the alice/bob/carol isolation of the blocked list and the
block-overrides-follow case; `UserBlockTest` pins the symmetry of the predicate and its
reversibility. The author-specific clause the specification also names — a blocked author barred
from reviewing a book about them — is **out of scope** until an account can be tied to an author
identity.

## Reading progress

`PUT /api/library/{id}/progress` replaces the whole position — it is a PUT, not a patch, so
a field left out is cleared. A client that only flips the status therefore hands the
position back untouched, which is what the detail screen does.

**Dates that cannot be are refused (#808).** A `startedAt` or `finishedAt` after the reader's
today (`ReaderClock`, their profile's zone), or a `finishedAt` before the `startedAt` it is sent
with, answers 400 before anything is stored: either would count a reading in a year, a month or
a goal it never belonged to. The detail screen and the outcome sheet bound their date pickers the
same way, and the progress form says why it refuses rather than sending.

**A read title is finished (#777).** `ProgressView.of(progress, pageCount, finished)` answers
the last page (`page_count`, else the stored page) and 100 % for an item whose status is `READ`,
whatever the row holds; the export does the same, and V60 rewrote the rows already stored.

**Page and percentage are two views of the same thing.** Only one needs sending: when the
edition carries a `page_count`, the server derives the other and stores both. Page 120 of a
300-page book is 40 % on every screen, in the collection listing and in the detail
endpoint alike, because nobody but the server ever computes it. An edition with no page
count keeps whichever side was supplied and leaves the other null — an unknown total makes
the ratio meaningless, not zero.

**The status transitions fill in what the user should not have to type:**

| Transition | Effect |
|---|---|
| → `READING` | `started_at` set to today **when it is empty**, `finished_at` cleared |
| → `READ` | `percent` 100, `current_page` set to the page count when known, `finished_at` set to today unless one was supplied |
| → `ABANDONED` | `finished_at` set to today unless one was supplied. **The position is not touched** |
| → `TO_READ` | the whole reading cleared: `started_at`, `finished_at`, `current_page`, `percent` (#788) |

« Today » is the reader's (#787): `ReaderClock` takes the date in the zone of their profile
(`app_user.time_zone`), or `Europe/Paris` when they follow their device — the server's own
clock runs in UTC, which in France is still yesterday until 01:00. The web app computes its
own « today » the same way (`shared/today.ts`, `useToday`).

Moving a `READ` title to `READING` replaces its reading — a re-read starts today (#392) — so the
Detail screen asks first (« Relire ce livre ? », naming the reading replaced) and its toast's
« Annuler » sends the finished reading back as it was (#788).

A date sent explicitly always wins: marking a book read on the day it was actually finished
is a normal thing to want, and so is recording that a book was given up on last spring.

**Abandoning is not a variety of finishing.** It shares the date and nothing else: a book
put down at page 120 was read up to page 120, and forcing `percent` to 100 the way `READ`
does would overwrite the one thing the status exists to record. Nothing special-cases the
way back either — picking a book up again is the ordinary move to `READING`, which clears
the date the abandonment left behind, and a title given up on can still be marked `READ`.

The consequence is that `finished_at` **on its own no longer means "read to the end"**, and
everything counted from that column says so explicitly: the annual goal, the timeline
buckets, `pagesPerDay`, `daysPerBook` and the four breakdowns all exclude the abandoned. A
book given up on therefore advances no goal, fills no bucket and enters no average, while
still carrying the day the reader stopped. `StatsDto` counts it in `abandoned` and in none
of `read` / `reading` / `toRead`; `pagesRead` covers the titles read to the end only.

`ProgressView` rides on `LibraryItemDto`, so a client never needs a second request to draw
a progress bar — the "resume reading" carousel on Home reads it off the paginated
collection.

## Rating and review

`PUT /api/library/{id}/review` takes a rating from 0.5 to 5 by half stars (`@HalfStar`, #484;
4.3 is a 400) and free text, and replaces both:
sending a null rating removes it. A blank review is stored as nothing rather than as an
empty string.

Both are **private until shared**. They live on the caller's own `library_item`; `reviewShared`
(#205) lets the readers who may already see the caller's activity read them
(`SharedReviewService`), in averages computed per caller over exactly the reviews that caller
sees. There is no public average. Another user's identifier answers 404 like an unknown one.

## Editions

A `work` is the intellectual content, an `edition` one materialisation of it — publisher,
ISBN, language, page count, format. Both are shared catalog data; the `library_item`
pointing at an edition is not.

**A work only holds several editions because entries are deduplicated.** `POST /api/library`
and `POST /api/wishlist` match the work before creating it — kind, title, authors and volume
number, folded to lower case, the key the import path already used — and always create the
edition, since the publisher and the ISBN are exactly what tells two editions apart. Without
that matching every entry founded a work of its own, and no work ever held more than one
edition. A matched work is only ever **completed** with the fields it lacks: it is shared, so
a thin entry never overwrites a synopsis somebody else supplied.

**Visibility.** `GET /api/works/{id}/editions` opens on a work the caller owns an edition of,
and answers 404 on anything else — the same answer an unknown identifier gets, exactly like
[Series](#series). Each entry carries `owned`, which describes the caller's own collection
and nobody else's: two readers of the same title see the same editions and different flags.

**Provider enrichment (#197).** When the work carries a `provider`/`provider_ref` (V12), the
listing also asks that provider for the other printings of *this* work and merges them in,
the way [Catalog search](#catalog-search) merges hits — deduplicated on the ISBN-13, then the
provider's own reference. A merged entry is catalog data only: it carries its own `coverUrl`
but no `id`, since nothing is persisted until a user enters it, and so it is shown but not
offered as a switch target (a switch moves onto an edition that exists as a row). The call is
served through the same `CatalogCache` and charged against the same per-caller `RateLimiter`
as a search — browsing a detail screen is still an outbound provider call — but the
enrichment is **best-effort**: a work with no reference (a hand-typed entry, or one predating
V12) is answered from the stored editions alone, exactly as before, and a provider that
returns nothing, is over quota or is down leaves that same list rather than failing the read.
`GET /api/works/{id}/editions` never answers a 429 or a 5xx on the enrichment. In practice
Open Library still hands out no usable work reference, so the merge stays dormant for its
works until its provider is taught to store one — the guarded path is what #197 shipped.

**Switching.** `PUT /api/library/{id}/edition` moves the ownership row onto another edition
of the same work.

| Case | Answer |
|---|---|
| The edition already in force | 200, unchanged — a double click is not an error |
| Another edition of the same work | 200 with the updated `LibraryItemDto` |
| Someone else's item, or an unknown one | **404** |
| Unknown edition, or an edition of another work | **400** |
| An edition already in the caller's collection | **409** with a `message` — `UNIQUE(user_id, edition_id)` |

**What the switch keeps.** Status, rating, review, rank, acquisition date and the reading
dates are left untouched: they describe the reader, not the object. Buying the hardcover
does not un-read a book.

**What it recomputes.** The reading position, and only it. A percentage means the same thing
in every printing; a page number does not — page 150 of a 300-page paperback is nowhere near
page 150 of a 600-page hardcover. The position is therefore carried over as its **percentage**
and the page is re-derived from the page count of the new edition, the same conversion
[Reading progress](#reading-progress) applies on every save. An edition with no page count
leaves the page empty rather than keeping a page number that now means nothing. The one
exception: when no percentage was ever recorded — a raw page typed on an edition that carried
no page count either — the page is left alone, being the only thing the reader ever supplied.

## Catalog search

`GET /api/catalog/search` takes six criteria, all optional and all combining: `q` (free
text), `author`, `year`, `language`, `publisher` and `isbn`. A call with none of them
answers an empty list without charging the rate limit — an empty field must not cost a
provider call.

`kind` is a **repeatable, optional** filter over the mediums to reach. Omitting it searches
**every registered provider** across every medium and merges the answers into one list;
naming one or several (`kind=BOOK`, or `kind=BOOK&kind=MANGA`) narrows to just those. A
kind-scoped call behaves exactly as before — a lone `kind=BOOK` still asks only the two book
providers. Each result carries its own `kind` (`CatalogResult.kind`), so a mixed list stays
groupable client-side. The fan-out is wider when no kind is named, but the per-call rate
limit charges one request regardless and the two-level cache absorbs repeats, so nothing
about the quota or the cache changes.

Each provider honours what its own API indexes, and ignores the rest rather than answering
nothing:

| Criterion | Open Library (`BOOK`) | BnF (`BOOK`) | AniList (`MANGA`) |
|---|---|---|---|
| `q` | ✅ free text | ✅ `bib.title` or `bib.author`, volume markers dropped | ✅ `media(search:)`, on the series of a "series + tome N" search |
| `author` | ✅ `author:` | ✅ `bib.author` | ✅ resolved through `Staff(search:)`, then that person's works |
| `year` | ✅ `first_publish_year:` | ⚠️ applied to the records, not by the catalogue | ✅ `startDate` window |
| `publisher` | ✅ `publisher:` | ✅ `bib.publisher` | ❌ AniList describes works, not editions |
| `language` | ✅ `language:`, ISO 639-1 mapped to the MARC code (`fr` → `fre`) | ✅ `bib.language`, same mapping | ❌ |
| `isbn` | ✅ `isbn:` | ✅ `bib.isbn` | ❌ |

A `BOOK` search asks **both** book providers and merges their answers on the same
`title|authors` key the rest of the aggregation uses, so a novel both catalogues hold is
listed once and a novel only one of them holds still surfaces. The BnF's Dublin Core record
carries no cover image, so a result with an ISBN and no cover is given the one Open Library
serves for that ISBN (`?default=false`: a 404 when it has none, which the front end's cover
falls back from).

**How the merged page is put together** (since 2026-11):

- The providers are called **concurrently** (virtual threads), so a search costs the slowest
  provider rather than the sum of them.
- The BnF search is restricted to printed text (`bib.doctype any "a"`, plus a check of
  `dc:type`): the general catalogue otherwise answers video games, films and records. Its
  ISBD titles lose the edition statement and a bare form subtitle ("… : roman (Nouvelle éd.)
  Alain Damasio" → "La horde du contrevent"), so they merge with Open Library's copy. A
  free-text search hands back the BnF's whole page (50) to be ranked, since the BnF's own
  order is arbitrary.
- Ranking: whole words, not substrings ("1" no longer matches "113"); volume markers
  ignored ("tome 1" = ". 1"); the last word matches as a prefix (search as you type); a name
  typed in the field matches the authors; ties go to the record carrying an ISBN and a cover.
- Merging two copies of a volume keeps the Latin-script credit ("Eiichirō Oda" over
  "尾田栄一郎").
- AniList's author is read from the staff **roles** (Story & Art, Story, Art; Original
  Creator only for a spin-off with neither), not from the first staff edge, which is often
  an assistant.
- Every catalog client sends a `User-Agent` naming the project, as Open Library asks.

The BnF's publication-date index does not take the plain year a caller supplies, so the
year is applied to the records that come back instead. A search carrying **only** a year
therefore never reaches the BnF at all: there is no term to send it, and every book printed
that year is not an answer. Open Library does index it and answers on its own.

A manga search carrying only criteria AniList cannot honour returns nothing, rather than
the most popular mangas — an answer that looks like a result and is one by accident.

`language` is given as an **ISO 639-1** code, which is what a client holds; the mapping to
whatever a provider indexes belongs to the provider.

Every criterion takes part in the cache key, so two searches differing by a single field
are never served the same answer.

Beyond its own `kind`, each result carries three enrichment fields so a title added from a
search lands complete rather than bare: `pageCount` (from Open Library's
`number_of_pages_median`), and `seriesTitle` / `volumeNumber` parsed from a book title that
spells its volume — "Astérix - Tome 1", "Naruto, Vol. 5", "One Piece #12". A title with no
such marker, and every AniList result, leaves those two null and stays a standalone work; the
add path (`POST /api/library`) then files it under its series at its tome number.

## Series

A `series` row is shared catalog data, but `/api/series` is not a catalog browser: a series
is visible to a caller only once they **own a volume of it or follow it**. Anything else
answers 404, the same as an unknown identifier — a 403 would tell the caller that a series
exists in someone else's collection.

The volume list of `GET /api/series/{id}` runs from volume 1 — or from a lower volume when
the series carries one, a prologue numbered 0 being the usual case — to the furthest volume
anyone knows about: the announced `total_volumes`, the last volume present in the shared
catalog, or the last one the caller owns. Each entry carries four non-exclusive flags — a
read volume is also an owned one:

| Flag | Meaning |
|---|---|
| `owned` | the caller has this volume in their collection |
| `read` | …and it is marked `READ` |
| `missing` | not owned, and **below** the highest volume they own — a hole in the run |
| `upcoming` | not owned, and **above** it — what is still ahead of them |

`GET /api/series/{id}/missing` returns exactly the `missing` volume numbers: owning 1, 2
and 5 reports `[3, 4]`. Volumes carrying no number (a series entry recorded without one)
are appended after the numbered ones with a null `volumeNumber`; they count towards
`ownedCount` but are never reported as missing.

### Series review

`GET/PUT/DELETE /api/series/{id}/review` are the caller's own rating (1–5) and free-text
review of a series as a whole ([#190](https://github.com/zelytra/Librarius/issues/190)) —
distinct from, and never mixed with, the private per-title `rating`/`review` a `PUT
/api/library/{id}/review` carries on one owned edition (#48). Both are equally private:
scoped by `CurrentUser.id()` on every read and write, returned to nobody but their author,
and neither is ever folded into the other or into any shared score. Sharing a series review
with other members and rolling reviews up into a public score are both explicitly out of
scope here — [#205](https://github.com/zelytra/Librarius/issues/205) and
[#206](https://github.com/zelytra/Librarius/issues/206) respectively.

The row only exists once the caller has written a review: `GET` answers **404** until then,
the same as it does for a series outside the caller's ownership/follow perimeter — both read
as "nothing here for you". `PUT` creates it on the first call and replaces it (rating and
text as a whole, like `ReviewDto`) on every one after; `rating` is **required** on every
`PUT`, unlike the per-title review's nullable one, because the row itself only exists
because the caller chose to leave one — taking the opinion back is a `DELETE`, not a rating
of `null`. `DELETE` is idempotent, like the series and author follow endpoints. All three
answer 404 on a series the caller does not own a volume of or follow, exactly like every
other `/api/series/{id}/*` endpoint.

## Authors

An `author` row is shared catalog data like `series`, but `/api/authors` **is** a catalog
browser, and deliberately so: an author is meant to be found, not recognised only once
owned. `GET /api/authors?q=` and `GET /api/authors/{id}` answer over the whole shared
catalog — the same to every caller but for the private `followed` flag — and a known
identifier is never a 404 whatever the caller collects. This is the one place the
shared-catalog-plus-private-follow shape drops the ownership-gated visibility `/api/series`
keeps.

`GET /api/authors?q=` searches the **local** `author` table by name, case-insensitively and
on any substring (the caller's own `%`/`_` are searched literally); a blank or absent `q`
returns nothing rather than the whole table. It is a different feature from
`GET /api/catalog/search?author=`, which queries the **external** providers for new titles —
this one searches authors Librarius already knows. Each hit carries `workCount`, the number
of shared-catalog works crediting the author.

`GET /api/authors/{id}` returns the author and their **bibliography**: every work reachable
through `work_author`, series grouped and volumes in order, each with enough of `BookView`'s
shape (`workId`, `title`, `kind`, `seriesTitle`, `volumeNumber`, `authors`, cover) to link
into the title. Covers live on editions, not works, so `coverUrl` is that of a
representative edition and is `null` when none carries one. `followed` is the caller's own.

Fetching an author's *full* bibliography live from a provider when the local catalog only
holds a subset is out of scope here, the same shape of gap as A12 for editions — a later,
on-demand enrichment (gap A13).

## Upcoming releases

`GET /api/releases/upcoming` is the personalised counterpart to `GET /api/catalog/upcoming`:
where that one answers the same provider trends to every caller, this one reads
`upcoming_release` ([DATA-MODEL](DATA-MODEL.md) § 1) through the caller's own **stake** —
the series they own a volume of, have a wish on, or follow — and returns nothing about any
other run. A caller with no stake in anything gets an empty list, the ordinary answer for a
new account rather than a failure.

An announcement already behind the caller — a volume they already own — is dropped; one
still ahead but with no date at all is always kept, being exactly a volume known to be
coming and not known to be out yet. No provider is called on the request path: the table is
filled once a day by `UpcomingReleaseRefresher`, off the request path, so displaying the
section costs one query rather than the Open Library / AniList quota the whole instance
shares.

**Never show a date without what qualifies it.** `region` (`FR`\|`JP`\|`EN`) says which
edition it belongs to — a JP date shown unlabelled is the exact confusion this endpoint
exists to remove — `datePrecision` says how much of `releaseDate` is real (a provider that
only knows the month must not be shown a day it never announced), and `source`/`confidence`
say where the date came from and how firm it is. A curated row (`source = manual`) always
wins over a provider guess, and the refresher never touches one.

**By series, by author (#614).** `seriesId` narrows the caller's stake to that one run — a run
outside it yields nothing, as `/api/series` would. `authorId` replaces the stake with the runs
the author is credited on: an author is shared catalog data, and the Author screen shows what
is coming of their work to anyone. `POST /api/admin/releases` is how French dates get in (no
free API offers them): FR, to the day, `CONFIRMED`, `manual`, taking over the announcement
already stored for that volume in France. A newly stored announcement — refreshed or curated —
writes one `RELEASE` notification per follower of the series or of one of its authors (#615).

## Categories

A category is a **rank**, one per title at most: the shelf the reader files a book on. It is
not a genre, and the two never mix — a genre describes the book and is shared catalog data,
a category describes what its owner thinks of it and belongs to that one account. They are
told apart everywhere: `?genre=` versus `?rank=`, `/api/genres` versus `/api/categories`,
`work_genre` versus `library_item.rank_category_id`.

**Names (#776).** A label is 1–64 characters (`@Size`, the input's `maxLength`). Two labels
clash (409) when their `CategoryService.nameKey` match: NFD-folded, accents stripped,
lower-cased, whitespace collapsed — emoji and other symbols kept, so « 📚 » and « 🔥 » are two
names. The `code` derived from a label takes a `-2`, `-3`… suffix (within 32 characters) when
another category already uses it.

`GET /api/categories` returns the five shared built-ins (`platine`, `or`, `argent`,
`bronze` and `abandon`, all `user_id NULL`, `builtin: true`) followed by the caller's own. A category
created by someone else is never listed, never assignable, and its identifier answers **404**
on every write — never 403, which would confirm that it exists.

`abandon` is the shelf a title given up on is filed under, and the one the post-abandon
screen ([#165](https://github.com/zelytra/Librarius/issues/165)) pre-selects. It is a
category like the three metals and not a status in disguise: filing a title there is a
separate gesture from marking it `ABANDONED`, and neither implies the other.

| Attempt | Answer |
|---|---|
| Renaming or deleting a **built-in** | **403** — it is shared by every account, and the caller has just listed it, so denying its existence would be a lie |
| Renaming or deleting **someone else's** | **404**, like an unknown identifier |
| A **name the caller already uses** | **409**, built-ins included |
| Assigning someone else's category to one's own title | **400** |

**The name is unique per user, not per instance**: two accounts may both have a "Coup de
cœur". The `code` is derived from the label — ligatures expanded, accents folded onto ASCII,
lower case, anything else collapsed into a hyphen, 32 characters — and **follows a rename**:
letting them drift would leave a category shown as *Coup de cœur* answering to a filter named
after whatever it used to be called. The titles keep their rank throughout, since they point
at the category by identifier. The fold is deliberately not the genre one
([DATA-MODEL](DATA-MODEL.md) § 1): the genre codes are a shared contract kept in step with
SQL functions by a parity test, and a private label has no business inside it.

**Deleting a category unranks its titles and deletes none of them.** Of the three ways out —
cascading onto the titles, refusing while the category is in use, or detaching them — only
detaching is defensible: a rank is a label stuck on a book, so dropping the label cannot drop
the book, and refusing would force the user to unrank a hundred titles by hand before being
allowed to drop a shelf they no longer want. Only the colour set at creation is not editable:
no screen offers a picker, so `CategoryUpdateDto` carries the label alone.

## Genres

A genre is a row of the shared catalog, identified by a **code** — `science-fiction`,
`shonen`, `jeunesse` — and carrying a label only for display. The code is what
`/api/library?genre=` filters on and what `GenreCount.code` returns; how a free-text wording
becomes one is described in [DATA-MODEL](DATA-MODEL.md) § 1.

`GET /api/genres` lists the genres of the **caller's own** collection with their counts,
most frequent first: it is what a filter is built from. Listing the whole `genre` table
would offer genres the user owns nothing of, and would say what other people collect.
`GET /api/stats` returns the same figures capped at the six the breakdown shows.

An item is counted once per genre it carries, so the counts add up to more than the size of
the collection. That is the point: a title tagged "Fantasy, Aventure" counts towards both,
where it used to form a third genre of its own
([#56](https://github.com/zelytra/Librarius/issues/56)).

`BookView.genres` still returns the raw wording, and no per-title list of codes is exposed:
reading them while rendering a page of the collection would cost one query per item. The
column goes away, and the codes take its place, once the front end reads them.

## Reading goal

`GET /api/stats` carries the goal set for the **current calendar year**: `goalTarget`,
`goalUnit` and `goalCurrent`, the last one counted in that unit. Both `goalTarget` and
`goalUnit` are null when no goal is set for the year — the client shows an invitation
rather than a gauge at zero.

**Bounds and removal (#778).** `GoalUpsertDto.targetCount` is 1–500 000, and at most 2 000
for a goal in titles (`BOOKS`, `VOLUMES` — `@AssertTrue isWithinTitleBound`); the form says
so. `DELETE /api/goals/{year}?kind=` is offered on the screen with an inline confirmation. The
card's pace is per day when the goal is in pages or a week or less remains, per week within a
month, per month otherwise (`goal.ts paceForUnit`).

| Unit | What `goalCurrent` counts |
|---|---|
| `BOOKS` | every title finished during the year |
| `VOLUMES` | the same thing — see below |
| `PAGES` | the pages of the titles finished, editions with no page count contributing nothing |

`BOOKS` and `VOLUMES` **measure the same figure** and differ in wording only: a volume of a
manga is a `work` of its own in this model, so a title read is a title read either way.
Counting only the titles carrying a `volume_number` under `VOLUMES` was tried and dropped —
it made a "50 volumes" goal quietly ignore every novel read towards it, which is the kind of
silent subtraction a user has no way to notice. Because of that, the web client no longer
offers `VOLUMES` when setting a goal — only `BOOKS` and `PAGES` — but the enum value stays
on the API so a goal already stored with it keeps working; the client folds it onto `BOOKS`
for display.

**"Finished" means `reading_progress.finished_at` on a title that is not `ABANDONED`** — the
business rule [PRODUCT](PRODUCT.md) § 6.2 describes. `PUT /api/library/{id}/progress` stamps
that column when the status becomes `READ`, and moving to `READING` stamps `started_at` if
it is empty and **clears** `finished_at`: a title being read again is not a finished one,
and it must stop counting towards the year it was first finished in.

The status half of the rule matters as much as the column: giving up on a title stamps
`finished_at` too, so the date alone would credit the goal for a book that was put down.
That is why the query behind `goalCurrent` — and the timeline, the pace and the breakdowns,
which read the same column — filters the abandoned out. Abandoning a title that had already
been finished **takes its credit back**, the date surviving the change of status and the
count not.

A title added straight in the `READ` state — an import, or a manual add — carries no reading
date: the application does not know when it was read. It counts in the all-time counters and
not towards the year's goal, which is the honest answer and keeps an import from spiking the
day it ran.

## Dashboard layout

`GET /api/dashboard/layout` is **always complete**: every known section is in the answer
exactly once, whatever is actually stored. An account that never saved a preference gets
the default order, computed in memory rather than persisted — nothing is written until the
first `PUT`, so the feature costs an account that never touches it exactly one indexed
lookup that finds nothing, and a confirmation screen never has to special-case "no layout
yet" against "a layout with everything visible", because there is no difference to show.

`PUT /api/dashboard/layout` **replaces the whole list**, the same convention
`ProgressDto` uses: a section left out of the body is not "leave it as it is", the next
`GET` adds it back in, visible. This is also how a section shipped after a layout was last
saved shows up without breaking it — the acceptance criterion of #54: `GET` (and `PUT`,
which normalises before writing) fills in whatever a stored layout is missing, in the order
new sections are declared server-side, and drops a code it no longer recognises rather than
rejecting it. A hidden section is never dropped from the answer, only flagged `hidden`:
hiding is a preference, not a deletion, and the client's "customize" panel lists every
section for exactly that reason — there would be no way back to a hidden one otherwise.

`code` is a plain string rather than a closed enum on purpose, in both directions: the set
of sections is meant to grow, and a fixed enumeration would turn every new one into a
question of deployment order. `DashboardLayoutService` reads and writes the JSONB column
through plain JDBC, not a Panache entity — the same choice `catalog_cache` made, and for
the same reason ([DATA-MODEL](DATA-MODEL.md) § V10).

## Timeline

`GET /api/stats/timeline` reads the same `finished_at` the goal is counted from, over a
window the caller chooses.

| Parameter | Default | Notes |
|---|---|---|
| `from` | 1 January of the current year | ISO `yyyy-MM-dd`; an unparseable value is a **400** |
| `to` | 31 December of the current year | Inclusive. A window ending before it starts is a **400** |
| `granularity` | `month` | `month` \| `year`, case-insensitive; anything else is a **400** |

**Only the buckets holding something come back.** A month with no reading is an absent
point, not a zero: the answer then follows the data rather than the range asked for, and a
client charting a full year pads the gaps itself. `points[].period` is `2026-03` at month
granularity and `2026` at year granularity.

The derived figures ride along rather than living behind endpoints of their own, so a
screen can never show a pace that contradicts the buckets above it: `pagesPerDay` divides
the pages by the **elapsed** part of the window (a year in progress is not twelve months of
reading), `daysPerBook` averages `finished_at - started_at` over the titles carrying both
dates and is `null` when none does, and `bestPeriod` is the bucket with the most titles.

`byAuthor`, `byPublisher`, `byLanguage` and `byRank` rank the six most represented labels
of the window, ties broken alphabetically — same shape as the all-time `byGenre` of
`/api/stats`. The rank breakdown only covers the titles filed under one.

Every aggregation is a `group by` in the database. The endpoint costs six queries whatever
the length of the reading history behind it, which is what
[#40](https://github.com/zelytra/Librarius/issues/40) bought and what
`ReadingTimelineTest` keeps.

## Wishlist

**Ordering.** `WishPriority` carries an explicit `rank` (`PRIORITY` 0, `SOON` 1, `SOMEDAY`
2) and the default ordering maps the column to it through a `case`. Ordering on the column
itself sorted the stored *name* — `PRIORITY, SOMEDAY, SOON` — and showed the wishes with no
date attached ahead of the ones the user meant to buy next
([#114](https://github.com/zelytra/Librarius/issues/114)). A new priority is one line in the
enum: the `case` is generated from it, so the query and the enum cannot disagree.

**Budget.** `GET /api/wishlist` carries a `budget` alongside the items rather than exposing
it behind an endpoint of its own, so the figure a client shows can never contradict the
rows underneath it: one request, one set of criteria, one answer. Like `total`, it covers
the whole filtered set and is identical on every page — a client sums nothing client-side,
which would only ever describe the pages it happens to have loaded. Priorities no wish
carries are absent from `byPriority` rather than reported as zero.

## Import

Three routes bring an existing library in: `POST /api/import/{source}` from a handle,
`POST /api/import/csv` from an exported file, and `POST /api/import/json` from a Librarius
archive ([Export](#export)). All three answer an `ImportResult` counting what was
`imported`, what was `skipped`, and of the imported how many were `wished` (sent to the
wishlist); the deferred job (`ImportJobDto`) carries the same counts and a `warning` when a
scrape stopped part-way (#644). None of them ever duplicates a title: the first two
match on title plus author folded to lower case, the archive on the whole edition
([Export](#export)), so running the same import twice adds nothing the second time.

**`{source}` is not a list of equals.** `booknode` scrapes a member's public library, which
is what makes a handle enough. `babelio` is registered so that a client can name the source
a user came from, and its importer answers **400 on every handle**, permanently: Babelio has
no API, and a member's shelves need a session, so there is nothing to fetch anonymously. It
is a stub by design, not a scraper waiting to be repaired — the Babelio path in is the CSV
export, and the Settings screen says so before anything is submitted rather than letting the
400 explain it ([#193](https://github.com/zelytra/Librarius/issues/193)). An unknown source
answers 400 as well.

**The collector (`POST /api/import/collected`).** A script the mobile app runs on the source
site, in the member's session (`features/settings/collector.ts`). The web app no longer offers it
(#836), but still imports a file it once saved:

- it walks every page of their library, Booknode's `biblio-table` or the Babelio page they are
  on, paged by its own numbered links;
- it decodes each page in the charset it declares (Babelio serves ISO-8859-1);
- it keeps the rows of each page and hands them over as one file.

The import screen then posts that file's `source` and `pages` here. The pages are read with the
scrape's own parser for Booknode, and for Babelio with `BabelioPageParser`, which keys on the
site's stable links (`/livres/<slug>/<id>`, `/auteur/<slug>/<id>`) rather than on a layout.
It reads the status, a `rateit` star value and a reading date when a row carries them, and
skips a "Pense-bête". At most 1 000 pages are accepted, and `quarkus.http.limits.max-body-size`
is 32 MB. The import runs as a background job like the CSV one. Pages saved from the browser
(`.html`) go through the same route.

**Mangacollec (#448, #456).** The document mangacollec.com loads for a member (normalised arrays: `series`,
`editions`, `volumes`, `possessions`, `reads`, `boxes`, `box_possessions`…), read as it is
rather than bound to a DTO. It arrives only as the single page of a collected file
(`source: mangacollec`, #503): the collector on mangacollec.com reads the copy a signed-out public page
keeps (`APP$BOOT`, #839), else the collection the site itself loaded, else replays
every header the site's own signed requests carried (a `fetch`/`XMLHttpRequest` hook — the API
refuses a request without its `X-App-*`/`X-System-*` headers, #714), then a stored token,
then the cookies, and saves a body only if it has `volumes`, `editions` and
`possessions`/`reads`. `MangacollecImporter` turns each volume held or read into an
`ImportedBook` titled "Série [Édition] Tome n" with its ISBN, cover and dates, and carries two
fields only this source fills: `ownership` (`NOT_OWNED` for a volume read and not held) and
`format` (from the edition name; `BOX_SET` for a box). A document of another shape fails the
job with a reader-facing message.

## Export

`GET /api/export?format=csv|json` hands the caller everything they entered — right to
portability, GDPR art. 20. `format` defaults to `json`; anything else than the two values is
a **400**. Both answers carry a `Content-Disposition: attachment` and a dated filename.

**JSON** is the complete archive and the only one that round-trips. `ExportDto` carries the
profile, the custom categories, the goals, the collection (status, **rating and private
review**, acquisition date, rank, reading position with its start and finish dates), the
wishlist (priority, estimate, note) and the followed series — every table holding a
`user_id`, plus `reading_progress`, which hangs off `library_item`. What it does **not**
carry is the row-creation timestamps: they are server metadata rather than something the
user provided, and an import cannot restore them.
It holds **no database identifier**: a book is described exactly as a user would type it in,
which is what makes `POST /api/import/json` able to recreate it in an account — or an
instance — where none of those rows exist. Ordering is by title rather than by date added,
for the same reason: an export carries no `created_at`, so ordering on it would make the
same library serialise differently after a round trip. Two exports of an unchanged account
are therefore identical but for `exportedAt`, which is what `ExportRoundTripTest` asserts.

The restore is **additive**: nothing is ever deleted, and an entry already present is
skipped rather than duplicated, so importing the same file twice is harmless. What counts
as "already present" identifies an **edition**, not a work — title, authors, volume number,
ISBN, publisher and format. A work can be owned in several editions (#152), and a key
stopping at the title would bring one of them back and swallow the rest. That is also why
the export ordering carries on into the ISBN and the publisher: two rows tied on the title
would otherwise be separated by a generated identifier, which no restore can reproduce.

**CSV** is the flat book list, collection and wishlist together, in the vocabulary of the
other reading trackers: `Title`, `Author`, `ISBN13`, `My Rating`, `My Review`,
`Exclusive Shelf` (`read` / `currently-reading` / `to-read` / `abandoned`), `Bookshelves`
(`collection` / `wishlist`), and what has no counterpart elsewhere under a `Librarius`
prefix. The progress percentage is derived from the page number when the reader entered
one, since a receiving tool cannot work it out from a page alone. UTF-8 **with a byte-order
mark**, `;` separator, CRLF, RFC 4180 quoting — the combination Excel opens correctly under
a French locale, and the separator this API's own CSV importer already prefers. `abandoned`
is the one shelf with no Goodreads equivalent — it leaves the case to a custom shelf — and
the importer reads it, along with `dnf` and the French *abandonné*, so the round trip keeps
the status instead of filing a book given up on back onto the to-read pile. Goals and
categories are **not** in the CSV: they are not properties of a book, and a flat file that
changes shape halfway down stops being openable in a spreadsheet.

**Deferred generation.** Past `librarius.export.async-threshold` titles (collection plus
wishlist, 2000 by default) the request answers **202** with an `ExportJobDto`
(`id`, `status`, `format`, `rows`) and a `Location`; the file is built on a small pool of its
own and fetched from `GET /api/export/{jobId}`, which answers 202 while it is pending, the
file once it is ready, and **404** for a job belonging to somebody else or one that never
existed. Jobs live in memory, expire after fifteen minutes and die with the pod: an export
is a copy of data still in the database, so losing one costs a click — where persisting it
would keep a second copy of a library outside the tables the account deletion promises to
erase.

## Account deletion

`DELETE /api/me` erases the caller and everything they own — right to erasure, GDPR art. 17.
No identifier is passed and none is accepted: a caller can only ever delete themselves,
which is the one shape of this endpoint that cannot be pointed at anybody else.

Two systems have to forget the user, and **the order is the point**:

1. **Keycloak first**, through its admin API. If it refuses, or is not configured, the call
   answers **503** with a reason and **nothing is erased**. The other ordering loses data on
   the more likely failure: a library erased while the login survives gives the user a fresh
   empty account on their next sign-in, indistinguishable from having lost everything.
2. **The database second**, as a single `DELETE` on `app_user`; the schema cascades from
   there ([DATA-MODEL](DATA-MODEL.md) § Cascades), `reading_progress` included.

The **shared catalog is untouched** — `work`, `edition`, `series`, `genre` describe books,
not people, and every other collection is built on the same rows.

The deletion is logged at `INFO` with the technical subject, the instant and the counters,
and **no personal data**: no email, no display name, no title. The configuration the
maintainer has to provide, and how long the encrypted backups keep the data afterwards, are
in [docs/DEPLOYMENT.md](../../docs/DEPLOYMENT.md) § "Account deletion".

## Reports

`POST /api/reports` lets **any** authenticated member flag an error in a shared catalog
object — a swapped cover, a wrong author, a duplicate work
([#192](https://github.com/zelytra/Librarius/issues/192)). The body names what to flag
(`targetType` ∈ {`WORK`, `EDITION`, `SERIES`} plus `targetId`), a `reason` from a short closed
picklist, and an optional free-text `comment`. The reporter is never in the body: it is always
`CurrentUser.id()`, stamped server-side.

**Admins read them since #621** (see [Catalog edits](#catalog-edits) below): the rest of this
section describes the member side, which stays write-only.

It is **write-only**. A report is a private signal from a user to the application, consumed by
the automatic trust revocation ([#195](https://github.com/zelytra/Librarius/issues/195)); **no
endpoint reads one back** in this issue — there is no `GET`, no listing, no per-id read. That
is what makes the isolation guarantee structural rather than a filter: one member cannot
discover a report another filed, because there is nothing to read. The response to the `POST`
is the created report echoed to its own author (`ReportDto`), which carries no `reporterId` —
it is the resource just created, not a way back into the store.

The target is validated before a row is written: `report.target_id` points at one of three
tables depending on `target_type`, so no foreign key can guard it, and `ReportService` resolves
it against the matching table instead. **An unknown target is a 400**, not a silent success —
a report against nothing is a bug, not a report. `status` is `OPEN` on creation and no endpoint
moves it: the two further values, `DISMISSED` and `UPHELD`, are set by a moderation review, and
the surface that performs it — behind a Keycloak-gated admin role — is deliberately **not** built
yet. See [DATA-MODEL](DATA-MODEL.md#cascades) for the table and its cascade.

The revocation consumer now exists off the request path (#195): `TrustEvaluator` counts the
`UPHELD` reports against an account's contributions (`report.contributor_id`) over a rolling
window and takes the trust flag back when they cross a configurable threshold — see the trust
note under [Profile](#profile). It reads reports in aggregate; it adds no endpoint, and none of
this is visible in the API. Because nothing writes `UPHELD` until the moderation surface exists,
and nothing stamps `contributor_id` until the contribution attribution
([#198](https://github.com/zelytra/Librarius/issues/198)) does, the revocation is wired and
tested but stays dormant in production for now — it only grants, exactly as #180 shipped.

## Catalog edits

A member proposes a change to a shared record (#618) — an `EDITION`, whose work's fields
(`title`, `kind`, `authors`, `synopsis`, `genres`, `originalYear`, `volumeNumber`) travel with it next to
its own (`isbn13`, `isbn10`, `publisher`, `language`, `pageCount`, `format`, `releaseDate`,
`coverUrl`, `listPrice`), or a `SERIES` (`title`, `kind`, `originalTitle`, `totalVolumes`, `status`,
`synopsis`, `coverUrl`). `kind` (#650) is the shared default: on a book it moves the work, and
the work leaves a series of the old kind for the one of its new kind with the same title; on a
series it moves the series and every one of its works, a 409 when a series of that kind already
holds the title. A reader who filed their copy under another kind (#454, through
`PUT /api/library/{id}/kind`) holds another work, which the change does not touch. `contribution.CatalogFields` reads, parses and writes each field in one
canonical string form (trimmed, blank = none, plain ISO numbers and dates, ISBN without hyphens,
cover `http(s)` or one uploaded here), so `CatalogEditService` stores the **diff** — the fields whose canonical
value differs, each `{before, after}` — and a proposal changing nothing is a 400. Writing
`authors` or `genres` re-resolves `work_author` / `work_genre`; renaming a series renames
`work.series_title` with it, and a series title another series of the kind holds is a 409.

**A duplicate series (#782).** `SERIES` carries the pseudo-field `duplicateOf` (it reads as
null): the title of another series of the same kind, looked up like `findByKindAndTitle`
(folded). Proposed alone (400 otherwise), 400 when no other series of the kind has the title;
the stored diff is `{before: duplicate's title, after: kept title}`. Applying it runs
`SeriesRepository.mergeInto` (V58's moves for one pair) and repoints the edit at the series
kept; approving after the kept series vanished is a 409; `revert` is a 409 — a merge is final,
and the admin screen offers no revert for it.

`saleLinks` (#619) is the full new list of an edition's store pages: `contribution.SaleStore`
recognises the store by host (exact domain or a subdomain, https, no user info, no port) on a
closed list, one link per store, 400 otherwise. `SaleStore.clean` keeps only `https://host/path`
(#628): the query string and the fragment — ad tracking, whose raw `|` a `java.net.URI` refuses —
are dropped before the host is checked, and the cleaned address is what is stored and fetched. A proposal is applied at once when its author is
an admin or a trusted member (#631 — `appliedByTrust` on the DTO, revertable like any applied one),
or (#620) when one of the links it **adds** passes `StorePageCheck` — the page, fetched
by `JsoupStorePageFetcher` outside any transaction (6 s timeout, 3 MB cap, redirects followed by
hand and only while they stay on a known store), carries the proposed-or-current ISBN-13/10 as a
whole number and the folded title. Otherwise it is `PENDING`, with `verification` `FAILED` and
`verificationDetail` (`FETCH_FAILED`, `ISBN_NOT_FOUND`, `TITLE_NOT_FOUND`, `NO_ISBN`) when a link
was tried. One pending proposal per member per record (409).

**Uploaded covers (#198).** `UploadedCoverService` stores the picture re-encoded (JPEG fitted in
600 px, no metadata, never enlarged) in `uploaded_cover` and answers `/api/covers/uploads/{uuid}`.
Any member may upload; the picture shows nowhere until a `coverUrl` carries it, under the rules
of any other edit. `coverUrl` accepts that path only when the upload exists. A refused or reverted
proposal deletes its picture unless a book or a series still shows it. `GET
/api/covers/uploads/{id}` is anonymous, `nosniff` and `default-src 'none'`, and hidden from the
OpenAPI schema like the BnF proxy. The web app sends the picture when the form is submitted, so
an abandoned form uploads nothing. A hand-typed book (`ManualBookDto.coverUrl`) takes the same
address, without review as the rest of the entry.

The author is also notified of an automatic outcome (#634): `VERIFIED`, `TRUSTED`, or
`UNVERIFIED` when the store check failed — stored as sent in `notification.edit_outcome` (V53)
so a notification keeps its wording when the proposal later moves on.

The admins (`/api/admin/catalog-edits`) see every proposal, `changes` with each field's
`current` value too; `approve` writes `after`, `revert` writes `before` back, `reject` writes
nothing; each notifies the author (`EDIT`, unless the admin is the author). The tests stand a
`FakeStorePageFetcher` in for the stores — no test reaches the network.

`/api/admin/reports` (#621) lists the `report` rows with the target resolved for display —
the work's title and authors, the edition's title and publisher, the series (with `seriesId`),
or the reviewed title or series and the review's text — and `PUT …/status` moves a report to
`UPHELD` or `DISMISSED`, the state the trust revocation (#195) counts.

## Pagination

`GET /api/library` and `GET /api/wishlist` return an envelope, never a bare array:

```json
{ "items": [ … ], "page": 0, "size": 50, "total": 412 }
```

`total` is the number of items matching the filter, all pages taken together — that is what
lets a client display a count, and decide whether there is more to fetch, without
downloading the collection.

| Parameter | Default | Applies to | Notes |
|---|---|---|---|
| `page` | `0` | both | Zero-based. Clamped to 0; a page past the end is empty with the right `total` |
| `size` | `50` | both | Clamped to 1–200. The envelope echoes the size actually applied |
| `sort` | `added` / `priority` | both | Collection: `added`, `title`, `author`, `genre`, `rating` (best first, unrated last). Wishlist: `priority` (by urgency, see [Wishlist](#wishlist)), `added`, `title`, `author`, `price`. Case-insensitive; an unknown value is a **400** |
| `kind` | — | both | `BOOK` \| `MANGA`, carried by the `work` |
| `status` | — | collection | `TO_READ` (`OWNED` still accepted) \| `READING` \| `READ` \| `ABANDONED`. The four are exclusive: a title given up on answers to `ABANDONED` and to none of the three others |
| `rank` | — | collection | Rank category code (`platine`, `or`, `argent`, `bronze`, `abandon` or a custom one) |
| `genre` | — | collection | Genre code, as `/api/genres` returns it. A wording is folded the same way, so `genre=Science Fiction` behaves like `genre=science-fiction`; an unknown genre matches nothing rather than being ignored |
| `minRating` | — | collection | Keeps the titles rated at least that much; "my favourites" is `4`. Outside 1–5 is a **400**, and unrated titles never match |
| `hideToRead` | `false` | collection | Leaves the to-read pile out (#552): a `TO_READ` title is returned only when the caller has read another volume of its series. The library shelf sends it on every shelf but « Pile à lire »; it also leaves out of the grouped shelf a series with `readCount` 0 |
| `priority` | — | wishlist | `PRIORITY` \| `SOON` \| `SOMEDAY` |
| `q` | — | both | Free text, case-insensitive, matched against the title, the authors and the series. `%` and `_` typed by the user are searched literally |

Every ordering ends on the identifier, so an item never swaps pages between two requests.
Filters combine with an `and`, and all of them narrow a set already scoped to
`CurrentUser.id()`.

## Conventions

- **Quotas** (#583, `security.ActionQuota`): per caller and per hour, imports (any source,
  10), exports (10), reports (20), covers sent (30) and error notices (120) answer **429** with `Retry-After`
  and a French `message` past their limit — `librarius.quota.*.per-hour`. The catalog keeps
  its own, finer quota (`catalog.RateLimiter`). The anonymous covers have none yet (#588).

- **Adding a title**: the client sends a complete `ManualBookDto`; the server matches or
  creates the `work` + `edition`, then creates the `library_item`. The front end never has
  to handle a catalog identifier **of this instance** — it holds no `workId` or `editionId`
  when it adds.
- **Where the entry came from**: `ManualBookDto.provider` / `providerRef` carry the
  *provider's* identifier, and Discover fills them from the `CatalogResult` it is converting
  (the manual form has none to send). The server stamps the pair on the `edition` it creates
  and on the `work` when it founds it, or completes a matched work that had none. **The two
  are one value**: half a pair is dropped rather than stored, on either row
  ([DATA-MODEL](DATA-MODEL.md) § 1, V12). Open Library results carry the work key
  (`OL45804W`) as their reference since 2026-11, so a book added from Discover records it.
- **Isolation**: every resource resolves `CurrentUser.id()` and filters on it. An `id`
  belonging to another user must answer **404**, never 403 (no leaking of existence).
- **Validation**: Jakarta Bean Validation (`@Valid`, `@NotBlank`, `@Min`) on the input DTOs;
  violations surface as 400.
- **Import errors**: `ImportException` → `ImportExceptionMapper`.

## Identified gaps

| # | Gap | Target milestone |
|---|---|---|
| A1 | ✅ Pagination on `/api/library` and `/api/wishlist` (#38) | Foundations |
| A2 | ✅ `PATCH /api/me` (display name, language, time zone) (#75) | Public product |
| A3 | ✅ `GET /api/export` (CSV/JSON) and `DELETE /api/me` (#72, #73) | Public product |
| A4 | ✅ `/api/series` resource — details, volumes, follow (#44) | Core product |
| A5 | ✅ `PUT`/`DELETE` on `/api/categories/{id}` (#51) | Core product |
| A6 | ✅ `PUT /api/wishlist/{id}` (edit priority/price/note) (#52) | Core product |
| A7 | ✅ One-call conversion from wish to collection (#52) | Core product |
| A8 | ✅ `GET`/`PUT /api/dashboard/layout` (#54) | Core product |
| A9 | ✅ Server-side search and filters on the collection (#38) | Foundations |
| A10 | No rate limiting on `/api/catalog/*` | Operations |
| A11 | ✅ Time-based statistics (`/api/stats/timeline`) (#55) | Core product |
| A12 | **Provider enrichment** of a work's editions is wired but mostly dormant (#197). `GET /api/works/{id}/editions` now asks the work's provider for its other printings and merges them in, cached and rate-limited, degrading to the stored list when there is no reference or the provider is down. Open Library feeds it since 2026-11: its search results carry the work key, so a book added from Discover is enriched with the printings Open Library knows (verified live). What is left: BnF stores an ark but exposes no per-work edition list, AniList describes works, not editions, and entries stored before V12 — or before the Open Library fix — carry no reference and never will | Core product |
| A13 | **Live author bibliography.** `GET /api/authors/{id}` adds the works a provider credits to the author (`librarius.author.enrich-bibliography`), kept only when one of the result's credited names *is* the author — family name in last position and spelled out, given names possibly as initials or with a romanisation suffix — since a provider's author search matches words: the BnF answered "Frank Herbert" with F. T. H. Fletcher and the German writer Herbert Frank. A provider work opens its catalog page on the Author screen. Left: Open Library's `/authors/{id}/works.json` is not used, the author search stands in for it | Universal search, authors & editions |

## Reports and admin (#488–#491)

| Method | Path | Notes |
|---|---|---|
| POST | `/api/feedback` | `FeedbackCreateDto(kind BUG\|IDEA\|OTHER, message ≤5000, page, appVersion, userAgent, logs ≤20000)` → 201 `FeedbackCreatedDto(id)` |
| POST | `/api/feedback/errors` | `ClientErrorDto(message ≤2000, stack, page, appVersion, userAgent)` → 204; `FeedbackService.recordError` upserts on `fingerprint` = SHA-256 of `WEB\|message\|first stack line` (`INSERT … ON CONFLICT` — `occurrences + 1`, `last_seen_at = now()`) |
| GET | `/api/admin/feedback?page=&size=&status=` | `@RolesAllowed("admin")` — `FeedbackPageDto` of `FeedbackDto`, by `last_seen_at` desc, `reporterName` joined from `app_user`, `status` + `statusChangedAt` (#495); `status=` filters (`NEW`/`SEEN`/`HANDLED`/`IRRELEVANT`, 400 otherwise) |
| GET | `/api/admin/feedback/{id}` | `FeedbackDetailDto` with `details` (logs or stack trace) and `userAgent`; 404 unknown. Opening a `NEW` report sets it `SEEN` |
| PUT | `/api/admin/feedback/{id}/status` | `FeedbackStatusDto(status)` → 204; 400 unknown status, 404 unknown report. `recordError`'s upsert sets a `HANDLED` error back to `NEW` when it recurs |
| GET | `/api/agent/feedback?page=&size=&status=` | **For agents, outside Keycloak (#518)**: `@PermitAll`, but `X-Api-Key` must equal `librarius.agent.api-key` (`LIBRARIUS_AGENT_API_KEY`; compared in constant time by `AgentKey`) — 401 otherwise, and always while no key is set. `AgentFeedbackPageDto` of `FeedbackDetailDto` (logs and user agent included), same order and `status=` filter as the admin list; reading changes no status. The key goes in `X-Api-Key`, not `Authorization`: the OIDC layer would read a bearer as a Keycloak token and refuse it |
| PUT | `/api/agent/feedback/{id}/status` | Same key. `FeedbackStatusDto(status)` → 204; 400 unknown status, 404 unknown report |
| GET | `/api/admin/monitoring` | `MonitoringDto(activeNow, days[30] of MonitoringDayDto(day, reports, errors, activeUsers), services[ServiceStatusDto(name, up, detail)])` — `database` (`select 1`), `keycloak` (the realm's discovery document, 3 s timeout) |

`MeDto.admin` is `CurrentUser.isAdmin()` (`SecurityIdentity.hasRole("admin")`).
`ServerErrorMapper` (`@ServerExceptionMapper` on `Throwable`) passes a
`WebApplicationException`'s own response through; anything else is logged, recorded with
source `API` (message and signature use the **root cause** — the innermost `getCause()` — so a
wrapper such as `ArcUndeclaredThrowableException` never hides the real error (#721); signature =
root-cause class + `Resource#method` + first `zelytra.` frame; page = `METHOD /path?query`;
user agent = the request's `User-Agent`; details = the whole stack trace) in a `REQUIRES_NEW` transaction, and answered 500
`{"message": "Erreur interne du serveur."}`. `ActivityTracker` (`@ServerResponseFilter`)
upserts `user_activity` for an authenticated caller off the request (Mutiny worker pool), at
most once a minute per member; a write that finds no `app_user` yet is retried next request.

## Social feed (#209, #210)

| Method | Path | Notes |
|---|---|---|
| GET | `/api/feed?page=&size=` | `FeedPageDto(items, page, size, hasMore)` of `FeedItemDto(id, type, createdAt, actor, book, rating, review, reactions{emote→count}, myReaction, comments[FeedCommentDto(id, author, comment, createdAt, mine)], readingDays)`. `readingDays` (#569) is how long a `FINISHED_READING` book was read, both days counted, from the actor's `reading_progress` — null without a start date. Actors = the caller themself (#511) and their followees that pass `VisibilityGate.canView`; `book` is a `MemberBookDto` (#513: catalog fields, `myItemId` from `LibraryItemRepository.itemIdsByWork`); a `REVIEW_SHARED` event whose review is no longer shared drops out; comments by anyone a block stands between with the caller are left out |
| PUT | `/api/feed/{eventId}/reaction` | `FeedReactionDto(emote LOVE\|FUNNY\|WOW\|CLAP\|SAD)` → 204, upsert on `(feed_event_id, user_id)`; 404 when the event's author is not visible to the caller |
| DELETE | `/api/feed/{eventId}/reaction` | 204; 404 as above |
| POST | `/api/feed/{eventId}/comments` | `FeedCommentCreateDto(comment ≤2000, not blank)` → 201 `FeedCommentCreatedDto(id)`; 404 as above |
| DELETE | `/api/feed/{eventId}/comments/{commentId}` | 204 for the comment's author, 404 for anyone else |
| GET | `/api/feed/{eventId}` | One `FeedItemDto` (#516), same query and gate as the feed (`FeedService.one`); 404 when out of reach |
| GET | `/api/notifications?page=&size=` | `NotificationPageDto(items, page, size, hasMore)` of `NotificationDto(id, type ACTIVITY\|REACTION\|COMMENT\|FOLLOW, actor, eventId, eventType, book MemberBookDto, comment, emote, createdAt, readAt, followingActor)`, newest first; blocked actors left out. `FOLLOW` (#544) is written by a new `PUT /api/users/{id}/follow` — not by a repeated one — carries no event nor book, and replaces an earlier one from the same follower; `followingActor` is whether the caller follows the actor |
| GET | `/api/notifications/unread` | `UnreadCountDto(count)` — the web app polls it every 60 s and on focus |
| POST | `/api/notifications/read` | Marks every notification read — 204 |

`NotificationService` writes the rows: `activity` (from `FeedService.record` on a real insert) to every follower with `notify` who passes `VisibilityGate.canView`; `reaction` (replacing the actor's previous one) and `comment` (unless the owner set `notify_comments=false`) to the event's owner, never to the actor themself. `MeDto`/`UpdateMeDto` carry `notifyComments`.

`FeedService.record(user, type, edition)` (`INSERT … ON CONFLICT DO NOTHING`) is called from
`LibraryResource` (an add straight as read; a `/progress` update that moves the status to
`READ`; a review flipped to shared with a rating or a text) and `WishlistResource.add` — not
from `ReadingProgressService`, which the bulk edit also goes through, nor from the imports.
