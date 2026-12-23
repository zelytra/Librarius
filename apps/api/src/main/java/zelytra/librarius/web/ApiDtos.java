package zelytra.librarius.web;

import jakarta.validation.Valid;
import jakarta.validation.constraints.Digits;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Positive;
import jakarta.validation.constraints.PositiveOrZero;
import jakarta.validation.constraints.Size;
import zelytra.librarius.domain.AppUser;
import zelytra.librarius.domain.Author;
import zelytra.librarius.domain.Edition;
import zelytra.librarius.domain.GoalUnit;
import zelytra.librarius.domain.Kind;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.LibraryStatus;
import zelytra.librarius.domain.Ownership;
import zelytra.librarius.domain.ReadingGoal;
import zelytra.librarius.domain.ReadingProgress;
import zelytra.librarius.domain.ReportReason;
import zelytra.librarius.domain.ReportStatus;
import zelytra.librarius.domain.ReportTargetType;
import zelytra.librarius.domain.Series;
import zelytra.librarius.domain.WishPriority;
import zelytra.librarius.domain.WishlistItem;
import zelytra.librarius.domain.Work;
import zelytra.librarius.domain.repository.LibraryItemRepository.GenreTotal;
import zelytra.librarius.domain.repository.ReadingProgressRepository.LabelTotal;
import zelytra.librarius.domain.repository.ReadingProgressRepository.PeriodTotal;
import zelytra.librarius.domain.repository.WishlistItemRepository.PriorityBudget;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** REST API transfer objects (DTOs), grouped together to stay compact. */
public final class ApiDtos {

    private ApiDtos() {
    }

    /**
     * @param trusted       the server-computed trust flag (V16, #180), read straight off
     *                      {@link AppUser#trusted} — never client input, and there is no field on
     *                      {@link UpdateMeDto} that can set it. Surfaced here so the Settings
     *                      screen can show the badge next to the caller's own name (#186)
     * @param publicAccount the account's own visibility preference (V20, #201): when {@code true}
     *                      its shared content is readable by any signed-in member, otherwise only
     *                      through a mutual follow. Unlike {@code trusted} this one <em>is</em>
     *                      editable, through {@link UpdateMeDto}
     */
    /**
     * The caller's own profile. {@code admin} says whether they hold the Keycloak realm role
     * {@code admin} (#488), granted by hand: the app shows its admin screens to them alone, and
     * the admin endpoints check the role themselves.
     */
    public record MeDto(String id, String email, String displayName, String locale,
                        String timeZone, boolean trusted, boolean publicAccount, boolean admin,
                        Long avatarVersion, boolean notifyComments, String country,
                        Integer termsVersion, java.time.OffsetDateTime termsAcceptedAt,
                        int currentTermsVersion, @NotNull PreferencesDto preferences) {
        public static MeDto of(AppUser u, boolean admin) {
            return new MeDto(u.id, u.email, u.displayName, u.locale, u.timeZone, u.trusted,
                    u.publicAccount, admin, u.avatarVersion, u.notifyComments, u.country,
                    u.termsVersion, u.termsAcceptedAt, zelytra.librarius.legal.LegalTerms.CURRENT_VERSION,
                    PreferencesDto.of(u.preferences));
        }
    }

    /**
     * The display preferences that follow the account (#613), in {@code GET /api/me} and as the
     * body of {@code PATCH /api/me/preferences}, where an absent field keeps the stored value.
     *
     * <p>The library kind and the sheet theme are closed sets the API knows. The palette and the
     * bottom-bar destinations belong to the web app, which re-checks them when it reads them back:
     * here they are held to the shape of an identifier and of an in-app path, never to a list
     * that would have to move with every new palette or screen.
     */
    public record PreferencesDto(
            @Pattern(regexp = "[a-z]{1,16}") String theme,
            @Size(min = 1, max = 4) List<@NotNull @Pattern(regexp = "/[a-z/-]{0,40}") String> bottomBar,
            @Pattern(regexp = "auto|BOOK|MANGA|COMIC|GRAPHIC_NOVEL|AUDIOBOOK|POETRY") String libraryKind,
            @Pattern(regexp = "handwritten|classic|notebook") String sheetTheme) {
        public static PreferencesDto of(zelytra.librarius.domain.UserPreferences p) {
            return new PreferencesDto(p.theme(), p.bottomBar(), p.libraryKind(), p.sheetTheme());
        }

        public zelytra.librarius.domain.UserPreferences toDomain() {
            return new zelytra.librarius.domain.UserPreferences(theme, bottomBar, libraryKind, sheetTheme);
        }
    }

    /** {@code PUT /api/me/terms} (#74): the version of the terms the member accepts. */
    public record AcceptTermsDto(@jakarta.validation.constraints.NotNull Integer version) {
    }

    /**
     * Another member as it appears in a follow list (#200): the identifier a follow is issued
     * against and the display name a screen shows. It deliberately carries no email nor any
     * other personal field — a follow list exposes who, not how to reach them.
     *
     * @param trusted same server-computed flag as {@link MeDto#trusted()} (#180), so a follow
     *                list can show the trusted badge next to a member's name exactly as the
     *                caller's own profile does (#186)
     */
    /** A member found by name (#202): the follow-list surface, plus whether the caller follows them. */
    public record MemberSearchDto(String id, String displayName, boolean trusted, boolean following,
            Long avatarVersion) {
    }

    /**
     * Someone the caller follows who has a title too (#452).
     *
     * @param status    their reading status, or null when they only wish for it
     * @param ownership their ownership, or null when they only wish for it
     * @param wished    whether it is on their wishlist
     * @param rating    their rating, only when they shared it
     * @param rankCode  the category they filed it under ("or", "argent"…), or null
     */
    public record FriendOnWorkDto(String id, String displayName, boolean trusted, String status,
            String ownership, boolean wished, Double rating, String rankCode, String rankLabel,
            String rankColor) {
        public FriendOnWorkDto withWish() {
            return new FriendOnWorkDto(id, displayName, trusted, status, ownership, true, rating,
                    rankCode, rankLabel, rankColor);
        }
    }

    /**
     * A rating another community gave a title (#453), credited and linked to its source.
     *
     * @param average out of five, or null when the source has a readership but no rating
     * @param count   how many ratings (or, for AniList, members) the average stands on
     * @param readers how many said they read it, when the source counts them
     * @param wanted  how many want to read it, when the source counts them
     */
    public record ExternalRatingDto(String source, Double average, Integer count, Integer readers,
            Integer wanted, String url) {
    }

    /** The opening of an author's article in an open encyclopedia (#453), with its licence. */
    public record ExternalAuthorDto(String source, String extract, String description, String url,
            String licence) {
    }

    /**
     * A saved library view (#451).
     *
     * @param order the manual order, as {@code item:<id>} and {@code series:<id>} keys
     */
    public record LibraryViewDto(UUID id, String name, String kind, String shelf, String sort,
            String layout, boolean groupByCategory, List<String> order) {
        public static LibraryViewDto of(zelytra.librarius.domain.LibraryView v, List<String> order) {
            return new LibraryViewDto(v.id, v.name, v.kind != null ? v.kind.name() : null, v.shelf, v.sort,
                    v.layout, v.groupByCategory, order);
        }
    }

    /** What a view is made of (#451); the sort is one of the library's, or {@code manual}. */
    public record LibraryViewInput(
            @NotBlank @Size(max = 60) String name,
            Kind kind,
            @Size(max = 80) String shelf,
            @jakarta.validation.constraints.Pattern(regexp = "recent|added|title|author|genre|rating|manual")
            String sort,
            @jakarta.validation.constraints.Pattern(regexp = "grouped|flat") String layout,
            Boolean groupByCategory) {
    }

    /** A view's manual order (#451), first entry first. */
    public record LibraryViewOrderDto(@jakarta.validation.constraints.NotNull
            @Size(max = zelytra.librarius.library.LibraryViewService.MAX_ENTRIES) List<String> keys) {
    }

    /**
     * One action applied to several of the reader's titles at once (#457). Every field left out
     * is left alone; {@code clearCategory} and {@code clearRating} remove them, and
     * {@code remove} takes the titles out of the library.
     */
    public record BulkUpdateDto(
            @Size(max = 500) List<UUID> ids,
            /** Series picked whole (#467): every volume of them the caller holds. */
            @Size(max = 200) List<UUID> seriesIds,
            LibraryStatus status,
            Ownership ownership,
            zelytra.librarius.domain.BookFormat format,
            /** Files the titles under another kind (#508), as `PUT /api/library/{id}/kind` does. */
            Kind kind,
            UUID categoryId,
            Boolean clearCategory,
            @HalfStar Double rating,
            Boolean clearRating,
            Boolean remove) {
    }

    /** How many of the titles asked for were the caller's and changed (#457). */
    public record BulkResultDto(int updated) {
    }

