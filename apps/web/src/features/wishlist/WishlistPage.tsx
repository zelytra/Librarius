import { KindFilter } from '../../shared/ui/KindFilter';
import { useKindFilter } from '../../shared/useKindFilter';
import { InfiniteMore } from '../../shared/ui/InfiniteMore';
import { useId, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { SearchField } from '../../shared/ui/SearchField';
import { useUrlSearch } from '../../shared/useUrlSearch';
import { catalogPath, fromBook } from '../catalog/catalogBook';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { keepPreviousData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Icon } from '../../shared/ui/Icon';
import { colorFor } from '../../shared/ui/coverPalette';
import { Button, Screen, ScreenTitle, Segmented } from '../../shared/ui/primitives';
import { EmptyState, ErrorState, Loading } from '../../shared/ui/states';
import { LoginGate } from '../../shared/LoginGate';
import {
  getApiWishlist,
  getGetApiLibraryQueryKey,
  getGetApiWishlistQueryKey,
  useDeleteApiWishlistId,
  useGetApiSeries,
  usePostApiWishlistIdAcquire,
  usePutApiLibraryIdOwnership,
  usePutApiWishlistId,
  type WishlistItemDto,
  type WishlistUpdateDto,
} from '../../api/generated/librarius';
import { AuthorNames } from '../author/AuthorNames';
import { seriesIdOf } from '../series/series';
import styles from './WishlistPage.module.css';
import { toast } from '../../shared/ui/toast';
import { apiUrl } from '../../shared/apiBase';
import { STATS_QUERIES } from '../../shared/statsQueries';
import { useToday } from '../../shared/today';

/** Number of wishes fetched per request. */
const PAGE_SIZE = 50;

/** The buckets, in the order the API sorts them: most urgent first. */
const PRIORITIES = ['PRIORITY', 'SOON', 'SOMEDAY'] as const;

type Priority = (typeof PRIORITIES)[number];

/** Badge colours; the label itself is keyed on the same priority. */
const PRIO: Record<Priority, string> = {
  PRIORITY: styles.priorityUrgent,
  SOON: styles.prioritySoon,
  SOMEDAY: styles.prioritySomeday,
};

/** A priority the front end does not know about would leave the wish with no bucket. */
function priorityOf(wish: WishlistItemDto): Priority {
  return PRIORITIES.find((p) => p === wish.priority) ?? 'SOON';
}

/** French money: the API carries a decimal, the interface shows a comma. */
function money(amount: number): string {
  return amount.toFixed(2).replace('.', ',');
}

/**
 * « 3 titres · estimé 25,50 € » — but never a budget of zero for titles that simply have
 * no price yet (#764): no known price reads « prix inconnus », a partial one says how many
 * prices it rests on. A missing `priced` (older payload) counts every title as priced.
 */
function budgetLine(
  t: TFunction,
  count: number,
  priced: number | undefined,
  total: number | undefined,
  amountKey: 'wishlist.estimated' | 'wishlist.price',
): string {
  const known = priced ?? count;
  const parts = [t('wishlist.titles', { count })];
  if (count > 0 && known === 0) parts.push(t('wishlist.unpriced'));
  else parts.push(t(amountKey, { price: money(total ?? 0) }));
  if (known > 0 && known < count) parts.push(t('wishlist.priced', { count: known, total: count }));
  return parts.join(' · ');
}

interface EditorProps {
  wish: WishlistItemDto;
  busy: boolean;
  onCancel: () => void;
  onSave: (data: WishlistUpdateDto) => void;
}

/**
 * Inline edit of a wish. Keeps its own draft, so cancelling costs nothing and typing a
 * price does not re-render the rest of the list.
 */
function WishEditor({ wish, busy, onCancel, onSave }: EditorProps) {
  const { t } = useTranslation();
  const [priority, setPriority] = useState<Priority>(priorityOf(wish));
  const [price, setPrice] = useState(wish.estimatedPrice != null ? money(wish.estimatedPrice) : '');
  const [note, setNote] = useState(wish.note ?? '');
  const priceErrorId = useId();

  // An empty field clears the price — the endpoint is a PUT, it replaces the three
  // fields. Anything else that is not a positive number blocks the save rather than
  // reaching the API as a clear the user never asked for.
  const typed = price.trim().replace(',', '.');
  const parsed = typed === '' ? undefined : Number(typed);
  const priceValid = parsed === undefined || (Number.isFinite(parsed) && parsed >= 0);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!priceValid) return;
    onSave({ priority, estimatedPrice: parsed, note: note.trim() || undefined });
  }

  const title = wish.book?.title ?? '—';
  // Labels that stay once the fields are filled (#779), and the title kept in view.
  return (
    <form className={styles.editor} onSubmit={submit} aria-label={t('wishlist.edit.of', { title })}>
      <p className={styles.bookTitle}>{title}</p>
      <Segmented<Priority>
        value={priority}
        onChange={setPriority}
        options={PRIORITIES.map((p) => ({ id: p, label: t(`wishlist.priority.${p}`) }))}
      />
      <label className={styles.editorField}>
        <span className={styles.editorLabel}>{t('wishlist.edit.price')}</span>
        <input
          value={price}
          inputMode="decimal"
          onChange={(e) => setPrice(e.target.value)}
          placeholder={t('wishlist.edit.pricePlaceholder')}
          aria-invalid={!priceValid}
          aria-describedby={priceValid ? undefined : priceErrorId}
          className={styles.editorInput}
        />
      </label>
      {!priceValid && (
        <p id={priceErrorId} className={styles.editorError}>
          {t('wishlist.edit.priceInvalid')}
        </p>
      )}
      <label className={styles.editorField}>
        <span className={styles.editorLabel}>{t('wishlist.edit.note')}</span>
        <input
          value={note}
          maxLength={512}
          onChange={(e) => setNote(e.target.value)}
          placeholder={t('wishlist.edit.notePlaceholder')}
          className={styles.editorInput}
        />
      </label>
      <div className={styles.editorActions}>
        <Button type="submit" size="compact" disabled={busy || !priceValid}>
          {t('wishlist.edit.save')}
          <Loading size="compact" pending={busy} />
        </Button>
        <Button type="button" variant="ghost" size="compact" onClick={onCancel}>
          {t('wishlist.edit.cancel')}
        </Button>
      </div>
    </form>
  );
}

