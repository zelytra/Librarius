import { render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import userEvent from '@testing-library/user-event';
import { Route, Routes } from 'react-router';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { TestProviders } from '../../test/utils';
import { resetAuth, setAuthenticated, signinRedirect } from '../../test/oidcMock';
import i18n from '../../i18n';

vi.mock('react-oidc-context', () => import('../../test/oidcMock'));

// The origin the page believes it is served from (#743): jsdom's own location cannot move.
const origin = vi.hoisted(() => ({ current: 'http://localhost:3000' }));
vi.mock('../../shared/site/site', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../shared/site/site')>()),
  currentOrigin: () => origin.current,
}));

const { LandingPage } = await import('./LandingPage');

/**
 * The page renders against a two-route table rather than on its own: half of what it does
 * is decide it should not be on screen at all, and a `<Navigate>` with nowhere to go
 * proves nothing.
 */
function renderLanding() {
  return render(
    <TestProviders route="/welcome">
      <Routes>
        <Route path="/welcome" element={<LandingPage />} />
        <Route path="/" element={<p>tableau de bord</p>} />
      </Routes>
    </TestProviders>,
  );
}

describe('LandingPage', () => {
  beforeEach(() => {
    resetAuth();
    setAuthenticated(false);
  });

  /** #74: the sign-in screen links the legal documents, readable before any account exists. */
  test('links the legal documents', () => {
    renderLanding();

    const legal = screen.getByRole('navigation', { name: 'Informations légales' });
    expect(within(legal).getByRole('link', { name: 'Conditions d’utilisation' })).toHaveAttribute('href', '/legal/terms');
    expect(within(legal).getByRole('link', { name: 'Confidentialité' })).toHaveAttribute('href', '/legal/privacy');
    expect(within(legal).getByRole('link', { name: 'Mentions légales' })).toHaveAttribute('href', '/legal/notice');
  });

  test('states what the product is before asking for anything', () => {
    renderLanding();

    expect(screen.getByText('Ta bibliothèque, tome par tome.')).toBeInTheDocument();
    expect(screen.getByText(/jusqu'au tome et à l'édition/)).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  /**
   * Most of this page is reached through a computed key — `landing.features.${key}` and its
   * siblings — which the static scan #230 added to `i18n/locales.test.ts` cannot resolve;
   * its own docstring says so, and leaves those to the screen's test. i18next prints the key
   * when it cannot resolve one, so a hole in either locale would land here as a dotted
   * identifier on a marketing page, which is the worst screen in the app to find one on.
   */
  test('resolves every key it builds, in both locales', async () => {
    try {
      for (const language of ['fr', 'en']) {
        await i18n.changeLanguage(language);
        const { unmount } = renderLanding();

        expect(document.body.textContent).not.toMatch(/\b(?:landing|app|auth)\.[a-z]/i);
        unmount();
      }
    } finally {
      // The language is process-wide, and the French copy is what the rest of this file
      // asserts on. Restored here rather than in an `afterAll`, which would run too late.
      await i18n.changeLanguage('fr');
    }
  });

  /**
   * The differentiator PRODUCT § 1 names, and the reason this page exists rather than a
   * generic "track your books" pitch: competitors reason in standalone books.
   */
  test('makes the series argument, and draws the run it is about', () => {
    renderLanding();

    expect(screen.getByText("Une série n'est pas une pile de livres")).toBeInTheDocument();
    expect(screen.getByText('10 / 105 tomes')).toBeInTheDocument();
    expect(screen.getByText('Incomplète')).toBeInTheDocument();
    // Twelve tiles, announced once: the caption carries the meaning, not the tiles.
    expect(screen.getByRole('img', { name: /douze tomes/ })).toBeInTheDocument();
  });

  /** #860: « 12 / 105 tomes » stood over twelve tiles, two of them marked as missing. */
  test('counts the volumes the picture shows as owned', () => {
    renderLanding();

    const run = screen.getByRole('img', { name: /douze tomes/ });
    const owned = run.querySelectorAll('[data-state="read"], [data-state="owned"]').length;
    expect(run.querySelectorAll('[data-state]')).toHaveLength(12);
    expect(screen.getByText(`${owned} / 105 tomes`)).toBeInTheDocument();
  });

  /**
   * Sign-up is open on the realm, so this is a real call to action — but the instance
   * behind it is staging, and someone about to type in a collection is owed that before
   * they start rather than after a reset.
   */
  test('says the instance is a test environment, next to the invitation', () => {
    renderLanding();

    expect(screen.getByText(/environnement de test/)).toBeInTheDocument();
    expect(screen.getByText(/remises à zéro/)).toBeInTheDocument();
  });

  /**
   * #860: the visitor of this page has no account yet, and the only button opened the sign-in
   * form, with the registration as a small link under it. `prompt=create` (OpenID Connect's
   * registration prompt) opens the sign-up form itself.
   */
  test('opens the sign-up form from either call to action', async () => {
    renderLanding();

    const calls = screen.getAllByRole('button', { name: /Créer mon compte/ });
    expect(calls).toHaveLength(2);

    for (const call of calls) {
      signinRedirect.mockClear();
      await userEvent.click(call);
      expect(signinRedirect).toHaveBeenCalledExactlyOnceWith({ prompt: 'create' });
    }
  });

  /** #860: free was only written in the search engines' description. */
  test('says it is free next to the invitation, with what the privacy policy guarantees', () => {
    renderLanding();

    expect(screen.getByText('Gratuit, sans publicité ni traceur tiers.')).toBeInTheDocument();
  });

  /** Being shown a marketing page when you already have a library is a bug, not a page. */
  // The page is pre-rendered (#742) and only comes alive once hydrated: a click before that
  // went nowhere, silently (#755). The pre-rendered buttons are busy until React takes over.
  test('pre-renders its sign-in buttons busy, never clickable before hydration', () => {
    const html = renderToString(
      <TestProviders route="/welcome">
        <LandingPage />
      </TestProviders>,
    );
    const page = document.createElement('div');
    page.innerHTML = html;

    const buttons = within(page).getAllByRole('button', { name: /Se connecter|Créer mon compte/ });
    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
    }
  });

  test('its sign-in buttons are live once rendered in the browser', () => {
    renderLanding();

    for (const button of screen.getAllByRole('button', { name: /Se connecter|Créer mon compte/ })) {
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute('aria-busy', 'true');
    }
  });

  test('sends a reader who already has a library to the application', () => {
    setAuthenticated(true);
    renderLanding();

    expect(screen.getByText('tableau de bord')).toBeInTheDocument();
    expect(screen.queryByText('Ta bibliothèque, tome par tome.')).not.toBeInTheDocument();
  });

  test('signs in from the top bar too', async () => {
    renderLanding();

    await userEvent.click(screen.getByRole('button', { name: 'Se connecter' }));

    // Somebody who already has an account: the sign-in form, not the sign-up one.
    expect(signinRedirect).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  /** When Keycloak is down the button used to do nothing at all, with no word to the visitor. */
  test('says the sign-in service is unavailable when it does not answer', async () => {
    signinRedirect.mockRejectedValueOnce(new Error('Failed to fetch the OpenID configuration'));
    renderLanding();

    await userEvent.click(screen.getAllByRole('button', { name: /Créer mon compte/ })[0]);

    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(
      'La connexion est indisponible pour le moment',
    );
  });

  /**
   * #860: the page promised that reviews are private and never aggregated. Sharing one is a
   * choice since #206, and a shared rating counts in a volume's average since #379.
   */
  test('promises no more privacy than the application gives', () => {
    renderLanding();

    expect(screen.getByText('Tes notes et tes avis restent privés tant que tu ne les partages pas.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/agrégé/);
  });

  test('shows the product and how a library comes over', () => {
    renderLanding();

    // The window of the hero, drawn from the application's own components.
    expect(screen.getByRole('img', { name: /Aperçu de l'application/ })).toBeInTheDocument();
    expect(screen.getByText('Arrive avec ta bibliothèque')).toBeInTheDocument();
    expect(screen.getByText('Booknode')).toBeInTheDocument();
    expect(screen.getByText('Babelio')).toBeInTheDocument();
    expect(screen.getByText('Mangacollec')).toBeInTheDocument();
    expect(screen.getByText("Où tu en es, d'un coup d'œil")).toBeInTheDocument();
  });
});

/** #743: the staging warning is for staging only — production keeps its readers' data. */
describe('LandingPage staging warning', () => {
  beforeEach(() => {
    resetAuth();
    setAuthenticated(false);
  });

  test('is shown away from production', () => {
    renderLanding();
    expect(screen.getByText(/environnement de test/)).toBeInTheDocument();
  });

  test('is hidden on the production origin', () => {
    origin.current = 'https://pagivore.fr';
    try {
      renderLanding();
      expect(screen.queryByText(/environnement de test/)).not.toBeInTheDocument();
    } finally {
      origin.current = 'http://localhost:3000';
    }
  });
});

/** #741: the landing page is the one a search engine should find, and says what it is. */
describe('LandingPage metadata', () => {
  beforeEach(() => {
    resetAuth();
    setAuthenticated(false);
  });

  test('is indexable, canonical on production, with its own title and description', () => {
    renderLanding();
    expect(document.title).toBe('Gérer sa bibliothèque de livres et de mangas, tome par tome · Pagivore');
    expect(document.head.querySelector('link[rel="canonical"]')).toHaveAttribute('href', 'https://pagivore.fr/welcome');
    expect(document.head.querySelector('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
    expect(document.head.querySelector('meta[name="description"]')?.getAttribute('content')).toMatch(/mangas/);
  });

  test('describes the application as a free web app in structured data', () => {
    renderLanding();
    const json = document.head.querySelector('script[type="application/ld+json"]')?.textContent ?? '{}';
    const graph = (JSON.parse(json) as { '@graph': Record<string, unknown>[] })['@graph'];
    expect(graph.map((node) => node['@type'])).toEqual(['WebSite', 'WebApplication']);
    expect(graph[1]).toMatchObject({ isAccessibleForFree: true, offers: { price: '0' } });
  });
});
