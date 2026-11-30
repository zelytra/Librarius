import { useTranslation } from 'react-i18next';
import { Icon } from '../../shared/ui/Icon';
import { CATEGORY_PALETTE } from './categoryPalette';
import { medalInk } from '../../shared/ui/medalInk';
import styles from './CategoriesPage.module.css';

/**
 * One swatch per colour of the palette, a radio group, then a colour of the reader's own
 * (#657): the browser's colour picker, shown as the picked swatch when the colour is none of
 * the palette's.
 */
export function ColorPicker({
  value,
  onChange,
  label,
}: {
  value: string;
  onChange: (color: string) => void;
  label: string;
}) {
  const { t } = useTranslation();
  const custom = !CATEGORY_PALETTE.some(({ color }) => color.toLowerCase() === value.toLowerCase());
  return (
    <div className={styles.palette}>
      <div role="radiogroup" aria-label={label} className={styles.swatches}>
        {CATEGORY_PALETTE.map(({ color, nameKey }) => {
          const picked = color.toLowerCase() === value.toLowerCase();
          return (
            <button
              key={color}
              type="button"
              role="radio"
              aria-checked={picked}
              aria-label={t(nameKey)}
              title={t(nameKey)}
              className={styles.swatch}
              // The colour is the swatch's whole point: it cannot come from a stylesheet.
              style={{ background: color }}
              onClick={() => onChange(color)}
            >
              {picked && <Icon name="check_circle" size={18} color="#fff" />}
            </button>
          );
        })}
      </div>
      <label
        className={`${styles.swatch} ${styles.customSwatch}`}
        data-picked={custom || undefined}
        title={t('categories.colors.custom')}
        style={custom ? { background: value } : undefined}
      >
        <input
          type="color"
          className={styles.colorInput}
          aria-label={t('categories.customColor', { label })}
          value={value.toLowerCase()}
          onChange={(e) => onChange(e.target.value)}
        />
        <Icon name={custom ? 'check_circle' : 'add'} size={18} color={custom ? medalInk(value) : 'var(--ink-soft)'} />
      </label>
    </div>
  );
}
