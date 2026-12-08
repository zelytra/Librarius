import { describe, expect, test } from 'vitest';
import { SITE_ORIGIN, absoluteUrl, isProductionOrigin } from './site';

describe('site', () => {
  test('the canonical origin is production', () => {
    expect(SITE_ORIGIN).toBe('https://pagivore.fr');
  });

  test('only the production origin counts as production', () => {
    expect(isProductionOrigin('https://pagivore.fr')).toBe(true);
    expect(isProductionOrigin('https://librarius.zelytra.fr')).toBe(false);
    expect(isProductionOrigin('http://localhost:5173')).toBe(false);
  });

  test('absolute URLs are built on the canonical origin', () => {
    expect(absoluteUrl('/welcome')).toBe('https://pagivore.fr/welcome');
    expect(absoluteUrl('/')).toBe('https://pagivore.fr/');
  });
});