    /**
     * One reading of the Stats calendar (#479): the title, when it was started and finished,
     * and how many days that covered, both ends counted — null when the start is unknown.
     */
    /** @param finishedMonthOnly the reading ended in {@code finishedAt}'s month, on a day nobody gave (#651) */
    /** {@code rating} is the reader's own, {@code pageCount} the edition's: the yearly reading list (#661). */
    public record ReadingSpanDto(UUID itemId, String title, String coverUrl, String kind,
            LocalDate startedAt, LocalDate finishedAt, Integer days, boolean finishedMonthOnly,
            Double rating, Integer pageCount) {
    }

    /**
     * The months of the Stats calendar (#790): each month a reading ends in, newest first, with
     * how many end there; and how many titles marked read have no date, so none can show.
     */
    public record ReadingMonthsDto(java.util.List<ReadingMonthDto> months, long undated) {
    }

    /** @param month {@code YYYY-MM} */
    public record ReadingMonthDto(String month, long readings) {
    }

    /** {@code avatarVersion} is set while the member has a profile picture (#500). */
    public record MemberSummaryDto(String id, String displayName, boolean trusted, Long avatarVersion) {
        public static MemberSummaryDto of(AppUser u) {
            return new MemberSummaryDto(u.id, u.displayName, u.trusted, u.avatarVersion);
        }
    }

    /**
     * Editable profile fields (#75). A full replacement of the three the user owns, not a
     * sparse patch: the profile form always sends every one, so a field left out is a mistake
     * rather than "leave it as it was".
     *
     * <p>{@code locale} is one of the two the interface ships. {@code timeZone} is optional —
     * blank clears it, back to the device's zone — and when present must parse as a
     * {@link java.time.ZoneId}, which the resource checks: Bean Validation cannot, and a bad
     * identifier is a 400 like any other malformed input.
     *
     * <p>{@code publicAccount} is the visibility preference (V20, #201). It is a required
     * boolean, not an optional one: the form is a full replacement, so a missing value is a 400
     * rather than "leave it as it was". {@code true} opens the account's shared content to any
     * signed-in member; {@code false} keeps it behind a mutual follow.
     */
    public record UpdateMeDto(
            @NotBlank @Size(max = 255) String displayName,
            @NotBlank @Pattern(regexp = "fr|en") String locale,
            @Size(max = 64) String timeZone,
            @NotNull Boolean publicAccount,
            /** Optional (#211): absent keeps the stored choice, for a client that predates it. */
            Boolean notifyComments,
            /**
             * Optional (#573): an ISO 3166-1 alpha-2 code, in either case; blank or absent clears
             * it, like the time zone. A code naming no country is a 400, checked by the resource.
             */
            @Size(max = 8) String country) {
    }

    /** #573: how many members said they live in one country — a count, never who. */
    public record CountryCountDto(String country, long members) {
    }

    /**
     * Denormalized "book" view (work + edition) returned to the front end.
     *
     * @param editionId the materialisation the user owns — publisher, ISBN, page count
     * @param workId    the work behind it, which several editions may share. What
     *                  {@code /api/works/{id}/editions} takes, so a screen holding a book
     *                  can ask for the other editions of the same title
     */
    public record BookView(
            UUID editionId,
            UUID workId,
            String kind,
            String title,
            String authors,
            String seriesTitle,
            UUID seriesId,
            Integer volumeNumber,
            String coverUrl,
            Integer pageCount,
            String publisher,
            String language,
            String isbn13,
            Integer originalYear,
            String synopsis,
            String genres,
            boolean pageCountEstimated,
            BigDecimal listPrice,
            String listPriceCurrency,
            LocalDate releaseDate,
            java.util.List<AuthorRef> authorRefs) {
        /**
         * {@code authorRefs} are the people the credit line {@code authors} resolved to (#756), so
         * a card links each name without one {@code /api/authors?q=} lookup per name; a name
         * the shared catalog does not hold is in {@code authors} and not here. Loaded in batches
         * (Hibernate's default batch fetch size), not one query per item of a page.
         * {@code releaseDate} is the edition's (#568), filled from the provider's printing of the
         * same ISBN when the title was added without one.
         * {@code pageCount} is the length every figure uses: the real count, else the estimate
         * of #414, which {@code pageCountEstimated} flags so a screen can print it with "≈".
         * {@code listPrice} is the publisher's price of a new copy (#421), when known.
         * {@code seriesId} is the run the work is filed in (#817), null for a standalone title:
         * the book screen opens it by id rather than by matching {@code seriesTitle}.
         */
        public static BookView of(Edition e) {
            Work w = e.work;
            // genresText, not the normalised genres: reading the association here would
            // cost one query per item of a page of the collection.
            return new BookView(e.id, w.id, w.kind.name(), w.title, w.authorsText, w.seriesTitle,
                    w.series != null ? w.series.id : null, w.volumeNumber, e.coverUrl, e.effectivePageCount(), e.publisher, e.language,
                    e.isbn13, w.originalYear, w.synopsis, w.genresText, e.pageCountEstimated(),
                    e.listPrice, e.listPriceCurrency, e.releaseDate,
                    w.authors.stream().map(a -> new AuthorRef(a.id, a.name)).toList());
        }
    }

    /** A credited author, by identifier and name (#756). */
    public record AuthorRef(UUID id, String name) {
    }

    /**
     * One edition of a work, as the "other editions" section of the detail screen shows it.
     *
     * <p>Catalog data, and shared as such: it says what exists, never who owns it. The one
     * user-scoped field is {@code owned}, and it describes the caller's own collection.
     *
     * @param owned whether the caller already has this very edition — a switch onto it is
     *              what {@code UNIQUE(user_id, edition_id)} forbids, so the section marks it
     *              rather than offering an action the server would refuse
     */
    public record EditionDto(UUID id, String isbn13, String publisher, String language,
            Integer pageCount, String format, LocalDate releaseDate, String coverUrl,
            boolean owned) {
        public static EditionDto of(Edition e, boolean owned) {
            return new EditionDto(e.id, e.isbn13, e.publisher, e.language, e.pageCount, e.format,
                    e.releaseDate, e.coverUrl, owned);
        }
    }

    /**
     * Which edition of the work the user actually owns.
     *
     * <p>Moves the ownership row onto another materialisation of the same work; everything
     * the row carries about the reader — status, rating, review, rank, dates — describes the
     * reader and not the object, and is left untouched. See
     * {@link zelytra.librarius.library.EditionService} for what happens to the reading
     * position, the one field a change of edition does not leave alone.
     */
    public record EditionSwitchDto(@NotNull UUID editionId) {
    }

    /**
     * A book as the client describes it: everything the server needs to match or create the
     * work and the edition behind it, and nothing that identifies a row of this instance.
     *
     * <p>The name is a leftover. It is what a hand-typed entry sends, but also what a
     * Discover result is converted into and what an export carries — one shape for the three
     * paths, so the server never has two ways to record a title.
     *
     * <p>Impossible values are refused (#771): pages and a volume below zero, an ISBN whose
     * check digit fails, a cover that is neither {@code https:} nor one of our own paths (the
     * BnF cover proxy). A tome 0 exists in some manga runs, so a volume of 0 passes.
     *
     * @param isbn13      an ISBN-13, or an ISBN-10 stored converted to one
     * @param provider    catalog the entry was picked from, {@code null} for a hand-typed one
     * @param providerRef identifier of the record in that catalog. Meaningful only next to
     *                    {@code provider}, and stored only when both are present
     */
    public record ManualBookDto(
            @NotNull Kind kind,
            @NotBlank String title,
            String authors,
            String seriesTitle,
            @jakarta.validation.constraints.PositiveOrZero Integer volumeNumber,
            @IsbnCode String isbn13,
            String publisher,
            String language,
            @jakarta.validation.constraints.Positive Integer pageCount,
            @jakarta.validation.constraints.Pattern(regexp = "|(https://|/(?!/)).*",
                    message = "must be an https: address") String coverUrl,
            String format,
            LocalDate releaseDate,
            Integer originalYear,
            String synopsis,
            String genres,
            @Size(max = 32) String provider,
            @Size(max = 255) String providerRef) {
    }

    /**
     * @param ownership whether the reader has the book (#411); {@code OWNED} when absent.
     *                  {@code WISHLIST} also puts the edition on the wishlist.
     */
    public record LibraryCreateDto(
            @NotNull @Valid ManualBookDto book,
            LibraryStatus status,
            @HalfStar Double rating,
            LocalDate acquiredAt,
            Ownership ownership,
            zelytra.librarius.domain.BookFormat format) {
    }

    /**
     * One achievement as the reader stands on it (#287).
     *
     * @param tiers         how many tiers it has, 1 for a one-shot
     * @param tier          the highest tier unlocked, 0 when none
     * @param value         where the reader stands on what it counts
     * @param nextThreshold the value the next tier needs, null once every tier is unlocked
     * @param xpEarned      XP its unlocked tiers granted
     * @param nextXp        XP the next tier grants, null once complete
     */
    public record AchievementDto(String code, String family, int tiers, int tier,
            java.time.OffsetDateTime unlockedAt, long value, Long nextThreshold, int xpEarned,
            Integer nextXp) {
    }

    /** An unlock the reader has not been shown yet. */
    public record AchievementUnlockDto(String code, int tier, int tiers, int xp) {
    }