function WishlistContent() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Searching the wishlist (#424): the server filters on title, authors and series, so the
  // count and the budget follow the search. The term lives in the URL, like Collection's.
  const { input: searchInput, setInput: setSearchInput, search } = useUrlSearch();
  // Books, manga or comics (#458), like the library's switch.
  const [kind, setKind] = useKindFilter();

  // The server pages the wishlist; the screen asks for the next page on demand.
  const {
    data,
    isPending: loading,
    isError,
    refetch,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useInfiniteQuery({
    // Marked so an infinite result never lands under the key of a plain page query,
    // while staying under the `/api/wishlist` prefix the mutations invalidate.
    queryKey: [...getGetApiWishlistQueryKey({ size: PAGE_SIZE, q: search || undefined, kind }), 'infinite'],
    queryFn: ({ pageParam }) =>
      getApiWishlist({ size: PAGE_SIZE, page: pageParam, q: search || undefined, kind }),
    // The previous results stay while a new search is answered: no flash of a spinner
    // on every keystroke.
    placeholderData: keepPreviousData,
    initialPageParam: 0,
    getNextPageParam: (last) => {
      const loaded = ((last.page ?? 0) + 1) * (last.size ?? PAGE_SIZE);
      return loaded < (last.total ?? 0) ? (last.page ?? 0) + 1 : undefined;
    },
  });

  // The series the reader already tracks, so a wish that is the next volume of one — the
  // common shape of a wishlist, owning tomes 1–5 and wanting the sixth — links back to it.
  // A wish that matches no known series (a standalone, or the first volume of a run not yet
  // started) simply stays unlinked.
  const { data: seriesList = [] } = useGetApiSeries();

  const items = useMemo(() => data?.pages.flatMap((p) => p.items ?? []) ?? [], [data]);
  const count = data?.pages[0]?.total ?? 0;
  // The budget covers the whole wishlist, not the loaded pages: it rides on the envelope
  // exactly like `total`, and is therefore read from the first page like it.
  const budget = data?.pages[0]?.budget;

  /** The list itself, which every write below changes. */
  const refreshWishlist = () =>
    void queryClient.invalidateQueries({ queryKey: getGetApiWishlistQueryKey() });

  const { mutate: removeItem } = useDeleteApiWishlistId({
    mutation: {
      onSuccess: () => {
        toast.info(t('toasts.wishRemoved'), 'delete');
        refreshWishlist();
        // A title of the library that pointed at the wish is no longer wanted (#411).
        void queryClient.invalidateQueries({ queryKey: getGetApiLibraryQueryKey() });
      },
      onError: () => setActionError(t('wishlist.errors.removeFailed')),
    },
  });

  const { mutate: updateItem, isPending: saving } = usePutApiWishlistId({
    mutation: {
      onSuccess: () => {
        setEditing(null);
        toast.success(t('toasts.wishUpdated'));
        refreshWishlist();
      },
      onError: () => setActionError(t('wishlist.errors.editFailed')),
    },
  });

  /** The library and the wishlist both moved, and so did the counters Home and the statistics read. */
  const refreshBoth = () => {
    refreshWishlist();
    void queryClient.invalidateQueries({ queryKey: getGetApiLibraryQueryKey() });
    void queryClient.invalidateQueries(STATS_QUERIES);
  };

  // « Annuler » after a purchase (#779): back to « Liste d'envies », which puts the edition
  // on the wishlist again and keeps whatever the title already carried.
  const { mutate: setOwnership } = usePutApiLibraryIdOwnership({
    mutation: {
      onSuccess: () => {
        toast.info(t('toasts.acquireUndone'), 'favorite');
        refreshBoth();
      },
      onError: () => toast.error(t('toasts.failed')),
    },
  });

  const { mutate: acquireItem } = usePostApiWishlistIdAcquire();
  // The reader's today, not UTC's (#787).
  const today = useToday();

  /** Bought today, and owned rather than read: the user said nothing more than that. */
  const acquire = (wish: WishlistItemDto) =>
    acquireItem(
      { id: wish.id!, data: { status: 'TO_READ', acquiredAt: today } },
      {
        onSuccess: (item) => {
          const itemId = (item as { id?: string } | undefined)?.id;
          toast.success(
            t('toasts.acquired', { title: wish.book?.title ?? '' }),
            'shopping_bag',
            itemId
              ? { label: t('common.undo'), onClick: () => setOwnership({ id: itemId, data: { ownership: 'WISHLIST' } }) }
              : undefined,
          );
          refreshBoth();
        },
        onError: () => setActionError(t('wishlist.errors.acquireFailed')),
      },
    );

  const startEditing = (id: string) => {
    setActionError(null);
    setEditing(id);
  };

  /**
   * Loaded wishes, bucketed by priority. The subtotal attached to a bucket is the
   * server's, so it covers the whole bucket even when only its first page is loaded.
   */
  const groups = useMemo(
    () =>
      PRIORITIES.map((priority) => ({
        priority,
        wishes: items.filter((w) => priorityOf(w) === priority),
        line: budget?.byPriority?.find((b) => b.priority === priority),
      })).filter((group) => group.wishes.length > 0),
    [items, budget],
  );

  const searchBar = (
    <>
      <SearchField value={searchInput} onChange={setSearchInput} label={t('wishlist.searchPlaceholder')} />
      <KindFilter value={kind} onChange={setKind} />
    </>
  );

  if (loading) return <>{searchBar}<Loading /></>;

  if (isError) {
    return <ErrorState message={t('wishlist.error')} onRetry={() => void refetch()} />;
  }

  // A search that matches nothing is not an empty wishlist: the field stays, and says so.
  if (items.length === 0 && (search || kind)) {
    return (
      <>
        {searchBar}
        <p className={styles.summary}>{search ? t('wishlist.noMatch', { q: search }) : t('wishlist.noKind')}</p>
      </>
    );
  }

  if (items.length === 0) {
    return (
      <EmptyState
        icon="favorite"
        iconSize={40}
        className={styles.empty}
        title={t('wishlist.empty.title')}
        description={t('wishlist.empty.description')}
        action={
          <Button variant="secondary" onClick={() => navigate('/discover')}>
            {t('wishlist.empty.action')}
          </Button>
        }
      />
    );
  }

  return (
    <>
      {searchBar}
      <p className={styles.summary}>
        {budgetLine(t, count, budget?.pricedCount, budget?.total, 'wishlist.estimated')}
      </p>

      {actionError && <ErrorState message={actionError} />}

      {/* Below --bp-tablet this is the single stacked column shipped today, one bucket
          under the next; past it the buckets that fit lay out side by side instead of
          each one running the whole width of a wide window — see `.groups` in the
          module CSS for how the column count follows the grid tokens without a media
          query of its own. */}
      <div className={styles.groups}>
        {groups.map((group) => (
          <section key={group.priority} className={styles.group}>
            <div className={styles.groupHeader}>
              <span className={`${styles.priority} ${PRIO[group.priority]}`}>
                {t(`wishlist.priority.${group.priority}`)}
              </span>
              <span className={styles.groupTotal}>
                {budgetLine(
                  t,
                  group.line?.count ?? group.wishes.length,
                  group.line?.pricedCount,
                  group.line?.total,
                  'wishlist.price',
                )}
              </span>
            </div>

            <div className={styles.list}>
              {group.wishes.map((w) => {
              const title = w.book?.title ?? '—';
              // Either the real cover, or a colour derived from the title.
              const thumbStyle = {
                background: w.book?.coverUrl
                  ? `center/cover no-repeat url(${apiUrl(w.book.coverUrl)})`
                  : colorFor(title),
              };
              // Resolved only when the wish is the next volume of a series already followed;
              // then the cover and the title lead to it, like every other title in the app.
              const seriesId = seriesIdOf(seriesList, w.book);
              const seriesLink = seriesId ? `/series/${seriesId}` : undefined;
              // Every other wish opens its book's fiche (#390), like a search result does.
              const fiche = fromBook(w.book);
              const link = seriesLink ?? catalogPath(fiche);
              const linkState = seriesLink ? undefined : { result: fiche };
              return (
                <div key={w.id} className={styles.row}>
                  <Link to={link} state={linkState} aria-label={title} className={styles.thumb} style={thumbStyle} />
                  {editing === w.id ? (
                    <WishEditor
                      wish={w}
                      busy={saving}
                      onCancel={() => setEditing(null)}
                      onSave={(update) => updateItem({ id: w.id!, data: update })}
                    />
                  ) : (
                    <div className={styles.body}>
                      <div className={styles.headline}>
                        <Link to={link} state={linkState} className={styles.bookTitle}>{title}</Link>
                        {w.estimatedPrice != null && (
                          <span className={styles.price}>
                            {t('wishlist.price', { price: money(w.estimatedPrice) })}
                          </span>
                        )}
                      </div>
                      {/* The publisher's price of a new copy (#421), beside the reader's own. */}
                      {w.book?.listPrice != null && (
                        <div className={styles.marketPrice}>
                          <Icon name="sell" size={14} color="var(--accent-deep)" />
                          {t('wishlist.marketPrice', { price: money(w.book.listPrice) })}
                        </div>
                      )}
                      <div className={styles.authors}><AuthorNames text={w.book?.authors} refs={w.book?.authorRefs} /></div>
                      {w.note && <p className={styles.note}>{w.note}</p>}

                      <div className={styles.rowActions}>
                        <button onClick={() => acquire(w)} className={styles.acquire}>
                          <Icon name="shopping_bag" size={16} color="var(--accent-deep)" />
                          {t('wishlist.acquire')}
                        </button>
                        <span className={styles.iconButtons}>
                          <button
                            onClick={() => startEditing(w.id!)}
                            aria-label={t('wishlist.edit.action')}
                            className={styles.iconButton}
                          >
                            <Icon name="edit" size={20} color="var(--faint)" />
                          </button>
                          <button
                            onClick={() => removeItem({ id: w.id! })}
                            aria-label={t('common.remove')}
                            className={styles.iconButton}
                          >
                            <Icon name="delete" size={20} color="var(--faint)" />
                          </button>
                        </span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
            </div>
          </section>
        ))}
      </div>

      <InfiniteMore
        className={styles.loadMore}
        hasMore={!!hasNextPage}
        loading={isFetchingNextPage}
        onMore={() => void fetchNextPage()}
        label={t('collection.loadMore', { loaded: items.length, total: count })}
      />
    </>
  );
}

export function WishlistPage() {
  const { t } = useTranslation();
  return (
    <Screen>
      <ScreenTitle className={styles.title}>{t('wishlist.title')}</ScreenTitle>
      <LoginGate prompt={t('auth.prompts.wishlist')}>
        <WishlistContent />
      </LoginGate>
    </Screen>
  );
}
