import type { SheetFormat } from './readingSheet';

/**
 * Rows one sheet of the reading list holds, per format (#666): what fits under the header and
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
