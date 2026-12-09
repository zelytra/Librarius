package zelytra.librarius.domain.repository;

import io.quarkus.hibernate.orm.panache.PanacheRepositoryBase;
import jakarta.enterprise.context.ApplicationScoped;
import zelytra.librarius.domain.Kind;
import zelytra.librarius.domain.LibraryStatus;
import zelytra.librarius.domain.Series;
import zelytra.librarius.domain.Work;

import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.UUID;

@ApplicationScoped
public class SeriesRepository implements PanacheRepositoryBase<Series, UUID> {

    /**
     * Looks a series up by its title within a kind, case-insensitively — the same key as the
     * {@code uq_series_kind_title} unique index, so that importing volume 12 of a run
     * attaches it to the series volume 1 already created.
     */
    public Optional<Series> findByKindAndTitle(Kind kind, String title) {
        if (kind == null || title == null || title.isBlank()) {
            return Optional.empty();
        }
        Optional<Series> exact = find("kind = ?1 and lower(title) = ?2", kind, title.trim().toLowerCase(Locale.ROOT))
                .firstResultOptional();
        if (exact.isPresent()) {
            return exact;
        }
        // The same run spelled another way — an accent ("Amelia" / "Amélia"), a hyphen or a
        // comma ("Toilet Bound" / "Toilet-Bound") — is the same series (#642). `genre_code`
        // (V6) is the database's accent- and punctuation-blind fold; the oldest spelling wins,
        // so the choice stays stable.
        @SuppressWarnings("unchecked")
        List<Series> folded = getEntityManager()
                .createNativeQuery("select * from series where kind = :kind and genre_code(title) = genre_code(:title)"
                        + " order by created_at, id limit 1", Series.class)
                .setParameter("kind", kind.name())
                .setParameter("title", title.trim())
                .getResultList();
        return folded.stream().findFirst();
    }

    /**
     * The series of this kind with this title, founded when the catalog has none.
     *
     * <p>Founded with {@code on conflict do nothing} rather than a {@code persist}: two
     * transactions founding the same run at once (#665) would otherwise both find none, both
     * insert, and the second fail on {@code uq_series_kind_title}. Here the second insert waits
     * for the first to commit, does nothing, and the lookup after it finds the first one's row.
     */
    public Series findOrFound(Kind kind, String title) {
        Optional<Series> found = findByKindAndTitle(kind, title);
        if (found.isPresent()) {
            return found.get();
        }
        getEntityManager()
                .createNativeQuery("insert into series (id, kind, title) values (:id, :kind, :title)"
                        + " on conflict (kind, lower(title)) do nothing")
                .setParameter("id", UUID.randomUUID())
                .setParameter("kind", kind.name())
                .setParameter("title", title.trim())
                .executeUpdate();
        return findByKindAndTitle(kind, title).orElseThrow();
    }

    /**
     * How many volumes of a series the user owns, and how many of those they have read.
     *
     * @param seriesId the series the counters belong to
     * @param owned    distinct works of the series present in the user's collection
     * @param read     those of them marked {@link LibraryStatus#READ}
     */
    /** @param lastActivity the latest activity among the volumes held, see {@code LibraryItemRepository.ACTIVITY} */
    /** @param held volumes on hand ({@code Ownership.HELD}), apart from the ones only read (#766) */
    public record OwnershipCounters(UUID seriesId, long owned, long read, long held, java.time.LocalDate lastActivity,
            Integer highestVolume) {
    }

    /**
     * Ownership counters for every series the user owns at least one volume of, in a single
     * grouped query — the series list must not cost one query per series.
     *
     * <p>Counting volumes rather than items or works (#633): two editions of one volume, or two
     * works filed under the same volume number, fill one volume; an unnumbered work counts as its
     * own. The highest volume held is what a too-low announced total is raised to.
     */
    public List<OwnershipCounters> ownershipCountersByUser(String userId) {
        return getEntityManager()
                .createQuery("""
                        select w.series.id,
                               count(distinct case when li.ownership in :held or li.status = :read
                                     then coalesce(concat('v', cast(w.volumeNumber as string)), cast(w.id as string)) end),
                               count(distinct case when li.status = :read
                                     then coalesce(concat('v', cast(w.volumeNumber as string)), cast(w.id as string)) end),
                               count(distinct case when li.ownership in :held
                                     then coalesce(concat('v', cast(w.volumeNumber as string)), cast(w.id as string)) end),
                               max(%s), max(w.volumeNumber)
                        from LibraryItem li
                          join li.edition e
                          join e.work w
                          left join li.progress p
                        where li.userId = :userId
                          and w.series is not null
                        group by w.series.id
                        """.formatted(LibraryItemRepository.ACTIVITY), Object[].class)
                .setParameter("userId", userId)
                .setParameter("read", LibraryStatus.READ)
                .setParameter("held", zelytra.librarius.domain.Ownership.HELD)
                .getResultList()
                .stream()
                .map(row -> new OwnershipCounters((UUID) row[0], ((Number) row[1]).longValue(),
                        ((Number) row[2]).longValue(), ((Number) row[3]).longValue(), (java.time.LocalDate) row[4],
                        row[5] == null ? null : ((Number) row[5]).intValue()))
                .toList();
    }

