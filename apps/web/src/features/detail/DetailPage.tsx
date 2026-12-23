import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { useQueryClient } from '@tanstack/react-query';
import { LoginGate } from '../../shared/LoginGate';
import { apiErrorStatus } from '../../shared/apiClient';
import { Icon } from '../../shared/ui/Icon';
import { Cover } from '../../shared/ui/Cover';
import { colorFor } from '../../shared/ui/coverPalette';
import { Button } from '../../shared/ui/primitives';
import { EmptyState, ErrorState, Loading } from '../../shared/ui/states';
import { activeLanguage } from '../../i18n/languages';
import {
  getGetApiLibraryIdQueryKey,
  getGetApiSeriesIdQueryKey,
  getGetApiSeriesQueryKey,
  getGetApiLibraryQueryKey,
  getGetApiWishlistQueryKey,
  getGetApiWorksIdEditionsQueryKey,
  useGetApiCategories,
  useDeleteApiLibraryId,
  useGetApiLibraryId,
  useGetApiWorksIdEditions,
  usePutApiLibraryIdEdition,
  usePutApiLibraryIdOwnership,
  usePutApiLibraryIdFormat,
  usePutApiLibraryIdLanguage,
  usePutApiLibraryIdKind,
  usePostApiLibraryIdEdition,
  type EditionChoiceDto,
  usePutApiLibraryIdProgress,
  usePutApiLibraryIdRank,
  usePutApiLibraryIdCategories,
  usePutApiLibraryIdReview,
  useGetApiWorksIdReviews,
  type EditionDto,
  type LibraryItemDto,
  type ProgressDto,
  type ReviewDto,
} from '../../api/generated/librarius';
import { AuthorNames } from '../author/AuthorNames';
import { ReportButton } from '../report/ReportButton';
import { CatalogEditButton } from '../catalogEdit/CatalogEditButton';
import { SaleLinks } from '../catalogEdit/SaleLinks';
import { CategoryChoice } from './CategoryChoice';
import { CategorySheet } from './CategorySheet';

import { OutcomeSheet, type Outcome, type OutcomeChoice } from './OutcomeSheet';
import { StarRating } from './StarRating';
import { ReadersReviews } from '../reviews/ReadersReviews';
import { FriendsOnWork } from '../reviews/FriendsOnWork';
import { ExternalRatings } from '../reviews/ExternalOpinions';
import { ReadingLanguage } from './ReadingLanguage';
import { useToday } from '../../shared/today';
import styles from './DetailPage.module.css';
import { STATS_QUERIES } from '../../shared/statsQueries';
import { StatusPicker } from '../../shared/ui/StatusPicker';
import { apiUrl } from '../../shared/apiBase';
import { toast } from '../../shared/ui/toast';
import { Modal } from '../../shared/ui/Modal';
import {
  formatLabelKey,
  kindLabelKey,
  ownershipLabelKey,
  statusLabelKey,
  type BookFormat,
  type BookKind,
  type Ownership,
  type ReadingStatus,
} from '../../shared/statuses';

/** Past this many of the reader's own categories, they move to a sheet (#762). */
const INLINE_CATEGORIES = 8;

/** Opacity suffixes of the wash drawn behind the top of the screen. */
const WASH_FROM = 'aa';
const WASH_TO = '00';

/** What the progress form holds while it is being edited — strings, as inputs give them. */
interface ProgressDraft {
  page: string;
  percent: string;
  startedAt: string;
  finishedAt: string;
}

const EMPTY_DRAFT: ProgressDraft = { page: '', percent: '', startedAt: '', finishedAt: '' };

function draftOf(item: LibraryItemDto): ProgressDraft {
  const p = item.progress;
  if (!p) return EMPTY_DRAFT;
  return {
    page: p.currentPage != null ? String(p.currentPage) : '',
    percent: p.percent != null ? String(p.percent) : '',
    startedAt: p.startedAt ?? '',
    finishedAt: p.finishedAt ?? '',
  };
}

/** The position as the API takes it: an empty field is the absence of a value, not a zero. */
function payloadOf(draft: ProgressDraft): ProgressDto {
  return {
    currentPage: draft.page === '' ? undefined : Number(draft.page),
    percent: draft.percent === '' ? undefined : Number(draft.percent),
    startedAt: draft.startedAt || undefined,
    finishedAt: draft.finishedAt || undefined,
  };
}

/**
 * Why a draft cannot be stored, as an i18n key, or null when it can (#808, #809): the API
 * refuses a negative position, a date after today and a finish before the start, and a
 * refusal read « try again in a moment », which never helps.
 */
function draftError(draft: ProgressDraft, today: string): string | null {
  if (Number(draft.page) < 0 || Number(draft.percent) < 0) return 'detail.progress.negative';
  if ((draft.startedAt && draft.startedAt > today) || (draft.finishedAt && draft.finishedAt > today)) {
    return 'detail.progress.future';
  }
  if (draft.startedAt && draft.finishedAt && draft.finishedAt < draft.startedAt) return 'detail.progress.finishBeforeStart';
  return null;
}

function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/**
 * The two halves of a position, each derived from the other. Page 120 of a 300-page book
 * is 40 %, and the field the user is not typing in follows along — the server applies the
 * very same rule on save, so what is shown while typing is what ends up stored.
 */
function percentFrom(page: string, total: number | null): string {
  if (page === '' || total == null || total <= 0) return '';
  return String(clampPercent(Math.round((Number(page) * 100) / total)));
}

function pageFrom(percent: string, total: number | null): string {
  if (percent === '' || total == null || total <= 0) return '';
  return String(Math.round((clampPercent(Number(percent)) * total) / 100));
}

/**
 * Where the reader stands, and the two ways of saying it.
 *
 * <p>The form is seeded from the item and re-seeded whenever the server value changes —
 * after a save, or after the status buttons complete a book. An identical refetch leaves
 * what is being typed alone.
 */
