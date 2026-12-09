import { Capacitor } from '@capacitor/core';
import { UserManager, WebStorageStateStore } from 'oidc-client-ts';
import type { SigninSilentArgs, User, UserManagerSettings } from 'oidc-client-ts';
import type { AuthProviderNoUserManagerProps, AuthProviderProps } from 'react-oidc-context';
import { NATIVE_REDIRECT_URI, systemBrowserNavigator } from './nativeAuth';

/**
 * A browser is its own redirect target. The native container is not: its origin is
 * `https://localhost` on Android and `capacitor://localhost` on iOS — values every
 * installation shares and that Keycloak has no reason to trust — so the callback comes
 * back through the custom scheme instead.
 *
 * The rest of the native flow — the system browser, and the callback link the OS routes back
 * to the app — is `nativeAuth.ts`, reached through `userManager` below (#528).
 */
const redirectUri = Capacitor.isNativePlatform()
  ? NATIVE_REDIRECT_URI
  : window.location.origin;

/**
 * OIDC configuration (Authorization Code + PKCE) against Keycloak.
 * In dev, the Keycloak from docker-compose (port 8081, realm "librarius").
 * Can be overridden through the VITE_OIDC_* variables.
 *
 * Typed as the settings-carrying half of `AuthProviderProps`: the other half takes a
 * `UserManager` instance instead, and the union hides the settings behind it.
 */
export const oidcConfig: AuthProviderNoUserManagerProps = {
  authority: import.meta.env.VITE_OIDC_AUTHORITY || 'http://localhost:8081/realms/librarius',
  client_id: import.meta.env.VITE_OIDC_CLIENT_ID || 'librarius-web',
  redirect_uri: redirectUri,
  post_logout_redirect_uri: redirectUri,
  // `offline_access`: Keycloak hands out an offline token — kept in its database, so a
  // Keycloak restart or redeploy leaves it valid, and with no maximum lifetime, only an idle
  // limit (30 days by default). A reader who opens the app once a month stays signed in for
  // good, where an ordinary session ended after 30 minutes away. Verified against the
  // staging realm: the default roles grant it, the token comes back typed "Offline".
  scope: 'openid profile email offline_access',
  // Signing out has to end the offline session too, not only the browser's: otherwise the
  // token would stay valid in Keycloak for weeks after the reader asked to leave.
  revokeTokensOnSignout: true,
  userStore: new WebStorageStateStore({ store: window.localStorage }),
  // Strips the callback parameters from the URL after sign-in. A no-op in the container,
  // where the callback never touches the page's URL.
  onSigninCallback: () => {
    window.history.replaceState({}, document.title, window.location.pathname);
  },
};

/** The Web Lock every tab of the origin queues behind to renew the session (#800). */
const REFRESH_LOCK = 'librarius.token-refresh';

/**
 * A `UserManager` whose silent renewals run one at a time across every tab (#800).
 *
 * The realm rotates refresh tokens (#584) and every tab or window of the app renews from the
 * same stored one — on its own timer, at startup, on a 401. Two renewals in the same instant
 * spent it twice: Keycloak refused the late one and that tab dropped the stored session, the
 * fresh token included, for every tab. Queued behind one lock, each renewal reads the token
 * the previous one stored (`signinSilent` loads the user from storage). A browser without
 * Web Locks renews as before.
 */
class SharedRefreshUserManager extends UserManager {
  override async signinSilent(args?: SigninSilentArgs): Promise<User | null> {
    const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
    if (!locks) return super.signinSilent(args);
    return await locks.request(REFRESH_LOCK, () => super.signinSilent(args));
  }
}

const native = Capacitor.isNativePlatform();

/**
 * The one `UserManager` of the app, given to `<AuthProvider>` and used directly where the
 * provider's wrappers lose the error (`AuthTokenBridge`, #800).
 *
 * On a device the redirect navigator is replaced: the authorization page has to open in the
 * system browser rather than in the WebView (#528, `nativeAuth.ts`). The token renewal path is
 * the same everywhere — the offline refresh token #371 asked for is exchanged directly, with
 * no iframe, which is what makes `signinSilent()` work on a device as well as in a tab.
 */
export const userManager: UserManager = new SharedRefreshUserManager(
  oidcConfig as UserManagerSettings,
  native ? systemBrowserNavigator : undefined,
);

/** The container's `UserManager`, or `null` in a browser. */
export const nativeUserManager: UserManager | null = native ? userManager : null;

/** What `<AuthProvider>` is given: the shared `UserManager`, and what to do after sign-in. */
export const authProviderProps: AuthProviderProps = {
  userManager,
  onSigninCallback: oidcConfig.onSigninCallback,
};
