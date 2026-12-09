import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CategoryDto } from '../../api/generated/librarius';
import { Chip } from '../../shared/ui/primitives';
import { Modal } from '../../shared/ui/Modal';
import { SearchField } from '../../shared/ui/SearchField';
import styles from './CategoryFilter.module.css';

/** Past this many, the sheet offers a search over its list. */
const SEARCHABLE_FROM = 8;

/**
 * One chip standing for a whole family of categories — the built-in ranks, or the reader's
 * own — that opens a sheet to pick one (#762). Twenty-two categories used to be twenty-two
 * chips, seven rows of them on a tablet before the first book. The chip names the category
 * in force, so the active filter stays visible on the row.
 */
export function CategoryFilter({
  label,
  icon,
  categories,
  activeCode,
  onPick,
}: {
  label: string;
  icon: string;
  categories: CategoryDto[];
  /** The code of the category filtering the shelf, when it is one of these. */
  activeCode: string | undefined;
  onPick: (code: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const active = categories.find((c) => c.code === activeCode);
  const folded = query.trim().toLocaleLowerCase();
  const listed = folded ? categories.filter((c) => (c.label ?? '').toLocaleLowerCase().includes(folded)) : categories;

  const close = () => {
    setOpen(false);
    setQuery('');
  };

  return (
    <>
      <Chip selected={Boolean(active)} dotColor={active?.color} icon={active ? undefined : icon} onClick={() => setOpen(true)}>
        {active?.label ?? label}
      </Chip>
      {open && (
        <Modal title={label} onClose={close}>
          {categories.length > SEARCHABLE_FROM && (
            <SearchField value={query} onChange={setQuery} label={t('collection.categoryFilter.search')} />
          )}
          {listed.length === 0 ? (
            <p className={styles.none}>{t('collection.categoryFilter.none')}</p>
          ) : (
            <ul className={styles.list}>
              {listed.map((c) => (
                <li key={c.id}>
                  <button
                    type="button"
                    aria-pressed={c.code === activeCode}
                    className={styles.option}
                    onClick={() => {
                      onPick(c.code!);
                      close();
                    }}
                  >
                    {c.color && <span className={styles.dot} style={{ background: c.color }} />}
                    {c.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Modal>
      )}
    </>
  );
}
