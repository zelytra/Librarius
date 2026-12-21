import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation, useParams } from 'react-router';
import { QueryClientProvider } from '@tanstack/react-query';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ThemeProvider } from '../../shared/theme/ThemeProvider';
import { createTestQueryClient } from '../../test/utils';
import { catalogResult } from '../../test/fixtures';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth } from '../../test/oidcMock';
import { addAs } from '../../test/addSheet';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { CatalogDetailPage } = await import('./CatalogDetailPage');

/**
 * Renders the fiche at its route, with the picked result carried in navigation state the way
 * the search list hands it over — or without it, to exercise the cold-open fallback.
 */
/** Stands in for the book's screen, saying whether it was asked to open the rating (#594). */
function DetailStandIn() {
  const { id } = useParams();
  const rate = (useLocation().state as { rate?: boolean } | null)?.rate === true;
  return <p>{`fiche ${id}${rate ? ' · notation' : ''}`}</p>;
}

function renderFiche(result?: ReturnType<typeof catalogResult>) {
  const entry = result
    ? { pathname: '/catalog/openlibrary/OL123W', state: { result } }
    : { pathname: '/catalog/openlibrary/OL123W' };
  return render(
    <QueryClientProvider client={createTestQueryClient()}>
      <ThemeProvider>
        <MemoryRouter initialEntries={[entry]}>
          <Routes>
            <Route path="/catalog/:provider/:ref" element={<CatalogDetailPage />} />
            <Route path="/discover" element={<p>écran de recherche</p>} />
            <Route path="/authors/:id" element={<p>écran de l'auteur</p>} />
            <Route path="/detail/:id" element={<DetailStandIn />} />
          </Routes>
        </MemoryRouter>
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

describe('CatalogDetailPage', () => {
  beforeEach(resetAuth);

  test('renders the fiche of a result handed over in navigation state', async () => {
    renderFiche(catalogResult({
      title: 'Fourth Wing',
      authors: 'Rebecca Yarros',
      year: 2023,
      pageCount: 512,
      seriesTitle: 'The Empyrean',
      volumeNumber: 1,
      synopsis: 'Une école de dragons.',
      publisher: 'Piatkus',
    }));

    expect(await screen.findByRole('heading', { name: 'Fourth Wing' })).toBeInTheDocument();
    expect(screen.getByText('Rebecca Yarros')).toBeInTheDocument();
    expect(screen.getByText('512')).toBeInTheDocument();
    expect(screen.getByText(/The Empyrean/)).toBeInTheDocument();
    expect(screen.getByText('Une école de dragons.')).toBeInTheDocument();
  });

  test('adds the shown result to the collection, carrying its provider reference', async () => {
    const posts: Record<string, unknown>[] = [];
    server.use(http.post('*/api/library', async ({ request }) => {
      posts.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ id: 'nouveau' }, { status: 201 });
    }));
    renderFiche(catalogResult());

    await addAs('Pile à lire');

    expect(await screen.findByText('Ajouté à ta pile à lire.')).toBeInTheDocument();
    expect(posts[0].book).toMatchObject({ provider: 'openlibrary', providerRef: 'OL123W' });
    expect(posts[0].status).toBe('TO_READ');
  });

  /**
   * #399: one "Ajouter", confirmed as it opens. #804: no reading status is chosen then — the
   * title goes in unread, on the to-read pile, without the sheet saying it for the reader.
   */
  test('adds to the to-read pile when the sheet is confirmed as it opens', async () => {
    const posts: Record<string, unknown>[] = [];
    server.use(http.post('*/api/library', async ({ request }) => {
      posts.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ id: 'nouveau' }, { status: 201 });
    }));
    renderFiche(catalogResult());

    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    const sheet = within(screen.getByRole('dialog'));
    expect(sheet.getByRole('radio', { name: 'Pile à lire' })).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(sheet.getByRole('button', { name: 'Ajouter' }));

    await waitFor(() => expect(posts[0]?.status).toBe('TO_READ'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  /** The status is picked when the title is added: a book read years ago goes in as read. */
  test('adds the shown result as already read', async () => {
    const posts: Record<string, unknown>[] = [];
    server.use(http.post('*/api/library', async ({ request }) => {
      posts.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ id: 'nouveau' }, { status: 201 });
    }));
    renderFiche(catalogResult());

    await addAs('Lu');

    // #594: a book added as read leaves the catalogue page for its own screen, the rating
    // sheet over it — that sheet, not a line on the page left behind, confirms the addition.
    expect(await screen.findByText('fiche nouveau · notation')).toBeInTheDocument();
    expect(posts[0].status).toBe('READ');
  });

  /** #804: « Liste d'envies » alone makes a plain wish — never a title on the to-read pile. */
  test('adds a plain wish, and nothing to the library, from « Liste d’envies » alone', async () => {
    const wishes: Record<string, unknown>[] = [];
    const libraryPosts: unknown[] = [];
    server.use(
      http.post('*/api/wishlist', async ({ request }) => {
        wishes.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ id: 'souhait' }, { status: 201 });
      }),
      http.post('*/api/library', () => {
        libraryPosts.push(1);
        return HttpResponse.json({ id: 'nouveau' }, { status: 201 });
      }),
    );
    renderFiche(catalogResult());

    await userEvent.click(await screen.findByRole('button', { name: 'Ajouter' }));
    const sheet = within(screen.getByRole('dialog'));
    await userEvent.click(sheet.getByRole('radio', { name: "Liste d'envies" }));
    await userEvent.click(sheet.getByRole('button', { name: 'Ajouter' }));

    expect(await screen.findByText('Ajouté à tes souhaits.')).toBeInTheDocument();
    expect(wishes).toHaveLength(1);
    expect(libraryPosts).toHaveLength(0);
  });

  test('adds the shown result to the wishlist', async () => {
    renderFiche(catalogResult());

    await addAs('Souhaits');

    expect(await screen.findByText('Ajouté à tes souhaits.')).toBeInTheDocument();
  });

  /** #816: a standalone title held in another printing is said held too, naming the printing. */
  test('says a title held in another printing is already in the library', async () => {
    server.use(
      http.post('*/api/library/matches', () =>
        HttpResponse.json([{ index: 0, libraryItemId: 'item-9', status: 'TO_READ', ownership: 'OWNED', match: 'TITLE' }])),
    );
    renderFiche(catalogResult({ title: "Le livre maudit d'Azrael" }));

    expect(await screen.findByRole('link', { name: /Ce titre est dans ta bibliothèque, dans une autre édition · Pile à lire/ }))
      .toHaveAttribute('href', '/detail/item-9');

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    expect(within(await screen.findByRole('dialog')).getByText(/Ce titre est déjà dans ta bibliothèque \(Pile à lire\)/)).toBeInTheDocument();
  });

  /** A volume already held is said on the fiche, and the sheet warns before a second copy (#757). */
  test('warns, on the fiche and in the sheet, that the volume is already held', async () => {
    server.use(
      http.post('*/api/library/matches', () =>
        HttpResponse.json([{ index: 0, libraryItemId: 'item-66', status: 'READ', ownership: 'OWNED', match: 'VOLUME' }])),
    );
    renderFiche(catalogResult({ title: 'One Piece 66', seriesTitle: 'One Piece', volumeNumber: 66 }));

    expect(await screen.findByRole('link', { name: /Ce tome est dans ta bibliothèque · Lu/ })).toHaveAttribute('href', '/detail/item-66');

    await userEvent.click(screen.getByRole('button', { name: 'Ajouter' }));
    const sheet = within(await screen.findByRole('dialog'));
    expect(sheet.getByText(/déjà dans ta bibliothèque \(Lu\)/)).toBeInTheDocument();
    expect(sheet.getByText('Tome 66')).toBeInTheDocument();
  });

  test('sends a fiche reached without its result back to the search', async () => {
    renderFiche();

    await userEvent.click(await screen.findByText('Retour à la recherche'));

    expect(await screen.findByText('écran de recherche')).toBeInTheDocument();
  });

  /** The credit line is clickable here too, through the same resolver the rest of the app uses. */
  test('links a credited author that resolves to a known one', async () => {
    server.use(http.get('*/api/authors', ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').trim().toLowerCase();
      return q === 'rebecca yarros'
        ? HttpResponse.json([{ id: 'author-1', name: 'Rebecca Yarros', workCount: 2, followed: false }])
        : HttpResponse.json([]);
    }));
    renderFiche(catalogResult({ authors: 'Rebecca Yarros' }));

    await userEvent.click(await screen.findByRole('link', { name: 'Rebecca Yarros' }));

    expect(await screen.findByText("écran de l'auteur")).toBeInTheDocument();
  });
});
