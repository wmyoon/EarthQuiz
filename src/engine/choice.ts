// Quick Pick (Phase 3g, WM #10): a map highlights one place; pick its name from four. 10 questions (World)
// or 8 (China), up to 5,000 for the right name, less as time passes (timedPoints), 0 otherwise. The whole World has
// three difficulties, and its Easy has no clock (WM, 28 Dec 2026): there the right name scores 5,000 however long it takes.
//
// Fairness by construction (PHASE3-PLAN decision 11, simulated in the unit tests): nothing visible
// before the pick may point to the answer more often than 1 in 4.
// - World: four places of similar size from one region (a window of 8 in size order, at a random offset
//   around a random place), then the answer is drawn from among the four.
// - China: the four are built first (a place and its three nearest places), then the answer is drawn
//   from among them, so "the most central of the four" is the answer only by chance.
// - So any rule that looks only at the four (biggest, middle-sized, most central, longest name, odd one
//   out, position) is right 1 time in 4. No place appears twice in a round, as answer or option.
//
// Recognition is weaker evidence than recall: results carry `recognition`, so a right pick schedules a
// place as Good at most and never counts towards a Passport stamp (srs.ts, passport.ts).
import { haversineDistanceKm } from '../lib/geo';
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord } from '../types';
import { ANSWER_XP } from './levels';
import { MARK_POINTS } from './scoring';
import { ALL_REGIONS, inRegion, inTier, OPEN_OCEAN, regionOf } from './pinpoint';

export const CHOICE_SIZE: Record<GeoScope, number> = { world: 10, china: 8 };
export const CHOICE_POINTS = 5000;
/** Each question has 10 seconds (WM, 8 Dec 2026; was 20); a right pick scores for the time left. */
export const SPOT_SECONDS = 10;
/** A right pick within this many seconds earns full marks (WM, 7 Dec 2026). */
export const SPOT_FULL_SECONDS = 1;

/**
 * A right pick's points: 10 marks within the first second, then a mark less for each second after it, and never
 * under 1 mark (WM, 22 Dec 2026). The clock and its second of grace are as they were.
 */
export const timedPoints = (ms: number): number => {
  const late = Math.max(0, Math.ceil((ms - SPOT_FULL_SECONDS * 1000) / 1000));
  return Math.max(MARK_POINTS, CHOICE_POINTS - late * MARK_POINTS);
};
const WINDOW = 8;

export type ChoiceQuestion = { unitId: string; options: string[] };

/**
 * The whole World's difficulties (WM, 28 Dec 2026), by their codes, in their order: Easy is the well-known countries
 * with no clock (`untimed`), Normal the same countries against the clock (`easy`), Hard all but the smallest against
 * the clock (`medium`). The last two were the game's two levels from 23 Dec 2026, called by what they ask, and keep the
 * codes they had: those are the names of the tiers they draw their countries from (inTier, engine/pinpoint.ts), and
 * what settings, rounds left under way, bests and the records know them by. Every country isn't here: a micro-state
 * would be a dot on the map. China, and a round of one region, have the clock and no choice.
 */
export type ChoiceLevel = 'untimed' | 'easy' | 'medium';
export const CHOICE_LEVELS: ChoiceLevel[] = ['untimed', 'easy', 'medium'];
export const CHOICE_LEVEL_LABEL: Record<ChoiceLevel, string> = { untimed: 'Easy', easy: 'Normal', medium: 'Hard' };
/** The tier a difficulty draws its countries from. */
export const choiceTier = (level: ChoiceLevel): 'easy' | 'medium' => (level === 'medium' ? 'medium' : 'easy');
/** True if a round at this difficulty is against the clock. A round with no difficulty (China, one region) always is. */
export const isTimed = (level: ChoiceLevel | undefined): boolean => level !== 'untimed';
/** What a difficulty asks, on one line under its name: how many countries (`count`), and the clock (WM's lines, 28 Dec 2026). */
export const choiceLevelLine = (level: ChoiceLevel, count: number): string => `${count} countries. ${isTimed(level) ? `${SPOT_SECONDS} seconds each.` : 'Untimed.'}`;
/** A right pick's points: by the clock, or all of them where there is none. */
export const choicePoints = (level: ChoiceLevel | undefined, ms: number): number => (isTimed(level) ? timedPoints(ms) : CHOICE_POINTS);

/** Too small to make out on the map of China without zooming (WM, 11 Dec 2026): never asked, nor one of the four names. */
const TOO_SMALL = new Set(['CN-HK', 'CN-MO']);

/** World: the difficulty's countries, never a micro-state (it'd be a dot on the map); China: every division but Hong Kong and Macau. */
export const choicePool = (scope: GeoScope, units: GeoUnitRecord[], level: ChoiceLevel = 'medium'): GeoUnitRecord[] =>
  units.filter((u) => (scope === 'world' ? inTier(u, scope, choiceTier(level)) : !TOO_SMALL.has(u.id)));

/**
 * The region a country's four names come from when the whole World is played. A region with fewer than four countries at
 * a level can't make a four of its own, and its countries would never be asked: Oceania's three well-known ones (Australia,
 * New Zealand, Papua New Guinea) are taken with Asia's, and Mauritius, in no region, with Africa's.
 */
const homeOf = (unit: GeoUnitRecord, level: ChoiceLevel): string => {
  const region = regionOf(unit, 'world');
  if (region === OPEN_OCEAN) return 'africa';
  return choiceTier(level) === 'easy' && region === 'oceania' ? 'asia' : region;
};

const shuffle = <T,>(items: T[], rng: () => number): T[] => {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const k = Math.floor(rng() * (i + 1));
    [out[i], out[k]] = [out[k], out[i]];
  }
  return out;
};

