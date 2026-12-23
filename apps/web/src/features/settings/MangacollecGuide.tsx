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

// Set up once (1 to 4), then repeated for each import. One clipboard: the code is pasted before the
// address replaces it.
const PHONE: GuideStep[] = ['copy', 'add', 'manage', 'edit', 'address', 'paste', 'run', 'send'];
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

/**
 * Importing from Mangacollec on the web (#839): the site has no export, so a bookmark reads the
 * collection on the reader's own page and sends it here. Readers did not understand how to set
 * one up: every step is shown, with a picture, for the device in hand.
 *
 * <p>On a phone nothing links to the reader's Mangacollec page: its app takes over every link tapped
 * there. An address pasted in the browser's own bar never opens an app (#841).
 */
export function MangacollecGuide() {
  const { t } = useTranslation('mangacollecGuide');
  const [device, setDevice] = useState(currentDevice);
  const [pseudo, setPseudo] = useState('');
  const [copy, setCopy] = useState<{ step: GuideStep; done: boolean } | null>(null);
  const [bookmark] = useState(bookmarkletHref);

  // React refuses a `javascript:` URL in `href` — rightly, for anything built from data — so
  // this one, a constant of our own code, is set on the element directly.
  const bookmarkLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => bookmarkLink.current?.setAttribute('href', bookmark), [bookmark, device]);

  const name = pseudo.trim();
  const collection = `https://www.mangacollec.com/user/${encodeURIComponent(name)}/collection`;

  async function copyText(step: GuideStep, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopy({ step, done: true });
    } catch {
      setCopy({ step, done: false });
    }
  }

  function copied(step: GuideStep, words: string) {
    if (copy?.step !== step) return null;
    return copy.done ? (
      <p className={styles.done} role="status">
        {words}
      </p>
    ) : (
      <p className={styles.failed} role="alert">
        {t('copyFailed')}
      </p>
    );
  }

  const pseudoField = (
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
  );

  function action(step: GuideStep) {
    if (step === 'copy') {
      return (
        <>
          <Button variant="primary" onClick={() => void copyText(step, bookmark)}>
            <Icon name="bookmark_add" size={18} color="var(--on-accent-fill)" />
            {t('copy')}
          </Button>
          {copied(step, t('copied'))}
        </>
      );
    }
    if (step === 'address') {
      return (
        <>
          {pseudoField}
          <Button variant="primary" onClick={() => void copyText(step, collection)} disabled={!name}>
            {t('copyAddress')}
          </Button>
          {copied(step, t('addressCopied'))}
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
      return (
        <>
          {pseudoField}
          {name ? (
            <a
              href={collection}
              target="_blank"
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
            <p className={styles.text}>{t(`steps.${device}.${step}.text`, { host: window.location.host })}</p>
            {action(step)}
            <GuideArt device={device} step={step} t={t} />
          </li>
        ))}
      </ol>
    </div>
  );
}