    /**
     * The reader's progression (#287): total XP, the level and the XP bounds of that level, every
     * achievement, and the unlocks to announce.
     */
    public record AchievementsDto(long xp, int level, long levelXp, long nextLevelXp,
            java.util.List<AchievementDto> achievements, java.util.List<AchievementUnlockDto> unseen) {
    }


    /** The format of the reader's copy (#447); null clears it. */
    /** The kind a reader files their title under (#454). */
    public record KindDto(@NotNull Kind kind) {
    }

    public record FormatDto(zelytra.librarius.domain.BookFormat format) {
    }

    /** The language of the reader's copy (#566): an ISO 639-1 or -2 code in lower case, null clears it. */
    public record LanguageDto(@jakarta.validation.constraints.Pattern(regexp = "[a-z]{2,3}") String language) {
    }

    /**
     * An edition the reader picks for their title (#445) that is not a row yet: a provider's
     * printing, or one they describe by hand. It is created under the title's own work.
     */
    public record EditionChoiceDto(
            @Size(max = 13) String isbn13,
            @Size(max = 255) String publisher,
            @Size(max = 16) String language,
            @Positive @Max(100_000) Integer pageCount,
            @Size(max = 1024) String coverUrl,
            @Size(max = 32) String format,
            LocalDate releaseDate,
            @Size(max = 32) String provider,
            @Size(max = 255) String providerRef) {
    }


    /** The ownership of a title in the library (#411). */
    public record OwnershipDto(@NotNull Ownership ownership) {
    }

    /**
     * Where the reader stands in a title, as the screens display it.
     *
     * <p>Both sides of the position are always filled when the edition carries a page
     * count, whichever one the user typed: a client renders a bar from {@code percent} and
     * a "page x of y" line from {@code currentPage} without having to convert anything, and
     * two screens can never disagree on the same book.
     *
     * @param currentPage page the reader stopped on, {@code null} when unknown
     * @param percent     share of the book read, 0 to 100
     */
    /** @param finishedMonthOnly {@code finishedAt} is the first of the month the reading ended in, the day unknown (#651) */
    public record ProgressView(Integer currentPage, Integer percent, LocalDate startedAt,
            LocalDate finishedAt, boolean finishedMonthOnly) {
        /**
         * @param finished the title is read: it stands on its last page, whatever the page count
         *                 is now (#777) — the page stored when it was marked read was the estimate
         *                 of the day, and it never followed the real length once known.
         */
        public static ProgressView of(ReadingProgress p, Integer pageCount, boolean finished) {
            if (finished) {
                Integer last = pageCount != null ? pageCount : p.currentPage;
                return new ProgressView(last, 100, p.startedAt, p.finishedAt, p.finishedMonthOnly);
            }
            Integer page = p.currentPage != null ? p.currentPage
                    : ReadingProgress.pageOf(p.percent, pageCount);
            Integer percent = p.percent != null ? p.percent
                    : ReadingProgress.percentOf(p.currentPage, pageCount);
            return new ProgressView(page, percent, p.startedAt, p.finishedAt, p.finishedMonthOnly);
        }
    }

    /**
     * An owned title.
     *
     * @param rating   personal rating, 1 to 5 — private to the owner
     * @param review   private notes on the title, never shared nor aggregated
     * @param progress reading position, {@code null} while the title has never been opened
     */
    /**
     * @param status    reading status: {@code TO_READ}, {@code READING}, {@code READ} or
     *                  {@code ABANDONED}
     * @param ownership whether the reader has the book (#411): {@code OWNED}, {@code BORROWED},
     *                  {@code EBOOK}, {@code AUDIOBOOK}, {@code WISHLIST} or {@code NOT_OWNED}
     */
    /**
     * The price and the length are the shared edition's ({@code book.listPrice},
     * {@code book.pageCount}), corrected through an edit proposal (#636).
     *
     * @param format    the format of the reader's copy (#447), null when unsaid
     */
    /**
     * @param rankCode      the title's built-in rank ({@code platine}, {@code or}…), or null
     * @param categoryCodes the reader's own categories the title is filed under (#646), in the
     *                      categories' order
     */
    public record LibraryItemDto(UUID id, String status, Double rating, String review,
            LocalDate acquiredAt, String rankCode, ProgressView progress, BookView book,
            boolean reviewShared, String ownership, String format, String language,
            java.util.List<String> categoryCodes) {
        public static LibraryItemDto of(LibraryItem it) {
            return new LibraryItemDto(it.id, it.status.name(), it.rating, it.review,
                    it.acquiredAt, it.rankCategory != null ? it.rankCategory.code : null,
                    it.progress != null
                            ? ProgressView.of(it.progress, it.effectivePageCount(), it.status == LibraryStatus.READ)
                            : null,
                    BookView.of(it.edition), it.reviewShared,
                    it.ownership != null ? it.ownership.name() : Ownership.OWNED.name(),
                    it.format != null ? it.format.name() : null, it.language,
                    it.categories.stream().map(c -> c.code).toList());
        }
    }

    /**
     * One page of the collection.
     *
     * <p>Envelope rather than a bare array: without {@code total} the client cannot tell
     * whether there is more to fetch, nor display a count without downloading everything —
     * which is exactly what the pagination is there to avoid. {@code page} and {@code size}
     * are echoed back because the server clamps them.
     *
     * @param items the slice itself, at most {@code size} entries
     * @param page  zero-based index of the returned page
     * @param size  effective page size, after clamping
     * @param total number of items matching the filter, all pages taken together
     */
    public record LibraryPageDto(java.util.List<LibraryItemDto> items, int page, int size,
            long total) {
    }

    /**
     * One page of the wishlist. Same envelope as {@link LibraryPageDto}, plus the budget.
     *
     * @param budget estimated spend of the whole filtered wishlist — identical on every
     *               page, exactly like {@code total}
     */
    public record WishlistPageDto(java.util.List<WishlistItemDto> items, int page, int size,
            long total, WishlistBudgetDto budget) {
    }

    public record CategoryDto(UUID id, String code, String label, String color, boolean builtin) {
        public static CategoryDto of(zelytra.librarius.domain.RankCategory c) {
            return new CategoryDto(c.id, c.code, c.label, c.color, c.builtin);
        }
    }

    /** {@code color} is drawn straight into the page: a #rrggbb code or nothing (#599). */
    public record CategoryCreateDto(@NotBlank @jakarta.validation.constraints.Size(max = 64) String label,
            @jakarta.validation.constraints.Pattern(regexp = "#[0-9a-fA-F]{6}") String color) {
    }

    /**
     * Renaming a category. The label is all there is to change: the code follows from it,
     * and the colour is not editable — no screen offers a picker, so a field nothing can
     * fill would only be a way of clearing what the creation set.
     */
    /** A rename, and the colour when it changes (#599); a missing colour keeps the one stored. */
    public record CategoryUpdateDto(@NotBlank @jakarta.validation.constraints.Size(max = 64) String label,
            @jakarta.validation.constraints.Pattern(regexp = "#[0-9a-fA-F]{6}") String color) {
    }

    public record RankAssignDto(java.util.UUID categoryId) {
    }

    /** The reader's own categories a title is filed under, replacing those it had (#646). */
    public record CategoriesAssignDto(@jakarta.validation.constraints.NotNull
            @jakarta.validation.constraints.Size(max = 100) java.util.List<java.util.UUID> categoryIds) {
    }

    /**
     * Where the reader now stands, and optionally the status that goes with it.
     *
     * <p>A PUT, not a patch: the payload describes the whole progress, so a null field
     * clears it. A client that only flips the status therefore hands the position back
     * untouched — which is what the detail screen does.
     *
     * <p>Only one of {@code currentPage} and {@code percent} needs filling in: the server
     * derives the other from the page count of the edition, so the two can never drift
     * apart. Sending both keeps them as they are.
     */
    public record ProgressDto(@PositiveOrZero Integer currentPage,
            @Min(0) @Max(100) Integer percent,
            LibraryStatus status,
            LocalDate startedAt,
            LocalDate finishedAt) {
    }

    /**
     * What the reader thought of a title. Strictly private: it is stored on the user's own
     * {@code library_item}, is returned to nobody else, and is never aggregated into a
     * shared score.
     *
     * <p>A PUT of the pair, so clearing the rating is sending a null one — the alternative,
     * a partial update, gives no way to say "I no longer want to rate this".
     */
    /**
     * @param shared whether the rating and review are shared with whoever can see the reader's
     *               activity (#205); absent leaves the current choice as it is
     */
    public record ReviewDto(@HalfStar Double rating, @Size(max = 5000) String review, Boolean shared) {
        public ReviewDto(Double rating, String review) {
            this(rating, review, null);
        }
    }

    /** One review another reader shared (#206): who, how many stars, what they wrote, when. */
    public record SharedReviewDto(UUID id, String authorId, String authorName, Double rating, String review,
            java.time.OffsetDateTime updatedAt) {
    }

    /**
     * The shared reviews of a work or a series the caller may see, and their average rating —
     * computed over those same reviews, so a hidden one never moves it.
     */
    public record SharedReviewsDto(Double average, long count, java.util.List<SharedReviewDto> reviews) {
    }