    /** Loads several series at once, ordered by title so the list is stable. */
    public List<Series> listByIds(Collection<UUID> ids) {
        if (ids.isEmpty()) {
            return List.of();
        }
        return list("id in ?1 order by lower(title) asc, id asc", ids);
    }

    /**
     * Every work attached to the series, in volume order. This is catalog data, shared by
     * all users: it is what tells the series screen that volume 4 exists at all, even when
     * nobody owns it yet.
     */
    public List<Work> worksOfSeries(UUID seriesId) {
        return getEntityManager()
                .createQuery("""
                        select w from Work w
                        where w.series.id = :seriesId
                        order by w.volumeNumber asc nulls last, lower(w.title) asc, w.id asc
                        """, Work.class)
                .setParameter("seriesId", seriesId)
                .getResultList();
    }

    /** Series to ask for their volume total, capped so one refresh run stays bounded. */
    public List<Series> needingVolumeCount(int limit) {
        return needingVolumeCount(null, limit);
    }

    /**
     * Series not asked lately — never asked or not for {@link #VOLUME_RETRY_DAYS} days — those
     * still missing a total first, then the never-asked (#429), so a series no provider knows
     * cannot hold the others back. A series that has a total is asked again too (#602): a run
     * still going gains volumes. Restricted to the series one user holds a volume of when
     * {@code userId} is given.
     */
    public List<Series> needingVolumeCount(String userId, int limit) {
        String held = userId == null ? "" : """
                 and exists (select 1 from LibraryItem li join li.edition e join e.work w
                             where w.series = s and li.userId = :userId)""";
        var query = getEntityManager().createQuery("""
                select s from Series s
                where (s.volumesCheckedAt is null or s.volumesCheckedAt < :before)%s
                order by case when s.totalVolumes is null then 0 else 1 end,
                         s.volumesCheckedAt asc nulls first, s.id asc
                """.formatted(held), Series.class)
                .setParameter("before", java.time.OffsetDateTime.now().minusDays(VOLUME_RETRY_DAYS))
                .setMaxResults(limit);
        if (userId != null) {
            query.setParameter("userId", userId);
        }
        return query.getResultList();
    }

    /** Days before a series is asked for its total again, whether a provider gave one or not. */
    public static final int VOLUME_RETRY_DAYS = 7;

    /**
     * The cover of the lowest-numbered volume of each series that has one in the catalog,
     * whatever its owner (#433) — what a series with no cover of its own is shown with.
     */
    public java.util.Map<UUID, String> firstVolumeCovers(java.util.Collection<UUID> seriesIds) {
        if (seriesIds.isEmpty()) {
            return java.util.Map.of();
        }
        List<Object[]> rows = getEntityManager()
                .createQuery("""
                        select w.series.id, e.coverUrl
                        from Edition e
                          join e.work w
                        where w.series.id in :ids
                          and e.coverUrl is not null
                        order by w.volumeNumber asc nulls last, e.createdAt asc
                        """, Object[].class)
                .setParameter("ids", seriesIds)
                .getResultList();
        java.util.Map<UUID, String> covers = new java.util.LinkedHashMap<>();
        for (Object[] row : rows) {
            covers.putIfAbsent((UUID) row[0], (String) row[1]);
        }
        return covers;
    }

    /**
     * The cover of each numbered volume of a series in the shared catalog (#602): the first
     * edition with one, whoever added it — what the grid shows for a volume the reader lacks.
     */
    public java.util.Map<Integer, String> volumeCovers(UUID seriesId) {
        java.util.Map<Integer, String> covers = new java.util.HashMap<>();
        getEntityManager()
                .createQuery("""
                        select w.volumeNumber, e.coverUrl
                        from Edition e
                          join e.work w
                        where w.series.id = :id
                          and w.volumeNumber is not null
                          and e.coverUrl is not null
                        order by e.createdAt asc, e.id asc
                        """, Object[].class)
                .setParameter("id", seriesId)
                .getResultList()
                .forEach(row -> covers.putIfAbsent((Integer) row[0], (String) row[1]));
        return covers;
    }

    /** The runs an author is credited on, through the works of each (#614). */
    public List<UUID> idsCreditedTo(UUID authorId) {
        return getEntityManager()
                .createQuery("""
                        select distinct w.series.id from Work w join w.authors a
                        where a.id = :author and w.series is not null
                        """, UUID.class)
                .setParameter("author", authorId)
                .getResultList();
    }
}
