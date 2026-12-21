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

  test('thickens every star stroke, filled and empty', () => {
    expect(rule(sheet, '.stars')).toMatch(/-webkit-text-stroke:\s*[\d.]+em currentColor/);
  });
});
