import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth } from '../../test/oidcMock';
import type { ReadingSpanDto } from '../../api/generated/librarius';
import { SHEET_THEME_STORAGE_KEY } from './readingSheet';
import { BLANK_LIST_ROWS, LIST_ROWS_PER_PAGE } from './readingListPages';
import { timeline } from '../../test/fixtures';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { ReadingListPage } = await import('./ReadingListPage');

/** What `/api/stats/readings` answers for the year, and the window it was asked for. */
function readingsReturn(readings: ReadingSpanDto[]) {
  const asked: { from: string | null; to: string | null }[] = [];
  server.use(
    http.get('*/api/stats/readings', ({ request }) => {
      const url = new URL(request.url);
      asked.push({ from: url.searchParams.get('from'), to: url.searchParams.get('to') });
      return HttpResponse.json(readings);
    }),
  );
  return asked;
}

const renderList = (route = '/sheet/list?year=2025') =>
  renderWithProviders(<ReadingListPage />, { route, path: '/sheet/list' });

describe('ReadingListPage (#661)', () => {
  beforeEach(() => {
    resetAuth();
    localStorage.removeItem(SHEET_THEME_STORAGE_KEY);
  });

  test('lists the year read, one row per title: title, finished on, stars, pages', async () => {
    const asked = readingsReturn([
      { itemId: 'a', title: 'Dune', finishedAt: '2025-02-03', rating: 4, pageCount: 704 },
      { itemId: 'b', title: 'Ubik', finishedAt: '2025-06-01', finishedMonthOnly: true },
    ]);
    renderList();

    const table = await screen.findByRole('table', { name: 'Liste de lecture 2025' });
    expect(asked).toEqual([{ from: '2025-01-01', to: '2025-12-31' }]);
    const headers = within(table).getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).toEqual(['Titre', 'Terminé le', 'Note', 'Pages']);

    const [, dune, ubik] = within(table).getAllByRole('row');
    const duneCells = within(dune).getAllByRole('cell');
    expect(duneCells[0]).toHaveTextContent('Dune');
    expect(duneCells[1]).toHaveTextContent('03/02/2025');
    expect(within(duneCells[2]).getByRole('img', { name: 'Note : 4 sur 5' })).toBeInTheDocument();
    expect(duneCells[3]).toHaveTextContent('704');

    // A month known alone is printed as such; a missing page count leaves the cell blank.
    const ubikCells = within(ubik).getAllByRole('cell');
    expect(ubikCells[1]).toHaveTextContent('06/2025');
    // #676: an unrated title still shows the five stars, all outlined, to fill in by hand.
    expect(ubikCells[2]).toHaveTextContent('☆☆☆☆☆');
    expect(within(ubikCells[2]).queryByRole('img', { name: /Note/ })).not.toBeInTheDocument();
    expect(ubikCells[3]).toHaveTextContent('');
  });

  /** #669: one line at the top — the list, its year and the brand — and no heading repeating it. */
  test('names the list and its year once, in the header', async () => {
    readingsReturn([{ itemId: 'a', title: 'Dune', finishedAt: '2025-02-03' }]);
    renderList();

    const sheet = await screen.findByRole('article', { name: 'Liste de lecture 2025' });
    expect(within(sheet).getByText('Liste de lecture 2025')).toBeInTheDocument();
    expect(within(sheet).queryByRole('heading')).not.toBeInTheDocument();
  });

  /** #829: printed double-sided in a ring binder, a back sheet keeps its holes clear on the right. */
  test('alternates the binder margin from front to back sheet when printed double-sided', async () => {
    readingsReturn(
      Array.from({ length: LIST_ROWS_PER_PAGE.A4 + 1 }, (_, i) => ({
        itemId: `r${i}`,
        title: `Titre ${i + 1}`,
        finishedAt: '2025-01-02',
      })),
    );
    renderList();

    await screen.findAllByRole('article', { name: /Liste de lecture 2025/ });
    const margins = () =>
      screen
        .getAllByRole('article', { name: /Liste de lecture 2025/ })
        .map((sheet) => sheet.style.getPropertyValue('--print-margin'));
    await userEvent.click(screen.getByLabelText('Classeur à anneaux (marge pour les trous)'));
    expect(margins()).toEqual(['12mm 12mm 12mm 22mm', '12mm 12mm 12mm 22mm']);
    await userEvent.click(screen.getByLabelText('Recto verso (trous à droite au verso)'));
    expect(margins()).toEqual(['12mm 12mm 12mm 22mm', '12mm 22mm 12mm 12mm']);
  });

  /** #666: past what a page holds, the rows go on to the next sheet. */
  test('splits a long year across sheets, each with its column titles', async () => {
    const perPage = LIST_ROWS_PER_PAGE.A4;
    const count = perPage * 2 + 3;
    readingsReturn(
      Array.from({ length: count }, (_, i) => ({
        itemId: `r${i}`,
        title: `Titre ${i + 1}`,
        finishedAt: `2025-01-${String((i % 28) + 1).padStart(2, '0')}`,
      })),
    );
    renderList();

    const sheets = await screen.findAllByRole('article', { name: /Liste de lecture 2025/ });
    expect(sheets).toHaveLength(3);
    expect(within(sheets[0]).getByText('1 / 3')).toBeInTheDocument();
    expect(within(sheets[2]).getByText('3 / 3')).toBeInTheDocument();
    for (const sheet of sheets) expect(within(sheet).getAllByRole('columnheader')).toHaveLength(4);
    const bodyRows = (sheet: HTMLElement) => within(sheet).getAllByRole('row').slice(1);
    const filled = (sheet: HTMLElement) => bodyRows(sheet).filter((row) => row.textContent?.includes('Titre'));
    expect(filled(sheets[0])).toHaveLength(perPage);
    expect(filled(sheets[2])).toHaveLength(3);
    // #671: the last sheet runs to its bottom too, its free rows left to write on by hand.
    expect(bodyRows(sheets[2])).toHaveLength(perPage);
    // The order runs on from one sheet to the next.
    expect(within(bodyRows(sheets[1])[0]).getAllByRole('cell')[0]).toHaveTextContent(`Titre ${perPage + 1}`);

    // A smaller paper holds fewer rows, so more sheets.
    await userEvent.click(screen.getByRole('button', { name: 'A6 · carte' }));
    expect(screen.getAllByRole('article')).toHaveLength(Math.ceil(count / LIST_ROWS_PER_PAGE.A6));
  });

  test('prints no page number on a list that fits one sheet', async () => {
    readingsReturn([{ itemId: 'a', title: 'Dune', finishedAt: '2025-02-03' }]);
    renderList();
    const sheet = await screen.findByRole('article');
    expect(within(sheet).queryByText('1 / 1')).not.toBeInTheDocument();
  });

  /** #668: the year is picked on the print screen, over the years read in. */
  test('steps to another year read in, from the print toolbar', async () => {
    const asked = readingsReturn([{ itemId: 'a', title: 'Dune', finishedAt: '2025-02-03' }]);
    const thisYear = new Date().getFullYear();
    server.use(
      http.get('*/api/stats/timeline', () =>
        HttpResponse.json(timeline({ points: [{ period: '2019', books: 4, pages: 900 }, { period: '2025', books: 1, pages: 100 }] })),
      ),
    );
    renderList('/sheet/list?year=2025');
    await screen.findByRole('table');

    // Back past the years with no reading, to 2019; nothing older.
    await userEvent.click(screen.getByRole('button', { name: 'Année précédente' }));
    await screen.findByText('2019', { selector: '[aria-live]' });
    expect(asked.at(-1)).toEqual({ from: '2019-01-01', to: '2019-12-31' });
    expect(screen.getByRole('button', { name: 'Année précédente' })).toBeDisabled();

    // Forward again, up to this year — whose list is empty, the arrows still there.
    for (let i = 0; i < 4 && !screen.getByRole('button', { name: 'Année suivante' }).hasAttribute('disabled'); i++) {
      await userEvent.click(screen.getByRole('button', { name: 'Année suivante' }));
    }
    expect(await screen.findByText(String(thisYear), { selector: '[aria-live]' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Année suivante' })).toBeDisabled();
  });

  test('keeps the year arrows on a year with no reading', async () => {
    readingsReturn([]);
    renderList();
    expect(await screen.findByText('Aucune lecture terminée en 2025.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Année précédente' })).toBeInTheDocument();
  });

  test('keeps the order of the finish dates', async () => {
    readingsReturn([
      { itemId: 'a', title: 'Premier', finishedAt: '2025-01-10' },
      { itemId: 'b', title: 'Second', finishedAt: '2025-03-10' },
    ]);
    renderList();

    const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1);
    // The empty rows closing the sheet (#671) come after the readings.
    const titles = rows.map((row) => within(row).getAllByRole('cell')[0].textContent).filter(Boolean);
    expect(titles).toEqual(['Premier', 'Second']);
  });

  test('defaults to the current year', async () => {
    const asked = readingsReturn([]);
    renderList('/sheet/list');
    const year = new Date().getFullYear();
    await screen.findByText(`Aucune lecture terminée en ${year}.`);
    expect(asked[0]).toEqual({ from: `${year}-01-01`, to: `${year}-12-31` });
  });

  test('says when the year holds no reading', async () => {
    readingsReturn([]);
    renderList();
    expect(await screen.findByText('Aucune lecture terminée en 2025.')).toBeInTheDocument();
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
  });

  test('leaves out a reading started this year and finished the next (#786)', async () => {
    readingsReturn([
      { itemId: 'a', title: 'Dune', finishedAt: '2025-02-03' },
      { itemId: 'b', title: 'Ubik', startedAt: '2025-12-28', finishedAt: '2026-01-04' },
    ]);
    renderList();

    const table = await screen.findByRole('table', { name: 'Liste de lecture 2025' });
    expect(within(table).getByText('Dune')).toBeInTheDocument();
    expect(within(table).queryByText('Ubik')).not.toBeInTheDocument();
  });

  test('offers a retry when the readings cannot be loaded', async () => {
    server.use(http.get('*/api/stats/readings', () => new HttpResponse(null, { status: 500 })));
    renderList();
    expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });

  test('follows the theme picked in Settings, and has no cover to toggle', async () => {
    localStorage.setItem(SHEET_THEME_STORAGE_KEY, 'classic');
    readingsReturn([{ itemId: 'a', title: 'Dune', finishedAt: '2025-02-03' }]);
    renderList();

    expect(await screen.findByRole('article', { name: 'Liste de lecture 2025' })).toHaveAttribute('data-theme', 'classic');
    expect(screen.queryByLabelText('Inclure la couverture')).not.toBeInTheDocument();
  });
});

