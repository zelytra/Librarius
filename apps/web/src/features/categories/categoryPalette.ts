/**
 * The colours a category of one's own may wear (#599): deep enough for the white medal icon
 * drawn on them to stay legible (4.5:1 at least against white, measured), named for a screen reader.
 */
export const CATEGORY_PALETTE: readonly { color: string; nameKey: string }[] = [
  { color: '#5f6c57', nameKey: 'categories.colors.sage' },
  { color: '#3b7a57', nameKey: 'categories.colors.green' },
  { color: '#2f6f8f', nameKey: 'categories.colors.teal' },
  { color: '#5b5ea6', nameKey: 'categories.colors.indigo' },
  { color: '#8a4f9e', nameKey: 'categories.colors.plum' },
  { color: '#b04a5a', nameKey: 'categories.colors.raspberry' },
  { color: '#a5672a', nameKey: 'categories.colors.amber' },
  { color: '#6b6b6b', nameKey: 'categories.colors.grey' },
];

/** The medal's ink on a colour too light for white: black, the one ink sure to reach 4.5:1 there. */
export const MEDAL_DARK_INK = '#000000';

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The ink of the medal drawn on a category's colour (#657): white while it keeps 4.5:1 against
 * it — every colour of the palette —, dark on a light colour picked freely. A value that is
 * not a `#rrggbb` colour keeps the white it always had.
 */
export function medalInk(color: string): string {
  if (!/^#[0-9a-f]{6}$/i.test(color)) return '#ffffff';
  return 1.05 / (luminance(color) + 0.05) >= 4.5 ? '#ffffff' : MEDAL_DARK_INK;
}
