import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';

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

vi.mock('react-oidc-context', () => ({
  useAuth: () => ({
    user: state.user,
    isLoading: state.isLoading,
    isAuthenticated: Boolean(state.user && !state.user.expired),
    signinSilent,
    removeUser,
    signinRedirect: vi.fn(),
    signoutRedirect: vi.fn(),
  }),
}));

const { AuthTokenBridge } = await import('./AuthTokenBridge');
const { useApiAuth } = await import('./api');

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
    signinSilent.mockRejectedValue(new Error('invalid_grant'));

    renderApp();

    await waitFor(() => expect(removeUser).toHaveBeenCalledTimes(1));
  });

  // react-oidc-context never rejects: a refused grant (`invalid_grant`) resolves to `null`, and
  // its loading flag flips on and off around the call. Read as "still restorable", that used to
  // loop on the token endpoint forever with the loader on screen (#754).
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
