import type { TFunction } from 'i18next';
import type { StatsDto } from '../api/generated/librarius';
import { activeLanguage } from '../i18n/languages';

export interface PagesRead {
  /** The figure to show: the exact sum, or an estimate for the whole of what was read. */
  value: number;
  /** Whether `value` is extrapolated — to be printed with "≈". */
  estimated: boolean;
  /** No figure worth showing at all: too few books of known length to say anything. */
  unknown: boolean;
  /** Read titles of known length, and read titles in all — what an estimate rests on. */
  known: number;
  read: number;
}

/**
 * How many pages the reader has read, as a screen should state it.
 *
 * <p>Since #414 the server counts every read book: at its real length when a catalog gave
 * one, at an estimate otherwise (the series average, else a typical length for its kind).
 * The sum is therefore always a figure worth showing; it is marked "≈" as long as some of it
 * rests on estimates — the books read without a known length.
 */
export function pagesRead(stats: StatsDto | undefined): PagesRead {
  const read = stats?.read ?? 0;
  const pages = stats?.pagesRead ?? 0;
  const known = stats?.readWithPageCount ?? read;
  return { value: pages, estimated: read > 0 && known < read, unknown: false, known, read };
}

/**
 * « estimation en cours (44 / 2 293 titres) » while the figure rests on estimates, else
 * null — the same words on Home, Stats and the achievements, so a figure that grows as the
 * catalogs fill lengths in reads as one that is still settling everywhere (#764).
 */
export function pagesEstimateNote(t: TFunction, pages: PagesRead): string | null {
  if (!pages.estimated) return null;
  const locale = activeLanguage();
  return t('common.pagesEstimate', {
    count: pages.read,
    known: pages.known.toLocaleString(locale),
    read: pages.read.toLocaleString(locale),
  });
}
