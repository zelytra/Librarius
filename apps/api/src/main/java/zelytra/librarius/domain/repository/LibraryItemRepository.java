package zelytra.librarius.domain.repository;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.persistence.TypedQuery;
import zelytra.librarius.domain.Kind;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.LibraryStatus;
import zelytra.librarius.genre.GenreNormalizer;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;
import java.util.stream.Collectors;

@ApplicationScoped
public class LibraryItemRepository implements PanacheRepositoryBase<LibraryItem, UUID> {

    public List<LibraryItem> listByUser(String userId) {
        return list("userId = ?1 order by createdAt desc", userId);
    }

    /** Scoping-safe lookup: returns the item only if it belongs to the user. */
    public Optional<LibraryItem> findOwned(String userId, UUID id) {
        return find("id = ?1 and userId = ?2", id, userId).firstResultOptional();
    }

    /**
     * How many of the user's titles carry a given reading status. The volume half of the trust
     * criteria (#180) reads it at {@code READ}: how much this account has actually finished.
     */
    public long countByStatus(String userId, LibraryStatus status) {
        return count("userId = ?1 and status = ?2", userId, status);
    }

    public boolean deleteOwned(String userId, UUID id) {
        return delete("id = ?1 and userId = ?2", id, userId) > 0;
    }

    /**
     * Whether the user owns any edition of a work — the stake that makes the shared catalog
     * row visible to them.
     *
     * <p>Same rule as the series: a work is shared data, but nothing here is a catalog
     * browser. A work the caller collects nothing of answers 404 like an unknown one, so
     * that an identifier cannot be used to probe what other people own.
     */
    public boolean ownsWork(String userId, UUID workId) {
        return count("userId = ?1 and edition.work.id = ?2", userId, workId) > 0;
    }

    /**
     * Editions of a work already in the user's collection.
     *
     * <p>What {@code UNIQUE(user_id, edition_id)} forbids taking twice: the section listing
     * the editions marks them, rather than offering a switch the database would refuse.
     */
    public Set<UUID> ownedEditionIds(String userId, UUID workId) {
        return new LinkedHashSet<>(getEntityManager()
                .createQuery("""
                        select li.edition.id from LibraryItem li
                        where li.userId = :userId
                          and li.edition.work.id = :workId
                        """, UUID.class)
                .setParameter("userId", userId)
                .setParameter("workId", workId)
                .getResultList());
    }

    /** The user's item on a given edition, if they own it. */
    public Optional<LibraryItem> findByEdition(String userId, UUID editionId) {
        return find("userId = ?1 and edition.id = ?2", userId, editionId).firstResultOptional();
    }

    /**
     * The user's item for each of these works, keyed by work identifier — what an author's
     * bibliography (shared catalog data) links out to when the caller happens to own the
     * title. A work owned in several editions keeps whichever item the query returns first;
     * any one of them opens the same work on Detail.
     */
    public Map<UUID, UUID> itemIdsByWork(String userId, Collection<UUID> workIds) {
        if (workIds.isEmpty()) {
            return Map.of();
        }
        Map<UUID, UUID> items = new LinkedHashMap<>();
        getEntityManager()
                .createQuery("""
                        select li.edition.work.id, li.id from LibraryItem li
                        where li.userId = :userId
                          and li.edition.work.id in :workIds
                        """, Object[].class)
                .setParameter("userId", userId)
                .setParameter("workIds", workIds)
                .getResultList()
                .forEach(row -> items.putIfAbsent((UUID) row[0], (UUID) row[1]));
        return items;
    }

    /**
     * The whole collection of one user, edition and work fetched along the way, ordered by
     * title.
     *
     * <p>Feeds the export, which is the one place that legitimately reads a collection in
     * full. The ordering is by title rather than by date added — an export carries no
     * {@code created_at}, so ordering on it would make the same account serialise
     * differently after a round trip, and there would be nothing to compare.
     *
     * <p>It carries on into the ISBN and the publisher because a work can be owned in
     * several editions (#152): stopping at the title would leave two rows tied, and a tie
     * broken on a generated identifier does not survive a restore — the round trip would
     * then fail on the order rather than on the content.
     */
    public List<LibraryItem> listForExport(String userId) {
        return getEntityManager()
                .createQuery("""
                        select li from LibraryItem li
                          join fetch li.edition e
                          join fetch e.work w
                          left join fetch li.rankCategory rc
                          left join fetch li.progress p
                        where li.userId = :userId
                        order by lower(w.title) asc, w.volumeNumber asc nulls first,
                                 coalesce(e.isbn13, '') asc, lower(coalesce(e.publisher, '')) asc,
                                 li.id asc
                        """, LibraryItem.class)
                .setParameter("userId", userId)
                .getResultList();
    }

