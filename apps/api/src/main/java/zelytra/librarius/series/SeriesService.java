package zelytra.librarius.series;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import zelytra.librarius.domain.LibraryItem;
import zelytra.librarius.domain.LibraryStatus;
import zelytra.librarius.domain.Series;
import zelytra.librarius.domain.SeriesReview;
import zelytra.librarius.domain.Work;
import zelytra.librarius.domain.repository.LibraryItemRepository;
import zelytra.librarius.domain.repository.SeriesFollowRepository;
import zelytra.librarius.domain.repository.SeriesRepository;
import zelytra.librarius.domain.repository.SeriesRepository.OwnershipCounters;
import zelytra.librarius.domain.repository.SeriesReviewRepository;
import zelytra.librarius.web.ApiDtos.SeriesDetailDto;
import zelytra.librarius.web.ApiDtos.SeriesMissingDto;
import zelytra.librarius.web.ApiDtos.SeriesReviewDto;
import zelytra.librarius.web.ApiDtos.SeriesSummaryDto;
import zelytra.librarius.web.ApiDtos.SeriesVolumeDto;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.UUID;

/**
 * Reads a series through the eyes of one user: how much of the run they own, which volumes
 * are missing from it, and what is still ahead.
 *
 * <p><strong>Scoping.</strong> A series is shared catalog data, but this resource is not a
 * catalog browser: a series is visible to a user only once they own a volume of it or
 * follow it. Anything else answers 404 — the same answer an unknown identifier gets, so
 * that a caller cannot probe what other people collect.
 */
@ApplicationScoped
public class SeriesService {

    /**
     * Ceiling on the number of volumes listed for a series. A provider reporting a wrong
     * {@code total_volumes} must not turn into a response of unbounded size; no published
     * run comes close to this.
     */
    private static final int MAX_LISTED_VOLUMES = 1000;

    @Inject
    SeriesRepository series;

    @Inject
    SeriesFollowRepository follows;

    @Inject
    LibraryItemRepository items;

    @Inject
    SeriesReviewRepository reviews;

    /**
     * The series the user has a stake in: those they own at least one volume of, plus those
     * they follow, ordered by title.
     */
    public List<SeriesSummaryDto> listForUser(String userId) {
        Map<UUID, OwnershipCounters> counters = new HashMap<>();
        for (OwnershipCounters row : series.ownershipCountersByUser(userId)) {
            counters.put(row.seriesId(), row);
        }
        Set<UUID> followed = follows.followedSeriesIds(userId);

        Set<UUID> visible = new LinkedHashSet<>(counters.keySet());
        visible.addAll(followed);

        Map<UUID, String> ownCovers = items.firstVolumeCovers(userId);
        // A series with no cover of its own wears its first volume's (#433): the lowest volume
        // with a cover in the catalog, whoever owns it, before the reader's own first volume.
        Map<UUID, String> firstCovers = series.firstVolumeCovers(visible);
        Map<UUID, String[]> sortKeys = items.seriesSortKeys(userId);
        Map<UUID, String> ranks = items.seriesRanks(userId);
        return series.listByIds(visible).stream()
                .map(s -> {
                    OwnershipCounters row = counters.get(s.id);
                    long owned = row != null ? row.owned() : 0;
                    long read = row != null ? row.read() : 0;
                    long held = row != null ? row.held() : 0;
                    SeriesSummaryDto dto = SeriesSummaryDto.of(s, owned, read, held, followed.contains(s.id),
                            row != null ? row.lastActivity() : null)
                            .withTotal(runTotal(s.totalVolumes, row != null ? row.highestVolume() : null));
                    String[] keys = sortKeys.get(s.id);
                    if (keys != null) {
                        dto = dto.withSortKeys(keys[0], keys[1]);
                    }
                    if (ranks.containsKey(s.id)) {
                        dto = dto.withRank(ranks.get(s.id));
                    }
                    // A series carries a cover only when a provider gave it one, which an
                    // imported run never had: its block on the shelf then shows the first
                    // volume the reader owns, the way the spine of a run on a real shelf does.
                    if (dto.coverUrl() != null) {
                        return dto;
                    }
                    String fallback = firstCovers.getOrDefault(s.id, ownCovers.get(s.id));
                    return fallback == null ? dto : dto.withCover(fallback);
                })
                .toList();
    }

