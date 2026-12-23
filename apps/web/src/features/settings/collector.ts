/**
 * The library collector: a script run in the source site's page, by the reader. The mobile app
 * injects it in the window it opened there, on the reader's own open session (#570). On the web,
 * where no page may script another site, it is a bookmark, for Mangacollec only (#839): that site
 * has no export, and Babelio has one (#836).
 *
 * <p>It walks every page of the library the way the reader would by clicking "next", keeps the
 * rows of each page, and hands them over as one file.
 *
 * <p>{@link collectLibrary} is serialized with `Function.prototype.toString` into the injected
 * script, so it must stay self-contained: every helper is declared inside it, and it reads
 * nothing from this module. The `env` parameter only exists for the tests.
 */

/** What the collector saves, and what `POST /api/import/collected` takes (plus a format tag). */
export interface CollectedFile {
  format: 'librarius-collect';
  /** {@link COLLECTOR_VERSION}; files of the oldest bookmarks wrote 1. */
  version: number;
  source: 'booknode' | 'babelio' | 'mangacollec';
  collectedAt: string;
  pages: string[];
  /**
   * Babelio only: the filters its library page offers (label and address), kept so that a
   * file a reader sends says what the live site calls them (#502). Ignored by the import.
   */
  filters?: { text: string; url: string }[];
}

/** The part of `RequestInit` the collector uses. */
export interface CollectorRequest {
  method?: string;
  headers?: Record<string, string>;
  body?: string;
  credentials?: RequestCredentials;
}

/** The browser surface the collector touches, injectable for the tests. */
export interface CollectorEnv {
  location: { hostname: string; pathname: string; href: string };
  document: Document;
  /** Without a request, a page of the site, read with the reader's cookies. */
  fetch: (url: string, init?: CollectorRequest) => Promise<Response>;
  /** The page's own storage, where Mangacollec keeps the reader's session. */
  storage?: Storage[];
  alert: (message: string) => void;
  /** Saves the collected file; the bookmarklet downloads it. */
  save: (file: CollectedFile) => void;
  /** Pause between two pages, so a 100-page library is read at a reader's pace. */
  pauseMs?: number;
  /** The page's global object, whose requests the Mangacollec collector listens to (#503). */
  global?: typeof globalThis;
  /**
   * A page of the site, rendered with its own script — Booknode's reading history draws its
   * months client-side (#651). By default a hidden frame of the same site.
   */
  render?: (url: string) => Promise<Document>;
}

/**
 * The version written in a collected file (#507). The literal inside `collectLibrary` must match:
 * the function is serialized on its own.
 */
export const COLLECTOR_VERSION = 2;

/**
 * @param save replaces the download when the default environment is used: the in-app window
 *   (#570) posts the file to the app instead. Ignored with `env`, which carries its own.
 */
