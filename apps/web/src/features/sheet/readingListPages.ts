import type { SheetFormat } from './readingSheet';

/**
 * The fallback where nothing can be measured (#671 measures each sheet in the browser, see
 * `fitRows`): rows one sheet of the reading list holds, per format (#666): what fits under the header and
 * the column titles when every title runs to its two lines at most, so no sheet ever spills.
 * Measured in Chromium's print layout, every title on two lines: the handwritten theme, whose
 * face runs 1.3 times larger, filled 95% of an A4 sheet, 91% of an A5 and 83% of an A6.
 */
export const LIST_ROWS_PER_PAGE: Record<SheetFormat, number> = { A4: 16, A5: 11, A6: 9 };

/**
 * Rows ruled on the blank list: one line to write on each, so more of them fill the one sheet
 * it prints on — 81% to 95% of it across the themes and formats, measured the same way.
 */
export const BLANK_LIST_ROWS: Record<SheetFormat, number> = { A4: 26, A5: 17, A6: 12 };

/** The rows cut into sheets, in order; one empty sheet for none. */
export function listPages<T>(rows: T[], format: SheetFormat): T[][] {
  const size = LIST_ROWS_PER_PAGE[format];
  const pages: T[][] = [];
  for (let start = 0; start < rows.length; start += size) pages.push(rows.slice(start, start + size));
  return pages.length > 0 ? pages : [[]];
}

/**
 * How the rows fill their sheets once measured (#671): each sheet takes rows in order while
 * they fit its room, a row never cut, one taller than a whole sheet given a sheet of its own;
 * the last sheet is completed with as many empty rows as fit under its last row. Heights are
 * in any one unit. Null when nothing could be measured — no layout, as under jsdom — so the
 * worst-case counts above stand in.
 */
export function fitRows(
  heights: number[],
  room: number,
  blankHeight: number,
): { perPage: number[]; blank: number } | null {
  if (room <= 0 || blankHeight <= 0 || heights.some((height) => height <= 0)) return null;
  const perPage: number[] = [];
  let count = 0;
  let used = 0;
  for (const height of heights) {
    if (count > 0 && used + height > room) {
      perPage.push(count);
      count = 0;
      used = 0;
    }
    count += 1;
    used += height;
  }
  perPage.push(count);
  return { perPage, blank: Math.max(0, Math.floor((room - used) / blankHeight)) };
}
