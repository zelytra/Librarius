/**
 * How a source site is opened from Pagivore on a phone (#836). Installed on the home screen,
 * Pagivore opens another site in an overlay that has no bookmarks, where the collector cannot be
 * started: the reader has to reach their real browser.
 */

export type Phone = 'iphone' | 'android';

/** The phone in hand, or null on a computer. An iPad, which says it is a Mac, counts as an iPhone. */
export function phoneOf(userAgent = navigator.userAgent, touchPoints = navigator.maxTouchPoints): Phone | null {
  if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1)) return 'iphone';
  return /Android/.test(userAgent) ? 'android' : null;
}

/**
 * The address that opens `url` in Safari itself on an iPhone. The scheme is not documented by
 * Apple and answers from iOS 17 on; elsewhere the address is left as it is. Android has no such
 * address, but its overlay offers « Ouvrir dans Chrome » and shares Chrome's session.
 */
export function realBrowserHref(url: string, userAgent = navigator.userAgent): string {
  const ios = /iPhone OS (\d+)_/.exec(userAgent);
  return ios && Number(ios[1]) >= 17 ? 'x-safari-' + url : url;
}
