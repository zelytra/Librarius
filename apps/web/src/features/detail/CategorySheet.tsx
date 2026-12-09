import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CategoryDto } from '../../api/generated/librarius';
import { Button } from '../../shared/ui/primitives';
import { Modal } from '../../shared/ui/Modal';
import { SearchField } from '../../shared/ui/SearchField';
import { CategoryChoice } from './CategoryChoice';
import styles from './CategorySheet.module.css';

/**
 * The reader's own categories when there are too many to lay out as chips (#762): the title
 * shows the ones it is filed in, and the whole list waits in a sheet with a search, where
 * each one toggles as it does inline.
 */
export function CategorySheet({
  categories,
  label,
  selectedIds,
  onToggle,
}: {
  categories: CategoryDto[];
  label: string;
  selectedIds: string[];
  onToggle: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const filed = categories.filter((c) => selectedIds.includes(c.id ?? ''));
  const folded = query.trim().toLocaleLowerCase();
  const listed = folded ? categories.filter((c) => (c.label ?? '').toLocaleLowerCase().includes(folded)) : categories;

  return (
    <>
      {filed.length > 0 && <CategoryChoice categories={filed} label={label} selectedIds={selectedIds} onToggle={onToggle} />}
      <Button variant="secondary" size="compact" onClick={() => setOpen(true)}>
        {t('detail.chooseCategories')}
      </Button>
      {open && (
        <Modal
          title={label}
          onClose={() => {
            setOpen(false);
            setQuery('');
          }}
        >
          <SearchField value={query} onChange={setQuery} label={t('collection.categoryFilter.search')} />
          <div className={styles.list}>
            {listed.length === 0 ? (
              <p className={styles.none}>{t('collection.categoryFilter.none')}</p>
            ) : (
              <CategoryChoice categories={listed} selectedIds={selectedIds} onToggle={onToggle} />
            )}
          </div>
        </Modal>
      )}
    </>
  );
}
