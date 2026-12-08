/* eslint-disable react-refresh/only-export-components -- a build-time module, never hot-reloaded */
/**
 * Build-time entry: renders a public page to HTML (#742). Bundled for Node by
 * `scripts/prerender.mjs`, which runs it inside a jsdom window and writes the result into a
 * copy of `index.html`. Never shipped to the browser.
 */
import { prerender } from 'react-dom/static';
import { StaticRouter } from 'react-router';
import App from './App';
import { AppProviders } from './AppProviders';
import { createQueryClient } from './shared/queryClient';
import { i18nReady } from './i18n';
import i18n from 'i18next';
import { PageMetaCollector, applyPageMeta, type PageMeta } from './shared/site/pageMeta';
import { preparePublicPage } from './publicPages';

export { PUBLIC_PAGES } from './publicPages';
export { applyPageMeta };

/** The markup of `pathname`, and the meta its page declared while rendering. */
export async function renderPage(pathname: string): Promise<{ html: string; meta: PageMeta }> {
  await i18nReady;
  // French, the locale the copy is authored in and `index.html` declares — not the language
  // the build machine's jsdom happens to report.
  await i18n.changeLanguage('fr');
  const queryClient = createQueryClient();
  await preparePublicPage(pathname, queryClient, i18n.resolvedLanguage ?? 'fr');
  const collected: { current?: PageMeta } = {};
  const { prelude } = await prerender(
    <PageMetaCollector.Provider value={collected}>
      <AppProviders queryClient={queryClient}>
        <StaticRouter location={pathname}>
          <App />
        </StaticRouter>
      </AppProviders>
    </PageMetaCollector.Provider>,
  );
  const html = await new Response(prelude).text();
  if (!collected.current) throw new Error(`${pathname} declared no page meta`);
  return { html, meta: collected.current };
}