const worldRound = (pool: GeoUnitRecord[], rng: () => number, region: string, size: number, level: ChoiceLevel): ChoiceQuestion[] => {
  const used = new Set<string>();
  const questions: ChoiceQuestion[] = [];
  const targets = shuffle(pool.filter((u) => inRegion(u, 'world', region)), rng);
  for (const target of targets) {
    if (questions.length >= size) break;
    if (used.has(target.id)) continue;
    // The other three come from the chosen region (Russia in an Asia round is among Asian places).
    const home = region === ALL_REGIONS ? homeOf(target, level) : region;
    const list = pool
      .filter((u) => (inRegion(u, 'world', home) || (region === ALL_REGIONS && homeOf(u, level) === home)) && (u.id === target.id || !used.has(u.id)))
      .sort((a, b) => b.areaKm2.value - a.areaKm2.value || a.id.localeCompare(b.id));
    if (list.length < 4) continue;
    const w = Math.min(WINDOW, list.length);
    const at = list.findIndex((u) => u.id === target.id);
    const lo = Math.max(0, at - w + 1);
    const hi = Math.min(at, list.length - w);
    const offset = lo + Math.floor(rng() * (hi - lo + 1));
    const others = shuffle(
      list.slice(offset, offset + w).filter((u) => u.id !== target.id),
      rng,
    ).slice(0, 3);
    const four = [target, ...others];
    for (const u of four) used.add(u.id);
    // The answer is drawn from the four only now, so no feature of the four (biggest, middle, longest
    // name…) can point to it: a window clamped at the end of the size list would otherwise favour the
    // extremes (27% for "the biggest" in simulation).
    const answer = four[Math.floor(rng() * 4)];
    questions.push({ unitId: answer.id, options: shuffle(four, rng).map((u) => u.id) });
  }
  return questions;
};

const chinaRound = (pool: GeoUnitRecord[], rng: () => number, region: string, size: number): ChoiceQuestion[] => {
  const used = new Set<string>();
  const questions: ChoiceQuestion[] = [];
  const seeds = shuffle(region === ALL_REGIONS ? pool : pool.filter((u) => regionOf(u, 'china') === region), rng);
  for (const seed of seeds) {
    if (questions.length >= size) break;
    if (used.has(seed.id)) continue;
    const near = pool
      .filter((u) => u.id !== seed.id && !used.has(u.id))
      .map((u) => ({ u, km: haversineDistanceKm(seed.labelPoint, u.labelPoint) }))
      .sort((a, b) => a.km - b.km || a.u.id.localeCompare(b.u.id))
      .slice(0, 3)
      .map((x) => x.u);
    if (near.length < 3) continue;
    const four = [seed, ...near];
    for (const u of four) used.add(u.id);
    const answer = four[Math.floor(rng() * 4)];
    questions.push({ unitId: answer.id, options: shuffle(four, rng).map((u) => u.id) });
  }
  return questions;
};

/**
 * Quick Pick XP (Gate 3, R1-6 then R2-3). A pick from four is right a quarter of the time by luck, so each
 * answer moves a running balance: +1 right, -1/2 wrong (a little below zero on average when guessing, so
 * guessing drifts down). XP is paid only when the balance passes its best so far, so luck that is later
 * given back pays nothing, however short the rounds. The balance never sinks more than LEDGER_DEPTH below
 * its best, so even after a long spell of guessing, good play earns again within a few rounds. Each unit
 * pays what a great answer does, 4 practice XP (engine/levels.ts).
 */
export type SpotLedger = { balance: number; best: number };
export const LEDGER_DEPTH = 50;
export const settleSpotLedger = (ledger: SpotLedger, right: number, wrong: number): { ledger: SpotLedger; xp: number } => {
  const balance = Math.max(ledger.best - LEDGER_DEPTH, ledger.balance + right - wrong / 2);
  const gain = Math.max(0, balance - ledger.best);
  return { ledger: { balance, best: Math.max(ledger.best, balance) }, xp: gain * ANSWER_XP.great };
};

/** Questions a region can fill without repeating a place (four per question), at most CHOICE_SIZE. */
export const choiceRoundSize = (scope: GeoScope, units: GeoUnitRecord[], region: string): number => {
  if (region === ALL_REGIONS || scope === 'china') return CHOICE_SIZE[scope];
  return Math.min(CHOICE_SIZE[scope], Math.floor(units.filter((u) => inRegion(u, scope, region)).length / 4));
};

/**
 * One round. `region`: one region's, from a public page's link (a smaller region gives a shorter round); `level`: the
 * difficulty, for the whole World: it says which countries (Easy and Normal draw the same ones).
 */
export const buildChoiceRound = (
  scope: GeoScope,
  units: GeoUnitRecord[],
  seed: number,
  region: string = ALL_REGIONS,
  level: ChoiceLevel = 'medium',
): ChoiceQuestion[] => {
  const rng = mulberry32(seed);
  // China's regions are too small for fair fours without repeats (Northeast has 3 places), so China
  // always plays the whole country (Gate 3, R1-2).
  if (scope === 'china') return chinaRound(choicePool(scope, units), rng, ALL_REGIONS, CHOICE_SIZE.china);
  // A World region plays every place in it (micro-states too, ringed on the map), so even South America
  // (12 places) gives a round of its own, shorter, rather than quietly playing the whole world.
  if (region !== ALL_REGIONS) return worldRound(units, rng, region, choiceRoundSize(scope, units, region), 'medium');
  return worldRound(choicePool(scope, units, level), rng, region, CHOICE_SIZE.world, level);
};