    /**
     * Series the user owns at least one volume of. Half of the stake that makes an upcoming
     * release theirs — the other halves being their wishlist and their follows.
     */
    public Set<UUID> seriesIdsOwned(String userId) {
        return new LinkedHashSet<>(getEntityManager()
                .createQuery("""
                        select distinct w.series.id from LibraryItem li
                          join li.edition e
                          join e.work w
                        where li.userId = :userId
                          and w.series is not null
                        """, UUID.class)
                .setParameter("userId", userId)
                .getResultList());
    }

    /**
     * One volume of a series present in the user's collection.
     *
     * @param volumeNumber never {@code null} — a volume carrying no number cannot be matched
     *                     against an announcement
     */
    public record OwnedVolume(UUID seriesId, Integer volumeNumber) {
    }

    /**
     * The numbered volumes the user already owns, per series.
     *
     * <p>What keeps an announcement for tome 12 out of the list of somebody who bought it
     * on release day: "what is coming" means what is coming <em>for them</em>.
     */
    public Set<OwnedVolume> ownedVolumes(String userId) {
        return getEntityManager()
                .createQuery("""
                        select distinct w.series.id, w.volumeNumber from LibraryItem li
                          join li.edition e
                          join e.work w
                        where li.userId = :userId
                          and w.series is not null
                          and w.volumeNumber is not null
                        """, Object[].class)
                .setParameter("userId", userId)
                .getResultList()
                .stream()
                .map(row -> new OwnedVolume((UUID) row[0], (Integer) row[1]))
                .collect(Collectors.toCollection(LinkedHashSet::new));
    }

    /** The user's titles printed under one of these ISBN-13s (#757). */
    public List<LibraryItem> listByIsbns(String userId, Collection<String> isbns) {
        if (isbns.isEmpty()) {
            return List.of();
        }
        return list("userId = ?1 and edition.isbn13 in ?2 order by createdAt", userId, isbns);
    }

    /** A numbered volume of the user's, as {@link #heldVolumes} finds it. */
    public record HeldVolume(UUID itemId, LibraryStatus status, String ownership, int volumeNumber) {
    }

    /**
     * The user's numbered volumes of a series of this kind, the series title compared through the
     * database's accent-, case- and punctuation-blind fold (#757): « One Piece » finds the volumes
     * filed under « One piece » or « One-Piece » too, every spelling of the run included.
     */
    public List<HeldVolume> heldVolumes(String userId, Kind kind, String seriesTitle) {
        @SuppressWarnings("unchecked")
        List<Object[]> rows = getEntityManager().createNativeQuery("""
                        select li.id, li.status, li.ownership, w.volume_number from library_item li
                          join edition e on e.id = li.edition_id
                          join work w on w.id = e.work_id
                          join series s on s.id = w.series_id
                        where li.user_id = :userId and w.kind = :kind and w.volume_number is not null
                          and genre_code(s.title) = genre_code(:title)
                        order by li.created_at, li.id
                        """)
                .setParameter("userId", userId)
                .setParameter("kind", kind.name())
                .setParameter("title", seriesTitle.trim())
                .getResultList();
        return rows.stream()
                .map(row -> new HeldVolume((UUID) row[0], LibraryStatus.valueOf((String) row[1]),
                        (String) row[2], ((Number) row[3]).intValue()))
                .toList();
    }

    /** A title of the user's, as {@link #heldTitles} finds it, by its folded title. */
    public record HeldTitle(String code, UUID itemId, LibraryStatus status, String ownership) {
    }

