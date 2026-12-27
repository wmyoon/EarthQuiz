// A row of buttons that stays at the top of a long page, each going to one of its parts, with the part being read
// filled in (Results; WM's usability plan, item 10, 16 Dec 2026: its cards could only be reached by scrolling).
import { RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/** A part of the page: the id of its heading, and its name on the button. */
export type Part = { id: string; label: string };

/** What the player does that means they've taken over the scrolling, or left the page. */
const LET_GO = ['wheel', 'pointerdown', 'pointercancel', 'keydown', 'hashchange'] as const;

/** How far under the bar a part's top can be and still be the one being read. */
const NEAR = 24;

/** How long after a move the page counts as still moving, in ms: an iPhone shows it a frame or two late. */
const SETTLE_MS = 100;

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

/** Where the page is with a part just under the bar, or as near to it as the page's end allows. */
const placeOf = (section: Element): number => {
  const top = window.scrollY + section.getBoundingClientRect().top - parseFloat(getComputedStyle(section).scrollMarginTop);
  return Math.min(top, document.documentElement.scrollHeight - window.innerHeight);
};

/** How long the page takes to scroll this far: what Chrome takes, about 0.3 s for half a screen and never over 0.7. */
const glideMs = (px: number): number => Math.min(700, Math.sqrt(Math.abs(px)) * 16.7);

/** How far the page must still scroll for this to show whole over the bar at the screen's foot, with a gap. */
const hiddenBy = (at: Element): number => {
  const foot = document.querySelector('.tab-bar')?.getBoundingClientRect().top ?? 0;
  return Math.max(0, at.getBoundingClientRect().bottom + NEAR - (foot > window.innerHeight / 2 ? foot : window.innerHeight));
};

/**
 * `go` takes the player to a part: its heading has the focus, and its button is the current one until they scroll. With
 * `glide` they see the page scroll there (WM, 17 Dec 2026: at once, it looked like another page). With `at`, something
 * in the part has the focus in the heading's place, and the page goes on as far as it takes to show it (a day in the
 * Daily's calendar, come back to from its answers).
 */
export const useJumps = (parts: Part[]): { bar: RefObject<HTMLElement | null>; current: string; go: (id: string, glide?: boolean, at?: HTMLElement) => void } => {
  const bar = useRef<HTMLElement | null>(null);
  const [current, setCurrent] = useState(parts[0].id);
  /** The part gone to, and where that put the page: it's the current one there, even if the page's end kept it from the top. */
  const placed = useRef<{ id: string; y: number } | null>(null);
  /** The part the page is scrolling to. */
  const onWay = useRef<string | null>(null);
  /** Set while a part is being scrolled to or kept in place; calling it lets go. */
  const stop = useRef<(() => void) | null>(null);

  useEffect(() => {
    let due: number | undefined;
    const read = (): void => {
      if (!bar.current) return;
      if (onWay.current) return moved(); // a slow phone: not there yet
      const there = placed.current !== null && Math.abs(window.scrollY - placed.current.y) < 2 ? placed.current.id : null;
      if (!there && !stop.current) placed.current = null;
      setCurrent(there ?? partBeingRead(parts, bar.current));
    };
    // While a part is being scrolled to or kept in place, only once the page has been still for a moment. The parts passed
    // on the way aren't being read; and an iPhone first reports where the page was before, and another button blinked (seen
    // when the map was switched from further down, 17 Dec 2026).
    const moved = (): void => {
      window.clearTimeout(due);
      if (stop.current) due = window.setTimeout(read, SETTLE_MS);
      else read();
    };
    window.addEventListener('scroll', moved, { passive: true });
    window.addEventListener('resize', moved);
    return () => {
      window.clearTimeout(due);
      window.removeEventListener('scroll', moved);
      window.removeEventListener('resize', moved);
    };
  }, [parts]);

  const go = useCallback((id: string, glide = false, at?: HTMLElement): void => {
    const heading = document.getElementById(id);
    const section = heading?.closest('section');
    const page = section?.closest('main');
    if (!heading || !section || !page) return;
    if (!heading.hasAttribute('tabindex')) heading.setAttribute('tabindex', '-1');
    (at ?? heading).focus({ preventScroll: true });
    if (glide && onWay.current === id) return; // tapped twice
    stop.current?.();
    const first = page.querySelector('section') === section;
    let movedAt = 0;
    const place = (): void => {
      movedAt = performance.now();
      if (first) window.scrollTo(0, 0); // the top of the page, not only of its card
      else section.scrollIntoView({ block: 'start' });
      if (at) window.scrollBy(0, hiddenBy(at));
      placed.current = { id, y: window.scrollY };
      setCurrent(id);
    };
    // Results' leagues load after it opens, so the part is kept in place as the page above it grows, until the player
    // scrolls or taps (WM, 11 Dec 2026: the level bar opened Results with Level out of sight under the leagues).
    const watch = new ResizeObserver(place);
    const arrive = (): void => {
      onWay.current = null;
      place();
      watch.observe(page);
    };
    // Scrolled here, not by the browser (`behavior: 'smooth'`): an iPhone's own scroll is over in 0.3 s however long the
    // way, and a touch stops it, so History tapped twice left the page halfway (seen 17 Dec 2026).
    let frame = 0;
    if (glide && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      const from = window.scrollY;
      const start = performance.now();
      const step = (now: number): void => {
        const way = (first ? 0 : placeOf(section)) - from;
        const done = Math.max(0, now - start) / glideMs(way);
        if (!(done < 1)) return arrive();
        movedAt = now;
        window.scrollTo(0, from + way * done * done * (3 - 2 * done)); // gently off, and gently in
        frame = requestAnimationFrame(step);
      };
      onWay.current = id;
      placed.current = null;
      setCurrent(id);
      frame = requestAnimationFrame(step);
    } else arrive();
    const timer = window.setTimeout(() => stop.current?.(), 3000);
    let pressedAt = Infinity;
    const letGo = (event: Event): void => {
      if ((event as KeyboardEvent).repeat) return; // the key that pressed the button, still held down
      // A press in the two bars that stay in view goes to another part or another page, so the page needn't stop for it.
      if (event.type === 'pointerdown' && (event.target as Element).closest('.site-bar, .tab-bar')) pressedAt = performance.now();
      else stop.current?.();
    };
    // An iPhone drops the click of a tap in those bars if the page moves meanwhile, so the tap is clicked here.
    const lifted = (event: TouchEvent): void => {
      if (movedAt + SETTLE_MS < pressedAt) return; // the page was still: the browser clicks
      const button = (event.target as Element).closest<HTMLElement>('a, button');
      const { clientX, clientY } = event.changedTouches[0];
      if (!button?.contains(document.elementFromPoint(clientX, clientY))) return; // slid off it
      event.preventDefault(); // where the browser does click, once is enough
      button.click();
    };
    for (const type of LET_GO) window.addEventListener(type, letGo, { passive: true });
    window.addEventListener('touchend', lifted, { passive: false });
    stop.current = () => {
      cancelAnimationFrame(frame);
      onWay.current = null;
      watch.disconnect();
      window.clearTimeout(timer);
      for (const type of LET_GO) window.removeEventListener(type, letGo);
      window.removeEventListener('touchend', lifted);
      stop.current = null;
    };
  }, []);
  useLayoutEffect(() => () => stop.current?.(), []); // before the next page is placed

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
        <button key={id} type="button" aria-current={id === current ? 'true' : undefined} onClick={() => go(id, true)}>
          <span>{label}</span>
        </button>
      ))}
    </nav>,
    topBar,
  );
};
