import { useState, useSyncExternalStore } from 'react';
import { useAuth } from 'react-oidc-context';
import type { SigninRedirectArgs } from 'oidc-client-ts';
import { canRestore } from './sessionRestore';
import { forgetSession } from './authToken';

/**
 * Authentication state for the screens that gate on it.
 *
 * It no longer hands out fetch options: the bearer token is attached by `apiClient`,
 * which the generated hooks call. Screens only need to know whether a session exists.
 */
export function useApiAuth() {
  const auth = useAuth();
  return {
    authed: auth.isAuthenticated,
    // An expired session that can be renewed is still being resolved, not signed out:
    // `AuthTokenBridge` is renewing it, and the gates must wait rather than send the reader
    // to the sign-in screen (#381).
    loading: auth.isLoading || canRestore(auth.user),
    login: () => void auth.signinRedirect(),
    // Drops the local session. Used after an account deletion, where the Keycloak account
    // is already gone: the token in memory stays cryptographically valid until it expires,
    // so it has to be thrown away rather than waited out.
    signOut: () => {
      forgetSession();
      void auth.removeUser();
    },
    // A full RP-initiated sign-out: it ends the Keycloak session too, not just the local
    // token, so the persistent SSO session does not sign the user straight back in.
    signOutFully: () => {
      forgetSession();
      void auth.signoutRedirect();
    },
  };
}

/**
 * The sign-in button's action, and what became of it.
 *
 * `signinRedirect` first fetches the identity provider's configuration, then leaves the page.
 * When the provider does not answer — Keycloak down, `/auth` answering 503 — the promise
 * rejects and nothing else happens: the button used to do exactly nothing, with no word to
 * the reader. `failed` lets the screen say the sign-in service is unavailable, `pending`
 * that something is under way while the configuration is fetched — or while a pre-rendered
 * page has not been hydrated yet, when the button cannot act at all (#755).
 */
const noSubscription = () => () => {};

/**
 * False while the markup on screen is pre-rendered (#742) and not yet hydrated, true once React
 * runs the page. A click on pre-rendered markup reaches no handler: it is simply lost (#755).
 */
function useHydrated(): boolean {
  return useSyncExternalStore(noSubscription, () => true, () => false);
}

export function useSignIn() {
  const auth = useAuth();
  const hydrated = useHydrated();
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);
  const leave = (args?: SigninRedirectArgs) => {
    setFailed(false);
    setPending(true);
    Promise.resolve()
      .then(() => auth.signinRedirect(args))
      .catch(() => setFailed(true))
      .finally(() => setPending(false));
  };
  const signIn = () => leave();
  // OpenID Connect's registration prompt: the sign-up form itself, not the sign-in one with a
  // small link under it (#860). Open to whoever has a session too, checked on staging.
  const signUp = () => leave({ prompt: 'create' });
  // Not yet hydrated counts as pending: the button shows busy rather than looking clickable.
  return { signIn, signUp, pending: pending || !hydrated, failed };
}
