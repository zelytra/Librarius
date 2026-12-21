import { describe, expect, test } from 'vitest';
// The stylesheet as written: jsdom lays nothing out (see `app/safeAreas.test.ts`).
import sheet from './ReadingSheetPage.module.css?raw';

/** The declarations of the first rule whose selector list is exactly `selector`. */
function rule(css: string, selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const body = new RegExp(`(?:^|\\})\\s*${escaped}\\s*\\{([^}]*)\\}`, 'm').exec(css)?.[1];
  if (body === undefined) throw new Error(`no rule for ${selector}`);
  return body;
}

/**
 * #825: the rating stars read faintly on paper. The empty ones were drawn in the ruling's
 * light grey, and the thin glyph strokes lost the filled ones in greyscale.
 */
describe('the rating stars on the printed sheet (#825)', () => {
  test('outlines the empty stars in ink, not in the light grey of the ruling', () => {
    const off = rule(sheet, '.starOff');
    expect(off).not.toContain('--sheet-rule');
    expect(off).toMatch(/color:\s*var\(--sheet-soft\)/);
  });

  test('thickens the filled stars only: a stroked empty star reads as a filled one (#827)', () => {
    expect(rule(sheet, '.starOn')).toMatch(/-webkit-text-stroke:\s*[\d.]+em currentColor/);
    expect(rule(sheet, '.stars')).not.toContain('text-stroke');
    expect(rule(sheet, '.starOff')).not.toContain('text-stroke');
  });
});

/**
 * #827: Chrome snaps a border thinner than one pixel to whole device pixels, so at the list's
 * fractional row offsets every fourth or fifth 0.5 pt rule rounded to nothing in the preview.
 */
describe('the rules of the printed sheet (#827)', () => {
  test('are never thinner than 0.75 pt, one CSS pixel', () => {
    const widths = [...sheet.matchAll(/border(?:-(?:top|bottom|left|right))?:\s*([\d.]+)pt/g)].map((m) => Number(m[1]));
    expect(widths.length).toBeGreaterThan(0);
    expect(widths.filter((width) => width < 0.75)).toEqual([]);
  });
});
