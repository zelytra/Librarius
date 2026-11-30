import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth } from '../../test/oidcMock';
import type { ReadingSpanDto } from '../../api/generated/librarius';
import { SHEET_THEME_STORAGE_KEY } from './readingSheet';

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

    const table = await screen.findByRole('table', { name: 'Lectures de 2025' });
    expect(asked).toEqual([{ from: '2025-01-01', to: '2025-12-31' }]);
    const headers = within(table).getAllByRole('columnheader').map((th) => th.textContent);
    expect(headers).toEqual(['Titre', 'Terminé le', 'Note', 'Pages']);

    const [, dune, ubik] = within(table).getAllByRole('row');
    const duneCells = within(dune).getAllByRole('cell');
    expect(duneCells[0]).toHaveTextContent('Dune');
    expect(duneCells[1]).toHaveTextContent('3 février 2025');
    expect(within(duneCells[2]).getByRole('img', { name: 'Note : 4 sur 5' })).toBeInTheDocument();
    expect(duneCells[3]).toHaveTextContent('704');

    // A month known alone is printed as such; a missing rating or page count leaves the cell blank.
    const ubikCells = within(ubik).getAllByRole('cell');
    expect(ubikCells[1]).toHaveTextContent('juin 2025');
    expect(within(ubikCells[2]).queryByRole('img')).not.toBeInTheDocument();
    expect(ubikCells[3]).toHaveTextContent('');
  });

  test('keeps the order of the finish dates', async () => {
    readingsReturn([
      { itemId: 'a', title: 'Premier', finishedAt: '2025-01-10' },
      { itemId: 'b', title: 'Second', finishedAt: '2025-03-10' },
    ]);
    renderList();

    const rows = within(await screen.findByRole('table')).getAllByRole('row').slice(1);
    expect(rows.map((row) => within(row).getAllByRole('cell')[0].textContent)).toEqual(['Premier', 'Second']);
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

  test('offers a retry when the readings cannot be loaded', async () => {
    server.use(http.get('*/api/stats/readings', () => new HttpResponse(null, { status: 500 })));
    renderList();
    expect(await screen.findByRole('button', { name: /Réessayer/ })).toBeInTheDocument();
  });

  test('follows the theme picked in Settings, and has no cover to toggle', async () => {
    localStorage.setItem(SHEET_THEME_STORAGE_KEY, 'classic');
    readingsReturn([{ itemId: 'a', title: 'Dune', finishedAt: '2025-02-03' }]);
    renderList();

    expect(await screen.findByRole('article', { name: 'Liste de lecture' })).toHaveAttribute('data-theme', 'classic');
    expect(screen.queryByLabelText('Inclure la couverture')).not.toBeInTheDocument();
  });
});

describe('the blank reading list (#661)', () => {
  test('rules empty rows to fill in by hand under the four columns', async () => {
    const asked = readingsReturn([]);
    renderList('/sheet/list?blank');

    const table = await screen.findByRole('table', { name: 'Liste de lecture' });
    expect(asked).toEqual([]);
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.length).toBeGreaterThan(10);
    expect(within(rows[0]).getAllByRole('cell')).toHaveLength(4);
    expect(rows.every((row) => row.textContent?.trim() === '' || /☆/.test(row.textContent ?? ''))).toBe(true);
  });
});
