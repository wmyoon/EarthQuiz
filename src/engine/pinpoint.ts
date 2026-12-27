// Pinpoint: drop a pin on the named place, scored by distance. The World's difficulty tiers come from
// familiarity and size; China's from how the place is named (English, Chinese, Chinese or 简称: WM,
// 11 Dec 2026). Region filters narrow the pool. Rounds are five places, or fewer when a region is small.
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord, QuizDimension, UnitProgress } from '../types';
import { buildRoundQuestions, RepetitionWeight, RoundQuestion } from './picker';

export type Tier = 'easy' | 'medium' | 'hard' | 'borderless';
/** Each map's levels, in their order. The World has one more: the countries joined to another, on a map that shows no borders (WM, 24 Dec 2026). */
export const TIERS: Record<GeoScope, Tier[]> = { world: ['easy', 'medium', 'hard', 'borderless'], china: ['easy', 'medium', 'hard'] };
/** The level, or this map's first if it hasn't got it: Borders hidden is the World's alone. */
export const tierIn = (scope: GeoScope, tier: Tier): Tier => (TIERS[scope].includes(tier) ? tier : TIERS[scope][0]);
export const PINPOINT_ROUND = 5;
/** A region needs at least this many places to make a round. */
export const MIN_POOL = 3;

/**
 * The tiers in the player's words: what is asked, never how hard it is (WM, 23 Dec 2026: none of the games is easy; they
 * were Easy, Normal and Hard). Rounds already in the list on Results keep the words they were recorded with.
 * Two of the World's say what they hold wherever the name stands (WM, 26 Dec 2026): "Most" left "most of what?" open,
 * and "No borders" read as the countries that have none.
 */
export const TIER_LABEL: Record<GeoScope, Record<Tier, string>> = {
  world: { easy: 'Well-known', medium: 'All but the smallest', hard: 'All', borderless: 'Borders hidden' },
  china: { easy: 'English', medium: 'Chinese', hard: 'Short names', borderless: 'English' }, // (it hasn't got the last: tierIn)
};
/** What the tiers choose between, asked of the player over the list of them (WM, 26 Dec 2026; it was "Countries" and "Names"). */
export const TIER_CHOICE: Record<GeoScope, string> = { world: 'Which countries?', china: 'Which names?' };

/**
 * What a tier holds, on one line under its name. `count`: how many places it has, in the region played. `territories`:
 * whether one of all the places there is not a country (Greenland, Guam), which is why the World has 212.
 */
export const tierLine = (scope: GeoScope, tier: Tier, count: (tier: Tier) => number, territories = false): string => {
  if (scope === 'china') {
    if (tier === 'medium') return 'In Chinese, in full: 吉林省.';
    return tier === 'hard' ? 'In Chinese, in full (吉林省) or short (吉).' : 'In English: Jilin.';
  }
  const places = count(tier);
  if (tier === 'easy') return `${places} countries, each over 3 million people.`;
  if (tier === 'medium') return `${places} countries, each over 1,000 km².`;
  // The level's name says what happens to the map; its line, which countries: the islands on their own are left out.
  if (tier === 'borderless') return `The ${places} countries joined to another.`;
  return `All ${places} countries${territories ? ' and territories' : ''}.`;
};

/**
 * The 53 not joined to another of the 212 by land, a bridge or a tunnel. A map without borders makes them no harder to find,
 * so Borders hidden asks only the other 159 (WM, 24 Dec 2026). Singapore and Bahrain have a bridge; Cuba and Cyprus
 * border only bases and a buffer zone. A test holds this list to the map's facts.
 */
const NOT_JOINED = new Set(
  (
    'ABW ASM ATG AUS BHS BMU BRB COM CPV CUB CUW CYM CYP DMA FJI FRO FSM GRD GRL GUM IMN ISL JAM JPN KIR KNA LCA ' +
    'LKA MDG MDV MHL MLT MNP MUS NCL NRU NZL PHL PLW PRI PYF SLB STP SYC TCA TON TTO TUV VCT VGB VIR VUT WSM'
  ).split(' '),
);

export const inTier = (unit: GeoUnitRecord, scope: GeoScope, tier: Tier): boolean => {
  if (tier === 'hard' || scope === 'china') return true;
  if (tier === 'borderless') return !NOT_JOINED.has(unit.id);
  const area = unit.areaKm2.value;
  return tier === 'easy' ? unit.population.value >= 3_000_000 && area >= 30_000 : area >= 1_000;
};

/**
 * China's groups are the data's four regions, with Hong Kong, Macau and Taiwan in a group of their
 * own (decision D6: nothing re-assigned, no new statement about anyone's status).
 */
const CHINA_SEPARATE = new Set(['CN-HK', 'CN-MO', 'CN-TW']);

export type RegionId = string;
export const ALL_REGIONS: RegionId = 'all';
/** China: a choice in the region list, the divisions of 100,000 km² or more. */
export const LARGER_ONLY: RegionId = 'larger';
const LARGER_KM2 = 100_000;
/** The data's group for far-flung islands: in the whole world, but not a region to choose (WM, 11 Dec 2026). */
export const OPEN_OCEAN: RegionId = 'seven-seas-open-ocean';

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
  if (id === LARGER_ONLY) return 'Larger only';
  if (id === 'hk-macau-taiwan') return 'Hong Kong, Macau and Taiwan';
  if (id === OPEN_OCEAN) return 'Open-ocean islands';
  const words = id.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
  return scope === 'china' ? `${words} region` : words;
};

/**
 * What Pinpoint and Quick Pick are for, in a few words: the title of the window before a round (WM, 26 Dec 2026). A round of
 * one region, from the Passport or a public page's link, names it there: the region isn't chosen in the window (WM,
 * 23 Dec 2026). China's are places, not provinces: one group is Hong Kong, Macau and Taiwan.
 */
