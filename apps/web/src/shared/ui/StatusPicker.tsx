import { useTranslation } from 'react-i18next';
import { Icon } from './Icon';
import {
  FORMATS,
  KINDS,
  kindLabelKey,
  type BookKind,
  formatLabelKey,
  type BookFormat,
  OWNERSHIPS,
  READING_STATUSES,
  ownershipLabelKey,
  statusLabelKey,
  type Ownership,
  type ReadingStatus,
} from '../statuses';
import styles from './StatusPicker.module.css';

interface ChipGroupProps<T extends string> {
  label: string;
  options: { id: T; icon: string }[];
  value: T | undefined;
  labelOf: (id: T) => string;
  onChange: (id: T) => void;
  disabled?: boolean;
  /** Tapping the chosen chip again clears the choice — for an optional family. */
  onClear?: () => void;
  /** Said beside the label, e.g. that the family is optional. */
  note?: string;
}

/** One family of statuses as a row of chips; the chosen one pops when it is picked. */
function ChipGroup<T extends string>({ label, options, value, labelOf, onChange, disabled, onClear, note }: ChipGroupProps<T>) {
  return (
    <div className={styles.group}>
      <span className={styles.groupLabel}>
        {label}
        {note && <span className={styles.groupNote}>{note}</span>}
      </span>
      <div className={styles.chips} role="radiogroup" aria-label={label}>
        {options.map((option) => {
          const on = option.id === value;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={disabled}
              onClick={() => {
                if (!on) onChange(option.id);
                else onClear?.();
              }}
              className={`${styles.chip} ${on ? styles.chipOn : ''}`}
            >
              <Icon name={option.icon} size={17} color={on ? 'var(--on-accent-fill)' : 'var(--muted)'} />
              {labelOf(option.id)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * The two status families of a title (#411) side by side: the reading status and the
 * ownership. Used on Detail, in the add sheet and on the scan screen.
 */
export function StatusPicker({
  status,
  ownership,
  onStatus,
  onOwnership,
  disabled,
  format,
  onFormat,
  kind,
  onKind,
  adding,
  onClearStatus,
}: {
  status: ReadingStatus | undefined;
  ownership: Ownership | undefined;
  onStatus: (status: ReadingStatus) => void;
  onOwnership: (ownership: Ownership) => void;
  disabled?: boolean;
  /** The format of the copy (#447), shown when `onFormat` is given; null when unsaid. */
  format?: BookFormat | null;
  onFormat?: (format: BookFormat | null) => void;
  /** The kind the title is filed under (#454), shown when `onKind` is given. */
  kind?: BookKind;
  onKind?: (kind: BookKind) => void;
  /**
   * The picker chooses how a title is added (#779): « Liste d'envies » then makes a wish,
   * which has no reading status, so the reading group goes and the status is cleared (#804).
   */
  adding?: boolean;
  /**
   * Makes the reading status optional (#804), as it is for an add: nothing needs choosing, the
   * chosen one is tapped off again, and choosing « Liste d'envies » clears it.
   */
  onClearStatus?: () => void;
}) {
  const { t } = useTranslation();
  const wishOnly = adding && ownership === 'WISHLIST';
  return (
    <div className={styles.picker}>
      {!wishOnly && (
        <ChipGroup
          label={t('statuses.readingTitle')}
          options={READING_STATUSES}
          value={status}
          labelOf={(id) => t(statusLabelKey(id))}
          onChange={onStatus}
          onClear={onClearStatus}
          note={onClearStatus ? t('statuses.optional') : undefined}
          disabled={disabled}
        />
      )}
      <ChipGroup
        label={t('statuses.ownershipTitle')}
        options={OWNERSHIPS}
        value={ownership}
        labelOf={(id) => t(ownershipLabelKey(id))}
        onChange={(next) => {
          if (adding && next === 'WISHLIST') onClearStatus?.();
          onOwnership(next);
        }}
        disabled={disabled}
      />
      {ownership && <p className={styles.hint}>{t(`statuses.ownershipHint.${ownership}`)}</p>}
      {onFormat && (
        <ChipGroup
          label={t('statuses.formatTitle')}
          options={FORMATS}
          value={format ?? undefined}
          labelOf={(id) => t(formatLabelKey(id))}
          onChange={onFormat}
          onClear={() => onFormat(null)}
          disabled={disabled}
        />
      )}
      {onKind && (
        <ChipGroup
          label={t('statuses.kindTitle')}
          options={KINDS}
          value={kind}
          labelOf={(id) => t(kindLabelKey(id))}
          onChange={onKind}
          disabled={disabled}
        />
      )}
    </div>
  );
}
