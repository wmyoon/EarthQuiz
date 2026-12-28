// Small places (WM, 7 Dec 2026: "the Maldives is almost impossible to find and to drop a pin on").
//
// Atlases and Wikipedia's locator maps draw a circle around places too small to see at map scale. We
// do the same: every place under SMALL_PLACE_KM2 gets a circle around each group of its islands, so it
// can be found. The circle only helps you find the place: scoring still uses the true land. A pin within
// NEAR_KM of a small place's real coast counts as on it, since at full zoom an islet is only a pixel or
// two. A pin elsewhere in the circle is scored by its real distance, as anywhere else. Every small
// place in the scope is marked all the time, so a circle never gives away which place a question is about.
import { distanceToGeometryKm, haversineDistanceKm } from './geo';
import { GeoUnitRecord, Point, RegionGeometry } from '../types';

/** Places smaller than this get markers (microstates and small island nations: Maldives, Malta, Mauritius…). */
export const SMALL_PLACE_KM2 = 2_500;
/** Island groups closer than this share one marker (the Maldives' atolls are one archipelago). */
const GROUP_GAP_KM = 150;
/** Room around the outermost island, so the circle never touches the land. */
const MARGIN_KM = 15;
/** The smallest marker: Monaco and Nauru still get a circle you can find and hit. */
export const MIN_MARKER_KM = 40;

export type Marker = { center: Point; radiusKm: number };

const toVector = (p: Point): [number, number, number] => {
  const lat = (p.lat * Math.PI) / 180;
  const lng = (p.lng * Math.PI) / 180;
  return [Math.cos(lat) * Math.cos(lng), Math.cos(lat) * Math.sin(lng), Math.sin(lat)];
};
const fromVector = ([x, y, z]: [number, number, number]): Point => {
  const r = Math.hypot(x, y, z) || 1;
  return { lat: (Math.asin(z / r) * 180) / Math.PI, lng: (Math.atan2(y, x) * 180) / Math.PI };
};
/** The middle of some points on the sphere (works across the 180° meridian: Kiribati, Fiji). */
const sphericalMean = (points: Point[]): Point => {
  const sum: [number, number, number] = [0, 0, 0];
  for (const p of points) {
    const v = toVector(p);
    sum[0] += v[0];
    sum[1] += v[1];
    sum[2] += v[2];
  }
  return fromVector(sum);
};

type Piece = { center: Point; radiusKm: number; vertices: Point[] };

const pieces = (geometry: RegionGeometry): Piece[] => {
  const polygons = (geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.coordinates) as number[][][][];
  return polygons.map((polygon) => {
    const vertices = polygon[0].map(([lng, lat]) => ({ lat, lng }));
    const center = sphericalMean(vertices);
    const radiusKm = Math.max(0, ...vertices.map((v) => haversineDistanceKm(center, v)));
    return { center, radiusKm, vertices };
  });
};

export const isSmallPlace = (unit: GeoUnitRecord): boolean => unit.areaKm2.value > 0 && unit.areaKm2.value < SMALL_PLACE_KM2;

const cache = new WeakMap<GeoUnitRecord, Marker[]>();

/** The markers for a small place: one circle per island group. Empty for everywhere else. */
export const markersFor = (unit: GeoUnitRecord): Marker[] => {
  const cached = cache.get(unit);
  if (cached) return cached;
  let result: Marker[] = [];
  if (isSmallPlace(unit)) {
    const all = pieces(unit.geometry);
    // Single-linkage groups: islands within GROUP_GAP_KM (edge to edge, roughly) join the same group.
    const group = all.map((_, i) => i);
    const find = (i: number): number => (group[i] === i ? i : (group[i] = find(group[i])));
    for (let i = 0; i < all.length; i += 1) {
      for (let j = i + 1; j < all.length; j += 1) {
        const gap = haversineDistanceKm(all[i].center, all[j].center) - all[i].radiusKm - all[j].radiusKm;
        if (gap <= GROUP_GAP_KM) group[find(i)] = find(j);
      }
    }
    const groups = new Map<number, Piece[]>();
    all.forEach((piece, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), piece]));
    result = [...groups.values()].map((members) => {
      const vertices = members.flatMap((m) => m.vertices);
      const center = sphericalMean(vertices);
      const reach = Math.max(0, ...vertices.map((v) => haversineDistanceKm(center, v)));
      return { center, radiusKm: Math.max(MIN_MARKER_KM, reach + MARGIN_KM) };
    });
  }
  cache.set(unit, result);
  return result;
};