    /**
     * The average shared rating of one volume of a series (#379), over the ratings the caller
     * may see, rounded to a tenth.
     *
     * @param workId  the volume's work, as {@link SeriesVolumeDto#workId()} names it
     * @param count   how many ratings the average is made of
     */
    public record VolumeRatingDto(UUID workId, double average, long count) {
    }

    /**
     * The counters the Home and Stats screens are built on.
     *
     * @param abandoned   titles given up on. A counter of its own rather than a share of one
     *                    of the three above: an abandoned title is neither read nor on the
     *                    to-read pile, and a client summing the counters to tell an empty
     *                    collection from a full one needs it in the sum
     * @param pagesRead   pages of the titles read to the end, the abandoned ones excluded
     * @param goalTarget  target of the current year's goal, {@code null} when none is set
     * @param goalUnit    unit that target is expressed in, {@code null} alongside it
     * @param goalCurrent how far the user is into that target, counted in {@code goalUnit}
     *                    over the titles finished this year — see {@link TimelineDto}
     */
    public record StatsDto(long read, long reading, long toRead, long abandoned, long pagesRead,
            long seriesCount, Integer goalTarget, String goalUnit, long goalCurrent,
            java.util.List<GenreCount> byGenre, long readWithPageCount,
            java.util.List<KindGoalDto> goals) {
    }

    /**
     * A genre and how many of the caller's titles carry it.
     *
     * @param code  identity of the genre, and what {@code /api/library?genre=} takes
     * @param genre the label to show — the field keeps its name so that the deployed front
     *              end, which reads it, goes on working
     */
    public record GenreCount(String code, String genre, long count) {
        public static GenreCount of(GenreTotal total) {
            return new GenreCount(total.code(), total.label(), total.count());
        }
    }

    /**
     * What the user finished during one bucket of the timeline.
     *
     * @param period {@code 2026-03} at month granularity, {@code 2026} at year granularity
     */
    /**
     * One period of the timeline: the titles and pages finished in it, and how many of those
     * titles were of each kind ({@code BOOK}, {@code MANGA}, {@code COMIC}…).
     */
    public record TimelinePointDto(String period, long books, long pages,
            java.util.Map<String, Long> byKind, java.util.Map<String, Long> pagesByKind) {
        public static TimelinePointDto of(PeriodTotal total) {
            return of(total, java.util.Map.of(), java.util.Map.of());
        }

        /** {@code pagesByKind}: the pages of the period per kind, for a pages goal per kind (#420). */
        public static TimelinePointDto of(PeriodTotal total, java.util.Map<String, Long> byKind,
                java.util.Map<String, Long> pagesByKind) {
            return new TimelinePointDto(period(total.year(), total.month()), total.books(), total.pages(),
                    byKind, pagesByKind);
        }

        public static String period(int year, Integer month) {
            return month == null ? String.valueOf(year) : "%04d-%02d".formatted(year, month);
        }
    }

    /** One line of a breakdown: a label and the titles finished carrying it. */
    public record BreakdownCountDto(String label, long count) {
        public static BreakdownCountDto of(LabelTotal total) {
            return new BreakdownCountDto(total.label(), total.count());
        }
    }

    /**
     * Reading over time, built on the day each title was finished.
     *
     * <p>Only the buckets the user read something in are listed: a month with no reading is
     * an absent point rather than a zero, so the payload follows the data and not the range
     * asked for. A client charting a full year pads the gaps itself.
     *
     * @param books        titles finished over the whole window
     * @param pages        their pages, editions with no page count contributing nothing
     * @param pagesPerDay  reading pace over the elapsed part of the window
     * @param daysPerBook  average number of days between starting and finishing a title,
     *                     {@code null} when no title in the window carries both dates
     * @param bestPeriod   the bucket with the most titles, {@code null} on an empty window
     * @param byAuthor     the most read authors, most read first; same for the three others
     */
    public record TimelineDto(LocalDate from, LocalDate to, String granularity,
            java.util.List<TimelinePointDto> points, long books, long pages, double pagesPerDay,
            Double daysPerBook, String bestPeriod, long bestPeriodBooks,
            java.util.List<BreakdownCountDto> byAuthor,
            java.util.List<BreakdownCountDto> byPublisher,
            java.util.List<BreakdownCountDto> byLanguage,
            java.util.List<BreakdownCountDto> byRank,
            double booksPerMonth) {
    }

    /**
     * What the reader has read, all time (#419): every title with the {@code READ} status,
     * whether or not it carries a finish date — an imported library mostly does not.
     * {@code byRank} lists every rank in use, not a top few.
     */
    public record BreakdownDto(long books,
            java.util.List<BreakdownCountDto> byAuthor,
            java.util.List<BreakdownCountDto> byPublisher,
            java.util.List<BreakdownCountDto> byLanguage,
            java.util.List<BreakdownCountDto> byRank) {
    }

    /**
     * The value of one kind's share of the library and the wishlist (#421).
     *
     * @param kind {@code BOOK}, {@code MANGA}, {@code COMIC}…
     */
    public record KindValueDto(String kind, BigDecimal library, long libraryPriced,
            BigDecimal wishlist, long wishlistPriced) {
    }

    /**
     * What the library and the wishlist are worth (#421).
     *
     * <p>The library counts only the physically owned titles ({@code ownership = OWNED}), at
     * the publisher's price of a new copy. The wishlist counts each wish at its market price,
     * else at the price the reader estimated. The {@code *Priced} counters say how many of the
     * titles carry a price at all, so a screen can say how complete the figure is.
     */
    public record ValueDto(String currency, BigDecimal library, long libraryOwned,
            long libraryPriced, BigDecimal wishlist, long wishlistCount, long wishlistPriced,
            java.util.List<KindValueDto> byKind) {
    }

    /**
     * A new wish. The bounds on the price and the note are those of the columns: without
     * them an oversized value reaches PostgreSQL and comes back as a 500 rather than a 400.
     */
    public record WishlistCreateDto(
            @NotNull @Valid ManualBookDto book,
            WishPriority priority,
            @PositiveOrZero @Digits(integer = 6, fraction = 2) BigDecimal estimatedPrice,
            @Size(max = 512) String note) {
    }

    /**
     * What the user can change about a wish once it exists.
     *
     * <p>A PUT, not a patch: the three fields are replaced as a whole, so a null price or a
     * null note clears it. The priority is required — a wish always sits in one of the
     * buckets, and the column has no room for the absence of one.
     */
    public record WishlistUpdateDto(
            @NotNull WishPriority priority,
            @PositiveOrZero @Digits(integer = 6, fraction = 2) BigDecimal estimatedPrice,
            @Size(max = 512) String note) {
    }

    /**
     * What the user knows about the purchase when a wish becomes a book they own. Every
     * field is optional, body included: the title itself comes from the wish.
     */
    public record WishlistAcquireDto(LibraryStatus status, @HalfStar Double rating, LocalDate acquiredAt) {
    }

    /**
     * What a scanned barcode is to the reader: {@code match} says how their copy or wish was
     * recognised — {@code ISBN}, {@code TITLE}, {@code SERIES_VOLUME} — or {@code NONE}.
     * {@code catalog} is the book the catalogs know under that ISBN, to add it from; it is
     * null when the ISBN matched straight away (no catalog was asked) or no catalog knows it.
     */
    public record ScanResultDto(String isbn13, String match, LibraryItemDto owned, WishlistItemDto wished,
            zelytra.librarius.catalog.CatalogResult catalog) {
    }

    /**
     * What a search result is, as far as matching it against the caller's library goes (#757).
     *
     * @param seriesTitle  optional: when absent, the series and volume are read out of the title
     */
    public record CatalogRefDto(@NotNull Kind kind, @Size(max = 512) String title,
            @Size(max = 32) String isbn13, @Size(max = 512) String seriesTitle, Integer volumeNumber) {
    }

    /** At most one page of search results: the catalog search answers forty at most. */
    public record LibraryMatchQueryDto(@NotNull @Size(max = 40) java.util.List<@NotNull @Valid CatalogRefDto> items) {
    }

    /**
     * One result the caller already holds (#757).
     *
     * @param index         the result's position in the query
     * @param match         {@code EDITION} for the same ISBN, {@code VOLUME} for the same volume
     *                      of the same series in another printing, {@code TITLE} for the same
     *                      title of the same kind, folded, in another printing or none (#816)
     */
    public record LibraryMatchDto(int index, UUID libraryItemId, String status, String ownership,
            String match) {
    }

    public record WishlistItemDto(UUID id, String priority, BigDecimal estimatedPrice, String note,
            BookView book) {
        public static WishlistItemDto of(WishlistItem it) {
            return new WishlistItemDto(it.id, it.priority.name(), it.estimatedPrice, it.note,
                    BookView.of(it.edition));
        }
    }

    /**
     * Estimated spend of one priority group of the wishlist.
     *
     * @param count       wishes in the group, whether they carry an estimate or not
     * @param pricedCount those of them that do
     * @param total       sum of those estimates
     */
    public record WishlistBudgetLineDto(String priority, long count, long pricedCount,
            BigDecimal total) {
        public static WishlistBudgetLineDto of(PriorityBudget b) {
            return new WishlistBudgetLineDto(b.priority().name(), b.count(), b.pricedCount(),
                    b.total());
        }
    }

