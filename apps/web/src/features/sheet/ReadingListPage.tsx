import type { CSSProperties } from 'react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { LoginGate } from '../../shared/LoginGate';
import { EmptyState, ErrorState, Loading } from '../../shared/ui/states';
import { activeLanguage } from '../../i18n/languages';
import { useGetApiStatsReadings, type ReadingSpanDto } from '../../api/generated/librarius';
import { SheetPrintLayout, Stars, type SheetOptions } from './ReadingSheetPage';
import { printMargin, sheetSize, type SheetFormat, type SheetTheme } from './readingSheet';
import styles from './ReadingSheetPage.module.css';
import i18n from 'i18next';
import fr from './readingList.fr.json';
import en from './readingList.en.json';

// The list's words ride with its chunk (#661): the French locale is bundled in the first
// payload, whose budget is full, and only the print screen reads these.
i18n.addResourceBundle('fr', 'readingList', fr, true, true);
i18n.addResourceBundle('en', 'readingList', en, true, true);

/** Rows ruled on a blank list, to fill in by hand: about what one page of each format holds. */
const BLANK_ROWS: Record<SheetFormat, number> = { A4: 28, A5: 18, A6: 12 };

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

/**
 * The reading list (#661): the titles finished in a year, one row each — title, finish date,
 * rating, pages —, drawn on the same paper and in the same theme as the reading sheets.
 * Without readings it is the blank list, every row a line to fill in by hand.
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
  const { format, rings } = options;
  const size = sheetSize(format);
  const caption = year != null ? t('readingList:titleYear', { year }) : t('readingList:title');
  return (
    <article
      className={[styles.sheet, styles[format], rings && styles.rings].filter(Boolean).join(' ')}
      aria-label={t('readingList:title')}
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
      <header className={styles.header}>
        <span className={styles.kicker}>{t('readingList:title')}</span>
        <span className={styles.brand}>{t('app.name')}</span>
      </header>
      <h1 className={styles.bookTitle}>{caption}</h1>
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
          {readings
            ? readings.map((reading) => (
                <tr key={reading.itemId}>
                  <td>{reading.title}</td>
                  <td>{finished(reading)}</td>
                  <td>{reading.rating != null && <Stars value={reading.rating} />}</td>
                  <td>{reading.pageCount ?? ''}</td>
                </tr>
              ))
            : Array.from({ length: BLANK_ROWS[format] }, (_, i) => (
                <tr key={i}>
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

function ReadingListContent({ year }: { year: number }) {
  const { t } = useTranslation();
  const { data: readings, isPending, isError, refetch } = useGetApiStatsReadings({
    from: `${year}-01-01`,
    to: `${year}-12-31`,
  });
  if (isPending) return <Loading />;
  if (isError || !readings) {
    return <ErrorState message={t('readingList:error')} onRetry={() => void refetch()} />;
  }
  if (readings.length === 0) return <EmptyState icon="print" title={t('readingList:empty', { year })} />;
  return (
    <SheetPrintLayout coverToggle={false}>
      {(options, theme) => <ReadingList readings={readings} year={year} options={options} theme={theme} />}
    </SheetPrintLayout>
  );
}

/**
 * The year's reading list, from Stats or Settings: `?year=` or the year in progress; `?blank`
 * prints the blank one, which needs no session.
 */
export function ReadingListPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  if (params.has('blank')) return <BlankReadingList />;
  const asked = Number(params.get('year'));
  const year = Number.isInteger(asked) && asked > 1900 ? asked : new Date().getFullYear();
  return (
    <LoginGate prompt={t('auth.prompts.stats')}>
      <ReadingListContent year={year} />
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
