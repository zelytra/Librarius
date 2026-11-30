import { activeLanguage } from '../../i18n/languages';

// Apart from `readingSheet.ts`, which the first payload carries for the sheet theme.
/** A date as the sheet prints it, « 3 février 2025 »; the raw value when it is not a date. */
export function formatDate(value: string | undefined | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return new Intl.DateTimeFormat(activeLanguage(), { day: 'numeric', month: 'long', year: 'numeric' }).format(parsed);
}
