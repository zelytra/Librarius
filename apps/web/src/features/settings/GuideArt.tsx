import type { ReactNode } from 'react';
import type { TFunction } from 'i18next';
import styles from './GuideArt.module.css';

export type GuideDevice = 'iphone' | 'android' | 'computer';
export type GuideStep = 'copy' | 'open' | 'add' | 'manage' | 'edit' | 'run' | 'send' | 'bar' | 'drag';

/**
 * The pictures of the Mangacollec guide (#839): the part of the screen each step happens on, with
 * what to touch ringed in the accent. Drawn rather than photographed: they follow the theme and
 * the language, weigh a few hundred bytes, and stay right when a browser moves a pixel. The button
 * names are the ones Apple's and Google's own help pages give.
 */

const W = 320;
const H = 168;

function Label({ x, y, children, tone, anchor }: { x: number; y: number; children: ReactNode; tone?: 'soft' | 'on' | 'strong'; anchor?: 'middle' | 'end' }) {
  const cls = tone === 'soft' ? styles.soft : tone === 'on' ? styles.on : tone === 'strong' ? styles.strong : styles.label;
  return (
    <text x={x} y={y} className={cls} textAnchor={anchor}>
      {children}
    </text>
  );
}

/** What to touch: a soft patch and a ring around it. */
function Target({ x, y, w, h, r = 10 }: { x: number; y: number; w: number; h: number; r?: number }) {
  return <rect x={x} y={y} width={w} height={h} rx={r} className={styles.target} />;
}

function Panel({ x, y, w, h, r = 12 }: { x: number; y: number; w: number; h: number; r?: number }) {
  return <rect x={x} y={y} width={w} height={h} rx={r} className={styles.panel} />;
}

/** The covers of a collection page, faded: where the reader is, not what they look for. */
function Covers({ y, count = 6 }: { y: number; count?: number }) {
  return (
    <g className={styles.cover}>
      {Array.from({ length: count }, (_, i) => (
        <rect key={i} x={20 + i * 48} y={y} width={38} height={54} rx={4} />
      ))}
    </g>
  );
}

const glyph = {
  share: 'M0 -8V5M-4 -4L0 -8L4 -4M-6 -1H-8V9H8V-1H6',
  back: 'M3 -7L-4 0L3 7',
  forward: 'M-3 -7L4 0L-3 7',
  star: 'M0 -8L2.4 -2.6L8 -2L3.8 1.9L5 7.6L0 4.7L-5 7.6L-3.8 1.9L-8 -2L-2.4 -2.6Z',
  book: 'M0 -5C-3 -7 -6 -7 -9 -6V6C-6 5 -3 5 0 7C3 5 6 5 9 6V-6C6 -7 3 -7 0 -5V7',
  note: 'M-7 -7H7V7H-7ZM-4 -2H4M-4 2H2',
  close: 'M-5 -5L5 5M5 -5L-5 5',
};

function Glyph({ x, y, name }: { x: number; y: number; name: keyof typeof glyph }) {
  return <path d={glyph[name]} transform={`translate(${x} ${y})`} className={styles.glyph} />;
}

/** Safari's own icon, a compass: a dial and a needle. */
function Compass({ x, y }: { x: number; y: number }) {
  return (
    <g transform={`translate(${x} ${y})`} className={styles.glyph}>
      <circle r={10} />
      <path d="M5 -5L-1.8 -1.8L-5 5L1.8 1.8Z" />
    </g>
  );
}

function Dots({ x, y }: { x: number; y: number }) {
  return (
    <g className={styles.dots}>
      {[-5, 0, 5].map((dy) => (
        <circle key={dy} cx={x} cy={y + dy} r={1.7} />
      ))}
    </g>
  );
}

function Address({ x, y, w, text, tone }: { x: number; y: number; w: number; text: string; tone?: 'strong' }) {
  return (
    <>
      <rect x={x} y={y} width={w} height={28} rx={14} className={styles.field} />
      <Label x={x + 16} y={y + 18} tone={tone ?? 'soft'}>
        {text}
      </Label>
    </>
  );
}

/** A form row: the field's name when it has one, and what it must hold. */
function Field({ y, name, value }: { y: number; name?: string; value: string }) {
  return (
    <>
      {name && (
        <Label x={28} y={y + 12} tone="soft">
          {name}
        </Label>
      )}
      <Target x={20} y={name ? y + 18 : y} w={280} h={34} />
      <Label x={32} y={(name ? y + 18 : y) + 22} tone="strong">
        {value}
      </Label>
    </>
  );
}

