// A row of buttons that stays at the top of a long page, each going to one of its parts, with the part being read
// filled in (Results; WM's usability plan, item 10, 16 Dec 2026: its cards could only be reached by scrolling).
import { RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** A part of the page: the id of its heading, and its name on the button. */
export type Part = { id: string; label: string };

/** What the player does that means they've taken over the scrolling. */
const LET_GO = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;

/** How far under the bar a part's top can be and still be the one being read. */
const NEAR = 24;

/**
 * The part being read: the last one to have passed a line just under the bar. Over the last screenful the line slides
 * down to the foot of the screen, so the parts at the end have their turn too, though they never reach the top.
 */
const partBeingRead = (parts: Part[], bar: Element): string => {
  const under = bar.getBoundingClientRect().bottom;
  const room = window.innerHeight - under;
  const end = document.documentElement.scrollHeight - window.innerHeight;
  const toGo = Math.max(0, end - window.scrollY);
  const line = under + NEAR + (end > 0 ? room * Math.max(0, 1 - toGo / Math.min(end, room)) : 0);
  const passed = parts.filter(({ id }) => (document.getElementById(id)?.closest('section')?.getBoundingClientRect().top ?? Infinity) <= line);
  return (passed[passed.length - 1] ?? parts[0]).id;
};

/** `go` takes the player to a part: its heading has the focus, and its button is the current one until they scroll. */
export const useJumps = (parts: Part[]): { bar: RefObject<HTMLElement | null>; current: string; go: (id: string) => void } => {
  const bar = useRef<HTMLElement | null>(null);
  const [current, setCurrent] = useState(parts[0].id);
  /** The part gone to, and where that put the page: it's the current one there, even if the page's end kept it from the top. */
  const placed = useRef<{ id: string; y: number } | null>(null);
  /** Set while the part is being kept in place; calling it lets go. */
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => {
    const read = (): void => {
      if (!bar.current) return;
      const there = placed.current !== null && Math.abs(window.scrollY - placed.current.y) < 2 ? placed.current.id : null;
      if (!there && !stop.current) placed.current = null;
      setCurrent(there ?? partBeingRead(parts, bar.current));
    };
    // While a part is being kept in place, only a moment later: an iPhone first reports where the page was before, and
    // another button blinked (seen when the map was switched from further down, 17 Dec 2026).
    let due: number | null = null;
    const moved = (): void => {
      if (!stop.current) read();
      else
        due ??= window.setTimeout(() => {
          due = null;
          read();
        }, 100);
    };
    window.addEventListener('scroll', moved, { passive: true });
    window.addEventListener('resize', moved);
    return () => {
      if (due !== null) window.clearTimeout(due);
      window.removeEventListener('scroll', moved);
      window.removeEventListener('resize', moved);
    };
  }, [parts]);

  const go = useCallback((id: string): void => {
    stop.current?.();
    const heading = document.getElementById(id);
    const section = heading?.closest('section');
    const page = section?.closest('main');
    if (!heading || !section || !page) return;
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    heading.focus({ preventScroll: true });
    const first = page.querySelector('section') === section;
    const place = (): void => {
      if (first) window.scrollTo(0, 0); // the top of the page, not only of its card
      else section.scrollIntoView({ block: 'start' });
      placed.current = { id, y: window.scrollY };
      setCurrent(id);
    };
    place();
    // Results' leagues load after it opens, so the part is kept in place as the page above it grows, until the player
    // scrolls or taps (WM, 11 Dec 2026: the level bar opened Results with Level out of sight under the leagues).
    const watch = new ResizeObserver(place);
    watch.observe(page);
    const timer = window.setTimeout(() => stop.current?.(), 3000);
    const letGo = (): void => stop.current?.();
    for (const type of LET_GO) window.addEventListener(type, letGo, { passive: true });
    stop.current = () => {
      watch.disconnect();
      window.clearTimeout(timer);
      for (const type of LET_GO) window.removeEventListener(type, letGo);
      stop.current = null;
    };
  }, []);
  useEffect(() => () => stop.current?.(), []);

  return { bar, current, go };
};

/** Drawn in the top bar (AppShell.tsx), so the two stay in view as one. Buttons, not in-page links: the app's links are hash routes. */
export const JumpBar = ({ parts, bar, current, go }: { parts: Part[] } & ReturnType<typeof useJumps>) => {
  const [topBar, setTopBar] = useState<Element | null>(null);
  useLayoutEffect(() => setTopBar(document.querySelector('.site-bar')), []);
  if (!topBar) return null;
  return createPortal(
    <nav className="jump-bar" aria-label="Parts of this page" ref={bar}>
      {parts.map(({ id, label }) => (
        <button key={id} type="button" aria-current={id === current ? 'true' : undefined} onClick={() => go(id)}>
          <span>{label}</span>
        </button>
      ))}
    </nav>,
    topBar,
  );
};
