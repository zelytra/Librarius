import { isCollectedFile, type CollectedFile } from './collector';

/**
 * The receiving end of the bookmark's « Envoyer à Pagivore » (#799, #839). Run on the reader's
 * Mangacollec page, the bookmark opens the import screen in a tab of its own; the screen says it
 * is ready, the Mangacollec tab answers with the collection, and the import starts here — no
 * download, no picker.
 */

/** Mangacollec's own pages: only they may hand a library to the import screen. */
export function isSourceOrigin(origin: string): boolean {
  return origin === 'https://www.mangacollec.com' || origin === 'https://mangacollec.com';
}

/**
 * Announces the screen to the tab that opened it, and hands the first valid file Mangacollec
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
  // Nothing private in it: the answer is checked by the bookmark against this origin.
  opener.postMessage({ type: 'pagivore-ready' }, '*');
  return () => win.removeEventListener('message', onMessage);
}
