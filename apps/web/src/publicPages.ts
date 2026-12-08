import type { QueryClient } from '@tanstack/react-query';
import { LEGAL_CONTENT, LEGAL_DOCS } from './features/legal/content';

/**
 * The pages a stranger can read, and therefore the ones search engines index (#740, #742):
 * the build pre-renders each to static HTML and lists them in the sitemap; robots.txt allows
 * them. Every other route is a member's own library.
 */
export const PUBLIC_PAGES: readonly string[] = ['/welcome', ...LEGAL_DOCS.map((doc) => `/legal/${doc}`)];

/** Whether `pathname` is one of the pre-rendered pages — the ones the browser hydrates. */
export function isPublicPage(pathname: string): boolean {
  return PUBLIC_PAGES.includes(pathname.replace(/\/$/, '') || '/');
}

/**
 * Loads into `queryClient` what a public page fetches before it can show its text, so its
 * first render already holds it: on the server, to pre-render the text rather than a spinner;
 * in the browser, to hydrate the same markup rather than replace it.
 */
export async function preparePublicPage(pathname: string, queryClient: QueryClient, language: string) {
  if (!pathname.startsWith('/legal/')) return;
  const lang = LEGAL_CONTENT[language] ? language : 'fr';
  const content = await LEGAL_CONTENT[lang]();
  queryClient.setQueryData(['legal', lang], content.default);
}
