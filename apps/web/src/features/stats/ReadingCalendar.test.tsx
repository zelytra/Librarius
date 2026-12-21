import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { ReadingCalendar } = await import('./ReadingCalendar');

/** #479: the readings of a month, start to finish, with how long each took. */
describe('ReadingCalendar', () => {
  test('lists the month’s readings with their dates and duration, and tints the days read', async () => {
    const asked: string[] = [];
    server.use(http.get('*/api/stats/readings', ({ request }) => {
      const url = new URL(request.url);
      asked.push(`${url.searchParams.get('from')}..${url.searchParams.get('to')}`);
      return HttpResponse.json(url.searchParams.get('from') === '2021-03-01'
        ? [{ itemId: 'i1', title: 'Dune', kind: 'BOOK', startedAt: '2021-03-05', finishedAt: '2021-03-19', days: 15 }]
        : []);
    }));
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    expect(await screen.findByText('Dune')).toBeInTheDocument();
    expect(screen.getByText('Du 5 au 19 mars · 15 jours')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /mars 2021/i })).toBeInTheDocument();
    // The days the reading covered are marked on the grid, for a screen reader too.
    expect(screen.getByLabelText('12 mars : 1 lecture')).toBeInTheDocument();
    expect(screen.queryByLabelText('20 mars : 1 lecture')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Mois suivant' }));
    expect(await screen.findByText('Aucune lecture ce mois-ci.')).toBeInTheDocument();
    await waitFor(() => expect(asked).toContain('2021-04-01..2021-04-30'));
  });

  const reading = (id: string, title: string, startedAt: string | undefined, finishedAt: string, coverUrl?: string) =>
    ({ itemId: id, title, kind: 'BOOK', startedAt, finishedAt, days: 1, coverUrl });

  function readingsReturn(readings: unknown[]) {
    server.use(http.get('*/api/stats/readings', () => HttpResponse.json(readings)));
  }

  /** #567: each row of the list under the grid carries the book's cover. */
  test('shows each listed reading with its cover', async () => {
    readingsReturn([
      reading('i1', 'Dune', '2021-03-05', '2021-03-19', 'https://cover.test/dune.jpg'),
      reading('i2', 'Sans couverture', '2021-03-02', '2021-03-03'),
    ]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    const dune = (await screen.findByText('Dune')).closest('li')!;
    expect(dune.querySelector('img')).toHaveAttribute('src', 'https://cover.test/dune.jpg');
    // Without an image, a coloured spine stands in, as everywhere else.
    const bare = screen.getByText('Sans couverture').closest('li')!;
    expect(bare.querySelector('[data-cover]')).not.toBeNull();
  });

  /** #643: a listed reading opens the book's screen. */
  test('links each listed reading to the book’s Detail screen', async () => {
    readingsReturn([
      reading('i1', 'Dune', '2021-03-05', '2021-03-19', 'https://cover.test/dune.jpg'),
      reading('i2', 'Hyperion', undefined, '2021-03-12'),
    ]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    expect(await screen.findByRole('link', { name: /Dune/ })).toHaveAttribute('href', '/detail/i1');
    expect(screen.getByRole('link', { name: /Hyperion/ })).toHaveAttribute('href', '/detail/i2');
  });

  /** #819: the readings narrowed to one kind, on the grid and in the list alike. */
  test('filters the month by kind, and « Tout » brings every reading back', async () => {
    readingsReturn([
      reading('i1', 'Dune', '2021-03-05', '2021-03-08'),
      { ...reading('i2', 'One Piece 1', '2021-03-20', '2021-03-21'), kind: 'MANGA' },
    ]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    expect(await screen.findByText('Dune')).toBeInTheDocument();
    const filter = screen.getByRole('group', { name: 'Type' });
    await userEvent.click(within(filter).getByRole('button', { name: 'Mangas' }));

    expect(screen.queryByText('Dune')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('6 mars : 1 lecture')).not.toBeInTheDocument();
    expect(screen.getByText('One Piece 1')).toBeInTheDocument();
    expect(screen.getByLabelText('20 mars : 1 lecture')).toBeInTheDocument();

    await userEvent.click(within(filter).getByRole('button', { name: 'Tout' }));
    expect(screen.getByText('Dune')).toBeInTheDocument();
  });

  /** #818: poetry can be picked out of the month too. */
  test('offers poetry among the kinds to filter by', async () => {
    readingsReturn([{ ...reading('i3', 'Les Fleurs du mal', '2021-03-02', '2021-03-04'), kind: 'POETRY' }]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    await userEvent.click(within(await screen.findByRole('group', { name: 'Type' })).getByRole('button', { name: 'Poésie' }));

    expect(screen.getByText('Les Fleurs du mal')).toBeInTheDocument();
  });

  /** #651: a reading known by its month alone is listed in the month, and placed on no day. */
  test('lists a reading known by its month without placing it on a day', async () => {
    readingsReturn([
      { ...reading('i9', 'Mois seul', undefined, '2021-03-01', 'https://cover.test/m.jpg'), finishedMonthOnly: true },
    ]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    expect(await screen.findByText('Mois seul')).toBeInTheDocument();
    expect(screen.getByText('En mars 2021')).toBeInTheDocument();
    expect(screen.queryByLabelText('1 mars : 1 lecture')).not.toBeInTheDocument();
  });

  /** #485: a book shows in the day it was finished, as its cover. */
  test('places each finished book in its day, as its cover', async () => {
    readingsReturn([
      reading('i1', 'Dune', '2021-03-05', '2021-03-19', 'https://covers.example/dune.jpg'),
      reading('i2', 'Hyperion', undefined, '2021-03-19'),
    ]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    const day = await screen.findByRole('button', { name: '19 mars : 2 lectures' });
    expect(day.querySelector('img')).toHaveAttribute('src', 'https://covers.example/dune.jpg');
    // The second book of the day is counted on the cell, not hidden.
    expect(day).toHaveTextContent('+1');
    // A day covered by a reading but not its last carries no cover.
    expect(screen.getByRole('button', { name: '12 mars : 1 lecture' }).querySelector('img')).toBeNull();
  });

  /** #485: a day picked lists its own readings only; picked again, the month comes back. */
  test('lists the readings of the day picked on the grid', async () => {
    readingsReturn([
      reading('i1', 'Dune', '2021-03-05', '2021-03-08'),
      reading('i2', 'Hyperion', '2021-03-20', '2021-03-22'),
    ]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    const day = await screen.findByRole('button', { name: '21 mars : 1 lecture' });
    await userEvent.click(day);
    expect(day).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByText('Hyperion')).toBeInTheDocument();
    expect(screen.queryByText('Dune')).not.toBeInTheDocument();

    await userEvent.click(day);
    expect(day).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('Dune')).toBeInTheDocument();
  });

  /** #485: a busy month no longer runs down the page. */
  test('lists the first readings of the month and the rest on demand', async () => {
    readingsReturn(Array.from({ length: 7 }, (_, i) => reading(`i${i}`, `Livre ${i}`, undefined, `2021-03-1${i}`)));
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    expect(await screen.findByText('Livre 0')).toBeInTheDocument();
    expect(screen.queryByText('Livre 4')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Voir les 3 autres lectures' }));
    expect(screen.getByText('Livre 6')).toBeInTheDocument();
  });
  /** #786: a reading that runs on into the next month shows in the month it started. */
  test('tints and lists a reading that ends in the next month', async () => {
    readingsReturn([{ ...reading('i1', 'Dune', '2021-11-25', '2021-12-03'), days: 9 }]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-11" />);

    expect(await screen.findByText('Du 25 novembre au 3 décembre · 9 jours')).toBeInTheDocument();
    expect(screen.getByLabelText('26 novembre : 1 lecture')).toBeInTheDocument();
    expect(screen.queryByText('Aucune lecture ce mois-ci.')).not.toBeInTheDocument();
  });

  /** #789: a busy day is listed a few at a time, in order, under a header naming it. */
  test('lists a busy day a few at a time, sorted, under a header that leads back to the month', async () => {
    readingsReturn([
      reading('a', 'Autre', '2021-03-02', '2021-03-02'),
      ...[10, 2, 1, 7, 3, 100].map((n) => reading(`op${n}`, `One Piece - Tome ${n}`, undefined, '2021-03-16')),
    ]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    await userEvent.click(await screen.findByRole('button', { name: '16 mars : 6 lectures' }));
    expect(screen.getByText('16 mars · 6 lectures')).toBeInTheDocument();
    const titles = () => screen.getAllByRole('link').map((l) => l.textContent);
    expect(titles()).toEqual([
      expect.stringContaining('Tome 1'), expect.stringContaining('Tome 2'),
      expect.stringContaining('Tome 3'), expect.stringContaining('Tome 7'),
    ]);
    await userEvent.click(screen.getByRole('button', { name: 'Voir les 2 autres lectures' }));
    expect(titles()).toHaveLength(6);
    expect(titles()[5]).toContain('Tome 100');

    await userEvent.click(screen.getByRole('button', { name: 'Tout le mois' }));
    expect(screen.queryByText('16 mars · 6 lectures')).not.toBeInTheDocument();
    expect(screen.getByText('Autre')).toBeInTheDocument();
  });

  /** #789: a cover that fails to load gives way to the coloured placeholder. */
  test('falls back to the placeholder when a cover fails to load', async () => {
    readingsReturn([reading('i1', 'Dune', '2021-03-05', '2021-03-19', 'https://cover.test/broken.jpg')]);
    renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

    const row = (await screen.findByText('Dune')).closest('li')!;
    fireEvent.error(row.querySelector('img')!);
    expect(row.querySelector('img')).toBeNull();
    expect(row.querySelector('[data-cover]')).not.toBeNull();
  });

  describe('getting around (#790)', () => {
    afterEach(() => {
      vi.useRealTimers();
      resetAuth();
    });

    function monthsReturn(months: { month: string; readings: number }[], undated = 0) {
      server.use(http.get('*/api/stats/readings/months', () => HttpResponse.json({ months, undated })));
    }

    test('opens on the latest month read when this one holds none', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-12-09T12:00:00Z'));
      monthsReturn([{ month: '2027-03', readings: 1 }, { month: '2022-07', readings: 312 }, { month: '2021-03', readings: 2 }]);
      readingsReturn([]);
      renderWithProviders(<ReadingCalendar />);

      expect(await screen.findByRole('heading', { name: /juillet 2022/i })).toBeInTheDocument();
    });

    test('opens on this month, in the reader’s zone, and marks today', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      // Still 31 December in UTC, already 1 January in Paris (#787).
      vi.setSystemTime(new Date('2026-12-31T23:30:00Z'));
      setAuthenticated(true);
      server.use(http.get('*/api/me', () => HttpResponse.json({ id: 'alice', timeZone: 'Europe/Paris' })));
      monthsReturn([{ month: '2027-01', readings: 1 }]);
      readingsReturn([]);
      renderWithProviders(<ReadingCalendar />);

      expect(await screen.findByRole('heading', { name: /janvier 2027/i })).toBeInTheDocument();
      expect(screen.getByText('1', { selector: '[aria-current="date"], [aria-current="date"] *' })).toBeInTheDocument();
      // Nothing to read ahead of today.
      expect(screen.getByRole('button', { name: 'Mois suivant' })).toBeDisabled();
    });

    test('jumps to any month read from the picker', async () => {
      monthsReturn([{ month: '2022-07', readings: 312 }, { month: '2021-03', readings: 2 }]);
      readingsReturn([]);
      renderWithProviders(<ReadingCalendar initialMonth="2022-07" />);

      const picker = await screen.findByRole('combobox', { name: 'Aller au mois' });
      expect(await screen.findByRole('option', { name: 'juillet 2022 · 312 lectures' })).toBeInTheDocument();
      await userEvent.selectOptions(picker, '2021-03');
      expect(await screen.findByRole('heading', { name: /mars 2021/i })).toBeInTheDocument();
    });

    test('says how many read titles have no date to show', async () => {
      monthsReturn([{ month: '2021-03', readings: 2 }], 2313);
      readingsReturn([]);
      renderWithProviders(<ReadingCalendar initialMonth="2021-03" />);

      expect(await screen.findByText(/2\u202f?\s?313 livres lus sans date de fin n'apparaissent pas ici/)).toBeInTheDocument();
    });
  });
});
