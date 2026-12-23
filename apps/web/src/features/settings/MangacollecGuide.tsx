import { useEffect, useRef, useState } from 'react';
import i18n from 'i18next';
import { useTranslation } from 'react-i18next';
import { Button, Segmented } from '../../shared/ui/primitives';
import { Icon } from '../../shared/ui/Icon';
import buttonStyles from '../../shared/ui/primitives.module.css';
import { bookmarkletHref } from './collector';
import { GuideArt, type GuideDevice, type GuideStep } from './GuideArt';
import fr from './mangacollecGuide.fr.json';
import en from './mangacollecGuide.en.json';
import styles from './MangacollecGuide.module.css';

// The guide's words ride with this lazy chunk, as a namespace of their own (#663).
i18n.addResourceBundle('fr', 'mangacollecGuide', fr, true, true);
i18n.addResourceBundle('en', 'mangacollecGuide', en, true, true);

const PHONE: GuideStep[] = ['copy', 'open', 'add', 'manage', 'edit', 'run', 'send'];
const STEPS: Record<GuideDevice, GuideStep[]> = {
  iphone: PHONE,
  android: PHONE,
  computer: ['bar', 'drag', 'open', 'run', 'send'],
};

/** The device in hand. An iPad calls itself a Mac: only its touch screen tells them apart. */
function currentDevice(): GuideDevice {
  const agent = navigator.userAgent;
  if (/android/i.test(agent)) return 'android';
  if (/iphone|ipad|ipod/i.test(agent) || (/macintosh/i.test(agent) && navigator.maxTouchPoints > 1)) return 'iphone';
  return 'computer';
}

/** Whether Pagivore was opened from its home-screen icon, rather than in a browser tab. */
function isInstalled(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches ?? false;
}

/**
 * The link that opens a member's page in the browser. The Mangacollec app takes over every plain
 * link to one, on iPhone and on Android (#841), so a phone's link names the browser: Safari's own
 * scheme — not documented by Apple, hence the address to type shown under the button — or an
 * intent for Chrome, which Chrome keeps for itself.
 */
function openLink(device: GuideDevice, page: string): string {
  if (device === 'iphone') return `x-safari-https://${page}`;
  if (device === 'android') {
    const fallback = encodeURIComponent(`https://${page}`);
    return `intent://${page}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${fallback};end`;
  }
  return `https://${page}`;
}

/**
 * Importing from Mangacollec on the web (#839): the site has no export, so a bookmark reads the
 * collection on the reader's own page and sends it here. Readers did not understand how to set
 * one up: every step is shown, with a picture, for the device in hand.
 */
export function MangacollecGuide() {
  const { t } = useTranslation('mangacollecGuide');
  const [current] = useState(currentDevice);
  const [device, setDevice] = useState(current);
  const [pseudo, setPseudo] = useState('');
  const [copy, setCopy] = useState<'done' | 'failed' | null>(null);
  const [bookmark] = useState(bookmarkletHref);

  // React refuses a `javascript:` URL in `href` — rightly, for anything built from data — so
  // this one, a constant of our own code, is set on the element directly.
  const bookmarkLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => bookmarkLink.current?.setAttribute('href', bookmark), [bookmark, device]);

  // On Android an installed app opens other sites in a window that has no bookmarks: the reader
  // must leave it for the browser. In a browser tab, and with Safari's scheme, there is none.
  const opensWindow = device === 'android' && (device !== current || isInstalled());

  async function copyBookmark() {
    try {
      await navigator.clipboard.writeText(bookmark);
      setCopy('done');
    } catch {
      setCopy('failed');
    }
  }

  function action(step: GuideStep) {
    if (step === 'copy') {
      return (
        <>
          <Button variant="primary" onClick={() => void copyBookmark()}>
            <Icon name="bookmark_add" size={18} color="var(--on-accent-fill)" />
            {t('copy')}
          </Button>
          {copy === 'done' && (
            <p className={styles.done} role="status">
              {t('copied')}
            </p>
          )}
          {copy === 'failed' && (
            <p className={styles.failed} role="alert">
              {t('copyFailed')}
            </p>
          )}
        </>
      );
    }
    if (step === 'drag') {
      return (
        <a
          ref={bookmarkLink}
          draggable
          onClick={(e) => e.preventDefault()}
          className={`${buttonStyles.button} ${buttonStyles.primary} ${styles.bookmark}`}
        >
          {t('bookmark')}
        </a>
      );
    }
    if (step === 'open') {
      const name = pseudo.trim();
      const page = `mangacollec.com/user/${encodeURIComponent(name)}/collection`;
      return (
        <>
          <input
            value={pseudo}
            onChange={(e) => setPseudo(e.target.value)}
            placeholder={t('pseudo')}
            aria-label={t('pseudo')}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            className={styles.input}
          />
          {name ? (
            <a
              href={openLink(device, `www.${page}`)}
              // Safari's scheme leaves the app by itself: a tab of its own would stay blank.
              target={device === 'iphone' ? undefined : '_blank'}
              rel="noreferrer"
              className={`${buttonStyles.button} ${buttonStyles.primary} ${styles.link}`}
            >
              {t('open')}
            </a>
          ) : (
            <Button variant="primary" disabled>
              {t('open')}
            </Button>
          )}
          {name && device !== 'computer' && <p className={styles.text}>{t(`steps.${device}.open.typed`, { page })}</p>}
        </>
      );
    }
    return null;
  }

  return (
    <div className={styles.guide}>
      <p className={styles.text}>{t('intro')}</p>
      <Segmented<GuideDevice>
        value={device}
        onChange={setDevice}
        options={(['iphone', 'android', 'computer'] as const).map((id) => ({ id, label: t(`devices.${id}`) }))}
      />
      <p className={styles.ready}>{t(`ready.${device}`)}</p>
      <ol className={styles.steps}>
        {STEPS[device].map((step, index) => (
          <li key={step} className={styles.step}>
            <h4 className={styles.heading}>
              <span className={styles.number}>{index + 1}</span>
              {t(`steps.${device}.${step}.title`)}
            </h4>
            <p className={styles.text}>{t(`steps.${device}.${step}.text`)}</p>
            {action(step)}
            {step === 'open' && opensWindow && <p className={styles.window}>{t(`steps.${device}.open.window`)}</p>}
            {(step !== 'open' || opensWindow) && <GuideArt device={device} step={step} t={t} />}
          </li>
        ))}
      </ol>
    </div>
  );
}
