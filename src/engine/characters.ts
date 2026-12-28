// Characters (China only): ten places to find on the map (WM, 11 Dec 2026: back to ten from five). Two levels, Normal
// and Hard to a player (WM, 28 Dec 2026; they were Full names and Short names), by their codes:
//   easy      (Normal) each question gives the place's Chinese name (吉林省)
//   advanced  (Hard) each gives a one-character short name alone (简称: "吉"), variants included (川 or 蜀)
//
// Why no multiple choice (Gate 2, R5-2): any set of four choices leaked the answer to a player who knew
// nothing about the places. Asked on the map, there is nothing to eliminate: you have to know which
// place "黔" is, and where it is.
//
// The 简称 are in data/china-abbreviations.ts. Macau is left out of both levels: too small to click fairly on the whole-China map.
//
// Scoring, 5,000 a question like every other mode but Size Off: right on the first click 5,000, on the second
// 2,500, else 0 (the answer is shown).
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { GeoUnitRecord } from '../types';
import { shuffled } from './picker';
import { ROUND_MAX } from './scoring';

export const CHARACTERS_SIZE = 10;
export const MAP_TRIES = 2;
/** Places smaller than this can't be clicked fairly on the whole-China map. */
export const MIN_CHARACTERS_AREA_KM2 = 1_000;

export type CharacterLevel = 'easy' | 'advanced';
export const CHARACTER_LEVELS: CharacterLevel[] = ['easy', 'advanced'];
export const CHARACTER_LEVEL_LABEL: Record<CharacterLevel, string> = { easy: 'Normal', advanced: 'Hard' };
/** What each asks, on one line under its name. */
export const CHARACTER_LEVEL_LINE: Record<CharacterLevel, string> = { easy: 'In full: 吉林省.', advanced: 'One character: 吉.' };

export type CharacterQuestion = {
  unitId: string;
  /** Hard: the one 简称 shown. Normal: absent, and the Chinese name is shown. */
  char?: string;
};

export const abbreviationFor = (unitId: string) => CHINA_ABBREVIATIONS[unitId] ?? null;

export const characterScore = (triesUsed: number, found: boolean): number =>
  !found ? 0 : triesUsed <= 1 ? ROUND_MAX : Math.round(ROUND_MAX / 2);

/** The places a level can ask about (Macau and other specks left out). */
export const characterPlaceIds = (units: readonly GeoUnitRecord[], level: CharacterLevel): string[] =>
  units
    .filter((u) => u.areaKm2.value >= MIN_CHARACTERS_AREA_KM2 && (level === 'advanced' ? abbreviationFor(u.id) : u.nameLocal))
    .map((u) => u.id);

/** Ten different places, by Chinese name (easy) or by one of their 简称 (advanced). */
export const buildCharacterRound = (
  units: readonly GeoUnitRecord[],
  seed: number,
  level: CharacterLevel,
  size = CHARACTERS_SIZE,
): CharacterQuestion[] => {
  const rng = mulberry32(seed);
  const ids = characterPlaceIds(units, level);
  return shuffled(ids, rng)
    .slice(0, size)
    .map((unitId) => {
      if (level === 'easy') return { unitId };
      const { names } = abbreviationFor(unitId)!;
      return { unitId, char: names[Math.floor(rng() * names.length)].char };
    });
};
