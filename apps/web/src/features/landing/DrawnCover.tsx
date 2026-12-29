import type { ReactNode } from 'react';
import styles from './DrawnCover.module.css';

/**
 * The covers of the landing pictures (#860). Flat pastel blocks are what the application draws
 * when a book has *no* cover, so a page showing six of them advertised its worst case. The books
 * stay invented, hence covers drawn here rather than borrowed from a publisher.
 *
 * Inline SVG: a few hundred bytes each, in this screen's own chunk. A printed cover does not
 * follow the theme, so its colours are its own, like the ones of `coverPalette.ts`.
 */
export type DrawnBook = 'series' | 'shelf1' | 'shelf2' | 'shelf3' | 'shelf4' | 'shelf5' | 'now';

interface Art {
  /** Where the title is set: on the empty part of the drawing. */
  title: 'top' | 'bottom';
  ink: string;
  paper: string;
  drawing: ReactNode;
}

const ART: Record<DrawnBook, Art> = {
  // Wind over a low sun.
  series: {
    title: 'bottom',
    ink: '#fbf1dc',
    paper: '#1f4e54',
    drawing: (
      <>
        <circle cx="46" cy="30" r="13" fill="#e8874a" />
        <g fill="none" stroke="#fbf1dc" strokeWidth="1.6" strokeLinecap="round">
          <path d="M-4 24C14 14 24 34 42 24S66 18 74 22" />
          <path d="M-4 34C12 24 26 44 44 34S64 28 74 32" opacity=".75" />
          <path d="M-4 44C16 34 28 54 46 44S66 38 74 42" opacity=".5" />
        </g>
        <path d="M0 62L16 46L28 58L42 44L68 64V100H0Z" fill="#16393e" />
      </>
    ),
  },
  // Contour lines, and the route across them.
  shelf1: {
    title: 'top',
    ink: '#3b2a1a',
    paper: '#e9d3a6',
    drawing: (
      <>
        <g fill="none" stroke="#b0763f" strokeWidth="1">
          <path d="M8 74C8 56 22 48 36 50S62 58 60 74S46 96 32 95S8 92 8 74Z" />
          <path d="M15 74C15 61 25 55 36 57S54 63 53 74S43 89 32 88S15 87 15 74Z" />
          <path d="M23 74C23 66 29 62 36 63S46 68 45 74S39 82 33 81S23 80 23 74Z" />
        </g>
        <path d="M4 92L20 78L34 73L50 60L66 54" fill="none" stroke="#a5382a" strokeWidth="1.6" strokeDasharray="3 2.4" />
        <path d="M31 70L37 76M37 70L31 76" stroke="#a5382a" strokeWidth="2" strokeLinecap="round" />
      </>
    ),
  },
  // Islands and their reflections.
  shelf2: {
    title: 'top',
    ink: '#f4f7f2',
    paper: '#2f6f9f',
    drawing: (
      <>
        <rect y="58" width="68" height="42" fill="#24587f" />
        <path d="M4 58C8 46 18 44 24 58Z" fill="#f0c66b" />
        <path d="M20 58C28 36 44 36 52 58Z" fill="#e59a5c" />
        <path d="M48 58C52 50 60 50 64 58Z" fill="#f0c66b" />
        <g stroke="#f4f7f2" strokeLinecap="round" opacity=".55">
          <path d="M24 66H48M28 73H44M6 69H14M52 71H62M32 80H40" />
        </g>
      </>
    ),
  },
  // Towers of glass, one lit.
  shelf3: {
    title: 'bottom',
    ink: '#20303a',
    paper: '#dfe9e6',
    drawing: (
      <>
        <g fill="#8fb8b4">
          <path d="M6 66V34L16 28V66Z" />
          <path d="M44 66V24L54 18V66Z" />
          <path d="M56 66V40L64 36V66Z" />
        </g>
        <path d="M18 66V16L30 8V66Z" fill="#5d9391" />
        <path d="M30 66V8L42 20V66Z" fill="#f2b84b" />
        <path d="M18 28L30 20M18 40L30 32M18 52L30 44M30 20L42 32M30 32L42 44M30 44L42 56" stroke="#dfe9e6" strokeWidth=".9" />
        <path d="M0 66H68" stroke="#20303a" strokeWidth="1.4" />
      </>
    ),
  },
  // A moon, and ink running down from the night.
  shelf4: {
    title: 'bottom',
    ink: '#f3ead7',
    paper: '#6b2f4a',
    drawing: (
      <>
        <path
          d="M0 0H68V34C64 34 64 46 60 46S56 30 51 30S47 56 42 56S38 36 33 36S29 48 25 48S21 32 16 32S12 58 7 58S4 40 0 40Z"
          fill="#1b1a2e"
        />
        <path d="M40 8A10 10 0 1 0 47 24A11 11 0 0 1 40 8Z" fill="#f3ead7" />
        <g fill="#f3ead7">
          <circle cx="14" cy="12" r="1" />
          <circle cx="24" cy="22" r=".8" />
          <circle cx="57" cy="10" r=".9" />
        </g>
      </>
    ),
  },
  // The lamp, and the only light left.
  shelf5: {
    title: 'top',
    ink: '#fff4df',
    paper: '#c2492f',
    drawing: (
      <>
        <path d="M34 50L-6 34V62Z" fill="#f7c873" opacity=".85" />
        <path d="M0 88C14 80 22 90 36 86S58 80 68 86V100H0Z" fill="#5d1f1a" />
        <path d="M29 88L31 54H37L39 88Z" fill="#fff4df" />
        <path d="M30 70H38L38.5 78H29.5Z" fill="#5d1f1a" />
        <path d="M30 54V46H38V54Z" fill="#f7c873" />
        <path d="M28.5 46L34 40L39.5 46Z" fill="#5d1f1a" />
      </>
    ),
  },
  // Tides, one over the other, under a pale moon.
  now: {
    title: 'top',
    ink: '#f2f6f4',
    paper: '#233a5e',
    drawing: (
      <>
        <circle cx="34" cy="50" r="11" fill="#f1dfb5" />
        <path d="M0 58C10 50 18 64 30 58S52 50 68 58V100H0Z" fill="#3f7c94" />
        <path d="M0 70C12 62 22 76 36 70S56 62 68 70V100H0Z" fill="#2c5f7d" />
        <path d="M0 83C12 75 22 89 36 83S56 75 68 83V100H0Z" fill="#1a2c49" />
      </>
    ),
  },
};

/** A book of the landing pictures: its drawing, its title, and the counters laid over it. */
export function DrawnCover({ book, title, children }: { book: DrawnBook; title: string; children?: ReactNode }) {
  const { ink, paper, drawing, title: at } = ART[book];
  return (
    <div className={styles.cover} style={{ background: paper }}>
      <svg viewBox="0 0 68 100" preserveAspectRatio="xMidYMid slice" className={styles.art} aria-hidden="true">
        {drawing}
      </svg>
      <span className={`${styles.title} ${at === 'top' ? styles.top : styles.bottom}`} style={{ color: ink }}>
        {title}
      </span>
      {children}
    </div>
  );
}
