/**
 * Where the application lives publicly (#741).
 *
 * Production, https://pagivore.fr, is the one address search engines and shared links should
 * name — staging serves the same bundle and is kept out of the index (#740). Canonical links,
 * Open Graph URLs and the sitemap are all built on this origin, whichever host served the page.
 */
export const SITE_ORIGIN = 'https://pagivore.fr';

/** The public name (#699): code keeps `librarius`, people read Pagivore. */
export const SITE_NAME = 'Pagivore';

/** `path` on the canonical origin. */
export function absoluteUrl(path: string): string {
  return new URL(path, SITE_ORIGIN).toString();
}

/** The origin this page was served from; empty where there is no `window` (pre-rendering). */
export function currentOrigin(): string {
  return typeof window === 'undefined' ? '' : window.location.origin;
}

/** Whether `origin` is production. Anything else — staging, a laptop — is a test instance. */
export function isProductionOrigin(origin: string): boolean {
  return origin === SITE_ORIGIN;
}
