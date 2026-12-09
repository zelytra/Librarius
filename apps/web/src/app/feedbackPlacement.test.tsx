import { screen } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { renderWithProviders } from '../test/utils';
import { resetAuth } from '../test/oidcMock';

vi.mock('react-oidc-context', () => import('../test/oidcMock'));

const { AppShell } = await import('./AppShell');

/** Answers `(min-width: Npx)` against a fixed width, as `AppShell.test.tsx` explains. */
function viewport(width: number) {
  window.matchMedia = (query: string) => {
    const minWidth = /\(\s*min-width:\s*(\d+)px\s*\)/.exec(query);
    return {
      matches: minWidth != null && width >= Number(minWidth[1]),
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
    } as unknown as MediaQueryList;
  };
}

/**
 * #758: on a phone the floating report button covered buttons, counters and cards on most
 * screens. There it lives in « Plus »; where the side navigation leaves the room, it floats.
 */
describe('the report button', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
    resetAuth();
  });

  test('does not float over a phone screen', () => {
    viewport(390);
    renderWithProviders(<AppShell />, { route: '/series/abc' });

    expect(screen.queryByRole('button', { name: 'Signaler un problème' })).not.toBeInTheDocument();
  });

  test('floats in its corner beside the side navigation', () => {
    viewport(1440);
    renderWithProviders(<AppShell />);

    expect(screen.getByRole('button', { name: 'Signaler un problème' })).toBeInTheDocument();
  });
});
