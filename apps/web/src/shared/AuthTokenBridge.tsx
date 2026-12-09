import { useEffect, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { userManager } from '../auth/oidc';
import { setAccessToken, setSessionHandlers } from './authToken';
import { canRestore, isSessionRefused } from './sessionRestore';

/** How long a renewal that could not be made waits before trying again on its own (#800). */
const RETRY_DELAY_MS = 15_000;

/**
 * Mirrors the OIDC session into `authToken`, so the generated API client can read the
 * bearer token without being a React component. Renders nothing.
 */
export function AuthTokenBridge() {
  const auth = useAuth();

  useEffect(() => {
    setAccessToken(auth.user?.access_token);
  }, [auth.user]);

  // Back on the app after the access token expired (#381): renew it with the stored refresh
  // token instead of treating the reader as signed out. Only a refused renewal — the offline
  // session revoked or idle too long — drops the stored user, and the sign-in screen follows.
  //
  // The renewal goes to the user manager itself: the provider's `signinSilent` resolves `null`
  // on every failure, so a phone waking the app before its network was back, or Keycloak
  // restarting, signed the reader out with a refresh token that was still valid (#800). Such a
  // failure keeps the session, and the renewal is tried again once the network or the reader
  // is back, or after a short delay.
  //
  // One attempt per stored user and retry: the provider's loading flag flips on its own, and
  // re-running on it looped on the token endpoint with the loader on screen for good (#754).
  const renewalTriedFor = useRef<unknown>(null);
  const [retry, setRetry] = useState(0);
  const [waitingToRetry, setWaitingToRetry] = useState(false);
  useEffect(() => {
    if (auth.isLoading || !canRestore(auth.user) || renewalTriedFor.current === auth.user) return;
    renewalTriedFor.current = auth.user;
    userManager.signinSilent().then(
      (user) => {
        if (!user) return auth.removeUser();
      },
      (error: unknown) => {
        if (isSessionRefused(error)) return auth.removeUser();
        renewalTriedFor.current = null;
        setWaitingToRetry(true);
      },
    );
    // Once per stored user: `auth` itself changes identity on every state change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.user, auth.isLoading, retry]);

  useEffect(() => {
    if (!waitingToRetry) return;
    const tryAgain = () => {
      setWaitingToRetry(false);
      setRetry((n) => n + 1);
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') tryAgain();
    };
    window.addEventListener('online', tryAgain);
    document.addEventListener('visibilitychange', onVisible);
    const timer = setTimeout(tryAgain, RETRY_DELAY_MS);
    return () => {
      window.removeEventListener('online', tryAgain);
      document.removeEventListener('visibilitychange', onVisible);
      clearTimeout(timer);
    };
  }, [waitingToRetry]);

  useEffect(() => {
    setSessionHandlers({
      // Rejects with the renewal's own error, which `tryRenewSession` reads to tell a refusal
      // from a renewal that could not be made (#800).
      renew: async () => {
        // Without a refresh token there is nothing to renew from: the user manager would fall
        // back to a silent iframe this app does not configure, and its error is no refusal.
        const stored = await userManager.getUser();
        if (!stored?.refresh_token) return setAccessToken(undefined);
        const user = await userManager.signinSilent();
        setAccessToken(user?.access_token ?? undefined);
      },
      // Dropping the stored user is what turns every gate back into its sign-in prompt.
      endSession: () => void auth.removeUser(),
    });
  }, [auth]);

  return null;
}
