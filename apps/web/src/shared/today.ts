import { useGetApiMe } from '../api/generated/librarius';
import { useApiAuth } from './api';

/**
 * Today's date, `YYYY-MM-DD`, in `timeZone` — the reader's (#787). `toISOString()` gives the
 * date in UTC, which in France is still yesterday until 01:00 (02:00 in summer): a book
 * finished just after midnight would be dated the day, or on 1 January the year, before.
 * No zone, or one this runtime does not know, means the device's own.
 */
export function todayIn(timeZone?: string, now: Date = new Date()): string {
  const format = (zone?: string) =>
    // `en-CA` writes dates as `YYYY-MM-DD`.
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  try {
    return format(timeZone || undefined);
  } catch {
    return format();
  }
}

/** Today in the zone of the reader's profile, or the device's when they follow it (#787). */
export function useToday(): string {
  const { authed } = useApiAuth();
  const { data: me } = useGetApiMe({ query: { enabled: authed } });
  return todayIn(me?.timeZone);
}
