// How a 3D globe moves under a finger, and how near and far its camera goes: shared by the question globe
// (Globe3D.tsx), the Passport's (screens/PaintedGlobe3D.tsx) and Capital Flight's (screens/FlightGlobe3D.tsx).
// Altitudes are in globe radii above the ground.
import type { GlobeMethods } from 'react-globe.gl';
import type { PerspectiveCamera } from 'three';
import { EARTH_RADIUS_KM } from '../lib/geo';
import type { Point } from '../types';

/** As close as the question globe can be zoomed in, and as far out. */
export const MIN_ALTITUDE = 0.12;
export const MAX_ALTITUDE = 3.2;
/** The same scale in a window of another height, where that one is about 350 px high on a phone. */
export const closestAltitude = (height: number): number => MIN_ALTITUDE * Math.min(1, height / 350);

/** The camera sees this from top to bottom, in degrees: the library's own. */
const SEES = 50;
/** The slope of a line of sight to the edge of a square picture. */
const EDGE = Math.tan((SEES * Math.PI) / 360);
/**
 * Draws the globe over the whole of a window higher than it is wide, at the size it has in a square one: the camera sees
 * more above and below instead. The picture used to stop at the square: on a tall phone the land ended in a hard line
 * there, with an empty strip above it (WM, 24 Dec 2026). Again whenever the window's size changes; true if that called for
 * another view.
 */
export const fillWindow = (globe: GlobeMethods): boolean => {
  const camera = globe.camera() as PerspectiveCamera;
  const { clientWidth, clientHeight } = globe.renderer().domElement;
  if (!clientWidth) return false; // not laid out yet
  const fov = (Math.atan(EDGE * Math.max(1, clientHeight / clientWidth)) * 360) / Math.PI;
  if (Math.abs(fov - camera.fov) < 1e-6) return false;
  camera.fov = fov;
  camera.updateProjectionMatrix();
  return true;
};

/**
 * How much ground one pixel covers at the middle of the picture, in km: a camera this many globe radii up, seeing
 * `fov` degrees from the top of a window `height` px high to its foot. Out towards the rim a pixel covers more.
 */
export const groundKmPerPixel = (altitude: number, fov: number, height: number): number =>
  height > 0 ? (2 * altitude * EARTH_RADIUS_KM * Math.tan((fov * Math.PI) / 360)) / height : 0;
/** The same for a globe as it stands. */
export const kmPerPixel = (globe: GlobeMethods): number =>
  groundKmPerPixel(globe.pointOfView().altitude, (globe.camera() as PerspectiveCamera).fov, globe.renderer().domElement.clientHeight);

/** The whole globe with its glow, in a window at least as wide as it is high. */
const WHOLE = 1.8;
/** The same in a window of any shape: one higher than it is wide needs the camera further back. */
export const wholeGlobeAltitude = (width: number, height: number): number =>
  Math.hypot(1, Math.sqrt((1 + WHOLE) ** 2 - 1) * Math.max(1, height / width)) - 1;

/**
 * Close in, the ground follows the finger: the library turns the globe about twice as far as the finger goes, which
 * suits spinning the whole world but overshoots when a country fills the view (WM, 16 Dec 2026: movement at full
 * zoom was unreliable). Exact from FOLLOW_BELOW down, the library's own from SPIN_ABOVE up, blended between.
 */
const FOLLOW_BELOW = 0.35;
const SPIN_ABOVE = 1.1;
const SPIN = 0.3; // the library's rotateSpeed per unit of altitude
const followAt = (altitude: number): number => Math.min(1, Math.max(0, (SPIN_ABOVE - altitude) / (SPIN_ABOVE - FOLLOW_BELOW)));

