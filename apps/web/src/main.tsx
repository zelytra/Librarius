import { createRoot, hydrateRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import i18n from 'i18next';
import App from './App.tsx';
import { preloadPublicPage } from './publicScreens';
import { AppProviders } from './AppProviders';
import { createQueryClient } from './shared/queryClient';
import { nativeUserManager } from './auth/oidc';
import { isPublicPage, preparePublicPage } from './publicPages';
import { routeAuthCallbacks } from './auth/nativeAuth';
import { i18nReady } from './i18n';
import './shared/styles/global.css';
import { installErrorReporting } from './shared/feedback/diagnostics';

const queryClient = createQueryClient();
// Errors thrown outside React, and promises nobody awaited, are reported by themselves (#490).
installErrorReporting();

// In the container the authorization answer arrives as a link the OS routes to the app, not
// as a navigation this page can read, so something has to be listening for it before the
// reader can come back signed in (#528). Nothing to register in a browser.
if (nativeUserManager) void routeAuthCallbacks(nativeUserManager);

// A public page arrives pre-rendered (#742): it is hydrated — the markup kept, made live —
// once its screen and whatever it fetched on the server are loaded again, so the first render
// matches. Any other route, or the same page served by the service worker's shell, starts empty.
const container = document.getElementById('root')!;
const tree = (
  <AppProviders queryClient={queryClient}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </AppProviders>
);

// An English reader's locale is fetched first (see i18n/index.ts); a failure still renders,
// in French, rather than leaving a blank page.
void i18nReady
  .catch(() => undefined)
  .then(async () => {
    // Pre-rendered in French: a reader in another language gets the page rendered afresh,
    // since hydrating French markup in English would fail on the first word.
    const hydrate = container.hasChildNodes() && isPublicPage(window.location.pathname) && i18n.resolvedLanguage === 'fr';
    if (hydrate) {
      const { pathname } = window.location;
      await Promise.all([
        preparePublicPage(pathname, queryClient, i18n.resolvedLanguage ?? 'fr'),
        preloadPublicPage(pathname),
      ]).catch(() => undefined);
      hydrateRoot(container, tree);
    } else {
      createRoot(container).render(tree);
    }
  });
