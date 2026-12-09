import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { AuthProvider } from 'react-oidc-context';
import { QueryClientProvider } from '@tanstack/react-query';
import { expect, test } from 'vitest';
import App from './App';
import { ThemeProvider } from './shared/theme/ThemeProvider';
import { createTestQueryClient } from './test/utils';
import { oidcConfig } from './auth/oidc';
import './i18n';
import { forgetSession, markSessionSeen } from './shared/authToken';

function renderAt(path: string) {
  return render(
    <AuthProvider {...oidcConfig}>
      <QueryClientProvider client={createTestQueryClient()}>
        <ThemeProvider>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </ThemeProvider>
      </QueryClientProvider>
    </AuthProvider>,
  );
}

test('renders the translated navigation', () => {
  renderAt('/collection');
  expect(screen.getByText('Accueil')).toBeInTheDocument();
  expect(screen.getByText('Bibliothèque')).toBeInTheDocument();
  // #474: the tab is named for what it is for.
  expect(screen.getByText('Ajouter un livre')).toBeInTheDocument();
});

// Settings is code split, so the click has to wait for its chunk to resolve.
test('the theme switcher applies the theme on <html>', async () => {
  // The themes are in Settings' Appearance category (#546).
  renderAt('/settings/appearance');
  fireEvent.click(await screen.findByText('Nuit'));
  expect(document.documentElement.getAttribute('data-theme')).toBe('nuit');
});

test('the collection prompts for sign-in when unauthenticated', async () => {
  renderAt('/collection');
  expect(await screen.findByText(/Connecte-toi pour voir ta bibliothèque/)).toBeInTheDocument();
});

test('the wishlist prompts for sign-in when unauthenticated', async () => {
  renderAt('/wishlist');
  expect(await screen.findByText(/Connecte-toi pour voir tes souhaits/)).toBeInTheDocument();
});

test('the stats page prompts for sign-in when unauthenticated', async () => {
  renderAt('/stats');
  expect(await screen.findByText(/Connecte-toi pour voir tes statistiques/)).toBeInTheDocument();
});

/**
 * The front door, and the whole of issue #80: it used to open onto a sign-in gate and
 * nothing else. What Home itself renders is covered by `features/home/HomePage.test.tsx`;
 * what is asserted here is the routing decision.
 *
 * The landing page is code split, hence `findByText` — the assertion waits for its chunk
 * as a browser would.
 */
test('a signed-out visitor at the root is shown the landing page', async () => {
  renderAt('/');
  expect(await screen.findByText('Ta bibliothèque, tome par tome.')).toBeInTheDocument();
  // Outside the shell: a public page is not a screen of the application.
  expect(screen.queryByText('Accueil')).not.toBeInTheDocument();
});

/**
 * #494: a reader whose session ends stays where they were. The root used to send them to the
 * landing page as if they were a stranger; once a session has been seen on this device, it
 * shows Home's own sign-in prompt instead.
 */
test('a reader whose session ended stays on Home with a sign-in prompt', async () => {
  markSessionSeen();
  try {
    renderAt('/');
    expect(
      await screen.findByText('Connecte-toi pour retrouver ta bibliothèque et tes lectures.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ta bibliothèque, tome par tome.')).not.toBeInTheDocument();
  } finally {
    forgetSession();
  }
});

test('the landing page is reachable at its own address', async () => {
  renderAt('/welcome');
  expect(await screen.findByText("Une série n'est pas une pile de livres")).toBeInTheDocument();
});

/** #781: a mistyped or stale link used to render Home under the bogus address. */
test('an unknown path says the page does not exist, with a way home', async () => {
  renderAt('/does-not-exist');
  expect(await screen.findByText('Page introuvable.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: "Retour à l'accueil" })).toHaveAttribute('href', '/');
});
