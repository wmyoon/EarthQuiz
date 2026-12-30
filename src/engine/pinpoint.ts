// Pinpoint: drop a pin on the named place, scored by distance. Three difficulties on each map, Easy, Normal and Hard
// (WM, 28 Dec 2026). The World's are which countries are asked, and whether the map shows borders; China's are how the
// place is named (English, Chinese, Chinese or 简称: WM, 11 Dec 2026). Region filters narrow the pool. Rounds are five
// places, or fewer when a region is small.
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord, QuizDimension, UnitProgress } from '../types';
import { buildRoundQuestions, RepetitionWeight, RoundQuestion } from './picker';

/**
 * A difficulty's code, as it is in addresses, saved rounds, bests and the records. The codes are older than the names
 * Easy, Normal and Hard (WM, 28 Dec 2026) and were not changed with them: in the World `hard` is Normal and
 * `borderless` is Hard (TIER_LABEL).
 */
export type Tier = 'easy' | 'medium' | 'hard' | 'borderless';
const ALL_TIERS: readonly Tier[] = ['easy', 'medium', 'hard', 'borderless'];
/**
 * Each map's difficulties, in their order: Easy, Normal, Hard. The World's are the well-known countries, every country
 * and territory, and the countries joined to another on a map that shows no borders (WM, 28 Dec 2026). The World's
 * `medium`, all but the smallest, was one of Pinpoint's until then; Quick Pick's Hard and Capital Flight still draw
 * their countries by it (inTier).
 */
export const TIERS: Record<GeoScope, Tier[]> = { world: ['easy', 'hard', 'borderless'], china: ['easy', 'medium', 'hard'] };
/**
 * The difficulty, or one this map has in its place. The World's `medium` is no longer Pinpoint's: its players go on at
 * Normal (`hard`), the next one up (WM, 28 Dec 2026). `borderless` is the World's alone: China opens at its first.
 */
export const tierIn = (scope: GeoScope, tier: Tier): Tier => (TIERS[scope].includes(tier) ? tier : scope === 'world' && tier === 'medium' ? 'hard' : TIERS[scope][0]);
export const PINPOINT_ROUND = 5;
/** A region needs at least this many places to make a round. */
export const MIN_POOL = 3;

/**
 * The difficulties in the player's words: Easy, Normal and Hard in every game (WM, 28 Dec 2026). From 23 Dec 2026 until
 * then they were named by what they ask (the World's: Well-known, All but the smallest, All, Borders hidden; China's:
 * English, Chinese, Short names); what each asks is now its line, where it is chosen (tierLine). A round in the list
 * on Results that was recorded under an older name is read as today's (engine/results.ts).
 */
export const TIER_LABEL: Record<GeoScope, Record<Tier, string>> = {
  // (`medium` is not one of Pinpoint's any more: tierIn. Rounds played at it are still in the list on Results and in
  // the reports, under the last name it had.)
  world: { easy: 'Easy', medium: 'All but the smallest', hard: 'Normal', borderless: 'Hard' },
  china: { easy: 'Easy', medium: 'Normal', hard: 'Hard', borderless: 'Easy' }, // (it hasn't got the last: tierIn)
};
/**
 * How many countries each of the World's tiers holds, in the whole World, and the last is of countries and territories.
 * For the Games page, which lists a game's difficulties without loading the map's places; a game's own window counts
 * them (and counts a region's). A test holds these to the map's facts.
 */
export const WORLD_TIER_COUNT: Record<Tier, number> = { easy: 125, medium: 175, hard: 212, borderless: 159 };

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
  // What happens to the map, then which countries: the islands on their own are left out (WM's line, 28 Dec 2026).
  if (tier === 'borderless') return `No borders: the ${places} joined to another.`;
  return `All ${places} countries${territories ? ' and territories' : ''}.`;
};

/**
 * The 53 not joined to another of the 212 by land, a bridge or a tunnel. A map without borders makes them no harder to find,
 * so the World's Hard, with no borders, asks only the other 159 (WM, 24 Dec 2026). Singapore and Bahrain have a bridge; Cuba and Cyprus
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
 * The difficulties with enough places for a round here. In Oceania only Papua New Guinea is joined to another, so it
 * has no Hard.
 */