    /**
     * The user's titles of this kind whose folded title is one of {@code codes} — the
     * accent-, case- and punctuation-blind {@code genre_code} fold of {@link #heldVolumes},
     * computed by {@link zelytra.librarius.genre.GenreNormalizer#code} (#816): another printing
     * of a standalone book, or one held without an ISBN, is still the same book. One query for
     * a whole page of results, oldest copy first.
     */
    public List<HeldTitle> heldTitles(String userId, Kind kind, Collection<String> codes) {
        if (codes.isEmpty()) {
            return List.of();
        }
        @SuppressWarnings("unchecked")
        List<Object[]> rows = getEntityManager().createNativeQuery("""
                        select genre_code(w.title), li.id, li.status, li.ownership from library_item li
                          join edition e on e.id = li.edition_id
                          join work w on w.id = e.work_id
                        where li.user_id = :userId and w.kind = :kind and genre_code(w.title) in (:codes)
                        order by li.created_at, li.id
                        """)
                .setParameter("userId", userId)
                .setParameter("kind", kind.name())
                .setParameter("codes", codes)
                .getResultList();
        return rows.stream()
                .map(row -> new HeldTitle((String) row[0], (UUID) row[1], LibraryStatus.valueOf((String) row[2]),
                        (String) row[3]))
                .toList();
    }

    /**
     * Unfiles every title the user had put in a category, and returns how many were
     * concerned. Deleting a category must cost the user their ranking, never their books.
     *
     * <p>The foreign key is {@code ON DELETE SET NULL} and would do the same on its own; the
     * statement is here so the intent is readable from the code that deletes the category,
     * and so the outcome does not depend on a DDL clause nobody reads.
     */
    public long clearRank(String userId, UUID categoryId) {
        long ranked = update("set rankCategory = null where rankCategory.id = ?1 and userId = ?2",
                categoryId, userId);
        // Its titles leave it too (#646); `library_item_category` cascades the same way.
        int filed = getEntityManager().createNativeQuery("""
                        delete from library_item_category lic using library_item li
                        where lic.library_item_id = li.id and lic.category_id = :category and li.user_id = :userId
                        """)
                .setParameter("category", categoryId)
                .setParameter("userId", userId)
                .executeUpdate();
        return ranked + filed;
    }

    /**
     * The user's items belonging to a given series, edition and work fetched along the way:
     * the series screen needs the volume number and the title of every one of them.
     */
    public List<LibraryItem> listBySeries(String userId, UUID seriesId) {
        return getEntityManager()
                .createQuery("""
                        select li from LibraryItem li
                          join fetch li.edition e
                          join fetch e.work w
                          left join fetch li.progress
                        where li.userId = :userId
                          and w.series.id = :seriesId
                        order by w.volumeNumber asc nulls last, li.id asc
                        """, LibraryItem.class)
                .setParameter("userId", userId)
                .setParameter("seriesId", seriesId)
                .getResultList();
    }

    // ── Paged browsing ────────────────────────────────────────────────────────
    // The collection is filtered, sorted and sliced by the database. A 5000-title
    // library must cost the same to display as a 50-title one, and the front end
    // must never have to download the whole thing to show a shelf.

    /**
     * Everything that narrows the collection down, all fields optional but the user.
     *
     * @param userId    owner of the items, the only mandatory criterion
     * @param kind      restrict to books or to mangas
     * @param status    restrict to a reading status
     * @param rank      code of the rank category the item is filed under
     * @param genre     code of a genre the work carries, as {@code /api/genres} returns it
     * @param minRating keep only the titles rated at least that much — the "my favourites"
     *                  shelf is this filter at 4. Unrated titles never match
     * @param search    free text matched against the title, the authors and the series
     * @param standalone keep only the titles that belong to no series — the one-shots the
     *                  grouped shelf lists beside its series blocks
     * @param hideToRead leave the to-read pile out (#552): a to-read title, unless the reader
     *                  has read another volume of its series
     */
    public record LibraryFilter(String userId, Kind kind, LibraryStatus status, String rank,
            String genre, Integer minRating, String search, boolean standalone,
            zelytra.librarius.domain.Ownership ownership, zelytra.librarius.domain.BookFormat format,
            boolean hideToRead) {

        public LibraryFilter(String userId, Kind kind, LibraryStatus status, String rank,
                String genre, Integer minRating, String search, boolean standalone,
                zelytra.librarius.domain.Ownership ownership, zelytra.librarius.domain.BookFormat format) {
            this(userId, kind, status, rank, genre, minRating, search, standalone, ownership, format, false);
        }

        public LibraryFilter(String userId, Kind kind, LibraryStatus status, String rank,
                String genre, Integer minRating, String search, boolean standalone,
                zelytra.librarius.domain.Ownership ownership) {
            this(userId, kind, status, rank, genre, minRating, search, standalone, ownership, null);
        }

        public LibraryFilter(String userId, Kind kind, LibraryStatus status, String rank,
                String genre, Integer minRating, String search, boolean standalone) {
            this(userId, kind, status, rank, genre, minRating, search, standalone, null, null);
        }

        public LibraryFilter(String userId, Kind kind, LibraryStatus status, String rank,
                String genre, Integer minRating, String search) {
            this(userId, kind, status, rank, genre, minRating, search, false, null, null);
        }
    }

