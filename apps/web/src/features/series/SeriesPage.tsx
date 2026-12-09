import { useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { LoginGate } from '../../shared/LoginGate';
import { apiErrorStatus } from '../../shared/apiClient';
import { Icon } from '../../shared/ui/Icon';
import { Cover } from '../../shared/ui/Cover';
import { colorFor } from '../../shared/ui/coverPalette';
import { Button, Grid } from '../../shared/ui/primitives';
import { EmptyState, ErrorState, Loading } from '../../shared/ui/states';
import {
  getGetApiLibraryQueryKey,
  getGetApiSeriesIdQueryKey,
  getGetApiSeriesIdReviewQueryKey,
  getGetApiSeriesIdReviewsQueryKey,
  getGetApiSeriesQueryKey,
  getGetApiWishlistQueryKey,
  useDeleteApiSeriesIdFollow,
  useDeleteApiSeriesIdReview,
  useGetApiSeriesId,
  getApiSeriesIdReview,
  useGetApiSeriesIdReviews,
  usePostApiLibrary,
  usePostApiWishlist,
  usePutApiSeriesIdFollow,
  usePutApiSeriesIdReview,
  type ManualBookDto,
  type SeriesDetailDto,
  type SeriesVolumeDto,
} from '../../api/generated/librarius';
import { StarRating } from '../detail/StarRating';
import { ReportButton } from '../report/ReportButton';
import { CatalogEditButton } from '../catalogEdit/CatalogEditButton';
import { heldPart, missingVolumes, runLength, volumeState, type VolumeState } from './series';
import { ReadersReviews } from '../reviews/ReadersReviews';
import { VolumeHeatmap } from './VolumeHeatmap';
import { SeriesCategory } from './SeriesCategory';
import { useSelection } from '../../shared/selection/useSelection';
import { Selectable } from '../../shared/selection/Selectable';
import { SelectButton, SelectionBar } from '../../shared/selection/SelectionBar';
import styles from './SeriesPage.module.css';
import { toast } from '../../shared/ui/toast';
import { SeriesReleases } from './SeriesReleases';
import { STATS_QUERIES } from '../../shared/statsQueries';

/** Opacity suffixes of the wash drawn behind the top of the screen, as on Detail. */
const WASH_FROM = 'aa';
const WASH_TO = '00';

/** Volume numbers listed in the "missing volumes" line before it is cut short. */
const MISSING_PREVIEW = 12;

/**
 * How the four states are told apart **without reading anything**: each one owns a fill
 * and an icon, and the two missing-from-the-run states are outlined rather than solid.
 * Colour alone would leave a colour-blind reader with a grid of identical squares, and
 * the pale tints of the light palettes are close to one another by design.
 */
const VOLUME_VISUALS: Record<VolumeState, { cell: string; icon: string; fill: boolean }> = {
  read: { cell: styles.read, icon: 'check_circle', fill: true },
  owned: { cell: styles.owned, icon: 'book_2', fill: true },
  missing: { cell: styles.missing, icon: 'priority_high', fill: false },
  upcoming: { cell: styles.upcoming, icon: 'schedule', fill: false },
};

/** Where an "add" lands. The wording differs, the payload does not. */
type AddTarget = 'library' | 'wishlist';

/**
 * The caller's own opinion of the series as a whole (#190): a rating out of five and
 * free-text notes, kept exactly as private as the per-title review on Detail
 * (`ReviewSection`, #48) — this is not the same review, and never feeds the same score.
 *
 * <p>Unlike the per-title review, the row only exists once the caller has actually rated
 * the series: a {@code GET} answering 404 means "not reviewed yet", not an outage, so it is
 * read here rather than surfaced as an error. Clicking the star already in force clears the
 * rating exactly as it does on Detail, except here that removes the whole review — there is
 * no bare title to keep it attached to.
 */
function SeriesReviewSection({ seriesId }: { seriesId: string }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();

  // « No review yet » answers 204, an empty body (#765): read as `null`, since a query may not
  // resolve to `undefined`.
  const { data, isError } = useQuery({
    queryKey: getGetApiSeriesIdReviewQueryKey(seriesId),
    queryFn: async ({ signal }) => (await getApiSeriesIdReview(seriesId, { signal })) ?? null,
  });
  // React Query keeps the last successful `data` around through a failed background
  // refetch, so a 404 turning the review into "deleted" would otherwise still read back
  // the stale row it just removed — `isError` alone, ignoring which status it carries,
  // is what a 404 ("never reviewed") and a genuine outage both have to clear here.
  const review = isError ? null : (data ?? null);

  const invalidate = () =>
    void queryClient.invalidateQueries({ queryKey: getGetApiSeriesIdReviewQueryKey(seriesId) });

  const { mutate: putReview, isPending: saving } = usePutApiSeriesIdReview({
    mutation: {
      onSuccess: () => {
        invalidate();
        void queryClient.invalidateQueries({ queryKey: getGetApiSeriesIdReviewsQueryKey(seriesId) });
      },
    },
  });
  const { mutate: removeReview, isPending: deleting } = useDeleteApiSeriesIdReview({
    mutation: { onSuccess: invalidate },
  });

  const stored = review?.review ?? '';
  const [text, setText] = useState(stored);
  const [synced, setSynced] = useState(stored);
  if (synced !== stored) {
    setSynced(stored);
    setText(stored);
  }

  function rate(next: number | undefined) {
    if (next == null) {
      removeReview({ id: seriesId });
    } else {
      putReview({ id: seriesId, data: { rating: next, review: text || undefined } });
    }
  }

  function saveText() {
    // A rating has to exist before there is a row to attach the text to; the star above
    // is what creates one.
    if (review?.rating != null && text !== stored) {
      putReview({ id: seriesId, data: { rating: review.rating, review: text || undefined } });
    }
  }

  return (
    <section className={styles.review}>
      <h3 className={styles.sectionTitle}>
        {t('series.review.title')}
        <Loading size="compact" pending={saving || deleting} />
      </h3>
      <StarRating value={review?.rating ?? 0} onRate={rate} />
      <textarea
        value={text}
        rows={4}
        placeholder={t('series.review.placeholder')}
        aria-label={t('series.review.title')}
        className={styles.reviewInput}
        onChange={(e) => setText(e.target.value)}
        onBlur={saveText}
      />
      {/* Shared or private (#205), once there is a review to share. */}
      {review?.rating != null && (
        <label className={styles.shareToggle}>
          <input
            type="checkbox"
            checked={Boolean(review.shared)}
            onChange={(e) =>
              putReview({ id: seriesId, data: { rating: review.rating!, review: text || undefined, shared: e.target.checked } })
            }
          />
          {t('detail.review.share')}
        </label>
      )}
      <p className={styles.privateNote}>
        {t(review?.shared ? 'detail.review.sharedNote' : 'series.review.private')}
      </p>
      <SeriesReaders seriesId={seriesId} />
    </section>
  );
}

/** What the readers the caller can see shared about this series (#207). */
function SeriesReaders({ seriesId }: { seriesId: string }) {
  const { data, isPending } = useGetApiSeriesIdReviews(seriesId);
  return <ReadersReviews data={data} loading={isPending} kind="SERIES_REVIEW" />;
}

function SeriesContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isPending: loading, isError, error, refetch } = useGetApiSeriesId(id);
  // Picking several volumes to rate or file together (#457).
  const selection = useSelection();

  // The volume the action panel is open on. A missing or upcoming volume is not in the
  // collection yet, so it has nothing to open: it offers the two ways of getting it.
  const [selected, setSelected] = useState<SeriesVolumeDto | null>(null);
  // #766: the grid narrowed to the volumes not on the shelf — missing, ahead, or only read.
  const [notHeldOnly, setNotHeldOnly] = useState(false);
  // Volumes sent to the wishlist during this session. `SeriesVolumeDto` carries no
  // "wished" flag, so the server cannot tell us; without this the user would have no
  // feedback that the volume they just asked for is on its way.
  const [wished, setWished] = useState<Record<number, true>>({});
  const [addError, setAddError] = useState<string | null>(null);

  const invalidateSeries = () => {
    void queryClient.invalidateQueries({ queryKey: getGetApiSeriesIdQueryKey(id) });
    // The counters of the Series view of the collection move with it.
    void queryClient.invalidateQueries({ queryKey: getGetApiSeriesQueryKey() });
  };

  const { mutate: follow } = usePutApiSeriesIdFollow({ mutation: { onSuccess: invalidateSeries } });
  const { mutate: unfollow } = useDeleteApiSeriesIdFollow({ mutation: { onSuccess: invalidateSeries } });
  const { mutateAsync: addToLibrary } = usePostApiLibrary();
  const { mutateAsync: addToWishlist } = usePostApiWishlist();

  if (loading) return <Loading />;

  // A 404 is the normal answer for an unknown series — and for one the user neither owns
  // a volume of nor follows. That is an absence, not an outage: nothing to retry.
  const notFound = apiErrorStatus(error) === 404;
  if (isError && !notFound) {
    return <ErrorState message={t('series.error')} onRetry={() => void refetch()} />;
  }
  if (!data) {
    return (
      <EmptyState
        icon="search_off"
        className={styles.notFound}
        title={t('series.notFound')}
        action={
          <Button variant="secondary" onClick={() => navigate(-1)}>
            {t('common.back')}
          </Button>
        }
      />
    );
  }

  // Bound once it is known to be there, so the callbacks below read it without a guard.
  const series = data;
  const title = series.title ?? '—';
  const volumes = series.volumes ?? [];
  const owned = series.ownedCount ?? 0;
  const read = series.readCount ?? 0;
  const total = runLength(series.totalVolumes, volumes);
  const percent = total > 0 ? Math.min(100, Math.round((owned / total) * 100)) : 0;
  const missing = missingVolumes(volumes);
  const notHeld = volumes.filter((v) => !v.owned);
  // Worth offering only when it narrows the grid: some volumes held, some not.
  const offerNotHeld = notHeld.length > 0 && notHeld.length < volumes.length;
  const shown = offerNotHeld && notHeldOnly ? notHeld : volumes;
  const truncated = missing.length > MISSING_PREVIEW;

  /**
   * The entry created for a volume that is not in the collection yet. `seriesTitle` is
   * what attaches the new work to this very series, so the volume lands in this grid.
   */
  function bookOf(volume: SeriesVolumeDto): ManualBookDto {
    return {
      kind: series.kind === 'MANGA' ? 'MANGA' : 'BOOK',
      title: volume.title ?? t('series.volumeTitle', { series: title, number: volume.volumeNumber }),
      seriesTitle: series.title,
      volumeNumber: volume.volumeNumber,
    };
  }

  async function add(volume: SeriesVolumeDto, target: AddTarget) {
    setAddError(null);
    try {
      if (target === 'library') {
        await addToLibrary({ data: { book: bookOf(volume), status: 'TO_READ' } });
        toast.success(t('toasts.addedLibrary', { title: bookOf(volume).title ?? '' }), 'library_books');
        // The volume is now owned: the grid, the counters and the collection all move.
        invalidateSeries();
        void queryClient.invalidateQueries({ queryKey: getGetApiLibraryQueryKey() });
        void queryClient.invalidateQueries(STATS_QUERIES);
      } else {
        await addToWishlist({ data: { book: bookOf(volume), priority: 'SOON' } });
        toast.success(t('toasts.addedWishlist', { title: bookOf(volume).title ?? '' }), 'favorite');
        void queryClient.invalidateQueries({ queryKey: getGetApiWishlistQueryKey() });
        if (volume.volumeNumber != null) {
          setWished((w) => ({ ...w, [volume.volumeNumber!]: true }));
        }
      }
      setSelected(null);
    } catch {
      setAddError(t('series.addFailed'));
    }
  }

  function openVolume(volume: SeriesVolumeDto) {
    // A failure belongs to the volume it happened on, not to the next one picked.
    setAddError(null);
    // An owned volume already has its screen; the rest opens the action panel.
    if (volume.libraryItemId) navigate(`/detail/${volume.libraryItemId}`);
    else setSelected(volume);
  }

  return (
    <div className={styles.page}>
      {/* The wash is tinted with the cover colour, so it lives on the element. */}
      <div
        className={styles.wash}
        style={{ background: `linear-gradient(180deg, ${colorFor(title)}${WASH_FROM}, ${colorFor(title)}${WASH_TO})` }}
      />
      <div className={styles.body}>
        <div className={`sticky-back ${styles.backRow}`}>
          <button onClick={() => navigate(-1)} aria-label={t('common.back')} className={styles.backButton}>
            <Icon name="arrow_back" size={24} color="var(--overlay-ink)" />
          </button>
          {/* In the top bar, always in reach: floating, it covered the volume cards (#758). */}
          {owned > 0 && <SelectButton selection={selection} />}
        </div>

        <div className={styles.intro}>
          <div className={styles.coverRow}>
            <Cover variant="hero" title={title} imageUrl={series.coverUrl} />
          </div>

          <div className={styles.heading}>
            <h2 className={styles.title}>{title}</h2>
            <div className={styles.meta}>
              <span className={styles.status}>{statusLabel(series, t)}</span>
            </div>
          </div>

          <div className={styles.progress}>
            <div className={styles.progressHead}>
              <span className={styles.progressValue}>
                {total > 0
                  ? t('series.volumesOfTotal', { owned, total })
                  : t('series.volumesOwned', { count: owned })}
              </span>
              <span className={styles.progressRead}>
                {[heldPart(t, series), t('series.readCount', { count: read })].filter(Boolean).join(' · ')}
              </span>
            </div>
            <div className={styles.track}>
              {/* The width is the progress itself. */}
              <div className={styles.bar} style={{ width: `${percent}%` }} />
            </div>
          </div>

          <div className={styles.followRow}>
            <Button
              variant={series.followed ? 'secondary' : 'primary'}
              size="block"
              onClick={() => (series.followed ? unfollow({ id }) : follow({ id }))}
            >
              <Icon
                name={series.followed ? 'bookmark_added' : 'bookmark_add'}
                size={20}
                fill={series.followed}
                color={series.followed ? 'var(--accent-deep)' : 'var(--on-accent-fill)'}
              />
              {t(series.followed ? 'series.following' : 'series.follow')}
            </Button>
          </div>

          {series.synopsis && <p className={styles.synopsis}>{series.synopsis}</p>}
        </div>

        {owned > 0 && series.id && <SeriesCategory seriesId={series.id} />}

        <div className={styles.volumesHead}>
          <h3 className={styles.sectionTitle}>{t('series.volumesTitle')}</h3>
          {offerNotHeld && (
            <Button
              variant={notHeldOnly ? 'primary' : 'secondary'}
              size="compact"
              aria-pressed={notHeldOnly}
              onClick={() => setNotHeldOnly((on) => !on)}
            >
              {t('series.notHeldFilter', { count: notHeld.length })}
            </Button>
          )}
        </div>

        {/* The readers' rating of each volume, over the grid it maps (#379). */}
        {series.id && <VolumeHeatmap seriesId={series.id} volumes={volumes} />}


        {volumes.length === 0 ? (
          <EmptyState
            icon="library_books"
            className={styles.emptyVolumes}
            title={t('series.emptyVolumes.title')}
            description={t('series.emptyVolumes.description')}
          />
        ) : (
          // The library's own cover grid (#472): three covers across on a phone, readable,
          // instead of four or five thumbnails.
          <Grid>
            {shown.map((volume, index) => (
              <div
                key={volume.volumeNumber ?? `unnumbered-${index}`}
                // While selecting, a volume not held has nothing to change: it steps back.
                className={`${styles.cell} ${selection.active && !volume.libraryItemId ? styles.unavailable : ''}`}
              >
                <Selectable
                  id={volume.libraryItemId}
                  label={t('selection.pick', { title: volume.title ?? `${title} ${volume.volumeNumber ?? ''}` })}
                  selection={selection}
                >
                  <VolumeCell
                    volume={volume}
                    seriesTitle={title}
                    wished={volume.volumeNumber != null && wished[volume.volumeNumber] === true}
                    onClick={() => openVolume(volume)}
                  />
                </Selectable>
              </div>
            ))}
          </Grid>
        )}

        <SelectionBar selection={selection} />

        {missing.length > 0 && (
          <p className={styles.missingSummary}>
            <Icon name="priority_high" size={16} color="var(--tint-rose-ink)" />
            {t(truncated ? 'series.missingListTruncated' : 'series.missingList', {
              volumes: missing.slice(0, MISSING_PREVIEW).join(', '),
            })}
          </p>
        )}

        {addError && <ErrorState message={addError} />}

        {selected && (
          <div className={styles.actions}>
            <div className={styles.actionsHead}>
              <span className={styles.actionsTitle}>
                {selected.volumeNumber != null
                  ? t('series.volume', { number: selected.volumeNumber })
                  : (selected.title ?? t('series.unnumbered'))}
              </span>
              <button
                onClick={() => {
                  setSelected(null);
                  setAddError(null);
                }}
                aria-label={t('series.closeActions')}
                className={styles.closeButton}
              >
                <Icon name="close" size={18} color="var(--faint)" />
              </button>
            </div>
            <div className={styles.actionsButtons}>
              <Button variant="primary" onClick={() => void add(selected, 'wishlist')}>
                <Icon name="favorite" size={18} fill color="var(--on-accent-fill)" />
                {t('series.addToWishlist')}
              </Button>
              <Button variant="secondary" onClick={() => void add(selected, 'library')}>
                <Icon name="add" size={18} color="var(--accent-deep)" />
                {t('series.addToCollection')}
              </Button>
            </div>
          </div>
        )}

        <SeriesReleases seriesId={id} />

        <SeriesReviewSection seriesId={id} />

        {/* A series is shared catalog data, so an error in it is worth flagging — the
            report targets this very `series` row. */}
        <div className={styles.reportRow}>
          <CatalogEditButton targetType="SERIES" targetId={id} />
          <ReportButton targetType="SERIES" targetId={id} />
        </div>
      </div>
    </div>
  );
}

