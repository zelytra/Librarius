import { describe, expect, test } from 'vitest';
import tokens from './tokens.css?raw';
import global from './global.css?raw';
import dialog from '../ui/dialog.module.css?raw';
import bottomNav from '../../app/BottomNav.module.css?raw';
import shell from '../../app/AppShell.module.css?raw';
import sideNav from '../../app/SideNav.module.css?raw';
import primitives from '../ui/primitives.module.css?raw';

/**
 * The motion system (#683): one set of duration and easing tokens, used by every transition
 * and every animation that plays once, and a single reduced-motion rule that stills them all.
 */

const stylesheets = import.meta.glob('../../**/*.css', { query: '?raw', import: 'default', eager: true }) as Record<
  string,
  string
>;

const DURATIONS = ['instant', 'fast', 'base', 'slow', 'deliberate'];
const EASINGS = ['standard', 'decelerate', 'accelerate', 'spring'];

/** Every `transition` and `animation` declaration of a stylesheet, comments stripped. */
function motionDeclarations(css: string): string[] {
  const code = css.replace(/\/\*[\s\S]*?\*\//g, '');
  return [...code.matchAll(/(?:^|[;{\s])(transition|animation)\s*:\s*([^;}]+)/g)].map((m) => m[2].trim());
}

describe('motion tokens', () => {
  test.each(DURATIONS)('declares --motion-duration-%s', (name) => {
    expect(tokens).toMatch(new RegExp(`--motion-duration-${name}:\\s*\\d+ms;`));
  });

  test.each(EASINGS)('declares --motion-ease-%s', (name) => {
    expect(tokens).toMatch(new RegExp(`--motion-ease-${name}:\\s*cubic-bezier\\(`));
  });

  /** A hard-coded `200ms ease-out` is how the app ended up with eleven durations and four curves. */
  test.each(Object.keys(stylesheets))('%s times every one-off motion with the tokens', (path) => {
    for (const declaration of motionDeclarations(stylesheets[path])) {
      // `none` stills a motion; a loop (spinner, shimmer) keeps its own rhythm.
      if (declaration === 'none' || /\binfinite\b/.test(declaration)) continue;
      const bare = declaration.replace(/var\(--motion-[\w-]+\)/g, '');
      expect(bare, `${path}: ${declaration}`).not.toMatch(/\d(ms|s)\b/);
      expect(bare, `${path}: ${declaration}`).not.toMatch(/\b(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)\b|cubic-bezier|steps\(/);
    }
  });
});

describe('reduced motion', () => {
  /** One net rather than a block per component: an animation added tomorrow cannot forget it. */
  test('global.css stills every animation, transition and smooth scroll', () => {
    const block = /@media \(prefers-reduced-motion: reduce\) \{([\s\S]*?)\n\}/.exec(global)?.[1] ?? '';
    expect(block).toMatch(/\*,\s*\*::before,\s*\*::after\s*\{/);
    expect(block).toMatch(/animation-duration:\s*0\.01ms\s*!important/);
    expect(block).toMatch(/animation-iteration-count:\s*1\s*!important/);
    expect(block).toMatch(/transition-duration:\s*0\.01ms\s*!important/);
    expect(block).toMatch(/scroll-behavior:\s*auto\s*!important/);
  });

  test('global.css carries no keyframes nobody uses', () => {
    for (const [, name] of global.matchAll(/@keyframes ([\w-]+)/g)) {
      expect(global, `@keyframes ${name}`).toMatch(new RegExp(`animation:[^;]*\\b${name}\\b`));
    }
  });
});

describe('entrances', () => {
  /** #685: the five hand-built dialogs compose these two classes, so they share Modal's entrance. */
  test('every dialog fades its scrim and raises its panel', () => {
    expect(dialog).toMatch(/\.scrim\s*\{[^}]*animation:[^;]*var\(--motion-duration-[\w-]+\)/);
    expect(dialog).toMatch(/\.panel\s*\{[^}]*animation:[^;]*var\(--motion-duration-[\w-]+\)/);
  });

  test('the « Plus » sheet rises from the bar', () => {
    expect(bottomNav).toMatch(/\.sheet\s*\{[^}]*animation:[^;]*var\(--motion-duration-[\w-]+\)/);
  });

  /** #684: a new screen rises into place, a screen gone back to only fades. */
  test('the shell animates a new screen and a return differently', () => {
    expect(shell).toMatch(/\.content\[data-enter='forward'\]\s*\{[^}]*animation:/);
    expect(shell).toMatch(/\.content\[data-enter='back'\]\s*\{[^}]*animation:/);
  });
});

describe('state changes', () => {
  /** #686: a tab, an entry, a chip or an option changes colour over time, not in one frame. */
  test.each([
    ['bottom bar tab', bottomNav, 'tabContent'],
    ['« Plus » entry', bottomNav, 'sheetEntry'],
    ['side navigation entry', sideNav, 'entry'],
    ['chip', primitives, 'chip'],
  ])('a %s eases its colours', (_, css, rule) => {
    expect(css).toMatch(new RegExp(`\\.${rule}\\s*\\{[^}]*transition:[^;]*(color|background)[^;]*var\\(--motion-duration-fast\\)`));
  });
});