/** Safari's favourites, shown under the finger when the address bar is touched. */
function Favorites({ t, chosen }: { t: TFunction<'mangacollecGuide'>; chosen: string }) {
  return (
    <>
      <Label x={20} y={26} tone="strong">
        {t('art.favorites')}
      </Label>
      <Target x={12} y={36} w={98} h={74} r={14} />
      <rect x={41} y={44} width={40} height={40} rx={10} className={styles.accent} />
      <path d={glyph.book} transform="translate(61 64)" className={styles.glyphOn} />
      <Label x={61} y={101} anchor="middle">
        {chosen}
      </Label>
      <g className={styles.cover}>
        {[132, 196, 260].map((x) => (
          <rect key={x} x={x} y={44} width={40} height={40} rx={10} />
        ))}
      </g>
    </>
  );
}

function Browser({ children, address }: { children?: ReactNode; address: string }) {
  return (
    <>
      <Panel x={12} y={10} w={296} h={150} />
      <Glyph x={30} y={29} name="back" />
      <Glyph x={48} y={29} name="forward" />
      <Address x={64} y={15} w={232} text={address} />
      <path d="M12 48H308M12 78H308" className={styles.rule} />
      {children}
    </>
  );
}

function Key({ x, w, children }: { x: number; w: number; children: ReactNode }) {
  return (
    <>
      <rect x={x} y={98} width={w} height={36} rx={8} className={styles.field} />
      <Label x={x + w / 2} y={121} anchor="middle" tone="strong">
        {children}
      </Label>
    </>
  );
}

const CODE = 'javascript:(async%20func…';
// The shortcut's keys, engraved the same on every keyboard.
const CTRL = 'Ctrl';
const LETTER = 'B';

