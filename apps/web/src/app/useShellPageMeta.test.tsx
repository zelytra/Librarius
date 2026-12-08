import { render } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, test } from 'vitest';
import '../i18n';
import { useShellPageMeta } from './useShellPageMeta';

function Probe() {
  useShellPageMeta();
  return null;
}

const renderAt = (path: string) => render(<MemoryRouter initialEntries={[path]}><Probe /></MemoryRouter>);
const robots = () => document.head.querySelector('meta[name="robots"]')?.getAttribute('content');

describe('useShellPageMeta', () => {
  test('titles a screen of the application after its destination', () => {
    renderAt('/collection');
    expect(document.title).toBe('Bibliothèque · Pagivore');
  });

  test('a nested path takes its section’s title', () => {
    renderAt('/settings/import');
    expect(document.title).toBe('Réglages · Pagivore');
  });

  test('a screen with no title of its own keeps the site name', () => {
    renderAt('/detail/42');
    expect(document.title).toBe('Pagivore');
  });

  test('keeps every screen of the application out of the index', () => {
    renderAt('/');
    expect(robots()).toBe('noindex, nofollow');
  });
});
