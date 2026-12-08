import { render } from '@testing-library/react';
import { afterEach, describe, expect, test } from 'vitest';
import { applyPageMeta, pageTitle, usePageMeta, type PageMeta } from './pageMeta';

const head = () => document.head;
const meta = (selector: string) => head().querySelector(selector)?.getAttribute('content');
const canonical = () => head().querySelector('link[rel="canonical"]')?.getAttribute('href');
const jsonLd = () => head().querySelector('script[type="application/ld+json"][data-page-meta]')?.textContent;

afterEach(() => {
  head().querySelectorAll('[data-page-meta]').forEach((node) => node.remove());
});

describe('pageTitle', () => {
  test('names the page, then the site', () => {
    expect(pageTitle('Conditions d’utilisation')).toBe('Conditions d’utilisation · Pagivore');
  });

  test('is the site name alone without a page title', () => {
    expect(pageTitle()).toBe('Pagivore');
  });
});

describe('applyPageMeta', () => {
  const landing: PageMeta = {
    title: 'Ta bibliothèque',
    description: 'Livres et mangas, tome par tome.',
    path: '/welcome',
    index: true,
    structuredData: { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Pagivore' },
  };

  test('writes the title, description, canonical link and Open Graph tags of a public page', () => {
    applyPageMeta(document, landing);

    expect(document.title).toBe('Ta bibliothèque · Pagivore');
    expect(meta('meta[name="description"]')).toBe('Livres et mangas, tome par tome.');
    expect(meta('meta[name="robots"]')).toBe('index, follow');
    expect(canonical()).toBe('https://pagivore.fr/welcome');
    expect(meta('meta[property="og:title"]')).toBe('Ta bibliothèque · Pagivore');
    expect(meta('meta[property="og:description"]')).toBe('Livres et mangas, tome par tome.');
    expect(meta('meta[property="og:url"]')).toBe('https://pagivore.fr/welcome');
    expect(JSON.parse(jsonLd() ?? '{}')).toMatchObject({ '@type': 'WebSite' });
  });

  test('a private screen is kept out of the index and names no canonical address', () => {
    applyPageMeta(document, landing);
    applyPageMeta(document, { title: 'Bibliothèque' });

    expect(document.title).toBe('Bibliothèque · Pagivore');
    expect(meta('meta[name="robots"]')).toBe('noindex, nofollow');
    expect(canonical()).toBeUndefined();
    expect(jsonLd()).toBeUndefined();
  });

  test('updates the tags in place rather than stacking copies', () => {
    applyPageMeta(document, landing);
    applyPageMeta(document, { ...landing, description: 'Autre.' });

    expect(head().querySelectorAll('meta[name="description"]')).toHaveLength(1);
    expect(head().querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
    expect(meta('meta[name="description"]')).toBe('Autre.');
  });

  test('escapes nothing it should not: the structured data is serialised JSON', () => {
    applyPageMeta(document, { ...landing, structuredData: { name: '</script><b>x</b>' } });

    expect(jsonLd()).not.toContain('</script>');
    expect(JSON.parse(jsonLd() ?? '{}')).toEqual({ name: '</script><b>x</b>' });
  });
});

describe('usePageMeta', () => {
  function Page(props: PageMeta) {
    usePageMeta(props);
    return null;
  }

  test('applies the page meta once mounted and follows a change', () => {
    const { rerender } = render(<Page title="Statistiques" />);
    expect(document.title).toBe('Statistiques · Pagivore');

    rerender(<Page title="Envies" />);
    expect(document.title).toBe('Envies · Pagivore');
  });
});

describe('PageMetaCollector', () => {
  test('hands the page meta to a pre-render during render', async () => {
    const { PageMetaCollector } = await import('./pageMeta');
    function Page() {
      usePageMeta({ title: 'Mentions légales', path: '/legal/notice', index: true });
      return null;
    }
    const collected: { current?: PageMeta } = {};
    render(
      <PageMetaCollector.Provider value={collected}>
        <Page />
      </PageMetaCollector.Provider>,
    );
    expect(collected.current).toEqual({ title: 'Mentions légales', path: '/legal/notice', index: true });
  });
});