describe('the blank reading list (#661)', () => {
  test('rules empty rows to fill in by hand under the four columns', async () => {
    const asked = readingsReturn([]);
    renderList('/sheet/list?blank');

    const table = await screen.findByRole('table', { name: 'Liste de lecture' });
    expect(asked).toEqual([]);
    // Exactly one page of rows (#666): the blank list never runs onto a second sheet.
    expect(screen.getAllByRole('article')).toHaveLength(1);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(BLANK_LIST_ROWS.A4);
    // No year to step through on a blank list.
    expect(screen.queryByRole('button', { name: 'Année précédente' })).not.toBeInTheDocument();
    expect(within(rows[0]).getAllByRole('cell')).toHaveLength(4);
    expect(rows.every((row) => row.textContent?.trim() === '' || /☆/.test(row.textContent ?? ''))).toBe(true);
    // #671: an empty row's stars are a rated row's stars, all five outlined — same face, size, spacing.
    const stars = within(rows[0]).getAllByRole('cell')[2].firstElementChild?.firstElementChild;
    expect(stars?.children).toHaveLength(5);
    expect(stars?.textContent).toBe('☆☆☆☆☆');
  });
});

/**
 * #822: printing hides the measuring sheet (`display: none`), and the faces the print loads
 * measure it again. Read then, the sheet has no box: the rows it had counted must stand, or the
 * list falls back to the worst-case count and runs onto a second page.
 */