function ProgressSection({
  item,
  saving,
  onSave,
}: {
  item: LibraryItemDto;
  saving: boolean;
  onSave: (data: ProgressDto) => void;
}) {
  const { t } = useTranslation();
  const today = useToday();
  const total = item.book?.pageCount ?? null;
  const [error, setError] = useState<string | null>(null);

  const save = () => {
    const refused = draftError(draft, today);
    setError(refused);
    if (!refused) onSave(payloadOf(draft));
  };

  const signature = JSON.stringify(item.progress ?? null);
  const [draft, setDraft] = useState(() => draftOf(item));
  const [synced, setSynced] = useState(signature);
  if (synced !== signature) {
    setSynced(signature);
    setDraft(draftOf(item));
  }

  const percent = draft.percent === '' ? 0 : clampPercent(Number(draft.percent));
  const summary = draft.percent === ''
    ? t('detail.progress.summaryEmpty')
    : total != null
      ? t('detail.progress.summary', { percent, page: draft.page || 0, total })
      : t('detail.progress.summaryPercent', { percent });

  return (
    <section className={styles.progress}>
      <h3 className={styles.sectionTitle}>{t('detail.progress.title')}</h3>

      {/* The fill is the value itself, so its width can only be inline. */}
      <div className={styles.progressTrack}>
        <div className={styles.progressFill} style={{ width: `${percent}%` }} />
      </div>
      <div className={styles.progressSummary}>{summary}</div>

      <div className={styles.fieldRow}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('detail.progress.page')}</span>
          <span className={styles.fieldInputRow}>
            <input
              type="number"
              min={0}
              max={total ?? undefined}
              value={draft.page}
              aria-label={t('detail.progress.page')}
              className={styles.fieldInput}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  page: e.target.value,
                  percent: total != null ? percentFrom(e.target.value, total) : d.percent,
                }))
              }
            />
            {total != null && (
              <span className={styles.fieldUnit}>{t('detail.progress.outOf', { total })}</span>
            )}
          </span>
        </label>

        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('detail.progress.percent')}</span>
          <span className={styles.fieldInputRow}>
            <input
              type="number"
              min={0}
              max={100}
              value={draft.percent}
              aria-label={t('detail.progress.percent')}
              className={styles.fieldInput}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  percent: e.target.value,
                  page: total != null ? pageFrom(e.target.value, total) : d.page,
                }))
              }
            />
            <span className={styles.fieldUnit}>{t('detail.progress.percentUnit')}</span>
          </span>
        </label>
      </div>

      <div className={styles.fieldRow}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('detail.progress.startedAt')}</span>
          <input
            type="date"
            value={draft.startedAt}
            max={draft.finishedAt && draft.finishedAt < today ? draft.finishedAt : today}
            aria-label={t('detail.progress.startedAt')}
            className={styles.fieldInput}
            onChange={(e) => setDraft((d) => ({ ...d, startedAt: e.target.value }))}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>{t('detail.progress.finishedAt')}</span>
          <input
            type="date"
            value={draft.finishedAt}
            min={draft.startedAt || undefined}
            max={today}
            aria-label={t('detail.progress.finishedAt')}
            className={styles.fieldInput}
            onChange={(e) => setDraft((d) => ({ ...d, finishedAt: e.target.value }))}
          />
        </label>
      </div>
      {/* An import that knew the month alone (#651): said as a month, until the reader gives a day. */}
      {item.progress?.finishedMonthOnly && item.progress.finishedAt && draft.finishedAt === item.progress.finishedAt && (
        <p className={styles.progressSummary}>
          {t('detail.progress.monthOnly', {
            month: new Date(`${item.progress.finishedAt}T00:00:00Z`).toLocaleDateString(activeLanguage(), {
              timeZone: 'UTC', month: 'long', year: 'numeric',
            }),
          })}
        </p>
      )}

      {/* This section has a single control, so the indicator belongs on it. The status
          buttons at the foot of the screen write through the same endpoint, and light it
          up too: marking a title read *is* saving a position. */}
      {error && (
        <p className={styles.progressError} role="alert">
          {t(error)}
        </p>
      )}
      <Button variant="secondary" size="block" onClick={save}>
        {t('detail.progress.save')}
        <Loading size="compact" pending={saving} />
      </Button>
    </section>
  );
}

/**
 * The private half of a title: a rating out of five and free-text notes.
 *
 * <p>Both are saved optimistically — the star fills in as it is clicked rather than after
 * the round trip — and the screen tells the user, in as many words, that neither leaves
 * their account.
 */
function ReviewSection({
  item,
  saving,
  onSave,
}: {
  item: LibraryItemDto;
  saving: boolean;
  onSave: (data: ReviewDto) => void;
}) {
  const { t } = useTranslation();
  const rating = item.rating ?? 0;
  const stored = item.review ?? '';

  const [review, setReview] = useState(stored);
  const [synced, setSynced] = useState(stored);
  if (synced !== stored) {
    setSynced(stored);
    setReview(stored);
  }

  return (
    <section className={styles.review}>
      {/* Five stars and a text area all write here, so the indicator sits on the heading
          rather than on any one of them. The rating is painted optimistically; this is
          what says the round trip behind it is still running. */}
      <h3 className={styles.sectionTitle}>
        {t('detail.review.title')}
        <Loading size="compact" pending={saving} />
      </h3>
      {/* Every click saves. The same five stars are drawn inside the end-of-reading sheet,
          where they feed a draft instead — hence the shared control. */}
      <StarRating
        value={rating}
        onRate={(next) => onSave({ rating: next, review: review || undefined })}
      />

      <textarea
        value={review}
        rows={4}
        placeholder={t('detail.review.placeholder')}
        aria-label={t('detail.review.title')}
        className={styles.reviewInput}
        onChange={(e) => setReview(e.target.value)}
        onBlur={() => {
          if (review !== stored) onSave({ rating: item.rating ?? undefined, review: review || undefined });
        }}
      />
      {/* Shared or private (#205): private stays the default, and the note says which. */}
      <label className={styles.shareToggle}>
        <input
          type="checkbox"
          checked={Boolean(item.reviewShared)}
          onChange={(e) =>
            onSave({ rating: item.rating ?? undefined, review: review || undefined, shared: e.target.checked })
          }
        />
        {t('detail.review.share')}
      </label>
      <p className={styles.privateNote}>
        {t(item.reviewShared ? 'detail.review.sharedNote' : 'detail.review.private')}
      </p>
    </section>
  );
}

/**
 * Language of an edition, named rather than coded: providers hand back `fre`, `fr` or
 * `eng`, which mean nothing on a shelf. An unknown code is shown as it came — better a raw
 * code than a language silently dropped.
 */