    /** Details of a series, volume by volume. Empty when it is not visible to the user. */
    public Optional<SeriesDetailDto> detail(String userId, UUID seriesId) {
        Series found = series.findById(seriesId);
        if (found == null) {
            return Optional.empty();
        }
        boolean followed = follows.isFollowing(userId, seriesId);
        List<LibraryItem> owned = items.listBySeries(userId, seriesId);
        if (owned.isEmpty() && !followed) {
            return Optional.empty();
        }

        Run run = Run.of(found, owned, series.worksOfSeries(seriesId), series.volumeCovers(seriesId));
        SeriesDetailDto dto = SeriesDetailDto.of(found, run.ownedCount(), run.readCount(), run.heldCount(), followed,
                run.volumes()).withTotal(runTotal(found.totalVolumes, run.highestOwned()));
        if (dto.coverUrl() == null) {
            // The first volume's cover (#433), else the first volume the reader owns.
            String fallback = series.firstVolumeCovers(List.of(seriesId)).get(seriesId);
            if (fallback == null) {
                fallback = owned.stream()
                        .filter(item -> item.edition.coverUrl != null)
                        .min(java.util.Comparator.comparing(
                                (LibraryItem item) -> item.edition.work.volumeNumber,
                                java.util.Comparator.nullsLast(java.util.Comparator.naturalOrder())))
                        .map(item -> item.edition.coverUrl)
                        .orElse(null);
            }
            if (fallback != null) {
                dto = dto.withCover(fallback);
            }
        }
        return Optional.of(dto);
    }

    /** The holes in the user's run. Empty when the series is not visible to them. */
    public Optional<SeriesMissingDto> missing(String userId, UUID seriesId) {
        return detail(userId, seriesId).map(detail -> new SeriesMissingDto(
                detail.id(),
                detail.title(),
                detail.volumes().stream()
                        .filter(SeriesVolumeDto::missing)
                        .map(SeriesVolumeDto::volumeNumber)
                        .toList()));
    }

    /**
     * Starts following a series.
     *
     * @return false when the series is not visible to the user, which the resource turns
     *         into a 404
     */
    @Transactional
    public boolean follow(String userId, UUID seriesId) {
        if (!isVisible(userId, seriesId)) {
            return false;
        }
        follows.follow(userId, seriesId);
        return true;
    }

    /**
     * Stops following a series.
     *
     * @return false when the series is neither owned nor followed by the user
     */
    @Transactional
    public boolean unfollow(String userId, UUID seriesId) {
        if (!isVisible(userId, seriesId)) {
            return false;
        }
        follows.unfollow(userId, seriesId);
        return true;
    }

    public boolean isVisible(String userId, UUID seriesId) {
        return series.findById(seriesId) != null
                && (!items.listBySeries(userId, seriesId).isEmpty()
                        || follows.isFollowing(userId, seriesId));
    }

    /**
     * The caller's own review of a series (#190): a rating out of five and free-text notes,
     * exactly as private as the per-title review (#48) — see {@link SeriesReview}.
     *
     * @return empty when the series is not visible to the caller, or when they have not
     *         written a review yet; the resource turns either into a 404
     */
    public Optional<SeriesReviewDto> review(String userId, UUID seriesId) {
        if (!isVisible(userId, seriesId)) {
            return Optional.empty();
        }
        return reviews.findOwn(userId, seriesId).map(SeriesReviewDto::of);
    }

    /**
     * Writes the caller's own review, creating it on the first call and updating it on every
     * one after — a {@code PUT} of the whole thing, like
     * {@link zelytra.librarius.web.LibraryResource#setReview}.
     *
     * @return empty when the series is not visible to the caller, turned into a 404
     */
    @Transactional
    public Optional<SeriesReviewDto> rate(String userId, UUID seriesId, double rating, String text) {
        return rate(userId, seriesId, rating, text, null);
    }

