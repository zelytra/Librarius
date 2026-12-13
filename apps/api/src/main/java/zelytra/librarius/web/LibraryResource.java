package zelytra.librarius.web;

import io.quarkus.security.Authenticated;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import jakarta.validation.Valid;
import jakarta.ws.rs.BadRequestException;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import zelytra.librarius.catalog.CatalogEntryService;
import zelytra.librarius.domain.Edition;
import zelytra.librarius.domain.Kind;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.LibraryStatus;
import zelytra.librarius.domain.Ownership;
import zelytra.librarius.library.OwnershipService;
import zelytra.librarius.web.ApiDtos.OwnershipDto;
import zelytra.librarius.web.ApiDtos.FormatDto;
import zelytra.librarius.web.ApiDtos.EditionChoiceDto;
import zelytra.librarius.domain.repository.LibraryItemRepository;
import zelytra.librarius.domain.repository.LibraryItemRepository.LibraryFilter;
import zelytra.librarius.domain.repository.LibraryItemRepository.LibrarySort;
import zelytra.librarius.domain.repository.RankCategoryRepository;
import zelytra.librarius.library.EditionService;
import zelytra.librarius.library.ReadingProgressService;
import zelytra.librarius.social.FeedService;
import zelytra.librarius.security.CurrentUser;
import zelytra.librarius.web.ApiDtos.EditionSwitchDto;
import zelytra.librarius.web.ApiDtos.LibraryCreateDto;
import zelytra.librarius.web.ApiDtos.LibraryItemDto;
import zelytra.librarius.web.ApiDtos.LibraryPageDto;
import zelytra.librarius.web.ApiDtos.ProgressDto;
import zelytra.librarius.web.ApiDtos.RankAssignDto;
import zelytra.librarius.web.ApiDtos.CategoriesAssignDto;
import zelytra.librarius.web.ApiDtos.ReviewDto;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** The user's personal collection (owned books and mangas). */
@Path("/api/library")
@Authenticated
@Produces(MediaType.APPLICATION_JSON)
public class LibraryResource {

    /** Bounds of a personal rating, mirrored by {@code ReviewDto}. */
    private static final int MIN_RATING = 1;
    private static final int MAX_RATING = 5;

    @Inject
    zelytra.librarius.library.LibraryRemovalService removal;

    @Inject
    CurrentUser currentUser;

    @Inject
    zelytra.librarius.library.ReaderClock readerClock;

    @Inject
    zelytra.librarius.domain.repository.ReadingProgressRepository progressRepository;

    @Inject
    LibraryItemRepository items;

    @Inject
    CatalogEntryService catalog;

    @Inject
    RankCategoryRepository categories;

    @Inject
    ReadingProgressService progress;

    @Inject
    FeedService feed;

    @Inject
    EditionService editions;

    @Inject
    OwnershipService ownershipService;

    @Inject
    zelytra.librarius.library.LibraryMatchService matches;

    @Inject
    zelytra.librarius.series.SeriesVolumeRefresher seriesVolumes;

    @Inject
    zelytra.librarius.library.LibraryViewService libraryViews;