    /**
     * The last thing that happened to an item, as a date: finished, started, or put on the
     * shelf — the day the source says it was added, an import's own date only when it says
     * none (otherwise a whole imported library would share the day it was imported).
     * Needs {@code li} and its progress joined as {@code p}.
     */
    public static final String ACTIVITY =
            "greatest(p.finishedAt, p.startedAt, coalesce(li.acquiredAt, cast(li.createdAt as LocalDate)))";

    /** Orderings offered on the collection, exposed as the {@code sort} query parameter. */
    public enum LibrarySort {
        /** Most recent activity first — read, started or added — the default. */
        RECENT(ACTIVITY + " desc nulls last, li.createdAt desc, li.id desc"),
        /** Most recently added first. */
        ADDED("li.createdAt desc, li.id desc"),
        TITLE("lower(w.title) asc, li.id asc"),
        AUTHOR("lower(w.authorsText) asc nulls last, lower(w.title) asc, li.id asc"),
        // A work carries several genres: it files under the first of them alphabetically,
        // the free text only when it has no normalised genre (#387 — imported works often
        // have genres and no text, and all sorted as one blank block). Unknown genres last.
        GENRE("coalesce((select min(lower(g.label)) from Work gw join gw.genres g where gw = w),"
                + " lower(w.genresText)) asc nulls last, lower(w.title) asc, li.id asc"),
        /**
         * Best rated first. Unrated titles come last rather than first: they are the ones
         * the user has not judged, not the ones they judged worst.
         */
        RATING("li.rating desc nulls last, lower(w.title) asc, li.id asc"),
        /**
         * The order the reader dragged a view's entries into (#451), bound to a {@code :view}
         * parameter; a title they never placed follows, by latest activity.
         */
        MANUAL("(select min(ve.position) from LibraryViewEntry ve where ve.viewId = :view and ve.itemId = li.id)"
                + " asc nulls last, " + ACTIVITY + " desc nulls last, li.createdAt desc, li.id desc");

        private final String clause;

        LibrarySort(String clause) {
            this.clause = clause;
        }

        /**
         * Resolves the lower-case value sent by the client. Every ordering ends on the
         * identifier so that two rows sharing a title never swap places between pages.
         *
         * @return the matching ordering, or empty when the value is not one of ours
         */
        public static Optional<LibrarySort> parse(String value) {
            if (value == null || value.isBlank()) {
                return Optional.of(RECENT);
            }
            return Arrays.stream(values())
                    .filter(s -> s.name().equalsIgnoreCase(value.trim()))
                    .findFirst();
        }
    }

    /** Number of items matching the filter, for the {@code total} of the envelope. */
    public long countMatching(LibraryFilter filter) {
        Map<String, Object> params = new LinkedHashMap<>();
        String where = whereClause(filter, params);
        TypedQuery<Long> query = getEntityManager().createQuery(
                "select count(li) from LibraryItem li join li.edition e join e.work w"
                        + " left join li.rankCategory rc where " + where,
                Long.class);
        params.forEach(query::setParameter);
        return query.getSingleResult();
    }

    /**
     * One page of the filtered collection, edition and work fetched along the way so that
     * rendering a page costs a single query whatever its size.
     */
    public List<LibraryItem> listMatching(LibraryFilter filter, LibrarySort sort, int offset,
            int limit) {
        return listMatching(filter, sort, offset, limit, null);
    }

