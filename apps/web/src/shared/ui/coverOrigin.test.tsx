import { render } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

/**
 * The BnF's covers are served by the API under a relative URL (`/api/covers/bnf/{ark}`). In the
 * native shell the page's origin is the bundle, so they have to be asked of the configured API
 * (#409). `apiBase` reads the environment on import, hence the fresh modules.
 */
async function load(base: string) {
  vi.resetModules();
  vi.stubEnv('VITE_API_BASE_URL', base);
  const [{ Cover }, { BookCover }] = await Promise.all([import('./Cover'), import('./BookCover')]);
  return { Cover, BookCover };
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

const RELATIVE = '/api/covers/bnf/cb47584243r';

describe('the origin of a cover served by the API', () => {
  test('is the page itself on the web', async () => {
    const { Cover } = await load('');
    const { container } = render(<Cover title="Alticcio" imageUrl={RELATIVE} />);

    expect(container.querySelector('img')).toHaveAttribute('src', RELATIVE);
  });

  test('is the configured API in the native shell', async () => {
    const { Cover, BookCover } = await load('https://pagivore.test');
    const cover = render(<Cover title="Alticcio" imageUrl={RELATIVE} />);
    const thumb = render(<BookCover color="#345" title="Alticcio" imageUrl={RELATIVE} />);

    expect(cover.container.querySelector('img')).toHaveAttribute('src', `https://pagivore.test${RELATIVE}`);
    expect(thumb.container.innerHTML).toContain(`https://pagivore.test${RELATIVE}`);
  });

  test("leaves a provider's own absolute cover alone", async () => {
    const { Cover } = await load('https://pagivore.test');
    const { container } = render(<Cover title="Dune" imageUrl="https://covers.test/dune.jpg" />);

    expect(container.querySelector('img')).toHaveAttribute('src', 'https://covers.test/dune.jpg');
  });
});