    /**
     * One page of the collection, filtered and sorted by the database.
     *
     * @param page      zero-based page index, clamped to 0 at the lowest
     * @param size      items per page, clamped to {@value PageRequest#MAX_SIZE}
     * @param sort      {@code added} (default), {@code title}, {@code author},
     *                  {@code genre} or {@code rating}
     * @param kind      {@code BOOK} or {@code MANGA}, no filtering when absent
     * @param status    {@code TO_READ}, {@code READING}, {@code READ} or {@code ABANDONED},
     *                  no filtering when absent — the four are exclusive, so an abandoned
     *                  title is returned by {@code status=ABANDONED} and by nothing else
     * @param rank      code of a rank category ({@code or}, {@code argent}, {@code bronze},
     *                  {@code abandon} or a custom one)
     * @param genre     code of a genre, as {@code /api/genres} returns it
     * @param minRating keeps the titles rated at least that much — 4 is "my favourites"
     * @param q         free text matched against the title, the authors and the series
     * @param standalone only the titles that belong to no series, the one-shots the grouped
     *                  shelf lists beside its series blocks
     * @param ownership {@code OWNED}, {@code BORROWED}, {@code EBOOK}, {@code AUDIOBOOK}, {@code WISHLIST} or
     *                  {@code NOT_OWNED} (#411), no filtering when absent
     * @param format    the format of the reader's copy (#447), no filtering when absent
     * @param view      the view whose manual order {@code sort=manual} follows (#451)
     * @param hideToRead leaves the to-read pile out (#552): a to-read title is returned only
     *                  when the caller has read another volume of its series
     */
    @GET
    public LibraryPageDto list(
            @QueryParam("page") @DefaultValue("0") int page,
            @QueryParam("size") @DefaultValue("" + PageRequest.DEFAULT_SIZE) int size,
            @QueryParam("sort") String sort,
            @QueryParam("kind") Kind kind,
            @QueryParam("status") LibraryStatus status,
            @QueryParam("rank") String rank,
            @QueryParam("genre") String genre,
            @QueryParam("minRating") Integer minRating,
            @QueryParam("q") String q,
            @QueryParam("standalone") @DefaultValue("false") boolean standalone,
            @QueryParam("ownership") Ownership ownership,
            @QueryParam("format") zelytra.librarius.domain.BookFormat format,
            @QueryParam("view") UUID view,
            @QueryParam("hideToRead") @DefaultValue("false") boolean hideToRead) {

        LibrarySort ordering = LibrarySort.parse(sort)
                .orElseThrow(() -> new BadRequestException("Unknown sort: " + sort));
        if (minRating != null && (minRating < MIN_RATING || minRating > MAX_RATING)) {
            throw new BadRequestException("minRating must be between 1 and 5");
        }
        // The manual order is a view's (#451): it needs one, and one of the caller's.
        if (ordering == LibrarySort.MANUAL && libraryViews.find(currentUser.id(), view).isEmpty()) {
            throw new BadRequestException("sort=manual needs one of your views");
        }
        PageRequest window = PageRequest.of(page, size);
        LibraryFilter filter =
                new LibraryFilter(currentUser.id(), kind, status, rank, genre, minRating, q,
                        standalone, ownership, format, hideToRead);

        long total = items.countMatching(filter);
        List<LibraryItemDto> slice =
                items.listMatching(filter, ordering, window.offset(), window.size(), view)
                        .stream().map(LibraryItemDto::of).toList();
        return new LibraryPageDto(slice, window.page(), window.size(), total);
    }

    /**
     * A single owned title. Lets a client deep-link to a detail screen without paging
     * through the whole collection to find the item.
     *
     * <p>An identifier belonging to someone else answers 404 like an unknown one: a 403
     * would confirm that the item exists.
     *
     * @throws NotFoundException when the item does not exist, or is not the caller's
     */
    @GET
    @Path("/{id}")
    public LibraryItemDto get(@PathParam("id") UUID id) {
        return items.findOwned(currentUser.id(), id)
                .map(LibraryItemDto::of)
                .orElseThrow(NotFoundException::new);
    }

    /**
     * Which of these search results the caller already holds (#757): the same ISBN, or the same
     * volume of the same series. Only the results held are answered, each with its index.
     */
    @POST
    @Path("/matches")
    @Consumes(MediaType.APPLICATION_JSON)
    public List<ApiDtos.LibraryMatchDto> matches(@Valid @jakarta.validation.constraints.NotNull ApiDtos.LibraryMatchQueryDto query) {
        return matches.match(currentUser.id(), query.items());
    }

    /** Adds a title; the 201 carries the created item, which the web app opens next (#594). */
    @POST
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    @org.eclipse.microprofile.openapi.annotations.responses.APIResponse(responseCode = "201",
            content = @org.eclipse.microprofile.openapi.annotations.media.Content(
                    mediaType = MediaType.APPLICATION_JSON,
                    schema = @org.eclipse.microprofile.openapi.annotations.media.Schema(implementation = LibraryItemDto.class)))
    public Response add(@Valid LibraryCreateDto dto) {
        currentUser.require();
        Edition edition = catalog.createManualEdition(dto.book());

        LibraryItem item = new LibraryItem();
        item.userId = currentUser.id();
        item.edition = edition;
        item.status = dto.status() != null ? dto.status() : LibraryStatus.TO_READ;
        item.rating = dto.rating();
        item.acquiredAt = dto.acquiredAt();
        item.format = dto.format();
        items.persist(item);
        ownershipService.apply(item, dto.ownership());
        // A run this title opens learns its length once the add commits (#429).
        if (edition.work.series != null && edition.work.series.totalVolumes == null) {
            seriesVolumes.refreshAfterCommit(edition.work.series.id);
        }
        // Added straight as read: read now, as far as anyone can tell. Without a finished
        // reading the title counted in no year, no goal and no monthly statistic.
        if (item.status == LibraryStatus.READ) {
            zelytra.librarius.domain.ReadingProgress progress = new zelytra.librarius.domain.ReadingProgress();
            progress.libraryItem = item;
            progress.percent = 100;
            progress.currentPage = item.effectivePageCount();
            progress.finishedAt = readerClock.today(item.userId);
            progressRepository.persist(progress);
            item.progress = progress;
            feed.record(item.userId, FeedService.Type.FINISHED_READING, edition.id);
        }
        // Added as being read: started today (#392), so the reading has a start to count from.
        if (item.status == LibraryStatus.READING) {
            zelytra.librarius.domain.ReadingProgress progress = new zelytra.librarius.domain.ReadingProgress();
            progress.libraryItem = item;
            progress.startedAt = readerClock.today(item.userId);
            progressRepository.persist(progress);
            item.progress = progress;
        }

        return Response.status(Response.Status.CREATED).entity(LibraryItemDto.of(item)).build();
    }