    /**
     * What the wishlist would cost, for the wishes matching the current filters.
     *
     * <p>Rides on the list rather than living behind an endpoint of its own so that the
     * figure a client shows can never contradict the rows it shows underneath: one request,
     * one set of criteria, one answer.
     *
     * @param total       sum of every estimate, zero when no wish carries one
     * @param pricedCount wishes carrying an estimate — tells an empty wishlist apart from
     *                    one where nobody has entered a price yet
     * @param byPriority  the same figures per priority, most urgent first; priorities no
     *                    wish carries are absent rather than reported as zero
     */
    public record WishlistBudgetDto(BigDecimal total, long pricedCount,
            java.util.List<WishlistBudgetLineDto> byPriority) {
        public static WishlistBudgetDto of(java.util.List<PriorityBudget> groups) {
            BigDecimal total = groups.stream()
                    .map(PriorityBudget::total)
                    .reduce(BigDecimal.ZERO, BigDecimal::add);
            long priced = groups.stream().mapToLong(PriorityBudget::pricedCount).sum();
            return new WishlistBudgetDto(total, priced,
                    groups.stream().map(WishlistBudgetLineDto::of).toList());
        }
    }

    public record GoalDto(UUID id, int year, int targetCount, String unit, String kind) {
        public static GoalDto of(ReadingGoal g) {
            return new GoalDto(g.id, g.year, g.targetCount, g.unit.name(), g.kind.name());
        }
    }

    /**
     * One of this year's goals and where the reader stands against it (#393): titles, or
     * pages, of that kind finished this year.
     */
    public record KindGoalDto(String kind, int target, String unit, long current) {
    }

    /**
     * A year's target (#778): titles up to {@link #MAX_TITLES}, pages up to {@link #MAX_PAGES}
     * — beyond, a goal is a typo, not a plan.
     */
    public record GoalUpsertDto(@NotNull @Min(1) @jakarta.validation.constraints.Max(MAX_PAGES) Integer targetCount,
            GoalUnit unit) {
        public static final int MAX_TITLES = 2_000;
        public static final int MAX_PAGES = 500_000;

        @jakarta.validation.constraints.AssertTrue(message = "a goal counts at most 2000 titles a year")
        @com.fasterxml.jackson.annotation.JsonIgnore
        @org.eclipse.microprofile.openapi.annotations.media.Schema(hidden = true)
        public boolean isWithinTitleBound() {
            return targetCount == null || unit == GoalUnit.PAGES || targetCount <= MAX_TITLES;
        }
    }

    // ── Series ────────────────────────────────────────────────────────────────

    /**
     * A series as it appears in the user's list: the catalog data plus where the user
     * stands in the run.
     *
     * @param totalVolumes size of the complete run, {@code null} when the catalog does not
     *                     know it — an ongoing series usually does not
     * @param ownedCount   distinct volumes of the series that fill the run: held or read (#751)
     * @param readCount    of those, the ones marked {@code READ}
     * @param followed     whether the user follows the series; private to each user
     */
    public record SeriesSummaryDto(UUID id, String kind, String title, String coverUrl,
            Integer totalVolumes, String status, long ownedCount, long readCount, long heldCount,
            boolean followed, LocalDate lastActivity, String authors, String genre, String rankCode) {
        /** The same summary, with what the shelf sorts it on by author or genre (#387). */
        public SeriesSummaryDto withSortKeys(String authors, String genre) {
            return new SeriesSummaryDto(id, kind, title, coverUrl, totalVolumes, status, ownedCount,
                    readCount, heldCount, followed, lastActivity, authors, genre, rankCode);
        }

        /** The same summary, filed under the category most of the reader's volumes carry (#451). */
        public SeriesSummaryDto withRank(String rank) {
            return new SeriesSummaryDto(id, kind, title, coverUrl, totalVolumes, status, ownedCount,
                    readCount, heldCount, followed, lastActivity, authors, genre, rank);
        }

        /** @param lastActivity the latest activity on the volumes held, to order the shelf by */
        public static SeriesSummaryDto of(Series s, long ownedCount, long readCount, long heldCount,
                boolean followed, LocalDate lastActivity) {
            return new SeriesSummaryDto(s.id, s.kind.name(), s.title, s.coverUrl, s.totalVolumes,
                    s.status != null ? s.status.name() : null, ownedCount, readCount, heldCount, followed,
                    lastActivity, null, null, null);
        }

        /** The same summary with the run's length as shown (#633). */
        public SeriesSummaryDto withTotal(Integer total) {
            return new SeriesSummaryDto(id, kind, title, coverUrl, total, status, ownedCount,
                    readCount, heldCount, followed, lastActivity, authors, genre, rankCode);
        }

        /** The same summary, drawn with another cover. */
        public SeriesSummaryDto withCover(String cover) {
            return new SeriesSummaryDto(id, kind, title, cover, totalVolumes, status, ownedCount,
                    readCount, heldCount, followed, lastActivity, authors, genre, rankCode);
        }
    }

    /**
     * One volume of a series, seen through the user's collection.
     *
     * <p>The four flags are not exclusive. {@code owned} says the reader has the volume — on
     * paper, as an ebook or an audiobook — and {@code read} that they read it; a volume read
     * from a copy they do not have is read and not owned (#751). Either one fills the run:
     * {@code missing} and {@code upcoming} both mean neither, on either side of the highest
     * volume that fills it — a hole in the run versus what is still ahead of them.
     *
     * @param title         title carried by the catalog, {@code null} for a volume nobody
     *                      has entered yet
     * @param libraryItemId the user's item for this volume, {@code null} when not in the library
     * @param coverUrl      the cover of the user's edition of it, {@code null} when not owned
     *                      or coverless — the grid draws the volume, not just its number
     */
    public record SeriesVolumeDto(Integer volumeNumber, String title, UUID workId,
            UUID libraryItemId, boolean owned, boolean read, boolean missing,
            boolean upcoming, String coverUrl) {
    }

    /** A series, its counters ({@code heldCount} as on the summary, #766) and each of its volumes. */
    public record SeriesDetailDto(UUID id, String kind, String title, String originalTitle,
            String coverUrl, String synopsis, Integer totalVolumes, String status,
            long ownedCount, long readCount, long heldCount, boolean followed,
            java.util.List<SeriesVolumeDto> volumes) {
        /** The same detail with the run's length as shown (#633). */
        public SeriesDetailDto withTotal(Integer total) {
            return new SeriesDetailDto(id, kind, title, originalTitle, coverUrl, synopsis, total,
                    status, ownedCount, readCount, heldCount, followed, volumes);
        }

        /** The same detail with a cover — the first volume's, for a series with none (#433). */
        public SeriesDetailDto withCover(String cover) {
            return new SeriesDetailDto(id, kind, title, originalTitle, cover, synopsis, totalVolumes,
                    status, ownedCount, readCount, heldCount, followed, volumes);
        }

        public static SeriesDetailDto of(Series s, long ownedCount, long readCount, long heldCount,
                boolean followed, java.util.List<SeriesVolumeDto> volumes) {
            return new SeriesDetailDto(s.id, s.kind.name(), s.title, s.originalTitle, s.coverUrl,
                    s.synopsis, s.totalVolumes, s.status != null ? s.status.name() : null,
                    ownedCount, readCount, heldCount, followed, volumes);
        }
    }

    /**
     * The holes in an owned run: the volumes between the first and the highest one owned
     * that are not in the collection.
     */
    public record SeriesMissingDto(UUID seriesId, String title,
            java.util.List<Integer> volumes) {
    }

    /**
     * A member's own opinion of a series as a whole (#190) — the series-level counterpart of
     * {@link ReviewDto}. Kept exactly as private: returned to nobody but its author, and
     * never folded into anything the per-title review reports on. Sharing it with other
     * members (#205) and rolling it into a public score (#206) are both out of scope here.
     */
    public record SeriesReviewDto(UUID id, UUID seriesId, double rating, String review,
            java.time.OffsetDateTime createdAt, java.time.OffsetDateTime updatedAt, boolean shared) {
        public static SeriesReviewDto of(zelytra.librarius.domain.SeriesReview r) {
            return new SeriesReviewDto(r.id, r.seriesId, r.rating, r.review, r.createdAt,
                    r.updatedAt, r.shared);
        }
    }

    /**
     * The pair a caller writes to rate and review a series: a {@code PUT} of the whole thing,
     * like {@link ReviewDto} — except the rating is mandatory here. {@link ReviewDto} clears
     * itself by sending a null rating because {@code library_item} exists regardless of
     * whether it is reviewed; a series review row exists only because the caller chose to
     * leave one, so removing it is a {@code DELETE}, not a rating of {@code null}.
     */
    public record SeriesReviewUpsertDto(@NotNull @HalfStar Double rating,
            @Size(max = 5000) String review, Boolean shared) {
        public SeriesReviewUpsertDto(Double rating, String review) {
            this(rating, review, null);
        }
    }

