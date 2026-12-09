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
    expect(screen.getByText('12 / 105 tomes')).toBeInTheDocument();
    expect(screen.getByText('Incomplète')).toBeInTheDocument();
    // Twelve tiles, announced once: the caption carries the meaning, not the tiles.
    expect(screen.getByRole('img', { name: /douze tomes/ })).toBeInTheDocument();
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

  test('sends the visitor to Keycloak from either call to action', async () => {
    renderLanding();

    const calls = screen.getAllByText('Se connecter ou créer un compte');
    expect(calls).toHaveLength(2);

    await userEvent.click(calls[0]);
    expect(signinRedirect).toHaveBeenCalled();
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

    const buttons = within(page).getAllByRole('button', { name: /Se connecter/ });
    expect(buttons.length).toBeGreaterThan(1);
    for (const button of buttons) {
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute('aria-busy', 'true');
    }
  });

  test('its sign-in buttons are live once rendered in the browser', () => {
    renderLanding();

    for (const button of screen.getAllByRole('button', { name: /Se connecter/ })) {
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

    expect(signinRedirect).toHaveBeenCalled();
  });

  /** When Keycloak is down the button used to do nothing at all, with no word to the visitor. */
  test('says the sign-in service is unavailable when it does not answer', async () => {
    signinRedirect.mockRejectedValueOnce(new Error('Failed to fetch the OpenID configuration'));
    renderLanding();

    await userEvent.click(screen.getAllByText('Se connecter ou créer un compte')[0]);

    expect((await screen.findAllByRole('alert'))[0]).toHaveTextContent(
      'La connexion est indisponible pour le moment',
    );
  });

  test('shows the product and how a library comes over', () => {
    renderLanding();

    // The window of the hero, drawn from the application's own components.
    expect(screen.getByRole('img', { name: /Aperçu de l'application/ })).toBeInTheDocument();
    expect(screen.getByText('Arrive avec ta bibliothèque')).toBeInTheDocument();
    expect(screen.getByText('Booknode')).toBeInTheDocument();
    expect(screen.getByText('Babelio')).toBeInTheDocument();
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
