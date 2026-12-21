import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { libraryItem } from '../../test/fixtures';
import { http, HttpResponse, libraryItemReturns, server } from '../../test/server';
import { resetAuth } from '../../test/oidcMock';
import { CUSTOM_PAPER_STORAGE_KEY, SHEET_THEME_STORAGE_KEY } from './readingSheet';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { BlankSheetPage, ReadingSheetPage, ReadingSheetsPage } = await import('./ReadingSheetPage');

const FINISHED = libraryItem({
  id: 'item-1',
  status: 'READ',
  rating: 4,
  review: 'Une prose qui chante.',
  rankCode: 'or',
  book: {
    kind: 'BOOK',
    title: 'Le Nom du vent',
    authors: 'Patrick Rothfuss',
    pageCount: 720,
    publisher: 'Bragelonne',
    coverUrl: 'https://cover.test/vent.jpg',
  },
  progress: { percent: 100, startedAt: '2026-01-01', finishedAt: '2026-01-10' },
});

function renderSheet() {
  return renderWithProviders(<ReadingSheetPage />, { route: '/detail/item-1/fiche', path: '/detail/:id/fiche' });
}

describe('ReadingSheetPage (#412)', () => {
  beforeEach(() => {
    resetAuth();
    localStorage.removeItem(SHEET_THEME_STORAGE_KEY);
    localStorage.removeItem(CUSTOM_PAPER_STORAGE_KEY);
  });

  /** #829: a title's one sheet, printed double-sided, gets its back page too. */
  test("prints a title's sheet on both sides of the paper when double-sided", async () => {
    libraryItemReturns(FINISHED);
    renderSheet();

    await screen.findByRole('article', { name: 'Fiche de lecture' });
    await userEvent.click(screen.getByLabelText('Classeur à anneaux (marge pour les trous)'));
    await userEvent.click(screen.getByLabelText('Recto verso (trous à droite au verso)'));
    const sheets = screen.getAllByRole('article', { name: 'Fiche de lecture' });
    expect(sheets.map((sheet) => sheet.dataset.side)).toEqual(['front', 'back']);
    expect(within(sheets[1]).getByRole('heading', { name: 'Le Nom du vent' })).toBeInTheDocument();
  });

  /** #548: the sheet is drawn at its paper's exact size, which fills the printed page. */
  test.each([
    ['A4', '210mm', '297mm'],
    ['A5', '148mm', '210mm'],
    ['A6', '105mm', '148mm'],
  ] as const)('draws the %s sheet at %s × %s', async (format, width, height) => {
    libraryItemReturns(FINISHED);
    renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${format} ·`) }));
    expect(sheet.style.getPropertyValue('--sheet-width')).toBe(width);
    expect(sheet.style.getPropertyValue('--sheet-height')).toBe(height);
  });

  /** #590: a card holds what fits it — the ISBN and the genres stay on the larger formats. */
  test('leaves the ISBN and the genres off the A6 card', async () => {
    libraryItemReturns({ ...FINISHED, book: { ...FINISHED.book, isbn13: '9782352942495', genres: 'Fantasy' } });
    renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    expect(sheet).toHaveTextContent('9782352942495');
    await userEvent.click(screen.getByRole('button', { name: 'A6 · carte' }));
    expect(sheet).not.toHaveTextContent('9782352942495');
    expect(sheet).not.toHaveTextContent('Fantasy');
  });

  /** #549: the sheet is a keepsake, not a receipt — no export date on it. */
  test('prints no export date', async () => {
    libraryItemReturns(FINISHED);
    renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    expect(sheet).not.toHaveTextContent(/fiche du/i);
    const today = new Intl.DateTimeFormat('fr', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    expect(sheet).not.toHaveTextContent(today);
  });

  /** #549, #550: handwritten by default, the theme picked in Settings otherwise. */
  test('is handwritten by default, and follows the theme picked in Settings', async () => {
    libraryItemReturns(FINISHED);
    const first = renderSheet();
    expect(await screen.findByRole('article', { name: 'Fiche de lecture' })).toHaveAttribute('data-theme', 'handwritten');
    first.unmount();

    localStorage.setItem(SHEET_THEME_STORAGE_KEY, 'notebook');
    renderSheet();
    expect(await screen.findByRole('article', { name: 'Fiche de lecture' })).toHaveAttribute('data-theme', 'notebook');
  });

  /** #660: the classic sheet is written by hand too, in a face of its own. */
  test.each([
    ['handwritten', 'Caveat'],
    ['classic', 'Kalam'],
  ])('fetches the handwriting face of the %s theme', async (theme, family) => {
    localStorage.setItem(SHEET_THEME_STORAGE_KEY, theme);
    libraryItemReturns(FINISHED);
    const { container } = renderSheet();
    await screen.findByRole('article', { name: 'Fiche de lecture' });
    const fonts = [...container.ownerDocument.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
      .map((link) => link.href);
    expect(fonts).toHaveLength(1);
    expect(fonts[0]).toContain(`family=${family}`);
  });

  test('fetches no face for the notebook theme', async () => {
    localStorage.setItem(SHEET_THEME_STORAGE_KEY, 'notebook');
    libraryItemReturns(FINISHED);
    const { container } = renderSheet();
    await screen.findByRole('article', { name: 'Fiche de lecture' });
    expect(container.ownerDocument.querySelectorAll('link[rel="stylesheet"]')).toHaveLength(0);
  });

  test('lays out the rating, the review and the facts of the book', async () => {
    libraryItemReturns(FINISHED);
    renderSheet();

    expect(await screen.findByRole('heading', { name: 'Le Nom du vent' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Note : 4 sur 5' })).toBeInTheDocument();
    expect(screen.getByText('Une prose qui chante.')).toBeInTheDocument();
    expect(screen.getByText('720')).toBeInTheDocument();
    expect(await screen.findByText('Or')).toBeInTheDocument();
  });

  /** #674: neither the publisher nor the reading's duration is printed any more. */
  test('prints neither the publisher nor how long the reading took', async () => {
    libraryItemReturns(FINISHED);
    renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    expect(sheet).not.toHaveTextContent('Bragelonne');
    expect(sheet).not.toHaveTextContent('Éditeur');
    expect(sheet).not.toHaveTextContent('Durée de lecture');
    expect(sheet).not.toHaveTextContent('10 jours');
    // The dates themselves stay.
    expect(sheet).toHaveTextContent('Terminé le');
  });

  /** #673: the medium of the copy, ticked among the three. */
  test.each([
    ['OWNED', 'Livre physique'],
    ['BORROWED', 'Livre physique'],
    ['EBOOK', 'Livre numérique'],
    ['AUDIOBOOK', 'Livre audio'],
  ])('ticks the medium of a copy held as %s', async (ownership, ticked) => {
    libraryItemReturns({ ...FINISHED, ownership });
    renderSheet();

    const media = within(await screen.findByRole('group', { name: 'Support' }));
    const boxes = media.getAllByRole('checkbox');
    expect(boxes.map((box) => box.getAttribute('aria-label'))).toEqual(['Livre physique', 'Livre numérique', 'Livre audio']);
    for (const box of boxes) {
      expect(box).toHaveAttribute('aria-checked', String(box.getAttribute('aria-label') === ticked));
      // Icons alone (#673): no box and no word printed beside them, their name for assistive tech.
      expect(box).not.toHaveTextContent(/Livre|✓/);
    }
  });

  test('ticks no medium when the copy says nothing of it', async () => {
    libraryItemReturns({ ...FINISHED, ownership: 'NOT_OWNED' });
    renderSheet();

    const media = within(await screen.findByRole('group', { name: 'Support' }));
    expect(media.getAllByRole('checkbox').every((box) => box.getAttribute('aria-checked') === 'false')).toBe(true);
  });

  test.each(['A4 · page', 'A5 · demi-page', 'A6 · carte'])('keeps the medium on the %s', async (format) => {
    libraryItemReturns({ ...FINISHED, ownership: 'EBOOK' });
    renderSheet();
    await screen.findByRole('group', { name: 'Support' });

    await userEvent.click(screen.getByRole('button', { name: format }));
    expect(screen.getByRole('checkbox', { name: 'Livre numérique' })).toHaveAttribute('aria-checked', 'true');
  });

  /** #427: the cover is on by default, and can still be left out to save ink. */
  test('includes the cover by default, and lets it go', async () => {
    libraryItemReturns(FINISHED);
    renderSheet();

    expect(await screen.findByRole('img', { name: 'Couverture de Le Nom du vent' })).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Inclure la couverture'));
    expect(screen.queryByRole('img', { name: 'Couverture de Le Nom du vent' })).not.toBeInTheDocument();
  });

  /** #427: A4 by default, A6 as a card — the summary left out, the printer told the size. */
  test('switches between the A4 page and the A6 card', async () => {
    libraryItemReturns({ ...FINISHED, book: { ...FINISHED.book, synopsis: 'Kvothe raconte sa vie.' } });
    const { container } = renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    expect(sheet).toHaveAttribute('data-format', 'A4');
    expect(screen.getByText('Kvothe raconte sa vie.')).toBeInTheDocument();
    expect(container.querySelector('style')?.textContent).toContain('size: 210mm 297mm');

    await userEvent.click(screen.getByRole('button', { name: 'A6 · carte' }));
    expect(sheet).toHaveAttribute('data-format', 'A6');
    expect(screen.queryByText('Kvothe raconte sa vie.')).not.toBeInTheDocument();
    expect(container.querySelector('style')?.textContent).toContain('size: 105mm 148mm');
  });

  /** #824: a paper of the reader's own — an A6 planner refill is 104 × 168 mm, not ISO A6. */
  test('prints on a paper size typed in, laid out as the format of its width, and remembers it', async () => {
    libraryItemReturns({ ...FINISHED, book: { ...FINISHED.book, synopsis: 'Kvothe raconte sa vie.' } });
    const { container, unmount } = renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    expect(screen.queryByLabelText('Largeur (mm)')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Personnalisé' }));
    const width = screen.getByLabelText('Largeur (mm)');
    const height = screen.getByLabelText('Hauteur (mm)');
    await userEvent.clear(width);
    await userEvent.type(width, '104');
    await userEvent.clear(height);
    await userEvent.type(height, '168');

    expect(sheet).toHaveAttribute('data-format', 'CUSTOM');
    expect(container.querySelector('style')?.textContent).toContain('size: 104mm 168mm');
    expect(sheet.style.getPropertyValue('--sheet-height')).toBe('168mm');
    // 104 mm wide: drawn as the A6 card, the summary left to the book.
    expect(screen.queryByText('Kvothe raconte sa vie.')).not.toBeInTheDocument();

    unmount();
    renderSheet();
    await screen.findByRole('article', { name: 'Fiche de lecture' });
    await userEvent.click(screen.getByRole('button', { name: 'Personnalisé' }));
    expect(screen.getByLabelText('Largeur (mm)')).toHaveValue('104');
    expect(screen.getByLabelText('Hauteur (mm)')).toHaveValue('168');
  });

  test('keeps the last printable size while a side typed in is out of range', async () => {
    libraryItemReturns(FINISHED);
    const { container } = renderSheet();

    await screen.findByRole('article', { name: 'Fiche de lecture' });
    await userEvent.click(screen.getByRole('button', { name: 'Personnalisé' }));
    const height = screen.getByLabelText('Hauteur (mm)');
    await userEvent.clear(height);
    await userEvent.type(height, '9');
    expect(height).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Entre 50 et 420 mm')).toBeInTheDocument();
    expect(container.querySelector('style')?.textContent).toContain('size: 105mm 148mm');
  });

  /** #432: an A5 half page, and a wider inner margin for a ring binder. */
  test('offers A5, and moves the text clear of the binder holes', async () => {
    libraryItemReturns(FINISHED);
    const { container } = renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    await userEvent.click(screen.getByRole('button', { name: 'A5 · demi-page' }));
    expect(sheet).toHaveAttribute('data-format', 'A5');
    expect(container.querySelector('style')?.textContent).toContain('size: 148mm 210mm');
    expect(sheet.style.getPropertyValue('--print-margin')).toBe('10mm 10mm 10mm 10mm');

    await userEvent.click(screen.getByLabelText('Classeur à anneaux (marge pour les trous)'));
    expect(sheet).toHaveAttribute('data-rings', 'true');
    expect(sheet.style.getPropertyValue('--print-margin')).toBe('10mm 10mm 10mm 20mm');
  });

  /** #521: a page margin is where the browser prints its date, title, URL and page number. */
  test.each(['A4', 'A5', 'A6'] as const)('leaves the browser no margin to print its own text in (%s)', async (format) => {
    libraryItemReturns(FINISHED);
    const { container } = renderSheet();

    const sheet = await screen.findByRole('article', { name: 'Fiche de lecture' });
    await userEvent.click(screen.getByRole('button', { name: new RegExp(`^${format} ·`) }));
    await userEvent.click(screen.getByLabelText('Classeur à anneaux (marge pour les trous)'));
    expect(sheet).toHaveAttribute('data-format', format);
    expect(container.querySelector('style')?.textContent).toMatch(/@page \{ size: [^;]+; margin: 0; \}/);
  });

  test('prints from its toolbar', async () => {
    libraryItemReturns(FINISHED);
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderSheet();

    await userEvent.click(await screen.findByRole('button', { name: 'Imprimer' }));
    expect(print).toHaveBeenCalled();
  });

  test('offers lines to write on when there is no review', async () => {
    libraryItemReturns({ ...FINISHED, review: undefined });
    renderSheet();

    expect(await screen.findByLabelText('Lignes à compléter à la main')).toBeInTheDocument();
  });
});

describe('BlankSheetPage (#550)', () => {
  /**
   * #829: one page printed double-sided — copies are the printer's, the same page repeated —
   * so the back is a second page, its holes on the right: each copy makes a whole sheet.
   */
  test('adds the back of a one-page sheet, punched on the right, when printed double-sided', async () => {
    renderWithProviders(<BlankSheetPage />);
    const sheets = () => screen.getAllByRole('article', { name: 'Fiche de lecture' });
    expect(sheets()).toHaveLength(1);

    await userEvent.click(screen.getByLabelText('Classeur à anneaux (marge pour les trous)'));
    expect(sheets()).toHaveLength(1);
    await userEvent.click(screen.getByLabelText('Recto verso (trous à droite au verso)'));
    expect(sheets().map((sheet) => sheet.style.getPropertyValue('--print-margin'))).toEqual([
      '12mm 12mm 12mm 22mm',
      '12mm 22mm 12mm 12mm',
    ]);
  });

  /** #673: on the blank sheet the three media are there to tick by hand, none ticked. */
  test('offers the three media to tick by hand', () => {
    renderWithProviders(<BlankSheetPage />);
    const media = within(screen.getByRole('group', { name: 'Support' }));
    const boxes = media.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    expect(boxes.every((box) => box.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(screen.queryByText('Éditeur')).not.toBeInTheDocument();
  });


  test('leaves every field to fill in, and frames an empty cover only when the cover is ticked', async () => {
    renderWithProviders(<BlankSheetPage />);

    const sheet = screen.getByRole('article', { name: 'Fiche de lecture' });
    expect(screen.getByText('Titre')).toBeInTheDocument();
    expect(screen.getByText('Auteur')).toBeInTheDocument();
    expect(screen.getByText('Commencé le')).toBeInTheDocument();
    expect(screen.getByLabelText('Lignes à compléter à la main')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Emplacement de la couverture' })).toBeInTheDocument();
    expect(sheet).toHaveAttribute('data-format', 'A4');

    await userEvent.click(screen.getByLabelText('Inclure la couverture'));
    expect(screen.queryByRole('img', { name: 'Emplacement de la couverture' })).not.toBeInTheDocument();
  });

  test("switches the paper size like a book's sheet", async () => {
    const { container } = renderWithProviders(<BlankSheetPage />);

    await userEvent.click(screen.getByRole('button', { name: 'A6 · carte' }));
    expect(screen.getByRole('article', { name: 'Fiche de lecture' })).toHaveAttribute('data-format', 'A6');
    expect(container.querySelector('style')?.textContent).toContain('size: 105mm 148mm');
  });
});

describe('ReadingSheetsPage (#551)', () => {
  beforeEach(resetAuth);

  test('prints one sheet per selected title, a selected series as its volumes held', async () => {
    const titles: Record<string, string> = { a: 'Premier', b: 'Second', v1: 'Tome un', v2: 'Tome deux' };
    server.use(
      http.get('*/api/library/:id', ({ params }) =>
        HttpResponse.json(libraryItem({ id: String(params.id), book: { kind: 'BOOK', title: titles[String(params.id)] } }))),
      http.get('*/api/series/:id', () =>
        HttpResponse.json({
          id: 's1',
          title: 'Une série',
          volumes: [
            { volumeNumber: 1, libraryItemId: 'v1', owned: true },
            { volumeNumber: 2, libraryItemId: 'v2', owned: true },
            { volumeNumber: 3, owned: false },
          ],
        })),
    );
    renderWithProviders(<ReadingSheetsPage />, { route: '/sheets?items=a,b&series=s1', path: '/sheets' });

    expect(await screen.findByRole('heading', { name: 'Premier' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Tome deux' })).toBeInTheDocument();
    expect(screen.getAllByRole('article', { name: 'Fiche de lecture' })).toHaveLength(4);
  });

  /** #829: printed double-sided in a ring binder, the back pages keep their holes clear on the right — one-sided, every page is punched on the left. */
  test('alternates the binder margin from front to back page when printed double-sided', async () => {
    const titles: Record<string, string> = { a: 'Premier', b: 'Second', c: 'Troisième' };
    server.use(
      http.get('*/api/library/:id', ({ params }) =>
        HttpResponse.json(libraryItem({ id: String(params.id), book: { kind: 'BOOK', title: titles[String(params.id)] } }))),
    );
    renderWithProviders(<ReadingSheetsPage />, { route: '/sheets?items=a,b,c', path: '/sheets' });

    await screen.findByRole('heading', { name: 'Troisième' });
    const margins = () =>
      screen
        .getAllByRole('article', { name: 'Fiche de lecture' })
        .map((sheet) => sheet.style.getPropertyValue('--print-margin'));
    expect(screen.queryByLabelText('Recto verso (trous à droite au verso)')).not.toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Classeur à anneaux (marge pour les trous)'));
    // Printed one-sided, every sheet is punched on the left.
    expect(margins()).toEqual(['12mm 12mm 12mm 22mm', '12mm 12mm 12mm 22mm', '12mm 12mm 12mm 22mm']);
    await userEvent.click(screen.getByLabelText('Recto verso (trous à droite au verso)'));
    expect(margins()).toEqual(['12mm 12mm 12mm 22mm', '12mm 22mm 12mm 12mm', '12mm 12mm 12mm 22mm']);
  });

  /** #751: a volume read from a copy the reader does not have is in their library, and has a sheet. */
  test('prints a series volume the reader read without owning it', async () => {
    const titles: Record<string, string> = { v1: 'Tome un', v2: 'Tome lu sans être possédé' };
    server.use(
      http.get('*/api/library/:id', ({ params }) =>
        HttpResponse.json(libraryItem({ id: String(params.id), book: { kind: 'MANGA', title: titles[String(params.id)] } }))),
      http.get('*/api/series/:id', () =>
        HttpResponse.json({
          id: 's1',
          title: 'Une série',
          volumes: [
            { volumeNumber: 1, libraryItemId: 'v1', owned: true },
            { volumeNumber: 2, libraryItemId: 'v2', owned: false, read: true },
          ],
        })),
    );
    renderWithProviders(<ReadingSheetsPage />, { route: '/sheets?series=s1', path: '/sheets' });

    expect(await screen.findByRole('heading', { name: 'Tome lu sans être possédé' })).toBeInTheDocument();
    expect(screen.getAllByRole('article', { name: 'Fiche de lecture' })).toHaveLength(2);
  });

  test('says so when nothing was selected', async () => {
    renderWithProviders(<ReadingSheetsPage />, { route: '/sheets', path: '/sheets' });
    expect(await screen.findByText('Aucun titre à imprimer.')).toBeInTheDocument();
  });
});
