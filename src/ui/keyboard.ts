// The on-screen keyboard, for every screen (WM, 15 Dec 2026: it never covers a typed field or its button).
// A phone's keyboard covers the foot of the page without resizing it, so the page says where what's left is:
//   --kb-inset      how much of the page's foot is covered
//   --vv-top        where the part on show starts: iOS slides the page to keep the field in view
//   --vv-height     how tall it is
//   html[data-keyboard]   'up', or 'short' when little is left above it
// Some Android browsers shrink the page itself instead (those inside other apps; Firefox before version 132): nothing is
// covered, but no more is left.
// The rules that use them: a round's typed answer and its dock (styles.css), the windows (beta.css), the
// sheets and the two search lists (shell.css).
import { useEffect } from 'react';

/** Below this, a round's typed answer drops to its tightest layout (an iPhone SE has 365 px over a plain keyboard). */
const SHORT = 330;

/** A page that loses more than this while someone types lost it to the keyboard: a browser's own bars take about 110 px. */
const SHRUNK = 160;

/** A window's own scroll follows the field: its room shrinks after iOS has scrolled to it. */
const keepFieldInView = (): void => {
  const field = document.activeElement;
  if (!(field instanceof HTMLInputElement) || !field.closest('.sheet, .join-overlay')) return;
  (field.closest('.field') ?? field).scrollIntoView({ block: 'nearest' });
};

/** Run once, by Root. */
export const useKeyboard = (): void => {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const root = document.documentElement;
    const touch = window.matchMedia('(pointer: coarse)');
    let height = 0;
    let width = 0;
    let tallest = 0; // the page at this width with no keyboard
    const update = (): void => {
      // The page's own height: iOS 17 shrinks innerHeight along with the keyboard, clientHeight stays whole.
      const full = Math.max(window.innerHeight, root.clientHeight);
      tallest = root.clientWidth === width ? Math.max(tallest, full) : full;
      width = root.clientWidth;
      const shrunk = touch.matches && tallest - full > SHRUNK && document.activeElement instanceof HTMLInputElement;
      root.style.setProperty('--kb-inset', `${Math.round(Math.max(0, full - vv.height - vv.offsetTop))}px`);
      root.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
      root.style.setProperty('--vv-height', `${Math.round(vv.height)}px`);
      // Layouts that shrink for the keyboard key off this, not focus: a focused field with no keyboard
      // (a hardware keyboard, or focus set by the page) shouldn't cost the outline its space (Gate 3, R3-3).
      // The keyboard's height, whatever the visual viewport's pan (offsetTop) — iOS pans it while typing.
      // Pinch-zoom also shrinks the visual viewport: not a keyboard (Gate 3, R6-1).
      const up = vv.scale <= 1.01 && (full - vv.height > 80 || shrunk);
      if (up) root.dataset.keyboard = vv.height < SHORT ? 'short' : 'up';
      else delete root.dataset.keyboard;
      if (up && vv.height !== height) keepFieldInView();
      height = vv.height;
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      for (const name of ['--kb-inset', '--vv-top', '--vv-height']) root.style.removeProperty(name);
      delete root.dataset.keyboard;
    };
  }, []);
};
