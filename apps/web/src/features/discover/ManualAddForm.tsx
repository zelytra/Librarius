import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Button } from '../../shared/ui/primitives';
import { ErrorState, Loading } from '../../shared/ui/states';
import { Kind, usePostApiLibrary, usePostApiWishlist, type ManualBookDto } from '../../api/generated/librarius';
import { CoverPicture } from '../../shared/cover/CoverPicture';
import { coverErrorKey, uploadCover } from '../../shared/cover/uploadCover';
import { StatusPicker } from '../../shared/ui/StatusPicker';
import { addsToWishlistOnly } from '../../shared/statuses';
import { toast } from '../../shared/ui/toast';
import { DEFAULT_ADD_TARGET, libraryStatusOf, type AddTarget } from '../catalog/addTargets';
import { Field, FieldGrid, SelectField } from './fields';
import { detectIsbn } from './isbn';
import { ALL_KINDS, KIND_LABEL_KEY } from './medium';
import styles from './ManualAddForm.module.css';

/**
 * Manual entry of a title the catalogs do not carry — self-published, an old edition, a
 * fanzine. It posts the same `ManualBookDto` a catalog result is turned into, so a book
 * typed by hand lands in the collection with the same shape as one that was found.
 *
 * The form picks its own medium: Discover no longer has a screen-wide toggle to read one
 * from, and a title typed by hand can be any medium the taxonomy carries, not just the two
 * a catalogue provider currently answers for.
 */

interface ManualAddFormProps {
  onCancel: () => void;
  onAdded: (title: string) => void;
  /** The search that found nothing: it is the title meant, or its ISBN (#771). */
  initialQuery?: string;
}

/** A field left empty is absent, not zero: the API stores what it is given. */
function optionalNumber(value: string): number | undefined {
  const parsed = Number(value.trim());
  return value.trim() === '' || Number.isNaN(parsed) ? undefined : parsed;
}

function optionalText(value: string): string | undefined {
  return value.trim() === '' ? undefined : value.trim();
}

interface Draft {
  title: string;
  volumeNumber: string;
  isbn13: string;
  pageCount: string;
  coverUrl: string;
}

type DraftErrors = Partial<Record<keyof Draft, string>>;

const isWholeAtLeastOne = (value: string) => /^\d+$/.test(value.trim()) && Number(value.trim()) >= 1;

/**
 * The i18n keys of what the server would refuse (#771), checked before it is asked: pages and
 * volume from 1, an ISBN whose check digit holds, a cover served over https.
 */
function validate(draft: Draft): DraftErrors {
  const errors: DraftErrors = {};
  if (!draft.title.trim()) errors.title = 'discover.manual.errors.title';
  if (draft.volumeNumber.trim() && !isWholeAtLeastOne(draft.volumeNumber)) errors.volumeNumber = 'discover.manual.errors.volume';
  if (draft.isbn13.trim() && !detectIsbn(draft.isbn13)) errors.isbn13 = 'discover.manual.errors.isbn';
  if (draft.pageCount.trim() && !isWholeAtLeastOne(draft.pageCount)) errors.pageCount = 'discover.manual.errors.pageCount';
  if (draft.coverUrl.trim() && !/^https:\/\/\S+$/i.test(draft.coverUrl.trim())) errors.coverUrl = 'discover.manual.errors.coverUrl';
  return errors;
}

