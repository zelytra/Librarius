import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../shared/ui/Icon';
import { Button } from '../../shared/ui/primitives';
import { StatusPicker } from '../../shared/ui/StatusPicker';
import { BookCover } from '../../shared/ui/BookCover';
import type { LibraryMatchDto } from '../../api/generated/librarius';
import { DEFAULT_ADD_TARGET, type AddTarget } from './addTargets';
import { heldStatus } from './libraryMatches';
import styles from './AddButton.module.css';

/**
 * The one way to add a title (#399): a single "Ajouter" button, then a sheet asking where it
 * goes — its reading status and whether the reader has it (#411), owned and on the to-read
 * pile by default. Every screen that adds a title from the catalog uses it, so the choice
 * reads the same everywhere.
 */
/** What the sheet names at its top (#757): on a phone it covers the result that was tapped. */
export interface AddedBook {
  title?: string;
  coverUrl?: string;
  volumeNumber?: number;
}

export function AddButton({
  onAdd,
  compact = false,
  book,
  held,
}: {
  /** Files the title; a rejection is reported by the caller and keeps the sheet open. */
  onAdd: (target: AddTarget) => Promise<void>;
  /** The small form a search result uses; the default spans its block. */
  compact?: boolean;
  book?: AddedBook;
  /** The reader's own copy of this volume, when they hold one: the sheet warns (#757). */
  held?: LibraryMatchDto;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      {compact ? (
        <button type="button" className={styles.compact} onClick={() => setOpen(true)}>
          <Icon name="add" size={16} color="var(--on-accent-fill)" />
          {t('add.open')}
        </button>
      ) : (
        <Button size="block" onClick={() => setOpen(true)}>
          <Icon name="add" size={18} color="var(--on-accent-fill)" />
          {t('add.open')}
        </Button>
      )}
      {open && <AddSheet onAdd={onAdd} onClose={() => setOpen(false)} book={book} held={held} />}
    </>
  );
}

function AddSheet({ onAdd, onClose, book, held }: {
  onAdd: (target: AddTarget) => Promise<void>;
  onClose: () => void;
  book?: AddedBook;
  held?: LibraryMatchDto;
}) {
  const { t } = useTranslation();
  const headingId = useId();
  const panel = useRef<HTMLDivElement>(null);
  // Owned and on the to-read pile: a title one adds is most often one just bought.
  const [target, setTarget] = useState<AddTarget>(DEFAULT_ADD_TARGET);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    panel.current?.focus();
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function confirm() {
    setPending(true);
    try {
      await onAdd(target);
      onClose();
    } catch {
      setPending(false);
    }
  }

  return (
    <div className={styles.scrim} onClick={onClose}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={headingId}
        tabIndex={-1}
        className={styles.panel}
        onClick={(event) => event.stopPropagation()}
      >
        <h3 id={headingId} className={styles.title}>
          {t('add.title')}
        </h3>
        {book?.title && (
          <div className={styles.book}>
            <BookCover
              color="var(--accent-soft)"
              imageUrl={book.coverUrl}
              width={44}
              height={64}
              radius={6}
            />
            <div>
              <p className={styles.bookTitle}>{book.title}</p>
              {book.volumeNumber != null && (
                <p className={styles.bookVolume}>{t('add.volume', { number: book.volumeNumber })}</p>
              )}
            </div>
          </div>
        )}
        {held && (
          <p className={styles.warning} role="note">
            <Icon name="info" size={18} color="var(--warning-ink)" />
            {t(held.match === 'TITLE' ? 'add.warningTitle' : 'add.warning', { status: heldStatus(held, t) })}
          </p>
        )}
        <div className={styles.choices}>
          <StatusPicker
            adding
            status={target.status}
            ownership={target.ownership}
            onStatus={(status) => setTarget((current) => ({ ...current, status }))}
            onClearStatus={() => setTarget((current) => ({ ...current, status: undefined }))}
            onOwnership={(ownership) => setTarget((current) => ({ ...current, ownership }))}
            format={target.format}
            onFormat={(format) => setTarget((current) => ({ ...current, format }))}
            disabled={pending}
          />
        </div>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={onClose} disabled={pending}>
            {t('add.cancel')}
          </Button>
          <Button onClick={() => void confirm()} disabled={pending}>
            {t(pending ? 'common.working' : 'add.confirm')}
          </Button>
        </div>
      </div>
    </div>
  );
}
