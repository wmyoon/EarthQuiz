// The hand on Home's globe (HeroGlobe.tsx): a press read as a tap, or as a sideways drag that turns the globe and may
// end in a push. Up and down are left to the page (the globe's box has `touch-action: pan-y pinch-zoom`), so a browser
// that takes a press for a scroll or a pinch says so, and the globe is then as if it had not been touched. Nothing
// here needs a drag: every turn a drag can make, a tap can make too (engine/globeTurn.ts, tapMeans).
//
// In the warm-up a place has to be brought to the middle, so there a drag goes any way (`tips`), and the box has
// `touch-action: pinch-zoom`: the page doesn't scroll, so nothing is taken from it.
//
// Safari goes on judging a press after it has begun: a sideways drag that then drifts ten points up or down is taken
// for a scroll of the page and the globe is let go in the middle of its turn (seen in the iOS Simulator; Playwright
// never does it). So once a press is a drag of the globe, each further move of that finger is kept from the page.
//
// A tap is known as the finger lifts, and the browser then sends a click to whatever is by now under that point. A tap
// that opens a window over the globe would so press the window: that click is kept from the page.
import { useEffect, useMemo, useRef, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { pushSpeed, TAP_SLOP_PX } from '../engine/globeTurn';

export type GlobeHand = {
  /** A sideways drag turns the globe (Home's). Where it doesn't, only taps are read, as before. */
  turns: boolean;
  /** The warm-up: a drag up or down turns it too. */
  tips: boolean;
  /** A finger is on the globe. */
  onGrab: () => void;
  /** Dragged by this many px since the last time (right and down counted positive), the finger moving at `pace` px a second. */
  onDrag: (right: number, down: number, pace: number) => void;
  /** Let go after a drag, the finger moving at this many px a second (0 if it had stopped). */
  onLetGo: (right: number, down: number) => void;
  /** A press that ended where it began: at (x, y) from the box's top left, in CSS px. */
  onTap: (x: number, y: number) => void;
  /** A press that was neither: the browser took it for its own, or it went up or down where that turns nothing. */
  onDrop: () => void;
};

type Press = { id: number; x0: number; y0: number; x: number; y: number; dragging: boolean; samples: Array<{ t: number; x: number; y: number }> };
type Handlers = Record<'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel', (event: ReactPointerEvent<HTMLElement>) => void>;

/** How many of the finger's last places are kept for its speed: more than a tenth of a second of them at any screen's rate. */
const SAMPLES = 16;
/** The finger's speed at `now` from where it has been, sideways and up or down. */
const speedOf = (samples: Press['samples'], now: number): { right: number; down: number } => ({
  right: pushSpeed(samples, now),
  down: pushSpeed(samples.map(({ t, y }) => ({ t, x: y })), now),
});

export const useGlobeHand = (hand: GlobeHand, box: RefObject<HTMLElement | null>): Handlers => {
  const latest = useRef(hand);
  latest.current = hand;
  const press = useRef<Press | null>(null);
  const tapped = useRef(false);
  useEffect(() => {
    const element = box.current;
    if (!element) return;
    // React's own touch listeners are passive (they may not keep a move from the page), so this one is the browser's.
    const keep = (event: TouchEvent) => {
      if (press.current?.dragging && event.cancelable) event.preventDefault();
    };
    const noClick = (event: TouchEvent) => {
      if (tapped.current && event.cancelable) event.preventDefault();
      tapped.current = false;
    };
    element.addEventListener('touchmove', keep, { passive: false });
    element.addEventListener('touchend', noClick, { passive: false });
    return () => {
      element.removeEventListener('touchmove', keep);
      element.removeEventListener('touchend', noClick);
    };
  }, [box]);
  return useMemo<Handlers>(
    () => ({
      onPointerDown: (event) => {
        // One finger, or the mouse's main button: a second finger is the browser's (a pinch).
        if (!event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
        press.current = { id: event.pointerId, x0: event.clientX, y0: event.clientY, x: event.clientX, y: event.clientY, dragging: false, samples: [] };
        tapped.current = false;
        if (!latest.current.turns) return;
        try {
          // So a mouse dragged off the globe still turns it.
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // A pointer that is already gone: the press ends as any other.
        }
        latest.current.onGrab();
      },
      onPointerMove: (event) => {
        const now = press.current;
        const { turns, tips } = latest.current;
        if (!now || event.pointerId !== now.id || !turns) return;
        const at = { t: event.timeStamp, x: event.clientX, y: event.clientY };
        if (!now.dragging) {
          // Not yet a drag. Once it is, the turn starts from here: the globe never jumps to catch the finger up.
          if (Math.hypot(at.x - now.x0, tips ? at.y - now.y0 : 0) <= TAP_SLOP_PX) return;
          now.dragging = true;
          now.x = at.x;
          now.y = at.y;
          now.samples = [at];
          return;
        }
        const right = at.x - now.x;
        const down = tips ? at.y - now.y : 0;
        now.x = at.x;
        now.y = at.y;
        now.samples.push(at);
        if (now.samples.length > SAMPLES) now.samples.shift();
        const speed = speedOf(now.samples, at.t);
        if (right || down) latest.current.onDrag(right, down, Math.hypot(speed.right, tips ? speed.down : 0));
      },
      onPointerUp: (event) => {
        const was = press.current;
        if (!was || event.pointerId !== was.id) return;
        press.current = null;
        if (was.dragging) {
          const { right, down } = speedOf(was.samples, event.timeStamp);
          latest.current.onLetGo(right, latest.current.tips ? down : 0);
          return;
        }
        if (Math.hypot(event.clientX - was.x0, event.clientY - was.y0) > TAP_SLOP_PX) {
          latest.current.onDrop();
          return;
        }
        tapped.current = event.pointerType === 'touch';
        const box = event.currentTarget.getBoundingClientRect();
        latest.current.onTap(event.clientX - box.left, event.clientY - box.top);
      },
      onPointerCancel: (event) => {
        const was = press.current;
        if (!was || event.pointerId !== was.id) return;
        press.current = null;
        if (was.dragging) latest.current.onLetGo(0, 0);
        else latest.current.onDrop();
      },
    }),
    [],
  );
};