    /** @param shared whether the review is shared (#205); null keeps the current choice */
    @Transactional
    public Optional<SeriesReviewDto> rate(String userId, UUID seriesId, double rating, String text, Boolean shared) {
        if (!isVisible(userId, seriesId)) {
            return Optional.empty();
        }
        SeriesReview entity = reviews.findOwn(userId, seriesId).orElseGet(() -> {
            SeriesReview created = new SeriesReview();
            created.userId = userId;
            created.seriesId = seriesId;
            return created;
        });
        entity.rating = rating;
        entity.review = text;
        if (shared != null) {
            entity.shared = shared;
        }
        entity.updatedAt = OffsetDateTime.now();
        if (entity.id == null) {
            reviews.persist(entity);
        }
        return Optional.of(SeriesReviewDto.of(entity));
    }

    /**
     * Deletes the caller's own review. Idempotent, like {@link #unfollow}.
     *
     * @return false when the series is not visible to the caller, turned into a 404
     */
    @Transactional
    public boolean deleteReview(String userId, UUID seriesId) {
        if (!isVisible(userId, seriesId)) {
            return false;
        }
        reviews.deleteOwn(userId, seriesId);
        return true;
    }

    /**
     * The run's length as shown (#633): the announced total, never below the highest volume the
     * reader holds — a total that a provider or a record got too low would read "6/3 tomes".
     * {@code null} when neither is known.
     */
    static Integer runTotal(Integer announced, Integer highestHeld) {
        if (highestHeld == null) {
            return announced;
        }
        return announced == null ? null : Math.max(announced, highestHeld);
    }

