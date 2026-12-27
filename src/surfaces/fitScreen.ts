// In a round the question's card fills the phone's screen and ends in its button, at the foot (styles/round.css: .pinned).
// The map takes what the rest leaves: the screen less the question above it and the button below, whatever they come
// to. A long place name ("Bosnia and Herzegovina") wraps the question onto a second line, and the Daily has a clock
// over Hint: `useRoom` measures what's actually on screen, so the whole question fits and the button never moves.
// Once the answer is in, the feedback lies over the map's foot: shareInView says how much is left to show it in.
import { useEffect, useLayoutEffect, useState } from 'react';

/** A map's height, the shorter of its sides, and how much of it is still in view above what lies over its foot in a round (px). */
export const heightInView = (map: Element | null | undefined, coveredBy = '.feedback-slot'): { frame: number; side: number; seen: number } => {
  const frame = map?.getBoundingClientRect();
  const over = map?.closest('.quiz-card')?.querySelector(coveredBy)?.getBoundingClientRect();
  if (!frame) return { frame: 0, side: 0, seen: 0 };
  return { frame: frame.height, side: Math.min(frame.width, frame.height), seen: over?.height ? Math.min(frame.height, over.top - frame.top) : frame.height };
};
/** The same as a share (1: all of it), and never so little that the map is no use. */
export const shareInView = (map: Element | null | undefined, coveredBy?: string): number => {
  const { frame, seen } = heightInView(map, coveredBy);
  return frame ? Math.max(0.4, seen / frame) : 1;
};

/** Never so small that the map is no use: on a screen shorter than that the page scrolls. */
const LEAST = 180;

const measure = (selector: string): number | null => {
  const map = document.querySelector(`.quiz-card ${selector}`);
  const card = map?.closest('.quiz-card');
  if (!map || !card) return null;
  // The height the card fills (its min-height, in px). None: it isn't a card that fills the screen.
  const fills = parseFloat(getComputedStyle(card).minHeight);
  if (!(fills > 0)) return null;
  // What the card has over (the map is too tall for it), or what is spare: the globe's frame takes that itself, and
  // under a flat map it is left in `.map-slack` (LocationSurface).
  const over = Math.max(0, card.getBoundingClientRect().height - fills);
  const spare = map.closest('.location-surface')?.querySelector('.map-slack')?.getBoundingClientRect().height ?? 0;
  return Math.max(LEAST, Math.floor(map.getBoundingClientRect().height + spare - over));
};

/**
 * The height the map (the element `selector` finds in the question's card) may take so the card just fills the screen:
 * null until measured, or where the card doesn't fill it. Only while `active` (a question being answered): once the
 * answer is shown it holds still, so the reveal never moves the map.
 */
export const useRoom = (selector: string, active: boolean): number | null => {
  const [room, setRoom] = useState<number | null>(null);
  // Before the first paint, so the map is never drawn at a height it then gives up.
  useLayoutEffect(() => {
    if (active) setRoom((was) => measure(selector) ?? was);
  }, [selector, active]);
  useEffect(() => {
    if (!active || typeof ResizeObserver === 'undefined') return undefined;
    const check = (): void => setRoom((was) => measure(selector) ?? was);
    // The card grows when what's around the map does; the map's own frame grows when that shrinks.
    const observer = new ResizeObserver(check);
    const map = document.querySelector(`.quiz-card ${selector}`);
    const surface = map?.closest('.location-surface');
    for (const el of [map, surface, surface?.querySelector('.map-slack'), map?.closest('.quiz-card')]) if (el) observer.observe(el);
    window.addEventListener('resize', check);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', check);
    };
  }, [selector, active]);
  return room;
};
