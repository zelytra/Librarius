import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import {
  useGetApiStatsReadings,
  useGetApiStatsReadingsMonths,
  type Kind,
  type ReadingSpanDto,
} from '../../api/generated/librarius';
import { activeLanguage } from '../../i18n/languages';
import { Icon } from '../../shared/ui/Icon';
import { KindFilter } from '../../shared/ui/KindFilter';
import { colorFor } from '../../shared/ui/coverPalette';
import { apiUrl } from '../../shared/apiBase';
import { useToday } from '../../shared/today';
import styles from './ReadingCalendar.module.css';
import './statsLocale';

/** `YYYY-MM-DD` of a UTC date — the calendar works in plain dates, never in time zones. */
const iso = (d: Date) => d.toISOString().slice(0, 10);
const parse = (value: string) => new Date(`${value}T00:00:00Z`);

/** The first day of the month `YYYY-MM`, moved by `delta` months. */
function monthStart(month: string, delta = 0): Date {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + delta, 1));
}

/** Whether a reading covered `day`, from its start (or its finish alone) to its finish. */
function covers(r: ReadingSpanDto, day: string): boolean {
  return !!r.finishedAt && (r.startedAt ?? r.finishedAt) <= day && day <= r.finishedAt;
}

/** How many readings — of the month or of the day picked — show before « voir plus » (#789). */
const LIST_SHOWN = 4;

/** How many readings cover each day of the month, by `YYYY-MM-DD`. */
function coverage(readings: ReadingSpanDto[], first: Date, last: Date): Map<string, number> {
  const counts = new Map<string, number>();
  for (const r of readings) {
    if (!r.finishedAt) continue;
    const end = parse(r.finishedAt);
    let day = r.startedAt ? parse(r.startedAt) : end;
    if (day < first) day = first;
    for (; day <= end && day <= last; day = new Date(day.getTime() + 86_400_000)) {
      counts.set(iso(day), (counts.get(iso(day)) ?? 0) + 1);
    }
  }
  return counts;
}

/**
 * The readings of a month (#479), on a calendar: each day a reading covered is tinted —
 * deeper where several overlap — and a book shows as its cover in the day it was finished
 * (#485). A reading that runs on into the next month shows in both (#786). The readings are
 * listed under it, with when each started and finished and how many days that took: a few of
 * the month's, or of the day picked on the grid (#789).
 *
 * It opens on this month — the reader's, not UTC's (#787) — or, when it holds no reading, on
 * the latest month that does; a picker jumps to any month read, and the read titles with no
 * date, which no calendar can place, are counted under it (#790).
 */