    // ── Authors ─────────────────────────────────────────────────────────────

    /**
     * An author as the name search lists them: the shared catalog row, how many works of the
     * shared catalog credit them, and the caller's own follow flag.
     *
     * <p>Unlike a series summary, this carries no ownership counter: {@code /api/authors} is a
     * catalog browser open to anyone, so what it says about an author is the same for every
     * caller but for {@code followed}, which is private to each user.
     *
     * @param photoUrl portrait, {@code null} until a provider supplies one
     * @param workCount works of the shared catalog crediting the author, whoever owns them
     * @param followed  whether the caller follows the author; private to each user
     */
    public record AuthorSummaryDto(UUID id, String name, String photoUrl, long workCount,
            boolean followed) {
        public static AuthorSummaryDto of(Author a, long workCount, boolean followed) {
            return new AuthorSummaryDto(a.id, a.name, a.photoUrl, workCount, followed);
        }
    }

    /**
     * One work of an author's bibliography: enough of {@link BookView}'s shape to link into
     * the title, drawn from the shared catalog rather than from any one collection.
     *
     * <p>The cover is that of a representative edition of the work — the catalog holds covers
     * on editions, not on works — so a work nobody has entered a cover for carries a
     * {@code null} one. {@code authors} is the whole credit line, so the bibliography can show
     * an author's co-writers on each title.
     *
     * <p>{@code libraryItemId} and {@code seriesId} are what a tile navigates on: the caller's
     * own item when they own the work, the series screen otherwise when the work belongs to
     * one. A standalone work the caller does not own carries neither, and a tile for it stays
     * unclickable — there is nothing of the caller's to open.
     *
     * @param coverUrl      cover of a representative edition, {@code null} when none carries one
     * @param libraryItemId the caller's own item for this work, {@code null} when not owned
     * @param seriesId      the run this work belongs to, {@code null} for a standalone title
     */
    public record AuthorWorkDto(UUID workId, String kind, String title, String authors,
            String seriesTitle, Integer volumeNumber, Integer originalYear, String coverUrl,
            UUID libraryItemId, UUID seriesId) {
        public static AuthorWorkDto of(Work w, String coverUrl, UUID libraryItemId) {
            return new AuthorWorkDto(w.id, w.kind.name(), w.title, w.authorsText, w.seriesTitle,
                    w.volumeNumber, w.originalYear, coverUrl, libraryItemId,
                    w.series != null ? w.series.id : null);
        }
    }

    /**
     * An author opened by identifier: the shared catalog row, the full bibliography reachable
     * through {@code work_author}, and the caller's own follow flag.
     *
     * <p>The whole catalog is visible — an author is meant to be found, not recognised only
     * once owned — so the only user-scoped field is {@code followed}.
     */
    public record AuthorDetailDto(UUID id, String name, String photoUrl, boolean followed,
            java.util.List<AuthorWorkDto> works) {
        public static AuthorDetailDto of(Author a, boolean followed,
                java.util.List<AuthorWorkDto> works) {
            return new AuthorDetailDto(a.id, a.name, a.photoUrl, followed, works);
        }
    }

    // ── Export & account deletion (GDPR) ──────────────────────────────────────

    /**
     * A whole account, as {@code GET /api/export?format=json} hands it back and as
     * {@code POST /api/import/json} takes it in.
     *
     * <p>Nothing here carries a database identifier: the document describes what the user
     * entered, not the rows it happens to be stored in. That is what makes it re-importable
     * into a fresh account — and readable by another tool, which has no use for our UUIDs.
     *
     * <p>Every list is ordered deterministically (see {@code ExportService}), so exporting,
     * re-importing and exporting again produces the same document but for
     * {@code exportedAt}. The round trip is therefore checked by comparing two documents
     * rather than by walking the schema field by field.
     *
     * @param schemaVersion shape of this document, bumped when a field changes meaning
     * @param exportedAt    when the document was produced, the only value that varies
     *                      between two exports of an unchanged account
     */
    public record ExportDto(
            int schemaVersion,
            java.time.OffsetDateTime exportedAt,
            ExportUserDto user,
            java.util.List<ExportCategoryDto> categories,
            java.util.List<ExportGoalDto> goals,
            java.util.List<ExportCollectionItemDto> collection,
            java.util.List<ExportWishDto> wishlist,
            java.util.List<ExportSeriesFollowDto> followedSeries) {
    }

    /** The profile itself. The identifier is the Keycloak subject, no credential exists. */
    public record ExportUserDto(String id, String email, String displayName, String locale) {
        public static ExportUserDto of(AppUser u) {
            return new ExportUserDto(u.id, u.email, u.displayName, u.locale);
        }
    }

    /**
     * A ranking category the user created. The built-ins are shared rows carrying no
     * {@code user_id}, so they are not the user's data and are not exported; a
     * {@code rankCode} pointing at one still resolves on import, for every account has them.
     */
    public record ExportCategoryDto(String code, String label, String color, int sortOrder) {
    }

    public record ExportGoalDto(int year, int targetCount, GoalUnit unit, Kind kind) {
    }

    /**
     * Where the user stands in a title they own.
     *
     * <p>The stored values, not the ones {@link ProgressView} derives: an archive has to
     * describe what is in the row, so that restoring it puts the same row back. Deriving
     * here would write a page number the user never entered.
     */
    /** @param finishedMonthOnly true when only the month of the finish is known (#651); absent otherwise */
    public record ExportProgressDto(Integer currentPage, Integer percent, LocalDate startedAt,
            LocalDate finishedAt, Boolean finishedMonthOnly) {
    }

    /**
     * One owned title: the book as the user would enter it, plus everything they added on
     * top of it.
     *
     * @param rating   personal rating, 1 to 5
     * @param review   the private notes on the title — the most personal thing the account
     *                 holds, and the first thing a portability export would be wrong to drop
     * @param rankCode code of the rank category the title is filed under, {@code null} when
     *                 it carries no rank — in an archive from before #646, possibly one of the
     *                 reader's own categories
     * @param categoryCodes codes of the reader's own categories the title is filed under (#646),
     *                 absent from an older archive
     */
    public record ExportCollectionItemDto(@NotNull @Valid ManualBookDto book,
            LibraryStatus status, Double rating, String review, LocalDate acquiredAt,
            String rankCode, ExportProgressDto progress, Ownership ownership, BigDecimal price,
            Integer pageCount, zelytra.librarius.domain.BookFormat format, String language,
            java.util.List<String> categoryCodes) {
    }

    /** One wish, with the note the user attached to it. */
    public record ExportWishDto(@NotNull @Valid ManualBookDto book, WishPriority priority,
            BigDecimal estimatedPrice, String note) {
    }

    /**
     * A series the user follows, named rather than referenced: {@code (kind, title)} is the
     * unique key of the shared {@code series} row, so an import resolves it — or creates it
     * — exactly like adding a volume does.
     */
    public record ExportSeriesFollowDto(Kind kind, String title) {
    }

    /**
     * A deferred export. Handed back with a {@code 202} when the account is too large to
     * serialise inside the request, and polled through {@code GET /api/export/{id}}.
     *
     * @param id     identifier to poll; it is the caller's, and answers 404 to anyone else
     * @param status {@code PENDING}, {@code READY} or {@code FAILED}
     * @param rows   titles the export covers — collection plus wishlist
     */
    public record ExportJobDto(UUID id, String status, String format, int rows,
            java.time.OffsetDateTime createdAt) {
    }

    /**
     * A deferred import, handed back the moment it is scheduled and polled through
     * {@code GET /api/import/jobs/{id}} until it finishes. A large scrape walks dozens of pages
     * and inserts thousands of rows, well past what a request can hold open, so it never runs
     * inside one.
     *
     * @param id       identifier to poll; the caller's own, 404 to anyone else
     * @param status   {@code RUNNING}, {@code DONE} or {@code FAILED}
     * @param total    titles read from the source, known once the scrape finishes (0 until then)
     * @param imported titles added so far
     * @param skipped  titles already present, left untouched
     * @param error    a reader-facing message when the import failed, else null
     * @param wished   of the titles imported, how many went to the wishlist rather than the library
     * @param warning  a reader-facing message when a finished import does not hold the whole
     *                 library — a scrape the source stopped answering part-way (#644) — else null
     */
    public record ImportJobDto(UUID id, String status, int total, int imported, int skipped,
            String error, int wished, String warning) {
    }

    /**
     * What deleting the account actually erased.
     *
     * <p>Returned rather than a bare 204 so the confirmation screen can state what has gone,
     * and so an integration test reads the counts from the API instead of trusting it.
     */
    public record AccountDeletionDto(int libraryItems, int wishlistItems, int goals,
            int categories, int seriesFollows) {
    }

    /** What a library reset removed (#382): counters only, the account itself stays. */
    public record LibraryResetDto(int libraryItems, int wishlistItems, int goals, int categories,
            int seriesFollows, int seriesReviews, int authorFollows) {
    }

    // ── Upcoming releases ─────────────────────────────────────────────────────

