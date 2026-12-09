import { ExternalAuthor } from '../reviews/ExternalOpinions';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { LoginGate } from '../../shared/LoginGate';
import { apiErrorStatus } from '../../shared/apiClient';
import { Icon } from '../../shared/ui/Icon';
import { Cover } from '../../shared/ui/Cover';
import { colorFor } from '../../shared/ui/coverPalette';
import { Button, Grid } from '../../shared/ui/primitives';
import { EmptyState, ErrorState, Loading } from '../../shared/ui/states';
import {
  getGetApiAuthorsIdQueryKey,
  useDeleteApiAuthorsIdFollow,
  useGetApiAuthorsId,
  useGetApiReleasesUpcoming,
  usePutApiAuthorsIdFollow,
  type AuthorWorkDto,
} from '../../api/generated/librarius';
import { catalogPath } from '../catalog/catalogBook';
import {
  groupBibliography,
  groupByYear,
  initials,
  workAsCatalogResult,
  workCaption,
  type BibliographyEntry,
} from './author';
import styles from './AuthorPage.module.css';
import { ReleaseList } from '../home/UpcomingReleases';

/** Opacity suffixes of the wash drawn behind the top of the screen, as on Detail/Series. */
const WASH_FROM = 'aa';
const WASH_TO = '00';

/**
 * One title of the bibliography — the shared cover grid of Collection. It opens the
 * caller's own item when they own the work, the series when the work belongs to one they
 * do not own, and the catalog page of the title otherwise.
 */
function WorkTile({ work }: { work: AuthorWorkDto }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const title = work.title ?? '—';
  const tag = t(work.kind === 'MANGA' ? 'collection.tag.manga' : 'collection.tag.book');
  const target = work.libraryItemId
    ? `/detail/${work.libraryItemId}`
    : work.seriesId
      ? `/series/${work.seriesId}`
      : undefined;
  // A title nobody here owns opens its catalog page — to read about it and add it — instead
  // of being a tile that does nothing when clicked.
  const open = () => {
    if (target) {
      navigate(target);
      return;
    }
    const result = workAsCatalogResult(work);
    navigate(catalogPath(result), { state: { result } });
  };
  return (
    <Cover
      variant="tile"
      title={title}
      imageUrl={work.coverUrl}
      tag={tag}
      caption={workCaption(work)}
      onClick={open}
    />
  );
}

/**
 * A whole series of the bibliography as one tile: its cover, how many volumes the reader owns
 * of the ones known, and the series screen — or, for a run nobody here holds yet, the catalog
 * page of its first volume.
 */
function SeriesTile({ entry }: { entry: Extract<BibliographyEntry, { kind: 'series' }> }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const first = entry.volumes[0];
  const open = () => {
    if (entry.seriesId) {
      navigate(`/series/${entry.seriesId}`);
      return;
    }
    const result = workAsCatalogResult(first);
    navigate(catalogPath(result), { state: { result } });
  };
  const known = entry.volumes.length;
  return (
    <Cover
      variant="tile"
      title={entry.title}
      imageUrl={entry.coverUrl}
      tag={t('series.block.tag')}
      caption={
        entry.owned > 0
          ? t('author.seriesOwned', { owned: entry.owned, count: known })
          : t('author.seriesKnown', { count: known })
      }
      onClick={open}
    />
  );
}

/** What is coming of the author's runs (#614) — catalog data, shown to anyone; nothing when nothing is. */
function AuthorReleases({ authorId }: { authorId: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: releases = [] } = useGetApiReleasesUpcoming({ authorId, limit: 20 });
  if (releases.length === 0) return null;
  return (
    <section aria-labelledby="author-releases" className={styles.releases}>
      <h3 className={styles.sectionTitle} id="author-releases">
        {t('releases.title')}
      </h3>
      <ReleaseList releases={releases} onOpen={(release) => navigate(`/series/${release.seriesId}`)} />
    </section>
  );
}

function AuthorContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const { data, isPending: loading, isError, error, refetch } = useGetApiAuthorsId(id);

  const invalidateAuthor = () => {
    void queryClient.invalidateQueries({ queryKey: getGetApiAuthorsIdQueryKey(id) });
  };

  const { mutate: follow } = usePutApiAuthorsIdFollow({ mutation: { onSuccess: invalidateAuthor } });
  const { mutate: unfollow } = useDeleteApiAuthorsIdFollow({ mutation: { onSuccess: invalidateAuthor } });

  if (loading) return <Loading />;

  // An author is shared-catalog data, visible whether or not the caller owns anything of
  // theirs (see API.md § Authors): a 404 only ever means the identifier is unknown, never
  // "not owned" the way it can for a series.
  const notFound = apiErrorStatus(error) === 404;
  if (isError && !notFound) {
    return <ErrorState message={t('author.error')} onRetry={() => void refetch()} />;
  }
  if (!data) {
    return (
      <EmptyState
        icon="search_off"
        className={styles.notFound}
        title={t('author.notFound')}
        action={
          <Button variant="secondary" onClick={() => navigate(-1)}>
            {t('common.back')}
          </Button>
        }
      />
    );
  }

  const author = data;
  const name = author.name ?? '—';
  const works = author.works ?? [];
  const entries = groupBibliography(works);

  return (
    <div className={styles.page}>
      {/* The wash is tinted with a colour derived from the name, so it lives on the
          element — same anatomy as Detail and Series. */}
      <div
        className={styles.wash}
        style={{ background: `linear-gradient(180deg, ${colorFor(name)}${WASH_FROM}, ${colorFor(name)}${WASH_TO})` }}
      />
      <div className={styles.body}>
        <div className={`sticky-back ${styles.backRow}`}>
          <button onClick={() => navigate(-1)} aria-label={t('common.back')} className={styles.backButton}>
            <Icon name="arrow_back" size={24} color="var(--overlay-ink)" />
          </button>
        </div>

        <div className={styles.intro}>
          <div className={styles.portraitRow}>
            {author.photoUrl ? (
              <div
                className={styles.portrait}
                style={{ background: `center/cover no-repeat url(${author.photoUrl})` }}
              />
            ) : (
              <div className={styles.portrait} style={{ background: colorFor(name) }}>
                <span className={styles.portraitInitials}>{initials(name)}</span>
              </div>
            )}
          </div>

          <h2 className={styles.name}>{name}</h2>
          <p className={styles.workCount}>
            {t('author.workCount', { count: entries.length })}
          </p>

          <div className={styles.followRow}>
            <Button
              variant={author.followed ? 'secondary' : 'primary'}
              size="block"
              onClick={() => (author.followed ? unfollow({ id }) : follow({ id }))}
            >
              <Icon
                name={author.followed ? 'bookmark_added' : 'bookmark_add'}
                size={20}
                fill={author.followed}
                color={author.followed ? 'var(--accent-deep)' : 'var(--on-accent-fill)'}
              />
              {t(author.followed ? 'author.following' : 'author.follow')}
            </Button>
          </div>
        </div>

        <ExternalAuthor authorId={id} />

        <AuthorReleases authorId={id} />

        <h3 className={styles.sectionTitle}>{t('author.bibliography')}</h3>

        {works.length === 0 ? (
          <EmptyState
            icon="library_books"
            className={styles.emptyWorks}
            title={t('author.emptyWorks')}
          />
        ) : (
          <div className={styles.years}>
            {groupByYear(entries).map((group) => (
              <section key={group.year ?? 'unknown'} className={styles.year}>
                <h4 className={styles.yearTitle}>
                  {group.year != null ? t('author.decade', { decade: group.year }) : t('author.unknownYear')}
                  <span className={styles.yearCount}>{t('author.yearCount', { count: group.entries.length })}</span>
                </h4>
                <Grid>
                  {group.entries.map((entry) =>
                    entry.kind === 'work' ? (
                      <WorkTile
                        key={entry.work.workId ?? `${entry.work.title}-${entry.work.volumeNumber}`}
                        work={entry.work}
                      />
                    ) : (
                      <SeriesTile key={`series-${entry.title}`} entry={entry} />
                    ),
                  )}
                </Grid>
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function AuthorPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  return (
    <LoginGate prompt={t('auth.prompts.author')}>
      <AuthorContent id={id} />
    </LoginGate>
  );
}
