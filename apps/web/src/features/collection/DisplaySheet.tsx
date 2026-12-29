import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Icon } from '../../shared/ui/Icon';
import { Modal } from '../../shared/ui/Modal';
import { Button, Chip, Segmented } from '../../shared/ui/primitives';
import styles from './DisplaySheet.module.css';

interface Option<T extends string> {
  id: T;
  label: string;
}

/**
 * How the shelf is laid out — its sort and its layout — behind the one button beside the search
 * (#862). Set once and kept in the URL, the two controls held as many rows of the screen as the
 * covers did. A choice applies at once and leaves the sheet open: the two are often changed
 * together.
 */
export function DisplaySheet<S extends string, L extends string>({
  sorts,
  sort,
  onSort,
  layouts,
  layout,
  onLayout,
  onNewView,
  onClose,
}: {
  sorts: Option<S>[];
  sort: S;
  onSort: (sort: S) => void;
  layouts: Option<L>[];
  layout: L;
  onLayout: (layout: L) => void;
  /** Saves what the screen shows as a view (#451): these are the settings a view retains. */
  onNewView: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Modal title={t('collection.display.title')} onClose={onClose}>
      <Group title={t('collection.sortBy')}>
        <div className={styles.sorts}>
          {sorts.map((s) => (
            <Chip key={s.id} selected={s.id === sort} onClick={() => onSort(s.id)}>
              {s.label}
            </Chip>
          ))}
        </div>
      </Group>
      <Group title={t('collection.display.layout')}>
        <Segmented<L> value={layout} onChange={onLayout} options={layouts} />
      </Group>
      <Button variant="secondary" onClick={onNewView}>
        <Icon name="add" size={18} color="var(--accent-deep)" />
        {t('views.new')}
      </Button>
    </Modal>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className={styles.title}>{title}</h3>
      {children}
    </section>
  );
}
