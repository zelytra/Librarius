import { useTranslation } from 'react-i18next';
import { Kind } from '../../api/generated/librarius';
import { KINDS } from '../kinds';
import { Chip } from './primitives';
import styles from './KindFilter.module.css';

/** The library's shelves (#458), and poetry, which a reader asked to tell apart (#818). */
const FILTERED: { id: Kind; labelKey: string }[] = [...KINDS, { id: Kind.POETRY, labelKey: 'collection.kinds.poetry' }];

/**
 * Narrows a list to books, manga, comics or poetry (#458, #818): the to-read pile, the
 * wishlist and the stats calendar offer it, with "Tout" first since a pile mixes kinds.
 */
export function KindFilter({ value, onChange }: { value: Kind | undefined; onChange: (kind: Kind | undefined) => void }) {
  const { t } = useTranslation();
  return (
    <div className={`scroll-x ${styles.row}`} role="group" aria-label={t('kindFilter.label')}>
      <Chip selected={!value} onClick={() => onChange(undefined)}>
        {t('kindFilter.all')}
      </Chip>
      {FILTERED.map((k) => (
        <Chip key={k.id} selected={value === k.id} onClick={() => onChange(k.id)}>
          {t(k.labelKey)}
        </Chip>
      ))}
    </div>
  );
}