    /**
     * The volumes of a series laid out against one user's collection.
     *
     * @param volumes    one entry per volume, in order
     * @param ownedCount distinct volumes of the series that fill the run: held or read (#751)
     * @param readCount  the ones marked {@code READ}
     * @param heldCount  the ones the reader has on hand, apart from those only read (#766)
     */
    private record Run(List<SeriesVolumeDto> volumes, long ownedCount, long readCount, long heldCount,
            Integer highestOwned) {

        /** Whether a volume fills the run: the reader has it, or has read it (#751). */
        private static boolean fills(LibraryItem item) {
            return item.ownership.isHeld() || item.status == LibraryStatus.READ;
        }

        /**
         * Lays the run out.
         *
         * <p>The list runs from volume 1 — or from a lower volume when the series carries
         * one, a prologue numbered 0 being the usual case — to the highest volume anyone
         * knows about: the announced total, the last volume in the catalog, or the last one
         * the user owns, whichever is furthest. A volume the user does not own is
         * {@code missing} when it sits below the highest one they own (a hole in the run) and
         * {@code upcoming} above it (what is still ahead of them).
         *
         * <p>Works carrying no volume number cannot be placed in that sequence; the ones
         * the user owns are appended at the end so that they are neither lost from the
         * counters nor mistaken for a hole.
         */
        static Run of(Series series, List<LibraryItem> owned, List<Work> catalog, Map<Integer, String> covers) {
            Map<Integer, LibraryItem> ownedByVolume = new LinkedHashMap<>();
            List<LibraryItem> unnumbered = new ArrayList<>();

            // Volumes, not works (#633): two works filed under one number fill one volume.
            // A volume fills the run when the reader has it or has read it (#751): one read
            // from a borrowed copy counts, one only wished for is still a hole.
            Set<String> ownedVolumes = new LinkedHashSet<>();
            Set<String> readVolumes = new LinkedHashSet<>();
            Set<String> heldVolumes = new LinkedHashSet<>();
            Set<Integer> filled = new LinkedHashSet<>();
            for (LibraryItem item : owned) {
                Work work = item.edition.work;
                String volumeKey = work.volumeNumber != null ? "v" + work.volumeNumber : work.id.toString();
                if (fills(item)) {
                    ownedVolumes.add(volumeKey);
                    if (work.volumeNumber != null) {
                        filled.add(work.volumeNumber);
                    }
                }
                if (item.status == LibraryStatus.READ) {
                    readVolumes.add(volumeKey);
                }
                if (item.ownership.isHeld()) {
                    heldVolumes.add(volumeKey);
                }
                if (work.volumeNumber == null) {
                    unnumbered.add(item);
                } else {
                    // The tile shows the copy that fills the run, when one of them does.
                    ownedByVolume.merge(work.volumeNumber, item,
                            (kept, other) -> fills(kept) || !fills(other) ? kept : other);
                }
            }

            Map<Integer, Work> catalogByVolume = new LinkedHashMap<>();
            for (Work work : catalog) {
                if (work.volumeNumber != null) {
                    catalogByVolume.putIfAbsent(work.volumeNumber, work);
                }
            }

            int highestOwned = filled.stream().mapToInt(Integer::intValue)
                    .filter(volume -> volume > 0).max().orElse(0);
            int highestKnown = catalogByVolume.keySet().stream().mapToInt(Integer::intValue)
                    .filter(volume -> volume > 0).max().orElse(0);
            int last = Math.max(highestOwned,
                    Math.max(highestKnown, series.totalVolumes != null ? series.totalVolumes : 0));
            last = Math.min(last, MAX_LISTED_VOLUMES);

            // Where the sequence opens. Volume 1 for an ordinary run, but a series can carry
            // a volume 0 — a prologue, a "tome 0" — that the reader owns, and a loop starting
            // at 1 would drop it: it is numbered, so it never reaches the unnumbered tail
            // below, yet the counters still count it. Opening on the lowest numbered volume
            // anyone knows about, capped at 1, keeps it in the grid. The floor bounds the
            // span so that a stray number cannot ask for an unbounded response.
            int lowestOwned = ownedByVolume.keySet().stream().mapToInt(Integer::intValue)
                    .min().orElse(Integer.MAX_VALUE);
            int lowestKnown = catalogByVolume.keySet().stream().mapToInt(Integer::intValue)
                    .min().orElse(Integer.MAX_VALUE);
            int lowest = Math.min(lowestOwned, lowestKnown);
            int first = lowest == Integer.MAX_VALUE ? 1
                    : Math.max(Math.min(1, lowest), last - MAX_LISTED_VOLUMES + 1);

            List<SeriesVolumeDto> volumes = new ArrayList<>();
            for (int volume = first; volume <= last; volume++) {
                LibraryItem item = ownedByVolume.get(volume);
                Work work = catalogByVolume.get(volume);
                boolean inLibrary = item != null;
                boolean isFilled = filled.contains(volume);
                volumes.add(new SeriesVolumeDto(
                        volume,
                        work != null ? work.title : null,
                        work != null ? work.id : null,
                        inLibrary ? item.id : null,
                        inLibrary && item.ownership.isHeld(),
                        inLibrary && item.status == LibraryStatus.READ,
                        !isFilled && volume < highestOwned,
                        !isFilled && volume > highestOwned,
                        // The reader's own copy's cover, else the catalog's (#602), so a volume
                        // they lack is recognisable rather than a blank tile.
                        inLibrary && item.edition.coverUrl != null ? item.edition.coverUrl : covers.get(volume)));
            }
            // A numbered volume the span could not reach — only a stray number puts an owned
            // one outside [first, last] — is still listed, so ownership is never dropped.
            for (Map.Entry<Integer, LibraryItem> entry : ownedByVolume.entrySet()) {
                int volume = entry.getKey();
                if (volume < first || volume > last) {
                    LibraryItem item = entry.getValue();
                    Work work = catalogByVolume.get(volume);
                    volumes.add(new SeriesVolumeDto(volume, work != null ? work.title : null,
                            work != null ? work.id : null, item.id, item.ownership.isHeld(),
                            item.status == LibraryStatus.READ, false, false,
                            item.edition.coverUrl));
                }
            }
            for (LibraryItem item : unnumbered) {
                Work work = item.edition.work;
                volumes.add(new SeriesVolumeDto(null, work.title, work.id, item.id, item.ownership.isHeld(),
                        item.status == LibraryStatus.READ, false, false, item.edition.coverUrl));
            }

            return new Run(List.copyOf(volumes), ownedVolumes.size(), readVolumes.size(), heldVolumes.size(),
                    highestOwned > 0 ? highestOwned : null);
        }
    }
}
