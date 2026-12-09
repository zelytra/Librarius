import { afterEach, describe, expect, test, vi } from 'vitest';
import { http, HttpResponse, server } from '../test/server';
import {
  getApiCatalogSearch,
  postApiImportCsv,
  postApiLibrary,
} from '../api/generated/librarius';
import { apiClient, ApiError } from './apiClient';
import { recentLog, resetDiagnostics } from './feedback/diagnostics';
import { resetSession, setAccessToken, setSessionHandlers } from './authToken';
import { ErrorResponse } from 'oidc-client-ts';

// The call goes through the generated function rather than straight to the mutator:
// since orval 8 the request body and the query string are built by the generated code,
// so a test that called `apiClient` directly would no longer cover how a payload is
// encoded — the very thing these two cases exist to lock down.
describe('apiClient', () => {
  test('encodes a JSON payload', async () => {
    let body: string | undefined;
    server.use(
      http.post('*/api/library', async ({ request }) => {
        body = await request.text();
        return HttpResponse.json({ id: 'item-1' }, { status: 201 });
      }),
    );

    await postApiLibrary({ book: { kind: 'BOOK', title: 'Dune' }, status: 'TO_READ' });

    expect(body).toBe('{"book":{"kind":"BOOK","title":"Dune"},"status":"TO_READ"}');
  });

  // A CSV is not JSON: encoding it as such turned the whole file into a single quoted
  // line with escaped newlines, and the import created one title named after the
  // entire file.
  test('sends a text/plain payload as it is', async () => {
    const csv = 'titre;auteur;statut\nDune;Frank Herbert;lu\n';
    let body: string | undefined;
    let contentType: string | null = null;
    server.use(
      http.post('*/api/import/csv', async ({ request }) => {
        body = await request.text();
        contentType = request.headers.get('content-type');
        return HttpResponse.json({ source: 'csv', imported: 1, skipped: 0, total: 1 });
      }),
    );

    await postApiImportCsv(csv);

    expect(body).toBe(csv);
    expect(contentType).toContain('text/plain');
  });

  // `RequestInit.headers` is legitimately a `Headers` instance or an array of pairs, and
  // an object spread drops both silently — which would have sent the Content-Type of the
  // CSV import into the void.
  test('keeps the headers the caller passed, whatever shape they came in', async () => {
    let contentType: string | null = null;
    server.use(
      http.post('*/api/import/csv', ({ request }) => {
        contentType = request.headers.get('content-type');
        return HttpResponse.json({ source: 'csv', imported: 0, skipped: 0, total: 0 });
      }),
    );

    await apiClient('/api/import/csv', {
      method: 'POST',
      headers: new Headers({ 'Content-Type': 'text/plain' }),
      body: 'a;b;c\n',
    });

    expect(contentType).toContain('text/plain');
  });

  // The query string used to be built here, by the mutator; since orval 8 the generated
  // code builds it. Both go through URLSearchParams, so a space still travels as `+` and
  // still arrives as a space — but that is the kind of equivalence that is worth asserting
  // rather than assuming: the same round trip caught out the API tests in #146, where
  // RestAssured re-encoded a hand-written query string and `Frank+Herbert` reached the
  // resource with a literal plus in it.
  test('a multi-word search criterion survives the query string', async () => {
    let received: Record<string, string> = {};
    server.use(
      http.get('*/api/catalog/search', ({ request }) => {
        received = Object.fromEntries(new URL(request.url).searchParams);
        return HttpResponse.json([]);
      }),
    );

    await getApiCatalogSearch({ q: 'dune', author: 'Frank Herbert', year: 1965, kind: ['BOOK'] });

    expect(received).toEqual({ q: 'dune', author: 'Frank Herbert', year: '1965', kind: 'BOOK' });
  });

  /**
   * #527: in the native container a relative URL is looked for among the packaged assets.
   * The module reads `VITE_API_BASE_URL` when it is first imported, hence the re-import.
   */
  test('sends the call to the configured API origin', async () => {
    vi.resetModules();
    vi.stubEnv('VITE_API_BASE_URL', 'https://librarius.zelytra.fr');
    let requested: string | undefined;
    server.use(
      http.get('*/api/me', ({ request }) => {
        requested = request.url;
        return HttpResponse.json({ id: 'u-1' });
      }),
    );

    const { getApiMe } = await import('../api/generated/librarius');
    await getApiMe();

    expect(requested).toBe('https://librarius.zelytra.fr/api/me');
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  test('raises the status of a failed call', async () => {
    server.use(http.get('*/api/stats', () => new HttpResponse(null, { status: 500 })));

    await expect(apiClient('/api/stats', { method: 'GET' })).rejects.toBeInstanceOf(ApiError);
  });

  /** #489: a failed call is written to the log a report carries. */
  test('notes a failed call in the recent log', async () => {
    resetDiagnostics();
    server.use(http.get('*/api/library/:id', () => new HttpResponse('boom', { status: 503 })));

    await expect(apiClient('/api/library/x', { method: 'GET' })).rejects.toBeInstanceOf(ApiError);
    expect(recentLog()).toContain('503 GET /api/library/x');
  });

  /**
   * #494: a session that cannot be renewed ends where the reader is. It used to throw them
   * onto the Keycloak page in the middle of a screen; now the local session is dropped and
   * the screen's own sign-in prompt takes over.
   */
  describe('when the session cannot be renewed', () => {
    afterEach(() => resetSession());

    test('ends the session in place rather than redirecting to sign-in', async () => {
      const endSession = vi.fn();
      setAccessToken('expired');
      setSessionHandlers({ renew: () => Promise.reject(new ErrorResponse({ error: 'invalid_grant' })), endSession });
      server.use(http.get('*/api/stats', () => new HttpResponse(null, { status: 401 })));

      await expect(apiClient('/api/stats', { method: 'GET' })).rejects.toBeInstanceOf(ApiError);

      expect(endSession).toHaveBeenCalledTimes(1);
    });

    /** #800: no network, or Keycloak restarting, is no reason to sign the reader out. */
    test('keeps the session when the renewal fails without a refusal', async () => {
      const endSession = vi.fn();
      setAccessToken('expired');
      setSessionHandlers({ renew: () => Promise.reject(new TypeError('Failed to fetch')), endSession });
      server.use(http.get('*/api/stats', () => new HttpResponse(null, { status: 401 })));

      await expect(apiClient('/api/stats', { method: 'GET' })).rejects.toBeInstanceOf(ApiError);

      expect(endSession).not.toHaveBeenCalled();
    });

    test('replays the call once the session is renewed, and keeps it', async () => {
      const endSession = vi.fn();
      setAccessToken('expired');
      setSessionHandlers({ renew: async () => setAccessToken('fresh'), endSession });
      server.use(
        http.get('*/api/stats', ({ request }) =>
          request.headers.get('authorization') === 'Bearer fresh'
            ? HttpResponse.json({ ok: true })
            : new HttpResponse(null, { status: 401 }),
        ),
      );

      await expect(apiClient('/api/stats', { method: 'GET' })).resolves.toEqual({ ok: true });
      expect(endSession).not.toHaveBeenCalled();
    });
  });
});
