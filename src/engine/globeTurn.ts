// Home's globe turned by hand (WM's yes of 23 Dec 2026): a finger turns it east and west, a push runs on and slows,
// and once the Daily is played each of the day's five places can be brought to the front, named and opened. These
// are the rules that are plain arithmetic, with the settings WM tunes on a phone. Nothing here touches the page:
// screens/HeroGlobe.tsx reads the hand and screens/heroGlobeScene.ts turns the globe.
//
// Longitudes are in degrees. The globe turns round its own axis, and north stays up. The view keeps its latitude too,
// except in the warm-up (engine/warmUp.ts), where a place has to be brought to the middle: there it also tips north and
// south.

// The place in front.
/**
 * A marked place is in front while it is within this many degrees of longitude of the middle of the picture. Counted
 * round the globe, not across the picture: the view never tilts, so a place far north or south would never come within
 * a set distance of the picture's middle.
 */
export const FRONT_DEG = 15;
/**
 * The give, in degrees: the place in front stays in front until it is this much further off than FRONT_DEG, or
 * another place is nearer than it by more than this. Without it the line under the globe would flicker between two.
 */
export const FRONT_GIVE_DEG = 3;
/** The mark of the place in front is drawn this many times larger. */
export const FRONT_GROW = 1.35;
/** ms: for this long after the marks appear the line under the globe says what they are, before any place is named. A touch ends it. */
export const OPENING_MS = 4000;

// The hand.
/** px: a press that moves less than this is a tap, not a drag. */
export const TAP_SLOP_PX = 8;
/** px: a tap this near a mark is a tap on that mark. */
export const TAP_REACH_PX = 22;
/** ms: the finger's speed as it lifts is read over this last stretch. */
export const PUSH_WINDOW_MS = 100;
/** ms: a finger that has not moved for this long before it lifts has stopped the globe, not pushed it. */
export const PUSH_STALE_MS = 60;

// The run-on: a globe given a push.
/** ms: the time in which a pushed globe loses about two thirds of its speed. A longer time is a freer globe. */
export const RUN_ON_MS = 650;
/** Degrees a second: the fastest a push can send it. */
export const RUN_ON_MAX = 400;
/** Degrees a second: a slower push than this is no push, and the globe stays where it was let go. */
export const RUN_ON_LEAST = 10;
/** Degrees a second: a globe running on stops once it is slower than this (about as slow as its own turning). */
export const RUN_ON_STOP = 2;
/** What a push does: the fastest it counts for (degrees a second), and the ms in which it loses about two thirds of its speed. */
export type Push = { most: number; lasts: number };
export const PUSH: Push = { most: RUN_ON_MAX, lasts: RUN_ON_MS };
/** Degrees: how far north or south the middle of the picture may go, where it goes at all. */
export const LAT_MAX = 78;
export const clampLat = (lat: number): number => Math.max(-LAT_MAX, Math.min(LAT_MAX, lat));
/** ms: left alone for this long once it has come to rest, the globe goes back to turning by itself (two seconds: WM, 23 Dec 2026). */
export const REST_MS = 2000;

// A turn made by a tap.
/** ms: the shortest turn to a place, for one that is next to the middle already. */
export const TURN_MS_LEAST = 350;
/** ms: the longest, for a place on the far side. */
export const TURN_MS_MOST = 900;

const RAD = Math.PI / 180;

/** A longitude brought into -180 (included) to 180 (not included). */
export const wrapLng = (lng: number): number => ((((lng + 180) % 360) + 360) % 360) - 180;

/** The short way round from one longitude to another: degrees to turn, east positive, from -180 (included) to 180. */
export const shortWay = (from: number, to: number): number => wrapLng(to - from);

/** How long a turn of this many degrees takes, in ms. */
export const turnMs = (degrees: number): number => Math.round(TURN_MS_LEAST + (TURN_MS_MOST - TURN_MS_LEAST) * Math.min(1, Math.abs(degrees) / 180));

/**
 * The degrees of longitude one px of sideways drag turns the globe, so that the land in the middle of the picture
 * keeps under the finger. `pxPerRadian`: how far the middle of the picture moves on the screen for a radian of arc on
 * the globe (a flat drawing's is its disc's radius; a near camera's is more). `lat`: the latitude the view is seen from.
 */
