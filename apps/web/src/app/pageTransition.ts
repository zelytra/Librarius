import { useLayoutEffect, useRef, type RefObject } from 'react';
import { useLocation, useNavigationType } from 'react-router';

/**
 * Marks the shell's scrolling area with the way the reader arrived on the screen it now shows
 * (#684): `data-enter="forward"` for a link, a tab, a redirect; `back` for a return. The
 * stylesheet animates each (AppShell.module.css) with the motion tokens, so the timing lives
 * in one place and the reduced-motion net in global.css stills it.
 *
 * <p>Keyed on the path: a filter or a search writes the query string, and the reader is still
 * on the same screen. The first screen of the session is not animated — it is the app opening.
 */
export function usePageTransition(area: RefObject<HTMLElement | null>): void {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const previous = useRef(pathname);

  // Before paint, so the new screen's first frame is already the animation's first frame.
  useLayoutEffect(() => {
    const element = area.current;
    if (!element || previous.current === pathname) return;
    previous.current = pathname;
    // Taken off and read back so the same value set twice in a row restarts the animation.
    element.removeAttribute('data-enter');
    void element.offsetWidth;
    element.setAttribute('data-enter', navigationType === 'POP' ? 'back' : 'forward');
  }, [area, pathname, navigationType]);
}