export async function collectLibrary(env?: CollectorEnv, save?: (file: CollectedFile) => void): Promise<void> {
  const e: CollectorEnv = env ?? {
    location: window.location,
    document: window.document,
    fetch: (url: string, init?: CollectorRequest) => window.fetch(url, init ?? { credentials: 'include' }),
    storage: [window.localStorage, window.sessionStorage],
    alert: (message: string) => window.alert(message),
    save: save ?? ((file: CollectedFile) => {
      const blob = new Blob([JSON.stringify(file)], { type: 'application/json' });
      const link = window.document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'librarius-' + file.source + '.json';
      window.document.body.appendChild(link);
      link.click();
      link.remove();
    }),
    pauseMs: 400,
    global: window,
  };

  /* The default renderer: the page in a frame of the same site, off screen, where its own */
  /* script runs as it would for the reader — then removed once its rows are read (#651). */
  let frame: HTMLIFrameElement | null = null;
  const render =
    e.render ??
    ((url: string) =>
      new Promise<Document>((resolve, reject) => {
        frame = e.document.createElement('iframe');
        frame.setAttribute('aria-hidden', 'true');
        frame.style.cssText = 'position:fixed;left:-10000px;top:0;width:1024px;height:768px;border:0;';
        const timer = setTimeout(() => reject(new Error('timeout')), 30000);
        frame.onload = () => {
          clearTimeout(timer);
          const doc = frame?.contentDocument;
          if (doc) resolve(doc);
          else reject(new Error('frame refused'));
        };
        frame.src = url;
        e.document.body.appendChild(frame);
      }));

  const host = e.location.hostname;
  const source = host.includes('babelio')
    ? 'babelio'
    : host.includes('booknode')
      ? 'booknode'
      : host.includes('mangacollec')
        ? 'mangacollec'
        : null;
  if (!source) {
    e.alert(
      'Pagivore : ouvre ta bibliothèque sur Booknode, Babelio ou Mangacollec (connecté à ton compte), puis recommence.',
    );
    return;
  }

  /** A status line pinned over the page, so a long collection shows it is working. */
  const banner = e.document.createElement('div');
  banner.setAttribute(
    'style',
    'position:fixed;z-index:2147483647;top:12px;right:12px;padding:10px 14px;border-radius:10px;' +
      'background:#332e26;color:#fff;font:600 14px sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.3)',
  );
  e.document.body.appendChild(banner);
  const say = (text: string) => {
    banner.textContent = 'Pagivore — ' + text;
  };

  /** A page of the site, decoded in the charset it declares (Babelio serves ISO-8859-1). */
  async function load(url: string): Promise<Document> {
    const response = await e.fetch(url);
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const bytes = await response.arrayBuffer();
    const declared = /charset=([\w-]+)/i.exec(response.headers.get('content-type') ?? '');
    const charset = declared ? declared[1] : e.document.characterSet || 'utf-8';
    let text: string;
    try {
      text = new TextDecoder(charset).decode(bytes);
    } catch {
      text = new TextDecoder('utf-8').decode(bytes);
    }
    return new DOMParser().parseFromString(text, 'text/html');
  }

  /** Whether the library is Babelio's current list (`li.lib-book`): then nothing else is read. */
  let libraryList = false;

  /** The rows describing one book each, as HTML the server parses. */
  function rowsOf(page: Document): string {
    if (source === 'booknode') {
      return Array.from(page.querySelectorAll('.book-item'))
        .map((row) => row.outerHTML)
        .join(' ');
    }
    /* Babelio's current list: one `li.lib-book` per title. Taken as is when the page has it. */
    const items = Array.from(page.querySelectorAll('li.lib-book'));
    if (items.length > 0) return items.map((item) => item.outerHTML).join(' ');
    /* A page without the list, in a library that has one, is not the library (#502). */
    if (libraryList) return '';
    const rows: Element[] = [];
    page.querySelectorAll('a[href*="/livres/"]').forEach((link) => {
      /* The site's menus, header and footer link to promoted books on every page, and its */
      /* selections list other people's books (`list-item`): not the reader's library. */
      if (link.closest('[class*="megamenu"], nav, header, footer, .list-item, [class*="selection"]')) return;
      const row = link.closest('tr') ?? link.closest('li') ?? link.parentElement;
      if (row && !rows.includes(row)) rows.push(row);
    });
    const tableRows = rows.filter((row) => row.tagName === 'TR').map((row) => row.outerHTML);
    const others = rows.filter((row) => row.tagName !== 'TR').map((row) => row.outerHTML);
    return (tableRows.length ? '<table><tbody>' + tableRows.join('') + '</tbody></table>' : '') + others.join(' ');
  }

  /**
   * The URLs of every page of the library, in order. Booknode's library is
   * `/profil/<pseudo>/biblio-table?page=N`; Babelio's is the page the reader is on, paged by a
   * numeric query parameter its "next" links carry — read off those links rather than assumed.
   */
  function pageUrls(first: Document, firstUrl: string): string[] {
    const base = new URL(firstUrl);
    let parameter: string | null = null;
    let last = 1;
    first.querySelectorAll('a[href]').forEach((link) => {
      let target: URL;
      try {
        target = new URL(link.getAttribute('href') ?? '', base);
      } catch {
        return;
      }
      if (target.pathname !== base.pathname) return;
      target.searchParams.forEach((value, key) => {
        if (/page/i.test(key) && /^\d+$/.test(value) && Number(value) >= last) {
          parameter = key;
          last = Number(value);
        }
      });
    });
    const urls = [firstUrl];
    if (parameter) {
      for (let n = 2; n <= Math.min(last, 1000); n++) {
        const next = new URL(firstUrl);
        next.searchParams.set(parameter, String(n));
        urls.push(next.toString());
      }
    }
    return urls;
  }

  /**
   * Mangacollec (#456, #503): the site loads the whole collection as one JSON document from
   * its API. Where it keeps its session has changed under us before, so the collector does not
   * depend on it: it listens to the site's own requests to its API — `fetch` and
   * `XMLHttpRequest`, the hook staying installed between two clicks. The collection the site
   * itself loads is kept as it came (#714); otherwise every header of the site's last signed
   * request is replayed — the API refuses one without its client headers (`X-App-Version`…).
   *
   * <p>The site keeps no lasting token where a script can read it (#748): its session is an
   * HttpOnly cookie it trades for a short-lived token at `/session/refresh`, under a lock its
   * tabs share. So the collector first asks for a fresh token the same way — that lock, the
   * client headers the site publishes in `APP$CONST`, the cookie — then falls back on the
   * header it heard and on tokens found in storage. The collection endpoint itself answers
   * `Access-Control-Allow-Origin: *`, so the cookie is never sent there: the browser would
   * block the request. A body is kept only if it is a collection; otherwise `notes` says what
   * each attempt answered, for the reader and for a report.
   */
  type HookedGlobal = typeof globalThis & {
    APP$CONST?: { appVersion?: string; appBuilderNumber?: string; systemName?: string; systemVersion?: string };
    __librariusHooked?: boolean;
    __librariusHeaders?: Record<string, string>;
    __librariusCollection?: string;
    APP$BOOT?: { responses?: Promise<unknown> };
  };
  const page = (e.global ?? window) as HookedGlobal;
  const notes: string[] = [];

  function listenToTheSite(): void {
    if (page.__librariusHooked) return;
    page.__librariusHooked = true;
    /* The API's own host, exactly: a look-alike address must never lend its headers. */
    const apiPath = (url: string): string | null => {
      try {
        const target = new URL(url, 'https://www.mangacollec.com/');
        return target.hostname === 'api.mangacollec.com' ? target.pathname : null;
      } catch {
        return null;
      }
    };
    const keep = (url: string, headers: Record<string, string>) => {
      const signed = Object.keys(headers).some((name) => /^authorization$/i.test(name) && headers[name]);
      if (signed && apiPath(url) !== null) page.__librariusHeaders = headers;
    };
    const siteFetch = page.fetch;
    if (typeof siteFetch === 'function') {
      page.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
        const answer = siteFetch.call(page, input, init);
        try {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          const sent: Record<string, string> = {};
          new Headers(init?.headers ?? (typeof input === 'object' && 'headers' in input ? input.headers : undefined))
            .forEach((value, name) => {
              sent[name] = value;
            });
          keep(url, sent);
          if (/\/users\/me\/collection$/.test(apiPath(url) ?? '')) {
            /* A copy: the site still reads its own answer. */
            void answer
              .then((reply) => (reply.ok ? reply.clone().text() : ''))
              .then((text) => {
                if (isCollection(text)) page.__librariusCollection = text;
              })
              .catch(() => {});
          }
        } catch {
          /* A request we cannot read is none of ours. */
        }
        return answer;
      }) as typeof fetch;
    }
    const xhr = page.XMLHttpRequest?.prototype as
      | (XMLHttpRequest & { __librariusUrl?: string; __librariusSent?: Record<string, string> })
      | undefined;
    if (xhr && typeof xhr.open === 'function' && typeof xhr.setRequestHeader === 'function') {
      const open = xhr.open;
      const setHeader = xhr.setRequestHeader;
      xhr.open = function (this: XMLHttpRequest & { __librariusUrl?: string; __librariusSent?: Record<string, string> }, ...args: unknown[]) {
        this.__librariusUrl = String(args[1]);
        this.__librariusSent = {};
        return (open as (...a: unknown[]) => void).apply(this, args);
      } as typeof xhr.open;
      xhr.setRequestHeader = function (
        this: XMLHttpRequest & { __librariusUrl?: string; __librariusSent?: Record<string, string> },
        name: string,
        value: string,
      ) {
        const sent = (this.__librariusSent ??= {});
        sent[name] = value;
        keep(this.__librariusUrl ?? '', sent);
        return setHeader.call(this, name, value);
      };
    }
  }

  function isCollection(text: string): boolean {
    try {
      const doc = JSON.parse(text) as Record<string, unknown>;
      return Array.isArray(doc.volumes) && Array.isArray(doc.editions)
        && (Array.isArray(doc.possessions) || Array.isArray(doc.reads));
    } catch {
      return false;
    }
  }

  /**
   * The copy a public page keeps of what it draws (#839). Signed out, `/user/<pseudo>/collection`
   * is drawn from answers the site loads ahead, the member's whole collection among them: reading
   * it there takes no token and sends no request. Signed in, the site keeps none.
   */
  async function shownOnThePage(): Promise<string | null> {
    try {
      const answers = await page.APP$BOOT?.responses;
      for (const answer of Array.isArray(answers) ? (answers as unknown[]) : []) {
        const text = JSON.stringify(answer ?? null);
        if (isCollection(text)) return text;
      }
    } catch {
      /* The site could not load it either: the other ways are tried. */
    }
    return null;
  }

  async function mangacollec(): Promise<string | null> {
    const shown = await shownOnThePage();
    if (shown) return shown;
    listenToTheSite();
    if (page.__librariusCollection) return page.__librariusCollection;
    const api = 'https://api.mangacollec.com';
    const url = api + '/v2/users/me/collection';
    /* The headers the site sends its API (`hd` in its bundle), from the values it publishes. */
    const app = page.APP$CONST ?? {};
    const client: Record<string, string> = { Accept: 'application/json' };
    const published: [string, string | undefined][] = [
      ['X-App-Version', app.appVersion],
      ['X-App-Build-Number', app.appBuilderNumber],
      ['X-System-Name', app.systemName],
      ['X-System-Version', app.systemVersion],
    ];
    for (const [name, value] of published) if (value) client[name] = value;
    const read = async (label: string, headers: Record<string, string>): Promise<string | null> => {
      try {
        const response = await e.fetch(url, { headers });
        if (!response.ok) {
          notes.push(label + ' : ' + response.status);
          return null;
        }
        const text = await response.text();
        if (isCollection(text)) return text;
        notes.push(label + ' : ' + response.status + ' mais pas une collection');
      } catch (error) {
        notes.push(label + ' : ' + String(error));
      }
      return null;
    };
    /* A fresh token, asked for as the site asks for one: never at the same time as the site. */
    const refresh = async (): Promise<string | null> => {
      try {
        const response = await e.fetch(api + '/session/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: { ...client, 'Content-Type': 'application/json' },
          body: JSON.stringify({ client: 'web' }),
        });
        if (!response.ok) {
          notes.push('session renouvelée : ' + response.status);
          return null;
        }
        const token = ((await response.json()) as { access_token?: unknown }).access_token;
        if (typeof token === 'string' && token) return token;
        notes.push('session renouvelée : ' + response.status + ' sans jeton');
      } catch (error) {
        notes.push('session renouvelée : ' + String(error));
      }
      return null;
    };
    const locks = page.navigator?.locks;
    const fresh = locks ? await locks.request('mangacollec-session-refresh', refresh) : await refresh();
    if (fresh) {
      const text = await read('session renouvelée', { ...client, Authorization: 'Bearer ' + fresh });
      if (text) return text;
    }
    const heard = page.__librariusHeaders;
    if (heard) {
      const text = await read('session du site', { ...heard });
      if (text) return text;
    }
    const tokens: string[] = [];
    const visit = (value: unknown, key: string) => {
      if (typeof value === 'string') {
        if (/token/i.test(key) && /^[\w.~+/=-]{20,}$/.test(value)) tokens.push(value);
        else if (value.startsWith('{') || value.startsWith('[')) {
          try {
            visit(JSON.parse(value), key);
          } catch {
            /* Not JSON: nothing to look into. */
          }
        }
      } else if (value && typeof value === 'object') {
        for (const [k, v] of Object.entries(value as Record<string, unknown>)) visit(v, k);
      }
    };
    for (const store of e.storage ?? []) {
      for (let i = 0; i < store.length; i++) {
        const key = store.key(i) ?? '';
        visit(store.getItem(key), key);
      }
    }
    for (const pair of (e.document.cookie ?? '').split(';')) {
      const at = pair.indexOf('=');
      if (at > 0) visit(decodeURIComponent(pair.slice(at + 1).trim()), pair.slice(0, at).trim());
    }
    for (const token of tokens) {
      const text = await read('jeton enregistré', { ...client, Authorization: 'Bearer ' + token });
      if (text) return text;
    }
    return null;
  }

  try {
    if (source === 'mangacollec') {
      say('lecture de ta collection…');
      const collection = await mangacollec();
      if (!collection) {
        e.alert(
          'Pagivore : impossible de lire ta collection (' + notes.join(', ') + '). ' +
            'Déconnecté de Mangacollec, ouvre la page mangacollec.com/user/ton-pseudo/collection et recommence. ' +
            'Connecté, ouvre ta collection depuis le menu du site, puis touche à nouveau « Pagivore ».',
        );
        return;
      }
      e.save({ format: 'librarius-collect', version: 2, source, collectedAt: new Date().toISOString(), pages: [collection] });
      say('collection récupérée.');
      return;
    }
    /* Booknode's reading history (#651): the one page that says when a book was read — by the */
    /* month. The site's script draws a year's months when its heading is clicked, so the */
    /* collector opens every closed year, waits until the months stop arriving, and keeps them. */
    const historyOf = async (doc: Document): Promise<string> => {
      const months = () => doc.querySelectorAll('.one_month').length;
      const settle = async () => {
        let last = -1;
        let still = 0;
        for (let round = 0; round < 100 && still < 3; round++) {
          await new Promise((resolve) => setTimeout(resolve, e.pauseMs ?? 400));
          const now = months();
          still = now === last ? still + 1 : 0;
          last = now;
        }
      };
      /* The page draws its years after it loads: wait for them before clicking. */
      for (let round = 0; round < 50 && doc.querySelectorAll('.button_and_year').length === 0; round++) {
        await new Promise((resolve) => setTimeout(resolve, e.pauseMs ?? 300));
      }
      await settle();
      const closed = Array.from(doc.querySelectorAll('.button_and_year button')).filter((button) =>
        button.querySelector('.fa-chevron-circle-right'),
      );
      for (let i = 0; i < closed.length; i++) {
        say('historique de lecture : année ' + (i + 1) + ' sur ' + closed.length + '…');
        const before = months();
        (closed[i] as HTMLElement).click();
        /* The year's months come from the site's server: wait for them to start arriving (a */
        /* slow answer would otherwise read as "nothing more"), then for them to stop. */
        const deadline = Date.now() + 15000;
        while (months() === before && Date.now() < deadline) {
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
        await settle();
      }
      return Array.from(doc.querySelectorAll('.one_month'))
        .map((month) => month.outerHTML)
        .join(' ');
    };
    if (source === 'booknode' && /\/historique\/?$/.test(e.location.pathname)) {
      const history = await historyOf(e.document);
      if (!history.trim()) {
        e.alert('Pagivore : aucune lecture trouvée dans cet historique Booknode.');
        return;
      }
      e.save({ format: 'librarius-collect', version: 2, source, collectedAt: new Date().toISOString(), pages: [history] });
      say('historique collecté.');
      return;
    }
    let firstUrl = e.location.href;
    if (source === 'booknode') {
      const handle = /\/profil\/([^/?#]+)/.exec(e.location.pathname);
      if (!handle) {
        e.alert('Pagivore : ouvre ta page de profil Booknode (booknode.com/profil/ton-pseudo), puis touche à nouveau « Importer dans Pagivore ».');
        return;
      }
      firstUrl = 'https://' + host + '/profil/' + handle[1] + '/biblio-table?page=1';
    }
    say('lecture de la page 1…');
    const first = await load(firstUrl);
    libraryList = source === 'babelio' && first.querySelectorAll('li.lib-book').length > 0;
    const urls = pageUrls(first, firstUrl);
    const pages = [rowsOf(first)];
    for (let i = 1; i < urls.length; i++) {
      say('lecture de la page ' + (i + 1) + ' sur ' + urls.length + '…');
      await new Promise((resolve) => setTimeout(resolve, e.pauseMs ?? 0));
      pages.push(rowsOf(await load(urls[i])));
    }
    /* Babelio files the wished books under their own filter — « Wishlist » today (#506), */
    /* « Pense-bête » before — which the list the */
    /* reader stands on leaves out (#477). Only a filter of the library page itself is followed — */
    /* same address, another query, as a link or an htmx `hx-get` — never another page whose */
    /* label merely contains « pense » (#502: a readers' selection came in that way). */
    let filters: { text: string; url: string }[] | undefined;
    if (source === 'babelio') {
      const seen = new Set(urls);
      const libraryPath = new URL(firstUrl).pathname;
      const found = new Map<string, string>();
      first.querySelectorAll('a[href], [hx-get]').forEach((element) => {
        const raw = element.getAttribute('hx-get') ?? element.getAttribute('href') ?? '';
        let target: URL;
        try {
          target = new URL(raw, firstUrl);
        } catch {
          return;
        }
        if (target.pathname !== libraryPath || !target.search) return;
        if (Array.from(target.searchParams.keys()).some((key) => /page|part/i.test(key))) return;
        const text = (element.textContent ?? '').replace(/\s+/g, ' ').trim();
        if (text && !found.has(target.toString())) found.set(target.toString(), text);
      });
      filters = Array.from(found, ([url, text]) => ({ text, url })).slice(0, 40);
      const wishUrls = filters
        .filter((filter) => {
          const folded = filter.text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
          return /wishlist|pense.?bete|envie de lire/.test(folded);
        })
        .map((filter) => filter.url)
        .filter((url) => !seen.has(url));
      for (const wishUrl of wishUrls) {
        say('lecture des pense-bêtes…');
        const wishFirst = await load(wishUrl);
        const wishPages = pageUrls(wishFirst, wishUrl);
        pages.push(rowsOf(wishFirst));
        for (let i = 1; i < wishPages.length; i++) {
          if (seen.has(wishPages[i])) continue;
          seen.add(wishPages[i]);
          await new Promise((resolve) => setTimeout(resolve, e.pauseMs ?? 0));
          pages.push(rowsOf(await load(wishPages[i])));
        }
      }
    }
    /* The reading months come with the library, in the same file (#651): the history page is */
    /* opened in a hidden frame of the site and its years are opened there. */
    let historyRead = false;
    if (source === 'booknode' && pages.some((page) => page.trim().length > 0)) {
      try {
        say('lecture de l’historique de lecture…');
        const history = await historyOf(await render(firstUrl.replace(/\/biblio-table.*$/, '/historique')));
        if (history.trim()) {
          pages.push(history);
          historyRead = true;
        }
      } catch {
        /* Refused or timed out: the library is kept, and the reader told how to add the months. */
      }
    }
    const kept = pages.filter((page) => page.trim().length > 0);
    if (kept.length === 0) {
      e.alert(
        source === 'babelio'
          ? 'Pagivore : aucun livre trouvé. Ouvre « Mes livres » sur Babelio, connecté à ton compte, puis relance la collecte.'
          : 'Pagivore : aucun livre trouvé sur ce profil Booknode.',
      );
      return;
    }
    e.save({
      format: 'librarius-collect',
      version: 2,
      source,
      collectedAt: new Date().toISOString(),
      pages: kept,
      ...(filters ? { filters } : {}),
    });
    say(
      urls.length +
        ' pages collectées.' +
        (source === 'booknode' && !historyRead
          ? ' L’historique de lecture n’a pas pu être lu : pour les dates de lecture, ouvre ton historique Booknode et touche à nouveau « Importer dans Pagivore ».'
          : ''),
    );
  } catch (error) {
    e.alert('Pagivore : la collecte s’est interrompue (' + String(error) + '). Recharge la page et réessaie.');
  } finally {
    (frame as HTMLIFrameElement | null)?.remove();
    setTimeout(() => banner.remove(), 8000);
  }
}

/**
 * The bookmark (#839): the collector, serialized and run on the page it is tapped on, saving
 * through {@link pagivoreSaver} aimed at the Pagivore that built it, production or staging.
 */
export function bookmarkletHref(): string {
  // One line: some browsers drop or refuse a bookmark whose address holds a line break (#487).
  const oneLine = (code: string) => code.replace(/\s*[\r\n]+\s*/g, ' ');
  const saver = '(' + oneLine(pagivoreSaver.toString()) + ')(' + JSON.stringify(window.location.origin) + ')';
  return 'javascript:' + encodeURIComponent('(' + oneLine(collectLibrary.toString()) + ')(undefined, ' + saver + ')');
}

/**
 * The bookmark's save (#799): a panel pinned over the source page, « Envoyer à Pagivore ». The
 * tap — a gesture, so the browser lets a tab open — opens Pagivore's import screen; once that
 * screen says it is ready, the file is posted to it, to Pagivore's origin only.
 *
 * <p>Nobody may answer: the browser refused the tab, or Android opened the installed app, which
 * has no link to this page. The reader is then offered the file, which that screen also takes.
 * Serialized into {@link bookmarkletHref}, so it reads nothing from this module.
 */
export function pagivoreSaver(origin: string, win: Window = window): (file: CollectedFile) => void {
  return (file: CollectedFile) => {
    const doc = win.document;
    doc.getElementById('pagivore-send')?.remove();
    const panel = doc.createElement('div');
    panel.id = 'pagivore-send';
    panel.setAttribute(
      'style',
      'position:fixed;z-index:2147483647;left:12px;right:12px;bottom:84px;max-width:360px;margin:0 auto;padding:14px;' +
        'display:flex;flex-direction:column;gap:10px;border-radius:18px;background:#fff;color:#332e26;' +
        'font:600 15px/1.4 sans-serif;text-align:center;box-shadow:0 6px 28px rgba(0,0,0,.45)',
    );
    const note = doc.createElement('div');
    note.setAttribute('role', 'status');
    note.textContent = 'Ta collection est prête.';
    const button = (label: string, colors: string, onTap: () => void) => {
      const element = doc.createElement('button');
      element.type = 'button';
      element.textContent = label;
      element.setAttribute('style', 'min-height:48px;padding:10px 18px;border-radius:24px;font:700 16px sans-serif;cursor:pointer;' + colors);
      element.addEventListener('click', onTap);
      return element;
    };
    const saveFile = button('Enregistrer le fichier', 'border:2px solid #5f6f52;background:#fff;color:#4d5b42', () => {
      const link = doc.createElement('a');
      link.href = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: 'application/json' }));
      link.download = 'librarius-' + file.source + '.json';
      doc.body.appendChild(link);
      link.click();
      link.remove();
    });
    let target: Window | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const offerFile = () => {
      note.textContent =
        'Rien n’est arrivé dans Pagivore ? Enregistre le fichier, puis choisis-le dans Pagivore : Réglages, Données et compte, « Importer un fichier ».';
      panel.appendChild(saveFile);
    };
    const onMessage = (event: MessageEvent) => {
      if (!target || event.origin !== origin || event.source !== target) return;
      const type = (event.data as { type?: unknown } | null)?.type;
      if (type === 'pagivore-ready') {
        clearTimeout(timer);
        target.postMessage({ type: 'pagivore-collected', file }, origin);
      } else if (type === 'pagivore-received') {
        clearTimeout(timer);
        win.removeEventListener('message', onMessage);
        note.textContent = 'Collection envoyée. L’import continue dans Pagivore.';
        panel.replaceChildren(note);
      }
    };
    win.addEventListener('message', onMessage);
    const send = button('Envoyer à Pagivore', 'border:0;background:#5f6f52;color:#fff', () => {
      clearTimeout(timer);
      target = win.open(origin + '/settings/data?receive=1', 'pagivore-import');
      if (!target) {
        offerFile();
        return;
      }
      note.textContent = 'Si Pagivore te demande de te connecter, connecte-toi, puis reviens ici et touche à nouveau « Envoyer à Pagivore ».';
      timer = setTimeout(offerFile, 8000);
    });
    panel.append(note, send);
    doc.body.appendChild(panel);
  };
}