export const degreesPerPx = (pxPerRadian: number, lat: number): number => 1 / (pxPerRadian * Math.max(0.2, Math.cos(lat * RAD)) * RAD);

/**
 * The finger's sideways speed as it lifts, in px a second: over its last PUSH_WINDOW_MS, and none at all if it had
 * stopped moving PUSH_STALE_MS before. `samples`: where it was (x, px) and when (t, ms), oldest first; `now`: when it lifted.
 */
export const pushSpeed = (samples: ReadonlyArray<{ t: number; x: number }>, now: number): number => {
  const recent = samples.filter((sample) => now - sample.t <= PUSH_WINDOW_MS);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent[recent.length - 1];
  if (now - last.t > PUSH_STALE_MS) return 0;
  return ((last.x - first.x) / Math.max(1, last.t - first.t)) * 1000;
};

/** The speed a push sets the globe off at, in degrees a second: none under RUN_ON_LEAST, and never over `most`. */
export const firstPush = (degreesPerSecond: number, most: number = RUN_ON_MAX): number =>
  Math.abs(degreesPerSecond) < RUN_ON_LEAST ? 0 : Math.max(-most, Math.min(most, degreesPerSecond));

/**
 * A pushed globe `ms` later: how far it has turned meanwhile (degrees) and its speed now (degrees a second; 0 once it
 * has stopped). The speed dies away by the clock, so the run is the same length however many pictures are drawn of it.
 */
export const runOn = (speed: number, ms: number, lasts: number = RUN_ON_MS): { turned: number; speed: number } => {
  const kept = Math.exp(-Math.max(0, ms) / lasts);
  const now = speed * kept;
  return { turned: speed * (lasts / 1000) * (1 - kept), speed: Math.abs(now) < RUN_ON_STOP ? 0 : now };
};

/**
 * Which marked place is in front, or null for none. `offsets`: how far round each place is from the middle of the
 * picture (degrees of longitude, either sign), in the order asked. `was`: the one in front until now, which the give
 * keeps there. `aim`: the one a tap is turning the globe to, which has the front from the tap until the turn is over,
 * wherever it then is: the line names where the globe is going, and no place it passes on the way (in the iOS
 * Simulator a neighbour was named for an instant first). Once there it is `was`, and keeps the front by the give.
 */
export const inFront = (offsets: readonly number[], was: number | null, aim: number | null = null): number | null => {
  const off = (i: number): number => Math.abs(offsets[i]);
  const has = (i: number | null): i is number => i !== null && i >= 0 && i < offsets.length;
  if (has(aim)) return aim;
  let nearest: number | null = null;
  for (let i = 0; i < offsets.length; i += 1) if (nearest === null || off(i) < off(nearest)) nearest = i;
  if (nearest === null) return null;
  if (has(was) && off(was) <= FRONT_DEG + FRONT_GIVE_DEG && off(was) - off(nearest) <= FRONT_GIVE_DEG) return was;
  return off(nearest) <= FRONT_DEG ? nearest : null;
};

/** The next of the day's places in the order asked, after `from` (the first, from none); null when there are none. */
export const nextPlace = (from: number | null, count: number): number | null => (count < 1 ? null : from === null || from < 0 ? 0 : (from + 1) % count);

/**
 * The mark a tap is on: the nearest of `points` (each mark's place on the screen, or null for one on the far side)
 * within `reach` px of the tap, or null.
 */
export const nearestWithin = (points: ReadonlyArray<{ x: number; y: number } | null>, x: number, y: number, reach: number = TAP_REACH_PX): number | null => {
  let best: number | null = null;
  let least = reach;
  points.forEach((point, i) => {
    if (!point) return;
    const away = Math.hypot(point.x - x, point.y - y);
    if (away <= least) {
      best = i;
      least = away;
    }
  });
  return best;
};

/**
 * What a tap on the globe means once the day's places are marked. `hit`: the mark it is on, or null. `front`: the
 * place in front. `from`: the place last turned to. On the mark in front: open that answer. On another mark: turn to
 * it. Anywhere else: turn to the next place in the order asked, so every one can be reached without dragging.
 */
export const tapMeans = (hit: number | null, front: number | null, from: number | null, count: number): { open: number } | { turn: number } | null => {
  if (hit !== null) return hit === front ? { open: hit } : { turn: hit };
  const next = nextPlace(front ?? from, count);
  return next === null ? null : { turn: next };
};