export function ManualAddForm({ onCancel, onAdded, initialQuery = '' }: ManualAddFormProps) {
  const { t } = useTranslation();
  const queryIsbn = detectIsbn(initialQuery);
  const [kind, setKind] = useState<Kind>(Kind.BOOK);
  const [title, setTitle] = useState(queryIsbn ? '' : initialQuery.trim());
  const [authors, setAuthors] = useState('');
  const [seriesTitle, setSeriesTitle] = useState('');
  const [volumeNumber, setVolumeNumber] = useState('');
  const [isbn13, setIsbn13] = useState(queryIsbn ?? '');
  const [publisher, setPublisher] = useState('');
  const [pageCount, setPageCount] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  // A cover chosen from the reader's pictures (#198), sent with the book.
  const [picture, setPicture] = useState<Blob | null>(null);
  const [uploading, setUploading] = useState(false);
  /** The i18n key of why the title could not be added. */
  const [failed, setFailed] = useState<string | null>(null);
  // The messages show once a send was tried, then follow what is typed.
  const [tried, setTried] = useState(false);
  const [target, setTarget] = useState<AddTarget>(DEFAULT_ADD_TARGET);

  const navigate = useNavigate();
  const { mutateAsync: addToLibrary, isPending: libraryPending } = usePostApiLibrary();
  const { mutateAsync: addToWishlist, isPending: wishPending } = usePostApiWishlist();
  const isPending = uploading || libraryPending || wishPending;

  const errors = validate({ title, volumeNumber, isbn13, pageCount, coverUrl: picture ? '' : coverUrl });
  const shown = (field: keyof Draft) => (tried && errors[field] ? t(errors[field]) : undefined);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (Object.keys(errors).length > 0) return;
    setFailed(null);
    let cover = optionalText(coverUrl);
    if (picture) {
      setUploading(true);
      try {
        cover = await uploadCover(picture);
      } catch (error) {
        setFailed(coverErrorKey(error));
        return;
      } finally {
        setUploading(false);
      }
    }
    const trimmed = title.trim();
    const book: ManualBookDto = {
      kind,
      title: trimmed,
      authors: optionalText(authors),
      seriesTitle: optionalText(seriesTitle),
      volumeNumber: optionalNumber(volumeNumber),
      isbn13: optionalText(isbn13),
      publisher: optionalText(publisher),
      pageCount: optionalNumber(pageCount),
      coverUrl: cover,
    };
    try {
      // Both status families, as the add sheet offers them (#411).
      if (addsToWishlistOnly(target.status, target.ownership)) {
        await addToWishlist({ data: { book, priority: 'SOON' } });
        toast.success(t('toasts.addedWishlist', { title: trimmed }), 'favorite');
      } else {
        const item = await addToLibrary({ data: { book, status: libraryStatusOf(target), ownership: target.ownership, format: target.format ?? undefined } });
        toast.success(t('toasts.addedLibrary', { title: trimmed }), 'library_books');
        // Added as read: its screen opens on the rating sheet (#594).
        if (target.status === 'READ' && item.id) {
          navigate(`/detail/${item.id}`, { state: { rate: true } });
          return;
        }
      }
      onAdded(trimmed);
    } catch {
      setFailed('discover.errors.addFailed');
      toast.error(t('toasts.failed'));
    }
  }

  return (
    // The messages are the form's own (#771), not the browser's bubbles.
    <form onSubmit={(e) => void onSubmit(e)} className={styles.form} noValidate>
      <h3 className={styles.heading}>{t('discover.manual.heading')}</h3>

      <Field label={t('discover.manual.title')} value={title} onChange={setTitle} required error={shown('title')} />
      <SelectField
        label={t('discover.manual.kind')}
        value={kind}
        onChange={(value) => setKind(value as Kind)}
        options={ALL_KINDS.map((k) => ({ value: k, label: t(KIND_LABEL_KEY[k]) }))}
      />
      <FieldGrid>
        <Field label={t('discover.manual.authors')} value={authors} onChange={setAuthors} />
        <Field label={t('discover.manual.series')} value={seriesTitle} onChange={setSeriesTitle} />
        <Field
          label={t('discover.manual.volume')}
          value={volumeNumber}
          onChange={setVolumeNumber}
          type="number"
          inputMode="numeric"
          error={shown('volumeNumber')}
        />
        <Field label={t('discover.manual.isbn')} value={isbn13} onChange={setIsbn13} error={shown('isbn13')} />
        <Field label={t('discover.manual.publisher')} value={publisher} onChange={setPublisher} />
        <Field
          label={t('discover.manual.pageCount')}
          value={pageCount}
          onChange={setPageCount}
          type="number"
          inputMode="numeric"
          error={shown('pageCount')}
        />
      </FieldGrid>
      <CoverPicture picture={picture} onChange={setPicture} />
      {!picture && (
        <Field
          label={t('discover.manual.coverUrl')}
          value={coverUrl}
          onChange={setCoverUrl}
          type="url"
          error={shown('coverUrl')}
        />
      )}

      <StatusPicker
        adding
        status={target.status}
        ownership={target.ownership}
        onStatus={(status) => setTarget((current) => ({ ...current, status }))}
        onClearStatus={() => setTarget((current) => ({ ...current, status: undefined }))}
        onOwnership={(ownership) => setTarget((current) => ({ ...current, ownership }))}
        format={target.format}
        onFormat={(format) => setTarget((current) => ({ ...current, format }))}
        disabled={isPending}
      />

      {failed && <ErrorState message={t(failed)} />}

      <div className={styles.actions}>
        <Button type="submit" disabled={isPending}>
          {t('discover.manual.submit')}
          <Loading size="compact" pending={isPending} />
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel}>
          {t('discover.manual.close')}
        </Button>
      </div>
    </form>
  );
}
