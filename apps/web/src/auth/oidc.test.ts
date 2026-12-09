import { afterEach, describe, expect, test, vi } from 'vitest';
import { UserManager, type User } from 'oidc-client-ts';
import { oidcConfig } from './oidc';
import { NATIVE_REDIRECT_URI } from './nativeAuth';

describe('oidcConfig', () => {
  /** Long sessions: an offline token survives Keycloak restarts and has no maximum lifetime. */
  test('asks for an offline token, and revokes it on sign-out', () => {
    expect(oidcConfig.scope?.split(' ')).toContain('offline_access');
    expect(oidcConfig.revokeTokensOnSignout).toBe(true);
  });

  test('redirects to the page itself in a browser', () => {
    expect(oidcConfig.redirect_uri).toBe(window.location.origin);
    expect(oidcConfig.post_logout_redirect_uri).toBe(window.location.origin);
  });
});

/**
 * #528: on a device the provider is given a `UserManager` of our own, because the
 * authorization page has to open in the system browser rather than in the WebView. The
 * platform is read when the module is first imported, hence the re-import in each case.
 */
describe('authProviderProps', () => {
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock('@capacitor/core');
  });

  async function load(native: boolean) {
    vi.resetModules();
    vi.doMock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => native } }));
    return import('./oidc');
  }

  test('hands the provider the shared user manager in a browser, on the page itself', async () => {
    const { authProviderProps, nativeUserManager, userManager } = await load(false);

    expect(nativeUserManager).toBeNull();
    expect(authProviderProps).toMatchObject({ userManager });
    expect(userManager.settings.redirect_uri).toBe(window.location.origin);
    expect(userManager['_redirectNavigator']).not.toBe((await import('./nativeAuth')).systemBrowserNavigator);
  });

  test('hands the provider a user manager built on the custom scheme on a device', async () => {
    const { authProviderProps, nativeUserManager } = await load(true);

    expect(nativeUserManager).not.toBeNull();
    expect(authProviderProps).toMatchObject({ userManager: nativeUserManager });
    expect(nativeUserManager!.settings.redirect_uri).toBe(NATIVE_REDIRECT_URI);
    expect(nativeUserManager!.settings.post_logout_redirect_uri).toBe(NATIVE_REDIRECT_URI);
  });

  // The whole point of the custom navigator: `signinRedirect()` must not navigate the WebView
  // to Keycloak, which is what the default redirect navigator does.
  test('opens the authorization page in the system browser, not in the web view', async () => {
    const { nativeUserManager } = await load(true);
    const { systemBrowserNavigator } = await import('./nativeAuth');

    expect(nativeUserManager!['_redirectNavigator']).toBe(systemBrowserNavigator);
  });
});

/**
 * #800: the realm rotates refresh tokens (#584), and every open tab or window renews from the
 * same stored one. Two renewals in the same instant spent it twice; Keycloak refused the late
 * one and that tab dropped the stored session for every tab. Renewals now queue behind a lock
 * every tab of the origin shares, so each one reads the token the previous one stored.
 */
describe('userManager.signinSilent', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    Reflect.deleteProperty(navigator, 'locks');
  });

  /** The Web Locks API, as a browser implements it for one exclusive lock: a FIFO queue. */
  function installLocks() {
    const names: string[] = [];
    let tail: Promise<unknown> = Promise.resolve();
    const request = (name: string, callback: () => Promise<unknown>) => {
      names.push(name);
      const run = tail.then(callback);
      tail = run.catch(() => undefined);
      return run;
    };
    Object.defineProperty(navigator, 'locks', { value: { request }, configurable: true });
    return names;
  }

  test('runs one renewal at a time, under a lock shared by every tab', async () => {
    const names = installLocks();
    const events: string[] = [];
    const releases: (() => void)[] = [];
    vi.spyOn(UserManager.prototype, 'signinSilent').mockImplementation(() => {
      const n = releases.length + 1;
      events.push(`start ${n}`);
      return new Promise<User | null>((resolve) => {
        releases.push(() => {
          events.push(`end ${n}`);
          resolve({ access_token: `token ${n}` } as User);
        });
      });
    });
    const { userManager } = await import('./oidc');

    const first = userManager.signinSilent();
    const second = userManager.signinSilent();
    await vi.waitFor(() => expect(releases).toHaveLength(1));
    // The second renewal has not started while the first is in flight.
    expect(events).toEqual(['start 1']);

    releases[0]();
    await vi.waitFor(() => expect(releases).toHaveLength(2));
    releases[1]();

    await expect(first).resolves.toMatchObject({ access_token: 'token 1' });
    await expect(second).resolves.toMatchObject({ access_token: 'token 2' });
    expect(events).toEqual(['start 1', 'end 1', 'start 2', 'end 2']);
    expect(new Set(names).size).toBe(1);
  });

  test('still renews where the browser has no Web Locks', async () => {
    const base = vi.spyOn(UserManager.prototype, 'signinSilent').mockResolvedValue({ access_token: 'new' } as User);
    const { userManager } = await import('./oidc');

    await expect(userManager.signinSilent()).resolves.toMatchObject({ access_token: 'new' });
    expect(base).toHaveBeenCalledTimes(1);
  });
});
