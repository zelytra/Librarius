import { Suspense, useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router';
import { useShellPageMeta } from './useShellPageMeta';
import { BottomNav } from './BottomNav';
import { SideNav } from './SideNav';
import { useProfileLanguage } from './useProfileLanguage';
import { useProfilePreferences } from './useProfilePreferences';
import { usePushNotifications } from './usePushNotifications';
import { Loading } from '../shared/ui/states';
import { useViewportAtLeast } from '../shared/ui/breakpoints';
import { AchievementWatcher } from '../shared/AchievementWatcher';
import { TermsWatcher } from '../features/legal/TermsWatcher';
import { FeedbackButton } from '../shared/feedback/FeedbackButton';
import { note } from '../shared/feedback/diagnostics';
import { useScrollMemory } from './scrollMemory';
import { usePageTransition } from './pageTransition';
import styles from './AppShell.module.css';

/**
 * The bottom bar is hidden on "full screen" screens (detail, series, settings).
 *
 * It applies to the bottom bar only, and deliberately so. The reasoning behind it is a
 * phone's: the bar costs 84px of vertical room on a 900px-tall frame, and Detail carries
 * its own back button, so a screen the reader has opened *into* takes the whole height.
 * None of that holds beside a side navigation — it costs horizontal room, of which a wide
 * viewport has plenty; hiding it would shift the whole page sideways the moment a cover is
 * clicked and hand the reader browser-back as their only way out of Detail. The side
 * navigation is therefore persistent, on every route.
 */
const HIDDEN_NAV_PREFIXES = ['/detail', '/series', '/settings'];

export function AppShell() {
  const location = useLocation();
  // Back to a screen, the scroll is where it was left (#600).
  const content = useRef<HTMLElement>(null);
  useScrollMemory(content);
  // A new screen eases in rather than cutting from the last one (#684).
  usePageTransition(content);
  // Once the profile is loaded, the account's saved language drives the interface (#75).
  useProfileLanguage();
  useProfilePreferences();
  usePushNotifications();
  // The tab title of each screen, and none of them in search results (#741).
  useShellPageMeta();
  // Exactly one navigation is mounted: the bar is replaced past --bp-tablet, not stacked
  // with the column or hidden by CSS while still in the accessibility tree.
  const wide = useViewportAtLeast('tablet');
  const showBottomNav = !HIDDEN_NAV_PREFIXES.some((p) => location.pathname.startsWith(p));
  // The screens visited go to the log a report carries (#489).
  useEffect(() => note(`→ ${location.pathname}${location.search}`), [location.pathname, location.search]);

  return (
    <div className={styles.viewport}>
      {/* Column with the bar under the page, row with the navigation beside it. The
          class comes from the same breakpoint that decided which navigation to render —
          `AppShell.module.css` still holds no media query of its own. */}
      <div className={wide ? `${styles.frame} ${styles.frameSideNav}` : styles.frame}>
        {wide && <SideNav />}
        <main ref={content} className={`scroll-x ${styles.content}`}>
          {/* The screens behind the routes are code split (see App.tsx): this boundary
              covers the moment their chunk is on the wire, and sits inside the frame so
              the navigation does not disappear during the fetch. */}
          <Suspense fallback={<Loading />}>
            <Outlet />
          </Suspense>
        </main>
        {!wide && showBottomNav && <BottomNav />}
      </div>
      {/* Asks a member to accept the terms in force before anything else (#74). */}
      <TermsWatcher />
      {/* Announces the achievements a write unlocked (#287). */}
      <AchievementWatcher />
      {/* Report a problem from any screen (#489). Floating beside the side navigation only: on a
          phone it covered buttons and cards (#758), and the « Plus » sheet carries it there. */}
      {wide && <FeedbackButton />}
    </div>
  );
}
