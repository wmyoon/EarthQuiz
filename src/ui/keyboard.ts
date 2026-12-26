// The on-screen keyboard, for every screen (WM, 15 Dec 2026: it never covers a typed field or its button).
// A phone's keyboard covers the foot of the page without resizing it, so the page says where what's left is:
//   --kb-inset      how much of the page's foot is covered (none, unless the keyboard is up)
//   --vv-top        where the part on show starts: iOS slides the page to keep the field in view
//   --vv-height     how tall it is
//   html[data-keyboard]   'up', or 'short' when little is left above it
// The rules that use them: the windows (beta.css), the sheets and the two search lists (shell.css). A round's bar
// of buttons stays at the foot of the screen: nothing is typed in it since the dial and the list of names.
import { useEffect } from 'react';

/** Below this, a round's typed answer drops to its tightest layout (an iPhone SE has 365 px over a plain keyboard). */
const SHORT = 330;

/** What a keyboard types into. It is up for nothing else: not for a button, nor for a field that has gone. */
const TYPED = 'textarea, input:not([type="checkbox"], [type="radio"], [type="file"], [type="range"], [type="button"], [type="submit"], [type="reset"])';
const typing = (): boolean => document.activeElement?.matches(TYPED) ?? false;

/** How often that is asked, in ms, while the page is laid out for a keyboard. */
const ASK_EVERY = 300;

/** A window's own scroll follows the field: its room shrinks after iOS has scrolled to it. */
const keepFieldInView = (): void => {
  const field = document.activeElement;
  if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) || !field.closest('.sheet, .join-overlay')) return;
  (field.closest('.field') ?? field).scrollIntoView({ block: 'nearest' });
};

/** Run once, by Root. */
export const useKeyboard = (): void => {
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return undefined;
    const root = document.documentElement;
    let height = 0;
    let check = 0;
    const update = (): void => {
      // The page's own height: iOS 17 shrinks innerHeight along with the keyboard, clientHeight stays whole.
      const full = Math.max(window.innerHeight, root.clientHeight);
      root.style.setProperty('--vv-top', `${Math.round(vv.offsetTop)}px`);
      root.style.setProperty('--vv-height', `${Math.round(vv.height)}px`);
      // Layouts that shrink for the keyboard key off its height, not focus alone: a focused field with no keyboard
      // (a hardware keyboard, or focus set by the page) shouldn't cost the outline its space (Gate 3, R3-3).
      // The keyboard's height, whatever the visual viewport's pan (offsetTop) — iOS pans it while typing.
      // Pinch-zoom also shrinks the visual viewport: not a keyboard (Gate 3, R6-1).
      // Nor is what is left of one once nothing is being typed in. A phone doesn't always say that its keyboard has
      // gone, it seems: on WM's iPhone a later round's bar of buttons stood a keyboard's height above the foot of
      // the screen, with no keyboard in sight (25 Dec 2026).
      const up = typing() && vv.scale <= 1.01 && full - vv.height > 80;
      root.style.setProperty('--kb-inset', `${up ? Math.round(Math.max(0, full - vv.height - vv.offsetTop)) : 0}px`);
      if (up) root.dataset.keyboard = vv.height < SHORT ? 'short' : 'up';
      else delete root.dataset.keyboard;
      if (up && vv.height !== height) keepFieldInView();
      height = vv.height;
      // So while the page is laid out for a keyboard, it keeps asking whether anything is still being typed in.
      window.clearTimeout(check);
      if (up) check = window.setTimeout(ask, ASK_EVERY);
    };
    const ask = (): void => {
      if (typing()) check = window.setTimeout(ask, ASK_EVERY);
      else update();
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    return () => {
      window.clearTimeout(check);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
      for (const name of ['--kb-inset', '--vv-top', '--vv-height']) root.style.removeProperty(name);
      delete root.dataset.keyboard;
    };
  }, []);
};
