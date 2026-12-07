// Pinpoint: drop a pin on the named place, scored by distance. Difficulty tiers come from familiarity
// and size; region filters narrow the pool. Rounds are five places, or fewer when a region is small.
import { GeoScope, GeoUnitRecord, QuizDimension, UnitProgress } from '../types';
import { buildRoundQuestions, RepetitionWeight, RoundQuestion } from './picker';

export type Tier = 'easy' | 'medium' | 'hard';
export const TIERS: Tier[] = ['easy', 'medium', 'hard'];
export const PINPOINT_ROUND = 5;
/** A region needs at least this many places to make a round. */
export const MIN_POOL = 3;

export const TIER_LABEL: Record<Tier, string> = { easy: 'Easy', medium: 'Medium', hard: 'Hard' };

/** What each tier includes, in the player's words (shown on the setup screen). */
export const TIER_RULE: Record<GeoScope, Record<Tier, string>> = {
  world: {
    easy: 'Well-known countries: at least 3 million people and 30,000 km².',
    medium: 'Everything except micro-states (under 1,000 km²).',
    hard: 'Every country, micro-states and small islands included.',
  },
  china: {
    easy: 'The larger divisions (100,000 km² or more).',
    medium: 'Everything except Hong Kong and Macau.',
    hard: 'All 34 province-level divisions.',
  },
};

export const inTier = (unit: GeoUnitRecord, scope: GeoScope, tier: Tier): boolean => {
  if (tier === 'hard') return true;
  const area = unit.areaKm2.value;
  if (scope === 'world') {
    return tier === 'easy' ? unit.population.value >= 3_000_000 && area >= 30_000 : area >= 1_000;
  }
  return tier === 'easy' ? area >= 100_000 : area >= 2_000;
};

/**
 * China's groups are the data's four regions, with Hong Kong, Macau and Taiwan in a group of their
 * own (decision D6: nothing re-assigned, no new statement about anyone's status).
 */
const CHINA_SEPARATE = new Set(['CN-HK', 'CN-MO', 'CN-TW']);

export type RegionId = string;
export const ALL_REGIONS: RegionId = 'all';

export const regionOf = (unit: Pick<GeoUnitRecord, 'id' | 'regionHint'>, scope: GeoScope): RegionId => {
  if (scope === 'china' && CHINA_SEPARATE.has(unit.id)) return 'hk-macau-taiwan';
  return unit.regionHint.toLowerCase().replace(/[^a-z]+/g, '-').replace(/^-|-$/g, '');
};

/**
 * World places in more than one region: Russia spans Europe and Asia, so it's in both groups
 * (WM, 7 Dec 2026). Its data region (Europe) stays its main one; this only adds the second.
 */
const ALSO_IN: Record<string, RegionId[]> = { RUS: ['asia'] };

/** Every region a place belongs to, its main one first. */
export const regionsOf = (unit: Pick<GeoUnitRecord, 'id' | 'regionHint'>, scope: GeoScope): RegionId[] => {
  const main = regionOf(unit, scope);
  const more = scope === 'world' ? (ALSO_IN[unit.id] ?? []).filter((id) => id !== main) : [];
  return [main, ...more];
};

/** True if the place is in the region (or the region is "all"). */
export const inRegion = (unit: Pick<GeoUnitRecord, 'id' | 'regionHint'>, scope: GeoScope, region: RegionId): boolean =>
  region === ALL_REGIONS || regionsOf(unit, scope).includes(region);

export const regionLabel = (id: RegionId, scope: GeoScope): string => {
  if (id === 'hk-macau-taiwan') return 'Hong Kong, Macau and Taiwan';
  if (id === 'seven-seas-open-ocean') return 'Open-ocean islands';
  const words = id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  return scope === 'china' ? `${words} region` : words;
};

export type RegionOption = { id: RegionId; label: string; count: number; playable: boolean };

/** Regions for this scope and tier, with how many places each holds; "all" first. */
export const regionOptions = (scope: GeoScope, units: GeoUnitRecord[], tier: Tier): RegionOption[] => {
  const counts = new Map<RegionId, number>();
  let total = 0;
  for (const unit of units) {
    if (!inTier(unit, scope, tier)) continue;
    total += 1;
    for (const id of regionsOf(unit, scope)) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const regions = [...counts.entries()]
    .map(([id, count]) => ({ id, label: regionLabel(id, scope), count, playable: count >= MIN_POOL }))
    .sort((a, b) => a.label.localeCompare(b.label));
  return [{ id: ALL_REGIONS, label: scope === 'world' ? 'Whole world' : 'All of China', count: total, playable: total >= MIN_POOL }, ...regions];
};

export const pinpointPool = (scope: GeoScope, units: GeoUnitRecord[], tier: Tier, region: RegionId): GeoUnitRecord[] =>
  units.filter((unit) => inTier(unit, scope, tier) && inRegion(unit, scope, region));

/** Five location questions (fewer if the region is small), each about a different place. */
export const buildPinpointRound = (
  scope: GeoScope,
  units: GeoUnitRecord[],
  tier: Tier,
  region: RegionId,
  seed: number,
  avoid: Set<string>,
  history: Record<string, UnitProgress>,
  repetition?: RepetitionWeight,
): RoundQuestion[] => {
  const pool = pinpointPool(scope, units, tier, region);
  if (pool.length < MIN_POOL) return [];
  const dimensions: QuizDimension[] = Array.from({ length: Math.min(PINPOINT_ROUND, pool.length) }, () => 'location');
  return buildRoundQuestions(scope, pool, dimensions, seed, avoid, history, repetition);
};

export const isTier = (value: string | undefined): value is Tier => value === 'easy' || value === 'medium' || value === 'hard';
