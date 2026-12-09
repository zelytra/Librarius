import { render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { ErrorResponse } from 'oidc-client-ts';

/**
 * Coming back after the access token expired (#381). The stored user is `expired` but holds a
 * refresh token: the app must renew it, not send the reader to the sign-in screen.
 */

interface StoredUser {
  access_token: string;
  expired: boolean;
  refresh_token?: string;
}

const state: { user: StoredUser | undefined; isLoading: boolean } = { user: undefined, isLoading: false };
const signinSilent = vi.fn();
const removeUser = vi.fn();

// The renewal goes to the user manager itself (#800): the provider's own `signinSilent`
// resolves `null` on every failure, which cannot tell a refusal from a network outage.
const getUser = vi.fn();
vi.mock('../auth/oidc', () => ({ userManager: { signinSilent, getUser } }));

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({
    user: state.user,
    isLoading: state.isLoading,
    isAuthenticated: Boolean(state.user && !state.user.expired),
    removeUser,
    signinRedirect: vi.fn(),
    signoutRedirect: vi.fn(),
  }),
}));

const { AuthTokenBridge } = await import('./AuthTokenBridge');
const { useApiAuth } = await import('./api');
const { resetSession, setAccessToken, tryRenewSession } = await import('./authToken');

function Probe() {
  const { authed, loading } = useApiAuth();
  return <p>{loading ? 'loading' : authed ? 'signed-in' : 'signed-out'}</p>;
}

function renderApp() {
  return render(
    <>
      <AuthTokenBridge />
      <Probe />
    </>,
  );
}

describe('session restore at startup', () => {
  beforeEach(() => {
    signinSilent.mockReset();
    removeUser.mockReset();
    state.isLoading = false;
  });

  test('renews an expired session that holds a refresh token, and waits meanwhile', async () => {
    state.user = { access_token: 'old', expired: true, refresh_token: 'offline' };
    signinSilent.mockResolvedValue({ access_token: 'new' });

    renderApp();

    expect(screen.getByText('loading')).toBeInTheDocument();
    await waitFor(() => expect(signinSilent).toHaveBeenCalledTimes(1));
    expect(removeUser).not.toHaveBeenCalled();
  });

  test('drops the stored user when the renewal is refused', async () => {
    state.user = { access_token: 'old', expired: true, refresh_token: 'revoked' };
    signinSilent.mockRejectedValue(new ErrorResponse({ error: 'invalid_grant' }));

    renderApp();

    await waitFor(() => expect(removeUser).toHaveBeenCalledTimes(1));
  });

  /**
   * #800: the PWA woken on a phone whose network is not back yet, or Keycloak restarting,
   * used to sign the reader out — the refresh token was still valid. The session is kept,
   * and the renewal tried again once the network is back.
   */
  test('keeps the session when the token endpoint cannot be reached, and retries once online', async () => {
    state.user = { access_token: 'old', expired: true, refresh_token: 'offline' };
    signinSilent.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ access_token: 'new' });

    renderApp();
    await waitFor(() => expect(signinSilent).toHaveBeenCalledTimes(1));
    await act(async () => {});

    expect(removeUser).not.toHaveBeenCalled();
    expect(screen.getByText('loading')).toBeInTheDocument();

    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(signinSilent).toHaveBeenCalledTimes(2));
    expect(removeUser).not.toHaveBeenCalled();
  });

  test('retries a failed renewal when the reader comes back to the page', async () => {
    state.user = { access_token: 'old', expired: true, refresh_token: 'offline' };
    signinSilent.mockRejectedValueOnce(new Error('Bad Gateway (502)')).mockResolvedValue({ access_token: 'new' });

    renderApp();
    await waitFor(() => expect(signinSilent).toHaveBeenCalledTimes(1));
    await act(async () => {});

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    await waitFor(() => expect(signinSilent).toHaveBeenCalledTimes(2));
    expect(removeUser).not.toHaveBeenCalled();
  });

  test('drops the session when a retried renewal is refused', async () => {
    state.user = { access_token: 'old', expired: true, refresh_token: 'offline' };
    signinSilent
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockRejectedValue(new ErrorResponse({ error: 'invalid_grant' }));

    renderApp();
    await waitFor(() => expect(signinSilent).toHaveBeenCalledTimes(1));
    await act(async () => {});
    await act(async () => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(removeUser).toHaveBeenCalledTimes(1));
  });

  // A renewal that ends with no user is a refusal, and the provider's loading flag can flip on
  // and off meanwhile. Read as "still restorable", that used to loop on the token endpoint
  // forever with the loader on screen (#754).
  test('a renewal answered with no user drops the session once, without retrying', async () => {
    state.user = { access_token: 'old', expired: true, refresh_token: 'revoked' };
    signinSilent.mockResolvedValue(null);

    const view = renderApp();
    await waitFor(() => expect(removeUser).toHaveBeenCalledTimes(1));

    // The provider's loading flag goes on and off around the call, re-rendering the bridge
    // while the stored user is still there.
    state.isLoading = true;
    view.rerender(
      <>
        <AuthTokenBridge />
        <Probe />
      </>,
    );
    state.isLoading = false;
    view.rerender(
      <>
        <AuthTokenBridge />
        <Probe />
      </>,
    );

    await waitFor(() => expect(removeUser).toHaveBeenCalledTimes(1));
    expect(signinSilent).toHaveBeenCalledTimes(1);
  });

  test('does not try to renew a session without a refresh token', () => {
    state.user = { access_token: 'old', expired: true };

    renderApp();

    expect(screen.getByText('signed-out')).toBeInTheDocument();
    expect(signinSilent).not.toHaveBeenCalled();
  });

  test('leaves a valid session alone', () => {
    state.user = { access_token: 'fresh', expired: false, refresh_token: 'offline' };

    renderApp();

    expect(screen.getByText('signed-in')).toBeInTheDocument();
    expect(signinSilent).not.toHaveBeenCalled();
  });
});

