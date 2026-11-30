import { describe, expect, test } from 'vitest';
import { CATEGORY_PALETTE } from '../../features/categories/categoryPalette';
import { MEDAL_DARK_INK, medalInk } from './medalInk';

/** WCAG 2.1 contrast ratio between two `#rrggbb` colours. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const c = parseInt(hex.slice(i, i + 2), 16) / 255;
      return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** #657: a colour picked freely keeps its medal legible, whatever it is. */
describe('medalInk', () => {
  test.each(CATEGORY_PALETTE.map((p) => p.color))('keeps the white medal on the palette colour %s', (color) => {
    expect(medalInk(color)).toBe('#ffffff');
  });

  test.each(['#f4d35e', '#ffffff', '#d9b94e', '#b3b7bf', '#a8e6cf'])('turns the medal dark on the light %s', (color) => {
    expect(medalInk(color)).toBe(MEDAL_DARK_INK);
  });

  test.each(['#000000', '#ffffff', '#808080', '#767676', '#f4d35e', '#ff0000', '#00ff00', '#0000ff', '#d9b94e'])(
    'gives the medal at least 4.5:1 on %s',
    (color) => {
      expect(contrast(color, medalInk(color))).toBeGreaterThanOrEqual(4.5);
    },
  );

  test('falls back to white on a value that is not a colour', () => {
    expect(medalInk('var(--chip)')).toBe('#ffffff');
  });
});