    /**
     * One announced release of a series the caller has a stake in.
     *
     * <p>Every field describing the date travels with it, because a release date on its own
     * is not a fact a screen can display: {@code region} says which edition it belongs to,
     * {@code datePrecision} how much of it is real, {@code confidence} whether anybody
     * committed to it, and {@code source} where it comes from. A client that shows the date
     * without them shows a precision the data does not have.
     *
     * @param releaseDate   first day of the announced window, {@code null} when the volume
     *                      is known to be coming and not known to be dated
     * @param datePrecision {@code DAY}, {@code MONTH}, {@code QUARTER} or {@code YEAR} —
     *                      {@code null} exactly when {@code releaseDate} is
     * @param region        {@code FR}, {@code JP} or {@code EN}: the market the date applies
     *                      to, never to be dropped when rendering
     * @param source        {@code manual}, {@code catalog}, or the provider it came from
     */
    public record UpcomingReleaseDto(UUID id, UUID seriesId, String seriesTitle, String kind,
            String coverUrl, Integer volumeNumber, String title, LocalDate releaseDate,
            String datePrecision, String region, String publisher, String source,
            String confidence) {
        public static UpcomingReleaseDto of(zelytra.librarius.domain.UpcomingRelease r) {
            Series s = r.series;
            return new UpcomingReleaseDto(r.id, s.id, s.title, s.kind.name(), s.coverUrl,
                    r.volumeNumber, r.title, r.releaseDate,
                    r.datePrecision != null ? r.datePrecision.name() : null,
                    r.region.name(), r.publisher, r.source, r.confidence.name());
        }
    }

    /**
     * {@code POST /api/admin/releases} (#614): a French release date an admin checked, for one
     * volume of a run. The market is France and the date is to the day — that is what makes it
     * worth entering by hand.
     */
    public record CurateReleaseDto(@NotNull UUID seriesId, @NotNull @Min(1) Integer volumeNumber,
            @NotNull LocalDate releaseDate, @Size(max = 255) String publisher,
            @Size(max = 512) String title) {
    }

    /** {@code /api/me/push} (#69): the push categories, each off until switched on. */
    public record PushPrefsDto(@NotNull Boolean releases, @NotNull Boolean wishlist, @NotNull Boolean goal) {
    }

    /** {@code PUT /api/me/push/devices} (#69): the FCM token of one app install. */
    public record PushDeviceDto(@NotBlank @Size(max = 4096) String token,
            @NotNull @Pattern(regexp = "android|ios") String platform) {
    }

    // ── Dashboard layout ──────────────────────────────────────────────────────

    /**
     * One section of the Home dashboard: its code and whether the user hid it.
     *
     * <p>{@code code} is deliberately a plain string rather than a closed enum: the set of
     * sections is meant to grow, and a layout saved before a new one existed must go on
     * working rather than fail to deserialise. An unrecognised code is dropped rather than
     * rejected — see {@link zelytra.librarius.dashboard.DashboardLayoutService}.
     */
    public record DashboardSectionDto(@NotBlank String code, boolean hidden) {
    }

    /**
     * The Home screen's layout: which sections show, and in which order.
     *
     * <p>Always complete on the way out: {@code GET} fills in whatever the user never
     * touched — every section, the first time — so the client never has to know the
     * defaults itself. A {@code PUT} is a full replace, the same convention as
     * {@link ProgressDto}: a section left out of the body is not "leave it as it is", the
     * next {@code GET} adds it back in, visible.
     */
    public record DashboardLayoutDto(@NotNull @Valid java.util.List<DashboardSectionDto> sections) {
    }

    /**
     * A member's report that a shared catalog object carries an error (#192).
     *
     * <p>Write-only input: the caller names what to flag ({@code targetType} + {@code targetId}),
     * why ({@code reason}, a closed picklist), and optionally the specifics ({@code comment}).
     * The reporter is never in the body — it is always {@code CurrentUser.id()}. Reporting an
     * unknown {@code targetId} is a 400, checked by {@code ReportService} since no single
     * foreign key can span the three target tables.
     */
    public record ReportCreateDto(
            @NotNull ReportTargetType targetType,
            @NotNull UUID targetId,
            @NotNull ReportReason reason,
            @Size(max = 2000) String comment) {
    }

    /**
     * The report just created, echoed back to its author on the {@code POST}.
     *
     * <p>This is not a way to read a report back — there is no {@code GET} — it is the created
     * resource returned to the one person who filed it. It carries nothing about anybody else:
     * {@code reporterId} is the caller and therefore left off.
     */
    public record ReportDto(UUID id, ReportTargetType targetType, UUID targetId,
            ReportReason reason, String comment, ReportStatus status,
            java.time.OffsetDateTime createdAt) {
        public static ReportDto of(zelytra.librarius.domain.Report r) {
            return new ReportDto(r.id, r.targetType, r.targetId, r.reason, r.comment, r.status,
                    r.createdAt);
        }
    }

    /**
     * A catalog report as the admins triage it (#621). {@code targetTitle} names what is reported
     * (the work, edition or series, or the title a review is about); {@code targetDetail} adds the
     * authors of a work or the text of a review; {@code seriesId} is set when the target has a
     * screen of its own to open. NULL fields mean the target no longer exists.
     */
    public record AdminReportDto(UUID id, String targetType, UUID targetId, String targetTitle,
            String targetDetail, UUID seriesId, String reason, String comment, String status,
            MemberSummaryDto reporter, java.time.OffsetDateTime createdAt) {
    }

    /** What waits for the admins (#635); {@code total} is the sum of the three. */
    public record AdminPendingDto(long unreadTickets, long pendingEdits, long openReports, long total) {
    }

    public record AdminReportPageDto(java.util.List<AdminReportDto> items, int page, int size, long total) {
    }

    /** {@code OPEN}, {@code UPHELD} or {@code DISMISSED} — 400 otherwise. */
    public record ReportStatusDto(@NotBlank String status) {
    }

    // ── Catalog edits (#618, #619, #620) ─────────────────────────────────────

    /** Where an edition can be bought: the store, recognised from the host, and the page. */
    public record SaleLinkDto(String store, String url) {
        public static SaleLinkDto of(zelytra.librarius.domain.EditionSaleLink link) {
            return new SaleLinkDto(link.store.name(), link.url);
        }
    }

    /** Where a cover just uploaded is served (#198): what a proposal gives as {@code coverUrl}. */
    public record UploadedCoverDto(String url) {
    }

    /**
     * What the edit form starts from: every editable field's current value, in the canonical form
     * a proposal sends back ({@code null} when unset), the sale links of an edition, and whether
     * the caller already has a proposal pending on this record.
     */
    public record CatalogEditFieldsDto(String targetType, UUID targetId,
            java.util.Map<String, String> fields, java.util.List<SaleLinkDto> saleLinks,
            boolean pendingByMe) {
    }

    /**
     * A proposed change. {@code fields} maps a field name to its new value — a blank value
     * clears it; a field left out, or sent with the value it already has, is not part of the
     * proposal. {@code saleLinks}, when present, is the complete new list of store pages of an
     * edition (empty removes them all); absent, the links are left alone.
     */
    public record CatalogEditCreateDto(
            @NotNull zelytra.librarius.domain.CatalogEditTarget targetType,
            @NotNull UUID targetId,
            java.util.Map<String, String> fields,
            @Size(max = 8) java.util.List<@NotBlank @Size(max = 1024) String> saleLinks) {
    }

    /**
     * One field a proposal changes: the value it replaces, the one it proposes, and — for the
     * admin view — the value the record holds now, which differs from {@code before} when
     * somebody changed it since. Sale links travel as their URLs, one per line.
     */
    public record FieldChangeDto(String field, String before, String after, String current) {
    }

    /**
     * A proposal and where it stands. Its author receives it back on the {@code POST} (without
     * the admin-only details being any secret: it is their own proposal).
     */
    public record CatalogEditDto(UUID id, String targetType, UUID targetId, String targetTitle,
            String targetCoverUrl, String status, String verification, String verificationDetail,
            String verificationUrl,
            /** Applied at once on its author's trusted standing (#631). */
            boolean appliedByTrust, MemberSummaryDto submitter, MemberSummaryDto reviewer,
            String reviewNote, java.util.List<FieldChangeDto> changes,
            java.time.OffsetDateTime createdAt, java.time.OffsetDateTime reviewedAt) {
    }

    public record CatalogEditPageDto(java.util.List<CatalogEditDto> items, int page, int size, long total) {
    }

    /** An admin's optional word to the author of a proposal, on approving, rejecting or reverting it. */
    public record CatalogEditDecisionDto(@Size(max = 1000) String note) {
    }

    /**
     * What became of the recipient's proposal ({@code EDIT} notifications). {@code libraryItemId}
     * is the recipient's own copy of the title, when they have one — the screen the bell opens.
     */
    public record NotificationEditDto(UUID id, String status, String targetType, UUID targetId,
            String targetTitle, String note, UUID libraryItemId) {
    }

    // ── Reports (#489, #490) ─────────────────────────────────────────────────

