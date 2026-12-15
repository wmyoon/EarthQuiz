// The map's share of a phone screen is the screen less a fixed reserve for the question and the controls.
// A long place name ("Bosnia and Herzegovina") wraps the question onto a second line and the page then
// scrolled by that line (21 px at 375×548; WM, 9 Dec 2026). This measures what's actually on screen and
// takes any overflow back off the map, so the whole question fits whatever the name.
import { useEffect, useState } from 'react';

/**
 * Pixels to take off the map so the page doesn't scroll. Only while `active` (a question being answered):
 * once the answer is shown it holds still, so the reveal never moves the map.
 */
export const useOverflowTrim = (active: boolean): number => {
  const [trim, setTrim] = useState(0);
  useEffect(() => {
    if (!active || typeof ResizeObserver === 'undefined') return undefined;
    const check = (): void => {
      const over = document.documentElement.scrollHeight - window.innerHeight;
      // Give back room when there's slack, take it when there's overflow; settles at 0 overflow or no trim.
      setTrim((t) => Math.max(0, Math.round(t + over)));
    };
    // It also checks once on starting; a check of our own as well would take the same overflow off twice.
    const observer = new ResizeObserver(check);
    observer.observe(document.body);
    window.addEventListener('resize', check);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', check);
    };
  }, [active]);
  return trim;
};
