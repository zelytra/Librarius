import { render, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TestProviders, mockViewportWidth, renderWithProviders } from '../../test/utils';
import { BUILTIN_CATEGORIES, customCategory, libraryItem as fixtureItem, seriesSummary } from '../../test/fixtures';
import { http, HttpResponse, libraryReturns, seriesReturns, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';
import { LIBRARY_KIND_STORAGE_KEY } from '../../shared/libraryKind';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { CollectionPage } = await import('./CollectionPage');

/**
 * A title of the library, read unless a test says otherwise: the shared fixture defaults to
 * the to-read pile, which the shelf leaves out since #552.
 */
const libraryItem = (overrides: Parameters<typeof fixtureItem>[0] = {}) =>
  fixtureItem({ status: 'READ', ...overrides });

const ROMAN = libraryItem({ id: 'roman-1', book: { kind: 'BOOK', title: 'Le Nom du vent', authors: 'Patrick Rothfuss' } });
const MANGA = libraryItem({ id: 'manga-1', book: { kind: 'MANGA', title: 'Vinland Saga', authors: 'Makoto Yukimura' } });

/** Thirty books, i.e. more than the twenty-four of a page. */
const MANY = Array.from({ length: 30 }, (_, i) =>
  libraryItem({ id: `book-${i}`, book: { kind: 'BOOK', title: `Titre ${String(i).padStart(2, '0')}` } }));

/** A run with volumes still to buy, and one the user owns from end to end. */
const SAGA = seriesSummary({ id: 'series-1', title: 'Vinland Saga', totalVolumes: 27, ownedCount: 12 });
const COMPLETE = seriesSummary({ id: 'series-2', title: 'Berserk', totalVolumes: 41, ownedCount: 41 });

/**
 * Picks a category the way the shelf row offers it since #762: the built-in ranks behind
 * « Rang », the reader's own behind « Catégories », each in a sheet.
 */
async function pickCategory(name: string, trigger: 'Rang' | 'Catégories' = 'Rang') {
  await userEvent.click(await screen.findByRole('button', { name: trigger }));
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name }));
}

/** Sort and layout sit behind one button since #862: opens the sheet and returns its queries. */
async function openDisplay() {
  await userEvent.click(await screen.findByRole('button', { name: /^Affichage/ }));
  return within(screen.getByRole('dialog', { name: 'Affichage' }));
}

/** Closes the sheet, back to the shelf. */
async function closeDisplay() {
  await userEvent.click(screen.getByRole('button', { name: 'Fermer' }));
}

