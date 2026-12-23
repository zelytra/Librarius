import { render, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders, TestProviders } from '../../test/utils';
import { authorSummary, catalogResult } from '../../test/fixtures';
import { authorSearchReturns, http, HttpResponse, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';
import { addAs } from '../../test/addSheet';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));
// The browser's canvas is not in jsdom: the scaling and re-encoding are stood in for.
vi.mock('../../shared/cover/coverImage', () => ({ prepareCover: vi.fn() }));

const { DiscoverPage } = await import('./DiscoverPage');
const { prepareCover } = await import('../../shared/cover/coverImage');

function DetailProbe() {
  const location = useLocation();
  return <p>detail {location.pathname.split('/').pop()}</p>;
}

function searchReturns(results: unknown[], status = 200) {
  server.use(
    http.get('*/api/catalog/search', () =>
      status === 200 ? HttpResponse.json(results) : new HttpResponse(null, { status })),
  );
}

/** Records the query string of every catalog search the screen sends. */
function capturedSearches(results: unknown[] = []): URLSearchParams[] {
  const calls: URLSearchParams[] = [];
  server.use(
    http.get('*/api/catalog/search', ({ request }) => {
      calls.push(new URL(request.url).searchParams);
      return HttpResponse.json(results);
    }),
  );
  return calls;
}

/** Records the bodies posted to the collection. */
function capturedLibraryPosts(): Record<string, unknown>[] {
  const posts: Record<string, unknown>[] = [];
  server.use(
    http.post('*/api/library', async ({ request }) => {
      posts.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ id: 'nouveau' }, { status: 201 });
    }),
  );
  return posts;
}

async function search(term = 'fourth wing') {
  await userEvent.type(screen.getByPlaceholderText(/Titre, auteur ou ISBN/), term);
  await userEvent.click(screen.getByLabelText('Rechercher'));
}

async function openAdvanced() {
  await userEvent.click(screen.getByText('Recherche avancée'));
}

async function openManualForm() {
  await userEvent.click(await screen.findByText('Ajouter manuellement'));
}

