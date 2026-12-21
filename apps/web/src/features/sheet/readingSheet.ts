/**
 * The paper sizes offered: a full page, a half page (#432), a card to slip into the book (#427),
 * or a size of the reader's own (#824) — an A6 planner refill is sold as A6 but is 104 × 168 mm.
 */
export type SheetFormat = 'A4' | 'A5' | 'A6' | 'CUSTOM';

export const SHEET_FORMATS: SheetFormat[] = ['A4', 'A5', 'A6', 'CUSTOM'];

/** The ISO layout — type size, columns, what is left off — a sheet is drawn with. */
export type SheetLayout = Exclude<SheetFormat, 'CUSTOM'>;

/** A paper size, in millimetres. */
export interface PaperSize {
  width: number;
  height: number;
}

/** A custom paper until one is typed in: the A6 size. */
const DEFAULT_CUSTOM_PAPER: PaperSize = { width: 105, height: 148 };

/**
 * Paper size (ISO 216, in millimetres) and margins per layout. The size is written in
 * millimetres rather than by name: Chromium knows `A4` and `A5` but not `A6`, and silently
 * prints an unknown name on Letter.
 */
const PAGE: Record<SheetLayout, PaperSize & { margin: number; rings: number }> = {
  A4: { width: 210, height: 297, margin: 12, rings: 22 },
  A5: { width: 148, height: 210, margin: 10, rings: 20 },
  A6: { width: 105, height: 148, margin: 6, rings: 14 },
};

/** The paper a format prints on: its ISO size, or the size typed in for a custom one. */
export function paperOf(format: SheetFormat, custom: PaperSize = DEFAULT_CUSTOM_PAPER): PaperSize {
  if (format === 'CUSTOM') return custom;
  const { width, height } = PAGE[format];
  return { width, height };
}

/** The layout a sheet is drawn with: a custom paper takes the ISO format of its width. */
export function sheetLayout(format: SheetFormat, custom: PaperSize = DEFAULT_CUSTOM_PAPER): SheetLayout {
  if (format !== 'CUSTOM') return format;
  if (custom.width <= 125) return 'A6';
  return custom.width <= 175 ? 'A5' : 'A4';
}

/**
 * The size the sheet is drawn at (#548): exactly the paper's, so the preview has the paper's
 * proportions and the printed sheet fills its page instead of floating in the middle of it.
 */
export function sheetSize(paper: PaperSize): { width: string; height: string } {
  return { width: `${paper.width}mm`, height: `${paper.height}mm` };
}

/**
 * The @page rule that tells the printer the paper size picked. The page margin is zero on
 * purpose (#521): a browser prints its own header and footer — date, title, URL, page
 * number — in that margin, so the sheet carries its margins itself ({@link printMargin}).
 */
export function pageRule(paper: PaperSize): string {
  return `@page { size: ${paper.width}mm ${paper.height}mm; margin: 0; }`;
}

/**
 * The white space the printed sheet keeps around its text. For a ring binder (#432) the inner
 * margin widens so the punched holes — 8 mm from the edge on the usual punches, 5 to 6 mm
 * across — fall outside the text. A back page (#829), printed double-sided, has its holes on
 * the right.
 */
export function printMargin(layout: SheetLayout, rings = false, back = false): string {
  const { margin, rings: inner } = PAGE[layout];
  const [right, left] = rings ? (back ? [inner, margin] : [margin, inner]) : [margin, margin];
  return `${margin}mm ${right}mm ${margin}mm ${left}mm`;
}

/** Whether a page lands on the back of its sheet when printed double-sided (#829): the even ones. */
export const isBackPage = (page: number) => page % 2 === 0;

/**
 * The pages a print is made of (#829). Printed double-sided, a single page gets its back: the
 * same page again, punched on the other side. Copies are the printer's — the one page repeated —
 * so without that back every copy's verso would be a front.
 */
export function printedPages<T>(pages: T[], duplex: boolean): T[] {
  return duplex && pages.length === 1 ? [pages[0], pages[0]] : pages;
}

/** The sides a custom paper may take, in millimetres: a business card to an A3 sheet. */
export const PAPER_SIDE = { min: 50, max: 420 } as const;

/** A side typed in, in millimetres (a decimal comma accepted); null when no printer takes it. */
export function paperSide(text: string): number | null {
  const value = Number(text.trim().replace(',', '.'));
  if (text.trim() === '' || !Number.isFinite(value)) return null;
  return value >= PAPER_SIDE.min && value <= PAPER_SIDE.max ? value : null;
}

export const CUSTOM_PAPER_STORAGE_KEY = 'librarius.sheetCustomPaper';

/** The custom paper typed in on this device (#824); the A6 size until one is. */
export function readCustomPaper(): PaperSize {
  try {
    const stored = JSON.parse(localStorage.getItem(CUSTOM_PAPER_STORAGE_KEY) ?? 'null') as Partial<PaperSize> | null;
    const width = paperSide(String(stored?.width ?? ''));
    const height = paperSide(String(stored?.height ?? ''));
    return width !== null && height !== null ? { width, height } : DEFAULT_CUSTOM_PAPER;
  } catch {
    return DEFAULT_CUSTOM_PAPER;
  }
}

export function storeCustomPaper(paper: PaperSize): void {
  try {
    localStorage.setItem(CUSTOM_PAPER_STORAGE_KEY, JSON.stringify(paper));
  } catch {
    /* storage unavailable: the size lasts as long as the page */
  }
}

/**
 * How the sheet is drawn (#549, #550): a handwritten page with hand-drawn rules — the
 * default —, the plain typeset one it used to be, or a school notebook's ruled page.
 */
export type SheetTheme = 'handwritten' | 'classic' | 'notebook';

export const SHEET_THEMES: SheetTheme[] = ['handwritten', 'classic', 'notebook'];

export const SHEET_THEME_STORAGE_KEY = 'librarius.sheetTheme';

/** The theme picked in Settings, on this device; handwritten until one is picked. */
export function readSheetTheme(): SheetTheme {
  try {
    const stored = localStorage.getItem(SHEET_THEME_STORAGE_KEY);
    return SHEET_THEMES.includes(stored as SheetTheme) ? (stored as SheetTheme) : 'handwritten';
  } catch {
    return 'handwritten';
  }
}

export function storeSheetTheme(theme: SheetTheme): void {
  try {
    localStorage.setItem(SHEET_THEME_STORAGE_KEY, theme);
  } catch {
    /* storage unavailable: the pick lasts as long as the page */
  }
}

const idList = (raw: string | null) => [...new Set((raw ?? '').split(',').filter(Boolean))];

/** The titles and series a multi-sheet print was asked for (#551), from `?items=…&series=…`. */
export function sheetIdsFromParams(params: URLSearchParams): { items: string[]; series: string[] } {
  return { items: idList(params.get('items')), series: idList(params.get('series')) };
}