/** The renewal the API client asks for on a 401 (`tryRenewSession`), as the bridge provides it. */
describe('session renewal on a 401', () => {
  beforeEach(() => {
    signinSilent.mockReset();
    getUser.mockReset();
    removeUser.mockReset();
    resetSession();
    state.isLoading = false;
    state.user = { access_token: 'fresh', expired: false, refresh_token: 'offline' };
  });

  test('hands the fresh token to the API client', async () => {
    getUser.mockResolvedValue({ refresh_token: 'offline' });
    signinSilent.mockResolvedValue({ access_token: 'renewed' });
    renderApp();

    await expect(tryRenewSession()).resolves.toBe('renewed');
  });

  test('is refused when Keycloak refuses the refresh token', async () => {
    getUser.mockResolvedValue({ refresh_token: 'offline' });
    signinSilent.mockRejectedValue(new ErrorResponse({ error: 'invalid_grant' }));
    renderApp();

    await expect(tryRenewSession()).resolves.toBe('refused');
  });

  test('is unavailable, not refused, when the token endpoint cannot be reached (#800)', async () => {
    getUser.mockResolvedValue({ refresh_token: 'offline' });
    signinSilent.mockRejectedValue(new TypeError('Failed to fetch'));
    renderApp();
    setAccessToken('expired');

    await expect(tryRenewSession()).resolves.toBe('unavailable');
  });

  // Without a refresh token the user manager falls back to a silent iframe, which this app does
  // not configure: its error must not pass for a network failure that keeps the session.
  test('is refused for a stored session that holds no refresh token', async () => {
    getUser.mockResolvedValue({ access_token: 'old' });
    renderApp();

    await expect(tryRenewSession()).resolves.toBe('refused');
    expect(signinSilent).not.toHaveBeenCalled();
  });
});
