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
   * Babelio has no handle path — its library is shown to its signed-in owner only — but it
   * exports it (#836): the screen leads to that file, which no bookmark is needed for.
   */
  test('leads to the export Babelio itself offers', async () => {
    const calls = captureImports();
    renderWithProviders(<ImportSection />);

    await userEvent.click(screen.getByRole('button', { name: 'Babelio' }));

    const open = screen.getByRole('link', { name: 'Ouvrir Babelio' });
    expect(open).toHaveAttribute('href', 'https://www.babelio.com/mabibliotheque.php');
    expect(open).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/« Exporter ma bibliothèque »/)).toBeInTheDocument();
    expect(screen.getByText(/« Exporter ma wishlist »/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Choisir les fichiers Babelio' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Pseudo Babelio')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Importer' })).not.toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  test('imports the library and wishlist exports together, as one list', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);
    await userEvent.click(screen.getByRole('button', { name: 'Babelio' }));

    await userEvent.upload(fileInputOf(container), [
      new File(['Titre;Statut\nDune;Lu\n'], 'Biblio_export1.csv', { type: 'text/csv' }),
      new File(['Titre;Statut\r\nFondation;Pense-bête\r\n'], 'Biblio_export2.csv', { type: 'text/csv' }),
    ]);

    await waitFor(() =>
      expect(calls).toEqual([{ route: 'csv', body: 'Titre;Statut\nDune;Lu\nFondation;Pense-bête\r\n' }]));
  });

  test('imports nothing from two CSV files that do not have the same columns', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);

    await userEvent.upload(fileInputOf(container), [
      new File(['Titre;Statut\nDune;Lu\n'], 'a.csv', { type: 'text/csv' }),
      new File(['Title,Author\nDune,Herbert\n'], 'b.csv', { type: 'text/csv' }),
    ]);

    expect(await screen.findByText(/Importe-les un par un/)).toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  /** A file a French site wrote in its own encoding keeps its accents. */
  test('reads a CSV that is not in UTF-8', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);
    const latin1 = Uint8Array.from('Titre;Statut\nL\u2019Étranger;Pense-bête\n'.replace('\u2019', "'"), (c) => c.charCodeAt(0));

    await userEvent.upload(fileInputOf(container), new File([latin1], 'Biblio_export.csv', { type: 'text/csv' }));

    await waitFor(() => expect(calls).toEqual([{ route: 'csv', body: "Titre;Statut\nL'Étranger;Pense-bête\n" }]));
  });

  /**
   * #839: Mangacollec has no export, so its import is a bookmark, explained step by step. The
   * other sources have a simpler way in and never speak of one (#836).
   */
  test('leads to the illustrated guide for Mangacollec, and to a bookmark for no other source', async () => {
    const { container } = renderWithProviders(<ImportSection />);
    for (const source of ['Booknode', 'Babelio']) {
      await userEvent.click(screen.getByRole('button', { name: source }));
      expect(container.textContent).not.toMatch(/favori/i);
    }

    await userEvent.click(screen.getByRole('button', { name: 'Mangacollec' }));

    expect(await screen.findByLabelText('Pseudo Mangacollec')).toBeInTheDocument();
    expect(screen.queryByLabelText('Pseudo Booknode')).not.toBeInTheDocument();
    // The server cannot read it from a pseudo: nothing here pretends to.
    expect(screen.queryByRole('button', { name: 'Importer' })).not.toBeInTheDocument();
  });

  /** #799, #839: opened by the bookmark's « Envoyer à Pagivore », the screen imports what it is sent. */
  describe('opened by the bookmark', () => {
    const file = {
      format: 'librarius-collect',
      version: 2,
      source: 'mangacollec',
      collectedAt: '2026-12-23T12:00:00.000Z',
      pages: ['{"editions":[],"volumes":[],"possessions":[]}'],
    };
    let opener: { postMessage: ReturnType<typeof vi.fn> } | null;
    const openedBy = (value: typeof opener) => {
      opener = value;
      Object.defineProperty(window, 'opener', { value, configurable: true, writable: true });
    };

    beforeEach(() => {
      openedBy({ postMessage: vi.fn() });
      window.history.pushState({}, '', '/settings/data?receive=1');
    });
    afterEach(() => {
      openedBy(null);
      window.history.pushState({}, '', '/');
    });

    const send = (origin: string) =>
      window.dispatchEvent(
        new MessageEvent('message', { origin, data: { type: 'pagivore-collected', file }, source: opener as unknown as Window }),
      );

    test('imports the collection the Mangacollec tab sends, then tells it', async () => {
      const calls = captureImports();
      renderWithProviders(<ImportSection />);

      await waitFor(() => expect(opener!.postMessage).toHaveBeenCalledWith({ type: 'pagivore-ready' }, '*'));
      send('https://www.mangacollec.com');

      await waitFor(() =>
        expect(calls).toEqual([{ route: 'collected', body: JSON.stringify({ source: 'mangacollec', pages: file.pages }) }]));
      expect(await screen.findByText('3 titre(s) importé(s) · 1 déjà présent(s).')).toBeInTheDocument();
      expect(opener!.postMessage).toHaveBeenCalledWith({ type: 'pagivore-received' }, 'https://www.mangacollec.com');
    });

    test('imports nothing another site sends', async () => {
      const calls = captureImports();
      renderWithProviders(<ImportSection />);

      await waitFor(() => expect(opener!.postMessage).toHaveBeenCalled());
      send('https://evil.example');
      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(calls).toEqual([]);
    });

    test('asks to sign in first, then to send again, when there is no session', () => {
      setAuthenticated(false);
      renderWithProviders(<ImportSection />);

      expect(screen.getByText(/touche à nouveau « Envoyer à Pagivore »/)).toBeInTheDocument();
      expect(opener!.postMessage).not.toHaveBeenCalled();
    });

    /** Android may open the installed app, which the Mangacollec tab cannot reach. */
    test('asks for the file when it has no link to the tab that sent it', () => {
      openedBy(null);
      renderWithProviders(<ImportSection />);

      expect(screen.getByText(/« Enregistrer le fichier »/)).toBeInTheDocument();
    });
  });

  test('waits for no collection when it was not opened by the bookmark', async () => {
    const opener = { postMessage: vi.fn() };
    Object.defineProperty(window, 'opener', { value: opener, configurable: true, writable: true });
    renderWithProviders(<ImportSection />);
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(opener.postMessage).not.toHaveBeenCalled();
    expect(screen.queryByText(/« Enregistrer le fichier »/)).not.toBeInTheDocument();
    Object.defineProperty(window, 'opener', { value: null, configurable: true, writable: true });
  });

  /** A file saved with an older bookmark keeps importing: its reader has no other copy of it. */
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

    expect(await screen.findByText("Pagivore ne reconnaît pas ce fichier.")).toBeInTheDocument();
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

  test('sends a Mangacollec collection as the site wrote it', async () => {
    const calls = captureImports();
    const { container } = renderWithProviders(<ImportSection />);
    const collection = JSON.stringify({ editions: [], volumes: [], possessions: [], reads: [] });

    await userEvent.upload(fileInputOf(container), new File([collection], 'collection.json'));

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

  test('offers to sign in rather than to import when there is no session', () => {
    setAuthenticated(false);
    renderWithProviders(<ImportSection />);

    expect(screen.getByText('Se connecter pour importer')).toBeInTheDocument();
    expect(screen.queryByLabelText('Pseudo Booknode')).not.toBeInTheDocument();
  });
});
