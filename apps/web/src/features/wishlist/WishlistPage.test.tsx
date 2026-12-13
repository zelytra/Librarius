import { render, screen, waitFor, within } from '@testing-library/react';
import { Route, Routes, useLocation } from 'react-router';
import userEvent from '@testing-library/user-event';
import { Toaster } from '../../shared/ui/Toaster';
import { resetToasts } from '../../shared/ui/toast';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders, TestProviders } from '../../test/utils';
import { seriesSummary, wishlistItem, wishlistPage } from '../../test/fixtures';
import { http, HttpResponse, seriesReturns, server, wishlistReturns } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { WishlistPage } = await import('./WishlistPage');

describe('WishlistPage', () => {
  beforeEach(() => {
    resetAuth();
    // The toast store lives outside React: what one test announced must not reach the next.
    resetToasts();
  });

  /** #424: the server filters on the term, and a search with no match keeps the field. */
  test('searches the wishlist on the server', async () => {
    const all = [
      wishlistItem({ id: 'a', book: { kind: 'MANGA', title: 'Vinland Saga' } }),
      wishlistItem({ id: 'b', book: { kind: 'BOOK', title: 'Les Furtifs' } }),
    ];
    const asked: string[] = [];
    server.use(http.get('*/api/wishlist', ({ request }) => {
      const q = (new URL(request.url).searchParams.get('q') ?? '').toLowerCase();
      asked.push(q);
      return HttpResponse.json(wishlistPage(all.filter((w) => w.book?.title?.toLowerCase().includes(q))));
    }));
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText('Les Furtifs')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Rechercher dans mes souhaits…'), 'vinland');

    await waitFor(() => {
      expect(screen.queryByText('Les Furtifs')).not.toBeInTheDocument();
      expect(screen.getByText('Vinland Saga')).toBeInTheDocument();
    });
    expect(asked).toContain('vinland');

    await userEvent.clear(screen.getByLabelText('Rechercher dans mes souhaits…'));
    await userEvent.type(screen.getByLabelText('Rechercher dans mes souhaits…'), 'zzz');
    expect(await screen.findByText('Aucun souhait ne correspond à « zzz ».')).toBeInTheDocument();
  });

  /** #812: the tab is « Ajouter un livre » since #474. */
  test('sends an empty wishlist to the tab that adds a book, by its name', async () => {
    wishlistReturns([]);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText("Ajoute des titres depuis l'onglet Ajouter un livre.")).toBeInTheDocument();
  });

  test('renders the wishes with their priority and price', async () => {
    wishlistReturns([wishlistItem()]);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText('Vinland Saga')).toBeInTheDocument();
    expect(screen.getByText('Priorité')).toBeInTheDocument();
    expect(screen.getByText('24,90 €')).toBeInTheDocument();
  });

  test('sums up the estimated budget', async () => {
    wishlistReturns([
      wishlistItem({ id: 'w1', estimatedPrice: 10 }),
      wishlistItem({ id: 'w2', estimatedPrice: 15.5 }),
    ]);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText(/2 titres · estimé 25,50 €/)).toBeInTheDocument();
  });

  /** #764: « estimé 0,00 € » read as « everything is free » when no price was known yet. */
  test('says prices are unknown rather than a budget of zero', async () => {
    wishlistReturns([
      wishlistItem({ id: 'w1', estimatedPrice: undefined }),
      wishlistItem({ id: 'w2', estimatedPrice: undefined }),
    ]);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findAllByText('2 titres · prix inconnus')).not.toHaveLength(0);
    expect(screen.queryByText(/0,00 €/)).not.toBeInTheDocument();
  });

  test('says how many prices a partial budget rests on', async () => {
    wishlistReturns([
      wishlistItem({ id: 'w1', estimatedPrice: 10 }),
      wishlistItem({ id: 'w2', estimatedPrice: undefined }),
    ]);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText('2 titres · estimé 10,00 € · 1 prix connu sur 2')).toBeInTheDocument();
  });

  test('points to Discover when the list is empty', async () => {
    wishlistReturns([]);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText(/Ta liste de souhaits est vide/)).toBeInTheDocument();
  });

  /**
   * A wish that continues a series the reader already follows leads back to it — owning the
   * first volumes and wanting the next is the common shape of a wishlist, and the title is the
   * way in. The cover carries the same link; the title is the one asserted here since it is
   * the element that holds the text.
   */
  test('links a wish to the series it continues', async () => {
    wishlistReturns([wishlistItem({
      book: {
        kind: 'MANGA',
        title: 'Vinland Saga — Tome 27',
        seriesTitle: 'Vinland Saga',
        authors: 'Makoto Yukimura',
      },
    })]);
    seriesReturns([seriesSummary({ id: 'series-1', kind: 'MANGA', title: 'Vinland Saga' })]);
    render(
      <TestProviders route="/wishlist">
        <Routes>
          <Route path="/wishlist" element={<WishlistPage />} />
          <Route path="/series/:id" element={<p>page de la série</p>} />
        </Routes>
      </TestProviders>,
    );

    await userEvent.click(await screen.findByText('Vinland Saga — Tome 27'));

    expect(await screen.findByText('page de la série')).toBeInTheDocument();
  });

  /** #390: a wish outside any followed series opens its book's fiche, carrying the book. */
  test('opens the fiche of a wish that continues no series', async () => {
    wishlistReturns([wishlistItem({
      book: { workId: 'work-9', kind: 'BOOK', title: 'Le Nom du vent', authors: 'Patrick Rothfuss' },
    })]);
    seriesReturns([]);
    function Fiche() {
      const state = useLocation().state as { result?: { title?: string } } | null;
      return <p>fiche : {state?.result?.title}</p>;
    }
    render(
      <TestProviders route="/wishlist">
        <Routes>
          <Route path="/wishlist" element={<WishlistPage />} />
          <Route path="/catalog/:provider/:ref" element={<Fiche />} />
        </Routes>
      </TestProviders>,
    );

    await userEvent.click(await screen.findByText('Le Nom du vent'));

    expect(await screen.findByText('fiche : Le Nom du vent')).toBeInTheDocument();
  });

  // ── Desktop layout (#174) ────────────────────────────────────────────────────

  test('lays the priority buckets out in the shared panel grid', async () => {
    wishlistReturns([wishlistItem()]);
    renderWithProviders(<WishlistPage />);

    const bucket = await screen.findByText('Priorité');
    expect(bucket.closest('[class*="groups"]')).toBeInTheDocument();
  });

  test('removing a wish drops it from the list', async () => {
    // The list is re-read after the mutation, so the handler applies the deletion.
    let items = [wishlistItem()];
    server.use(
      http.get('*/api/wishlist', () => HttpResponse.json(wishlistPage(items))),
      http.delete('*/api/wishlist/:id', ({ params }) => {
        items = items.filter((it) => it.id !== params.id);
        return new HttpResponse(null, { status: 204 });
      }),
    );
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByLabelText('Retirer'));

    await waitFor(() => expect(screen.queryByText('Vinland Saga')).not.toBeInTheDocument());
  });

  test('prompts for sign-in when there is no session', async () => {
    setAuthenticated(false);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText(/Connecte-toi pour voir tes souhaits/)).toBeInTheDocument();
  });

  // ── Buckets, editing and purchase ──────────────────────────────────────────

  test('groups the wishes by priority, each with its own subtotal', async () => {
    wishlistReturns([
      wishlistItem({ id: 'w1', priority: 'PRIORITY', estimatedPrice: 20 }),
      wishlistItem({
        id: 'w2',
        priority: 'SOMEDAY',
        estimatedPrice: 5,
        book: { kind: 'BOOK', title: 'Les Misérables' },
      }),
      wishlistItem({
        id: 'w3',
        priority: 'SOMEDAY',
        estimatedPrice: 7.5,
        book: { kind: 'BOOK', title: 'Notre-Dame de Paris' },
      }),
    ]);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText('Priorité')).toBeInTheDocument();
    expect(screen.getByText('1 titre · 20,00 €')).toBeInTheDocument();
    expect(screen.getByText('Un jour')).toBeInTheDocument();
    expect(screen.getByText('2 titres · 12,50 €')).toBeInTheDocument();
    // A bucket nobody wants anything in is absent, not shown as an empty zero.
    expect(screen.queryByText('Bientôt')).not.toBeInTheDocument();
  });

  test('editing a wish sends the priority, the price and the note it now carries', async () => {
    let items = [wishlistItem({ priority: 'SOMEDAY', estimatedPrice: 12, note: 'Poche' })];
    let sent: unknown = null;
    server.use(
      http.get('*/api/wishlist', () => HttpResponse.json(wishlistPage(items))),
      http.put('*/api/wishlist/:id', async ({ request }) => {
        sent = await request.json();
        items = [{ ...items[0], ...(sent as object) }];
        return HttpResponse.json(items[0]);
      }),
    );
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByLabelText('Modifier'));

    const price = screen.getByLabelText('Prix estimé (€)');
    await userEvent.clear(price);
    await userEvent.type(price, '18,50');
    await userEvent.click(screen.getByText('Priorité'));
    await userEvent.click(screen.getByText('Enregistrer'));

    // A comma is what a French keyboard types; the API only knows about a decimal.
    await waitFor(() =>
      expect(sent).toEqual({ priority: 'PRIORITY', estimatedPrice: 18.5, note: 'Poche' }));
    expect(await screen.findByText('18,50 €')).toBeInTheDocument();
  });

  /**
   * #779: the editor hid the title and its two fields carried only a placeholder, lost once
   * filled; a negative price greyed the save out with nothing saying why.
   */
  test('keeps the title, labels its fields and says why a price is refused', async () => {
    wishlistReturns([wishlistItem()]);
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByLabelText('Modifier'));

    const editor = screen.getByRole('form', { name: 'Modifier Vinland Saga' });
    expect(within(editor).getByText('Vinland Saga')).toBeInTheDocument();
    expect(within(editor).getByText('Prix estimé (€)')).toBeVisible();
    expect(within(editor).getByText('Note')).toBeVisible();

    const price = screen.getByLabelText('Prix estimé (€)');
    await userEvent.clear(price);
    await userEvent.type(price, '-4');

    expect(screen.getByText('Un prix positif, en euros.')).toBeInTheDocument();
    expect(price).toHaveAttribute('aria-invalid', 'true');
  });

  test('the total is recomputed once an edited price comes back', async () => {
    let items = [wishlistItem({ estimatedPrice: 12 })];
    server.use(
      http.get('*/api/wishlist', () => HttpResponse.json(wishlistPage(items))),
      http.put('*/api/wishlist/:id', async ({ request }) => {
        items = [{ ...items[0], ...((await request.json()) as object) }];
        return HttpResponse.json(items[0]);
      }),
    );
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText(/estimé 12,00 €/)).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Modifier'));
    const price = screen.getByLabelText('Prix estimé (€)');
    await userEvent.clear(price);
    await userEvent.type(price, '30');
    await userEvent.click(screen.getByText('Enregistrer'));

    expect(await screen.findByText(/estimé 30,00 €/)).toBeInTheDocument();
  });

  test('an empty price clears it rather than blocking the save', async () => {
    let sent: unknown = null;
    server.use(
      http.put('*/api/wishlist/:id', async ({ request }) => {
        sent = await request.json();
        return HttpResponse.json({ id: 'wish-1' });
      }),
    );
    wishlistReturns([wishlistItem()]);
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByLabelText('Modifier'));
    await userEvent.clear(screen.getByLabelText('Prix estimé (€)'));
    await userEvent.click(screen.getByText('Enregistrer'));

    await waitFor(() => expect(sent).toEqual({ priority: 'PRIORITY', note: 'Édition collector' }));
  });

  /**
   * The editor used to swap its button's label for an ellipsis and nothing else: the
   * shared compact indicator replaces it, and only shows up on a save that actually waits.
   */
  test('shows the compact indicator while a wish is being saved', async () => {
    wishlistReturns([wishlistItem()]);
    server.use(http.put('*/api/wishlist/:id', () => new Promise<Response>(() => {})));
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByLabelText('Modifier'));
    await userEvent.click(screen.getByText('Enregistrer'));

    expect(await screen.findByRole('status', undefined, { timeout: 3000 })).toBeInTheDocument();
  });

  test('a price that is not a number refuses to be saved', async () => {
    wishlistReturns([wishlistItem()]);
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByLabelText('Modifier'));
    await userEvent.clear(screen.getByLabelText('Prix estimé (€)'));
    await userEvent.type(screen.getByLabelText('Prix estimé (€)'), 'gratuit');

    expect(screen.getByText('Enregistrer')).toBeDisabled();
  });

  test('"I bought it" moves the wish into the collection in one gesture', async () => {
    let items = [wishlistItem()];
    let acquired: { id?: string; body?: unknown } = {};
    server.use(
      http.get('*/api/wishlist', () => HttpResponse.json(wishlistPage(items))),
      http.post('*/api/wishlist/:id/acquire', async ({ params, request }) => {
        acquired = { id: String(params.id), body: await request.json() };
        // The server removes the wish and creates the title, in one transaction.
        items = [];
        return HttpResponse.json({ id: 'item-9' }, { status: 201 });
      }),
    );
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByText("Je l'ai acheté"));

    await waitFor(() => expect(screen.queryByText('Vinland Saga')).not.toBeInTheDocument());
    expect(acquired.id).toBe('wish-1');
    expect(acquired.body).toMatchObject({ status: 'TO_READ' });
  });

  /**
   * #779: the wish vanished with no word of where it went. The title is named on its way to
   * the pile, and « Annuler » puts it back on the wishlist.
   */
  test('says where a bought wish went, and takes it back on « Annuler »', async () => {
    let items = [wishlistItem()];
    const ownership: { id: string; body: unknown }[] = [];
    server.use(
      http.get('*/api/wishlist', () => HttpResponse.json(wishlistPage(items))),
      http.post('*/api/wishlist/:id/acquire', () => {
        items = [];
        return HttpResponse.json({ id: 'item-9' }, { status: 201 });
      }),
      http.put('*/api/library/:id/ownership', async ({ params, request }) => {
        ownership.push({ id: String(params.id), body: await request.json() });
        return HttpResponse.json({ id: 'item-9', ownership: 'WISHLIST' });
      }),
    );
    renderWithProviders(<><WishlistPage /><Toaster /></>);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByText("Je l'ai acheté"));

    expect(await screen.findByText('« Vinland Saga » ajouté à ta pile à lire')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Annuler' }));

    await waitFor(() => expect(ownership).toEqual([{ id: 'item-9', body: { ownership: 'WISHLIST' } }]));
  });

  test('a failed purchase says so and leaves the wish alone', async () => {
    wishlistReturns([wishlistItem()]);
    server.use(
      http.post('*/api/wishlist/:id/acquire', () => new HttpResponse(null, { status: 500 })),
    );
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Vinland Saga');
    await userEvent.click(screen.getByText("Je l'ai acheté"));

    expect(await screen.findByText(/Impossible de déplacer ce titre/)).toBeInTheDocument();
    expect(screen.getByText('Vinland Saga')).toBeInTheDocument();
  });

  // ── Server-side pagination ─────────────────────────────────────────────────

  /** Sixty wishes, i.e. more than the fifty of a page. */
  const MANY = Array.from({ length: 60 }, (_, i) =>
    wishlistItem({ id: `wish-${i}`, estimatedPrice: 1, book: { kind: 'BOOK', title: `Souhait ${String(i).padStart(2, '0')}` } }));

  test('loads one page and announces the server total', async () => {
    wishlistReturns(MANY);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText(/60 titres · estimé/)).toBeInTheDocument();
    expect(screen.queryByText('Souhait 59')).not.toBeInTheDocument();
  });

  test('the budget covers the whole wishlist and not the loaded page', async () => {
    // Sixty wishes at one euro, fifty of them loaded: a budget summed client-side would
    // announce fifty euros and understate what the list is worth.
    wishlistReturns(MANY);
    renderWithProviders(<WishlistPage />);

    expect(await screen.findByText(/60 titres · estimé 60,00 €/)).toBeInTheDocument();
    expect(screen.getByText('60 titres · 60,00 €')).toBeInTheDocument();
  });

  test('the load-more button appends the next page', async () => {
    wishlistReturns(MANY);
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Souhait 00');
    await userEvent.click(await screen.findByText('Voir plus (50 / 60)'));

    expect(await screen.findByText('Souhait 59')).toBeInTheDocument();
    expect(screen.getByText('Souhait 00')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText(/Voir plus/)).not.toBeInTheDocument());
  });

  /** #458: the wishlist narrows to books, manga or comics, like the library. */
  test('narrows the wishlist to one kind', async () => {
    wishlistReturns([
      wishlistItem({ id: 'w1', book: { kind: 'BOOK', title: 'Un roman voulu' } }),
      wishlistItem({ id: 'w2', book: { kind: 'MANGA', title: 'Un manga voulu' } }),
    ]);
    renderWithProviders(<WishlistPage />);

    await screen.findByText('Un roman voulu');
    await userEvent.click(screen.getByRole('button', { name: 'Mangas' }));
    await waitFor(() => expect(screen.queryByText('Un roman voulu')).not.toBeInTheDocument());
    expect(screen.getByText('Un manga voulu')).toBeInTheDocument();
  });
});
