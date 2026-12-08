import { preloadable } from './shared/preloadable';

/** The landing page's screen, code split like the rest (see `App.tsx`). */
export const landingPage = preloadable(() =>
  import('./features/landing/LandingPage').then((m) => ({ default: m.LandingPage })),
);

/** The legal documents' screen (#74). */
export const legalPage = preloadable(() =>
  import('./features/legal/LegalPage').then((m) => ({ default: m.LegalPage })),
);

/**
 * Loads the screen of a pre-rendered public page (#742) before the browser hydrates it.
 *
 * Hydrating around a screen that is still on the wire leaves its Suspense boundary waiting;
 * the session state then settles, the boundary receives an update before it has hydrated,
 * and React throws the pre-rendered markup away to render it again — the flash pre-rendering
 * exists to avoid. With the chunk already here the boundary hydrates in the first pass.
 */
export function preloadPublicPage(pathname: string): Promise<unknown> {
  if (pathname.startsWith('/legal/')) return legalPage.load();
  if (pathname.startsWith('/welcome')) return landingPage.load();
  return Promise.resolve();
}