    /** The same page, in the manual order of {@code view} when {@code sort} is {@link LibrarySort#MANUAL}. */
    public List<LibraryItem> listMatching(LibraryFilter filter, LibrarySort sort, int offset,
            int limit, UUID view) {
        Map<String, Object> params = new LinkedHashMap<>();
        if (sort == LibrarySort.MANUAL) {
            params.put("view", view);
        }
        String where = whereClause(filter, params);
        TypedQuery<LibraryItem> query = getEntityManager().createQuery(
                "select li from LibraryItem li join fetch li.edition e join fetch e.work w"
                        + " left join fetch li.rankCategory rc"
                        // Fetched, not lazily read one row at a time: every card on the
                        // home carousel shows where the reader is, so a page of the
                        // collection would otherwise cost one extra select per title.
                        + " left join fetch li.progress p where " + where
                        + " order by " + sort.clause,
                LibraryItem.class);
        params.forEach(query::setParameter);
        return query.setFirstResult(offset).setMaxResults(limit).getResultList();
    }

    /**
     * Builds the shared {@code where} of the count and of the page, collecting the bound
     * parameters on the way so the two queries always agree on the criteria.
     */
    private static String whereClause(LibraryFilter filter, Map<String, Object> params) {
        List<String> clauses = new ArrayList<>();
        clauses.add("li.userId = :userId");
        params.put("userId", filter.userId());

        if (filter.kind() != null) {
            clauses.add("w.kind = :kind");
            params.put("kind", filter.kind());
        }
        if (filter.status() != null) {
            clauses.add("li.status = :status");
            params.put("status", filter.status());
        }
        if (filter.standalone()) {
            clauses.add("w.series is null");
        }
        if (filter.hideToRead()) {
            // A run the reader has started reading stays whole on the shelf; only a pile
            // nothing of which has been read yet is left to the to-read screen.
            clauses.add("not (li.status = :pileStatus and (w.series is null or not exists ("
                    + "select 1 from LibraryItem rli join rli.edition red join red.work rwk"
                    + " where rli.userId = :userId and rwk.series = w.series and rli.status = :readStatus)))");
            params.put("pileStatus", LibraryStatus.TO_READ);
            params.put("readStatus", LibraryStatus.READ);
        }
        if (filter.ownership() != null) {
            clauses.add("li.ownership = :ownership");
            params.put("ownership", filter.ownership());
        }
        if (filter.format() != null) {
            clauses.add("li.format = :format");
            params.put("format", filter.format());
        }
        if (filter.rank() != null && !filter.rank().isBlank()) {
            // The rank, or any of the reader's categories the title is filed under (#646).
            clauses.add("(rc.code = :rank or :rank in (select c.code from li.categories c))");
            params.put("rank", filter.rank().trim());
        }
        if (filter.genre() != null && !filter.genre().isBlank()) {
            // A subquery rather than a join: joining the genres would repeat an item once
            // per genre it carries, and a page would then hold fewer items than its size.
            clauses.add("exists (select 1 from Work gw join gw.genres g"
                    + " where gw.id = w.id and g.code = :genre)");
            // The client normally passes a code back; folding whatever it sent makes
            // `genre=Science Fiction` behave like `genre=science-fiction` rather than
            // silently matching nothing. A wording that folds to nothing stays unmatchable.
            String code = GenreNormalizer.code(filter.genre());
            params.put("genre", code != null ? code : filter.genre().trim());
        }
        if (filter.minRating() != null) {
            clauses.add("li.rating >= :minRating");
            params.put("minRating", filter.minRating());
        }
        if (filter.search() != null && !filter.search().isBlank()) {
            clauses.add("""
                    (lower(w.title) like :search escape '!'
                     or lower(coalesce(w.authorsText, '')) like :search escape '!'
                     or lower(coalesce(w.seriesTitle, '')) like :search escape '!')""");
            params.put("search", likePattern(filter.search()));
        }
        return String.join(" and ", clauses);
    }

    /**
     * Turns a search term into a {@code like} pattern. The wildcards of the user are
     * escaped: typing {@code 100%} must look for that string, not for anything.
     */
    static String likePattern(String search) {
        String escaped = search.trim().toLowerCase(Locale.ROOT)
                .replace("!", "!!")
                .replace("%", "!%")
                .replace("_", "!_");
        return "%" + escaped + "%";
    }

    // ── Statistics ────────────────────────────────────────────────────────────
    // Aggregated in SQL rather than by walking the collection in memory: the cost
    // must not grow with the number of titles, /api/stats is hit on every render.

