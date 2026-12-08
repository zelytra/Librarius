import { describe, expect, test } from 'vitest';
import { preloadable } from './preloadable';

const Screen = () => null;

describe('preloadable', () => {
  test('imports once, however often it is asked', async () => {
    let imports = 0;
    const page = preloadable(async () => {
      imports += 1;
      return { default: Screen };
    });
    await Promise.all([page.load(), page.load()]);
    await page.load();
    expect(imports).toBe(1);
  });

  test('answers synchronously once the module is in', async () => {
    const page = preloadable(async () => ({ default: Screen }));
    await page.load();
    let seen: unknown;
    void page.load().then((module) => (seen = module.default));
    expect(seen).toBe(Screen);
  });

  test('a failed import can be retried', async () => {
    let attempt = 0;
    const page = preloadable(async () => {
      attempt += 1;
      if (attempt === 1) throw new Error('offline');
      return { default: Screen };
    });
    await expect(page.load()).rejects.toThrow('offline');
    await expect(page.load()).resolves.toMatchObject({ default: Screen });
  });
});
