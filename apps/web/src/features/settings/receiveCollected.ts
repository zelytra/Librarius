import { isCollectedFile, type CollectedFile } from './collector';

/**
 * The receiving end of the collector's « Envoyer à Pagivore » (#799). The bookmark, run on the
 * source site, opens this screen in a tab of its own; the screen says it is ready, the source
 * tab answers with the collected file, and the import starts here — no download, no picker.
 */

/** The source sites' own pages: only they may hand a library to the import screen. */
const SOURCE_HOSTS = ['babelio.com', 'booknode.com', 'mangacollec.com'];

export function isSourceOrigin(origin: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  return url.protocol === 'https:' && SOURCE_HOSTS.some((host) => url.hostname === host || url.hostname === 'www.' + host);
}

/**
 * Announces the screen to the tab that opened it, and hands the first valid file a source site
 * sends to `onFile`. Returns the function that stops listening; does nothing without an opener.
 */
export function listenForCollected(win: Window, onFile: (file: CollectedFile) => Promise<void> | void): () => void {
  const opener = win.opener as Window | null;
  if (!opener) return () => {};

  let taken = false;
  const onMessage = (event: MessageEvent) => {
    if (taken || !isSourceOrigin(event.origin)) return;
    const data = event.data as { type?: unknown; file?: unknown } | null;
    if (data?.type !== 'pagivore-collected' || !isCollectedFile(data.file)) return;
    taken = true;
    const reply = event.source as Window | null;
    void Promise.resolve(onFile(data.file)).finally(() => {
      reply?.postMessage({ type: 'pagivore-received' }, event.origin);
    });
  };
  win.addEventListener('message', onMessage);
  // Nothing private in it: the answer is checked by the collector against this origin.
  opener.postMessage({ type: 'pagivore-ready' }, '*');
  return () => win.removeEventListener('message', onMessage);
}