const within = (scope: GeoScope, region: RegionId): string => ` ${scope === 'china' && region !== 'hk-macau-taiwan' ? 'in the' : 'in'} ${regionLabel(region, scope)}`;
/** What a round asks about, one of them: "country", "province", or "place" in one of China's regions. */
export const placeWord = (scope: GeoScope, region: RegionId = ALL_REGIONS): string =>
  scope === 'world' ? 'country' : region === ALL_REGIONS || region === LARGER_ONLY ? 'province' : 'place';
const plural = (word: string): string => (word === 'country' ? 'countries' : `${word}s`);
const aim = (verb: string, where: Record<GeoScope, string>, scope: GeoScope, region: RegionId): string =>
  region === LARGER_ONLY
    ? `${verb} the larger provinces`
    : `${verb} ${plural(placeWord(scope, region))}${region === ALL_REGIONS ? ` ${where[scope]}` : within(scope, region)}`;
/** `flat`: the World is on its flat map, not the globe (China always is). */
export const pinpointAim = (scope: GeoScope, region: RegionId = ALL_REGIONS, flat = false): string =>
  aim('Find', { world: flat ? 'on the map' : 'on the globe', china: 'on the map' }, scope, region);
export const nameItAim = (scope: GeoScope, region: RegionId = ALL_REGIONS): string => aim('Name', { world: 'on the map', china: 'on the map' }, scope, region);
/** How many a round asks, in words with what they are: "Five countries", "Three places". */
export const countOf = (count: number, scope: GeoScope, region: RegionId = ALL_REGIONS): string => {
  const word = placeWord(scope, region);
  return `${['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][count] ?? count} ${count === 1 ? word : plural(word)}`;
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
    .filter(([id]) => id !== OPEN_OCEAN)
    .map(([id, count]) => ({ id, label: regionLabel(id, scope), count, playable: count >= MIN_POOL }))
    .sort((a, b) => a.label.localeCompare(b.label));
  const larger = scope === 'china' ? pinpointPool(scope, units, tier, LARGER_ONLY).length : 0;
  return [
    { id: ALL_REGIONS, label: scope === 'world' ? 'Whole world' : 'All of China', count: total, playable: total >= MIN_POOL },
    ...(larger ? [{ id: LARGER_ONLY, label: 'Larger only, 100,000 km² or more', count: larger, playable: larger >= MIN_POOL }] : []),
    ...regions,
  ];
};

/**
 * The region a Pinpoint round can actually use: the one asked for if it's playable at this level, else the
 * first option the intro shows (audit C-09, 13 Dec 2026: an unknown or too-small region showed "Whole world" but
 * Play did nothing).
 */
export const playableRegion = (scope: GeoScope, units: GeoUnitRecord[], tier: Tier, region: RegionId): RegionId => {
  const options = regionOptions(scope, units, tier);
  return options.find((option) => option.id === region && option.playable)?.id ?? options.find((option) => option.playable)?.id ?? ALL_REGIONS;
};

export const pinpointPool = (scope: GeoScope, units: GeoUnitRecord[], tier: Tier, region: RegionId): GeoUnitRecord[] =>
  units.filter(
    (unit) =>
      inTier(unit, scope, tier) &&
      (scope === 'china' && region === LARGER_ONLY ? unit.areaKm2.value >= LARGER_KM2 : inRegion(unit, scope, region)),
  );

/**
 * The levels with enough places for a round here. In Oceania only Papua New Guinea is joined to another, so it has no
 * Borders hidden.
 */
export const tiersFor = (scope: GeoScope, units: GeoUnitRecord[], region: RegionId): Tier[] =>
  TIERS[scope].filter((tier) => pinpointPool(scope, units, tier, region).length >= MIN_POOL);

/** True if the tier names places in Chinese (China's Chinese and Short names). */
export const asksInChinese = (scope: GeoScope, tier: Tier): boolean => scope === 'china' && tier !== 'easy';

/** What a China place is asked by: Chinese, its full Chinese name; Short names, half the time that, otherwise one of its 简称. */
export const chineseAsk = (unit: GeoUnitRecord, tier: Tier, rng: () => number): string => {
  if (tier === 'medium' && unit.nameLocal) return unit.nameLocal;
  const names = CHINA_ABBREVIATIONS[unit.id]?.names ?? [];
  if (unit.nameLocal && (names.length === 0 || rng() < 0.5)) return unit.nameLocal;
  return names[Math.floor(rng() * names.length)]?.char ?? unit.name;
};

/**
 * Where a setup's best score is kept. China's tiers changed on 11 Dec 2026: what was Hard (all 34, in
 * English) is now English (`easy`), and what was Easy is now that with "Larger only", so their bests carry over.
 * Chinese and Short names are new, so theirs start again.
 */
export const pinpointBestKey = (scope: GeoScope, tier: Tier, region: RegionId): string => {
  if (scope === 'world') return `pinpoint:world:${tier}:${region}`;
  if (tier !== 'easy') return `pinpoint:china:${tier === 'medium' ? 'chinese-name' : 'chinese-any'}:${region}`;
  return region === LARGER_ONLY ? 'pinpoint:china:easy:all' : `pinpoint:china:hard:${region}`;
};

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
  const questions = buildRoundQuestions(scope, pool, dimensions, seed, avoid, history, repetition);
  if (!asksInChinese(scope, tier)) return questions;
  const rng = mulberry32(seed + 137);
  return questions.map((question) => ({ ...question, askedAs: chineseAsk(question.unit, tier, rng) }));
};

export const isTier = (value: string | undefined): value is Tier => TIERS.world.includes(value as Tier);