export function ReadingCalendar({ initialMonth }: { initialMonth?: string }) {
  const { t } = useTranslation();
  const locale = activeLanguage();
  const today = useToday();
  const current = today.slice(0, 7);
  const monthsQuery = useGetApiStatsReadingsMonths();
  // A finish typed in the future is no reason to page ahead of today.
  const readMonths = (monthsQuery.data?.months ?? []).filter((m) => m.month && m.month <= current);
  const undated = monthsQuery.data?.undated ?? 0;
  const [chosen, setChosen] = useState<string | null>(initialMonth ?? null);
  // Until the months are known, where to open is not: this month, unless it holds nothing.
  const opening = monthsQuery.isPending
    ? null
    : readMonths.length === 0 || readMonths.some((m) => m.month === current) ? current : readMonths[0].month!;
  const month = chosen ?? opening ?? current;
  const first = monthStart(month);
  const last = new Date(monthStart(month, 1).getTime() - 86_400_000);
  const readingsQuery = useGetApiStatsReadings(
    { from: iso(first), to: iso(last) },
    { query: { enabled: chosen != null || opening != null } },
  );
  const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
  // By finish, then by title with its numbers read as numbers: « Tome 2 » before « Tome 10 » (#789).
  // Narrowed to one kind on demand (#819), the grid and the list alike; kept across months.
  const [kind, setKind] = useState<Kind | undefined>(undefined);
  const readings = (readingsQuery.data ?? []).filter((r) => !kind || r.kind === kind).sort((a, b) =>
    (a.finishedAt ?? '').localeCompare(b.finishedAt ?? '') || collator.compare(a.title ?? '', b.title ?? ''));
  // A reading known by its month alone (#651) is listed in the month, and placed on no day.
  const onDays = readings.filter((r) => !r.finishedMonthOnly);
  const counts = coverage(onDays, first, last);
  const [picked, setPicked] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);
  // Covers that failed to load: the coloured placeholder stands in, as everywhere else (#789).
  const [broken, setBroken] = useState<ReadonlySet<string>>(new Set());
  const coverOf = (url?: string) => (url && !broken.has(url) ? url : undefined);
  const lose = (url?: string) => url && setBroken((set) => new Set(set).add(url));
  const listed = picked ? onDays.filter((r) => covers(r, picked)) : readings;
  const shown = showAll ? listed : listed.slice(0, LIST_SHOWN);

  const fmt = (d: Date, options: Intl.DateTimeFormatOptions) =>
    d.toLocaleDateString(locale, { timeZone: 'UTC', ...options });
  const title = fmt(first, { month: 'long', year: 'numeric' });
  // Monday first; getUTCDay() counts from Sunday.
  const lead = (first.getUTCDay() + 6) % 7;
  const days = Array.from({ length: last.getUTCDate() }, (_, i) => new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth(), i + 1)));
  const weekdays = Array.from({ length: 7 }, (_, i) => fmt(new Date(Date.UTC(2024, 0, 1 + i)), { weekday: 'narrow' }));
  const show = (next: string) => {
    setChosen(next);
    setPicked(null);
    setShowAll(false);
  };
  const go = (delta: number) => show(iso(monthStart(month, delta)).slice(0, 7));
  const pick = (day: string | null) => {
    setPicked(day);
    setShowAll(false);
  };

  const span = (r: ReadingSpanDto) => {
    const end = parse(r.finishedAt!);
    if (r.finishedMonthOnly) return t('stats:calendar.inMonth', { month: fmt(end, { month: 'long', year: 'numeric' }) });
    if (!r.startedAt) return t('stats:calendar.finishedOn', { date: fmt(end, { day: 'numeric', month: 'long' }) });
    const start = parse(r.startedAt);
    const sameMonth = start.getUTCMonth() === end.getUTCMonth() && start.getUTCFullYear() === end.getUTCFullYear();
    return t('stats:calendar.span', {
      from: sameMonth ? fmt(start, { day: 'numeric' }) : fmt(start, { day: 'numeric', month: 'long' }),
      to: fmt(end, { day: 'numeric', month: 'long' }),
      count: r.days ?? 0,
    });
  };

  return (
    <section className={styles.panel} aria-label={t('stats:calendar.title')}>
      <div className={styles.head}>
        <button type="button" className={styles.nav} aria-label={t('stats:calendar.previous')} onClick={() => go(-1)}>
          <Icon name="arrow_back" size={20} color="var(--ink-soft)" />
        </button>
        <h3 className={styles.title}>{title}</h3>
        <button
          type="button"
          className={styles.nav}
          aria-label={t('stats:calendar.next')}
          disabled={month >= current}
          onClick={() => go(1)}
        >
          <Icon name="arrow_forward" size={20} color="var(--ink-soft)" />
        </button>
      </div>
      <KindFilter
        value={kind}
        onChange={(next) => {
          setKind(next);
          pick(null);
        }}
      />
      {readMonths.length > 0 && (
        <select
          className={styles.picker}
          aria-label={t('stats:calendar.goTo')}
          value={readMonths.some((m) => m.month === month) ? month : ''}
          onChange={(event) => event.target.value && show(event.target.value)}
        >
          <option value="" disabled>
            {t('stats:calendar.goTo')}
          </option>
          {readMonths.map((m) => (
            <option key={m.month} value={m.month}>
              {t('stats:calendar.monthOption', {
                month: fmt(monthStart(m.month!), { month: 'long', year: 'numeric' }),
                count: m.readings ?? 0,
              })}
            </option>
          ))}
        </select>
      )}
      <div className={styles.grid}>
        {weekdays.map((w, i) => (
          <span key={`w${i}`} className={styles.weekday} aria-hidden="true">{w}</span>
        ))}
        {Array.from({ length: lead }, (_, i) => <span key={`pad${i}`} />)}
        {days.map((d) => {
          const key = iso(d);
          const n = counts.get(key) ?? 0;
          const isToday = key === today;
          const className = `${styles.day} ${n > 0 ? (n > 1 ? styles.dayMany : styles.dayRead) : ''} ${isToday ? styles.dayToday : ''}`;
          if (n === 0) {
            return (
              <span key={key} className={className} aria-current={isToday ? 'date' : undefined}>
                {d.getUTCDate()}
              </span>
            );
          }
          const finished = onDays.filter((r) => r.finishedAt === key);
          const cover = finished.map((r) => coverOf(r.coverUrl)).find(Boolean);
          return (
            <button
              key={key}
              type="button"
              className={`${className} ${finished.length > 0 ? styles.dayFinished : ''} ${picked === key ? styles.dayPicked : ''}`}
              aria-label={t('stats:calendar.day', { date: fmt(d, { day: 'numeric', month: 'long' }), count: n })}
              aria-pressed={picked === key}
              aria-current={isToday ? 'date' : undefined}
              onClick={() => pick(picked === key ? null : key)}
            >
              {cover && (
                <img
                  className={styles.dayCover}
                  src={apiUrl(cover)}
                  // The day's label names the readings: the cover is decorative.
                  // eslint-disable-next-line no-restricted-syntax -- empty alt, not user-facing text
                  alt=""
                  loading="lazy"
                  onError={() => lose(cover)}
                />
              )}
              <span className={styles.dayNumber}>{d.getUTCDate()}</span>
              {finished.length > 1 && <span className={styles.dayMore}>{t('stats:calendar.moreOnDay', { count: finished.length - 1 })}</span>}
            </button>
          );
        })}
      </div>
      {picked && (
        <div className={styles.dayHead}>
          <p className={styles.dayTitle}>
            {t('stats:calendar.pickedDay', { date: fmt(parse(picked), { day: 'numeric', month: 'long' }), count: listed.length })}
          </p>
          <button type="button" className={styles.more} onClick={() => pick(null)}>
            {t('stats:calendar.allMonth')}
          </button>
        </div>
      )}
      {readings.length === 0 ? (
        readingsQuery.isSuccess && <p className={styles.empty}>{t('stats:calendar.empty')}</p>
      ) : (
        <ul className={styles.list}>
          {shown.map((r) => (
            <li key={r.itemId}>
              {/* The whole row opens the book's screen (#643). */}
              <Link to={`/detail/${r.itemId}`} className={styles.item}>
              {/* The cover beside each reading (#567): decorative, the title says what it is. */}
              {r.coverUrl && coverOf(r.coverUrl) ? (
                <img
                  className={styles.itemCover}
                  src={apiUrl(r.coverUrl)}
                  // eslint-disable-next-line no-restricted-syntax -- empty alt, not user-facing text
                  alt=""
                  onError={() => lose(r.coverUrl)}
                />
              ) : (
                <span className={styles.itemCover} style={{ background: colorFor(r.title ?? r.itemId ?? '') }} data-cover aria-hidden="true" />
              )}
              <span className={styles.itemText}>
                <span className={styles.itemTitle}>{r.title}</span>
                <span className={styles.itemSpan}>{span(r)}</span>
              </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {listed.length > shown.length && (
        <button type="button" className={styles.more} onClick={() => setShowAll(true)}>
          {t('stats:calendar.more', { count: listed.length - shown.length })}
        </button>
      )}
      {undated > 0 && <p className={styles.undated}>{t('stats:calendar.undated', { count: undated })}</p>}
    </section>
  );
}
