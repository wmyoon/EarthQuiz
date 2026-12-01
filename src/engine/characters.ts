// Characters (China only): read the Chinese name, find the place on the map, then pick its one-character
// short name (简称). Only sourced 简称 are asked (data/china-abbreviations.ts). A place without one is asked
// on the map alone: asking for its short name (广东 for 广东省) would give the answer away (WM, 1 Dec 2026).
//
// Scoring, 5,000 a question like every other mode:
//   map:  first click right = full map share, second click right = half, else 0 (the answer is shown)
//   简称: right = 2,500, wrong = 0. The map share is 2,500 when a 简称 step follows, else 5,000.
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { shortChineseName } from '../lib/strings';
import { GeoUnitRecord } from '../types';
import { shuffled } from './picker';
import { ROUND_MAX } from './scoring';

export const CHARACTERS_SIZE = 10;
export const CHAR_CHOICES = 4;
export const MAP_TRIES = 2;
/** Places smaller than this can't be clicked fairly on the whole-China map. */
export const MIN_CHARACTERS_AREA_KM2 = 1_000;

export type CharacterQuestion = {
  unitId: string;
  /** The four 简称 to pick from, or null for a map-only question (no sourced 简称). */
  choices: string[] | null;
  /** Every accepted 简称 (the main one and its sourced alternates); empty for a map-only question. */
  accepted: string[];
};

export const abbreviationFor = (unitId: string) => CHINA_ABBREVIATIONS[unitId] ?? null;

export const isRightChoice = (question: Pick<CharacterQuestion, 'accepted'>, choice: string): boolean => question.accepted.includes(choice);

/** What the map step is worth: half the question when a 简称 step follows, else all of it. */
export const mapShare = (question: Pick<CharacterQuestion, 'choices'>): number => (question.choices ? ROUND_MAX / 2 : ROUND_MAX);

export const mapScore = (question: Pick<CharacterQuestion, 'choices'>, triesUsed: number, found: boolean): number =>
  !found ? 0 : triesUsed <= 1 ? mapShare(question) : Math.round(mapShare(question) / 2);

export const charScore = (right: boolean): number => (right ? ROUND_MAX / 2 : 0);

/**
 * Ten different places, at least seven with a 简称 when the pool allows, so the 简称 step is the heart of
 * the round. Wrong choices: one other character of the place's own name, and other places' main 简称;
 * never an alternate of the answer, so exactly one button is right.
 */
export const buildCharacterRound = (units: readonly GeoUnitRecord[], seed: number, size = CHARACTERS_SIZE): CharacterQuestion[] => {
  const rng = mulberry32(seed);
  // Macau (33 km²) is a speck on the China map, so it is left out, as in Sprint (Gate 2, R3-3).
  const ids = units.filter((u) => u.areaKm2.value >= MIN_CHARACTERS_AREA_KM2).map((u) => u.id);
  const withChar = shuffled(ids.filter((id) => abbreviationFor(id)), rng);
  const without = shuffled(ids.filter((id) => !abbreviationFor(id)), rng);
  const wantWith = Math.min(withChar.length, Math.max(size - without.length, Math.ceil(size * 0.7)));
  const picked = shuffled([...withChar.slice(0, wantWith), ...without.slice(0, size - wantWith)], rng).slice(0, size);
  const allChars = Object.values(CHINA_ABBREVIATIONS).map((a) => a.char);
  const byId = new Map(units.map((u) => [u.id, u]));
  return picked.map((unitId) => {
    const a = abbreviationFor(unitId);
    if (!a) return { unitId, choices: null, accepted: [] };
    const accepted = [a.char, ...(a.also ?? [])];
    // One wrong choice is another character of the place's own name (林 for 吉林, 安 for 安徽), so
    // "the character that's in the name" never gives the answer away (Gate 2, R4-1).
    const nameChars = [...shortChineseName(byId.get(unitId)?.nameLocal ?? '')].filter((c) => !accepted.includes(c) && /\p{Script=Han}/u.test(c));
    const fromName = nameChars.length ? [nameChars[Math.floor(rng() * nameChars.length)]] : [];
    const others = shuffled(allChars.filter((c) => !accepted.includes(c) && !fromName.includes(c)), rng).slice(0, CHAR_CHOICES - 1 - fromName.length);
    return { unitId, choices: shuffled([a.char, ...fromName, ...others], rng), accepted };
  });
};
