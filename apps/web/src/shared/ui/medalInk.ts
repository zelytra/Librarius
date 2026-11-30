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
