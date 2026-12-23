import { screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { bookmarkletHref, collectLibrary, COLLECTOR_VERSION, inAppCollectorScript, isCollectedFile, pagivoreSaver, postToApp, type CollectedFile, type CollectorEnv, type CollectorRequest } from './collector';

/** A Booknode library page: rows, and the pagination naming the last page. */
function booknodePage(titles: string[], last: number): string {
  const rows = titles.map((t) => `<div class="book-item"><span class="book-name">${t}</span></div>`).join('');
  const links = Array.from({ length: last }, (_, i) => `<a href="/profil/alice/biblio-table?page=${i + 1}">${i + 1}</a>`).join('');
  return `<html><body>${rows}<ul class="pagination">${links}</ul></body></html>`;
}

function response(html: string, contentType = 'text/html; charset=utf-8', bytes?: Uint8Array<ArrayBuffer>): Response {
  return new Response(bytes ?? new TextEncoder().encode(html), { status: 200, headers: { 'content-type': contentType } });
}

function env(overrides: Partial<CollectorEnv>): { env: CollectorEnv; saved: CollectedFile[]; alerts: string[] } {
  const saved: CollectedFile[] = [];
  const alerts: string[] = [];
  return {
    saved,
    alerts,
    env: {
      location: { hostname: 'booknode.com', pathname: '/profil/alice', href: 'https://booknode.com/profil/alice' },
      document,
      fetch: vi.fn(),
      alert: (m) => alerts.push(m),
      save: (f) => saved.push(f),
      pauseMs: 0,
      // jsdom loads no page into a frame: by default the history is refused, as a blocked frame would be.
      render: () => Promise.reject(new Error('no frame in tests')),
      ...overrides,
    },
  };
}

describe('collectLibrary', () => {
  test('walks every page of a Booknode library and keeps its rows', async () => {
    const fetch = vi.fn((url: string) =>
      Promise.resolve(response(url.endsWith('page=1') ? booknodePage(['Dune'], 2) : booknodePage(['Fondation'], 2))),
    );
    const { env: e, saved } = env({ fetch });

    await collectLibrary(e);

    expect(fetch).toHaveBeenCalledWith('https://booknode.com/profil/alice/biblio-table?page=1');
    expect(fetch).toHaveBeenCalledWith('https://booknode.com/profil/alice/biblio-table?page=2');
    expect(saved).toHaveLength(1);
    expect(saved[0].source).toBe('booknode');
    expect(saved[0].pages).toHaveLength(2);
    expect(saved[0].pages[0]).toContain('Dune');
    expect(saved[0].pages[1]).toContain('Fondation');
  });

  /**
   * #651: run on Booknode's reading history, the collector opens every year the way the reader
   * would — the site's script draws a year's months when its heading is clicked — and saves them.
   */
  test('opens every year of the Booknode reading history and keeps its months', async () => {
    const month = (label: string, title: string) =>
      `<div class="one_month"><h3>${label}</h3><div class="item"><div class="panel-heading"><a href="/x">${title}</a></div></div></div>`;
    document.body.innerHTML =
      '<div class="history_header"><h3 class="button_and_year"><button><i class="fa fa-chevron-circle-down"></i></button> 2026</h3></div>' +
      month('novembre 2026', 'Dune') +
      '<div class="history_header" id="y2019"><h3 class="button_and_year"><button id="open2019"><i class="fa fa-chevron-circle-right"></i></button> 2019</h3></div>';
    // The site's script: the months of 2019 arrive a moment after its heading is clicked.
    document.getElementById('open2019')!.addEventListener('click', () =>
      setTimeout(() => document.getElementById('y2019')!.insertAdjacentHTML('afterend', month('août 2019', 'Fondation')), 5));
    const fetch = vi.fn();
    const { env: e, saved } = env({
      fetch,
      location: { hostname: 'booknode.com', pathname: '/profil/alice/historique', href: 'https://booknode.com/profil/alice/historique' },
    });

    await collectLibrary(e);

    expect(fetch).not.toHaveBeenCalled();
    expect(saved).toHaveLength(1);
    expect(saved[0].source).toBe('booknode');
    expect(saved[0].pages.join('')).toContain('novembre 2026');
    expect(saved[0].pages.join('')).toContain('Fondation');
    document.body.innerHTML = '';
  });

  /** A Booknode history page the way its script behaves: a closed year draws its months when clicked. */
  function historyPage(): Document {
    const page = document.implementation.createHTMLDocument('Historique');
    page.body.innerHTML =
      '<div class="history_header"><h3 class="button_and_year"><button><i class="fa fa-chevron-circle-down"></i></button> 2026</h3></div>' +
      '<div class="one_month"><h3>novembre 2026</h3><div class="item"><div class="panel-heading"><a href="/x">Dune</a></div></div></div>' +
      '<div class="history_header" id="y2019"><h3 class="button_and_year"><button id="open2019"><i class="fa fa-chevron-circle-right"></i></button> 2019</h3></div>';
    page.getElementById('open2019')!.addEventListener('click', () =>
      setTimeout(() => page.getElementById('y2019')!.insertAdjacentHTML('afterend',
        '<div class="one_month"><h3>août 2019</h3><div class="item"><div class="panel-heading"><a href="/y">Fondation</a></div></div></div>'), 5));
    return page;
  }

  /** The owner's request (#651): one click brings the library and its reading months in together. */
  test('collects the reading history with the Booknode library, in the same file', async () => {
    const fetch = vi.fn(() => Promise.resolve(response(booknodePage(['Dune'], 1))));
    const render = vi.fn(() => Promise.resolve(historyPage()));
    const { env: e, saved } = env({ fetch, render });

    await collectLibrary(e);

    expect(render).toHaveBeenCalledWith('https://booknode.com/profil/alice/historique');
    expect(saved).toHaveLength(1);
    expect(saved[0].pages[0]).toContain('Dune');
    const history = saved[0].pages.slice(1).join('');
    expect(history).toContain('novembre 2026');
    expect(history).toContain('Fondation');
  });

  test('keeps the library when the history cannot be opened, and says how to add it', async () => {
    const fetch = vi.fn(() => Promise.resolve(response(booknodePage(['Dune'], 1))));
    const render = vi.fn(() => Promise.reject(new Error('refused')));
    const { env: e, saved } = env({ fetch, render });

    await collectLibrary(e);

    expect(saved).toHaveLength(1);
    expect(saved[0].pages).toHaveLength(1);
    expect(document.body.textContent).toContain('historique');
  });

  test('reads a Babelio page in the charset it declares, rows wrapped as a table', async () => {
    // "Mes livres" with an accented title, served in ISO-8859-1 as Babelio does.
    const html =
      '<html><body><table><tr><td><a href="/livres/X-Ete/1">Été</a></td>' +
      '<td><a href="/auteur/Y/2">Auteur</a></td><td>Lu</td></tr></table></body></html>';
    const latin1 = Uint8Array.from(html, (c) => c.charCodeAt(0));
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch: vi.fn(() => Promise.resolve(response('', 'text/html; charset=ISO-8859-1', latin1))),
    });

    await collectLibrary(e);

    expect(saved[0].source).toBe('babelio');
    expect(saved[0].pages[0]).toContain('Été');
    expect(saved[0].pages[0]).toMatch(/^<table><tbody><tr>/);
  });

  test("keeps Babelio's list items and leaves its menus' promoted books out", async () => {
    const html =
      '<html><body><nav><div class="megamenu-body"><a href="/livres/Promo/1" class="megamenu-hero">' +
      '<span>Accroche</span><span>Promo</span><span>Auteur promu</span></a></div></nav>' +
      '<ul><li class="lib-book" id="b1"><h3 class="lib-book-title"><a href="/livres/Mien/2">Mon livre</a></h3></li></ul>' +
      '</body></html>';
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch: vi.fn(() => Promise.resolve(response(html))),
    });

    await collectLibrary(e);

    expect(saved[0].pages[0]).toContain('Mon livre');
    expect(saved[0].pages[0]).not.toContain('Promo');
  });

  test('follows the numbered page links of the page the reader is on', async () => {
    const page = (n: number) =>
      `<html><body><table><tr><td><a href="/livres/T${n}/${n}">Titre ${n}</a></td></tr></table>` +
      '<a href="/mabibliotheque.php?pageN=2">2</a><a href="/mabibliotheque.php?pageN=3">3</a></body></html>';
    const fetch = vi.fn((url: string) => Promise.resolve(response(page(Number(/pageN=(\d)/.exec(url)?.[1] ?? 1)))));
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch,
    });

    await collectLibrary(e);

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(saved[0].pages.map((p) => /Titre \d/.exec(p)?.[0])).toEqual(['Titre 1', 'Titre 2', 'Titre 3']);
  });

  /**
   * #477: Babelio files the wished books under their own « Pense-bête » filter, which the
   * list the reader stands on may leave out. The collector walks that filter too, its pages
   * included, so the wishes reach the import and the wishlist.
   */
  test('walks the « Pense-bête » filter of a Babelio library too', async () => {
    const library = (n: number) =>
      `<html><body><ul><li class="lib-book"><a href="/livres/L${n}/${n}">Lu ${n}</a></li></ul>` +
      '<a href="/mabibliotheque.php?statut=pense">Pense-bête (2)</a></body></html>';
    const wishes = (n: number) =>
      `<html><body><ul><li class="lib-book"><a href="/livres/W${n}/${n}">Voulu ${n}</a>` +
      '<span class="lib-status">Pense-bête</span></li></ul>' +
      '<a href="/mabibliotheque.php?statut=pense&pageN=2">2</a></body></html>';
    const fetch = vi.fn((url: string) => {
      const n = Number(/pageN=(\d)/.exec(url)?.[1] ?? 1);
      return Promise.resolve(response(url.includes('statut=pense') ? wishes(n) : library(n)));
    });
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch,
    });

    await collectLibrary(e);

    const titles = saved[0].pages.map((p) => /(Lu|Voulu) \d/.exec(p)?.[0]);
    expect(titles).toEqual(['Lu 1', 'Voulu 1', 'Voulu 2']);
  });

  /**
   * #502, measured on the owner's real file: a link whose text merely contained « pense »
   * led to a readers' selection, and its hundred books were imported as the reader's own.
   */
  test('follows only the wish filter of the library page, never another page that says « pense »', async () => {
    const library =
      '<html><body><ul><li class="lib-book"><a href="/livres/L1/1">Lu 1</a></li></ul>' +
      '<a href="/selection/top">Qu\u2019en pensez-vous ?</a>' +
      '<button hx-get="/mabibliotheque.php?s1=3">Pense-bêtes</button></body></html>';
    const wishes = '<html><body><ul><li class="lib-book"><a href="/livres/W1/2">Voulu 1</a></li></ul></body></html>';
    const selection = '<html><body><ul><li class="list-item"><a href="/livres/P/9">Promu</a></li></ul></body></html>';
    const fetch = vi.fn((url: string) =>
      Promise.resolve(response(url.includes('selection') ? selection : url.includes('s1=3') ? wishes : library)),
    );
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch,
    });

    await collectLibrary(e);

    expect(fetch.mock.calls.map(([url]) => url).some((url) => url.includes('selection'))).toBe(false);
    const text = saved[0].pages.join(' ');
    expect(text).toContain('Voulu 1');
    expect(text).not.toContain('Promu');
  });

  /** #506: Babelio's live filters, as the owner's file recorded them — the wishes are « Wishlist ». */
  test('walks the « Wishlist » filter of the live library page', async () => {
    const filters =
      '<a href="/mabibliotheque.php?s1=0">En cours 1</a><a href="/mabibliotheque.php?s1=1">Lus 113</a>' +
      '<a href="/mabibliotheque.php?s1=2">À lire 15</a><a href="/mabibliotheque.php?s1=3">Wishlist 5</a>' +
      '<a href="/mabibliotheque.php?s1=4">Abandonnés 4</a>';
    const library = `<html><body><ul><li class="lib-book"><a href="/livres/L1/1">Lu 1</a></li></ul>${filters}</body></html>`;
    const wishes =
      '<html><body><ul><li class="lib-book"><a href="/livres/W1/2">Voulu 1</a>' +
      '<span class="lib-status lib-status--3">Wishlist</span></li></ul></body></html>';
    const fetch = vi.fn((url: string) => Promise.resolve(response(url.endsWith('s1=3') ? wishes : library)));
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch,
    });

    await collectLibrary(e);

    expect(fetch.mock.calls.map(([url]) => url)).toContain('https://www.babelio.com/mabibliotheque.php?s1=3');
    // Only the wish filter: the other statuses are already in the default view.
    expect(fetch.mock.calls.map(([url]) => url)).not.toContain('https://www.babelio.com/mabibliotheque.php?s1=1');
    expect(saved[0].pages.join(' ')).toContain('Voulu 1');
  });

  test('keeps nothing from a page that is not the library list once the library has one', async () => {
    const library =
      '<html><body><ul><li class="lib-book"><a href="/livres/L1/1">Lu 1</a></li></ul>' +
      '<a href="/mabibliotheque.php?statut=pense">Pense-bête</a></body></html>';
    const notTheList = '<html><body><aside><a href="/livres/P/9">Suggestion</a></aside></body></html>';
    const fetch = vi.fn((url: string) => Promise.resolve(response(url.includes('statut') ? notTheList : library)));
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch,
    });

    await collectLibrary(e);

    expect(saved[0].pages.join(' ')).not.toContain('Suggestion');
  });

  /** So that a file the owner sends says what the live filters are called and where they go. */
  test('records the filters the library page offers', async () => {
    const library =
      '<html><body><ul><li class="lib-book"><a href="/livres/L1/1">Lu 1</a></li></ul>' +
      '<a href="/mabibliotheque.php?s1=1">Lus</a><a hx-get="/mabibliotheque.php?s1=2">À lire</a>' +
      '<a href="/auteur/X/1">Un auteur</a></body></html>';
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch: vi.fn(() => Promise.resolve(response(library))),
    });

    await collectLibrary(e);

    expect(saved[0].filters).toEqual([
      { text: 'Lus', url: 'https://www.babelio.com/mabibliotheque.php?s1=1' },
      { text: 'À lire', url: 'https://www.babelio.com/mabibliotheque.php?s1=2' },
    ]);
  });

  /** #507: the serialized bookmark writes the version the import compares against. */
  test('stamps its files with the current collector version', async () => {
    const { env: e, saved } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch: vi.fn(() => Promise.resolve(response('<html><body><ul><li class="lib-book"><a href="/livres/L/1">L</a></li></ul></body></html>'))),
    });

    await collectLibrary(e);

    expect(saved[0].version).toBe(COLLECTOR_VERSION);
  });

  test('says where to go when run anywhere else', async () => {
    const { env: e, saved, alerts } = env({
      location: { hostname: 'example.org', pathname: '/', href: 'https://example.org/' },
    });

    await collectLibrary(e);

    expect(saved).toHaveLength(0);
    expect(alerts[0]).toContain('Booknode, Babelio ou Mangacollec');
  });

  test('saves nothing for a Babelio page holding no book, signed out for instance', async () => {
    const { env: e, saved, alerts } = env({
      location: { hostname: 'www.babelio.com', pathname: '/mabibliotheque.php', href: 'https://www.babelio.com/mabibliotheque.php' },
      fetch: vi.fn(() => Promise.resolve(response('<html><body><form>Connexion</form></body></html>'))),
    });

    await collectLibrary(e);

    expect(saved).toHaveLength(0);
    expect(alerts[0]).toContain('Mes livres');
  });
});

