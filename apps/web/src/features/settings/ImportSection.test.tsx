import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../../test/utils';
import { http, HttpResponse, server } from '../../test/server';
import { resetAuth, setAuthenticated } from '../../test/oidcMock';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

const { ImportSection } = await import('./ImportSection');

/**
 * Records every import the screen starts, and answers the poll that follows: the import runs
 * as a background job now, so a POST hands back a RUNNING job and the screen reads its outcome
 * from `GET /api/import/jobs/{id}`. The CSV handler comes first: `:source` would otherwise
 * swallow `/api/import/csv` too.
 */
function captureImports() {
  const calls: { route: string; body: string }[] = [];
  server.use(
    http.post('*/api/import/csv', async ({ request }) => {
      calls.push({ route: 'csv', body: await request.text() });
      return HttpResponse.json({ id: 'job-csv', status: 'RUNNING', total: 0, imported: 0, skipped: 0 });
    }),
    http.post('*/api/import/:source', async ({ params, request }) => {
      calls.push({ route: String(params.source), body: await request.text() });
      return HttpResponse.json({ id: `job-${params.source}`, status: 'RUNNING', total: 0, imported: 0, skipped: 0 });
    }),
    // The job is already finished when first polled — the counts are those of whatever started it.
    http.get('*/api/import/jobs/:id', ({ params }) => {
      const done = String(params.id) === 'job-csv'
        ? { imported: 2, skipped: 0 }
        : { imported: 3, skipped: 1 };
      return HttpResponse.json({ id: params.id, status: 'DONE', total: done.imported + done.skipped, ...done });
    }),
  );
  return calls;
}

/** The file input is hidden behind its own button, so it carries neither label nor role. */
function fileInputOf(container: HTMLElement): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('input[type="file"]');
  if (!input) throw new Error('no file input on the import section');
  return input;
}

