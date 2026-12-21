import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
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
import { BLANK_LIST_ROWS, LIST_ROWS_PER_PAGE, fitRows, listPages } from './readingListPages';
import { SheetPrintLayout, Stars, type SheetOptions } from './ReadingSheetPage';
import { isBackPage, printMargin, printedPages, sheetSize, type SheetTheme } from './readingSheet';
import styles from './ReadingSheetPage.module.css';
import i18n from 'i18next';
import fr from './readingList.fr.json';
import en from './readingList.en.json';

// The list's words ride with its chunk (#661): the French locale is bundled in the first
// payload, whose budget is full, and only the print screen reads these.
i18n.addResourceBundle('fr', 'readingList', fr, true, true);
i18n.addResourceBundle('en', 'readingList', en, true, true);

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
  const { format, paper, layout, rings, duplex } = options;
  const back = duplex && isBackPage(page);
  const size = sheetSize(paper);
  return (
    <article
      className={[styles.sheet, styles.listSheet, styles[layout], rings && styles.rings].filter(Boolean).join(' ')}
      aria-label={caption}
      data-format={format}
      data-rings={rings}
      data-side={back ? 'back' : 'front'}
      data-theme={theme}
      style={
        {
          '--print-margin': printMargin(layout, rings, back),
          '--sheet-width': size.width,
          '--sheet-height': size.height,
          aspectRatio: `${paper.width} / ${paper.height}`,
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
              {/* Unrated, the five stars stay, outlined, to fill in by hand (#676). */}
              <td>
                {reading.rating != null ? (
                  <Stars value={reading.rating} />
                ) : (
                  <span aria-hidden="true">
                    <Stars value={0} />
                  </span>
                )}
              </td>
              <td>{reading.pageCount ?? ''}</td>
            </tr>
          ))}
          {Array.from({ length: blankRows }, (_, i) => (
            <tr key={`blank-${i}`}>
              <td />
              <td />
              {/* The same five stars as a rated row's, all empty, to colour in by hand. */}
              <td>
                <span aria-hidden="true">
                  <Stars value={0} />
                </span>
              </td>
              <td />
            </tr>
          ))}
        </tbody>
      </table>
    </article>
  );
}

/** What the measure gave (#671): the rows each sheet holds, and the empty rows closing the last. */
type Fit = { perPage: number[]; blank: number };

/**
 * Lays the rows out on a hidden sheet of the paper's exact size, in the sheet's theme and its
 * faces, and reads how many each sheet holds and how many empty rows close the last (#671).
 * Measured again when the paper, the binding margin, the theme or a face that loads changes
 * it. Null where nothing lays out (jsdom): the worst-case counts stand in.
 */
function useFit(probe: React.RefObject<HTMLDivElement | null>, key: string): Fit | null {
  const [fit, setFit] = useState<Fit | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      const sheet = probe.current?.querySelector('article');
      const body = sheet?.querySelector('tbody');
      if (!sheet || !body || body.rows.length === 0) return;
      const rows = [...body.rows];
      const blank = rows.pop() as HTMLTableRowElement;
      const box = sheet.getBoundingClientRect();
      // Printing hides the measuring sheet, and the faces the print loads ask for a measure
      // (#822): a sheet with no box measures nothing, so the rows counted on screen stand —
      // dropping them for the worst-case count ran the list onto a second page.
      if (box.height === 0) return;
      const style = getComputedStyle(sheet);
      const bottom = box.bottom - parseFloat(style.paddingBottom) - parseFloat(style.borderBottomWidth);
      // A pixel of slack: rounding must never push a last row past the margin.
      const room = bottom - body.getBoundingClientRect().top - 1;
      const next = fitRows(rows.map((row) => row.getBoundingClientRect().height), room, blank.getBoundingClientRect().height);
      setFit((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
    };
    measure();
    // Caveat and Kalam arrive after the first paint: the rows they set are measured again.
    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    fonts?.addEventListener?.('loadingdone', measure);
    void fonts?.ready?.then(measure);
    return () => fonts?.removeEventListener?.('loadingdone', measure);
  }, [probe, key]);
  return fit;
}

