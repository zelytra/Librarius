import { describe, expect, test } from 'vitest';
import { LIST_ROWS_PER_PAGE, listPages } from './readingListPages';

describe('listPages (#666)', () => {
  test('cuts the rows into sheets of the format, in order', () => {
    const rows = Array.from({ length: LIST_ROWS_PER_PAGE.A5 * 2 + 1 }, (_, i) => i);
    const pages = listPages(rows, 'A5');
    expect(pages.map((page) => page.length)).toEqual([LIST_ROWS_PER_PAGE.A5, LIST_ROWS_PER_PAGE.A5, 1]);
    expect(pages.flat()).toEqual(rows);
  });

  test('fills one sheet exactly when the rows fit it', () => {
    expect(listPages(Array.from({ length: LIST_ROWS_PER_PAGE.A4 }, (_, i) => i), 'A4')).toHaveLength(1);
  });

  test('gives one empty sheet for no row', () => {
    expect(listPages([], 'A6')).toEqual([[]]);
  });

  test('holds fewer rows on smaller paper', () => {
    expect(LIST_ROWS_PER_PAGE.A4).toBeGreaterThan(LIST_ROWS_PER_PAGE.A5);
    expect(LIST_ROWS_PER_PAGE.A5).toBeGreaterThan(LIST_ROWS_PER_PAGE.A6);
  });
});
