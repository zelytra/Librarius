import type { CSSProperties } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LoginGate } from '../../shared/LoginGate';
import { EmptyState, ErrorState, Loading } from '../../shared/ui/states';
import { activeLanguage } from '../../i18n/languages';
import { keepPreviousData } from '@tanstack/react-query';
import {
  useGetApiStatsReadings,
  useGetApiStatsTimeline,
  type ReadingSpanDto,
} from '../../api/generated/librarius';
import { YearStepper } from '../../shared/ui/YearStepper';
import { offeredYears } from '../stats/timeline';
import { BLANK_LIST_ROWS, listPages } from './readingListPages';
import { SheetPrintLayout, Stars, type SheetOptions } from './ReadingSheetPage';
import { printMargin, sheetSize, type SheetTheme } from './readingSheet';
import styles from './ReadingSheetPage.module.css';
import i18n from 'i18next';
import fr from './readingList.fr.json';
import en from './readingList.en.json';

// The list's words ride with its chunk (#661): the French locale is bundled in the first
// payload, whose budget is full, and only the print screen reads these.
i18n.addResourceBundle('fr', 'readingList', fr, true, true);
i18n.addResourceBundle('en', 'readingList', en, true, true);

/** Five outlined stars on a blank row, to colour in by hand. */
const BLANK_STARS = '☆'.repeat(5);

/**
 * The finish date as the reader knows it, a day or a month alone (#651), in figures: a column
 * of a table, narrow on a phone's preview, where « 11 septembre 2025 » broke across lines.
 */
function finished(reading: ReadingSpanDto): string {
  if (!reading.finishedAt) return '';
  const options: Intl.DateTimeFormatOptions = reading.finishedMonthOnly
    ? { month: '2-digit', year: 'numeric' }
    : { day: '2-digit', month: '2-digit', year: 'numeric' };
  return new Intl.DateTimeFormat(activeLanguage(), options).format(new Date(reading.finishedAt));
}

/** One sheet of the reading list: the header, the column titles, and this sheet's rows. */
function ListSheet({
  rows,
  blankRows,
  caption,
  page,
  pages,
  options,
  theme,
}: {
  rows: ReadingSpanDto[];
  blankRows: number;
  caption: string;
  page: number;
  pages: number;
  options: SheetOptions;
  theme: SheetTheme;
}) {
  const { t } = useTranslation();
  const { format, rings } = options;
  const size = sheetSize(format);
  return (
    <article
      className={[styles.sheet, styles[format], rings && styles.rings].filter(Boolean).join(' ')}
      aria-label={caption}
      data-format={format}
      data-rings={rings}
      data-theme={theme}
      style={
        {
          '--print-margin': printMargin(format, rings),
          '--sheet-width': size.width,
          '--sheet-height': size.height,
        } as CSSProperties
      }
    >
      {/* The list and its year once, on the header line (#669): the room of a heading goes to rows. */}
      <header className={styles.header}>
        <span className={styles.kicker}>{caption}</span>
        <span className={styles.brand}>
          {pages > 1 ? t('readingList:page', { page, pages }) : t('app.name')}
        </span>
      </header>
      <table className={styles.listTable} aria-label={caption}>
        <thead>
          <tr>
            <th scope="col">{t('readingList:columns.title')}</th>
            <th scope="col">{t('readingList:columns.finished')}</th>
            <th scope="col">{t('readingList:columns.rating')}</th>
            <th scope="col">{t('readingList:columns.pages')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((reading) => (
            <tr key={reading.itemId}>
              <td>
                <span className={styles.listTitle}>{reading.title}</span>
              </td>
              <td>{finished(reading)}</td>
              <td>{reading.rating != null && <Stars value={reading.rating} />}</td>
              <td>{reading.pageCount ?? ''}</td>
            </tr>
          ))}
          {Array.from({ length: blankRows }, (_, i) => (
            <tr key={`blank-${i}`}>
              <td />
              <td />
              <td>
                <span aria-hidden="true">{BLANK_STARS}</span>
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}

/**
 * The reading list (#661): the titles finished in a year, one row each — title, finish date,
 * rating, pages —, drawn on the same paper and in the same theme as the reading sheets, on as
 * many sheets as the rows need (#666). Without readings it is the blank list: one sheet of
 * rows to fill in by hand.
 */
export function ReadingList({
  readings,
  year,
  options,
  theme,
}: {
  readings?: ReadingSpanDto[];
  year?: number;
  options: SheetOptions;
  theme: SheetTheme;
}) {
  const { t } = useTranslation();
  const caption = year != null ? t('readingList:titleYear', { year }) : t('readingList:title');
  if (!readings) {
    return (
      <ListSheet rows={[]} blankRows={BLANK_LIST_ROWS[options.format]} caption={caption}
        page={1} pages={1} options={options} theme={theme} />
    );
  }
  const pages = listPages(readings, options.format);
  return (
    <>
      {pages.map((rows, index) => (
        <ListSheet key={index} rows={rows} blankRows={0} caption={caption}
          page={index + 1} pages={pages.length} options={options} theme={theme} />
      ))}
    </>
  );
}

/** Far enough back for any reading history an import can bring, as on the Stats timeline. */
const HISTORY_START = '1900-01-01';

function ReadingListContent({ year, onYear }: { year: number; onYear: (year: number) => void }) {
  const { t } = useTranslation();
  const thisYear = new Date().getFullYear();
  const { data: readings, isPending, isError, refetch } = useGetApiStatsReadings(
    { from: `${year}-01-01`, to: `${year}-12-31` },
    // The year shown stays on screen while the next one loads.
    { query: { placeholderData: keepPreviousData } },
  );
  // The years offered are the Stats timeline's (#668): those read in, this one and the last.
  const history = useGetApiStatsTimeline({ from: HISTORY_START, to: `${thisYear}-12-31`, granularity: 'year' });
  if (isPending) return <Loading />;
  if (isError || !readings) {
    return <ErrorState message={t('readingList:error')} onRetry={() => void refetch()} />;
  }
  const years = offeredYears(thisYear, year, history.data?.points);
  return (
    <SheetPrintLayout coverToggle={false} tools={
        <YearStepper
          years={years}
          value={year}
          onChange={onYear}
          previousLabel={t('readingList:previousYear')}
          nextLabel={t('readingList:nextYear')}
        />
      }>
      {(options, theme) =>
        readings.length === 0 ? (
          <EmptyState icon="print" title={t('readingList:empty', { year })} />
        ) : (
          <ReadingList readings={readings} year={year} options={options} theme={theme} />
        )
      }
    </SheetPrintLayout>
  );
}

/**
 * The year's reading list, from Stats or Settings: `?year=` or the year in progress; `?blank`
 * prints the blank one, which needs no session.
 */
export function ReadingListPage() {
  const { t } = useTranslation();
  const [params, setParams] = useSearchParams();
  if (params.has('blank')) return <BlankReadingList />;
  const asked = Number(params.get('year'));
  const year = Number.isInteger(asked) && asked > 1900 ? asked : new Date().getFullYear();
  return (
    <LoginGate prompt={t('auth.prompts.stats')}>
      <ReadingListContent year={year} onYear={(next) => setParams({ year: String(next) }, { replace: true })} />
    </LoginGate>
  );
}

/** A reading list with nothing on it, printed from Settings to fill in by hand. */
function BlankReadingList() {
  return (
    <SheetPrintLayout coverToggle={false}>
      {(options, theme) => <ReadingList options={options} theme={theme} />}
    </SheetPrintLayout>
  );
}
