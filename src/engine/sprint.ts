// Sprint: find every place in a region on the flat map as fast as possible. A wrong click adds a time
// penalty. The only timed mode (brief): untimed play stays the default everywhere else.
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord } from '../types';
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

export const sprintRegions = (scope: GeoScope, units: GeoUnitRecord[]): RegionOption[] =>
  regionOptions(scope, sprintUnits(units), sprintTier(scope)).map((r) => ({ ...r, playable: r.count >= MIN_SPRINT }));

export const sprintPool = (scope: GeoScope, units: GeoUnitRecord[], region: string): GeoUnitRecord[] =>
  pinpointPool(scope, sprintUnits(units), sprintTier(scope), region);

export const sprintOrder = (pool: GeoUnitRecord[], seed: number): string[] => shuffled(pool.map((u) => u.id), mulberry32(seed));

/** Elapsed time plus penalties. */
export const sprintTime = (elapsedMs: number, misses: number): number => Math.max(0, elapsedMs) + misses * MISS_PENALTY_MS;

export const formatTime = (ms: number): string => {
  const total = Math.max(0, Math.round(ms / 100)) / 10;
  const minutes = Math.floor(total / 60);
  const seconds = total - minutes * 60;
  return `${minutes}:${seconds.toFixed(1).padStart(4, '0')}`;
};