    /**
     * What a member sends from the bug button: a problem, an idea or anything else, and what
     * the app knew at that moment — the screen, its version, the browser, and its recent log.
     */
    public record FeedbackCreateDto(
            @NotNull
            @Pattern(regexp = "BUG|IDEA|OTHER") String kind,
            @NotBlank @Size(max = 5000) String message,
            @Size(max = 1024) String page,
            @Size(max = 64) String appVersion,
            @Size(max = 512) String userAgent,
            @Size(max = 20000) String logs) {
    }

    /** An error the web app did not expect (#490), sent by itself. */
    public record ClientErrorDto(
            @NotBlank @Size(max = 2000) String message,
            @Size(max = 20000) String stack,
            @Size(max = 1024) String page,
            @Size(max = 64) String appVersion,
            @Size(max = 512) String userAgent) {
    }

    public record FeedbackCreatedDto(UUID id) {
    }

    /** A report as the admin list shows it; {@code reporterName} is null once the account is gone. */
    public record FeedbackDto(UUID id, String kind, String source, String message, String page,
            String appVersion, String reporterName, int occurrences, java.time.OffsetDateTime createdAt,
            java.time.OffsetDateTime lastSeenAt, String status, java.time.OffsetDateTime statusChangedAt) {
    }

    /** One report in full, with its logs or stack trace and the browser it came from. */
    public record FeedbackDetailDto(UUID id, String kind, String source, String message, String page,
            String appVersion, String userAgent, String details, String reporterName, int occurrences,
            java.time.OffsetDateTime createdAt, java.time.OffsetDateTime lastSeenAt, String status,
            java.time.OffsetDateTime statusChangedAt) {
    }

    /** An admin's triage of a report (#495): {@code NEW}, {@code SEEN}, {@code HANDLED} or {@code IRRELEVANT}. */
    public record FeedbackStatusDto(@jakarta.validation.constraints.NotNull
            @jakarta.validation.constraints.Pattern(regexp = "NEW|SEEN|HANDLED|IRRELEVANT") String status) {
    }

    public record FeedbackPageDto(java.util.List<FeedbackDto> items, int page, int size, long total) {
    }

    /** The reports as an agent reads them (#518): each in full, logs or stack trace included. */
    public record AgentFeedbackPageDto(java.util.List<FeedbackDetailDto> items, int page, int size, long total) {
    }

    // ── Member profile (#497) ───────────────────────────────────────────────

    /**
     * A member's profile as one caller sees it. The public surface — name, badge, how the two
     * relate, the follow counts — is for any signed-in member; {@code reading} only when
     * {@code VisibilityGate} lets the caller see the member's shared content, null otherwise.
     */
    public record MemberProfileDto(String id, String displayName, boolean trusted, Long avatarVersion,
            java.time.OffsetDateTime memberSince, boolean self, boolean following, boolean followsYou,
            long followers, long followingCount, boolean visible, ProfileReadingDto reading,
            /** While the caller follows the member: whether their activity notifies the caller (#516). */
            Boolean notifyActivity,
            /** Whether the member holds the admin role (#625), shown next to the trusted badge. */
            boolean admin) {
    }

    /** What a member reads, for whoever may see it. A rating shows only when its owner shared it. */
    public record ProfileReadingDto(long read, long reading, long toRead, long abandoned, long wished,
            long pagesRead, long readThisYear, java.util.List<String> topGenres,
            java.util.List<ProfileTitleDto> currentlyReading, java.util.List<ProfileTitleDto> recentlyFinished,
            java.util.List<ProfileTitleDto> reviews) {
    }

    /**
     * A title on a member's profile or shelf: the book, the member's status, and what the list
     * needs of it. {@code rating} only when the member shared it; {@code review} only on the
     * reviews list.
     */
    public record ProfileTitleDto(MemberBookDto book, String status, Double rating, String review,
            LocalDate finishedAt, Integer percent) {
    }

    /** A page of a member's shelf (#514). */
    public record MemberShelfPageDto(java.util.List<ProfileTitleDto> items, int page, int size, long total) {
    }

    /**
     * A book seen on someone else's profile or in the feed (#513), with what opening it needs:
     * {@code myItemId} is the viewer's own copy when they hold the work too (their Detail
     * screen), otherwise the catalog fields let the catalog page show it and offer to add it.
     */
    public record MemberBookDto(UUID editionId, UUID workId, String kind, String title, String authors,
            String coverUrl, String isbn13, String publisher, Integer year, String seriesTitle,
            Integer volumeNumber, String synopsis, String provider, String providerRef, UUID myItemId) {
        public static MemberBookDto of(Edition e, UUID myItemId) {
            Work w = e.work;
            return new MemberBookDto(e.id, w.id, w.kind.name(), w.title, w.authorsText, e.coverUrl, e.isbn13,
                    e.publisher, w.originalYear, w.seriesTitle, w.volumeNumber, w.synopsis,
                    e.provider != null ? e.provider : w.provider,
                    e.providerRef != null ? e.providerRef : w.providerRef, myItemId);
        }
    }

    // ── Social feed (#209, #210) ────────────────────────────────────────────

    /**
     * One thing a followed member did: finished a title, wished one, or shared a review of it
     * ({@code rating} and {@code review} are then the shared ones). {@code reactions} counts each
     * emote; {@code myReaction} is the caller's, null when none.
     */
    /** {@code readingDays}: how long a finished book was read, null without a start date (#569). */
    public record FeedItemDto(UUID id, String type, java.time.OffsetDateTime createdAt, MemberSummaryDto actor,
            MemberBookDto book, Double rating, String review, java.util.Map<String, Long> reactions,
            String myReaction, java.util.List<FeedCommentDto> comments, Integer readingDays) {
    }

    public record FeedCommentDto(UUID id, MemberSummaryDto author, String comment,
            java.time.OffsetDateTime createdAt, boolean mine) {
    }

    public record FeedPageDto(java.util.List<FeedItemDto> items, int page, int size, boolean hasMore) {
    }

    /** A reaction, one of a small fixed set. */
    public record FeedReactionDto(@NotNull @Pattern(regexp = "LOVE|FUNNY|WOW|CLAP|SAD") String emote) {
    }

    public record FeedCommentCreateDto(@NotBlank @Size(max = 2000) String comment) {
    }

    public record FeedCommentCreatedDto(UUID id) {
    }

    // ── Admin: members (#499) ──────────────────────────────────────────────

    /** A member as the admins' list shows them. */
    /**
     * {@code trusted} is the standing in force; {@code trustMode} how it is decided (#625) —
     * {@code AUTO} by the daily evaluation, {@code TRUSTED} / {@code UNTRUSTED} by an admin.
     * {@code admin} mirrors the member's Keycloak role.
     */
    public record AdminUserDto(String id, String username, String displayName, String email,
            java.time.OffsetDateTime createdAt, Long avatarVersion, long libraryItems,
            java.time.OffsetDateTime lastSeenAt, boolean trusted, String trustMode, boolean admin) {
    }

    /** {@code AUTO}, {@code TRUSTED} or {@code UNTRUSTED} (#625) — 400 otherwise. */
    public record TrustModeDto(@NotBlank String mode) {
    }

    public record AdminUserPageDto(java.util.List<AdminUserDto> items, int page, int size, long total) {
    }

    // ── Notifications (#516, #211) ─────────────────────────────────────────

    /**
     * One notification: {@code ACTIVITY} (a followed reader did {@code eventType} on
     * {@code book}), {@code REACTION} ({@code emote}) or {@code COMMENT} ({@code comment}) on the
     * recipient's own event — {@code eventId} is the screen it opens —, or {@code FOLLOW}: the
     * actor started following the recipient (#544), with no event nor book.
     * {@code followingActor} says whether the recipient follows the actor, for "follow back".
     * {@code EDIT}: an admin decided on the recipient's catalog edit proposal (#618), told in
     * {@code edit}.
     */
    public record NotificationDto(UUID id, String type, MemberSummaryDto actor, UUID eventId, String eventType,
            MemberBookDto book, String comment, String emote, java.time.OffsetDateTime createdAt,
            java.time.OffsetDateTime readAt, boolean followingActor,
            /** The announcement a {@code RELEASE} notification is about (#615); {@code null} otherwise. */
            UpcomingReleaseDto release,
            /** What became of the recipient's catalog edit, for an {@code EDIT} notification (#618). */
            NotificationEditDto edit) {
    }

    public record NotificationPageDto(java.util.List<NotificationDto> items, int page, int size, boolean hasMore) {
    }

    public record UnreadCountDto(long count) {
    }

    public record FollowNotifyDto(@NotNull Boolean notifyActivity) {
    }

    // ── Monitoring (#491) ────────────────────────────────────────────────────

    /** One day of the monitoring: the members' reports, the errors recorded, the members active. */
    public record MonitoringDayDto(java.time.LocalDate day, long reports, long errors, long activeUsers) {
    }

    /** Whether a service the API depends on answers, and why not when it does not. */
    public record ServiceStatusDto(String name, boolean up, String detail) {
    }

    /** The monitoring screen: members active right now, the last 30 days (today last), the services. */
    public record MonitoringDto(long activeNow, java.util.List<MonitoringDayDto> days,
            java.util.List<ServiceStatusDto> services) {
    }
}