function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([activeLanguage()], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** Month and year of a release, the precision a reader actually compares editions on. */
function releaseLabel(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return date;
  return new Intl.DateTimeFormat(activeLanguage(), { year: 'numeric', month: 'long' }).format(parsed);
}

/** The identity of an edition on one line: who published it, in what language and shape. */
function editionLabel(edition: EditionDto, unknown: string): string {
  const parts = [
    edition.publisher,
    edition.language ? languageName(edition.language) : undefined,
    edition.format,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : unknown;
}

/**
 * An edition's cover, or the book placeholder when it has none or it fails to load (#768) —
 * the browser's broken-image icon showed on this row only.
 */
function EditionThumb({ url }: { url?: string }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (!url || failed === url) return <Icon name="menu_book" size={18} color="var(--faint)" />;
  return (
    <img
      src={apiUrl(url)}
      // eslint-disable-next-line no-restricted-syntax -- empty alt, not user-facing text
      alt=""
      loading="lazy"
      onError={() => setFailed(url)}
    />
  );
}

/**
 * The reader's own edition in a sentence (#760): « Ton édition : éditeur inconnu, ISBN 978… »
 * rather than « l'édition Éditeur inconnu », which read as the edition's name.
 */
function yourEdition(edition: EditionDto, t: TFunction): string {
  const label = editionLabel(edition, t('detail.editions.unknownPublisherInline'));
  return edition.isbn13 ? `${label}, ${t('detail.editions.isbn', { isbn: edition.isbn13 })}` : label;
}

/**
 * The other editions of the same work, and the way to say which one is on the shelf.
 *
 * <p>The section only exists when the catalog knows more than one edition — most works are
 * known in a single one, and an "other editions" heading over an empty list says nothing.
 * An edition already in the collection is named as such instead of being offered: owning
 * the same edition twice is what `UNIQUE(user, edition)` forbids, and a button the server
 * would refuse is worse than no button.
 *
 * <p>A work sourced from a provider also lists the printings that provider knows and nobody
 * here entered (#197). Those are catalog data, not rows: they carry no `id`, so they are
 * shown for what they add — another printing, another cover — without the "I own this"
 * action, which moves the collection onto an edition that exists as a row.
 */
/** How many other editions show before « voir plus ». */
const EDITIONS_SHOWN = 3;

function EditionsSection({
  item,
  onChoose,
  onChooseNew,
  switching,
  error,
}: {
  item: LibraryItemDto;
  onChoose: (editionId: string) => void;
  /** An edition that is not a row yet — a provider's, or one described by hand (#445). */
  onChooseNew: (edition: EditionChoiceDto) => void;
  switching: boolean;
  error: string | null;
}) {
  const { t } = useTranslation();
  // The hook disables itself on an empty identifier, so a book whose payload predates
  // `workId` simply shows no section rather than firing a request for `/works//editions`.
  const { data: editions = [] } = useGetApiWorksIdEditions(item.book?.workId ?? '');

  const current = item.book?.editionId;
  const others = editions.filter((edition) => edition.id !== current);
  // Always offered (#445): with no other edition known, the reader can still describe theirs.
  const [describing, setDescribing] = useState(false);

  const mine = editions.find((edition) => edition.id === current);
  const unknown = t('detail.editions.unknownPublisher');
  // A few at first (#485): a work with many printings would otherwise fill the screen.
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? others : others.slice(0, EDITIONS_SHOWN);

  return (
    <section className={styles.editions}>
      {/* One button per row, any of which can be the one running: the heading is the only
          place that speaks for the section as a whole. */}
      <h3 className={styles.sectionTitle}>
        {t('detail.editions.title')}
        <Loading size="compact" pending={switching} />
      </h3>
      {mine && (
        <p className={styles.editionsHint}>
          {t('detail.editions.yours', { edition: yourEdition(mine, t) })}
        </p>
      )}

      <ul className={styles.editionList}>
        {shown.map((edition, index) => {
          const label = editionLabel(edition, unknown);
          const meta = [
            edition.pageCount != null
              ? t('detail.editions.pages', { pages: edition.pageCount })
              : undefined,
            edition.releaseDate ? releaseLabel(edition.releaseDate) : undefined,
            edition.isbn13 ? t('detail.editions.isbn', { isbn: edition.isbn13 }) : undefined,
          ].filter(Boolean);

          return (
            // A provider edition has no `id`, so it falls back to its ISBN or its position for
            // a stable key — several may share the empty publisher label.
            <li key={edition.id ?? edition.isbn13 ?? `provider-${index}`} className={styles.edition}>
              {/* The cover tells a printing apart at a glance (#485); the name beside it says
                  the rest, so the picture stays decorative. */}
              <div className={styles.editionCover}>
                <EditionThumb url={edition.coverUrl} />
              </div>
              <div className={styles.editionBody}>
                <div className={styles.editionLabel}>{label}</div>
                {meta.length > 0 && <div className={styles.editionMeta}>{meta.join(' · ')}</div>}
              </div>
              {edition.owned ? (
                <div className={styles.editionOwned}>{t('detail.editions.alreadyOwned')}</div>
              ) : edition.id ? (
                <Button
                  variant="secondary"
                  size="compact"
                  className={styles.editionChoose}
                  aria-label={t('detail.editions.chooseAria', { edition: label })}
                  onClick={() => onChoose(edition.id!)}
                >
                  {t('detail.editions.chooseShort')}
                </Button>
              ) : (
                // A provider's printing (#445): chosen, it becomes an edition of this work.
                <Button
                  variant="secondary"
                  size="compact"
                  className={styles.editionChoose}
                  aria-label={t('detail.editions.chooseAria', { edition: label })}
                  onClick={() =>
                    onChooseNew({
                      isbn13: edition.isbn13,
                      publisher: edition.publisher,
                      language: edition.language,
                      pageCount: edition.pageCount,
                      coverUrl: edition.coverUrl,
                      format: edition.format,
                      releaseDate: edition.releaseDate,
                    })
                  }
                >
                  {t('detail.editions.chooseShort')}
                </Button>
              )}
            </li>
          );
        })}
      </ul>
      {others.length > shown.length && (
        <Button variant="ghost" size="compact" onClick={() => setShowAll(true)}>
          {t('detail.editions.more', { count: others.length - shown.length })}
        </Button>
      )}

      {others.length === 0 && <p className={styles.editionsHint}>{t('detail.editions.noOther')}</p>}
      {describing ? (
        <EditionForm
          onCancel={() => setDescribing(false)}
          onSubmit={(edition) => {
            onChooseNew(edition);
            setDescribing(false);
          }}
        />
      ) : (
        <Button variant="ghost" size="compact" onClick={() => setDescribing(true)}>
          <Icon name="add" size={16} color="var(--ink-soft)" />
          {t('detail.editions.describe')}
        </Button>
      )}

      {error && <p className={styles.editionsError}>{error}</p>}
      {/* Says what the switch does to the position, because it is not obvious: a page
          number does not survive a change of pagination, a percentage does. */}
      <p className={styles.editionsNote}>{t('detail.editions.keepsProgress')}</p>
    </section>
  );
}

/** The reader describes their edition by hand (#445): publisher, ISBN, pages, year. */
function EditionForm({ onSubmit, onCancel }: { onSubmit: (edition: EditionChoiceDto) => void; onCancel: () => void }) {
  const { t } = useTranslation();
  const [publisher, setPublisher] = useState('');
  const [isbn, setIsbn] = useState('');
  const [pages, setPages] = useState('');
  const [year, setYear] = useState('');
  const count = Number(pages);
  const releaseYear = Number(year);
  const valid = (publisher.trim() || isbn.trim()) && (pages === '' || (count > 0 && count < 100_000));
  return (
    <form
      className={styles.editionForm}
      onSubmit={(e) => {
        e.preventDefault();
        if (!valid) return;
        onSubmit({
          publisher: publisher.trim() || undefined,
          isbn13: isbn.replace(/[^0-9Xx]/g, '') || undefined,
          pageCount: pages === '' ? undefined : count,
          releaseDate: year.length === 4 && releaseYear > 1400 ? `${year}-01-01` : undefined,
        });
      }}
    >
      <input className={styles.priceInput} value={publisher} onChange={(e) => setPublisher(e.target.value)} aria-label={t('detail.editions.form.publisher')} placeholder={t('detail.editions.form.publisher')} />
      <input className={styles.priceInput} value={isbn} onChange={(e) => setIsbn(e.target.value)} inputMode="numeric" aria-label={t('detail.editions.form.isbn')} placeholder={t('detail.editions.form.isbn')} />
      <input className={styles.priceInput} value={pages} onChange={(e) => setPages(e.target.value.replace(/\D/g, ''))} inputMode="numeric" aria-label={t('detail.editions.form.pages')} placeholder={t('detail.editions.form.pages')} />
      <input className={styles.priceInput} value={year} onChange={(e) => setYear(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" aria-label={t('detail.editions.form.year')} placeholder={t('detail.editions.form.year')} />
      <div className={styles.priceRow}>
        <Button type="submit" size="compact" disabled={!valid}>
          {t('detail.editions.form.save')}
        </Button>
        <Button type="button" variant="ghost" size="compact" onClick={onCancel}>
          {t('detail.price.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** A price as a French screen writes it, « 14,95 € ». */
function euros(amount: number): string {
  return amount.toLocaleString(activeLanguage(), { style: 'currency', currency: 'EUR' });
}

/**
 * The publisher's price of a new copy, as the shared record knows it (#421). Read-only since
 * #636: a price is corrected for everyone through « Proposer une modification ». Nothing when
 * no price is known.
 */
function PriceSection({ item }: { item: LibraryItemDto }) {
  const { t } = useTranslation();
  const market = item.book?.listPrice ?? null;
  if (market == null) return null;
  return (
    <section className={styles.price}>
      <h3 className={styles.sectionTitle}>{t('detail.price.title')}</h3>
      <div className={styles.priceValue}>{euros(market)}</div>
      {/* Which ISBN the figure is for (#772): a price only ever rides on an exact match. */}
      <div className={styles.priceSource}>
        {item.book?.isbn13 ? t('detail.price.marketIsbn', { isbn: item.book.isbn13 }) : t('detail.price.market')}
      </div>
      <p className={styles.privateNote}>{t('detail.price.shared')}</p>
    </section>
  );
}

/**
 * Removing an owned title from the library (#400), behind a second tap: the title, its
 * readings, its rating and its review go with it. The catalog fiche stays.
 */
function RemoveFromLibrary({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const { mutate: remove, isPending, isError } = useDeleteApiLibraryId({
    mutation: {
      onSuccess: () => {
        toast.info(t('toasts.removed'), 'delete');
        void queryClient.invalidateQueries({ queryKey: getGetApiLibraryQueryKey() });
        void queryClient.invalidateQueries(STATS_QUERIES);
        navigate('/collection', { replace: true });
      },
    },
  });

  return (
    <div className={styles.removeRow}>
      {!confirming ? (
        <button type="button" className={styles.removeButton} onClick={() => setConfirming(true)}>
          <Icon name="delete" size={16} color="var(--rose)" />
          {t('detail.remove.start')}
        </button>
      ) : (
        <div className={styles.removeConfirm} role="group" aria-label={t('detail.remove.start')}>
          <p className={styles.removeWarning}>{t('detail.remove.warning')}</p>
          <div className={styles.removeActions}>
            <Button variant="secondary" size="compact" onClick={() => setConfirming(false)} disabled={isPending}>
              {t('detail.remove.cancel')}
            </Button>
            <Button size="compact" onClick={() => remove({ id })} disabled={isPending}>
              {t(isPending ? 'common.working' : 'detail.remove.confirm')}
            </Button>
          </div>
          {isError && <p className={styles.removeWarning}>{t('detail.remove.failed')}</p>}
        </div>
      )}
    </div>
  );
}

function DetailContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  // One request for one title. The collection is paginated, so the item is no longer
  // guaranteed to be in a cached page — and a deep link never had it. Its own cache
  // entry also means the screen keeps working when the user reloads on this URL.
  const { data: item = null, isPending: loading, isError, error, refetch } = useGetApiLibraryId(id);
  const { data: cats = [] } = useGetApiCategories();
  // The series a volume belongs to, when the user has one: `BookView` carries the series
  // title but no identifier, so the link is resolved against their own series.
  // The run the book is filed in, by id (#817): a title match missed runs labelled otherwise.
  const seriesId = item?.book?.seriesId;
  // The item names its rank by code; the picker and `PUT /rank` both speak identifiers.
  const filedUnder = cats.find((c) => c.code === item?.rankCode)?.id;
  // One rank among the built-in shelves, any number of the reader's own categories (#646).
  const rankShelves = cats.filter((c) => c.builtin);
  const ownCategories = cats.filter((c) => !c.builtin);
  const filedIn = ownCategories.filter((c) => item?.categoryCodes?.includes(c.code ?? '')).map((c) => c.id ?? '');

  const workId = item?.book?.workId;
  // Waits for the item: an empty identifier would ask for `/works//reviews` and get a 404 (#623).
  const readersReviews = useGetApiWorksIdReviews(workId ?? '', { query: { enabled: Boolean(workId) } });
  const [editionError, setEditionError] = useState<string | null>(null);
  /** Which end-of-reading sheet is open, if any. Null is the ordinary state of the screen. */
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /** A finished reading about to be started again, waiting for the reader's yes (#788). */
  const [rereading, setRereading] = useState(false);
  /** The finished reading a re-read replaced, which the next toast offers to put back (#788). */
  const replacedReading = useRef<ProgressDto | null>(null);
  // A title just added as read arrives with `rate` (#594): its end-of-reading sheet opens once,
  // and the flag is dropped from the entry so a back or a reload does not open it again.
  const location = useLocation();
  const rateOnArrival = (location.state as { rate?: boolean } | null)?.rate === true;
  useEffect(() => {
    if (!rateOnArrival || item?.status !== 'READ') return;
    setOutcome('READ');
    // '.' is this same route: the state is dropped without building a URL out of `location`.
    navigate('.', { replace: true, state: null });
  }, [rateOnArrival, item?.status, navigate]);

  // A change of edition changes the cover the series screens draw too (#480).
  const invalidateSeries = () => {
    void queryClient.invalidateQueries({ queryKey: getGetApiSeriesQueryKey() });
    if (seriesId) void queryClient.invalidateQueries({ queryKey: getGetApiSeriesIdQueryKey(seriesId) });
  };

  const invalidateLibrary = () => {
    // The item has its own cache entry, whose key is not a prefix of the collection's:
    // invalidating the list alone would leave this very screen showing a stale rank.
    void queryClient.invalidateQueries({ queryKey: getGetApiLibraryIdQueryKey(id) });
    void queryClient.invalidateQueries({ queryKey: getGetApiLibraryQueryKey() });
    void queryClient.invalidateQueries(STATS_QUERIES);
  };

  // Every write says how it went (#413): the change is announced once the server has it,
  // and a failure is said rather than left to a control that silently springs back.
  const failed = () => toast.error(t('toasts.failed'));
  const { mutate: mutateCategories, isPending: categoriesSaving } = usePutApiLibraryIdCategories({
    mutation: {
      onSuccess: () => {
        toast.success(t('toasts.categoriesSaved'), 'military_tech');
        invalidateLibrary();
      },
      onError: failed,
    },
  });
  const { mutate: mutateRank, isPending: rankSaving } = usePutApiLibraryIdRank({
    mutation: {
      onSuccess: (_data, { data }) => {
        const label = cats.find((c) => c.id === data.categoryId)?.label;
        toast.success(label ? t('toasts.rank', { rank: label }) : t('toasts.rankCleared'), 'military_tech');
        invalidateLibrary();
      },
      onError: failed,
    },
  });
  const { mutate: mutateProgress, isPending: progressSaving } = usePutApiLibraryIdProgress({
    mutation: {
      onSuccess: (_data, { id: itemId, data }) => {
        const replaced = replacedReading.current;
        replacedReading.current = null;
        toast.success(
          data.status ? t('toasts.status', { status: t(statusLabelKey(data.status)) }) : t('toasts.progress'),
          data.status === 'READ' ? 'check_circle' : 'auto_stories',
          // Undoing a re-read sends the finished reading back as it was: status, dates and all.
          replaced ? { label: t('common.undo'), onClick: () => mutateProgress({ id: itemId, data: replaced }) } : undefined,
        );
        invalidateLibrary();
      },
      onError: () => {
        replacedReading.current = null;
        failed();
      },
    },
  });
  const { mutate: mutateFormat, isPending: formatSaving } = usePutApiLibraryIdFormat({
    mutation: {
      onSuccess: (_data, { data }) => {
        toast.success(
          data.format ? t('toasts.format', { format: t(formatLabelKey(data.format)) }) : t('toasts.formatCleared'),
          'book_2',
        );
        invalidateLibrary();
      },
      onError: failed,
    },
  });
  const { mutate: mutateLanguage, isPending: languageSaving } = usePutApiLibraryIdLanguage({
    mutation: {
      onSuccess: () => {
        toast.success(t('toasts.language'), 'translate');
        invalidateLibrary();
      },
      onError: failed,
    },
  });
  const { mutate: mutateKind, isPending: kindSaving } = usePutApiLibraryIdKind({
    mutation: {
      onSuccess: (_data, { data }) => {
        toast.success(t('toasts.kind', { kind: t(kindLabelKey(data.kind)) }), 'category');
        invalidateLibrary();
      },
      onError: failed,
    },
  });
  const { mutate: mutateNewEdition, isPending: newEditionSaving } = usePostApiLibraryIdEdition({
    mutation: {
      onSuccess: () => {
        setEditionError(null);
        toast.success(t('toasts.edition'), 'book_2');
        invalidateLibrary();
        invalidateSeries();
        if (workId) {
          void queryClient.invalidateQueries({ queryKey: getGetApiWorksIdEditionsQueryKey(workId) });
        }
      },
      onError: (failure) =>
        setEditionError(t(apiErrorStatus(failure) === 409 ? 'detail.editions.alreadyOwnedError' : 'detail.editions.error')),
    },
  });
  const { mutate: mutateOwnership, isPending: ownershipSaving } = usePutApiLibraryIdOwnership({
    mutation: {
      onSuccess: (_data, { data }) => {
        toast.success(t('toasts.ownership', { ownership: t(ownershipLabelKey(data.ownership)) }), 'collections_bookmark');
        invalidateLibrary();
        // WISHLIST puts the edition on the wishlist and any other value takes it off.
        void queryClient.invalidateQueries({ queryKey: getGetApiWishlistQueryKey() });
      },
      onError: failed,
    },
  });
  const { mutate: mutateReview, isPending: reviewSaving } = usePutApiLibraryIdReview({
    mutation: {
      // Painted before the round trip: a star that only lights up once the server has
      // answered feels broken on a slow connection. The invalidation then reconciles
      // with what was actually stored.
      onMutate: ({ data }) => {
        queryClient.setQueryData<LibraryItemDto>(getGetApiLibraryIdQueryKey(id), (prev) =>
          prev
            ? {
                ...prev,
                rating: data.rating,
                review: data.review,
                reviewShared: data.shared ?? prev.reviewShared,
              }
            : prev);
      },
      onSuccess: (_data, { data }) => {
        toast.success(
          data.rating != null && data.rating !== item?.rating
            ? t('toasts.rating', { rating: data.rating.toLocaleString(activeLanguage()) })
            : t('toasts.review'),
          'star',
        );
      },
      onError: failed,
      onSettled: invalidateLibrary,
    },
  });

  const { mutate: mutateEdition, isPending: editionSwitching } = usePutApiLibraryIdEdition({
    mutation: {
      onSuccess: () => {
        setEditionError(null);
        toast.success(t('toasts.edition'), 'book_2');
        invalidateLibrary();
        invalidateSeries();
        // The `owned` flags of the list have just moved, and so has the edition the
        // section calls "yours".
        if (workId) {
          void queryClient.invalidateQueries({
            queryKey: getGetApiWorksIdEditionsQueryKey(workId),
          });
        }
      },
      // A 409 is the one refusal the user can act on: that edition is already on their
      // shelf, under another entry. Anything else is an outage, and says so.
      onError: (failure) =>
        setEditionError(t(apiErrorStatus(failure) === 409
          ? 'detail.editions.alreadyOwnedError'
          : 'detail.editions.error')),
    },
  });

  function assignRank(categoryId?: string) {
    mutateRank({ id, data: { categoryId } });
  }

  function toggleCategory(categoryId: string) {
    const categoryIds = filedIn.includes(categoryId)
      ? filedIn.filter((filed) => filed !== categoryId)
      : [...filedIn, categoryId];
    mutateCategories({ id, data: { categoryIds } });
  }

  /**
   * Flips the status, handing the stored position back untouched: the payload replaces
   * the progress as a whole, so dropping it here would wipe the dates the user entered.
   * The server fills in what the transition implies — the start date, or 100 % and the
   * finish date, or, on an abandonment, the date alone. Handing the position back matters
   * most there: the page the reader stopped on is the whole point of that status, and the
   * server keeps whatever it is sent rather than completing it.
   */
  function setStatus(status: ReadingStatus, onRecorded?: () => void) {
    const p = item?.progress;
    mutateProgress(
      {
        id,
        data: {
          status,
          currentPage: p?.currentPage,
          percent: p?.percent,
          startedAt: p?.startedAt,
          finishedAt: p?.finishedAt,
        },
      },
      { onSuccess: onRecorded },
    );
  }

  /**
   * Ending a reading: the transition is recorded first, and the sheet asking for a rating
   * and a shelf opens on top of it once the server has taken it.
   *
   * <p>That order is what makes both questions optional. Opening the sheet first and
   * flipping the status on confirmation would turn "mark as read" into a two-step form,
   * and a reader who closes it — or the tab — would have marked nothing at all. Waiting
   * for the round trip also means a failed flip is not celebrated: the sheet appears only
   * over a status that was really stored.
   */
  function endReading(status: Outcome) {
    setStatus(status, () => setOutcome(status));
  }

  /**
   * A reading status picked on the status chips (#411): finishing or giving up goes through
   * the end-of-reading sheet like the buttons below; the two others are a plain transition.
   */
  function pickStatus(status: ReadingStatus) {
    if (status === 'READ' || status === 'ABANDONED') endReading(status);
    // Starting a finished book again replaces its reading (#392): asked first (#788).
    else if (status === 'READING' && item?.status === 'READ' && item.progress?.finishedAt) setRereading(true);
    else setStatus(status);
  }

  /**
   * The chosen status tapped off (#815): the title goes back on the pile, which is where a
   * book stands that is neither being read, read nor given up. The server clears the reading
   * it leaves, so that reading is kept for the toast's « Annuler », as a re-read's is.
   */
  function clearStatus() {
    if (!item || item.status === 'TO_READ') return;
    const p = item.progress;
    replacedReading.current = {
      status: item.status as ProgressDto['status'],
      currentPage: p?.currentPage,
      percent: p?.percent,
      startedAt: p?.startedAt,
      finishedAt: p?.finishedAt,
    };
    setStatus('TO_READ');
  }

  /** The re-read, confirmed: the reading it replaces is kept for the toast's « Annuler ». */
  function readAgain() {
    const p = item?.progress;
    replacedReading.current = {
      status: 'READ',
      currentPage: p?.currentPage,
      percent: p?.percent,
      startedAt: p?.startedAt,
      finishedAt: p?.finishedAt,
    };
    setRereading(false);
    setStatus('READING');
  }

  /** The reading a re-read would replace, in words: « du 25 novembre au 3 décembre 2026 ». */
  function replacedSpan(): string {
    const p = item?.progress;
    const date = (value: string, options: Intl.DateTimeFormatOptions) =>
      new Date(`${value}T00:00:00Z`).toLocaleDateString(activeLanguage(), { timeZone: 'UTC', ...options });
    const finished = p?.finishedMonthOnly
      ? date(p.finishedAt!, { month: 'long', year: 'numeric' })
      : date(p!.finishedAt!, { day: 'numeric', month: 'long', year: 'numeric' });
    if (!p?.startedAt || p.finishedMonthOnly) return t('detail.reread.finished', { date: finished });
    return t('detail.reread.span', { from: date(p.startedAt, { day: 'numeric', month: 'long' }), to: finished });
  }

  /**
   * What the sheet came back with. Each half is written only if it differs from what the
   * title already carries, so confirming a sheet nobody touched is not two pointless
   * requests — and skipping it is none at all.
   */
  function applyOutcome({ rating, categoryId, categoryIds, startedAt, finishedAt }: OutcomeChoice) {
    // The dates, when the sheet carried them and they moved (#594): the finish was recorded
    // already, this only corrects when the reading began and ended.
    const p = item?.progress;
    if ((startedAt !== undefined || finishedAt !== undefined)
      && (startedAt !== (p?.startedAt ?? undefined) || finishedAt !== (p?.finishedAt ?? undefined))) {
      mutateProgress({
        id,
        data: { status: 'READ', currentPage: p?.currentPage, percent: p?.percent, startedAt, finishedAt },
      });
    }
    if (rating !== (item?.rating ?? undefined)) {
      // The review endpoint replaces both halves, so the text has to be handed back.
      mutateReview({ id, data: { rating, review: item?.review || undefined } });
    }
    if (categoryId !== filedUnder) assignRank(categoryId);
    // The reader's own categories (#692), compared as a set: the order they were pressed in
    // is not a change.
    if (categoryIds.length !== filedIn.length || categoryIds.some((c) => !filedIn.includes(c))) {
      mutateCategories({ id, data: { categoryIds } });
    }
    setOutcome(null);
  }

  if (loading) return <Loading />;

  // A 404 is the normal answer for an unknown identifier — or for one belonging to
  // another user. That is an absence, not an outage: no point offering a retry.
  const notFound = apiErrorStatus(error) === 404;
  if (isError && !notFound) {
    return <ErrorState message={t('detail.error')} onRetry={() => void refetch()} />;
  }
  if (!item) {
    return (
      <EmptyState
        icon="search_off"
        className={styles.notFound}
        title={t('detail.notFound')}
        action={
          <Button variant="secondary" onClick={() => navigate(-1)}>
            {t('common.back')}
          </Button>
        }
      />
    );
  }

  const b = item.book!;
  const title = b.title ?? '—';
  const color = colorFor(title);
  // A title nobody has opened has nothing to show yet; the buttons below start it. A title
  // given up on has plenty: the position it was given up at is the point of the status.
  const tracking = item.status !== 'TO_READ' || item.progress != null;

  const abandoned = item.status === 'ABANDONED';
  // Giving up is only ever a move away from a book still in play.
  const givingUpPossible = item.status === 'TO_READ' || item.status === 'READING';
  // Picking a book up again is the ordinary move to READING, so the primary button is the
  // same one; only what it is called changes, "commencer" being wrong twice over here.
  const startLabel = item.status === 'READING'
    ? 'detail.reading'
    : abandoned
      ? 'detail.resumeReading'
      : 'detail.startReading';

  return (
    <div className={styles.page}>
      {/* The wash is tinted with the cover colour, so it lives on the element. */}
      <div
        className={styles.wash}
        style={{ background: `linear-gradient(180deg, ${color}${WASH_FROM}, ${color}${WASH_TO})` }}
      />
      <div className={styles.body}>
        <div className={`sticky-back ${styles.backRow}`}>
          <button onClick={() => navigate(-1)} aria-label={t('common.back')} className={styles.backButton}>
            <Icon name="arrow_back" size={24} color="var(--overlay-ink)" />
          </button>
        </div>

        <div className={styles.coverRow}>
          <Cover variant="hero" title={title} imageUrl={b.coverUrl} />
        </div>

        <div className={styles.heading}>
          <h2 className={styles.title}>{title}</h2>
          <div className={styles.authors}>
            <AuthorNames text={b.authors} refs={b.authorRefs} />
          </div>
          <div className={styles.genres}>
            {b.genres || t(b.kind === 'MANGA' ? 'detail.kind.manga' : 'detail.kind.book')}
          </div>
        </div>

        <div className={styles.stats}>
          <Stat
            value={b.pageCount != null ? `${b.pageCountEstimated ? '≈ ' : ''}${b.pageCount}` : '—'}
            label={t(b.pageCountEstimated ? 'detail.pagesEstimated' : 'detail.pages')}
          />
          <Stat
            value={b.seriesTitle || t('detail.standalone')}
            label={t('detail.series')}
            grow
            // A book in the library makes its run visible to its reader, so the id always opens.
            onClick={seriesId ? () => navigate(`/series/${seriesId}`) : undefined}
            last={b.originalYear == null}
          />
          {/* Left out with no year (#760): a bare « — » over « sorti » read as broken. */}
          {b.originalYear != null && <Stat value={String(b.originalYear)} label={t('detail.released')} last />}
        </div>

        {/* The two status families (#411), each one tap away. */}
        <section className={styles.statuses} aria-label={t('detail.statuses')}>
          <h3 className={styles.sectionTitle}>
            {t('detail.statuses')}
            {/* The ownership's own wait; a reading status rides on the progress endpoint,
                whose indicator is the progress section's. */}
            <Loading size="compact" pending={ownershipSaving} />
          </h3>
          <StatusPicker
            status={item.status as ReadingStatus}
            ownership={(item.ownership ?? 'OWNED') as Ownership}
            onStatus={pickStatus}
            onClearStatus={clearStatus}
            onOwnership={(ownership) => mutateOwnership({ id, data: { ownership } })}
            format={(item.format ?? null) as BookFormat | null}
            onFormat={(format) => mutateFormat({ id, data: { format: format ?? undefined } })}
            kind={b.kind as BookKind}
            onKind={(kind) => mutateKind({ id, data: { kind } })}
            disabled={progressSaving || ownershipSaving || formatSaving || kindSaving}
          />
          <ReadingLanguage
            value={item.language ?? null}
            disabled={languageSaving}
            onChange={(language) => mutateLanguage({ id, data: language ? { language } : {} })}
          />
        </section>

        {b.synopsis && (
          <>
            <h3 className={styles.sectionTitle}>{t('detail.summary')}</h3>
            <p className={styles.synopsis}>{b.synopsis}</p>
          </>
        )}

        {tracking && (
          <ProgressSection
            item={item}
            saving={progressSaving}
            onSave={(data) => mutateProgress({ id, data })}
          />
        )}

        {/* Below the reading progress since #637. */}
        <EditionsSection
          item={item}
          error={editionError}
          switching={editionSwitching || newEditionSaving}
          onChoose={(editionId) => mutateEdition({ id, data: { editionId } })}
          onChooseNew={(edition) => mutateNewEdition({ id, data: edition })}
        />

        <PriceSection item={item} />

        <ReviewSection
          item={item}
          saving={reviewSaving}
          onSave={(data) => mutateReview({ id, data })}
        />

        {/* What the readers the caller can see shared about this book (#207). */}
        <FriendsOnWork workId={workId} />
        <ReadersReviews data={readersReviews.data} loading={readersReviews.isPending && Boolean(workId)} />
        <ExternalRatings workId={workId} />

        {/* Every button in the row writes the same rank, so the heading carries the
            indicator for all of them — the same rule as the review and the editions
            above. */}
        <h3 className={styles.rankTitle}>
          {t('detail.ranking')}
          <Loading size="compact" pending={rankSaving} />
        </h3>
        <div className={styles.rankSection}>
          <CategoryChoice categories={rankShelves} label={t('detail.ranking')} selectedId={filedUnder} onSelect={assignRank} />
        </div>

        <h3 className={styles.rankTitle}>
          {t('detail.myCategories')}
          <Loading size="compact" pending={categoriesSaving} />
        </h3>
        <div className={styles.rankSection}>
          {ownCategories.length > INLINE_CATEGORIES ? (
            <CategorySheet
              categories={ownCategories}
              label={t('detail.myCategories')}
              selectedIds={filedIn}
              onToggle={toggleCategory}
            />
          ) : ownCategories.length > 0 ? (
            <CategoryChoice
              categories={ownCategories}
              label={t('detail.myCategories')}
              selectedIds={filedIn}
              onToggle={toggleCategory}
            />
          ) : (
            <p className={styles.categoriesEmpty}>
              {t('detail.noOwnCategories')}{' '}
              <Link to="/categories" className={styles.categoriesLink}>{t('detail.createCategory')}</Link>
            </p>
          )}
        </div>

        {/* The state itself, said in words: nothing else on the screen distinguishes a
            title given up on from one being read — the progress bar shows the same 40 %,
            which is exactly the position the abandonment preserved. */}
        {abandoned && <p className={styles.abandonedNote}>{t('detail.abandonedNote')}</p>}

        <div className={styles.actions}>
          {item.status !== 'READ' && (
            <Button variant="primary" size="lg" onClick={() => setStatus('READING')}>
              <Icon name="auto_stories" size={20} fill color="var(--on-accent-fill)" />
              {t(startLabel)}
            </Button>
          )}
          {/* Only the transition opens the sheet. Pressing "✓ Lu" on a title already read
              re-sends the status, as it always has, and asks nothing: the guided moment
              belongs to the moment the book is finished, not to every later tap. */}
          <Button
            variant="secondary"
            size="block"
            onClick={() => (item.status === 'READ' ? setStatus('READ') : endReading('READ'))}
          >
            {t(item.status === 'READ' ? 'detail.read' : 'detail.markAsRead')}
          </Button>
          {/* Offered on what can still be given up on, and on nothing else: a title read
              to the end was not abandoned, and one already abandoned has nowhere to go. */}
          {givingUpPossible && (
            <Button variant="secondary" size="block" onClick={() => endReading('ABANDONED')}>
              {t('detail.giveUp')}
            </Button>
          )}
          {/* A finished book has a reading sheet to print (#412). */}
          {item.status === 'READ' && (
            <Button variant="secondary" size="block" onClick={() => navigate(`/detail/${id}/fiche`)}>
              <Icon name="print" size={18} color="var(--ink-soft)" />
              {t('sheet.open')}
            </Button>
          )}
        </div>

        {/* Flagging a data error is about the shared work, not the private ownership row:
            the report targets the catalog `work`, which every reader of this title shares.
            A payload predating `workId` simply shows nothing to report. */}
        {b.editionId && <SaleLinks editionId={b.editionId} />}

        {/* Correcting the shared record (#618) sits beside reporting an error in it. */}
        {(b.workId || b.editionId) && (
          <div className={styles.reportRow}>
            {b.editionId && <CatalogEditButton targetType="EDITION" targetId={b.editionId} />}
            {b.workId && <ReportButton targetType="WORK" targetId={b.workId} />}
          </div>
        )}

        <RemoveFromLibrary id={id} />
      </div>

      {rereading && (
        <Modal title={t('detail.reread.title')} onClose={() => setRereading(false)}>
          <p>{replacedSpan()}</p>
          <div className={styles.rereadActions}>
            <Button variant="secondary" onClick={() => setRereading(false)}>
              {t('common.cancel')}
            </Button>
            <Button variant="primary" onClick={readAgain}>
              {t('detail.reread.confirm')}
            </Button>
          </div>
        </Modal>
      )}

      {outcome && (
        <OutcomeSheet
          // The draft is seeded on mount. Keying on the transition is what guarantees a
          // sheet opened for the other one starts from that one's shelf, rather than from
          // the draft the previous opening left behind.
          key={outcome}
          outcome={outcome}
          item={item}
          // Every shelf: the sheet offers the built-ins as the rank and the reader's own as
          // categories (#646, #692).
          categories={cats}
          onConfirm={applyOutcome}
          onSkip={() => setOutcome(null)}
          onPrintSheet={
            outcome === 'READ'
              ? (choice) => {
                  applyOutcome(choice);
                  navigate(`/detail/${id}/fiche`);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/** One cell of the stat strip. With an `onClick` it becomes the way into that stat. */
function Stat({
  value,
  label,
  grow,
  last,
  onClick,
}: {
  value: string;
  label: string;
  grow?: boolean;
  last?: boolean;
  onClick?: () => void;
}) {
  const className = [styles.stat, grow && styles.statGrow, last && styles.statLast]
    .filter(Boolean)
    .join(' ');
  const body = (
    <>
      <div className={`${styles.statValue} ${grow ? styles.statValueGrow : ''}`}>{value}</div>
      <div className={styles.statLabel}>{label}</div>
    </>
  );

  if (!onClick) return <div className={className}>{body}</div>;
  return (
    <button type="button" onClick={onClick} className={`${className} ${styles.statLink}`}>
      {body}
    </button>
  );
}

export function DetailPage() {
  const { t } = useTranslation();
  const { id = '' } = useParams();
  return (
    <LoginGate prompt={t('auth.prompts.detail')}>
      <DetailContent id={id} />
    </LoginGate>
  );
}
