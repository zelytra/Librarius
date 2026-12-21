import { describe, expect, test } from 'vitest';
// The stylesheet as written: jsdom computes no cascade (see `app/safeAreas.test.ts`).
import css from './ReadingSheetPage.module.css?raw';

/**
 * #596: in the « Nuit » palette, the sheet's title and section headings were white on its
 * white page — `global.css` paints every h1–h3 in the app's ink. The sheet keeps its own ink
 * for every heading, whatever the app's theme.
 */
describe('the reading sheet ink', () => {
  test('gives its headings the sheet ink, not the app theme ink', () => {
    expect(css).toMatch(/\.sheet :is\(h1, h2, h3\)\s*\{[^}]*color:\s*inherit/);
  });

  /** #660: the classic theme writes in Kalam, the system's handwriting faces standing in. */
  test('writes the classic sheet in a handwriting face', () => {
    expect(css).toMatch(/\.sheet\[data-theme='classic'\]\s*\{[^}]*--sheet-hand:[^;]*'Kalam'[^;]*cursive;[^}]*--sheet-body: var\(--sheet-hand\)/);
  });

  /** #667: the list's stars readable on paper, and a hairline between every two columns. */
  test('draws the list with large stars and vertical column rules', () => {
    const stars = /\.listTable td:nth-child\(3\)[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    const size = Number(/font-size:\s*([\d.]+)em/.exec(stars)?.[1]);
    expect(size).toBeGreaterThanOrEqual(1.2);
    expect(css).toMatch(/\.listTable :is\(th, td\) \+ :is\(th, td\)\s*\{[^}]*border-left:\s*0\.75pt solid var\(--sheet-rule\)/);
  });

  /** #671: every cell sits mid-row; the date, the stars and the pages are centred in their column. */
  test('centres the list cells', () => {
    expect(css).toMatch(/\.listTable td \{[^}]*vertical-align:\s*middle/);
    expect(css).toMatch(/\.listTable :is\(th, td\):not\(:first-child\) \{ text-align: center; \}/);
  });

  /** #676: the columns keep one width on every sheet, whatever their content. */
  test('lays the list out in fixed columns', () => {
    expect(css).toMatch(/\.listTable \{[^}]*table-layout:\s*fixed/);
    for (const n of [2, 3, 4]) expect(css).toMatch(new RegExp(`\\.listTable th:nth-child\\(${n}\\) \\{ width: [\\d.]+mm; \\}`));
  });
});
