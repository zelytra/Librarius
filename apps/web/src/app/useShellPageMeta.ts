import { useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { usePageMeta } from '../shared/site/pageMeta';

/**
 * The tab title of each screen of the application, by path prefix (#741). Longest first
 * would not matter: no prefix here is a prefix of another. A screen not listed — a title,
 * a series, an author — keeps the site name until it names itself.
 */
const SCREEN_TITLES: readonly [prefix: string, key: string][] = [
  ['/collection', 'nav.collection'],
  ['/to-read', 'nav.toRead'],
  ['/discover', 'nav.discover'],
  ['/wishlist', 'nav.wishlist'],
  ['/stats', 'nav.stats'],
  ['/people', 'nav.people'],
  ['/notifications', 'notifications.title'],
  ['/achievements', 'achievements.title'],
  ['/categories', 'categories.title'],
  ['/settings', 'settings.title'],
  ['/admin', 'nav.admin'],
];

/** Every screen of the shell is a member's own: titled, and kept out of search engines. */
export function useShellPageMeta(): void {
  const { pathname } = useLocation();
  const { t } = useTranslation();
  const key = SCREEN_TITLES.find(([prefix]) => pathname.startsWith(prefix))?.[1];
  usePageMeta({ title: key ? t(key) : undefined, index: false });
}