describe('ImportSection', () => {
  beforeEach(resetAuth);

  test('shows a running import in a card of its own, with how far it has got', async () => {
    server.use(
      http.post('*/api/import/:source', () =>
        HttpResponse.json({ id: 'job-big', status: 'RUNNING', total: 0, imported: 0, skipped: 0 })),
      http.get('*/api/import/jobs/:id', () =>
        HttpResponse.json({ id: 'job-big', status: 'RUNNING', total: 200, imported: 60, skipped: 20 })),
    );
    renderWithProviders(<ImportSection />);

    await userEvent.type(screen.getByLabelText('Pseudo Booknode'), 'alice');
    await userEvent.click(screen.getByRole('button', { name: 'Importer' }));

    expect(await screen.findByText('40 %')).toBeInTheDocument();
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '40');
    expect(screen.getByText('80 titres traités sur 200 · 60 ajoutés')).toBeInTheDocument();
  });

  test('imports a Booknode library from a handle', async () => {
    const calls = captureImports();
    renderWithProviders(<ImportSection />);

    await userEvent.type(screen.getByLabelText('Pseudo Booknode'), 'alice');
    await userEvent.click(screen.getByRole('button', { name: 'Importer' }));

    await waitFor(() => expect(calls).toEqual([{ route: 'booknode', body: '{"handle":"alice"}' }]));
    // The result is read from the job, once the poll sees it finish.
    expect(await screen.findByText('3 titre(s) importé(s) · 1 déjà présent(s).')).toBeInTheDocument();
  });

  /**
   * #644: an import that stopped part-way says so, beside what it did import, and the titles
   * that went to the wishlist are counted apart — they are not missing from the library.
   */
  test('says when a finished import is incomplete, and how many titles went to the wishlist', async () => {
    server.use(
      http.post('*/api/import/:source', () =>
        HttpResponse.json({ id: 'job-cut', status: 'RUNNING', total: 0, imported: 0, skipped: 0 })),
      http.get('*/api/import/jobs/:id', () =>
        HttpResponse.json({
          id: 'job-cut', status: 'DONE', total: 50, imported: 50, skipped: 0, wished: 7,
          warning: 'Booknode a cessé de répondre à la page 3 sur 102.',
        })),
    );
    renderWithProviders(<ImportSection />);

    await userEvent.type(screen.getByLabelText('Pseudo Booknode'), 'alice');
    await userEvent.click(screen.getByRole('button', { name: 'Importer' }));

    expect(await screen.findByText('Import incomplet')).toBeInTheDocument();
    expect(screen.getByText('Booknode a cessé de répondre à la page 3 sur 102.')).toBeInTheDocument();
    expect(screen.getByText('50 titre(s) importé(s) · 0 déjà présent(s).')).toBeInTheDocument();
    expect(screen.getByText('Dont 7 ajouté(s) à ta liste d’envies.')).toBeInTheDocument();
  });

  /** A job that ends in failure surfaces the reader-facing message the API put on it. */
  test('shows the message when an import fails', async () => {
    server.use(
      http.post('*/api/import/:source', () =>
        HttpResponse.json({ id: 'job-x', status: 'RUNNING', total: 0, imported: 0, skipped: 0 })),
      http.get('*/api/import/jobs/:id', () =>
        HttpResponse.json({ id: 'job-x', status: 'FAILED', total: 0, imported: 0, skipped: 0,
          error: 'Profil Booknode introuvable.' })),
    );
    renderWithProviders(<ImportSection />);

    await userEvent.type(screen.getByLabelText('Pseudo Booknode'), 'fantome');
    await userEvent.click(screen.getByRole('button', { name: 'Importer' }));

    expect(await screen.findByText('Profil Booknode introuvable.')).toBeInTheDocument();
  });

  /**
   * Babelio has no handle path at all — its library is shown to its signed-in owner only — so
   * it leads to the collector that reads it from the reader's own browser.
   */
  test('opens the Babelio library from a button, then says to tap the bookmark', async () => {
    const calls = captureImports();
    renderWithProviders(<ImportSection />);

    await userEvent.click(screen.getByRole('button', { name: 'Babelio' }));

    // #799: the screen opens the source page itself; the bookmark does the rest there.
    const open = screen.getByRole('link', { name: 'Ouvrir Babelio' });
    expect(open).toHaveAttribute('href', 'https://www.babelio.com/mabibliotheque.php');
    expect(open).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/touche ton favori « Pagivore »/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Pseudo Babelio')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importer' })).not.toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  test('says how to bring the Booknode reading months in', () => {
    renderWithProviders(<ImportSection />);

    expect(screen.getByText(/historique de lecture/)).toBeInTheDocument();
  });

  test('offers the collector as a bookmark to drag', async () => {
    renderWithProviders(<ImportSection />);

    // The collector loads with the screen, on demand: the link gets its address once it has.
    const link = screen.getByText('Pagivore : collecter').closest('a');
    await waitFor(() => expect(link?.getAttribute('href')?.split(':', 1)[0]).toBe('javascript'));
  });

  /** #507: one bookmark for every site, shown once — never one per source to pick wrongly. */
  test('offers a single collector bookmark, whatever the source', async () => {
    renderWithProviders(<ImportSection />);

    for (const source of ['Booknode', 'Babelio', 'Mangacollec']) {
      await userEvent.click(screen.getByRole('button', { name: source }));
      expect(screen.getAllByText('Pagivore : collecter')).toHaveLength(1);
    }
    expect(screen.getByText('Installer le favori Pagivore (une fois)')).toBeInTheDocument();
  });

  test('imports a file from an older bookmark, and says to replace it', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);
    const old = { format: 'librarius-collect', version: 1, source: 'babelio', collectedAt: '2026-11-01T10:00:00Z', pages: ['<li class="lib-book"></li>'] };

    await userEvent.upload(fileInputOf(container),
      new File([JSON.stringify(old)], 'librarius-babelio.json', { type: 'application/json' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(await screen.findByText(/ancien favori/)).toBeInTheDocument();
  });

  test('says nothing of the bookmark for a file from the current one', async () => {
    captureImports();
    const { container } = renderWithProviders(<ImportSection />);
    const current = { format: 'librarius-collect', version: 2, source: 'babelio', collectedAt: '2026-11-16T10:00:00Z', pages: ['<li class="lib-book"></li>'] };

    await userEvent.upload(fileInputOf(container),
      new File([JSON.stringify(current)], 'librarius-babelio.json', { type: 'application/json' }));

    await screen.findByText('3 titre(s) importé(s) · 1 déjà présent(s).');
    expect(screen.queryByText(/ancien favori/)).not.toBeInTheDocument();
  });

  test('imports the file the collector saved, for the source it was collected on', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);
    const collected = {
      format: 'librarius-collect',
      version: 1,
      source: 'babelio',
      collectedAt: '2026-11-09T10:00:00Z',
      pages: ['<table><tr><td><a href="/livres/X/1">Dune</a></td></tr></table>'],
    };

    await userEvent.upload(
      fileInputOf(container),
      new File([JSON.stringify(collected)], 'librarius-babelio.json', { type: 'application/json' }),
    );

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0].route).toBe('collected');
    expect(JSON.parse(calls[0].body)).toEqual({ source: 'babelio', pages: collected.pages });
    expect(await screen.findByText('3 titre(s) importé(s) · 1 déjà présent(s).')).toBeInTheDocument();
  });

  test('imports library pages saved from the browser, several at once', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);

    await userEvent.upload(fileInputOf(container), [
      new File(['<div class="book-item">Dune</div>'], 'page1.html', { type: 'text/html' }),
      new File(['<div class="book-item">Fondation</div>'], 'page2.html', { type: 'text/html' }),
    ]);

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(JSON.parse(calls[0].body)).toEqual({
      source: 'booknode',
      pages: ['<div class="book-item">Dune</div>', '<div class="book-item">Fondation</div>'],
    });
  });

  test('refuses a JSON file the collector did not produce', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);

    await userEvent.upload(
      fileInputOf(container),
      new File(['{"books":[]}'], 'other.json', { type: 'application/json' }),
    );

    expect(await screen.findByText("Ce fichier n'a pas été produit par la collecte Pagivore.")).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  test('imports the CSV file picked from the Babelio panel', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);

    await userEvent.click(screen.getByRole('button', { name: 'Babelio' }));
    await userEvent.upload(
      fileInputOf(container),
      new File(['Titre;Auteur\nDune;Herbert\n'], 'babelio.csv', { type: 'text/csv' }),
    );

    await waitFor(() =>
      expect(calls).toEqual([{ route: 'csv', body: 'Titre;Auteur\nDune;Herbert\n' }]));
    expect(await screen.findByText('2 titre(s) importé(s) · 0 déjà présent(s).')).toBeInTheDocument();
  });

  /** #503: no pseudo any more — Mangacollec imports through the collector, like Babelio. */
  test('offers no pseudo for Mangacollec, only the collector', async () => {
    renderWithProviders(<ImportSection />);

    await userEvent.click(screen.getByRole('button', { name: 'Mangacollec' }));

    expect(screen.queryByLabelText(/Pseudo/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ouvrir Mangacollec' })).toHaveAttribute(
      'href',
      'https://www.mangacollec.com/collection',
    );
  });

  test('sends a Mangacollec collection as the site wrote it, whatever the file is called', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);
    const collection = JSON.stringify({ editions: [], volumes: [], possessions: [], reads: [] });

    await userEvent.click(screen.getByRole('button', { name: 'Mangacollec' }));
    await userEvent.upload(fileInputOf(container), new File([collection], 'collection'));

    await waitFor(() => expect(calls).toEqual([{ route: 'collected', body: JSON.stringify({ source: 'mangacollec', pages: [collection] }) }]));
    expect(await screen.findByText('3 titre(s) importé(s) · 1 déjà présent(s).')).toBeInTheDocument();
  });

  test('brings the handle field back when Booknode is picked again', async () => {
    renderWithProviders(<ImportSection />);

    await userEvent.click(screen.getByRole('button', { name: 'Babelio' }));
    await userEvent.click(screen.getByRole('button', { name: 'Booknode' }));

    expect(screen.getByLabelText('Pseudo Booknode')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ouvrir/ })).not.toBeInTheDocument();
  });

  /** #799: opened by the bookmark's « Envoyer à Pagivore », the screen imports what it is sent. */
  describe('opened by the collector', () => {
    const file = {
      format: 'librarius-collect',
      version: 2,
      source: 'babelio',
      collectedAt: '2026-12-09T12:00:00.000Z',
      pages: ['<li class="lib-book">Dune</li>'],
    };
    let opener: { postMessage: ReturnType<typeof vi.fn> };

    beforeEach(() => {
      opener = { postMessage: vi.fn() };
      Object.defineProperty(window, 'opener', { value: opener, configurable: true, writable: true });
      window.history.pushState({}, '', '/settings/data?receive=1');
    });
    afterEach(() => {
      Object.defineProperty(window, 'opener', { value: null, configurable: true, writable: true });
      window.history.pushState({}, '', '/');
    });

    const send = (origin: string) =>
      window.dispatchEvent(
        new MessageEvent('message', { origin, data: { type: 'pagivore-collected', file }, source: opener as unknown as Window }),
      );

    test('imports the library the source tab sends, then tells it', async () => {
      const calls = captureImports();
      renderWithProviders(<ImportSection />);

      await waitFor(() => expect(opener.postMessage).toHaveBeenCalledWith({ type: 'pagivore-ready' }, '*'));
      send('https://www.babelio.com');

      await waitFor(() => expect(calls).toEqual([{ route: 'collected', body: JSON.stringify({ source: 'babelio', pages: file.pages }) }]));
      expect(await screen.findByText('3 titre(s) importé(s) · 1 déjà présent(s).')).toBeInTheDocument();
      expect(opener.postMessage).toHaveBeenCalledWith({ type: 'pagivore-received' }, 'https://www.babelio.com');
    });

    test('imports nothing another site sends', async () => {
      const calls = captureImports();
      renderWithProviders(<ImportSection />);

      await waitFor(() => expect(opener.postMessage).toHaveBeenCalled());
      send('https://evil.example');
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(calls).toEqual([]);
    });

    test('asks to sign in first, then to send again, when there is no session', () => {
      setAuthenticated(false);
      renderWithProviders(<ImportSection />);

      expect(screen.getByText(/touche à nouveau « Envoyer à Pagivore »/)).toBeInTheDocument();
      expect(opener.postMessage).not.toHaveBeenCalled();
    });
  });

  test('waits for no library when it was not opened by the collector', () => {
    const opener = { postMessage: vi.fn() };
    Object.defineProperty(window, 'opener', { value: opener, configurable: true, writable: true });
    renderWithProviders(<ImportSection />);

    expect(opener.postMessage).not.toHaveBeenCalled();
    Object.defineProperty(window, 'opener', { value: null, configurable: true, writable: true });
  });

  test('explains how to add the bookmark on an iPhone and on Android', () => {
    renderWithProviders(<ImportSection />);

    expect(screen.getByText(/iPhone/)).toBeInTheDocument();
    expect(screen.getByText(/Android/)).toBeInTheDocument();
  });

  test('offers to sign in rather than to import when there is no session', () => {
    setAuthenticated(false);
    renderWithProviders(<ImportSection />);

    expect(screen.getByText('Se connecter pour importer')).toBeInTheDocument();
    expect(screen.queryByLabelText('Pseudo Booknode')).not.toBeInTheDocument();
  });
});
