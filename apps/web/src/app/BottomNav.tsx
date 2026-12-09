import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation } from 'react-router';
import { useTranslation } from 'react-i18next';
import { Icon } from '../shared/ui/Icon';
import { NOTIFICATIONS_DESTINATION, SETTINGS_DESTINATION, type Destination } from './navigation';
import { readBottomBar } from '../shared/bottomBar';
import { useUnreadCount } from '../features/notifications/useUnread';
import { useAccountEntries, useNavDestinations } from './useNavDestinations';
import { ProfileEntry } from './ProfileEntry';
import { LazyFeedbackDialog } from '../shared/feedback/FeedbackButton';
import { useUnreadReports } from '../features/admin/useUnreadReports';
import styles from './BottomNav.module.css';

/**
 * The navigation of a phone, and only of a phone: `AppShell` mounts `SideNav` instead from
 * `--bp-tablet` up. Four main pages and « Plus » (#504): the sheet behind it holds every other
 * destination — the to-read pile, the stats, the achievements, the readers, the notifications,
 * the administration for an admin, the report form (#758), the settings — so the bar stays
 * compact and no page is out of reach.
 */
export function BottomNav() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const all = useNavDestinations(true);
  // The pages picked in Settings (#561), the four of #504 by default; read on every render, so
  // coming back from Settings shows the new pick.
  const picked = readBottomBar();
  const primary = all.filter((d) => picked.includes(d.to));
  const { admin, me } = useAccountEntries();
  const others = [...all.filter((d) => !picked.includes(d.to)), ...(admin ? [admin] : [])];
  const more = [...others, SETTINGS_DESTINATION];
  const profilePath = me ? `/people/${me.id}` : null;
  const unread = useUnreadCount();
  const unreadReports = useUnreadReports(admin != null);
  // What each sheet entry counts: the bell's notifications, the Admin entry's reports (#565).
  const countOf = (to: string) => (to === NOTIFICATIONS_DESTINATION.to ? unread : to === admin?.to ? unreadReports : 0);
  const labelOf = (destination: Destination) => {
    const count = countOf(destination.to);
    if (count === 0) return undefined;
    return destination.to === NOTIFICATIONS_DESTINATION.to
      ? t('notifications.bellUnread', { count })
      : t('nav.adminUnread', { count, label: t(destination.labelKey) });
  };
  const [open, setOpen] = useState(false);
  // The report form (#758): on a phone it is an entry of the sheet, not a button over the page.
  const [reporting, setReporting] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const current = more.some((d) => pathname === d.to || pathname.startsWith(`${d.to}/`)) || pathname === profilePath;

  const close = (focusBack: boolean) => {
    setOpen(false);
    if (focusBack) button.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    sheet.current?.querySelector<HTMLElement>('a')?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close(true);
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!sheet.current?.contains(target) && !button.current?.contains(target)) close(false);
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPointer);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPointer);
    };
  }, [open]);

  return (
    <>
      {open && (
        <div ref={sheet} role="dialog" aria-label={t('nav.more')} className={styles.sheet}>
          <ul className={styles.sheetList}>
            {others.map((destination) => (
              <li key={destination.to}>
                <NavLink
                  to={destination.to}
                  className={styles.sheetEntry}
                  onClick={() => close(false)}
                  aria-label={labelOf(destination)}
                >
                  {({ isActive }) => (
                    <>
                      <Icon name={destination.icon} size={22} fill={isActive} />
                      <span>{t(destination.labelKey)}</span>
                      {countOf(destination.to) > 0 && (
                        <span className={styles.badge} aria-hidden="true">
                          {countOf(destination.to) > 99 ? '99+' : countOf(destination.to)}
                        </span>
                      )}
                    </>
                  )}
                </NavLink>
              </li>
            ))}
            {/* The reader's own profile (#555), just above Settings. */}
            {me && (
              <li>
                <ProfileEntry me={me} className={styles.sheetEntry} onClick={() => close(false)} />
              </li>
            )}
            {me && (
              <li>
                <button
                  type="button"
                  className={styles.sheetEntry}
                  onClick={() => {
                    close(false);
                    setReporting(true);
                  }}
                >
                  <Icon name="bug_report" size={22} />
                  <span>{t('feedback.open')}</span>
                </button>
              </li>
            )}
            <li>
              <NavLink to={SETTINGS_DESTINATION.to} className={styles.sheetEntry} onClick={() => close(false)}>
                {({ isActive }) => (
                  <>
                    <Icon name={SETTINGS_DESTINATION.icon} size={22} fill={isActive} />
                    <span>{t(SETTINGS_DESTINATION.labelKey)}</span>
                  </>
                )}
              </NavLink>
            </li>
          </ul>
        </div>
      )}
      {reporting && <LazyFeedbackDialog onClose={() => setReporting(false)} />}
      <nav className={styles.nav}>
        {primary.map((tab) => (
          <Tab key={tab.to} destination={tab} />
        ))}
        <button
          ref={button}
          type="button"
          className={styles.tab}
          aria-expanded={open}
          aria-haspopup="dialog"
          data-current={current}
          onClick={() => setOpen((value) => !value)}
        >
          <span className={`${styles.tabContent} ${current || open ? styles.tabContentActive : ''}`}>
            {/* A dot when something is unread: the sheet's bell entry says how many (#516). */}
            {unread + unreadReports > 0 && <span className={styles.dot} aria-hidden="true" />}
            <Icon name="menu" size={25} />
            <span className={styles.label}>{t('nav.more')}</span>
          </span>
        </button>
      </nav>
    </>
  );
}

function Tab({ destination }: { destination: Destination }) {
  const { t } = useTranslation();
  return (
    <NavLink to={destination.to} end={destination.to === '/'} className={styles.tab}>
      {({ isActive }) => (
        <span className={`${styles.tabContent} ${isActive ? styles.tabContentActive : ''}`}>
          <Icon name={destination.icon} size={25} fill={isActive} />
          <span className={styles.label}>{t(destination.labelKey)}</span>
        </span>
      )}
    </NavLink>
  );
}
