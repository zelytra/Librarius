import { describe, expect, test } from 'vitest';
// The stylesheet as written: jsdom applies no `text-transform`.
import css from './HomePage.module.css?raw';

/** #760: French writes « mercredi 9 décembre »; `capitalize` printed « Mercredi 9 Décembre ». */
describe("the Home header's date", () => {
  test('is printed as Intl writes it, without capitalising every word', () => {
    const rule = /\.date\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).not.toMatch(/text-transform:\s*capitalize/);
  });
});