function scene(device: GuideDevice, step: GuideStep, t: TFunction<'mangacollecGuide'>): ReactNode {
  const chip = (x: number, y: number) => (
    <>
      <rect x={x} y={y} width={84} height={24} rx={8} className={styles.accent} />
      <Label x={x + 42} y={y + 16} anchor="middle" tone="on">
        {t('bookmark')}
      </Label>
    </>
  );

  switch (step) {
    case 'copy':
      return null;
    case 'open':
      if (device === 'iphone') {
        return (
          <>
            <Covers y={18} />
            <Label x={20} y={92} tone="strong">
              {t('art.page')}
            </Label>
            <Panel x={12} y={108} w={296} h={50} r={25} />
            <Glyph x={42} y={133} name="back" />
            <Glyph x={92} y={133} name="forward" />
            <Glyph x={212} y={133} name="share" />
            <Target x={250} y={113} w={48} h={40} r={20} />
            <Compass x={274} y={133} />
          </>
        );
      }
      if (device === 'android') {
        return (
          <>
            <Glyph x={26} y={28} name="close" />
            <Label x={48} y={33} tone="soft">
              {t('art.address')}
            </Label>
            <Target x={276} y={10} w={34} h={36} r={12} />
            <Dots x={293} y={28} />
            <Panel x={96} y={52} w={212} h={104} />
            <Label x={114} y={78}>
              {t('art.find')}
            </Label>
            <Target x={104} y={92} w={196} h={36} />
            <Label x={114} y={115} tone="strong">
              {t('art.openInChrome')}
            </Label>
          </>
        );
      }
      return null;
    case 'add':
      return device === 'iphone' ? (
        <>
          <Panel x={12} y={8} w={102} h={40} r={20} />
          <Glyph x={34} y={28} name="share" />
          <Label x={50} y={33}>
            {t('art.share')}
          </Label>
          <Panel x={12} y={58} w={296} h={102} />
          <Glyph x={36} y={76} name="book" />
          <Label x={58} y={80}>
            {t('art.addBookmark')}
          </Label>
          <Target x={18} y={92} w={284} h={34} />
          <Glyph x={36} y={109} name="star" />
          <Label x={58} y={114} tone="strong">
            {t('art.addFavorite')}
          </Label>
          <Glyph x={36} y={142} name="note" />
          <Label x={58} y={147}>
            {t('art.quickNote')}
          </Label>
        </>
      ) : (
        <>
          <Address x={12} y={12} w={256} text={t('art.address')} />
          <Dots x={293} y={26} />
          <Panel x={96} y={48} w={212} h={110} />
          <Glyph x={122} y={72} name="forward" />
          <Target x={148} y={54} w={40} h={36} r={12} />
          <Glyph x={168} y={72} name="star" />
          <Glyph x={214} y={72} name="note" />
          <path d="M96 96H308" className={styles.rule} />
          <Label x={114} y={118}>
            {t('art.newTab')}
          </Label>
          <Label x={114} y={144}>
            {t('art.favorites')}
          </Label>
        </>
      );
    case 'manage':
      return device === 'iphone' ? (
        <>
          <Favorites t={t} chosen={t('art.page')} />
          <Panel x={122} y={54} w={168} h={74} />
          <Target x={128} y={59} w={156} h={32} />
          <Label x={142} y={80} tone="strong">
            {t('art.edit')}
          </Label>
          <Label x={142} y={114}>
            {t('art.delete')}
          </Label>
          <Address x={12} y={134} w={296} text={t('art.address')} />
        </>
      ) : (
        <>
          <Label x={20} y={28} tone="strong">
            {t('art.favorites')}
          </Label>
          <Panel x={12} y={42} w={296} h={44} />
          <Glyph x={36} y={64} name="star" />
          <Label x={58} y={69}>
            {t('art.page')}
          </Label>
          <Target x={272} y={46} w={32} h={36} r={12} />
          <Dots x={288} y={64} />
          <Panel x={136} y={92} w={172} h={68} />
          <Target x={142} y={97} w={160} h={30} />
          <Label x={156} y={117} tone="strong">
            {t('art.edit')}
          </Label>
          <Label x={156} y={148}>
            {t('art.delete')}
          </Label>
        </>
      );
    case 'edit':
      return device === 'iphone' ? (
        <>
          <Label x={20} y={30} tone="strong">
            {t('art.edit')}
          </Label>
          <Target x={196} y={10} w={104} h={32} r={16} />
          <Label x={248} y={31} anchor="middle" tone="strong">
            {t('art.save')}
          </Label>
          <Field y={62} value={t('bookmark')} />
          <Field y={108} value={CODE} />
        </>
      ) : (
        <>
          <Glyph x={28} y={20} name="back" />
          <Label x={46} y={25} tone="strong">
            {t('art.edit')}
          </Label>
          <Field y={38} name={t('art.name')} value={t('bookmark')} />
          <Field y={100} name={t('art.url')} value={CODE} />
        </>
      );
    case 'run':
      if (device === 'iphone') {
        return (
          <>
            <Favorites t={t} chosen={t('bookmark')} />
            <Address x={12} y={130} w={296} text={t('art.address')} />
          </>
        );
      }
      if (device === 'android') {
        return (
          <>
            <Address x={12} y={14} w={296} text={`${t('bookmark')}|`} tone="strong" />
            <Panel x={12} y={54} w={296} h={100} />
            <Target x={18} y={60} w={284} h={42} />
            <path d={glyph.star} transform="translate(40 81)" className={styles.starOn} />
            <Label x={62} y={78} tone="strong">
              {t('bookmark')}
            </Label>
            <Label x={62} y={94} tone="soft">
              {CODE.slice(0, 20)}
            </Label>
            <path d="M62 122H250M62 138H200" className={styles.rule} />
          </>
        );
      }
      return (
        <Browser address={t('art.address')}>
          <Target x={20} y={49} w={96} h={28} />
          {chip(26, 51)}
          <Covers y={92} />
        </Browser>
      );
    case 'bar':
      return (
        <Browser address={t('art.address')}>
          <Target x={16} y={50} w={288} h={26} r={8} />
          <Key x={62} w={52}>
            {CTRL}
          </Key>
          <Key x={126} w={60}>
            {t('art.shift')}
          </Key>
          <Key x={198} w={44}>
            {LETTER}
          </Key>
        </Browser>
      );
    case 'drag':
      return (
        <Browser address={t('bookmark')}>
          <Target x={16} y={50} w={288} h={26} r={8} />
          {chip(118, 122)}
          <path d="M160 116C160 100 150 92 128 84M128 84L139 82M128 84L133 94" className={styles.arrow} />
        </Browser>
      );
    case 'send':
      return (
        <>
          <Label x={20} y={28} tone="strong">
            {t('art.page')}
          </Label>
          <Covers y={42} />
          <Panel x={40} y={84} w={240} h={72} r={18} />
          <Target x={58} y={94} w={204} h={52} r={26} />
          <rect x={64} y={100} width={192} height={40} rx={20} className={styles.accent} />
          <Label x={160} y={125} anchor="middle" tone="on">
            {t('art.send')}
          </Label>
        </>
      );
  }
}

/**
 * One step's picture. Decorative: the step's own words say everything it shows. A step done on
 * Pagivore's own screen has none — its real button is right there.
 */
export function GuideArt({ device, step, t }: { device: GuideDevice; step: GuideStep; t: TFunction<'mangacollecGuide'> }) {
  const drawn = scene(device, step, t);
  return drawn === null ? null : (
    <svg viewBox={`0 0 ${W} ${H}`} className={styles.art} aria-hidden="true" focusable="false">
      {drawn}
    </svg>
  );
}