/** How close to a small place's real coast a pin must be to count as on it. */
export const NEAR_KM = 25;

/** Whether a pin this far from the place's land counts as on it (small places only). */
export const closeEnoughToSmallPlace = (unit: GeoUnitRecord, distanceKm: number): boolean => isSmallPlace(unit) && distanceKm <= NEAR_KM;

/** A marker as a ring of points (for drawing), `steps` around. */
export const markerRing = (marker: Marker, steps = 72): Point[] => {
  const d = marker.radiusKm / 6371;
  const lat1 = (marker.center.lat * Math.PI) / 180;
  const lng1 = (marker.center.lng * Math.PI) / 180;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const bearing = (2 * Math.PI * i) / steps;
    const lat = Math.asin(Math.sin(lat1) * Math.cos(d) + Math.cos(lat1) * Math.sin(d) * Math.cos(bearing));
    const lng = lng1 + Math.atan2(Math.sin(bearing) * Math.sin(d) * Math.cos(lat1), Math.cos(d) - Math.sin(lat1) * Math.sin(lat));
    return { lat: (lat * 180) / Math.PI, lng: ((((lng * 180) / Math.PI + 540) % 360) - 180) };
  });
};

/** All the markers in a scope, for drawing (every small place, never just the one being asked). */
export const scopeMarkers = (units: GeoUnitRecord[]): Array<Marker & { id: string }> =>
  units.flatMap((unit) => markersFor(unit).map((m) => ({ ...m, id: unit.id })));

/**
 * Andorra, Liechtenstein, Monaco and San Marino: the small places on a larger one's land. A map without borders
 * (Pinpoint's Borders hidden) leaves their circles out, as they would point out countries on land meant to be blank.
 * All the others are islands: there to be seen, though at most zooms they can't be, so their circles stay.
 */
export const ON_A_MAINLAND: ReadonlySet<string> = new Set(['AND', 'LIE', 'MCO', 'SMR']);

/** Half the width of a fingertip on the glass, in px: a tap is taken to mean anything within this of it. */
export const FINGER_PX = 22;
/** How far out from one of those four's circle a fingertip still means it: this many times the circle's radius. */
const FINGER_REACH = 1.75;

/**
 * One of those four, for a tap on Learn's map that lands on the country round it (WM, 27 Dec 2026: Liechtenstein and
 * Andorra were hard to choose by tapping). At the closest zoom Liechtenstein is seven pixels wide, and with no sea
 * beside it a tap that missed opened Switzerland or Austria. So a tap in its circle chooses it, as a tap in the sea
 * of an island's circle does (smallPlaceAt). So does one just outside, within `fingerKm`: what half a fingertip
 * covers there at the map's zoom. That stops FINGER_REACH circles out, because on a map zoomed far out a fingertip
 * covers whole countries, and those have to stay their own.
 */
export const mainlandPlaceAt = (point: Point, units: GeoUnitRecord[], fingerKm = 0): GeoUnitRecord | null => {
  let best: { unit: GeoUnitRecord; km: number } | null = null;
  for (const unit of units) {
    if (!ON_A_MAINLAND.has(unit.id)) continue;
    for (const marker of markersFor(unit)) {
      const km = haversineDistanceKm(marker.center, point);
      const within = Math.max(marker.radiusKm, Math.min(fingerKm || 0, marker.radiusKm * FINGER_REACH));
      if (km <= within && (!best || km < best.km)) best = { unit, km };
    }
  }
  return best?.unit ?? null;
};

/**
 * The small place whose circle a point is in, for a tap on the Learn map that misses all land (WM,
 * 14 Dec 2026: micro islands couldn't be tapped, as their land is under a pixel wide). Where circles
 * overlap, the place whose land is nearest wins (WM, 14 Dec 2026: water off Hong Kong's islands opens
 * Hong Kong, water by Macau opens Macau).
 */
export const smallPlaceAt = (point: Point, units: GeoUnitRecord[]): GeoUnitRecord | null => {
  const inside = units.filter((unit) => markersFor(unit).some((m) => haversineDistanceKm(m.center, point) <= m.radiusKm));
  if (inside.length <= 1) return inside[0] ?? null;
  let best: { unit: GeoUnitRecord; km: number } | null = null;
  for (const unit of inside) {
    const km = distanceToGeometryKm(point, unit.geometry);
    if (!best || km < best.km) best = { unit, km };
  }
  return best?.unit ?? null;
};
