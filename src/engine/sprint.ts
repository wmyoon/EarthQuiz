// PARKED (WM, 5 Dec 2026): Sprint is out of the app until the core modes settle. Its screen is on the tag
// `sprint-parked`; this engine stays, type-checked and unit-tested, so it can come back without drifting.

// Sprint: find every place in a region on the flat map as fast as possible. A wrong click adds a time
// penalty. A timed mode, like Quick Pick: untimed play stays the default everywhere else (brief).
import { haversineDistanceKm } from '../lib/geo';
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord, RegionGeometry } from '../types';
import { pinpointPool, regionOptions, RegionOption } from './pinpoint';
import { shuffled } from './picker';

export const MISS_PENALTY_MS = 5_000;
/** A region needs this many places to make a sprint worth timing. */
export const MIN_SPRINT = 5;

/** Places in a sprint: no micro-states for the World (they can't be clicked fairly at region scale). */
export const sprintTier = (scope: GeoScope): 'medium' | 'hard' => (scope === 'world' ? 'medium' : 'hard');

/** Smallest place in a sprint: anything under 1,000 km² (Macau, micro-states) is a speck at region scale. */
export const MIN_SPRINT_AREA_KM2 = 1_000;
const sprintUnits = (units: GeoUnitRecord[]): GeoUnitRecord[] => units.filter((u) => u.areaKm2.value >= MIN_SPRINT_AREA_KM2);

const medianLng = (pool: GeoUnitRecord[]): number => [...pool.map((u) => u.labelPoint.lng)].sort((x, y) => x - y)[Math.floor(pool.length / 2)];

/**
 * A region's places. The flat map can't wrap across the date line, so in a region (not the whole scope)
 * a place on the far side of it from the rest is left out: Samoa and French Polynesia in Oceania
 * (Gate 2, R3-1). Otherwise the frame would span the whole world and every island would be a speck.
 */
export const sprintPool = (scope: GeoScope, units: GeoUnitRecord[], region: string): GeoUnitRecord[] => {
  const base = pinpointPool(scope, sprintUnits(units), sprintTier(scope), region);
  if (region === 'all' || !base.length) return base;
  const middle = medianLng(base);
  return base.filter((u) => Math.abs(u.labelPoint.lng - middle) <= 180);
};

export const sprintRegions = (scope: GeoScope, units: GeoUnitRecord[]): RegionOption[] =>
  regionOptions(scope, sprintUnits(units), sprintTier(scope)).map((r) => {
    const count = r.id === 'all' ? r.count : sprintPool(scope, units, r.id).length;
    return { ...r, count, playable: count >= MIN_SPRINT };
  });

export const sprintOrder = (pool: GeoUnitRecord[], seed: number): string[] => shuffled(pool.map((u) => u.id), mulberry32(seed));

/** Elapsed time plus penalties. */
export const sprintTime = (elapsedMs: number, misses: number): number => Math.max(0, elapsedMs) + misses * MISS_PENALTY_MS;

export const formatTime = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 100)) / 10;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
};

/** Planar ring area in degrees² (only to rank a place's polygons by size). */
const ringArea = (ring: number[][]): number => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(a / 2);
};

/** How far from the region's middle a frame point may be before it stops widening the map. */
export const FRAME_RADIUS_KM = 3_500;

/**
 * What the Sprint map is fitted to (Gate 2, R2-2): each place's main landmass (so France's frame is
 * France, not French Guiana), keeping only points within FRAME_RADIUS_KM of the region's middle (so
 * Russia doesn't stretch Europe to the Pacific). A place with nothing that close keeps its label point,
 * so part of every place is always in view.
 */
export const sprintFrame = (pool: GeoUnitRecord[]): RegionGeometry[] => {
  if (!pool.length) return [];
  const median = (values: number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const middle = { lat: median(pool.map((u) => u.labelPoint.lat)), lng: median(pool.map((u) => u.labelPoint.lng)) };
  return pool.map((unit) => {
    const polygons = unit.geometry.type === 'Polygon' ? [unit.geometry.coordinates as number[][][]] : (unit.geometry.coordinates as number[][][][]);
    const main = polygons.reduce((best, poly) => (ringArea(poly[0]) > ringArea(best[0]) ? poly : best), polygons[0]);
    // Same side of the date line as the region's middle only (the flat map doesn't wrap; R3-1).
    const near = main[0].filter(([lng, lat]) => Math.abs(lng - middle.lng) <= 180 && haversineDistanceKm({ lng, lat }, middle) <= FRAME_RADIUS_KM);
    const points = near.length ? near : [[unit.labelPoint.lng, unit.labelPoint.lat]];
    // A degenerate "polygon" is fine: the frame only reads its points.
    return { type: 'Polygon', coordinates: [points] } as RegionGeometry;
  });
};
