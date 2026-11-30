import { describe, expect, test } from 'vitest';
import { LIST_ROWS_PER_PAGE, fitRows, listPages } from './readingListPages';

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

describe('fitRows (#671)', () => {
  test('puts on each sheet as many rows as its room holds, in order', () => {
    // A room of 100: rows of 30 go three to a sheet, the fourth starts the next.
    expect(fitRows([30, 30, 30, 30, 30], 100, 10)).toEqual({ perPage: [3, 2], blank: 4 });
  });

  test('mixes tall and short rows as they come', () => {
    expect(fitRows([60, 30, 20, 50, 40], 100, 10)).toEqual({ perPage: [2, 2, 1], blank: 6 });
  });

  test('completes the last sheet with the empty rows that fit under its last row', () => {
    expect(fitRows([45, 45], 100, 4)).toEqual({ perPage: [2], blank: 2 });
  });

  test('gives a row taller than a sheet a sheet of its own rather than none', () => {
    expect(fitRows([150, 20], 100, 10)).toEqual({ perPage: [1, 1], blank: 8 });
  });

  test('rules a whole sheet of empty rows for no reading', () => {
    expect(fitRows([], 100, 8)).toEqual({ perPage: [0], blank: 12 });
  });

  test('gives nothing when there is no layout to measure', () => {
    expect(fitRows([0, 0], 0, 0)).toBeNull();
    expect(fitRows([], 100, 0)).toBeNull();
  });
});