describe('collectLibrary on Mangacollec', () => {
  /**
   * #839: signed out, a member's public page is drawn from answers the site keeps on the page.
   * The collection is one of them, whole: it is read there, with no token and no request.
   */
  test("reads the public page's own copy of the collection, without a single request", async () => {
    const collection = { editions: [], volumes: [{ id: 'v1' }], possessions: [{ volume_id: 'v1' }], reads: [] };
    const fetch = vi.fn();
    const { env: e, saved, alerts } = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/user/alice/collection', href: 'https://www.mangacollec.com/user/alice/collection' },
      fetch,
      storage: [],
      global: { fetch: vi.fn(), APP$BOOT: { responses: Promise.resolve([{ username: 'alice' }, collection, { publishers: [] }]) } } as unknown as typeof globalThis,
    });

    await collectLibrary(e);

    expect(saved).toEqual([expect.objectContaining({ source: 'mangacollec', pages: [JSON.stringify(collection)] })]);
    expect(fetch).not.toHaveBeenCalled();
    expect(alerts).toEqual([]);
  });

  test.each([
    ['holds no collection', () => Promise.resolve([{ username: 'alice' }, null])],
    ['failed to load', () => Promise.reject(new Error('404'))],
  ])('goes on to the other ways when what the page keeps %s', async (_, responses) => {
    const { env: e, saved, alerts } = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/user/alice/collection', href: 'https://www.mangacollec.com/user/alice/collection' },
      fetch: vi.fn(() => Promise.resolve(new Response('', { status: 401 }))),
      storage: [],
      global: { fetch: vi.fn(), APP$BOOT: { responses: responses() } } as unknown as typeof globalThis,
    });

    await collectLibrary(e);

    expect(saved).toEqual([]);
    // Says what the reader can do next, in words that hold for the bookmark and for the app.
    expect(alerts[0]).toContain('mangacollec.com/user/ton-pseudo/collection');
  });

  /** #456: on Mangacollec, the session in the page's storage reads the reader's collection. */
  test("reads a Mangacollec collection with the session the site keeps, and saves it as is", async () => {
    // A stand-in session, deliberately without entropy: a random-looking literal would read
    // as a leaked key to the secret scanner.
    const session = 'x'.repeat(24);
    const store = new Map([['persist:auth', JSON.stringify({ auth: JSON.stringify({ access_token: session }) })]]);
    const storage = {
      length: store.size,
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
    } as unknown as Storage;
    const collection = '{"editions":[],"volumes":[],"possessions":[]}';
    const fetch = vi.fn((_url: string, init?: CollectorRequest) =>
      Promise.resolve(init?.headers?.Authorization === `Bearer ${session}`
        ? response(collection, 'application/json')
        : new Response('', { status: 401 })));
    const { env: e, saved } = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/collection', href: 'https://www.mangacollec.com/collection' },
      fetch,
      storage: [storage],
      global: { fetch: vi.fn() } as unknown as typeof globalThis,
    });

    await collectLibrary(e);

    expect(fetch).toHaveBeenCalledWith('https://api.mangacollec.com/v2/users/me/collection',
      { headers: { Accept: 'application/json', Authorization: `Bearer ${session}` } });
    expect(saved).toEqual([expect.objectContaining({ source: 'mangacollec', pages: [collection] })]);
  });

  /**
   * #748: the site keeps no usable token anywhere the collector can read: its session is an
   * HttpOnly cookie, traded for a short-lived token at `/session/refresh`. The collector asks for
   * one the way the site does — its lock, its client headers — and reads the collection with it.
   */
  test("reads the collection with a fresh token from the site's own session refresh", async () => {
    const collection = '{"editions":[],"volumes":[],"possessions":[]}';
    const client = { Accept: 'application/json', 'X-App-Version': '2.22.3', 'X-App-Build-Number': '133', 'X-System-Name': 'Web', 'X-System-Version': '1.0.0' };
    const locks: string[] = [];
    const site = {
      fetch: vi.fn(),
      APP$CONST: { origin: 'https://api.mangacollec.com', appVersion: '2.22.3', appBuilderNumber: '133', systemName: 'Web', systemVersion: '1.0.0' },
      navigator: { locks: { request: (name: string, run: () => Promise<unknown>) => (locks.push(name), run()) } },
    } as unknown as typeof globalThis;
    const fetch = vi.fn((url: string, init?: CollectorRequest) =>
      Promise.resolve(
        url === 'https://api.mangacollec.com/session/refresh'
          && init?.method === 'POST' && init.credentials === 'include' && init.body === '{"client":"web"}'
          && init.headers?.['X-App-Version'] === '2.22.3' && init.headers['Content-Type'] === 'application/json'
          ? response('{"access_token":"fresh","token_type":"Bearer","expires_in":7200}', 'application/json')
          : init?.headers?.Authorization === 'Bearer fresh' && init.headers['X-App-Version'] === '2.22.3'
            ? response(collection, 'application/json')
            : new Response('', { status: 401 })));
    const { env: e, saved } = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/collection', href: 'https://www.mangacollec.com/collection' },
      fetch,
      storage: [],
      global: site,
    });

    await collectLibrary(e);

    expect(saved).toEqual([expect.objectContaining({ source: 'mangacollec', pages: [collection] })]);
    expect(fetch).toHaveBeenCalledWith('https://api.mangacollec.com/v2/users/me/collection',
      { headers: { ...client, Authorization: 'Bearer fresh' } });
    // The site's own lock: a refresh of ours never races one of the site's.
    expect(locks).toEqual(['mangacollec-session-refresh']);
  });

  /**
   * #748: the collection endpoint answers `Access-Control-Allow-Origin: *`, so a request carrying
   * the cookies is always blocked by the browser: the collector never sends one there.
   */
  test('never sends the cookies to the collection endpoint, which the browser would block', async () => {
    const fetch = vi.fn<(url: string, init?: CollectorRequest) => Promise<Response>>(() =>
      Promise.resolve(new Response('', { status: 401 })));
    const { env: e, saved, alerts } = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/collection', href: 'https://www.mangacollec.com/collection' },
      fetch,
      storage: [],
      global: { fetch: vi.fn() } as unknown as typeof globalThis,
    });

    await collectLibrary(e);

    const reads = fetch.mock.calls.filter(([url]) => url.includes('/users/me/collection'));
    expect(reads.every(([, init]) => init?.credentials !== 'include')).toBe(true);
    expect(saved).toHaveLength(0);
    expect(alerts[0]).toContain('session renouvelée : 401');
  });

  /**
   * #503: wherever the site keeps its session, it sends it to its own API. The collector
   * listens to the site's requests — `fetch` and `XMLHttpRequest` alike — and reads the
   * collection with the header the site itself used. Nothing heard yet on the first click: it
   * asks the reader to open their collection, and the second click reads it.
   */
  test("reads the collection with the header the site's own requests carry", async () => {
    const collection = '{"editions":[],"volumes":[],"possessions":[]}';
    const opened: string[] = [];
    class FakeXhr {
      open(_method: string, url: string) {
        opened.push(url);
      }
      readonly headers: [string, string][] = [];
      setRequestHeader(name: string, value: string) {
        this.headers.push([name, value]);
      }
    }
    const site = { fetch: vi.fn(() => Promise.resolve(new Response('{}'))), XMLHttpRequest: FakeXhr } as unknown as typeof globalThis;
    const fetch = vi.fn((_url: string, init?: CollectorRequest) =>
      Promise.resolve(init?.headers?.Authorization === 'Bearer from-the-site'
        ? response(collection, 'application/json')
        : new Response('', { status: 401 })));
    const first = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/', href: 'https://www.mangacollec.com/' },
      fetch,
      storage: [],
      global: site,
    });

    await collectLibrary(first.env);
    expect(first.saved).toHaveLength(0);
    expect(first.alerts[0]).toContain('touche à nouveau');

    // The site, going on with its life: an axios-style request, then a fetch.
    const xhr = new (site.XMLHttpRequest as unknown as typeof FakeXhr)();
    xhr.open('GET', 'https://api.mangacollec.com/v2/users/me');
    xhr.setRequestHeader('Authorization', 'Bearer from-the-site');

    const second = env({
      location: first.env.location,
      fetch,
      storage: [],
      global: site,
    });
    await collectLibrary(second.env);

    expect(opened).toEqual(['https://api.mangacollec.com/v2/users/me']);
    expect(second.saved).toEqual([expect.objectContaining({ source: 'mangacollec', pages: [collection] })]);
  });

  test("hears the header on the site's fetch calls too", async () => {
    const collection = '{"editions":[],"volumes":[],"reads":[]}';
    const site = { fetch: vi.fn(() => Promise.resolve(new Response('{}'))) } as unknown as typeof globalThis;
    const fetch = vi.fn((_url: string, init?: CollectorRequest) =>
      Promise.resolve(init?.headers?.authorization === 'Bearer via-fetch'
        ? response(collection, 'application/json')
        : new Response('', { status: 401 })));
    const run = () => {
      const { env: e, saved } = env({
        location: { hostname: 'www.mangacollec.com', pathname: '/', href: 'https://www.mangacollec.com/' },
        fetch,
        storage: [],
        global: site,
      });
      return collectLibrary(e).then(() => saved);
    };

    await run();
    await site.fetch('https://api.mangacollec.com/v2/users/me/collection', { headers: { authorization: 'Bearer via-fetch' } });

    expect(await run()).toEqual([expect.objectContaining({ pages: [collection] })]);
  });

  /**
   * #714: the site's API refuses a request that lacks its client headers (`X-App-Version`,
   * `X-System-Name`…) with a 403, so the collector replays every header the site sent.
   */
  test("replays every header of the site's API request, not only the session", async () => {
    const collection = '{"editions":[],"volumes":[],"possessions":[]}';
    const site = { fetch: vi.fn(() => Promise.resolve(new Response('{}'))) } as unknown as typeof globalThis;
    const fetch = vi.fn((_url: string, init?: CollectorRequest) =>
      Promise.resolve(init?.headers?.authorization === 'Bearer s' && init.headers['x-app-version'] === '2.22.3'
        ? response(collection, 'application/json')
        : new Response('Forbidden', { status: 403 })));
    const run = () => {
      const { env: e, saved } = env({
        location: { hostname: 'www.mangacollec.com', pathname: '/', href: 'https://www.mangacollec.com/' },
        fetch,
        storage: [],
        global: site,
      });
      return collectLibrary(e).then(() => saved);
    };

    await run();
    await site.fetch('https://api.mangacollec.com/v1/users/me', {
      headers: { Authorization: 'Bearer s', 'X-App-Version': '2.22.3', 'X-System-Name': 'Web' },
    });

    expect(await run()).toEqual([expect.objectContaining({ pages: [collection] })]);
  });

  /** #714: the collection the site itself fetched is kept as it came, with nothing replayed. */
  test('keeps the collection the site itself loaded', async () => {
    const collection = '{"editions":[],"volumes":[],"possessions":[]}';
    const site = {
      fetch: vi.fn((url: string) =>
        Promise.resolve(url.endsWith('/v2/users/me/collection') ? response(collection, 'application/json') : new Response('{}'))),
    } as unknown as typeof globalThis;
    const fetch = vi.fn(() => Promise.resolve(new Response('Forbidden', { status: 403 })));
    const run = () => {
      const { env: e, saved } = env({
        location: { hostname: 'www.mangacollec.com', pathname: '/', href: 'https://www.mangacollec.com/' },
        fetch,
        storage: [],
        global: site,
      });
      return collectLibrary(e).then(() => saved);
    };

    await run();
    const answer = await site.fetch('https://api.mangacollec.com/v2/users/me/collection');
    // The copy is read in the background, long before the reader's second tap.
    await new Promise((resolve) => setTimeout(resolve, 0));
    fetch.mockClear();

    expect(await run()).toEqual([expect.objectContaining({ source: 'mangacollec', pages: [collection] })]);
    expect(fetch).not.toHaveBeenCalled();
    // The site still reads its own answer: the collector only read a copy.
    expect(await answer.text()).toBe(collection);
  });

  /** Only the API's own host counts: a look-alike address must not lend its header (CodeQL). */
  test('ignores a header sent to a host that only contains the API name', async () => {
    const site = { fetch: vi.fn(() => Promise.resolve(new Response('{}'))) } as unknown as typeof globalThis;
    const fetch = vi.fn<(url: string, init?: CollectorRequest) => Promise<Response>>(() =>
      Promise.resolve(new Response('', { status: 401 })));
    const run = () =>
      collectLibrary(env({
        location: { hostname: 'www.mangacollec.com', pathname: '/', href: 'https://www.mangacollec.com/' },
        fetch,
        storage: [],
        global: site,
      }).env);

    await run();
    await site.fetch('https://api.mangacollec.com.evil.example/x', { headers: { authorization: 'Bearer stolen' } });
    await site.fetch('https://evil.example/?api.mangacollec.com', { headers: { authorization: 'Bearer stolen' } });
    fetch.mockClear();
    await run();

    expect(fetch.mock.calls.some(([, init]) => init?.headers?.authorization === 'Bearer stolen')).toBe(false);
  });

  /** An error page answered with 200 used to be saved, and the import then failed on it. */
  test('saves only a collection, and says which reads failed and how', async () => {
    const fetch = vi.fn((url: string) =>
      Promise.resolve(url.endsWith('/session/refresh') ? new Response('', { status: 403 }) : response('{"error":"expired"}', 'application/json')));
    const session = 'y'.repeat(24);
    const store = new Map([['token', session]]);
    const storage = {
      length: store.size,
      key: (i: number) => [...store.keys()][i] ?? null,
      getItem: (k: string) => store.get(k) ?? null,
    } as unknown as Storage;
    const { env: e, saved, alerts } = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/collection', href: 'https://www.mangacollec.com/collection' },
      fetch,
      storage: [storage],
      global: { fetch: vi.fn() } as unknown as typeof globalThis,
    });

    await collectLibrary(e);

    expect(saved).toHaveLength(0);
    expect(alerts[0]).toContain('pas une collection');
    expect(alerts[0]).toContain('403');
  });

  /** #503: the pseudo is gone — a collection is the reader's own, read with their session. */
  test("never reads another member's public profile", async () => {
    const fetch = vi.fn<(url: string) => Promise<Response>>(() => Promise.resolve(new Response('', { status: 401 })));
    const { env: e, saved } = env({
      location: { hostname: 'www.mangacollec.com', pathname: '/user/alice/collection', href: 'https://www.mangacollec.com/user/alice/collection' },
      fetch,
      storage: [],
      global: { fetch: vi.fn() } as unknown as typeof globalThis,
    });

    await collectLibrary(e);

    expect(fetch.mock.calls.map(([url]) => url)).not.toContain('https://api.mangacollec.com/v2/user/alice/collection');
    expect(saved).toHaveLength(0);
  });
});

