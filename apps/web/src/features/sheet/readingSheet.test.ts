import { beforeEach, describe, expect, test } from 'vitest';
import {
  CUSTOM_PAPER_STORAGE_KEY,
  SHEET_THEME_STORAGE_KEY,
  pageRule,
  paperOf,
  paperSide,
  readCustomPaper,
  sheetLayout,
  storeCustomPaper,
  printMargin,
  readSheetTheme,
  sheetIdsFromParams,
  sheetSize,
  storeSheetTheme,
} from './readingSheet';

describe('sheet formats (#548)', () => {
  // The ISO 216 sizes, to the millimetre: the sheet is drawn at that size, not merely capped.
  test.each([
    ['A4', 210, 297],
    ['A5', 148, 210],
    ['A6', 105, 148],
  ] as const)('%s is %i × %i mm, on screen and on paper', (format, width, height) => {
    expect(sheetSize(paperOf(format))).toEqual({ width: `${width}mm`, height: `${height}mm` });
    expect(pageRule(paperOf(format))).toBe(`@page { size: ${width}mm ${height}mm; margin: 0; }`);
  });

  test('widens only the inner margin for a ring binder', () => {
    expect(printMargin('A6')).toBe('6mm 6mm 6mm 6mm');
    expect(printMargin('A6', true)).toBe('6mm 6mm 6mm 14mm');
  });

  // #829: printed double-sided, a back page has its holes on the right.
  test('puts the binder margin on the right of a back page', () => {
    expect(printMargin('A5', true, true)).toBe('10mm 20mm 10mm 10mm');
    expect(printMargin('A5', false, true)).toBe('10mm 10mm 10mm 10mm');
  });
});

describe('a paper size of its own (#824)', () => {
  beforeEach(() => localStorage.removeItem(CUSTOM_PAPER_STORAGE_KEY));

  // An A6 planner refill is sold as A6 but is 104 × 168 mm: told A6, the printer left 2 cm blank.
  test('is printed at the millimetres typed in', () => {
    const paper = paperOf('CUSTOM', { width: 104, height: 168 });
    expect(paper).toEqual({ width: 104, height: 168 });
    expect(pageRule(paper)).toBe('@page { size: 104mm 168mm; margin: 0; }');
    // The ISO formats ignore it.
    expect(paperOf('A5', { width: 104, height: 168 })).toEqual({ width: 148, height: 210 });
  });

  test('is laid out like the ISO format of its width', () => {
    expect(sheetLayout('CUSTOM', { width: 104, height: 168 })).toBe('A6');
    expect(sheetLayout('CUSTOM', { width: 150, height: 210 })).toBe('A5');
    expect(sheetLayout('CUSTOM', { width: 216, height: 279 })).toBe('A4');
    expect(sheetLayout('A5', { width: 104, height: 168 })).toBe('A5');
  });

  test('is remembered on this device, an A6 until one is typed', () => {
    expect(readCustomPaper()).toEqual({ width: 105, height: 148 });
    storeCustomPaper({ width: 104, height: 168 });
    expect(readCustomPaper()).toEqual({ width: 104, height: 168 });
  });

  test('ignores a stored size it cannot print', () => {
    localStorage.setItem(CUSTOM_PAPER_STORAGE_KEY, '{"width":3,"height":168}');
    expect(readCustomPaper()).toEqual({ width: 105, height: 148 });
    localStorage.setItem(CUSTOM_PAPER_STORAGE_KEY, 'nope');
    expect(readCustomPaper()).toEqual({ width: 105, height: 148 });
  });

  test('takes a side between 50 and 420 mm, whole or with a decimal comma', () => {
    expect(paperSide('104')).toBe(104);
    expect(paperSide('104,5')).toBe(104.5);
    expect(paperSide('49')).toBeNull();
    expect(paperSide('421')).toBeNull();
    expect(paperSide('')).toBeNull();
    expect(paperSide('abc')).toBeNull();
  });
});

describe('sheet theme (#550)', () => {
  beforeEach(() => localStorage.removeItem(SHEET_THEME_STORAGE_KEY));

  test('is handwritten until the reader picks another one, and remembers the pick', () => {
    expect(readSheetTheme()).toBe('handwritten');
    storeSheetTheme('notebook');
    expect(readSheetTheme()).toBe('notebook');
  });

  test('ignores a stored value it does not know', () => {
    localStorage.setItem(SHEET_THEME_STORAGE_KEY, 'neon');
    expect(readSheetTheme()).toBe('handwritten');
  });
});

describe('sheetIdsFromParams (#551)', () => {
  test('reads the titles and the series of a selection, dropping blanks and repeats', () => {
    const params = new URLSearchParams('items=a,b,,a&series=s1');
    expect(sheetIdsFromParams(params)).toEqual({ items: ['a', 'b'], series: ['s1'] });
  });

  test('is empty without parameters', () => {
    expect(sheetIdsFromParams(new URLSearchParams())).toEqual({ items: [], series: [] });
  });
});
