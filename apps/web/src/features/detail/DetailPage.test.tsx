import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Toaster } from '../../shared/ui/Toaster';
import { resetToasts } from '../../shared/ui/toast';
import { Route, Routes } from 'react-router';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { TestProviders, renderWithProviders } from '../../test/utils';
import { BUILTIN_CATEGORIES, libraryItem } from '../../test/fixtures';
import { http, HttpResponse, libraryItemReturns, seriesReturns, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';
import { todayIn } from '../../shared/today';
import { useGetApiSeries } from '../../api/generated/librarius';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { DetailPage } = await import('./DetailPage');

const ITEM = libraryItem({ id: 'item-1' });

/** A title being read, three hundred pages long so the percentages come out whole. */
const READING = libraryItem({
  id: 'item-1',
  status: 'READING',
  book: { kind: 'BOOK', title: 'Le Nom du vent', authors: 'Patrick Rothfuss', pageCount: 300 },
  progress: { currentPage: 30, percent: 10 },
});

function renderDetail(id = 'item-1') {
  return renderWithProviders(<DetailPage />, { route: `/detail/${id}`, path: '/detail/:id' });
}

/**
 * Serves `/api/library/{id}` from a single mutable item, so a test can check that the
 * screen re-reads it after a mutation instead of patching its own state.
 */
function servesMutableItem() {
  let item = { ...ITEM };
  server.use(http.get('*/api/library/:id', ({ params }) =>
    params.id === ITEM.id ? HttpResponse.json(item) : new HttpResponse(null, { status: 404 })));
  return {
    current: () => item,
    set: (next: typeof ITEM) => {
      item = next;
    },
  };
}

describe('DetailPage', () => {
  beforeEach(() => {
    resetAuth();
    resetToasts();
  });

  /** #411: both status families on the page, the ownership written on a tap. */
  test('sets the ownership of a title from its page, and says so', async () => {
    libraryItemReturns(ITEM);
    const sent: unknown[] = [];
    server.use(http.put('*/api/library/:id/ownership', async ({ request }) => {
      const body = await request.json();
      sent.push(body);
      return HttpResponse.json({ ...ITEM, ownership: 'BORROWED' });
    }));
    renderWithProviders(<><DetailPage /><Toaster /></>, { route: '/detail/item-1', path: '/detail/:id' });

    const ownership = await screen.findByRole('radiogroup', { name: 'Possession' });
    expect(within(ownership).getByRole('radio', { name: 'Possédé' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(ownership).getByRole('radio', { name: 'Emprunté' }));

    await waitFor(() => expect(sent).toEqual([{ ownership: 'BORROWED' }]));
    expect(await screen.findByText('Possession : Emprunté')).toBeInTheDocument();
  });

  /** #413: a reading status picked on the chips is confirmed out loud. */
  test('confirms a reading status change with a message', async () => {
    libraryItemReturns({ ...ITEM, status: 'TO_READ' });
    server.use(http.put('*/api/library/:id/progress', () => new HttpResponse(null, { status: 204 })));
    renderWithProviders(<><DetailPage /><Toaster /></>, { route: '/detail/item-1', path: '/detail/:id' });

    const reading = await screen.findByRole('radiogroup', { name: 'Lecture' });
    await userEvent.click(within(reading).getByRole('radio', { name: 'En cours' }));

    expect(await screen.findByText('Statut de lecture : En cours')).toBeInTheDocument();
  });

  /** #815: the chosen reading status is tapped off, which puts the title back on the pile. */
  describe('clearing the reading status', () => {
    function clears(item: typeof ITEM) {
      const sent: Record<string, unknown>[] = [];
      server.use(http.put('*/api/library/:id/progress', async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return new HttpResponse(null, { status: 204 });
      }));
      libraryItemReturns(item);
      renderWithProviders(<><DetailPage /><Toaster /></>, { route: '/detail/item-1', path: '/detail/:id' });
      return sent;
    }

    test('tapping the chosen status again sends the title back to the pile', async () => {
      const sent = clears({ ...ITEM, status: 'READING', progress: { currentPage: 30, startedAt: '2026-12-01' } });
      const reading = await screen.findByRole('radiogroup', { name: 'Lecture' });
      expect(reading.parentElement).toHaveTextContent('Facultatif');
      await userEvent.click(within(reading).getByRole('radio', { name: 'En cours' }));

      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ status: 'TO_READ' });
      expect(await screen.findByText('Statut de lecture : Pile à lire')).toBeInTheDocument();
    });

    test('the toast puts a finished reading back, dates and all', async () => {
      const sent = clears({
        ...ITEM,
        status: 'READ',
        progress: { percent: 100, startedAt: '2026-11-25', finishedAt: '2026-12-03' },
      });
      const reading = await screen.findByRole('radiogroup', { name: 'Lecture' });
      await userEvent.click(within(reading).getByRole('radio', { name: 'Lu' }));
      await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));

      await waitFor(() => expect(sent).toHaveLength(2));
      expect(sent[0]).toMatchObject({ status: 'TO_READ' });
      expect(sent[1]).toMatchObject({ status: 'READ', startedAt: '2026-11-25', finishedAt: '2026-12-03' });
    });

    test('a title already on the pile stays there, nothing is sent', async () => {
      const sent = clears({ ...ITEM, status: 'TO_READ' });
      const reading = await screen.findByRole('radiogroup', { name: 'Lecture' });
      await userEvent.click(within(reading).getByRole('radio', { name: 'Pile à lire' }));

      expect(sent).toEqual([]);
    });
  });

  /** #788: a finished reading is replaced only once the reader says so, and can be put back. */
  describe('reading a finished book again', () => {
    const FINISHED = {
      ...ITEM,
      status: 'READ' as const,
      progress: { percent: 100, startedAt: '2026-11-25', finishedAt: '2026-12-03' },
    };

    function readAgain() {
      const sent: Record<string, unknown>[] = [];
      server.use(http.put('*/api/library/:id/progress', async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return new HttpResponse(null, { status: 204 });
      }));
      libraryItemReturns(FINISHED);
      renderWithProviders(<><DetailPage /><Toaster /></>, { route: '/detail/item-1', path: '/detail/:id' });
      return sent;
    }

    test('asks first, naming the reading it replaces, and writes nothing on cancel', async () => {
      const sent = readAgain();
      const reading = await screen.findByRole('radiogroup', { name: 'Lecture' });
      await userEvent.click(within(reading).getByRole('radio', { name: 'En cours' }));

      const dialog = await screen.findByRole('dialog', { name: 'Relire ce livre ?' });
      expect(dialog).toHaveTextContent('Ta lecture du 25 novembre au 3 décembre 2026 sera remplacée');
      await userEvent.click(within(dialog).getByRole('button', { name: 'Annuler' }));

      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(sent).toEqual([]);
    });

    test('starts it again once confirmed, and the toast puts the old reading back', async () => {
      const sent = readAgain();
      const reading = await screen.findByRole('radiogroup', { name: 'Lecture' });
      await userEvent.click(within(reading).getByRole('radio', { name: 'En cours' }));
      const dialog = await screen.findByRole('dialog', { name: 'Relire ce livre ?' });
      await userEvent.click(within(dialog).getByRole('button', { name: 'Relire' }));

      await waitFor(() => expect(sent).toHaveLength(1));
      expect(sent[0]).toMatchObject({ status: 'READING' });
      await userEvent.click(await screen.findByRole('button', { name: 'Annuler' }));

      await waitFor(() => expect(sent).toHaveLength(2));
      expect(sent[1]).toMatchObject({ status: 'READ', startedAt: '2026-11-25', finishedAt: '2026-12-03', percent: 100 });
    });
  });

  /**
   * #636: the price is the shared record's, shown as it is; there is no field to enter one —
   * it is corrected for everyone through « Proposer une modification ».
   */
  test('shows the publisher price, with no field to enter a price or a page count', async () => {
    libraryItemReturns({ ...ITEM, book: { ...ITEM.book, listPrice: 9.9 } });
    renderDetail();

    expect(await screen.findByText('Prix neuf (BnF)')).toBeInTheDocument();
    expect(screen.getByText(/9,90/)).toBeInTheDocument();
    expect(screen.getByText(/Proposer une modification/, { selector: 'p' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Saisir un prix' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Nombre de pages de ton exemplaire')).not.toBeInTheDocument();
    expect(screen.queryByText('Pages de ton exemplaire')).not.toBeInTheDocument();
  });

  /** #772: the price says which ISBN it is the price of. */
  test('names the ISBN the publisher price belongs to', async () => {
    libraryItemReturns({ ...ITEM, book: { ...ITEM.book, listPrice: 9.9, isbn13: '9780441013593' } });
    renderDetail();

    expect(await screen.findByText("Prix neuf (BnF) pour l'ISBN 9780441013593")).toBeInTheDocument();
  });

  /** #412: a finished book offers its printable reading sheet. */
  test('offers the reading sheet of a finished book', async () => {
    libraryItemReturns({ ...ITEM, status: 'READ' });
    renderDetail();

    expect(await screen.findByRole('button', { name: 'Fiche de lecture' })).toBeInTheDocument();
  });

  /** #760: a bare « — » over « sorti » read as broken; with no year, the cell is left out. */
  test('leaves the release cell out when the year is unknown', async () => {
    libraryItemReturns(libraryItem({ book: { ...libraryItem().book, originalYear: undefined } }));
    renderDetail();

    expect(await screen.findByText('pages')).toBeInTheDocument();
    expect(screen.queryByText('sorti')).not.toBeInTheDocument();
  });

  /** #773: « Standalone » was English left in the French locale. */
  test('names a title outside any series « Tome unique »', async () => {
    libraryItemReturns(libraryItem({ book: { ...libraryItem().book, seriesTitle: undefined } }));
    renderDetail();

    expect(await screen.findByText('Tome unique')).toBeInTheDocument();
    expect(screen.queryByText('Standalone')).not.toBeInTheDocument();
  });

  test('renders the title details', async () => {
    libraryItemReturns(ITEM);
    renderDetail();

    // The title shows up twice: in the header, and on the fallback cover.
    expect(await screen.findByRole('heading', { name: 'Le Nom du vent' })).toBeInTheDocument();
    expect(screen.getByText('Patrick Rothfuss')).toBeInTheDocument();
    expect(screen.getAllByText('720').length).toBeGreaterThan(0);
    expect(screen.getByText('Chronique du tueur de roi')).toBeInTheDocument();
  });

  /**
   * A name with no match in the shared catalog — a work recorded before the author
   * entities landed (#182), or a spelling the local search does not fold onto — stays
   * plain text: a link that would 404 is worse than no link at all.
   */
  test('leaves an author name as plain text when it resolves to nobody', async () => {
    libraryItemReturns(ITEM);
    renderDetail();

    const name = await screen.findByText('Patrick Rothfuss');
    expect(name.closest('a')).toBeNull();
  });

  /** A name that resolves to a known author becomes a way into their page. */
  test('links an author name that resolves to a known author', async () => {
    libraryItemReturns(ITEM);
    server.use(http.get('*/api/authors', ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase();
      return q === 'patrick rothfuss'
        ? HttpResponse.json([{ id: 'author-1', name: 'Patrick Rothfuss', workCount: 1, followed: false }])
        : HttpResponse.json([]);
    }));
    render(
      <TestProviders route="/detail/item-1">
        <Routes>
          <Route path="/detail/:id" element={<DetailPage />} />
          <Route path="/authors/:id" element={<p>écran de l'auteur</p>} />
        </Routes>
      </TestProviders>,
    );

    // Plain text first, a link once the name search round-trips: waiting for the role is
    // what actually waits for that, rather than matching the text either way.
    await userEvent.click(await screen.findByRole('link', { name: 'Patrick Rothfuss' }));

    expect(await screen.findByText("écran de l'auteur")).toBeInTheDocument();
  });

  /**
   * The row used to be narrowed to the three metals, which left the `abandon` shelf and
   * every category created on the Categories screen assignable from nowhere.
   */
  test('offers every category, not only the three metals', async () => {
    libraryItemReturns(ITEM);
    server.use(http.get('*/api/categories', () => HttpResponse.json([
      ...BUILTIN_CATEGORIES,
      { id: 'cat-perso', code: 'coup-de-coeur', label: 'Coup de cœur', color: '#c0577a' },
    ])));
    renderDetail();

    expect(await screen.findByText('Or')).toBeInTheDocument();
    expect(screen.getByText('Argent')).toBeInTheDocument();
    expect(screen.getByText('Bronze')).toBeInTheDocument();
    expect(screen.getByText('Abandon')).toBeInTheDocument();
    expect(screen.getByText('Coup de cœur')).toBeInTheDocument();
  });

  /** #646: one rank and as many of the reader's own categories as they like — "Or + Polar". */
  test('files the title under several of the reader’s categories beside its rank', async () => {
    const item = servesMutableItem();
    item.set({ ...item.current(), rankCode: 'or', categoryCodes: ['polar'] });
    const custom = [
      { id: 'cat-polar', code: 'polar', label: 'Polar', color: '#445566', builtin: false },
      { id: 'cat-nordic', code: 'nordique', label: 'Nordique', color: '#667788', builtin: false },
    ];
    server.use(http.get('*/api/categories', () => HttpResponse.json([...BUILTIN_CATEGORIES, ...custom])));
    const sent: string[][] = [];
    server.use(http.put('*/api/library/:id/categories', async ({ request }) => {
      const body = (await request.json()) as { categoryIds: string[] };
      sent.push(body.categoryIds);
      item.set({ ...item.current(), categoryCodes: custom.filter((c) => body.categoryIds.includes(c.id)).map((c) => c.code) });
      return HttpResponse.json(item.current());
    }));
    renderDetail();

    const mine = within(await screen.findByRole('group', { name: 'Mes catégories' }));
    expect(mine.getByRole('button', { name: 'Polar' })).toHaveAttribute('aria-pressed', 'true');
    expect(mine.getByRole('button', { name: 'Nordique' })).toHaveAttribute('aria-pressed', 'false');
    // The rank is its own single choice, untouched by the categories.
    const ranks = within(screen.getByRole('group', { name: 'Classement' }));
    expect(ranks.getByRole('button', { name: 'Or' })).toHaveAttribute('aria-pressed', 'true');
    expect(ranks.queryByRole('button', { name: 'Polar' })).not.toBeInTheDocument();

    await userEvent.click(mine.getByRole('button', { name: 'Nordique' }));
    await waitFor(() => expect(sent).toEqual([['cat-polar', 'cat-nordic']]));
    await waitFor(() => expect(mine.getByRole('button', { name: 'Nordique' })).toHaveAttribute('aria-pressed', 'true'));

    await userEvent.click(mine.getByRole('button', { name: 'Polar' }));
    await waitFor(() => expect(sent[1]).toEqual(['cat-nordic']));
    expect(ranks.getByRole('button', { name: 'Or' })).toHaveAttribute('aria-pressed', 'true');
  });

  /**
   * #762: twenty-two categories were twenty-two chips at the bottom of the screen. Past a
   * handful, the title shows the ones it is filed in, and the rest wait in a sheet.
   */
  test('keeps a long list of categories in a sheet, showing only the ones filed in', async () => {
    const item = servesMutableItem();
    const custom = Array.from({ length: 22 }, (_, i) => ({
      id: `cat-${i}`, code: `c${i}`, label: `Catégorie ${i}`, color: '#445566', builtin: false,
    }));
    item.set({ ...item.current(), categoryCodes: ['c3'] });
    server.use(http.get('*/api/categories', () => HttpResponse.json([...BUILTIN_CATEGORIES, ...custom])));
    const sent: string[][] = [];
    server.use(http.put('*/api/library/:id/categories', async ({ request }) => {
      const body = (await request.json()) as { categoryIds: string[] };
      sent.push(body.categoryIds);
      item.set({ ...item.current(), categoryCodes: custom.filter((c) => body.categoryIds.includes(c.id)).map((c) => c.code) });
      return HttpResponse.json(item.current());
    }));
    renderDetail();

    const mine = within(await screen.findByRole('group', { name: 'Mes catégories' }));
    expect(mine.getByRole('button', { name: 'Catégorie 3', pressed: true })).toBeInTheDocument();
    expect(mine.queryByRole('button', { name: 'Catégorie 4' })).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Choisir des catégories' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Mes catégories' }));
    await userEvent.type(sheet.getByRole('textbox', { name: 'Chercher une catégorie' }), '21');
    expect(sheet.queryByRole('button', { name: 'Catégorie 4' })).not.toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'Catégorie 21', pressed: false }));

    await waitFor(() => expect(sent).toEqual([['cat-3', 'cat-21']]));
    await waitFor(() => expect(mine.getByRole('button', { name: 'Catégorie 21', pressed: true })).toBeInTheDocument());
  });

  test('points to the Categories screen when the reader has no category of their own', async () => {
    libraryItemReturns(ITEM);
    renderDetail();

    expect(await screen.findByRole('link', { name: 'Créer une catégorie' })).toHaveAttribute('href', '/categories');
  });

  /** #651: a reading Booknode's history dated by the month says so, not a day nobody gave. */
  test('says a reading ended in a month when only the month is known', async () => {
    libraryItemReturns(libraryItem({
      id: 'item-1', status: 'READ',
      progress: { percent: 100, finishedAt: '2026-11-01', finishedMonthOnly: true },
    }));
    renderDetail();

    expect(await screen.findByText('Lu en novembre 2026 — le jour n’est pas connu.')).toBeInTheDocument();
  });

  test('says nothing of a month for a reading dated to the day', async () => {
    libraryItemReturns(libraryItem({
      id: 'item-1', status: 'READ',
      progress: { percent: 100, finishedAt: '2026-11-01', finishedMonthOnly: false },
    }));
    renderDetail();

    await screen.findByRole('group', { name: 'Classement' });
    expect(screen.queryByText(/le jour n’est pas connu/)).not.toBeInTheDocument();
  });

  test('assigning a rank is reflected immediately', async () => {
    // The screen re-reads the item after the mutation instead of patching its own
    // state, so the handler has to record the new rank.
    const item = servesMutableItem();
    server.use(http.put('*/api/library/:id/rank', async ({ request }) => {
      const body = (await request.json()) as { categoryId?: string };
      const category = BUILTIN_CATEGORIES.find((c) => c.id === body.categoryId);
      item.set({ ...item.current(), rankCode: category?.code });
      return HttpResponse.json(item.current());
    }));
    renderDetail();

    await userEvent.click(await screen.findByText('Or'));

    // The button switches to the selected state: the accent border is applied.
    await waitFor(() =>
      expect(screen.getByText('Or').closest('button')).toHaveStyle({ borderColor: '#d9b94e' }));
  });

  // The rating-and-shelving sheet opens over the screen at this point; what it then does
  // is covered by `OutcomeSheet.test.tsx`. What matters here is that the status is already
  // recorded behind it.
  test('marking as read toggles the label', async () => {
    const item = servesMutableItem();
    server.use(http.put('*/api/library/:id/progress', async ({ request }) => {
      const body = (await request.json()) as { status?: string };
      item.set({ ...item.current(), status: body.status });
      return new HttpResponse(null, { status: 204 });
    }));
    renderDetail();

    await userEvent.click(await screen.findByText('Marquer comme lu'));

    expect(await screen.findByText('✓ Lu')).toBeInTheDocument();
  });

  // ── Giving up ──────────────────────────────────────────────────────────────

  /**
   * The action hands the stored position back to the server, which is what keeps the page
   * the reader stopped on: `PUT /progress` replaces the position as a whole, so a payload
   * carrying only the status would wipe it.
   */
  test('giving up on a title sends the status and the position it was reached at', async () => {
    const item = servesMutableItem();
    item.set({ ...READING });
    const bodies: Record<string, unknown>[] = [];
    server.use(http.put('*/api/library/:id/progress', async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      item.set({ ...item.current(), status: body.status as string });
      return new HttpResponse(null, { status: 204 });
    }));
    renderDetail();

    await userEvent.click(await screen.findByText("J'abandonne ce livre"));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(bodies[0]).toMatchObject({ status: 'ABANDONED', currentPage: 30, percent: 10 });
    expect(await screen.findByText(/Tu as abandonné ce livre/)).toBeInTheDocument();
  });

  /** Once given up on, there is nothing left to give up: the action goes away. */
  test('offers no way to give up on a title already abandoned or read', async () => {
    libraryItemReturns({ ...READING, status: 'ABANDONED' });
    renderDetail();

    expect(await screen.findByText(/Tu as abandonné ce livre/)).toBeInTheDocument();
    expect(screen.queryByText("J'abandonne ce livre")).not.toBeInTheDocument();
  });

  test('offers no way to give up on a title already read', async () => {
    libraryItemReturns({ ...READING, status: 'READ' });
    renderDetail();

    expect(await screen.findByText('✓ Lu')).toBeInTheDocument();
    expect(screen.queryByText("J'abandonne ce livre")).not.toBeInTheDocument();
  });

  /** Coming back to a book given up on is the ordinary move to READING, and says so. */
  test('invites the reader to pick an abandoned title up again', async () => {
    const item = servesMutableItem();
    item.set({ ...READING, status: 'ABANDONED' });
    server.use(http.put('*/api/library/:id/progress', async ({ request }) => {
      const body = (await request.json()) as { status?: string };
      item.set({ ...item.current(), status: body.status });
      return new HttpResponse(null, { status: 204 });
    }));
    renderDetail();

    await userEvent.click(await screen.findByText('Reprendre la lecture'));

    expect(await screen.findByText('Lecture en cours')).toBeInTheDocument();
    expect(screen.queryByText(/Tu as abandonné ce livre/)).not.toBeInTheDocument();
  });

  /** An unknown identifier answers 404, as does one belonging to another user. */
  test('signals a title that cannot be found', async () => {
    libraryItemReturns(ITEM);
    renderDetail('inconnu');

    expect(await screen.findByText('Titre introuvable.')).toBeInTheDocument();
  });

  /** The paginated collection is never downloaded to display one title. */
  test('fetches the single title rather than the collection', async () => {
    const urls: string[] = [];
    server.use(http.get('*/api/library/:id', ({ request }) => {
      urls.push(request.url);
      return HttpResponse.json(ITEM);
    }));
    renderDetail();

    await screen.findByRole('heading', { name: 'Le Nom du vent' });
    expect(urls.some((url) => url.endsWith('/api/library/item-1'))).toBe(true);
  });

  /** #623: the readers' reviews wait for the work identifier instead of asking `/works//reviews`. */
  test('asks for no readers reviews before the work is known', async () => {
    libraryItemReturns(ITEM);
    const urls: string[] = [];
    const record = ({ request }: { request: Request }) => void urls.push(request.url);
    server.events.on('request:start', record);
    try {
      renderDetail();
      await screen.findByRole('heading', { name: 'Le Nom du vent' });
    } finally {
      server.events.removeListener('request:start', record);
    }

    expect(urls.filter((url) => url.includes('/api/works//reviews'))).toEqual([]);
  });

  /**
   * #817: the way into the series screen is the id the book carries, not its title — a run
   * whose label differs from the book's (case, a variant) used to leave the field inert.
   */
  test('opens the series of the volume by its id, whatever its title', async () => {
    libraryItemReturns(libraryItem({
      book: { ...ITEM.book, seriesTitle: 'Chronique du Tueur de Roi (édition 2009)', seriesId: 'series-9' },
    }));
    seriesReturns([]);
    render(
      <TestProviders route="/detail/item-1">
        <Routes>
          <Route path="/detail/:id" element={<DetailPage />} />
          <Route path="/series/:id" element={<p>écran de la série series-9</p>} />
        </Routes>
      </TestProviders>,
    );

    await userEvent.click(await screen.findByText('Chronique du Tueur de Roi (édition 2009)'));

    expect(await screen.findByText('écran de la série series-9')).toBeInTheDocument();
  });

  test('leaves the series inert when the book carries no series id', async () => {
    libraryItemReturns(ITEM);
    renderDetail();

    const series = await screen.findByText('Chronique du tueur de roi');
    expect(series.closest('button')).toBeNull();
  });

  test('prompts for sign-in when there is no session', async () => {
    setAuthenticated(false);
    renderDetail();

    expect(await screen.findByText(/Connecte-toi pour voir ce titre/)).toBeInTheDocument();
  });

  // ── Reading progress ───────────────────────────────────────────────────────

  /** Page 120 of a 300-page book is 40 %, and the user only has to type one of them. */
  test('derives the percentage from the page that is typed in', async () => {
    libraryItemReturns(READING);
    renderDetail();

    const page = await screen.findByLabelText('Page');
    await userEvent.clear(page);
    await userEvent.type(page, '120');

    expect(screen.getByLabelText('Pourcentage')).toHaveValue(40);
    expect(screen.getByText('40 % · page 120 sur 300')).toBeInTheDocument();
  });

  test('derives the page from the percentage that is typed in', async () => {
    libraryItemReturns(READING);
    renderDetail();

    const percent = await screen.findByLabelText('Pourcentage');
    await userEvent.clear(percent);
    await userEvent.type(percent, '50');

    expect(screen.getByLabelText('Page')).toHaveValue(150);
  });

  test('sends the position and the dates to the server', async () => {
    const bodies: Record<string, unknown>[] = [];
    libraryItemReturns(READING);
    server.use(http.put('*/api/library/:id/progress', async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return new HttpResponse(null, { status: 204 });
    }));
    renderDetail();

    const page = await screen.findByLabelText('Page');
    await userEvent.clear(page);
    await userEvent.type(page, '120');
    await userEvent.click(screen.getByText('Enregistrer ma progression'));

    await waitFor(() => expect(bodies[0]).toMatchObject({ currentPage: 120, percent: 40 }));
  });

  /** #809, #808: what cannot be stored is said in the form, and nothing is sent. */
  test.each([
    ['a negative page', { page: '-3' }, 'La page ne peut pas être négative.'],
    ['a finish before the start', { startedAt: '2026-06-10', finishedAt: '2026-03-01' },
      'La date de fin ne peut pas précéder la date de début.'],
    ['a date in the future', { finishedAt: '2999-01-01' }, 'Une date de lecture ne peut pas être dans le futur.'],
  ] as [string, { page?: string; startedAt?: string; finishedAt?: string }, string][])('refuses %s before sending it', async (_, typed, message) => {
    const bodies: unknown[] = [];
    libraryItemReturns(READING);
    server.use(http.put('*/api/library/:id/progress', async ({ request }) => {
      bodies.push(await request.json());
      return new HttpResponse(null, { status: 204 });
    }));
    renderDetail();

    const page = await screen.findByLabelText('Page');
    if (typed.page) {
      await userEvent.clear(page);
      await userEvent.type(page, typed.page);
    }
    if (typed.startedAt) fireEvent.change(screen.getByLabelText('Commencée le'), { target: { value: typed.startedAt } });
    if (typed.finishedAt) fireEvent.change(screen.getByLabelText('Terminée le'), { target: { value: typed.finishedAt } });
    await userEvent.click(screen.getByText('Enregistrer ma progression'));

    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(bodies).toEqual([]);
  });

  /** #808: the date pickers offer no day after today, and no finish before the start. */
  test('bounds the reading dates by today and by each other', async () => {
    libraryItemReturns({ ...READING, progress: { ...READING.progress, startedAt: '2026-01-05' } });
    renderDetail();

    const started = await screen.findByLabelText('Commencée le');
    const finished = screen.getByLabelText('Terminée le');

    expect(started).toHaveAttribute('max', todayIn());
    expect(finished).toHaveAttribute('max', todayIn());
    expect(finished).toHaveAttribute('min', '2026-01-05');
  });

  /** Nothing to show about a book nobody has opened: the buttons below start it. */
  test('offers no progress form on a title that was never opened', async () => {
    libraryItemReturns(ITEM);
    renderDetail();

    await screen.findByRole('heading', { name: 'Le Nom du vent' });
    expect(screen.queryByText('Ma progression')).not.toBeInTheDocument();
  });

  // ── Rating and private review ──────────────────────────────────────────────

  test('records a rating out of five', async () => {
    const item = servesMutableItem();
    server.use(http.put('*/api/library/:id/review', async ({ request }) => {
      const body = (await request.json()) as { rating?: number; review?: string };
      item.set({ ...item.current(), rating: body.rating, review: body.review });
      return HttpResponse.json(item.current());
    }));
    renderDetail();

    await userEvent.click(await screen.findByLabelText('Noter 4 sur 5'));

    // The fourth star now offers to take the rating back: it is the one in force.
    expect(await screen.findByLabelText('Retirer ma note')).toBeInTheDocument();
    expect(item.current().rating).toBe(4);
  });

  test('saves the review when the field is left', async () => {
    const item = servesMutableItem();
    server.use(http.put('*/api/library/:id/review', async ({ request }) => {
      const body = (await request.json()) as { rating?: number; review?: string };
      item.set({ ...item.current(), rating: body.rating, review: body.review });
      return HttpResponse.json(item.current());
    }));
    renderDetail();

    await userEvent.type(await screen.findByLabelText('Ma note'), 'Kvothe est insupportable.');
    await userEvent.tab();

    await waitFor(() => expect(item.current().review).toBe('Kvothe est insupportable.'));
  });

  /** The user is told, on the screen itself, that none of this is shared. */
  test('states that the rating and the review stay private', async () => {
    libraryItemReturns(ITEM);
    renderDetail();

    expect(await screen.findByText(/strictement privés/)).toBeInTheDocument();
  });

  /** Sharing is opt-in (#205): ticking the box sends `shared`, and the note says who sees it. */
  test('shares the review when the box is ticked', async () => {
    const item = servesMutableItem();
    const sent: Record<string, unknown>[] = [];
    server.use(http.put('*/api/library/:id/review', async ({ request }) => {
      const body = (await request.json()) as { rating?: number; review?: string; shared?: boolean };
      sent.push(body);
      item.set({ ...item.current(), rating: body.rating, review: body.review, reviewShared: Boolean(body.shared) });
      return HttpResponse.json(item.current());
    }));
    renderDetail();

    const box = await screen.findByLabelText(/Partager mon avis/);
    expect(box).not.toBeChecked();
    await userEvent.click(box);

    await waitFor(() => expect(sent[0]).toMatchObject({ shared: true }));
    expect(await screen.findByText(/Avis partagé/)).toBeInTheDocument();
  });

  /** #400: an owned book can be removed from the screen, behind a confirmation. */
  test('removes the book from the library once confirmed', async () => {
    servesMutableItem();
    const deleted: string[] = [];
    server.use(http.delete('*/api/library/:id', ({ params }) => {
      deleted.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }));
    render(
      <TestProviders route="/detail/item-1">
        <Routes>
          <Route path="/detail/:id" element={<DetailPage />} />
          <Route path="/collection" element={<p>la bibliothèque</p>} />
        </Routes>
      </TestProviders>,
    );

    await userEvent.click(await screen.findByText('Supprimer de ma bibliothèque'));
    expect(deleted).toEqual([]);
    await userEvent.click(screen.getByRole('button', { name: 'Supprimer' }));

    await waitFor(() => expect(deleted).toEqual(['item-1']));
    expect(await screen.findByText('la bibliothèque')).toBeInTheDocument();
  });

  // ── Alternate editions ─────────────────────────────────────────────────────

  /** The item as the API returns it once the work carries more than one edition. */
  const OWNED_EDITION = 'edition-pocket';
  const OTHER_EDITION = 'edition-relie';

  const MULTI_EDITION = libraryItem({
    id: 'item-1',
    book: {
      ...libraryItem().book,
      workId: 'work-1',
      editionId: OWNED_EDITION,
      publisher: 'Pocket',
      pageCount: 512,
    },
  });

  /** Serves `/api/works/{id}/editions`, the way the API scopes it to one work. */
  function editionsReturn(editions: Record<string, unknown>[]) {
    server.use(http.get('*/api/works/:id/editions', ({ params }) =>
      params.id === 'work-1' ? HttpResponse.json(editions) : new HttpResponse(null, { status: 404 })));
  }

  const TWO_EDITIONS = [
    { id: OWNED_EDITION, publisher: 'Pocket', language: 'fr', pageCount: 512, owned: true },
    {
      id: OTHER_EDITION,
      publisher: 'Robert Laffont',
      language: 'fr',
      format: 'Relié',
      pageCount: 640,
      isbn13: '9782221252000',
      releaseDate: '2019-10-03',
      owned: false,
    },
  ];

  /**
   * #445: a work known in a single edition still lets the reader describe theirs — the
   * section used to vanish, and the edition could not be chosen at all.
   */
  test('lets the reader describe their edition when the catalog knows only one', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn([TWO_EDITIONS[0]]);
    const sent: unknown[] = [];
    server.use(http.post('*/api/library/:id/edition', async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(MULTI_EDITION);
    }));
    renderDetail();

    expect(await screen.findByText(/ne connaît pas d'autre édition/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Autre édition…' }));
    await userEvent.type(screen.getByLabelText('Éditeur'), 'Bragelonne');
    await userEvent.type(screen.getByLabelText('Nombre de pages'), '662');
    await userEvent.click(screen.getByRole('button', { name: 'Utiliser cette édition' }));

    await waitFor(() => expect(sent).toEqual([{ publisher: 'Bragelonne', pageCount: 662 }]));
  });

  /** #760: « l'édition Éditeur inconnu » read as if that were the edition's name. */
  test('names an edition with no known publisher in plain words, with its ISBN', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn([{ id: OWNED_EDITION, isbn13: '9782723498685', owned: true }, TWO_EDITIONS[1]]);
    renderDetail();

    expect(await screen.findByText('Ton édition : éditeur inconnu, ISBN 9782723498685.')).toBeInTheDocument();
  });

  /** #768: a cover that fails to load fell back to the browser's broken-image icon on this row only. */
  test('falls back to the placeholder when an edition cover fails to load', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn([TWO_EDITIONS[0], { ...TWO_EDITIONS[1], coverUrl: 'https://covers.example/broken.jpg' }]);
    const { container } = renderDetail();

    await screen.findByText('Robert Laffont · français · Relié');
    const image = container.querySelector('img[src="https://covers.example/broken.jpg"]');
    expect(image).not.toBeNull();
    fireEvent.error(image!);

    expect(container.querySelector('img[src="https://covers.example/broken.jpg"]')).toBeNull();
  });

  test('lists the other editions with what tells them apart', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn(TWO_EDITIONS);
    renderDetail();

    expect(await screen.findByText('Autres éditions')).toBeInTheDocument();
    // The section is drawn before its editions arrive: their own request is waited for.
    expect(await screen.findByText('Robert Laffont · français · Relié')).toBeInTheDocument();
    expect(screen.getByText(/640 pages/)).toBeInTheDocument();
    expect(screen.getByText(/9782221252000/)).toBeInTheDocument();
    // The one already on the shelf is named as the reference, not offered again.
    expect(screen.getByText(/Pocket · français/)).toBeInTheDocument();
  });

  /** #485: each edition shows its cover, so the reader recognises theirs at a glance. */
  test('shows the cover of each edition, or a placeholder when it has none', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn([
      TWO_EDITIONS[0],
      { ...TWO_EDITIONS[1], coverUrl: 'https://covers.example/relie.jpg' },
      { id: 'edition-poche', publisher: 'J\'ai lu', language: 'fr', owned: false },
    ]);
    renderDetail();

    const laffont = (await screen.findByText('Robert Laffont · français · Relié')).closest('li')!;
    // Decorative next to the edition's name: no alternative text to read twice.
    expect(laffont.querySelector('img')).toHaveAttribute('src', 'https://covers.example/relie.jpg');
    const jaiLu = screen.getByText(/J'ai lu/).closest('li')!;
    expect(jaiLu.querySelector('img')).toBeNull();
  });

  /** #485: a work with many printings no longer runs down the whole screen. */
  test('shows the first editions and the rest on demand', async () => {
    libraryItemReturns(MULTI_EDITION);
    const many = Array.from({ length: 9 }, (_, i) => ({
      id: `edition-${i}`, publisher: `Éditeur ${i}`, language: 'fr', owned: false,
    }));
    editionsReturn([TWO_EDITIONS[0], ...many]);
    renderDetail();

    await screen.findByText(/Éditeur 0/);
    expect(screen.getAllByRole('button', { name: /Je possède l'édition/ })).toHaveLength(3);
    await userEvent.click(screen.getByRole('button', { name: 'Voir les 6 autres éditions' }));
    expect(screen.getAllByRole('button', { name: /Je possède l'édition/ })).toHaveLength(9);
    expect(screen.queryByRole('button', { name: /autres éditions/ })).not.toBeInTheDocument();
  });

  test('switches the collection row to the chosen edition', async () => {
    const bodies: Record<string, unknown>[] = [];
    libraryItemReturns(MULTI_EDITION);
    editionsReturn(TWO_EDITIONS);
    server.use(http.put('*/api/library/:id/edition', async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json(MULTI_EDITION);
    }));
    renderDetail();

    await userEvent.click(
      await screen.findByRole('button', { name: /Je possède l'édition Robert Laffont/ }));

    await waitFor(() => expect(bodies[0]).toEqual({ editionId: OTHER_EDITION }));
  });

  /** Owning the same edition twice is what `UNIQUE(user, edition)` forbids. */
  test('offers no switch onto an edition already in the collection', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn([
      TWO_EDITIONS[0],
      { ...TWO_EDITIONS[1], owned: true },
    ]);
    renderDetail();

    expect(await screen.findByText('Déjà dans ta bibliothèque')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Je possède l'édition/ })).not.toBeInTheDocument();
  });

  /** A stale list can still send a switch the server refuses: the user is told why. */
  test('explains a switch refused because the edition is already owned', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn(TWO_EDITIONS);
    server.use(http.put('*/api/library/:id/edition', () =>
      HttpResponse.json({ message: 'déjà' }, { status: 409 })));
    renderDetail();

    await userEvent.click(
      await screen.findByRole('button', { name: /Je possède l'édition Robert Laffont/ }));

    expect(await screen.findByText(/déjà cette édition dans ta bibliothèque/)).toBeInTheDocument();
  });

  /**
   * A provider-enriched work lists printings nobody here entered (#197). They come with no
   * `id` — they are catalog data, not rows — so they are shown for the printing they add,
   * with no "I own this" action, which only moves the collection onto an edition that exists.
   */
  /** #445: a provider's printing can now be chosen; it becomes an edition of the work. */
  test('lets the reader choose a provider edition', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn([
      TWO_EDITIONS[0],
      {
        publisher: 'Gollancz',
        language: 'en',
        isbn13: '9780575081406',
        coverUrl: 'https://covers/1.jpg',
        owned: false,
      },
    ]);
    renderDetail();

    expect(await screen.findByText('Autres éditions')).toBeInTheDocument();
    expect(await screen.findByText(/Gollancz · anglais/)).toBeInTheDocument();
    const sent: unknown[] = [];
    server.use(http.post('*/api/library/:id/edition', async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(MULTI_EDITION);
    }));
    await userEvent.click(screen.getByRole('button', { name: /Je possède l'édition Gollancz/ }));
    await waitFor(() => expect(sent).toEqual([
      { isbn13: '9780575081406', publisher: 'Gollancz', language: 'en', coverUrl: 'https://covers/1.jpg' },
    ]));
  });

  /** #447: the format of the copy is a third family of chips, optional. */
  test('sets the format of the copy, and clears it on a second tap', async () => {
    libraryItemReturns({ ...ITEM, format: 'POCKET' });
    const sent: unknown[] = [];
    server.use(http.put('*/api/library/:id/format', async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(ITEM);
    }));
    renderDetail();

    const formats = await screen.findByRole('radiogroup', { name: 'Format' });
    expect(within(formats).getByRole('radio', { name: 'Poche' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(formats).getByRole('radio', { name: 'Relié' }));
    await userEvent.click(within(formats).getByRole('radio', { name: 'Poche' }));
    await waitFor(() => expect(sent).toEqual([{ format: 'HARDCOVER' }, {}]));
  });

  /** #566: the language the copy was read in, picked like its format, and cleared. */
  test('sets the language the copy was read in, and clears it', async () => {
    libraryItemReturns({ ...ITEM, language: 'ja' });
    const sent: unknown[] = [];
    server.use(http.put('*/api/library/:id/language', async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(ITEM);
    }));
    renderDetail();

    const picker = await screen.findByLabelText('Langue de lecture');
    expect(picker).toHaveValue('ja');
    await userEvent.selectOptions(picker, 'fr');
    await userEvent.selectOptions(picker, '');
    await waitFor(() => expect(sent).toEqual([{ language: 'fr' }, {}]));
  });

  /** #595: with nothing saved, the copy is taken to be read in the reader's own language. */
  test("shows the reader's language when the copy has none", async () => {
    libraryItemReturns({ ...ITEM, language: undefined });
    renderDetail();

    expect(await screen.findByLabelText('Langue de lecture')).toHaveValue('fr');
  });

  /** #454: the reader files the title under another kind, like they set its format. */
  test('files the title under another kind', async () => {
    libraryItemReturns(ITEM);
    const sent: unknown[] = [];
    server.use(http.put('*/api/library/:id/kind', async ({ request }) => {
      sent.push(await request.json());
      return HttpResponse.json(ITEM);
    }));
    renderDetail();

    const kinds = await screen.findByRole('radiogroup', { name: 'Type' });
    expect(within(kinds).getByRole('radio', { name: 'Livre' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(within(kinds).getByRole('radio', { name: 'BD' }));
    await waitFor(() => expect(sent).toEqual([{ kind: 'COMIC' }]));
  });

  /** #480: the cover follows the edition chosen everywhere, the series screens included. */
  test('refreshes the series once another edition is chosen', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn([
      TWO_EDITIONS[0],
      { publisher: 'Gollancz', language: 'en', isbn13: '9780575081406', coverUrl: 'https://covers/1.jpg', owned: false },
    ]);
    let seriesReads = 0;
    server.use(
      http.get('*/api/series', () => {
        seriesReads++;
        return HttpResponse.json([]);
      }),
      http.post('*/api/library/:id/edition', () => {
        posted++;
        return HttpResponse.json(MULTI_EDITION);
      }),
    );
    let posted = 0;
    // A series screen's query, as a series opened earlier keeps it cached and watched.
    function SeriesReader() {
      useGetApiSeries();
      return null;
    }
    renderWithProviders(<><DetailPage /><SeriesReader /></>, { route: '/detail/item-1', path: '/detail/:id' });

    const before = await waitFor(() => {
      expect(seriesReads).toBeGreaterThan(0);
      return seriesReads;
    });
    await userEvent.click(await screen.findByRole('button', { name: /Je possède l'édition Gollancz/ }));
    await waitFor(() => expect(posted).toBe(1));
    await waitFor(() => expect(seriesReads).toBeGreaterThan(before));
  });

  /** What a change of edition does to the position is not obvious, so the screen says it. */
  test('states what a change of edition does to the reading progress', async () => {
    libraryItemReturns(MULTI_EDITION);
    editionsReturn(TWO_EDITIONS);
    renderDetail();

    expect(await screen.findByText(/reprise en pourcentage/)).toBeInTheDocument();
  });

  // ── Actions in flight ──────────────────────────────────────────────────────

  /** A handler that never answers, so the wait it opens can be observed on screen. */
  const staysInFlight = () => new Promise<Response>(() => {});

  /** Everything the four mutating actions need to be on screen at the same time. */
  const READING_MULTI_EDITION = libraryItem({
    id: 'item-1',
    status: 'READING',
    book: MULTI_EDITION.book,
    progress: { currentPage: 30, percent: 10 },
  });

  /** #637: the other editions come after the reading progress. */
  test('shows the other editions below the reading progress', async () => {
    libraryItemReturns(READING_MULTI_EDITION);
    editionsReturn(TWO_EDITIONS);
    renderDetail();

    const editions = await screen.findByText('Autres éditions');
    const progress = screen.getByRole('heading', { name: 'Ma progression' });
    expect(progress.compareDocumentPosition(editions) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /**
   * None of the four used to surface a pending state at all: the control sat there until
   * the query invalidated. Each now lights up the compact indicator — on the control when
   * the section has only one, on the heading when several of them write the same thing.
   */
  test('shows a compact indicator while each of the four actions is in flight', async () => {
    libraryItemReturns(READING_MULTI_EDITION);
    editionsReturn(TWO_EDITIONS);
    server.use(
      http.put('*/api/library/:id/progress', staysInFlight),
      http.put('*/api/library/:id/rank', staysInFlight),
      http.put('*/api/library/:id/review', staysInFlight),
      http.put('*/api/library/:id/edition', staysInFlight),
    );
    renderDetail();

    await userEvent.click(await screen.findByText('Enregistrer ma progression'));
    await screen.findByRole('status', undefined, { timeout: 3000 });

    await userEvent.click(screen.getByText('Or'));
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(2), { timeout: 3000 });

    await userEvent.click(screen.getByLabelText('Noter 4 sur 5'));
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(3), { timeout: 3000 });

    await userEvent.click(
      screen.getByRole('button', { name: /Je possède l'édition Robert Laffont/ }));
    await waitFor(() => expect(screen.getAllByRole('status')).toHaveLength(4), { timeout: 3000 });
  });
});