describe('isCollectedFile', () => {
  test('recognises a collected file and nothing else', () => {
    expect(isCollectedFile({ format: 'librarius-collect', version: 1, source: 'babelio', pages: [] })).toBe(true);
    expect(isCollectedFile({ source: 'babelio', pages: [] })).toBe(false);
    expect(isCollectedFile(null)).toBe(false);
  });
});

/**
 * #570: in the mobile app the collector runs in a window the app owns, not from a bookmark. The
 * script injected there pins one button over the page; the collector it starts posts its file
 * to the app rather than downloading it.
 */
describe('the in-app collector', () => {
  afterEach(() => {
    const w = window as { mobileApp?: unknown; __librariusCollect?: MutationObserver };
    w.__librariusCollect?.disconnect();
    delete w.__librariusCollect;
    document.body.innerHTML = '';
    delete w.mobileApp;
  });

  test('pins a single import button over the page, however often it is injected', () => {
    const run = new Function(inAppCollectorScript());
    run();
    run();
    const buttons = screen.getAllByRole('button', { name: 'Importer dans Pagivore' });
    expect(buttons).toHaveLength(1);
  });

  /** #715: a page that rebuilds its body (Babelio's library) must not take the button away. */
  test('puts the button back when the page removes it', async () => {
    new Function(inAppCollectorScript())();
    document.body.innerHTML = '<main>Mes livres</main>';
    await waitFor(() => expect(screen.getByRole('button', { name: 'Importer dans Pagivore' })).toBeInTheDocument());
  });

  /** #716: out of the bars sites keep at the top and bottom of a phone screen. */
  test('sits on the right edge, clear of the bottom navigation', () => {
    new Function(inAppCollectorScript())();
    const style = screen.getByRole('button', { name: 'Importer dans Pagivore' }).getAttribute('style') ?? '';
    expect(style).toContain('right:');
    expect(style).toContain('top:50%');
    expect(style).not.toContain('bottom:');
  });

  /**
   * #714: a collection that ends without a file (Mangacollec's first tap, an error) must leave
   * the button there for another try — a single-page site never reloads to bring it back.
   */
  test('brings the button back when the collection ends without a file', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    new Function(inAppCollectorScript())();
    screen.getByRole('button', { name: 'Importer dans Pagivore' }).click();
    await waitFor(() => expect(alert).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByRole('button', { name: 'Importer dans Pagivore' })).toBeInTheDocument());
    alert.mockRestore();
  });

  test('starts the collector when the button is pressed', async () => {
    const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
    new Function(inAppCollectorScript())();
    screen.getByRole('button', { name: 'Importer dans Pagivore' }).click();
    // On a page that is none of the three sites, the collector says where to go.
    await waitFor(() => expect(alert).toHaveBeenCalledWith(expect.stringMatching(/Booknode, Babelio ou Mangacollec/)));
    alert.mockRestore();
  });

  /** #836: there is no bookmark any more — nothing the script says may send the reader to one. */
  test('never mentions a bookmark', () => {
    expect(inAppCollectorScript()).not.toMatch(/favori|Envoyer à Pagivore/);
  });

  test('posts the collected file to the app', () => {
    const postMessage = vi.fn();
    (window as { mobileApp?: unknown }).mobileApp = { postMessage };
    const file: CollectedFile = { format: 'librarius-collect', version: COLLECTOR_VERSION, source: 'babelio', collectedAt: '2026-11-21T10:00:00Z', pages: ['<ul></ul>'] };
    postToApp(file);
    expect(postMessage).toHaveBeenCalledWith({ detail: file });
  });
});