/** Makes a drag on this globe do that. Returns the way to undo it. */
export const followFinger = (globe: GlobeMethods): (() => void) => {
  const controls = globe.controls();
  // How fast a drag turns the globe, after the library has set its own.
  const setSpeed = (): void => {
    const { altitude } = globe.pointOfView();
    const follow = followAt(altitude);
    // The library reckons a drag as a share of the window's height: one higher than a square (fillWindow) needs more.
    const higher = Math.tan(((globe.camera() as PerspectiveCamera).fov * Math.PI) / 360) / EDGE;
    // At this speed the ground at the centre keeps pace with the finger.
    const exact = EDGE / Math.PI;
    controls.rotateSpeed = altitude * higher * (SPIN + (exact - SPIN) * follow);
    controls.dampingFactor = 0.1 + 0.1 * follow; // and less glide
  };
  controls.addEventListener('change', setSpeed);
  setSpeed();
  // Away from the equator a degree of longitude is a shorter distance, so a sideways drag turns further. A private
  // method of three's: if a version renames it, sideways drags there are just slower.
  const turnable = controls as unknown as { _rotateLeft?: (angle: number) => void };
  const rotateLeft = turnable._rotateLeft;
  if (rotateLeft) {
    turnable._rotateLeft = (angle) => {
      const { lat, altitude } = globe.pointOfView();
      const stretch = 1 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      rotateLeft.call(controls, angle * (1 + (stretch - 1) * followAt(altitude)));
    };
  }
  return () => {
    controls.removeEventListener('change', setSpeed);
    if (rotateLeft) turnable._rotateLeft = rotateLeft;
  };
};

/**
 * Slides the picture up by this share of its height (0: back again), in step with the library's own flights. Where
 * something lies over the window's foot, the globe's middle is then in the middle of what is left, and still seen face
 * on; turning the globe instead left the answer out on the rim. Returns the way to stop.
 */
export const slideUp = (globe: GlobeMethods, to: number, ms: number): (() => void) => {
  const camera = globe.camera() as PerspectiveCamera;
  const from = camera.view ? camera.view.offsetY / camera.view.fullHeight : 0;
  const started = performance.now();
  let frame = 0;
  const step = (): void => {
    const t = ms ? Math.min(1, (performance.now() - started) / ms) : 1;
    const eased = t < 0.5 ? 4 * t ** 3 : 1 - 4 * (1 - t) ** 3;
    camera.setViewOffset(camera.aspect, 1, 0, from + (to - from) * eased, camera.aspect, 1);
    if (t < 1) frame = requestAnimationFrame(step);
  };
  step();
  return () => cancelAnimationFrame(frame);
};

const RAD = Math.PI / 180;
export type View = Point & { altitude: number };

/**
 * Where a line of sight meets the globe: how far right of its centre, up, and towards the camera, in globe radii. `x`
 * and `y` are the line's slopes from straight ahead. Null if it misses.
 */
const meet = (x: number, y: number, altitude: number): { right: number; up: number; near: number } | null => {
  const away = 1 + altitude;
  const slope = 1 + x * x + y * y;
  const inside = away ** 2 - slope * (away ** 2 - 1);
  if (inside < 0) return null;
  const length = (away - Math.sqrt(inside)) / slope;
  return { right: length * x, up: length * y, near: away - length };
};

/** The place in that line of sight. */
export const placeAt = (x: number, y: number, { lat, lng, altitude }: View): Point | null => {
  const at = meet(x, y, altitude);
  if (!at) return null;
  const [sin, cos] = [Math.sin(lat * RAD), Math.cos(lat * RAD)];
  return { lat: Math.asin(at.up * cos + at.near * sin) / RAD, lng: lng + Math.atan2(at.right, at.near * cos - at.up * sin) / RAD };
};

/** The view turned to have this place in that line of sight, from the same altitude. */
export const turnedTo = (place: Point, x: number, y: number, { lng, altitude }: View): View | null => {
  const at = meet(x, y, altitude);
  if (!at) return null;
  const [sin, cos] = [Math.sin(place.lat * RAD), Math.cos(place.lat * RAD)];
  const east = Math.asin(Math.max(-1, Math.min(1, at.right / cos)));
  const turn = Math.cos((place.lng - lng) * RAD) < 0 ? Math.PI - east : east; // or past the pole
  const lat = (Math.atan2(sin, cos * Math.cos(turn)) - Math.atan2(at.up, at.near)) / RAD;
  return { lat: Math.max(-89, Math.min(89, lat)), lng: place.lng - turn / RAD, altitude };
};

/** How far up from the middle of the picture a place is, as a share of a square picture's height (fillWindow). */
export const heightOf = ({ lat, lng }: Point, view: View): number => {
  const [sin, cos, turn] = [Math.sin(lat * RAD), Math.cos(lat * RAD), Math.cos((lng - view.lng) * RAD)];
  const [s, c] = [Math.sin(view.lat * RAD), Math.cos(view.lat * RAD)];
  const slope = (sin * c - cos * s * turn) / (1 + view.altitude - (sin * s + cos * c * turn));
  return slope / (2 * EDGE);
};