describe('CollectionPage', () => {
  beforeEach(resetAuth);

  test('renders the collection titles', async () => {
    libraryReturns([ROMAN]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Le Nom du vent')).toBeInTheDocument();
  });

  /**
   * The author under a tile is a link into their page. That caption sits inside the tile's
   * own click target — the cover that opens the book — so clicking the name has to reach the
   * author and nothing else: without stopping the event, the tile underneath would fire too
   * and its navigation to the book would win.
   */
  test('opens the author, not the book, when the caption name is clicked', async () => {
    libraryReturns([ROMAN]);
    server.use(http.get('*/api/authors', ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase();
      return q === 'patrick rothfuss'
        ? HttpResponse.json([{ id: 'author-1', name: 'Patrick Rothfuss', workCount: 1, followed: false }])
        : HttpResponse.json([]);
    }));
    render(
      <TestProviders route="/collection">
        <Routes>
          <Route path="/collection" element={<CollectionPage />} />
          <Route path="/authors/:id" element={<p>écran de l'auteur</p>} />
          <Route path="/detail/:id" element={<p>fiche du livre</p>} />
        </Routes>
      </TestProviders>,
    );

    await userEvent.click(await screen.findByRole('link', { name: 'Patrick Rothfuss' }));

    expect(await screen.findByText("écran de l'auteur")).toBeInTheDocument();
    expect(screen.queryByText('fiche du livre')).not.toBeInTheDocument();
  });

  test('shows only the selected kind and switches to the manga shelf', async () => {
    libraryReturns([ROMAN, MANGA]);
    renderWithProviders(<CollectionPage />);

    // Default "Livres" view: the manga is hidden.
    expect(await screen.findByText('Le Nom du vent')).toBeInTheDocument();
    expect(screen.queryByText('Vinland Saga')).not.toBeInTheDocument();

    await userEvent.click(screen.getByText('Mangas'));

    expect(await screen.findByText('Vinland Saga')).toBeInTheDocument();
    expect(screen.queryByText('Le Nom du vent')).not.toBeInTheDocument();
  });

  /**
   * #774: the search left the to-read pile out, so a book just added (« Pile à lire ») read
   * « 0 titres ». Searching covers the whole library; browsing still keeps the pile apart.
   */
  test('finds a to-read title when searching, while the shelf keeps the pile apart', async () => {
    const pile = libraryItem({ id: 'pile-1', status: 'TO_READ', book: { kind: 'BOOK', title: 'Le Petit Prince', authors: 'Saint-Exupéry' } });
    libraryReturns([ROMAN, pile]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Le Nom du vent')).toBeInTheDocument();
    expect(screen.queryByText('Le Petit Prince')).not.toBeInTheDocument();

    await userEvent.type(screen.getByRole('textbox', { name: /Rechercher/ }), 'petit prince');

    expect(await screen.findByText('Le Petit Prince')).toBeInTheDocument();
    expect(screen.getByText('1 titre')).toBeInTheDocument();
  });

  /** #389: the shelf is restored from the URL, so coming back from a book keeps it. */
  test('restores the kind, search and sort from the URL', async () => {
    libraryReturns([ROMAN, MANGA]);
    renderWithProviders(<CollectionPage />, { route: '/collection?kind=MANGA&q=Vinland&sort=title' });

    expect(await screen.findByText('Vinland Saga')).toBeInTheDocument();
    expect(screen.queryByText('Le Nom du vent')).not.toBeInTheDocument();
    expect(screen.getByDisplayValue('Vinland')).toBeInTheDocument();
  });

  test('keeps what the reader picks in the URL', async () => {
    libraryReturns([ROMAN, MANGA]);
    let location = '';
    function Spy() {
      location = useLocation().search;
      return null;
    }
    renderWithProviders(
      <>
        <CollectionPage />
        <Spy />
      </>,
    );

    await userEvent.click(await screen.findByText('Mangas'));
    await waitFor(() => expect(location).toContain('kind=MANGA'));
  });

  /** #383: a books-only library (a Babelio import, say) keeps the Livres / Mangas / BD switch. */
  test('always offers the books, manga and comics shelves', async () => {
    libraryReturns([ROMAN]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Le Nom du vent')).toBeInTheDocument();
    expect(screen.getByText('Livres')).toBeInTheDocument();
    expect(screen.getByText('Mangas')).toBeInTheDocument();
    expect(screen.getByText('BD')).toBeInTheDocument();
    // The rarer kinds only once one is owned.
    expect(screen.queryByText('Livres audio')).not.toBeInTheDocument();
  });

  test('offers the to-read pile: the titles held and not started yet', async () => {
    libraryReturns([
      libraryItem({ id: 'held', status: 'TO_READ', book: { kind: 'BOOK', title: 'Pas encore ouvert' } }),
      libraryItem({ id: 'done', status: 'READ', book: { kind: 'BOOK', title: 'Déjà fini' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    await userEvent.click(await screen.findByText('Pile à lire'));

    expect(await screen.findByText('Pas encore ouvert')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Déjà fini')).not.toBeInTheDocument());
  });

  /** #552: the library is what has been read or is being read; the pile has its own screen. */
  test('leaves the to-read pile out of the shelf', async () => {
    libraryReturns([
      libraryItem({ id: 'held', status: 'TO_READ', book: { kind: 'BOOK', title: 'Pas encore ouvert' } }),
      libraryItem({ id: 'done', status: 'READ', book: { kind: 'BOOK', title: 'Déjà fini' } }),
      libraryItem({ id: 'going', status: 'READING', book: { kind: 'BOOK', title: 'En cours' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Déjà fini')).toBeInTheDocument();
    expect(screen.getByText('En cours')).toBeInTheDocument();
    expect(screen.queryByText('Pas encore ouvert')).not.toBeInTheDocument();
  });

  /**
   * #806: a new member's first titles are all on the pile, so the shelf is empty — the empty
   * state says where they are instead of inviting the reader to add what they just added.
   */
  test('points at the to-read pile when it holds every title of the shelf', async () => {
    libraryReturns([
      libraryItem({ id: 'held', status: 'TO_READ', book: { kind: 'BOOK', title: 'Pas encore ouvert' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Tes titres t’attendent dans ta pile à lire.')).toBeInTheDocument();
    expect(screen.queryByText('Aucun titre ici.')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Voir ma pile à lire' }));

    expect(await screen.findByText('Pas encore ouvert')).toBeInTheDocument();
  });

  /**
   * #806, #863: with nothing on the pile either, the library offers its two ways in — the import
   * first — and none of the controls that would only push them under the navigation.
   */
  test('offers the import and the search, and no control, when the library is truly empty', async () => {
    libraryReturns([]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Ta bibliothèque est vide.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Importer ma bibliothèque' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajouter un livre' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Voir ma pile à lire' })).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: /Rechercher/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mangas' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Affichage/ })).not.toBeInTheDocument();
  });

  /** #863: an empty shelf in a library that is not keeps its controls — they are the way out. */
  test('keeps the controls over a shelf that is only empty for this kind', async () => {
    libraryReturns([ROMAN]);
    renderWithProviders(<CollectionPage />, { route: '/collection?kind=MANGA' });

    expect(await screen.findByText('Aucun titre ici.')).toBeInTheDocument();
    expect(screen.queryByText('Ta bibliothèque est vide.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Livres' })).toBeInTheDocument();
  });

  /** #552: a run nothing of which has been read stays on the pile; one started shows whole. */
  test('leaves out a series none of whose volumes has been read', async () => {
    libraryReturns([ONE_SHOT]);
    seriesReturns([
      seriesSummary({ id: 'started', title: 'Commencée', readCount: 1 }),
      seriesSummary({ id: 'untouched', title: 'Jamais ouverte', readCount: 0 }),
    ]);
    renderWithProviders(<CollectionPage />);
    await openMangaShelf();

    expect(await screen.findByText('Commencée')).toBeInTheDocument();
    expect(screen.queryByText('Jamais ouverte')).not.toBeInTheDocument();
  });

  /** By latest activity, a series read last week comes before a one-shot added years ago. */
  test('places the series blocks among the titles by what last happened in them', async () => {
    libraryReturns([
      libraryItem({ id: 'old', acquiredAt: '2019-03-01', book: { kind: 'MANGA', title: 'Vieux one-shot' } }),
    ]);
    seriesReturns([seriesSummary({ id: 'fresh', title: 'Série récente', lastActivity: '2026-11-01' })]);
    renderWithProviders(<CollectionPage />);

    const series = await screen.findByText('Série récente');
    const oneShot = await screen.findByText('Vieux one-shot');
    expect(series.compareDocumentPosition(oneShot) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  /** #183: the kind switch is driven by the taxonomy, not a hardcoded Books/Manga pair. */
  test('offers a shelf for every kind the user owns, comics and audiobooks included', async () => {
    libraryReturns([
      ROMAN,
      libraryItem({ id: 'comic-1', book: { kind: 'COMIC', title: 'Le Chat du rabbin' } }),
      libraryItem({ id: 'graphic-1', book: { kind: 'GRAPHIC_NOVEL', title: 'Watchmen' } }),
      libraryItem({ id: 'audio-1', book: { kind: 'AUDIOBOOK', title: 'Dune' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Livres')).toBeInTheDocument();
    expect(await screen.findByText('BD')).toBeInTheDocument();
    expect(await screen.findByText('Romans graphiques')).toBeInTheDocument();
    expect(await screen.findByText('Livres audio')).toBeInTheDocument();
    // Manga is always offered, owned or not (#383).
    expect(screen.getByText('Mangas')).toBeInTheDocument();
  });

  /**
   * #183 acceptance criterion: the shelf that opens by default is the one the user owns
   * the most of, not a hardcoded 'BOOK' — here two comics against one book and one manga.
   */
  test('defaults to the kind the user owns the most of', async () => {
    libraryReturns([
      ROMAN,
      MANGA,
      libraryItem({ id: 'comic-1', book: { kind: 'COMIC', title: 'Le Chat du rabbin' } }),
      libraryItem({ id: 'comic-2', book: { kind: 'COMIC', title: 'Corto Maltese' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Le Chat du rabbin')).toBeInTheDocument();
    expect(screen.getByText('Corto Maltese')).toBeInTheDocument();
    expect(screen.queryByText('Le Nom du vent')).not.toBeInTheDocument();
    expect(screen.queryByText('Vinland Saga')).not.toBeInTheDocument();
  });

  /** #545: the kind picked in Settings wins over the one owned most, the URL over both. */
  describe('with a kind picked in Settings', () => {
    afterEach(() => localStorage.removeItem(LIBRARY_KIND_STORAGE_KEY));

    test('opens on the kind picked rather than the one owned most', async () => {
      localStorage.setItem(LIBRARY_KIND_STORAGE_KEY, 'BOOK');
      libraryReturns([
        ROMAN,
        libraryItem({ id: 'comic-1', book: { kind: 'COMIC', title: 'Le Chat du rabbin' } }),
        libraryItem({ id: 'comic-2', book: { kind: 'COMIC', title: 'Corto Maltese' } }),
      ]);
      renderWithProviders(<CollectionPage />);

      expect(await screen.findByText('Le Nom du vent')).toBeInTheDocument();
      expect(screen.queryByText('Corto Maltese')).not.toBeInTheDocument();
    });

    test('still follows a kind named in the URL', async () => {
      localStorage.setItem(LIBRARY_KIND_STORAGE_KEY, 'BOOK');
      libraryReturns([ROMAN, MANGA]);
      renderWithProviders(<CollectionPage />, { route: '/?kind=MANGA' });

      expect(await screen.findByText('Vinland Saga')).toBeInTheDocument();
      expect(screen.queryByText('Le Nom du vent')).not.toBeInTheDocument();
    });
  });

  /** A tie falls back to the first kind of the taxonomy — 'BOOK', same as an empty library. */
  test('falls back to the first kind of the taxonomy on a tie', async () => {
    libraryReturns([ROMAN, MANGA]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Le Nom du vent')).toBeInTheDocument();
    expect(screen.queryByText('Vinland Saga')).not.toBeInTheDocument();
  });

  /** Every kind gets its own cover tag, no generic fallback for the three newer ones. */
  test('tags each cover with the label of its own kind', async () => {
    libraryReturns([
      libraryItem({ id: 'comic-1', book: { kind: 'COMIC', title: 'Le Chat du rabbin', volumeNumber: undefined } }),
    ]);
    renderWithProviders(<CollectionPage />);

    // The comics shelf opens by itself: it is the only kind the library holds.
    expect(await screen.findByText('BD')).toBeInTheDocument();
  });

  test('counts the displayed titles', async () => {
    libraryReturns([ROMAN, libraryItem({ id: 'roman-2', book: { kind: 'BOOK', title: 'La Peur du sage' } })]);
    renderWithProviders(<CollectionPage />);

    // By series by default, but with no run there is nothing to group: the count is the
    // same in both views.
    expect(await screen.findByText('2 titres')).toBeInTheDocument();
    await userEvent.click((await openDisplay()).getByText('Tous les titres'));
    expect(await screen.findByText('2 titres')).toBeInTheDocument();
  });

  test('filters by rank', async () => {
    libraryReturns([
      libraryItem({ id: 'or-1', rankCode: 'or', book: { kind: 'BOOK', title: 'Titre doré' } }),
      libraryItem({ id: 'sans', book: { kind: 'BOOK', title: 'Titre sans rang' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Titre sans rang')).toBeInTheDocument();

    // The ranks are the categories the API returns, offered behind « Rang ».
    await pickCategory('Or');

    expect(await screen.findByText('Titre doré')).toBeInTheDocument();
    expect(screen.queryByText('Titre sans rang')).not.toBeInTheDocument();
  });

  /**
   * The acceptance criterion of #51: a category created on the management screen becomes a
   * shelf here, without this screen naming it.
   */
  test('turns a custom category into a filter chip', async () => {
    server.use(http.get('*/api/categories', () =>
      HttpResponse.json([...BUILTIN_CATEGORIES, customCategory()])));
    libraryReturns([
      libraryItem({ id: 'dore-1', rankCode: 'dore', book: { kind: 'BOOK', title: 'Titre classé' } }),
      libraryItem({ id: 'sans', book: { kind: 'BOOK', title: 'Titre sans rang' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    await pickCategory('Doré', 'Catégories');

    expect(await screen.findByText('Titre classé')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Titre sans rang')).not.toBeInTheDocument());
  });

  /**
   * #762: every status, rank and category was a chip — seven rows of them on a tablet before
   * the first book. The ranks and the reader's categories each sit behind one chip.
   */
  test('keeps the ranks and the categories behind one chip each', async () => {
    const own = Array.from({ length: 22 }, (_, i) => customCategory({ id: `cat-${i}`, code: `c${i}`, label: `Catégorie ${i}` }));
    server.use(http.get('*/api/categories', () => HttpResponse.json([...BUILTIN_CATEGORIES, ...own])));
    libraryReturns([ROMAN]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByRole('button', { name: 'Rang' })).toBeInTheDocument();
    expect(await screen.findByRole('button', { name: 'Catégories' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pile à lire' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Or' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Catégorie 3' })).not.toBeInTheDocument();

    // The sheet searches its list, then the chip names the category in force.
    await userEvent.click(screen.getByRole('button', { name: 'Catégories' }));
    const sheet = within(screen.getByRole('dialog', { name: 'Catégories' }));
    await userEvent.type(sheet.getByRole('textbox', { name: 'Chercher une catégorie' }), '21');
    expect(sheet.queryByRole('button', { name: 'Catégorie 3' })).not.toBeInTheDocument();
    await userEvent.click(sheet.getByRole('button', { name: 'Catégorie 21' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Catégorie 21', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Rang', pressed: false })).toBeInTheDocument();
  });

  test('sends the code of the selected category to the server', async () => {
    const ranks: (string | null)[] = [];
    server.use(
      http.get('*/api/categories', () =>
        HttpResponse.json([...BUILTIN_CATEGORIES, customCategory()])),
      http.get('*/api/library', ({ request }) => {
        ranks.push(new URL(request.url).searchParams.get('rank'));
        return HttpResponse.json({ items: [ROMAN], page: 0, size: 24, total: 1 });
      }),
    );
    renderWithProviders(<CollectionPage />);

    await pickCategory('Doré', 'Catégories');

    await waitFor(() => expect(ranks).toContain('dore'));
  });

  test('opens the category management screen from the shelf row', async () => {
    libraryReturns([ROMAN]);
    render(
      <TestProviders route="/collection">
        <Routes>
          <Route path="/collection" element={<CollectionPage />} />
          <Route path="/categories" element={<p>écran des catégories</p>} />
        </Routes>
      </TestProviders>,
    );

    await userEvent.click(await screen.findByText('Gérer mes catégories'));

    expect(await screen.findByText('écran des catégories')).toBeInTheDocument();
  });

  /** "My favourites" is the rating filter at four, applied by the server like the rest. */
  test('narrows the shelf down to the favourites', async () => {
    libraryReturns([
      libraryItem({ id: 'adore', rating: 5, book: { kind: 'BOOK', title: 'Titre adoré' } }),
      libraryItem({ id: 'ordinaire', rating: 2, book: { kind: 'BOOK', title: 'Titre ordinaire' } }),
    ]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('Titre ordinaire')).toBeInTheDocument();

    await userEvent.click(screen.getByText('Mes coups de cœur'));

    expect(await screen.findByText('Titre adoré')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Titre ordinaire')).not.toBeInTheDocument());
  });

  /**
   * #859: a bin on every cover, a finger away from the tap that opens the book, deleted the title
   * — rating, review and dates with it — without a word. One title is removed from its own page,
   * several through the selection, and both ask first.
   */
  test('offers no way of deleting a title from its cover', async () => {
    libraryReturns([ROMAN]);
    let deletions = 0;
    server.use(http.delete('*/api/library/:id', () => {
      deletions += 1;
      return new HttpResponse(null, { status: 204 });
    }));
    renderWithProviders(<CollectionPage />);

    await screen.findByText('Le Nom du vent');
    expect(screen.queryByRole('button', { name: /Retirer|Supprimer/ })).not.toBeInTheDocument();
    expect(deletions).toBe(0);
  });

  test('prompts for sign-in when there is no session', async () => {
    setAuthenticated(false);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText(/Connecte-toi pour voir ta bibliothèque/)).toBeInTheDocument();
  });

  // ── Server-side pagination, sorting and search ─────────────────────────────

  test('asks the server for a single page instead of the whole collection', async () => {
    const urls: string[] = [];
    server.use(http.get('*/api/library', ({ request }) => {
      urls.push(request.url);
      const params = new URL(request.url).searchParams;
      const size = Number(params.get('size'));
      const page = Number(params.get('page'));
      return HttpResponse.json({
        items: MANY.slice(page * size, page * size + size),
        page,
        size,
        total: MANY.length,
      });
    }));

    renderWithProviders(<CollectionPage />);
    await screen.findByText('Titre 00');

    expect(urls.some((url) => url.includes('size=24') && url.includes('page=0'))).toBe(true);
    // Only the page has been rendered, not the thirty titles.
    expect(screen.queryByText('Titre 29')).not.toBeInTheDocument();
  });

  test('announces the server total rather than the number of loaded titles', async () => {
    libraryReturns(MANY);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByText('30 titres')).toBeInTheDocument();
    expect(screen.queryByText('Titre 29')).not.toBeInTheDocument();
  });

  test('the load-more button appends the next page', async () => {
    libraryReturns(MANY);
    renderWithProviders(<CollectionPage />);

    await screen.findByText('Titre 00');
    await userEvent.click(await screen.findByText('Voir plus (24 / 30)'));

    expect(await screen.findByText('Titre 29')).toBeInTheDocument();
    // The first page is still there: the pages accumulate.
    expect(screen.getByText('Titre 00')).toBeInTheDocument();
    // Everything is loaded, the button is gone.
    await waitFor(() => expect(screen.queryByText(/Voir plus/)).not.toBeInTheDocument());
  });

  test('delegates the sorting to the server', async () => {
    const sorts: (string | null)[] = [];
    server.use(http.get('*/api/library', ({ request }) => {
      sorts.push(new URL(request.url).searchParams.get('sort'));
      return HttpResponse.json({ items: [ROMAN], page: 0, size: 24, total: 1 });
    }));

    renderWithProviders(<CollectionPage />);
    await screen.findByText('Le Nom du vent');
    await userEvent.click((await openDisplay()).getByText('Titre'));

    await waitFor(() => expect(sorts).toContain('title'));
  });

  test('forwards the search term to the server', async () => {
    libraryReturns([ROMAN, libraryItem({ id: 'autre', book: { kind: 'BOOK', title: 'Le Trône de fer' } })]);
    renderWithProviders(<CollectionPage />);

    await screen.findByText('Le Nom du vent');
    await userEvent.type(screen.getByLabelText('Rechercher dans ma bibliothèque…'), 'trône');

    expect(await screen.findByText('Le Trône de fer')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Le Nom du vent')).not.toBeInTheDocument());
  });

  /** Beside the display button, « Rechercher dans ma bibliothèque… » was cut at 390 px (#862). */
  test('says in the field what the search looks through', async () => {
    libraryReturns([ROMAN]);
    renderWithProviders(<CollectionPage />);

    expect(await screen.findByLabelText('Rechercher dans ma bibliothèque…'))
      .toHaveAttribute('placeholder', 'Titre, auteur, série…');
  });

  // ── Grouped by series (the default view) ──────────────────────────────────────

  /**
   * The manga shelf, where the runs live: every caller seeds at least one manga item. With
   * manga alone in the library it is the shelf that opens, and there is no switch to press.
   */
  async function openMangaShelf() {
    await screen.findByRole('button', { name: /^Affichage/ });
    const tab = screen.queryByText('Mangas');
    if (tab) await userEvent.click(tab);
  }

  /** A volume of Vinland Saga: drawn as the series block, never as a tile of its own. */
  const SAGA_VOLUME = libraryItem({
    id: 'saga-3',
    book: { kind: 'MANGA', title: 'Vinland Saga T3', seriesTitle: 'Vinland Saga', volumeNumber: 3 },
  });
  const ONE_SHOT = libraryItem({ id: 'one-shot', book: { kind: 'MANGA', title: 'Goodnight Punpun Omnibus' } });

  test('draws a series as one block and a one-shot as a tile', async () => {
    libraryReturns([SAGA_VOLUME, ONE_SHOT]);
    seriesReturns([SAGA]);
    renderWithProviders(<CollectionPage />);
    await openMangaShelf();

    expect(await screen.findByText('Vinland Saga')).toBeInTheDocument();
    expect(screen.getByText('12 / 27 tomes · 1 lu')).toBeInTheDocument();
    expect(screen.getByText('12 tomes')).toBeInTheDocument();
    expect(await screen.findByText('Goodnight Punpun Omnibus')).toBeInTheDocument();
    // The volume itself is inside the block, not repeated beside it.
    expect(screen.queryByText('Vinland Saga T3')).not.toBeInTheDocument();
    expect(screen.getByText('1 série · 1 titres seuls')).toBeInTheDocument();
  });

  test('lists every title, volumes included, in the flat view', async () => {
    libraryReturns([SAGA_VOLUME, ONE_SHOT]);
    seriesReturns([SAGA]);
    renderWithProviders(<CollectionPage />);
    await openMangaShelf();

    await userEvent.click((await openDisplay()).getByText('Tous les titres'));

    expect(await screen.findByText('Vinland Saga T3')).toBeInTheDocument();
    expect(screen.getByText('Goodnight Punpun Omnibus')).toBeInTheDocument();
  });

  test('lists the titles themselves once a category is picked', async () => {
    libraryReturns([
      libraryItem({ ...SAGA_VOLUME, rankCode: 'or' }),
      ONE_SHOT,
    ]);
    seriesReturns([SAGA]);
    renderWithProviders(<CollectionPage />);
    await openMangaShelf();

    // A rank belongs to a volume, not to its run: the volume is listed, not its series.
    await pickCategory('Or');

    expect(await screen.findByText('Vinland Saga T3')).toBeInTheDocument();
    expect(screen.queryByText('Goodnight Punpun Omnibus')).not.toBeInTheDocument();
  });

  test('leaves out a series only followed, with nothing of it owned', async () => {
    libraryReturns([ONE_SHOT]);
    seriesReturns([SAGA, seriesSummary({ id: 'series-9', title: 'Suivie seulement', ownedCount: 0, followed: true })]);
    renderWithProviders(<CollectionPage />);
    await openMangaShelf();

    expect(await screen.findByText('Vinland Saga')).toBeInTheDocument();
    expect(screen.queryByText('Suivie seulement')).not.toBeInTheDocument();
  });

  test('keeps the kind filter and the search on the series blocks', async () => {
    libraryReturns([ROMAN, MANGA]);
    seriesReturns([SAGA, COMPLETE, seriesSummary({ id: 'series-3', kind: 'BOOK', title: 'Le Trône de fer' })]);
    renderWithProviders(<CollectionPage />);
    await userEvent.click(await screen.findByText('Mangas'));

    expect(await screen.findByText('Berserk')).toBeInTheDocument();
    expect(screen.queryByText('Le Trône de fer')).not.toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Rechercher dans ma bibliothèque…'), 'berserk');
    await waitFor(() => expect(screen.queryByText('12 / 27 tomes · 1 lu')).not.toBeInTheDocument());
    expect(screen.getByText('Berserk')).toBeInTheDocument();
  });

  test('opens the series screen when a block is clicked', async () => {
    libraryReturns([ONE_SHOT]);
    seriesReturns([SAGA]);
    render(
      <TestProviders route="/collection">
        <Routes>
          <Route path="/collection" element={<CollectionPage />} />
          <Route path="/series/:id" element={<p>écran de la série</p>} />
        </Routes>
      </TestProviders>,
    );
    await openMangaShelf();

    await userEvent.click(await screen.findByText('Vinland Saga'));

    expect(await screen.findByText('écran de la série')).toBeInTheDocument();
  });

  test('offers a retry when the series cannot be loaded', async () => {
    libraryReturns([MANGA]);
    let attempts = 0;
    server.use(http.get('*/api/series', () => {
      attempts += 1;
      return attempts === 1 ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([SAGA]);
    }));
    renderWithProviders(<CollectionPage />);
    await openMangaShelf();

    await userEvent.click(await screen.findByText('Réessayer'));

    expect(await screen.findByText('12 / 27 tomes · 1 lu')).toBeInTheDocument();
  });

  // ── Desktop layout (#173) ────────────────────────────────────────────────────

  describe('the shelf chips', () => {
    afterEach(() => {
      Reflect.deleteProperty(window, 'matchMedia');
    });

    test('below the tablet breakpoint they stay the horizontal scroller they ship today', async () => {
      mockViewportWidth(390);
      libraryReturns([ROMAN]);
      renderWithProviders(<CollectionPage />);

      const chipRow = (await screen.findByText('Pile à lire')).closest('[class*="chipRow"]');
      expect(chipRow?.className).toMatch(/\bscroll-x\b/);
      expect(chipRow?.className).not.toMatch(/rowWide/);
    });

    test('at the tablet breakpoint they wrap instead of scrolling', async () => {
      mockViewportWidth(600);
      libraryReturns([ROMAN]);
      renderWithProviders(<CollectionPage />);

      const chipRow = (await screen.findByText('Pile à lire')).closest('[class*="chipRow"]');
      expect(chipRow?.className).toMatch(/rowWide/);
      expect(chipRow?.className).not.toMatch(/\bscroll-x\b/);
    });
  });

  // ── Sort and layout, behind one button (#862) ────────────────────────────────

  describe('the display sheet', () => {
    test('keeps sort and layout off the shelf, and says which sort is in force', async () => {
      libraryReturns([ROMAN]);
      renderWithProviders(<CollectionPage />, { route: '/collection?sort=author' });

      await screen.findByText('Le Nom du vent');
      expect(screen.queryByText('Tous les titres')).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Genre' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Affichage : Auteur' })).toBeInTheDocument();
      expect(screen.getByText('· Auteur')).toBeInTheDocument();
    });

    test('names the sort and the layout in force', async () => {
      libraryReturns([ROMAN]);
      renderWithProviders(<CollectionPage />, { route: '/collection?sort=author&view=flat' });

      const sheet = await openDisplay();
      expect(sheet.getByRole('button', { name: 'Auteur' })).toHaveAttribute('aria-pressed', 'true');
      expect(sheet.getByRole('button', { name: 'Récents' })).toHaveAttribute('aria-pressed', 'false');
      expect(sheet.getByRole('button', { name: 'Tous les titres' })).toHaveAttribute('aria-pressed', 'true');
    });

    /** Both are usually changed together: a choice applies at once and leaves the sheet open. */
    test('stays open after a choice, until it is closed', async () => {
      libraryReturns([ROMAN]);
      renderWithProviders(<CollectionPage />);

      const sheet = await openDisplay();
      await userEvent.click(sheet.getByText('Titre'));
      await userEvent.click(sheet.getByText('Tous les titres'));
      expect(sheet.getByRole('button', { name: 'Titre' })).toHaveAttribute('aria-pressed', 'true');

      await closeDisplay();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Affichage : Titre' })).toBeInTheDocument();
    });

    /** A row of its own for « Toute la bibliothèque » alone said nothing: it needs a view. */
    test('shows the views row only once there is a view', async () => {
      libraryReturns([ROMAN]);
      renderWithProviders(<CollectionPage />);

      await screen.findByText('Le Nom du vent');
      expect(screen.queryByText('Toute la bibliothèque')).not.toBeInTheDocument();
    });
  });

  test('the flat view opts into the shared cover grid', async () => {
    libraryReturns([ROMAN]);
    renderWithProviders(<CollectionPage />);

    const cover = await screen.findByText('Le Nom du vent');
    expect(cover.closest('[class*="gridCover"]')).toBeInTheDocument();
  });

  /**
   * Below --bp-tablet the grid's track list is `repeat(3, 1fr)` (tokens.css): a grid
   * item's *automatic* minimum width otherwise defaults to its own content, so a long,
   * unbreakable author line (`.caption` is `white-space: nowrap` in Cover.module.css) is
   * enough to stretch its column past its 1fr share while the others shrink to compensate
   * — the covers stop being the same size, and the grid can outgrow the viewport. Every
   * tile carries its own wrapper for exactly this: see `.cell` in
   * CollectionPage.module.css.
   */
  test('wraps every cover of the flat grid in the min-width guard that keeps columns uniform', async () => {
    libraryReturns([ROMAN, libraryItem({ id: 'roman-2', book: { kind: 'BOOK', title: 'La Peur du sage' } })]);
    renderWithProviders(<CollectionPage />);

    const firstCell = (await screen.findByText('Le Nom du vent')).closest('[class*="cell"]');
    const secondCell = screen.getByText('La Peur du sage').closest('[class*="cell"]');

    expect(firstCell).toBeInTheDocument();
    expect(secondCell).toBeInTheDocument();
    // Direct children of the shared grid: the min-width guard has to sit where the grid
    // actually reads an automatic minimum from, not one level further down.
    expect(firstCell?.parentElement?.className).toMatch(/gridCover/);
    expect(secondCell?.parentElement?.className).toMatch(/gridCover/);
  });

  // ── Views (#451) ──────────────────────────────────────────────────────────

  describe('views', () => {
    const A = libraryItem({ id: 'a', rankCode: 'or', book: { kind: 'BOOK', title: 'Alpha' } });
    const B = libraryItem({ id: 'b', book: { kind: 'BOOK', title: 'Bravo' } });
    const C = libraryItem({ id: 'c', rankCode: 'or', book: { kind: 'BOOK', title: 'Charlie' } });
    const VIEW = {
      id: 'view-1', name: 'Mon ordre', kind: 'BOOK', sort: 'manual', layout: 'flat',
      groupByCategory: false, order: ['item:c', 'item:a'],
    };

    function viewsReturn(views: unknown[]) {
      server.use(http.get('*/api/views', () => HttpResponse.json(views)));
    }

    function titlesInOrder(): string[] {
      return ['Alpha', 'Bravo', 'Charlie']
        .map((title) => ({ title, at: document.body.innerHTML.indexOf(`>${title}<`) }))
        .filter((x) => x.at >= 0)
        .sort((x, y) => x.at - y.at)
        .map((x) => x.title);
    }

    test('a saved view brings its layout back, and its manual order lays the shelf out', async () => {
      libraryReturns([A, B, C]);
      viewsReturn([VIEW]);
      renderWithProviders(<CollectionPage />);

      await userEvent.click(await screen.findByRole('button', { name: 'Mon ordre' }));

      expect(await screen.findByRole('button', { name: 'Affichage : Manuel' })).toBeInTheDocument();
      await waitFor(() => expect(titlesInOrder()).toEqual(['Charlie', 'Alpha', 'Bravo']));
      expect((await openDisplay()).getByRole('button', { name: 'Manuel' })).toHaveAttribute('aria-pressed', 'true');
    });

    /** #482: in a view, titles are moved straight on the shelf — no mode to enter first. */
    test('moves a title straight on the shelf of a view, which then follows that order', async () => {
      libraryReturns([A, B, C]);
      viewsReturn([{ ...VIEW, sort: 'recent' }]);
      const saved: unknown[] = [];
      server.use(http.put('*/api/views/:id/order', async ({ request }) => {
        const body = (await request.json()) as { keys: string[] };
        saved.push(body);
        return HttpResponse.json({ ...VIEW, order: body.keys });
      }));
      renderWithProviders(<CollectionPage />, { route: '/collection?v=view-1&view=flat' });

      await screen.findByText('Bravo');
      expect(screen.queryByRole('button', { name: 'Réorganiser' })).not.toBeInTheDocument();
      // Bravo, second in this order, one place earlier.
      const order = titlesInOrder();
      const earlier = screen.getAllByRole('button', { name: 'Déplacer avant' });
      await userEvent.click(earlier[order.indexOf('Bravo')]);

      await waitFor(() => expect(saved).toHaveLength(1));
      expect((saved[0] as { keys: string[] }).keys[0]).toBe('item:b');
      // The view now shows its manual order.
      expect(await screen.findByRole('button', { name: 'Affichage : Manuel' })).toBeInTheDocument();
    });

    /** #486: the move shows the moment it is made, not once the server has answered. */
    test('shows a move at once, and puts the shelf back when it cannot be saved', async () => {
      libraryReturns([A, B, C]);
      viewsReturn([VIEW]);
      let answer!: () => void;
      server.use(http.put('*/api/views/:id/order', () =>
        new Promise<Response>((resolve) => {
          answer = () => resolve(HttpResponse.json({ message: 'boom' }, { status: 500 }));
        })));
      renderWithProviders(<CollectionPage />, { route: '/collection?v=view-1&view=flat&sort=manual' });

      await waitFor(() => expect(titlesInOrder()).toEqual(['Charlie', 'Alpha', 'Bravo']));
      const earlier = screen.getAllByRole('button', { name: 'Déplacer avant' });
      await userEvent.click(earlier[2]);

      expect(titlesInOrder()).toEqual(['Charlie', 'Bravo', 'Alpha']);
      await waitFor(() => expect(answer).toBeTypeOf('function'));
      answer();
      await waitFor(() => expect(titlesInOrder()).toEqual(['Charlie', 'Alpha', 'Bravo']));
    });

    /** #486: split by category, a title moves within its own category. */
    test('moves a title within its category when the view is split by category', async () => {
      libraryReturns([A, B, C]);
      viewsReturn([{ ...VIEW, groupByCategory: true }]);
      const saved: { keys: string[] }[] = [];
      server.use(http.put('*/api/views/:id/order', async ({ request }) => {
        const body = (await request.json()) as { keys: string[] };
        saved.push(body);
        return HttpResponse.json({ ...VIEW, groupByCategory: true, order: body.keys });
      }));
      renderWithProviders(<CollectionPage />, { route: '/collection?v=view-1&view=flat&sort=manual&cat=1' });

      const gold = (await screen.findByRole('heading', { name: /^Or/ })).closest('section')!;
      // Charlie leads the « Or » section; one place later puts Alpha first.
      await userEvent.click(within(gold).getAllByRole('button', { name: 'Déplacer après' })[0]);

      await waitFor(() => expect(saved).toHaveLength(1));
      const keys = saved[0].keys;
      expect(keys.indexOf('item:a')).toBeLessThan(keys.indexOf('item:c'));
      expect(keys).toEqual(expect.arrayContaining(['item:a', 'item:b', 'item:c']));
      await waitFor(() => expect(titlesInOrder().indexOf('Alpha')).toBeLessThan(titlesInOrder().indexOf('Charlie')));
    });

    /** #482: « Par catégorie » is a layout like « Par série » and « Tous les titres ». */
    test('offers « Par catégorie » in the same control as the series and titles layouts', async () => {
      libraryReturns([A, B, C]);
      renderWithProviders(<CollectionPage />);

      await screen.findByText('Bravo');
      const sheet = await openDisplay();
      await userEvent.click(sheet.getByRole('button', { name: 'Par catégorie' }));

      expect(await screen.findByRole('heading', { name: /Sans catégorie/ })).toBeInTheDocument();
      expect(sheet.getByRole('button', { name: 'Par catégorie' })).toHaveAttribute('aria-pressed', 'true');
      expect(sheet.getByRole('button', { name: 'Par série' })).toHaveAttribute('aria-pressed', 'false');
    });

    test('split by category, each category is a section of its own', async () => {
      libraryReturns([A, B, C]);
      renderWithProviders(<CollectionPage />, { route: '/collection?cat=1&view=flat' });

      expect(await screen.findByRole('heading', { name: /Sans catégorie/ })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /^Or/ })).toBeInTheDocument();
    });

    /** #598: a category folds away, so the ones below are in reach. */
    test('folds a category and unfolds it again', async () => {
      localStorage.removeItem('librarius.foldedCategories');
      libraryReturns([A, B, C]);
      renderWithProviders(<CollectionPage />, { route: '/collection?cat=1&view=flat' });

      const gold = (await screen.findByRole('heading', { name: /^Or/ })).closest('section')!;
      const toggle = within(gold).getByRole('button', { name: /^Or/ });
      expect(toggle).toHaveAttribute('aria-expanded', 'true');
      expect(within(gold).getByText('Charlie')).toBeInTheDocument();

      await userEvent.click(toggle);
      expect(toggle).toHaveAttribute('aria-expanded', 'false');
      expect(within(gold).queryByText('Charlie')).not.toBeInTheDocument();
      // The other categories stay open.
      expect(screen.getByText('Bravo')).toBeInTheDocument();

      await userEvent.click(toggle);
      expect(within(gold).getByText('Charlie')).toBeInTheDocument();
    });

    test('saves what the screen shows as a new view', async () => {
      libraryReturns([A]);
      const created: unknown[] = [];
      server.use(http.post('*/api/views', async ({ request }) => {
        const body = await request.json();
        created.push(body);
        return HttpResponse.json({ id: 'v2', order: [], ...(body as object) }, { status: 201 });
      }));
      renderWithProviders(<CollectionPage />, { route: '/collection?sort=title' });

      await userEvent.click((await openDisplay()).getByRole('button', { name: 'Nouvelle vue' }));
      await userEvent.type(screen.getByLabelText('Nom de la vue'), 'Par titre');
      await userEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));

      await waitFor(() => expect(created).toEqual([
        expect.objectContaining({ name: 'Par titre', sort: 'title', kind: 'BOOK', layout: 'grouped', groupByCategory: false }),
      ]));
    });
  });

  /** #474: each shelf filter wears an icon next to its name. */
  test('shows an icon on the shelf filters', async () => {
    libraryReturns([ROMAN]);
    renderWithProviders(<CollectionPage />);

    for (const name of ['Pile à lire', 'Mes coups de cœur', 'Emprunté']) {
      const chip = await screen.findByRole('button', { name });
      expect(chip.querySelector('[data-fill]')).not.toBeNull();
    }
  });
});
