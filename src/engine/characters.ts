// Characters (China only): five places to find on the map. Two levels (WM, 11 Dec 2026):
//   Easy      each question gives the place's Chinese name (吉林省)
//   Advanced  each gives a one-character short name alone (简称: "吉"), variants included (川 or 蜀)
//
// Why no multiple choice (Gate 2, R5-2): any set of four choices leaked the answer to a player who knew
// nothing about the places. Asked on the map, there is nothing to eliminate: you have to know which
// place "黔" is, and where it is.
//
// The 简称 are in data/china-abbreviations.ts; a place without one (Hong Kong) is asked in Easy only.
// Macau is left out of both: too small to click fairly on the whole-China map.
//
// Scoring, 5,000 a question like every other mode: right on the first click 5,000, on the second
// 2,500, else 0 (the answer is shown).
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { GeoUnitRecord } from '../types';
import { shuffled } from './picker';
import { ROUND_MAX } from './scoring';

export const CHARACTERS_SIZE = 5;
export const MAP_TRIES = 2;
/** Places smaller than this can't be clicked fairly on the whole-China map. */
export const MIN_CHARACTERS_AREA_KM2 = 1_000;

export type CharacterLevel = 'easy' | 'advanced';

export type CharacterQuestion = {
  unitId: string;
  /** Advanced: the one 简称 shown. Easy: absent, and the Chinese name is shown. */
  char?: string;
};

export const abbreviationFor = (unitId: string) => CHINA_ABBREVIATIONS[unitId] ?? null;

export const characterScore = (triesUsed: number, found: boolean): number =>
  !found ? 0 : triesUsed <= 1 ? ROUND_MAX : Math.round(ROUND_MAX / 2);

/** Five different places, by Chinese name (easy) or by one of their 简称 (advanced). */
export const buildCharacterRound = (
  units: readonly GeoUnitRecord[],
  seed: number,
  level: CharacterLevel,
  size = CHARACTERS_SIZE,
): CharacterQuestion[] => {
  const rng = mulberry32(seed);
  const ids = units
    .filter((u) => u.areaKm2.value >= MIN_CHARACTERS_AREA_KM2 && (level === 'advanced' ? abbreviationFor(u.id) : u.nameLocal))
    .map((u) => u.id);
  return shuffled(ids, rng)
    .slice(0, size)
    .map((unitId) => {
      if (level === 'easy') return { unitId };
      const { names } = abbreviationFor(unitId)!;
      return { unitId, char: names[Math.floor(rng() * names.length)].char };
    });
};