    /**
     * Per-status item counters, plus the pages of the read ones.
     *
     * <p>One counter per status, and no status folded into another: an abandoned title is
     * neither read nor waiting to be read, and adding it to either would make the figure
     * next to it a lie. It gets a counter of its own instead, which is also what lets a
     * client tell an empty collection from one made only of abandoned titles.
     *
     * @param read      items marked {@code READ}
     * @param reading   items marked {@code READING}
     * @param toRead    items marked {@code TO_READ}, i.e. on the pile, not started
     * @param abandoned items marked {@code ABANDONED}, i.e. given up on partway through
     * @param pagesRead total pages of the read items, ignoring editions with no page count
     * @param readWithPageCount how many of the read items those pages come from: the rest have
     *                  no known length, which an imported library is mostly made of at first
     */
    public record StatusTotals(long read, long reading, long toRead, long abandoned,
            long pagesRead, long readWithPageCount) {
    }

    /**
     * A genre and the number of the user's items carrying it.
     *
     * @param code  identity of the genre, what the collection filter takes
     * @param label what a screen shows
     */
    public record GenreTotal(String code, String label, long count) {
    }

    /**
     * Counts the user's items per status and sums the pages of the read ones, in a single
     * grouped query. Editions carrying no page count contribute nothing, {@code SUM}
     * ignoring NULL.
     */
    public StatusTotals statusTotals(String userId) {
        List<Object[]> rows = getEntityManager()
                .createQuery("""
                        select li.status, count(li), sum(coalesce(li.edition.pageCount, li.edition.pageCountEstimate)), count(li.edition.pageCount)
                        from LibraryItem li
                        where li.userId = :userId
                        group by li.status
                        """, Object[].class)
                .setParameter("userId", userId)
                .getResultList();

        long read = 0;
        long reading = 0;
        long toRead = 0;
        long abandoned = 0;
        long pagesRead = 0;
        long readWithPageCount = 0;
        for (Object[] row : rows) {
            long count = ((Number) row[1]).longValue();
            switch ((LibraryStatus) row[0]) {
                case READ -> {
                    read = count;
                    pagesRead = row[2] == null ? 0L : ((Number) row[2]).longValue();
                    readWithPageCount = row[3] == null ? 0L : ((Number) row[3]).longValue();
                }
                case READING -> reading = count;
                case TO_READ -> toRead = count;
                // Its own counter, and no share of `pagesRead`: those are the pages of the
                // books that were finished, and this one was not.
                case ABANDONED -> abandoned = count;
            }
        }
        return new StatusTotals(read, reading, toRead, abandoned, pagesRead, readWithPageCount);
    }

    /**
     * Number of distinct series in the user's collection.
     *
     * <p>A series is still identified by its lower-cased title: there is no {@code series}
     * table yet, so {@code work.series_title} is the only key available. Titles that carry
     * none — standalone works — are left out.
     */
    public long countDistinctSeries(String userId) {
        return getEntityManager()
                .createQuery("""
                        select count(distinct lower(li.edition.work.seriesTitle))
                        from LibraryItem li
                        where li.userId = :userId
                          and li.edition.work.seriesTitle is not null
                          and length(trim(li.edition.work.seriesTitle)) > 0
                        """, Long.class)
                .setParameter("userId", userId)
                .getSingleResult();
    }

    /**
     * The {@code limit} most represented genres in the user's collection, most frequent
     * first. Equal counts are broken alphabetically so the ranking stays stable from one
     * call to the next.
     *
     * <p>Grouped on the normalised genres, not on the free-text value: a title tagged
     * "Fantasy, Aventure" counts towards both, where it used to form a third genre of its
     * own. An item is counted once per genre it carries, so the counts add up to more than
     * the size of the collection — that is what a breakdown by genre means.
     */
    public List<GenreTotal> topGenres(String userId, int limit) {
        return getEntityManager()
                .createQuery("""
                        select g.code, g.label, count(li)
                        from LibraryItem li
                          join li.edition e
                          join e.work w
                          join w.genres g
                        where li.userId = :userId
                        group by g.code, g.label
                        order by count(li) desc, g.label asc, g.code asc
                        """, Object[].class)
                .setParameter("userId", userId)
                .setMaxResults(limit)
                .getResultList()
                .stream()
                .map(row -> new GenreTotal((String) row[0], (String) row[1],
                        ((Number) row[2]).longValue()))
                .toList();
    }

