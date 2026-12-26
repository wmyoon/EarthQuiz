// How far Quick Pick's map reaches (WM, 7 Dec 2026: "When Bermuda is the question it is effectively
// invisible, and because one cannot zoom out to see context, the question is impossible").
//
// The map is framed on the place, at least ~750 km either side of it. For a remote island that frame
// is open sea, with nothing to place it by. So the frame grows until enough of it is land other than
// the place itself (a coast, a neighbouring island group): enough to tell where in the world it is.
// The land is measured as the player will see it: points on a grid over the frame, in the map's own
// projection, tested against the land shapes.
import { Point, RegionGeometry } from '../types';

const RAD = Math.PI / 180;

/** Inverse of the Lambert azimuthal equal-area projection (projection.ts) centred on `centre`. */
const lambertInvert = (centre: Point) => {
  const sin0 = Math.sin(centre.lat * RAD);
  const cos0 = Math.cos(centre.lat * RAD);
  return (x: number, y: number): Point | null => {
    const rho = Math.hypot(x, y);
    if (rho < 1e-12) return { lat: centre.lat, lng: centre.lng };
    if (rho >= 2) return null;
    const c = 2 * Math.asin(rho / 2);
    const sinC = Math.sin(c);
    const cosC = Math.cos(c);
    const lat = Math.asin(Math.max(-1, Math.min(1, cosC * sin0 + (y * sinC * cos0) / rho)));
    const lng = centre.lng + Math.atan2(x * sinC, rho * cos0 * cosC - y * sin0 * sinC) / RAD;
    return { lat: lat / RAD, lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
  };
};

/** One polygon (an island, a mainland) with its box, so most points skip it at once. */
type Piece = { rings: number[][][]; w: number; s: number; e: number; n: number };
type Shape = { pieces: Piece[]; w: number; s: number; e: number; n: number };

const pieceOf = (rings: number[][][]): Piece => {
  let [w, s, e, n] = [180, 90, -180, -90];
  for (const [lng, lat] of rings[0]) {
    w = Math.min(w, lng);
    e = Math.max(e, lng);
    s = Math.min(s, lat);
    n = Math.max(n, lat);
  }
  // A piece across 180° (Fiji, Chukotka) gets the full width, so it is never wrongly skipped.
  return e - w > 180 ? { rings, w: -180, s, e: 180, n } : { rings, w, s, e, n };
};

const shapeCache = new WeakMap<RegionGeometry, Shape>();
const shapeOf = (geometry: RegionGeometry): Shape => {
  let shape = shapeCache.get(geometry);
  if (!shape) {
    const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as number[][][][];
    const pieces = polygons.filter((p) => p[0]?.length > 2).map(pieceOf);
    shape = {
      pieces,
      w: Math.min(180, ...pieces.map((p) => p.w)),
      e: Math.max(-180, ...pieces.map((p) => p.e)),
      s: Math.min(90, ...pieces.map((p) => p.s)),
      n: Math.max(-90, ...pieces.map((p) => p.n)),
    };
    shapeCache.set(geometry, shape);
  }
  return shape;
};

/** Even-odd ray test over a polygon's rings (holes included). Longitudes are taken as given. */
const inRings = (lng: number, lat: number, rings: number[][][]): boolean => {
  let inside = false;
  for (const ring of rings)
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
      const [xi, yi] = ring[i];
      const [xj, yj] = ring[j];
      if (yi > lat !== yj > lat && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
    }
  return inside;
};

/** Whether a point is on a shape, trying it at ±360° too for pieces drawn past 180°. */
const onShape = (point: Point, shape: Shape): boolean =>
  shape.pieces.some(
    (p) =>
      point.lat >= p.s &&
      point.lat <= p.n &&
      [0, 360, -360].some((k) => point.lng + k >= p.w && point.lng + k <= p.e && inRings(point.lng + k, point.lat, p.rings)),
  );

/** Grid points across the frame's shorter side; the longer side gets more in proportion. */
const GRID = 16;

/**
 * The share of a frame that is land, 0–1. `halfSpan` is the frame's half-size across its shorter side,
 * in the map's units (as localScene takes it); `aspect` is the box's width ÷ height.
 */
export const landShare = (centre: Point, halfSpan: number, aspect: number, land: RegionGeometry[]): number => {
  const invert = lambertInvert(centre);
  const halfX = aspect >= 1 ? halfSpan * aspect : halfSpan;
  const halfY = aspect >= 1 ? halfSpan : halfSpan / aspect;
  // Only shapes that can reach the frame: within the angle of its corners from the centre.
  const reach = (2 * Math.asin(Math.min(1, Math.hypot(halfX, halfY) / 2))) / RAD;
  const [s0, n0] = [centre.lat - reach, centre.lat + reach];
  const nearPole = n0 >= 89 || s0 <= -89;
  const dLng = nearPole ? 180 : reach / Math.cos(centre.lat * RAD) + reach;
  const overlapsLng = (w: number, e: number): boolean =>
    dLng >= 180 || [-360, 0, 360].some((k) => w + k <= centre.lng + dLng && e + k >= centre.lng - dLng);
  const shapes = land.map(shapeOf).filter(({ w, s, e, n }) => n >= s0 && s <= n0 && overlapsLng(w, e));
  const nx = Math.round(GRID * (halfX / Math.min(halfX, halfY)));
  const ny = Math.round(GRID * (halfY / Math.min(halfX, halfY)));
  let hits = 0;
  let total = 0;
  for (let i = 0; i < nx; i += 1)
    for (let j = 0; j < ny; j += 1) {
      const point = invert(-halfX + ((i + 0.5) * 2 * halfX) / nx, -halfY + ((j + 0.5) * 2 * halfY) / ny);
      total += 1;
      if (!point) continue;
      if (shapes.some((shape) => onShape(point, shape))) hits += 1;
    }
  return total ? hits / total : 0;
};

/** The least share of the frame that must be land other than the place (about a coast's worth). */
export const MIN_LAND_SHARE = 0.06;
/** The widest frame, about 6,700 km either side: enough for Tonga or French Polynesia to show Australia
 * or the Americas, and still drawn cleanly (the map's 90° rim stays at the frame's corners). */
export const MAX_HALF_SPAN = 1.05;
const GROW = 1.2;

/**
 * The frame for a place: from `start` (sized to the place), wider in steps until at least
 * MIN_LAND_SHARE of it is other land, or the widest frame is reached.
 */
export const spotHalfSpan = (centre: Point, start: number, aspect: number, otherLand: RegionGeometry[]): number => {
  let halfSpan = Math.min(start, MAX_HALF_SPAN);
  while (halfSpan < MAX_HALF_SPAN && landShare(centre, halfSpan, aspect, otherLand) < MIN_LAND_SHARE) {
    halfSpan = Math.min(MAX_HALF_SPAN, halfSpan * GROW);
  }
  return halfSpan;
};

/**
 * How to draw a map whose foot lies behind a window, so its place comes out in the middle of the part in view: on a
 * frame taller by that foot, which is then moved up by as much. `halfSpan` is what the part in view should span.
 */
export const aboveFoot = (width: number, height: number, foot: number, halfSpan: number): { height: number; halfSpan: number; shift: number } => ({
  height: height + foot,
  halfSpan: (halfSpan * Math.min(width, height + foot)) / Math.min(width, height - foot),
  shift: foot ? -foot : 0,
});

/** How far two fingers can draw the map back, to show where its place lies (WM, 26 Dec 2026): until it is three times
 * as wide and as tall. It can't be drawn larger than it opens. */
export const WIDEST_SPOT = 3;

/**
 * The smallest the map may be drawn, as a share of how it opens: a third at most, and never so small that the edge of
 * the half of the world it can show (Lambert's 90° circle, √2 from its centre) comes into the part in view. `reach` is
 * from the place to the furthest corner of the part in view and `perRadian` the map's scale, both in the drawing's
 * units. 1 for a map that opens as wide as a map can be (a remote island's): it can't be drawn back at all.
 */
export const smallestSpot = (reach: number, perRadian: number): number => Math.min(1, Math.max(1 / WIDEST_SPOT, reach / (Math.SQRT2 * perRadian)));

/** A size kept between the smallest and how the map opens. */
export const keptSpotSize = (size: number, smallest: number): number => Math.min(1, Math.max(Math.min(1, smallest), size));

/**
 * The same map on a frame `times` as wide and as tall about the same centre, at the same scale: what localScene is to
 * draw, and how far to move it, so the land round the opening frame is there when the map is drawn back.
 */
export const widerFrame = (
  width: number,
  frame: { height: number; halfSpan: number; shift: number },
  times: number,
): { width: number; height: number; halfSpan: number; shift: [number, number] } => ({
  width: width * times,
  height: frame.height * times,
  halfSpan: frame.halfSpan * times,
  shift: [(-(times - 1) * width) / 2, frame.shift - ((times - 1) * frame.height) / 2],
});
