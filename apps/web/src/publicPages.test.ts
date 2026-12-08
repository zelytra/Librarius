import { QueryClient } from '@tanstack/react-query';
import { describe, expect, test } from 'vitest';
import { PUBLIC_PAGES, isPublicPage, preparePublicPage } from './publicPages';

describe('public pages', () => {
  test('are the landing page and the three legal documents', () => {
    expect(PUBLIC_PAGES).toEqual(['/welcome', '/legal/terms', '/legal/privacy', '/legal/notice']);
  });

  test('a trailing slash still names the page; a screen of the application is not one', () => {
    expect(isPublicPage('/welcome/')).toBe(true);
    expect(isPublicPage('/legal/privacy')).toBe(true);
    expect(isPublicPage('/')).toBe(false);
    expect(isPublicPage('/collection')).toBe(false);
    expect(isPublicPage('/legal/unknown')).toBe(false);
  });

  test('a legal document is in the cache before its first render, in the reader’s language', async () => {
    const client = new QueryClient();
    await preparePublicPage('/legal/terms', client, 'en');
    expect(client.getQueryData<{ terms: { title: string } }>(['legal', 'en'])?.terms.title).toBe('Terms of service');
  });

  test('an unknown language falls back to the French document', async () => {
    const client = new QueryClient();
    await preparePublicPage('/legal/notice', client, 'de');
    expect(client.getQueryData(['legal', 'fr'])).toBeDefined();
  });

  test('the landing page needs nothing fetched', async () => {
    const client = new QueryClient();
    await preparePublicPage('/welcome', client, 'fr');
    expect(client.getQueryCache().getAll()).toHaveLength(0);
  });
});