    /**
     * For each series the user owns a volume of, the cover of the lowest-numbered owned volume
     * that has one — what the series is drawn with when the catalog gave it no cover of its own.
     */
    public java.util.Map<UUID, String> firstVolumeCovers(String userId) {
        List<Object[]> rows = getEntityManager()
                .createQuery("""
                        select w.series.id, e.coverUrl
                        from LibraryItem li
                          join li.edition e
                          join e.work w
                        where li.userId = :userId
                          and w.series is not null
                          and e.coverUrl is not null
                        order by w.volumeNumber asc nulls last, li.createdAt asc
                        """, Object[].class)
                .setParameter("userId", userId)
                .getResultList();
        java.util.Map<UUID, String> covers = new java.util.LinkedHashMap<>();
        for (Object[] row : rows) {
            covers.putIfAbsent((UUID) row[0], (String) row[1]);
        }
        return covers;
    }

    /**
     * The category most of the reader's volumes of each series carry (#451), by series: a run
     * sits on one shelf of a view split by category. On a tie, the one the reader ranks higher.
     */
    public java.util.Map<UUID, String> seriesRanks(String userId) {
        List<Object[]> rows = getEntityManager()
                .createQuery("""
                        select w.series.id, rc.code, count(li), min(rc.sortOrder)
                        from LibraryItem li join li.edition e join e.work w join li.rankCategory rc
                        where li.userId = :userId and w.series is not null
                        group by w.series.id, rc.code
                        order by count(li) desc, min(rc.sortOrder) asc
                        """, Object[].class)
                .setParameter("userId", userId)
                .getResultList();
        java.util.Map<UUID, String> ranks = new java.util.HashMap<>();
        for (Object[] row : rows) {
            ranks.putIfAbsent((UUID) row[0], (String) row[1]);
        }
        return ranks;
    }

    /**
     * Files every volume of a series the reader holds under one category (#451), or none.
     *
     * @return how many titles moved
     */
    public int rankSeries(String userId, UUID seriesId, zelytra.librarius.domain.RankCategory category) {
        if (category != null && !category.builtin) {
            // One of the reader's own categories is added to every volume, beside its rank (#646).
            int held = listBySeries(userId, seriesId).size();
            getEntityManager().createNativeQuery("""
                            insert into library_item_category (library_item_id, category_id)
                            select li.id, :category from library_item li
                            join edition e on e.id = li.edition_id join work w on w.id = e.work_id
                            where li.user_id = :userId and w.series_id = :seriesId
                            on conflict do nothing
                            """)
                    .setParameter("category", category.id)
                    .setParameter("userId", userId)
                    .setParameter("seriesId", seriesId)
                    .executeUpdate();
            return held;
        }
        return getEntityManager().createQuery("""
                        update LibraryItem li set li.rankCategory = :category
                        where li.userId = :userId and li.edition.id in (
                          select e.id from Edition e where e.work.series.id = :seriesId)
                        """)
                .setParameter("category", category)
                .setParameter("userId", userId)
                .setParameter("seriesId", seriesId)
                .executeUpdate();
    }

    /**
     * What a series block sorts on next to the one-shots (#387): the author and the first
     * genre of the volumes the reader holds, keyed by series. Same keys as {@link LibrarySort}
     * uses for a title, so a run and a one-shot of the same author land side by side.
     *
     * @return per series, {@code [author, genre]}, either one {@code null} when unknown
     */
    public java.util.Map<UUID, String[]> seriesSortKeys(String userId) {
        List<Object[]> rows = getEntityManager()
                .createQuery("""
                        select w.series.id, min(lower(w.authorsText)), min(lower(g.label))
                        from LibraryItem li
                          join li.edition e
                          join e.work w
                          left join w.genres g
                        where li.userId = :userId
                          and w.series is not null
                        group by w.series.id
                        """, Object[].class)
                .setParameter("userId", userId)
                .getResultList();
        java.util.Map<UUID, String[]> keys = new java.util.HashMap<>();
        for (Object[] row : rows) {
            keys.put((UUID) row[0], new String[] {(String) row[1], (String) row[2]});
        }
        return keys;
    }
}