/**
 * The preview draws each sheet at its paper's size, scaled down to the screen (#671): what a
 * phone shows is what prints, the same rows on the same sheets. A transform rather than `zoom`,
 * which sets the text again at the smaller size and so wraps and spaces it otherwise.
 */
function usePreviewZoom(frame: React.RefObject<HTMLDivElement | null>, width: string): number {
  const [zoom, setZoom] = useState(1);
  useLayoutEffect(() => {
    const element = frame.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const paper = (parseFloat(width) * 96) / 25.4;
    const update = () => setZoom(Math.min(1, element.clientWidth / paper));
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, [frame, width]);
  return zoom;
}

/**
 * The reading list (#661): the titles finished in a year, one row each — title, finish date,
 * rating, pages —, drawn on the same paper and in the same theme as the reading sheets, on as
 * many sheets as the rows need (#666), each holding as many rows as its page has room for and
 * the last completed with empty rows (#671). Without readings it is the blank list: one sheet
 * of rows to fill in by hand.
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
  const probe = useRef<HTMLDivElement>(null);
  const frame = useRef<HTMLDivElement>(null);
  const fit = useFit(probe, `${options.paper.width}x${options.paper.height}|${options.layout}|${options.rings}|${theme}|${readings?.length ?? -1}`);
  const zoom = usePreviewZoom(frame, sheetSize(options.paper).width);
  const rows = readings ?? [];

  let sheets: { rows: ReadingSpanDto[]; blank: number }[];
  if (fit) {
    let start = 0;
    sheets = fit.perPage.map((count, index) => {
      const sheet = { rows: rows.slice(start, start + count), blank: index === fit.perPage.length - 1 ? fit.blank : 0 };
      start += count;
      return sheet;
    });
  } else if (readings) {
    const perPage = LIST_ROWS_PER_PAGE[options.layout];
    sheets = listPages(readings, options.layout).map((page, index, all) => ({
      rows: page,
      blank: index === all.length - 1 ? perPage - page.length : 0,
    }));
  } else {
    sheets = [{ rows: [], blank: BLANK_LIST_ROWS[options.layout] }];
  }

  return (
    <div
      ref={frame}
      className={styles.listFrame}
      style={
        {
          '--preview-zoom': zoom,
          '--sheet-width': sheetSize(options.paper).width,
          '--sheet-height': sheetSize(options.paper).height,
        } as CSSProperties
      }
    >
      {printedPages(sheets, options.duplex).map((sheet, index) => (
        // The slot takes the scaled sheet's room: a transform draws smaller, it lays out nothing.
        <div key={index} className={styles.listSlot}>
          <ListSheet rows={sheet.rows} blankRows={sheet.blank} caption={caption}
            page={index + 1} pages={sheets.length} options={options} theme={theme} />
        </div>
      ))}
      {/* The measure: every row and one empty row on a sheet of the paper's size, never seen. */}
      <div ref={probe} className={styles.listProbe} aria-hidden="true" inert>
        <ListSheet rows={rows} blankRows={1} caption={caption} page={1} pages={2} options={options} theme={theme} />
      </div>
    </div>
  );
}

/** Far enough back for any reading history an import can bring, as on the Stats timeline. */
const HISTORY_START = '1900-01-01';

function ReadingListContent({ year, onYear }: { year: number; onYear: (year: number) => void }) {
  const { t } = useTranslation();
  const thisYear = new Date().getFullYear();
  const { data: overlapping, isPending, isError, refetch } = useGetApiStatsReadings(
    { from: `${year}-01-01`, to: `${year}-12-31` },
    // The year shown stays on screen while the next one loads.
    { query: { placeholderData: keepPreviousData } },
  );
  // The endpoint also returns a reading that runs on into the next year (#786): the list is
  // the year's finished readings alone.
  const readings = overlapping?.filter((r) => r.finishedAt?.startsWith(`${year}-`));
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