/**
 * One volume of the run, drawn as the book it is: its cover when the reader owns it, a
 * dashed ghost of a cover when they do not. A chip under it says where the reader stands —
 * read, not read yet, not owned, not out yet — in words, on top of the colour and the
 * outline, so no single channel carries the state alone.
 */
function VolumeCell({
  volume,
  seriesTitle,
  wished,
  onClick,
}: {
  volume: SeriesVolumeDto;
  seriesTitle: string;
  wished: boolean;
  onClick: () => void;
}) {
  const { t } = useTranslation();
  const state = volumeState(volume);
  const visual = VOLUME_VISUALS[state];
  const stateLabel = t(`series.states.${state}`);
  // The number alone would leave a screen reader announcing "3" on a grid of covers.
  const label =
    volume.volumeNumber != null
      ? t(wished ? 'series.volumeLabelWished' : 'series.volumeLabel', {
          number: volume.volumeNumber,
          state: stateLabel,
        })
      : t('series.unnumberedLabel', { title: volume.title ?? '', state: stateLabel });
  const number =
    volume.volumeNumber != null
      ? t('collection.volumeShort', { number: volume.volumeNumber })
      : t('series.unnumberedShort');
  const owned = state === 'read' || state === 'owned';

  return (
    <button type="button" onClick={onClick} aria-label={label} className={styles.volume}>
      {owned ? (
        <Cover
          variant="tile"
          title={volume.title ?? `${seriesTitle} ${number}`}
          imageUrl={volume.coverUrl}
          // With a cover the badge below carries the number; the placeholder's tag would print
          // it a second time underneath until the image loads (#766).
          tag={volume.coverUrl ? undefined : number}
          caption={null}
        >
          {volume.coverUrl && <span className={styles.volumeNumber}>{number}</span>}
        </Cover>
      ) : (
        <div className={`${styles.ghost} ${visual.cell}`}>
          <span className={styles.ghostNumber}>{number}</span>
          <Icon name={visual.icon} size={18} />
        </div>
      )}
      <span className={`${styles.stateChip} ${visual.cell}`}>
        <Icon name={visual.icon} size={12} fill={visual.fill} />
        {tileLabel(volume, state, t)}
        {wished && <Icon name="favorite" size={11} fill style={{ color: 'var(--rose)' }} />}
      </span>
    </button>
  );
}

/**
 * What a volume's tile says (#472). A volume in the library says both families, the way
 * Detail does — had or not, read or not — so « non lu » can no longer pass for « not had »;
 * a volume outside it is missing (a hole in the run) or still to come.
 */
function tileLabel(volume: SeriesVolumeDto, state: VolumeState, t: TFunction): string {
  if (volume.libraryItemId || volume.owned || volume.read) {
    return t('series.tile.held', {
      ownership: t(volume.owned ? 'series.tile.owned' : 'series.tile.notOwned'),
      reading: t(volume.read ? 'series.tile.read' : 'series.tile.toRead'),
    });
  }
  return t(`series.tile.${state}`);
}

/** Publication status, or the kind of the series when the catalog does not know it. */
function statusLabel(series: SeriesDetailDto, t: TFunction): string {
  if (series.status === 'ONGOING' || series.status === 'COMPLETED' || series.status === 'HIATUS') {
    return t(`series.status.${series.status}`);
  }
  return t(series.kind === 'MANGA' ? 'detail.kind.manga' : 'detail.kind.book');
}

export function SeriesPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  return (
    <LoginGate prompt={t('auth.prompts.series')}>
      <SeriesContent id={id} />
    </LoginGate>
  );
}