export const tiersFor = (scope: GeoScope, units: GeoUnitRecord[], region: RegionId): Tier[] =>
  TIERS[scope].filter((tier) => pinpointPool(scope, units, tier, region).length >= MIN_POOL);

/** True if the tier names places in Chinese (China's Normal and Hard). */
export const asksInChinese = (scope: GeoScope, tier: Tier): boolean => scope === 'china' && tier !== 'easy';

/** What a China place is asked by: at Normal, its full Chinese name; at Hard, half the time that, otherwise one of its 简称. */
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

export const isTier = (value: string | undefined): value is Tier => ALL_TIERS.includes(value as Tier);

/**
 * Each map's regions as the Region list has them (WM, 30 Dec 2026): the whole map first, then China's larger divisions,
 * then the regions by name. For Games and the Passport, which list them without counting the map's places; a round's
 * own window counts them (regionOptions). A test holds these to the map's facts.
 */
export const REGION_IDS: Record<GeoScope, RegionId[]> = {
  world: [ALL_REGIONS, 'africa', 'asia', 'europe', 'north-america', 'oceania', 'south-america'],
  china: [ALL_REGIONS, LARGER_ONLY, 'central', 'east', 'hk-macau-taiwan', 'northeast', 'west'],
};
/**
 * How many of the World's places each region holds at each of Pinpoint's difficulties: WORLD_TIER_COUNT, region by
 * region. (China's difficulties are how a place is named: each asks every place in a region.) A test holds these to
 * the map's facts.
 */
export const REGION_TIER_COUNT: Record<RegionId, Partial<Record<Tier, number>>> = {
  [ALL_REGIONS]: { easy: WORLD_TIER_COUNT.easy, hard: WORLD_TIER_COUNT.hard, borderless: WORLD_TIER_COUNT.borderless },
  africa: { easy: 39, hard: 52, borderless: 48 },
  asia: { easy: 36, hard: 47, borderless: 43 },
  europe: { easy: 28, hard: 46, borderless: 42 },
  'north-america': { easy: 10, hard: 34, borderless: 14 },
  oceania: { easy: 3, hard: 19, borderless: 1 },
  'south-america': { easy: 10, hard: 12, borderless: 12 },
};
/** The World's regions with a place that is not a country (Greenland, Guam): their Normal says "and territories". */
export const REGIONS_WITH_TERRITORIES: ReadonlySet<RegionId> = new Set([ALL_REGIONS, 'europe', 'north-america', 'oceania']);

/** What a region is called where one is chosen: the whole map has a name there too. `long`: as its row in the list says it. */
export const regionName = (id: RegionId, scope: GeoScope, long = false): string =>
  id === ALL_REGIONS ? (scope === 'world' ? 'Whole world' : 'All of China') : id === LARGER_ONLY && long ? 'Larger only, 100,000 km² or more' : regionLabel(id, scope);

/** Whether a region has enough places for a round at a difficulty, without the map's places: tiersFor, from the counts above. */
export const regionHasTier = (scope: GeoScope, region: RegionId, tier: Tier): boolean =>
  REGION_IDS[scope].includes(region) && TIERS[scope].includes(tier) && (scope === 'china' || (REGION_TIER_COUNT[region]?.[tier] ?? 0) >= MIN_POOL);
/** The difficulties a region can be played at, in their order. Oceania has no Hard: only Papua New Guinea is joined to another. */
export const regionTiers = (scope: GeoScope, region: RegionId): Tier[] => TIERS[scope].filter((tier) => regionHasTier(scope, region, tier));
/** A difficulty's line for one region: the region's own count, and territories only where it has some. */
export const regionTierLine = (scope: GeoScope, region: RegionId, tier: Tier): string =>
  tierLine(scope, tier, (counted) => REGION_TIER_COUNT[region]?.[counted] ?? 0, REGIONS_WITH_TERRITORIES.has(region));
/** Beside a region in the list that the difficulty chosen can't play. (The World's Hard is the only one a region lacks.) */
export const REGION_OFF = 'Easy and Normal only';