/**
 * Hands a collected file to the app (#570), from inside the window it opened on the source site:
 * `window.mobileApp` is what `@capgo/inappbrowser` injects there. Serialized into
 * {@link inAppCollectorScript}, so it reads nothing from this module.
 */
export function postToApp(file: CollectedFile): void {
  (window as unknown as { mobileApp: { postMessage: (message: { detail: CollectedFile }) => void } }).mobileApp.postMessage({
    detail: file,
  });
}

/**
 * The script the app injects into every page of the in-app window (#570): it pins one
 * « Importer dans Pagivore » button over the page — once, however often it is injected — and
 * the button starts the collector, saving through {@link postToApp}. The
 * label is French, like the collector's own messages: it is drawn inside a French site's page,
 * out of reach of the app's translations.
 *
 * <p>The button sits on the right edge, half-way down, clear of the bars sites keep at the top
 * and bottom of a phone screen (#716). It is put back whenever the page removes it — a page
 * that rebuilds its body took it away for good (#715) — and once a collection ends without a
 * file, for another try: a single-page site never reloads to bring it back (#714).
 */
export function inAppCollectorScript(): string {
  return `(function () {
  if (window.__librariusCollect) return;
  var button = document.createElement('button');
  button.id = 'librarius-collect';
  button.type = 'button';
  button.textContent = 'Importer dans Pagivore';
  button.setAttribute('style', 'position:fixed;z-index:2147483647;right:8px;top:50%;transform:translateY(-50%);' +
    'max-width:9em;min-height:48px;padding:10px 14px;border:none;border-radius:16px;background:#5f6f52;color:#fff;' +
    'font:600 15px/1.2 sans-serif;text-align:center;box-shadow:0 4px 16px rgba(0,0,0,.3)');
  var show = function () {
    if (document.body && !document.body.contains(button)) document.body.appendChild(button);
  };
  var keep = new MutationObserver(show);
  var watch = function () {
    show();
    keep.observe(document.documentElement, { childList: true, subtree: true });
  };
  window.__librariusCollect = keep;
  button.addEventListener('click', function () {
    keep.disconnect();
    button.remove();
    Promise.resolve((${collectLibrary.toString()})(undefined, (${postToApp.toString()})))
      .catch(function () {})
      .then(watch);
  });
  watch();
})();`;
}

/** Whether a parsed file is one the collector saved. */
export function isCollectedFile(value: unknown): value is CollectedFile {
  const file = value as Partial<CollectedFile> | null;
  return (
    file != null &&
    file.format === 'librarius-collect' &&
    (file.source === 'booknode' || file.source === 'babelio' || file.source === 'mangacollec') &&
    Array.isArray(file.pages)
  );
}
