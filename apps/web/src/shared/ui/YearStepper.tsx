import { useTranslation } from 'react-i18next';
import { Icon } from './Icon';
import styles from './YearStepper.module.css';

/**
 * One year at a time, stepped with arrows (#658, #668), over the years offered — newest first,
 * as `offeredYears` gives them. An arrow is disabled at either end: nothing older, nothing newer.
 */
export function YearStepper({
  years,
  value,
  onChange,
}: {
  years: number[];
  value: number;
  onChange: (year: number) => void;
}) {
  const { t } = useTranslation();
  const shown = years.indexOf(value);
  const older = shown === -1 ? undefined : years[shown + 1];
  const newer = shown <= 0 ? undefined : years[shown - 1];
  return (
    <div className={styles.stepper}>
      <button
        type="button"
        className={styles.step}
        aria-label={t('stats.timeline.previousYear')}
        disabled={older == null}
        onClick={() => older != null && onChange(older)}
      >
        <Icon name="arrow_back" size={20} color="currentColor" />
      </button>
      <span className={styles.shown} aria-live="polite">{value}</span>
      <button
        type="button"
        className={styles.step}
        aria-label={t('stats.timeline.nextYear')}
        disabled={newer == null}
        onClick={() => newer != null && onChange(newer)}
      >
        <Icon name="arrow_forward" size={20} color="currentColor" />
      </button>
    </div>
  );
}