    /**
     * Whether the reader has the book, and in what form (#411). {@code WISHLIST} puts the
     * edition on the wishlist as well; any other value takes it off.
     */
    @PUT
    @Path("/{id}/ownership")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setOwnership(@PathParam("id") UUID id, @Valid OwnershipDto dto) {
        LibraryItem item = items.findOwned(currentUser.id(), id).orElse(null);
        if (item == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        ownershipService.apply(item, dto.ownership());
        return Response.ok(LibraryItemDto.of(item)).build();
    }

    /**
     * Files the title under another kind for this reader (#454): its copy moves to an edition
     * of a work of that kind, keeping everything the reader set.
     */
    @PUT
    @Path("/{id}/kind")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setKind(@PathParam("id") UUID id, @Valid zelytra.librarius.web.ApiDtos.KindDto dto) {
        return editions.moveToKind(currentUser.id(), id, dto.kind())
                .map(item -> Response.ok(LibraryItemDto.of(item)).build())
                .orElse(Response.status(Response.Status.NOT_FOUND).build());
    }

    /** The format of the reader's copy (#447). Null clears it. */
    @PUT
    @Path("/{id}/format")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setFormat(@PathParam("id") UUID id, FormatDto dto) {
        LibraryItem item = items.findOwned(currentUser.id(), id).orElse(null);
        if (item == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        item.format = dto != null ? dto.format() : null;
        return Response.ok(LibraryItemDto.of(item)).build();
    }

    /** The language the reader read their copy in (#566). Null clears it; a malformed code is a 400. */
    @PUT
    @Path("/{id}/language")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setLanguage(@PathParam("id") UUID id, @Valid zelytra.librarius.web.ApiDtos.LanguageDto dto) {
        LibraryItem item = items.findOwned(currentUser.id(), id).orElse(null);
        if (item == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        item.language = dto != null ? dto.language() : null;
        return Response.ok(LibraryItemDto.of(item)).build();
    }

    /**
     * Moves the title onto an edition that is not a row yet (#445) — a provider's printing, or
     * one the reader describes — created under the title's own work.
     */
    @POST
    @Path("/{id}/edition")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response chooseEdition(@PathParam("id") UUID id, @Valid EditionChoiceDto dto) {
        EditionService.SwitchOutcome outcome = editions.chooseNewEdition(currentUser.id(), id, dto);
        if (outcome.ok()) {
            return Response.ok(LibraryItemDto.of(outcome.item())).build();
        }
        return switch (outcome.refusal()) {
            case UNKNOWN_ITEM -> Response.status(Response.Status.NOT_FOUND).build();
            case NOT_AN_EDITION_OF_THIS_WORK -> error(Response.Status.BAD_REQUEST,
                    "Cette édition n'appartient pas à la même œuvre.");
            case ALREADY_OWNED -> error(Response.Status.CONFLICT,
                    "Cette édition est déjà dans ta collection.");
        };
    }

    /**
     * Files an owned title under a category. A built-in shelf is its rank, replacing the one it
     * had; one of the reader's own is added to its categories, the rank untouched (#646) — the
     * meaning this route always had for clients that predate {@link #setCategories}. A null
     * categoryId clears the rank only.
     */
    @PUT
    @Path("/{id}/rank")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setRank(@PathParam("id") UUID id, RankAssignDto dto) {
        LibraryItem item = items.findOwned(currentUser.id(), id).orElse(null);
        if (item == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        if (dto == null || dto.categoryId() == null) {
            item.rankCategory = null;
        } else {
            var cat = categories.findForUser(currentUser.id(), dto.categoryId()).orElse(null);
            if (cat == null) {
                return Response.status(Response.Status.BAD_REQUEST).build();
            }
            if (cat.builtin) {
                item.rankCategory = cat;
            } else {
                item.categories.add(cat);
            }
        }
        return Response.ok(LibraryItemDto.of(item)).build();
    }

    /**
     * Files an owned title under the reader's own categories, as many as they like, replacing
     * those it had (#646): "Or + Polar" is the rank Or and the category Polar. A built-in, or a
     * category of someone else's, is a 400.
     */
    @PUT
    @Path("/{id}/categories")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setCategories(@PathParam("id") UUID id, @Valid CategoriesAssignDto dto) {
        LibraryItem item = items.findOwned(currentUser.id(), id).orElse(null);
        if (item == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        var chosen = new java.util.LinkedHashSet<zelytra.librarius.domain.RankCategory>();
        for (UUID categoryId : dto.categoryIds()) {
            var cat = categories.findForUser(currentUser.id(), categoryId).orElse(null);
            if (cat == null || cat.builtin) {
                return Response.status(Response.Status.BAD_REQUEST).build();
            }
            chosen.add(cat);
        }
        item.categories.clear();
        item.categories.addAll(chosen);
        return Response.ok(LibraryItemDto.of(item)).build();
    }

    /**
     * Updates the reading progress (and the status) of a title.
     *
     * <p>The transition rules and the page / percentage conversion belong to
     * {@link ReadingProgressService}; the resource only resolves the item, which is where
     * the ownership check lives.
     */
    @PUT
    @Path("/{id}/progress")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setProgress(@PathParam("id") UUID id, @Valid ProgressDto dto) {
        LibraryItem item = items.findOwned(currentUser.id(), id).orElse(null);
        if (item == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        if (dto != null) {
            refuseImpossibleDates(item.userId, dto);
        }
        LibraryStatus before = item.status;
        // An empty body clears the progress, the same way a null field does.
        progress.apply(item, dto != null ? dto : new ProgressDto(null, null, null, null, null));
        // Finishing a title is news for the feed (#209) — here, not in the service, which the
        // bulk edit also goes through.
        if (before != LibraryStatus.READ && item.status == LibraryStatus.READ) {
            feed.record(item.userId, FeedService.Type.FINISHED_READING, item.edition.id);
        }
        return Response.noContent().build();
    }

    /**
     * The dates a reader types are theirs to choose, within what can have happened (#808): not
     * after their today, and a finish not before the start — either would count a reading in a
     * year, a month or a goal it never belonged to. The payload replaces both dates, so the
     * pair it carries is the pair that would be stored.
     */
    private void refuseImpossibleDates(String userId, ProgressDto dto) {
        LocalDate today = readerClock.today(userId);
        if (dto.startedAt() != null && dto.startedAt().isAfter(today)) {
            throw new BadRequestException("startedAt is after today");
        }
        if (dto.finishedAt() != null && dto.finishedAt().isAfter(today)) {
            throw new BadRequestException("finishedAt is after today");
        }
        if (dto.startedAt() != null && dto.finishedAt() != null && dto.finishedAt().isBefore(dto.startedAt())) {
            throw new BadRequestException("finishedAt is before startedAt");
        }
    }

    /**
     * Records what the user thought of a title: a rating out of five and free-text notes.
     *
     * <p>Both are private. They sit on the caller's own item, so they are returned to
     * nobody else and are never folded into a shared score — an identifier belonging to
     * someone else answers 404, exactly like an unknown one.
     */
    @PUT
    @Path("/{id}/review")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setReview(@PathParam("id") UUID id, @Valid ReviewDto dto) {
        LibraryItem item = items.findOwned(currentUser.id(), id).orElse(null);
        if (item == null) {
            return Response.status(Response.Status.NOT_FOUND).build();
        }
        ReviewDto update = dto != null ? dto : new ReviewDto(null, null);
        item.rating = update.rating();
        item.review = blankToNull(update.review());
        // Absent leaves the reader's choice as it was: a client that predates sharing never
        // turns a shared review private, or the reverse.
        boolean wasShared = item.reviewShared;
        if (update.shared() != null) {
            item.reviewShared = update.shared();
        }
        // A review becoming shared is news for the feed (#209); editing one already shared is not.
        if (!wasShared && item.reviewShared && (item.rating != null || item.review != null)) {
            feed.record(item.userId, FeedService.Type.REVIEW_SHARED, item.edition.id);
        }
        return Response.ok(LibraryItemDto.of(item)).build();
    }

    /** An empty text area means "no review", not a row holding an empty string. */
    private static String blankToNull(String text) {
        return text == null || text.isBlank() ? null : text.trim();
    }

    /**
     * Points the item at another edition of the same work — "this is the edition I own".
     *
     * <p>Only the materialisation changes: what the row records about the reader is left
     * alone, and the reading position follows the rules of {@link EditionService}. Owning
     * the same edition twice is what {@code UNIQUE(user_id, edition_id)} forbids, so a
     * switch onto an edition already in the collection is refused with a {@code 409} and a
     * message rather than with a constraint violation.
     */
    @PUT
    @Path("/{id}/edition")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public Response setEdition(@PathParam("id") UUID id, @Valid EditionSwitchDto dto) {
        EditionService.SwitchOutcome outcome =
                editions.switchEdition(currentUser.id(), id, dto != null ? dto.editionId() : null);
        if (outcome.ok()) {
            return Response.ok(LibraryItemDto.of(outcome.item())).build();
        }
        return switch (outcome.refusal()) {
            case UNKNOWN_ITEM -> Response.status(Response.Status.NOT_FOUND).build();
            case NOT_AN_EDITION_OF_THIS_WORK -> error(Response.Status.BAD_REQUEST,
                    "Cette édition n'appartient pas à la même œuvre.");
            case ALREADY_OWNED -> error(Response.Status.CONFLICT,
                    "Cette édition est déjà dans ta collection.");
        };
    }

    /**
     * A refusal that says why, in the shape {@code ImportExceptionMapper} already uses.
     * French like the import errors, the interface being French — though the PWA renders its
     * own copy from the status code, so this is what a second client, or a log, reads.
     */
    private static Response error(Response.Status status, String message) {
        return Response.status(status).entity(Map.of("message", message)).build();
    }

    @DELETE
    @Path("/{id}")
    @Transactional
    public Response delete(@PathParam("id") UUID id) {
        boolean removed = removal.remove(currentUser.id(), id);
        return removed ? Response.noContent().build() : Response.status(Response.Status.NOT_FOUND).build();
    }

    /**
     * Applies one action to several titles at once (#457): a reading status, an ownership, a
     * format, a kind (#508), a category, a rating, or removal. Only the caller's titles are touched — an
     * identifier of someone else's is skipped like an unknown one — and a category must be
     * one of theirs (400 otherwise).
     */
    @POST
    @Path("/bulk")
    @Consumes(MediaType.APPLICATION_JSON)
    @Transactional
    public ApiDtos.BulkResultDto bulk(@Valid ApiDtos.BulkUpdateDto dto) {
        String userId = currentUser.id();
        zelytra.librarius.domain.RankCategory category = null;
        if (dto.categoryId() != null) {
            category = categories.findForUser(userId, dto.categoryId())
                    .orElseThrow(() -> new BadRequestException("Unknown category"));
        }
        java.util.Set<UUID> targets = new java.util.LinkedHashSet<>(dto.ids() != null ? dto.ids() : List.of());
        for (UUID seriesId : dto.seriesIds() != null ? dto.seriesIds() : List.<UUID>of()) {
            items.listBySeries(userId, seriesId).forEach(item -> targets.add(item.id));
        }
        if (targets.isEmpty() && (dto.ids() == null || dto.ids().isEmpty())
                && (dto.seriesIds() == null || dto.seriesIds().isEmpty())) {
            throw new BadRequestException("Nothing selected");
        }
        int updated = 0;
        for (UUID id : targets) {
            if (Boolean.TRUE.equals(dto.remove())) {
                if (removal.remove(userId, id)) {
                    updated++;
                }
                continue;
            }
            LibraryItem item = dto.kind() != null
                    ? editions.moveToKind(userId, id, dto.kind()).orElse(null)
                    : items.findOwned(userId, id).orElse(null);
            if (item == null) {
                continue;
            }
            if (dto.status() != null && dto.status() != item.status) {
                var p = item.progress;
                progress.apply(item, new ProgressDto(p != null ? p.currentPage : null, p != null ? p.percent : null,
                        dto.status(), p != null ? p.startedAt : null, p != null ? p.finishedAt : null));
            }
            if (dto.ownership() != null) {
                ownershipService.apply(item, dto.ownership());
            }
            if (dto.format() != null) {
                item.format = dto.format();
            }
            if (category != null && category.builtin) {
                item.rankCategory = category;
            } else if (category != null) {
                // One of the reader's own: added beside the rank and the others (#646).
                item.categories.add(category);
            } else if (Boolean.TRUE.equals(dto.clearCategory())) {
                item.rankCategory = null;
                item.categories.clear();
            }
            if (dto.rating() != null) {
                item.rating = dto.rating();
            } else if (Boolean.TRUE.equals(dto.clearRating())) {
                item.rating = null;
            }
            updated++;
        }
        return new ApiDtos.BulkResultDto(updated);
    }
}