/** #839: the bookmark a reader runs on their Mangacollec page, in their own browser. */
describe('bookmarkletHref', () => {
  test('is the collector, self-contained, saving through the send button', () => {
    const href = bookmarkletHref();
    expect(href.split(':', 1)[0]).toBe('javascript');
    const code = decodeURIComponent(href.slice(href.indexOf(':') + 1));
    // It must parse on its own: a reference to this module would break once serialized.
    expect(() => new Function(code)).not.toThrow();
    expect(code).toContain('Envoyer à Pagivore');
    // Aimed at the Pagivore that built it, production or staging.
    expect(code).toContain(JSON.stringify(window.location.origin));
  });

  test('holds no line break: some browsers refuse such an address (#487)', () => {
    expect(decodeURIComponent(bookmarkletHref())).not.toMatch(/[\r\n]/);
  });
});

/** #799, #839: the bookmark hands the collection to the Pagivore tab it opens. */
describe('pagivoreSaver', () => {
  const origin = 'https://pagivore.fr';
  const file: CollectedFile = {
    format: 'librarius-collect',
    version: COLLECTOR_VERSION,
    source: 'mangacollec',
    collectedAt: '2026-12-23T12:00:00.000Z',
    pages: ['{"editions":[],"volumes":[],"possessions":[]}'],
  };

  /** The source site's tab: `open` gives the Pagivore tab, whose messages arrive on `win`. */
  function sourceTab(opened: { postMessage: ReturnType<typeof vi.fn> } | null) {
    const target = new EventTarget();
    const open = vi.fn(() => opened);
    const win = Object.assign(target, { open, document }) as unknown as Window;
    const answer = (from: string, data: unknown, source: unknown = opened) =>
      target.dispatchEvent(new MessageEvent('message', { origin: from, data, source: source as Window }));
    return { win, open, answer };
  }
  const send = () => screen.getByRole('button', { name: 'Envoyer à Pagivore' });
  const saveFile = () => screen.queryByRole('button', { name: 'Enregistrer le fichier' });

  let downloads: string[];
  beforeEach(() => {
    downloads = [];
    vi.useFakeTimers();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      downloads.push(this.download);
    });
    URL.createObjectURL = vi.fn(() => 'blob:collected');
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  test('opens Pagivore on the tap, sends the file once it is ready, then says so', () => {
    const pagivore = { postMessage: vi.fn() };
    const { win, open, answer } = sourceTab(pagivore);

    pagivoreSaver(origin, win)(file);
    expect(open).not.toHaveBeenCalled(); // Nothing opens before the reader's tap.

    send().click();
    expect(open).toHaveBeenCalledWith('https://pagivore.fr/settings/data?receive=1', 'pagivore-import');

    answer(origin, { type: 'pagivore-ready' });
    expect(pagivore.postMessage).toHaveBeenCalledWith({ type: 'pagivore-collected', file }, origin);

    answer(origin, { type: 'pagivore-received' });
    expect(screen.getByText(/Collection envoyée/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();

    // It arrived: the file is never offered on top.
    vi.advanceTimersByTime(60_000);
    expect(saveFile()).not.toBeInTheDocument();
  });

  test('sends nothing to a window that is not the Pagivore tab it opened', () => {
    const pagivore = { postMessage: vi.fn() };
    const { win, answer } = sourceTab(pagivore);

    pagivoreSaver(origin, win)(file);
    send().click();
    answer('https://evil.example', { type: 'pagivore-ready' });
    answer(origin, { type: 'pagivore-ready' }, { postMessage: vi.fn() });

    expect(pagivore.postMessage).not.toHaveBeenCalled();
  });

  /** Pagivore asked to sign in first: the reader comes back and sends again. */
  test('can be sent again, once', () => {
    const pagivore = { postMessage: vi.fn() };
    const { win, open, answer } = sourceTab(pagivore);

    pagivoreSaver(origin, win)(file);
    send().click();
    send().click();
    answer(origin, { type: 'pagivore-ready' });

    expect(open).toHaveBeenCalledTimes(2);
    expect(pagivore.postMessage).toHaveBeenCalledTimes(1);
  });

  /**
   * On Android, Pagivore's address may open the installed app, which has no link to this tab:
   * nobody answers. The reader is offered the file instead of waiting for nothing.
   */
  test('offers the file when Pagivore does not answer', () => {
    const { win } = sourceTab({ postMessage: vi.fn() });

    pagivoreSaver(origin, win)(file);
    send().click();
    expect(saveFile()).not.toBeInTheDocument();
    vi.advanceTimersByTime(8_000);

    saveFile()!.click();
    expect(downloads).toEqual(['librarius-mangacollec.json']);
  });

  test('offers the file at once when the browser refuses to open the tab', () => {
    const { win } = sourceTab(null);

    pagivoreSaver(origin, win)(file);
    send().click();

    saveFile()!.click();
    expect(downloads).toEqual(['librarius-mangacollec.json']);
  });

  test('draws one button however often the bookmark is run', () => {
    const { win } = sourceTab(null);

    pagivoreSaver(origin, win)(file);
    pagivoreSaver(origin, win)(file);

    expect(screen.getAllByRole('button', { name: 'Envoyer à Pagivore' })).toHaveLength(1);
  });
});
