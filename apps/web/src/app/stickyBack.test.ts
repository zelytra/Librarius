import { describe, expect, test } from 'vitest';
import css from '../shared/styles/global.css?raw';

// Every screen with a back button, read as written (#592).
const screens = import.meta.glob('../features/**/*Page.tsx', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/**
 * #592: on a phone the back button scrolled away with the page, and the reader had to scroll
 * all the way up to leave. The row holding it sticks to the top of the screen.
 */
describe('the back button', () => {
  test('sticks to the top of the screen', () => {
    expect(css).toMatch(/\.sticky-header\s*\{[^}]*position:\s*sticky;[^}]*top:\s*0;[^}]*background:\s*var\(--bg\)/);
  });

  /**
   * #758: floating alone, the button covered the first volume titles and the edition cards as
   * they scrolled under it. It rides a bar of the page's own background, blurred, edge to edge.
   */
  test('rides a bar of its own rather than floating over the content', () => {
    const rule = /\.sticky-back\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/position:\s*sticky/);
    expect(rule).toMatch(/top:\s*0/);
    expect(rule).toMatch(/background:\s*color-mix\(in srgb, var\(--bg\)/);
    expect(rule).toMatch(/backdrop-filter:\s*blur/);
    expect(rule).toMatch(/margin-inline:\s*calc\(-1 \* var\(--screen-pad-x\)\)/);
    expect(rule).not.toMatch(/pointer-events:\s*none/);
  });

  /**
   * #864: over a coloured header, at the top of the page, the bar cut a paler rectangle out of
   * the colour. Its tint now comes in with the first pixels scrolled; a browser without
   * scroll-driven animations keeps the plain bar of the rule above.
   */
  test('takes its tint from the scroll, so it is invisible at the top of a coloured header', () => {
    const block = /@supports \(animation-timeline: scroll\(\)\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(block).toMatch(/\.sticky-back\s*\{[^}]*background:\s*transparent/);
    expect(block).toMatch(/animation:\s*sticky-back-tint var\(--motion-ease-standard\) both/);
    // After the shorthand, which would reset it.
    expect(block).toMatch(/animation:[^}]*animation-timeline:\s*scroll\(\)/);
    expect(css).toMatch(/@keyframes sticky-back-tint/);
  });

  // The icon button in a screen's header, not the « Retour » of an error state.
  const BACK = "aria-label={t('common.back')}";
  const withBack = Object.entries(screens).filter(([, source]) => source.includes(BACK));

  test('is found on the screens that have one', () => {
    expect(withBack.length).toBeGreaterThanOrEqual(11);
  });

  test.each(withBack.map(([path, source]) => [path.replace('../features/', ''), source]))(
    'rides a sticky row on %s',
    (_, source) => {
      const at = source.indexOf(BACK);
      const row = source.lastIndexOf('<div', at);
      expect(source.slice(row, at)).toMatch(/sticky-(header|back)/);
    },
  );
});
