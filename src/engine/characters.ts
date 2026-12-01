// Characters (China only): read the Chinese name, find the province on the map, then pick its
// one-character short name (简称). Short names come only from the sourced list in
// data/china-abbreviations.ts; a place without one is asked for its map position alone.
//
// Scoring, 5,000 a question like every other mode:
//   map:  first click right = full map share, second click right = half, else 0 (the answer is shown)
//   简称: right = 2,500, wrong = 0. Map share is 2,500 when a 简称 step follows, else 5,000.
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { GeoUnitRecord } from '../types';
import { shuffled } from './picker';
import { ROUND_MAX } from './scoring';

export const CHARACTERS_SIZE = 10;
export const CHAR_CHOICES = 4;
export const MAP_TRIES = 2;

export type CharacterQuestion = { unitId: string; choices: string[] | null };

export const abbreviationFor = (unitId: string) => CHINA_ABBREVIATIONS[unitId] ?? null;

/** Whether `char` is one of the place's sourced short names. */
export const isAbbreviation = (unitId: string, char: string): boolean => {
  const a = abbreviationFor(unitId);
  return !!a && (a.char === char || (a.also ?? []).includes(char));
};

export const mapShare = (unitId: string): number => (abbreviationFor(unitId) ? ROUND_MAX / 2 : ROUND_MAX);

export const mapScore = (unitId: string, triesUsed: number, found: boolean): number =>
  !found ? 0 : triesUsed <= 1 ? mapShare(unitId) : Math.round(mapShare(unitId) / 2);

export const charScore = (right: boolean): number => (right ? ROUND_MAX / 2 : 0);

/**
 * Ten places, at least seven with a short name when the pool allows, so the 简称 step is the
 * heart of the round. Distractors are other places' main short names (never an alternate of the
 * answer, so there is exactly one right button).
 */
export const buildCharacterRound = (units: readonly GeoUnitRecord[], seed: number, size = CHARACTERS_SIZE): CharacterQuestion[] => {
  const rng = mulberry32(seed);
  const ids = units.map((u) => u.id);
  const withChar = shuffled(ids.filter((id) => abbreviationFor(id)), rng);
  const without = shuffled(ids.filter((id) => !abbreviationFor(id)), rng);
  const wantWith = Math.min(withChar.length, Math.max(size - without.length, Math.ceil(size * 0.7)));
  const picked = shuffled([...withChar.slice(0, wantWith), ...without.slice(0, size - wantWith)], rng).slice(0, size);
  const allChars = Object.values(CHINA_ABBREVIATIONS).map((a) => a.char);
  return picked.map((unitId) => {
    const a = abbreviationFor(unitId);
    if (!a) return { unitId, choices: null };
    const own = new Set([a.char, ...(a.also ?? [])]);
    const distractors = shuffled(allChars.filter((c) => !own.has(c)), rng).slice(0, CHAR_CHOICES - 1);
    return { unitId, choices: shuffled([a.char, ...distractors], rng) };
  });
};
