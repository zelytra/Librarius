import { describe, expect, test } from 'vitest';
import siteConf from '../../site.conf?raw';
import chartWeb from '../../../../infra/helm/librarius/templates/web.yaml?raw';
import robots from '../../public/robots.txt?raw';
import { PUBLIC_PAGES } from '../publicPages';

/** #739: production served the bundle uncompressed and uncached. */
describe('how nginx serves the app', () => {
  test('compresses text, the bundle included', () => {
    expect(siteConf).toMatch(/^gzip on;/m);
    expect(siteConf).toMatch(/application\/javascript/);
  });

  test('caches hashed assets for good and revalidates every document', () => {
    expect(siteConf).toMatch(/location \/assets\/ \{\s*add_header Cache-Control "public, max-age=31536000, immutable" always;/);
    expect(siteConf).toMatch(/location \/ \{\s*add_header Cache-Control "no-cache" always;/);
  });

  // #742: /welcome is dist/welcome.html, /legal/terms is dist/legal/terms.html.
  test('serves a pre-rendered page for its path before falling back to the shell', () => {
    expect(siteConf).toContain('try_files $uri $uri.html /index.html;');
  });
});

/** #740: production is indexed, staging is not. */
describe('crawl control', () => {
  test('robots.txt allows every public page and declares the sitemap on production', () => {
    for (const page of PUBLIC_PAGES) {
      const disallowed = robots.split('\n').filter((line) => line.startsWith('Disallow: ')).map((line) => line.slice(10));
      expect(disallowed.some((prefix) => page.startsWith(prefix))).toBe(false);
    }
    expect(robots).toContain('Sitemap: https://pagivore.fr/sitemap.xml');
  });

  test('robots.txt keeps the screens of the application out', () => {
    for (const path of ['/collection', '/settings', '/detail/', '/api/', '/auth/']) {
      expect(robots).toContain(`Disallow: ${path}`);
    }
  });

  test('the chart keeps any instance but production out of the index', () => {
    expect(chartWeb).toMatch(/if not \.Values\.web\.indexable[\s\S]*location = \/robots\.txt[^\n]*Disallow: \//);
    expect(chartWeb).toMatch(/environment-headers\.conf: \|\s*add_header X-Robots-Tag "noindex, nofollow" always;/);
  });
});
