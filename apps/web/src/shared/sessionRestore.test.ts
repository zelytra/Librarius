import { describe, expect, test } from 'vitest';
import { ErrorResponse } from 'oidc-client-ts';
import { isSessionRefused } from './sessionRestore';

/**
 * #800: only Keycloak refusing the refresh token ends a session. Anything else — no network
 * yet when the phone wakes the app, a timeout, Keycloak restarting — leaves the refresh token
 * as valid as it was, and the session is kept for the next attempt.
 */
describe('isSessionRefused', () => {
  test('is true when Keycloak answers the renewal with an OAuth error', () => {
    expect(isSessionRefused(new ErrorResponse({ error: 'invalid_grant', error_description: 'Session not active' }))).toBe(true);
  });

  test('is false when the token endpoint could not be reached', () => {
    expect(isSessionRefused(new TypeError('Failed to fetch'))).toBe(false);
    expect(isSessionRefused(new Error('Network Error'))).toBe(false);
  });

  test('is false when Keycloak failed without answering the grant', () => {
    expect(isSessionRefused(new Error('Bad Gateway (502)'))).toBe(false);
    expect(isSessionRefused(new ErrorResponse({ error: 'temporarily_unavailable' }))).toBe(false);
  });
});