describe('the blank reading list printed double-sided (#829)', () => {
  beforeEach(resetAuth);

  test('prints its back too, punched on the right', async () => {
    renderList('/sheet/list?blank');
    await screen.findAllByRole('article', { name: /Liste de lecture/ });
    await userEvent.click(screen.getByLabelText('Classeur à anneaux (marge pour les trous)'));
    await userEvent.click(screen.getByLabelText('Recto verso (trous à droite au verso)'));
    const sheets = screen.getAllByRole('article', { name: /Liste de lecture/ });
    expect(sheets.map((sheet) => sheet.style.getPropertyValue('--print-margin'))).toEqual([
      '12mm 12mm 12mm 22mm',
      '12mm 22mm 12mm 12mm',
    ]);
    // Two faces of one sheet, not two pages of a list: no page number.
    expect(within(sheets[1]).queryByText('2 / 2')).not.toBeInTheDocument();
  });
});

describe('the blank reading list in print (#822)', () => {
  test('keeps the rows measured on screen when printing hides the measuring sheet', async () => {
    let laidOut = true;
    const box = (height: number, top = 0) =>
      ({ top, bottom: top + height, height, width: 100, left: 0, right: 100, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;
    const rect = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      if (!laidOut) return box(0);
      if (this.tagName === 'ARTICLE') return box(1000);
      if (this.tagName === 'TBODY') return box(800, 100);
      if (this.tagName === 'TR') return box(100);
      return box(0);
    });
    const realStyle = window.getComputedStyle;
    const style = vi.spyOn(window, 'getComputedStyle').mockImplementation((element: Element) =>
      element.tagName === 'ARTICLE'
        ? ({ paddingBottom: '0px', borderBottomWidth: '0px' } as CSSStyleDeclaration)
        : realStyle(element));
    const fonts = Object.assign(new EventTarget(), { ready: Promise.resolve() });
    Object.defineProperty(document, 'fonts', { value: fonts, configurable: true });
    try {
      renderList('/sheet/list?blank');
      const table = await screen.findByRole('table', { name: 'Liste de lecture' });
      // 899 px of room under the column titles, 100 px a row.
      await vi.waitFor(() => expect(within(table).getAllByRole('row').slice(1)).toHaveLength(8));

      laidOut = false;
      fonts.dispatchEvent(new Event('loadingdone'));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(within(table).getAllByRole('row').slice(1)).toHaveLength(8);
      expect(screen.getAllByRole('article')).toHaveLength(1);
    } finally {
      rect.mockRestore();
      style.mockRestore();
      Reflect.deleteProperty(document, 'fonts');
    }
  });
});