/**
 * A pin and the right place, both in the part of a round's globe that the answer's card leaves in view. In px: `frame`
 * is the window's height and `side` the shorter of its sides, `seen` is what is in view from its top, and `head` how far
 * the pin stands up from its place. `lift` is how far the picture is slid up, as a share of its height (slideUp). The
 * view as it is if both show in it; if not, from as far back as it takes, with the two in the middle: the whole place,
 * from its south to its north, or else its middle. Null if they can't both show.
 */
export const showBoth = <V extends View & { lift: number }>(
  pin: Point,
  place: Point & { south: number; north: number },
  view: V,
  { frame, side, seen, head }: { frame: number; side: number; seen: number; head: number },
): V | null => {
  const middle = (0.5 - view.lift) * frame;
  const fit = (ends: number[]): V | null => {
    // How far up from the picture's middle the two reach, and how far down, with a little room.
    const reach = (altitude: number): [number, number] => {
      const heights = (points: Point[]): number[] => points.map((point) => heightOf(point, { ...view, altitude }) * side);
      const [at, right] = heights([pin, place]);
      const land = [right - 12, right + 12, ...heights(ends.map((lat) => ({ lat, lng: place.lng })))];
      return [Math.max(at + head + 6, Math.max(...land) + 4), Math.min(at - 6, Math.min(...land) - 4)];
    };
    const [up, down] = reach(view.altitude);
    if (middle - up >= 0 && middle - down <= seen) return view;
    for (let { altitude } = view; ; altitude = Math.min(MAX_ALTITUDE, altitude * 1.05)) {
      const [top, foot] = reach(altitude);
      if (top - foot <= seen) return { ...view, altitude, lift: (frame - seen - top - foot) / 2 / frame };
      if (altitude >= MAX_ALTITUDE) return null;
    }
  };
  return fit([place.south, place.north]) ?? fit([]);
};

/**
 * A pinch keeps the place between the fingers there, and the wheel the place under the mouse, as on a map. The
 * library's own zoom goes towards each finger in turn, and Safari reports them one at a time: a pinch on Germany ended
 * in the Atlantic. Returns the way to undo it.
 */
export const zoomOnPlace = (globe: GlobeMethods): (() => void) => {
  const controls = globe.controls();
  const canvas = globe.renderer().domElement;
  const edge = Math.tan(((globe.camera() as PerspectiveCamera).fov * RAD) / 2); // the slope at the top of the window
  /** A spot on the screen as a line of sight. */
  const sight = (clientX: number, clientY: number): [number, number] => {
    const box = canvas.getBoundingClientRect();
    const scale = edge / box.height;
    return [((clientX - box.left) * 2 - box.width) * scale, (box.height - (clientY - box.top) * 2) * scale];
  };
  const between = (two: TouchList): [number, number] =>
    sight((two[0].clientX + two[1].clientX) / 2, (two[0].clientY + two[1].clientY) / 2);
  let held: { place: Point; at: [number, number] } | null = null;
  const hold = (at: [number, number]): void => {
    const place = placeAt(...at, globe.pointOfView());
    held = place && { place, at };
  };
  const letGo = (): void => {
    held = null;
  };
  const keep = (): void => {
    const view = held && turnedTo(held.place, ...held.at, globe.pointOfView());
    if (!view) return;
    globe.pointOfView(view);
    globe.camera().lookAt(0, 0, 0);
  };
  // Held from where both fingers came down, not where the first to move has got to: on the whole globe a few pixels is
  // a country. Only fingers on the globe count.
  const onFingers = ({ targetTouches }: TouchEvent): void => {
    if (targetTouches.length === 2) hold(between(targetTouches));
    else letGo();
  };
  const onMove = ({ targetTouches }: TouchEvent): void => {
    if (!held || targetTouches.length !== 2) return;
    held.at = between(targetTouches);
    keep();
  };
  controls.zoomToCursor = false;
  controls.addEventListener('change', keep);
  const listeners = new AbortController();
  const options = { passive: true, signal: listeners.signal };
  canvas.addEventListener('touchstart', onFingers, options);
  canvas.addEventListener('touchmove', onMove, options);
  canvas.addEventListener('touchend', onFingers, options);
  canvas.addEventListener('touchcancel', onFingers, options);
  // Held before the library's own listener zooms, and let go after it.
  canvas.addEventListener('wheel', ({ clientX, clientY }) => hold(sight(clientX, clientY)), { ...options, capture: true });
  canvas.addEventListener('wheel', letGo, options);
  return () => {
    listeners.abort();
    controls.removeEventListener('change', keep);
    controls.zoomToCursor = true;
  };
};