describe('DiscoverPage', () => {
  beforeEach(resetAuth);

  /** #435: the search sits in the URL, so coming back from a fiche lands on it again. */
  test('restores the search from the URL, and writes a new one into it', async () => {
    searchReturns([catalogResult({ title: 'Dune' })]);
    let location = '';
    function Spy() {
      location = useLocation().search;
      return null;
    }
    renderWithProviders(<><DiscoverPage /><Spy /></>, { route: '/discover?q=dune', path: '/discover' });

    expect((await screen.findAllByText('Dune')).length).toBeGreaterThan(0);
    expect(screen.getByPlaceholderText(/Titre, auteur ou ISBN/)).toHaveValue('dune');

    await userEvent.clear(screen.getByPlaceholderText(/Titre, auteur ou ISBN/));
    await search('fourth wing');
    await waitFor(() => expect(location).toBe('?q=fourth+wing'));
  });

  test('invites the user to start a search on first render', async () => {
    renderWithProviders(<DiscoverPage />);

    expect(await screen.findByText(/Lancez une recherche/)).toBeInTheDocument();
  });

  /** #730: one tap empties the field, and the screen goes back to its starting state. */
  test('clears the search field with its clear button', async () => {
    searchReturns([catalogResult()]);
    let location = '';
    function Spy() {
      location = useLocation().search;
      return null;
    }
    renderWithProviders(<><DiscoverPage /><Spy /></>, { route: '/discover', path: '/discover' });
    const input = screen.getByPlaceholderText(/Titre, auteur ou ISBN/);
    expect(screen.queryByRole('button', { name: 'Effacer la recherche' })).not.toBeInTheDocument();

    await search();
    expect((await screen.findAllByText('Fourth Wing')).length).toBeGreaterThan(0);

    await userEvent.click(screen.getByRole('button', { name: 'Effacer la recherche' }));

    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Effacer la recherche' })).not.toBeInTheDocument();
    expect(await screen.findByText(/Lancez une recherche/)).toBeInTheDocument();
    expect(screen.queryByText('Fourth Wing')).not.toBeInTheDocument();
    await waitFor(() => expect(location).toBe(''));
  });

  test('renders the catalog results', async () => {
    searchReturns([catalogResult()]);
    renderWithProviders(<DiscoverPage />);

    await search();

    // The title is rendered twice: in the card, and on the fallback cover.
    expect((await screen.findAllByText('Fourth Wing')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rebecca Yarros').length).toBeGreaterThan(0);
    expect(screen.getByText('2023')).toBeInTheDocument();
  });

  /** One bar for everything: an author's name finds the author as well as their books. */
  test('offers the authors the search names above the titles', async () => {
    searchReturns([catalogResult()]);
    authorSearchReturns([authorSummary({ id: 'author-1', name: 'Rebecca Yarros', workCount: 4 })]);
    renderWithProviders(<DiscoverPage />);

    await search('yarros');

    expect(await screen.findByText('Auteurs')).toBeInTheDocument();
    // The author block above the results, and the credit of each result (#443) — the credit
    // resolves its author by its own request, so it is waited for rather than read at once.
    await waitFor(() => {
      for (const link of screen.getAllByRole('link', { name: /Rebecca Yarros/ })) {
        expect(link).toHaveAttribute('href', '/authors/author-1');
      }
    });
  });

  /** #363: an anthology's fifteen credited names no longer grow the card to a screen's height. */
  test('shortens a long list of credits on a result card', async () => {
    searchReturns([catalogResult({ authors: 'A. Un, B. Deux, C. Trois, D. Quatre, E. Cinq', year: 1983 })]);
    renderWithProviders(<DiscoverPage />);

    await search();

    expect(await screen.findByText('A. Un')).toBeInTheDocument();
    expect(screen.getByText('C. Trois')).toBeInTheDocument();
    expect(screen.queryByText('D. Quatre')).not.toBeInTheDocument();
    expect(screen.getByText(/\+2/)).toBeInTheDocument();
  });

  /** #443: the author and the series of a result lead on, even when nobody knows them yet. */
  test('links the author and the series of a result', async () => {
    searchReturns([catalogResult({ authors: 'Eiichiro Oda', seriesTitle: 'One Piece', volumeNumber: 3, kind: 'MANGA' })]);
    renderWithProviders(<DiscoverPage />);

    await search('one piece');

    expect(await screen.findByRole('link', { name: 'Eiichiro Oda' })).toHaveAttribute('href', '/discover?author=Eiichiro%20Oda');
    expect(screen.getByRole('link', { name: 'One Piece' })).toHaveAttribute('href', '/discover?q=One%20Piece');
  });

  test('opens the catalog fiche when a result is clicked', async () => {
    searchReturns([catalogResult()]);
    render(
      <TestProviders route="/discover">
        <Routes>
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/catalog/:provider/:ref" element={<p>fiche catalogue</p>} />
        </Routes>
      </TestProviders>,
    );

    await search();
    // The title is a button; clicking it opens the fiche, the page to read before owning.
    await userEvent.click(await screen.findByRole('button', { name: 'Fourth Wing' }));

    expect(await screen.findByText('fiche catalogue')).toBeInTheDocument();
  });

  /**
   * A mixed feed no longer says what a result is through a screen-wide toggle (#194): each
   * one has to name its own medium instead.
   */
  test('labels each result with its own medium', async () => {
    searchReturns([
      catalogResult({ kind: 'BOOK', title: 'Fourth Wing' }),
      catalogResult({
        kind: 'MANGA',
        title: 'One Piece',
        authors: 'Eiichiro Oda',
        year: 1997,
        provider: 'anilist',
        providerRef: 'AL1',
      }),
    ]);
    renderWithProviders(<DiscoverPage />);

    await search();

    // Each title is rendered twice: in the card, and on the fallback cover.
    expect((await screen.findAllByText('Fourth Wing')).length).toBeGreaterThan(0);
    expect((await screen.findAllByText('One Piece')).length).toBeGreaterThan(0);
    expect(screen.getByText('Livre')).toBeInTheDocument();
    expect(screen.getByText('Manga')).toBeInTheDocument();
  });

  // ── Desktop layout (#174) ────────────────────────────────────────────────────

  test('opts the search field into the reading-measure column and the results into the panel grid', async () => {
    searchReturns([catalogResult()]);
    renderWithProviders(<DiscoverPage />);

    const searchInput = screen.getByPlaceholderText(/Titre, auteur ou ISBN/);
    expect(searchInput.closest('[class*="searchColumn"]')).toBeInTheDocument();

    await search();

    const resultTitle = (await screen.findAllByText('Fourth Wing'))[0];
    expect(resultTitle.closest('[class*="results"]')).toBeInTheDocument();
  });

  test('adds a result to the collection', async () => {
    searchReturns([catalogResult()]);
    renderWithProviders(<DiscoverPage />);

    await search();
    await addAs('Pile à lire');

    expect(await screen.findByText('Ajouté à ta pile à lire.')).toBeInTheDocument();
  });

  /**
   * The search-as-you-type pause runs out after the button already fired the same search: it
   * used to submit it again and wipe the confirmation of a title added in the meantime.
   */
  test('keeps the confirmation when the typing pause runs out after an addition', async () => {
    searchReturns([catalogResult()]);
    renderWithProviders(<DiscoverPage />);

    await search();
    await addAs('Pile à lire');
    expect(await screen.findByText('Ajouté à ta pile à lire.')).toBeInTheDocument();

    await new Promise((resolve) => setTimeout(resolve, 700));

    expect(screen.getByText('Ajouté à ta pile à lire.')).toBeInTheDocument();
  });

  /**
   * The card knows which record it is showing, and it is the only place that does: dropped
   * here, no provider can ever be asked about the title again (#184).
   */
  test('carries the provider reference of the result it adds', async () => {
    const posts = capturedLibraryPosts();
    searchReturns([catalogResult()]);
    renderWithProviders(<DiscoverPage />);

    await search();
    await addAs('Pile à lire');

    expect(await screen.findByText('Ajouté à ta pile à lire.')).toBeInTheDocument();
    expect(posts[0].book).toMatchObject({ provider: 'openlibrary', providerRef: 'OL123W' });
  });

  /**
   * The series, tome number and page count the enriched catalog result now carries have to
   * reach the collection, so a title added from a search lands in its series and knows its
   * length instead of showing "—".
   */
  test('carries the series, volume and page count of the result it adds', async () => {
    const posts = capturedLibraryPosts();
    searchReturns([catalogResult({ seriesTitle: 'Vinland Saga', volumeNumber: 3, pageCount: 456 })]);
    renderWithProviders(<DiscoverPage />);

    await search();
    await addAs('Pile à lire');

    expect(await screen.findByText('Ajouté à ta pile à lire.')).toBeInTheDocument();
    expect(posts[0].book).toMatchObject({
      seriesTitle: 'Vinland Saga',
      volumeNumber: 3,
      pageCount: 456,
    });
  });

  /**
   * Never buy a volume twice (#757): a result the reader already holds says so, and leads to
   * their copy, instead of offering a blind add.
   */
  test('says a result is already in the library and opens it, instead of offering to add it', async () => {
    const asked: unknown[] = [];
    server.use(
      http.post('*/api/library/matches', async ({ request }) => {
        asked.push(await request.json());
        return HttpResponse.json([{ index: 1, libraryItemId: 'item-66', status: 'READ', ownership: 'OWNED', match: 'VOLUME' }]);
      }),
    );
    searchReturns([
      catalogResult({ title: 'One piece - Tome 65', providerRef: 'OP65' }),
      catalogResult({ title: 'One piece - Tome 66 : Vers le soleil', seriesTitle: 'One Piece', volumeNumber: 66, providerRef: 'OP66' }),
    ]);
    renderWithProviders(
      <Routes>
        <Route path="/" element={<DiscoverPage />} />
        <Route path="/detail/:id" element={<DetailProbe />} />
      </Routes>,
    );

    await search('One Piece');

    const held = await screen.findByRole('link', { name: /Ce tome est dans ta bibliothèque · Lu/ });
    expect(screen.getAllByRole('button', { name: 'Ajouter' })).toHaveLength(1);
    expect(asked[0]).toMatchObject({
      items: [
        { title: 'One piece - Tome 65' },
        { title: 'One piece - Tome 66 : Vers le soleil', seriesTitle: 'One Piece', volumeNumber: 66 },
      ],
    });

    await userEvent.click(held);
    expect(await screen.findByText('detail item-66')).toBeInTheDocument();
  });

  /** On a phone the sheet covers the results: it names the book it is about to add (#757). */
  test('names the book being added at the top of the add sheet', async () => {
    searchReturns([catalogResult({ title: 'Vinland Saga 3', seriesTitle: 'Vinland Saga', volumeNumber: 3 })]);
    renderWithProviders(<DiscoverPage />);

    await search();
    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));

    const sheet = within(await screen.findByRole('dialog'));
    expect(sheet.getByText('Vinland Saga 3')).toBeInTheDocument();
    expect(sheet.getByText('Tome 3')).toBeInTheDocument();
  });

  test('adds a result to the wishlist', async () => {
    searchReturns([catalogResult()]);
    renderWithProviders(<DiscoverPage />);

    await search();
    await addAs('Souhaits');

    expect(await screen.findByText('Ajouté à tes souhaits.')).toBeInTheDocument();
  });

  test('signals a failed search', async () => {
    searchReturns([], 500);
    renderWithProviders(<DiscoverPage />);

    await search();

    expect(await screen.findByText(/Erreur 500/)).toBeInTheDocument();
  });

  test('tells the user to wait when the catalog quota is exhausted', async () => {
    searchReturns([], 429);
    renderWithProviders(<DiscoverPage />);

    await search();

    // "Error 429" would be useless: what matters is that waiting fixes it.
    expect(await screen.findByText(/Réessaie dans une minute/)).toBeInTheDocument();
  });

  test('prompts for sign-in when there is no session', async () => {
    setAuthenticated(false);
    renderWithProviders(<DiscoverPage />);

    expect(await screen.findByText(/Connecte-toi pour rechercher/)).toBeInTheDocument();
  });

  describe('ISBN detection', () => {
    test('searches a pasted ISBN13 on the ISBN field rather than as keywords', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await search('978-0-441-01359-3');

      expect(await screen.findByText(/ISBN reconnu/)).toBeInTheDocument();
      expect(calls).toHaveLength(1);
      expect(calls[0].get('isbn')).toBe('9780441013593');
      expect(calls[0].get('q')).toBeNull();
    });

    test('leaves an ordinary search on the keyword field', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await search('fourth wing');

      expect(screen.queryByText(/ISBN reconnu/)).not.toBeInTheDocument();
      expect(calls[0].get('q')).toBe('fourth wing');
      expect(calls[0].get('isbn')).toBeNull();
    });
  });

  describe('advanced search', () => {
    test('carries every advanced criterion into the query', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await openAdvanced();
      await userEvent.type(screen.getByLabelText('Auteur'), 'Frank Herbert');
      await userEvent.type(screen.getByLabelText('Année'), '1965');
      await userEvent.type(screen.getByLabelText('Éditeur'), 'Pocket');
      await userEvent.selectOptions(screen.getByLabelText('Langue'), 'fr');
      await search('dune');

      expect(calls).toHaveLength(1);
      expect(calls[0].get('q')).toBe('dune');
      expect(calls[0].get('author')).toBe('Frank Herbert');
      expect(calls[0].get('year')).toBe('1965');
      expect(calls[0].get('publisher')).toBe('Pocket');
      expect(calls[0].get('language')).toBe('fr');
    });

    test('searches on an advanced criterion alone, with no keyword', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await openAdvanced();
      await userEvent.type(screen.getByLabelText('Auteur'), 'Rebecca Yarros');
      await userEvent.click(screen.getByLabelText('Rechercher'));

      expect(calls).toHaveLength(1);
      expect(calls[0].get('author')).toBe('Rebecca Yarros');
      expect(calls[0].get('q')).toBeNull();
    });

    test('searches as the keyword settles, without waiting for the button', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await userEvent.type(screen.getByPlaceholderText(/Titre, auteur ou ISBN/), 'dune');

      // The debounce folds the keystrokes into a single query, fired on its own once the
      // typing settles — no button press.
      await waitFor(() => expect(calls).toHaveLength(1), { timeout: 2000 });
      expect(calls[0].get('q')).toBe('dune');
    });

    test('holds the auto-search back until a real keyword is typed', async () => {
      // A lone letter or two, or an advanced criterion with no keyword, must not spend a call
      // to a rate-limited provider — those stay on the button.
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await openAdvanced();
      await userEvent.type(screen.getByPlaceholderText(/Titre, auteur ou ISBN/), 'du');
      await userEvent.type(screen.getByLabelText('Auteur'), 'Herbert');

      // Past the debounce window, and still nothing fired on its own.
      await new Promise((resolve) => setTimeout(resolve, 700));
      expect(calls).toHaveLength(0);
    });

    test('sends nothing when every field is empty', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await userEvent.click(screen.getByLabelText('Rechercher'));

      expect(calls).toHaveLength(0);
    });
  });

  describe('medium filter (#194)', () => {
    test('reaches every registered provider when no medium is chosen', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await search('dune');

      expect(calls[0].getAll('kind')).toEqual([]);
    });

    test('narrows the search to the medium selected', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await openAdvanced();
      await userEvent.click(screen.getByText('Manga'));
      await search('dune');

      expect(calls[0].getAll('kind')).toEqual(['MANGA']);
    });

    test('sends every medium selected, repeatably', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await openAdvanced();
      await userEvent.click(screen.getByText('Livre'));
      await userEvent.click(screen.getByText('Manga'));
      await search('dune');

      expect(calls[0].getAll('kind')).toEqual(['BOOK', 'MANGA']);
    });

    test('clicking a selected medium again removes it from the query', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await openAdvanced();
      await userEvent.click(screen.getByText('Manga'));
      await userEvent.click(screen.getByText('Manga'));
      await search('dune');

      expect(calls[0].getAll('kind')).toEqual([]);
    });

    test('reset clears the medium filter along with the rest of the panel', async () => {
      const calls = capturedSearches();
      renderWithProviders(<DiscoverPage />);

      await openAdvanced();
      await userEvent.click(screen.getByText('Manga'));
      await userEvent.click(screen.getByText('Réinitialiser'));
      await search('dune');

      expect(calls[0].getAll('kind')).toEqual([]);
    });
  });

  describe('manual add', () => {
    test('offers the manual entry when a search comes back empty', async () => {
      searchReturns([]);
      renderWithProviders(<DiscoverPage />);

      await search('un fanzine introuvable');

      expect(await screen.findByText(/Aucun titre ne correspond/)).toBeInTheDocument();
      expect(screen.getByText('Ajouter manuellement')).toBeInTheDocument();
    });

    test('posts the typed book to the collection', async () => {
      const posts = capturedLibraryPosts();
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      await userEvent.type(screen.getByLabelText('Titre'), 'Le Fanzine du dimanche');
      await userEvent.type(screen.getByLabelText('Auteur(s)'), 'Collectif');
      await userEvent.type(screen.getByLabelText('Série'), 'Dimanche');
      await userEvent.type(screen.getByLabelText('Tome'), '3');
      await userEvent.type(screen.getByLabelText('ISBN'), '9780441013593');
      await userEvent.type(screen.getByLabelText('Éditeur'), 'Autoédition');
      await userEvent.type(screen.getByLabelText('Pages'), '48');
      await userEvent.type(screen.getByLabelText('URL de la couverture'), 'https://cover.test/1.jpg');
      await userEvent.click(screen.getByText('Ajouter à la bibliothèque'));

      expect(await screen.findByText(/« Le Fanzine du dimanche » ajouté/)).toBeInTheDocument();
      expect(posts).toHaveLength(1);
      expect(posts[0]).toEqual({
        book: {
          kind: 'BOOK',
          title: 'Le Fanzine du dimanche',
          authors: 'Collectif',
          seriesTitle: 'Dimanche',
          volumeNumber: 3,
          isbn13: '9780441013593',
          publisher: 'Autoédition',
          pageCount: 48,
          coverUrl: 'https://cover.test/1.jpg',
        },
        status: 'TO_READ',
        ownership: 'OWNED',
      });
    });

    /** #198: the cover of a book typed by hand comes from the reader's own picture. */
    test('sends the chosen picture and adds the book with its address', async () => {
      const posts = capturedLibraryPosts();
      vi.mocked(prepareCover).mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
      server.use(
        http.post('*/api/catalog-edits/covers', () => HttpResponse.json({ url: '/api/covers/uploads/c-2' }, { status: 201 })),
      );
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      await userEvent.type(screen.getByLabelText('Titre'), 'Un titre');
      await userEvent.upload(screen.getByLabelText('Choisir une image'), new File(['x'], 'c.png', { type: 'image/png' }));
      expect(await screen.findByRole('img', { name: 'Aperçu de la couverture choisie' })).toBeInTheDocument();
      expect(screen.queryByLabelText('URL de la couverture')).not.toBeInTheDocument();
      await userEvent.click(screen.getByText('Ajouter à la bibliothèque'));

      expect(await screen.findByText(/« Un titre » ajouté/)).toBeInTheDocument();
      expect((posts[0].book as { coverUrl: string }).coverUrl).toBe('/api/covers/uploads/c-2');
    });

    test('does not add the book when its picture could not be sent', async () => {
      const posts = capturedLibraryPosts();
      vi.mocked(prepareCover).mockResolvedValue(new Blob(['jpeg'], { type: 'image/jpeg' }));
      server.use(http.post('*/api/catalog-edits/covers', () => HttpResponse.json({}, { status: 500 })));
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      await userEvent.type(screen.getByLabelText('Titre'), 'Un titre');
      await userEvent.upload(screen.getByLabelText('Choisir une image'), new File(['x'], 'c.png', { type: 'image/png' }));
      await userEvent.click(screen.getByText('Ajouter à la bibliothèque'));

      expect(await screen.findByText(/L’image n’a pas pu être envoyée/)).toBeInTheDocument();
      expect(posts).toHaveLength(0);
    });

    test('defaults to book, and records the medium chosen instead', async () => {
      const posts = capturedLibraryPosts();
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      expect(screen.getByLabelText('Support')).toHaveValue('BOOK');

      await userEvent.selectOptions(screen.getByLabelText('Support'), 'MANGA');
      await userEvent.type(screen.getByLabelText('Titre'), 'Un doujinshi');
      await userEvent.click(screen.getByText('Ajouter à la bibliothèque'));

      expect(await screen.findByText(/« Un doujinshi » ajouté/)).toBeInTheDocument();
      expect((posts[0].book as { kind: string }).kind).toBe('MANGA');
    });

    /** #771: the title typed in the search is the one the reader means to add. */
    test('prefills the title with the search that came back empty', async () => {
      searchReturns([]);
      renderWithProviders(<DiscoverPage />);

      await search('un fanzine introuvable');
      await openManualForm();

      expect(screen.getByLabelText('Titre')).toHaveValue('un fanzine introuvable');
    });

    /** #771: an empty title used to grey the button out with nothing saying why. */
    test('says the title is required instead of greying the button out', async () => {
      const posts = capturedLibraryPosts();
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      const submit = screen.getByRole('button', { name: 'Ajouter à la bibliothèque' });
      expect(submit).toBeEnabled();
      await userEvent.click(submit);

      expect(await screen.findByText('Titre requis.')).toBeInTheDocument();
      expect(screen.getByLabelText('Titre')).toHaveAttribute('aria-invalid', 'true');
      expect(posts).toHaveLength(0);
    });

    /** #771: ISBN « 1234 », -5 pages, tome 0 and a javascript: cover were stored as typed. */
    test('names each impossible value under its field and sends nothing', async () => {
      const posts = capturedLibraryPosts();
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      await userEvent.type(screen.getByLabelText('Titre'), 'Un titre');
      await userEvent.type(screen.getByLabelText('ISBN'), '1234');
      await userEvent.type(screen.getByLabelText('Pages'), '-5');
      await userEvent.type(screen.getByLabelText('Tome'), '0');
      await userEvent.type(screen.getByLabelText('URL de la couverture'), 'javascript:alert(1)');
      await userEvent.click(screen.getByRole('button', { name: 'Ajouter à la bibliothèque' }));

      expect(await screen.findByText('ISBN invalide : 10 ou 13 chiffres, clé de contrôle comprise.')).toBeInTheDocument();
      expect(screen.getByText('Au moins 1 page.')).toBeInTheDocument();
      expect(screen.getByText('Tome 1 ou plus.')).toBeInTheDocument();
      expect(screen.getByText('Une adresse en https:// uniquement.')).toBeInTheDocument();
      for (const label of ['ISBN', 'Pages', 'Tome', 'URL de la couverture']) {
        expect(screen.getByLabelText(label)).toHaveAttribute('aria-invalid', 'true');
      }
      expect(posts).toHaveLength(0);
    });

    /** The submit button used to say "…" while it waited; it now keeps its label. */
    test('shows the compact indicator while the manual add is in flight', async () => {
      server.use(http.post('*/api/library', () => new Promise<Response>(() => {})));
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      await userEvent.type(screen.getByLabelText('Titre'), 'Un titre');
      await userEvent.click(screen.getByText('Ajouter à la bibliothèque'));

      expect(await screen.findByRole('status', undefined, { timeout: 3000 })).toBeInTheDocument();
      // The label stays put — the indicator is added to the button, not swapped in for it.
      expect(screen.getByRole('button', { name: /Ajouter à la bibliothèque/ })).toBeDisabled();
    });

    test('reports a rejected manual add', async () => {
      server.use(http.post('*/api/library', () => new HttpResponse(null, { status: 500 })));
      renderWithProviders(<DiscoverPage />);

      await openManualForm();
      await userEvent.type(screen.getByLabelText('Titre'), 'Un titre');
      await userEvent.click(screen.getByText('Ajouter à la bibliothèque'));

      expect(await screen.findByText(/Ajout impossible/)).toBeInTheDocument();
    });
  });

  /** #474: the screen is « Ajouter un livre », and scanning weighs as much as searching. */
  test('names the screen for adding, and offers the scan beside the search field', async () => {
    renderWithProviders(<DiscoverPage />);

    const search = await screen.findByRole('search');
    expect(within(search).getByLabelText('Titre, auteur ou ISBN…')).toBeInTheDocument();
    expect(within(search).getByRole('button', { name: 'Scanner' })).toBeInTheDocument();
  });

  /**
   * #733: on a phone the scan button is its icon alone, so the search bar gets the room. The
   * label is set apart to be hidden there, and the button keeps its name without it.
   */
  test('keeps the scan button named when its label is hidden on a phone', async () => {
    renderWithProviders(<DiscoverPage />);

    const scan = within(await screen.findByRole('search')).getByRole('button', { name: 'Scanner' });
    expect(scan).toHaveAttribute('aria-label', 'Scanner');
    const label = within(scan).getByText('Scanner');
    expect(label).not.toBe(scan);
    expect(label.className).toMatch(/scanLabel/);
  });
});
