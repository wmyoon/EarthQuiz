// Characters (China only): ten places to find on the map. Each question gives either the place's Chinese
// name (吉林省) or its one-character short name alone (简称: "吉"), and the player finds the place.
//
// Why no multiple choice (Gate 2, R5-2): with only 23 sourced 简称, any set of four choices leaked the
// answer to a player who knew nothing about the places (keep the characters that keep coming up; pick
// the one in the name). Asked on the map, there is nothing to eliminate: you have to know which place
// "黔" is, and where it is.
//
// Only sourced 简称 are asked (data/china-abbreviations.ts); places without one get name questions
// (WM, 1 Dec 2026). Macau is left out: too small to click fairly on the whole-China map.
//
// Scoring, 5,000 a question like every other mode: right on the first click 5,000, on the second
// 2,500, else 0 (the answer is shown).
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { GeoUnitRecord } from '../types';
import { shuffled } from './picker';
import { ROUND_MAX } from './scoring';

export const CHARACTERS_SIZE = 10;
/** 简称 questions in a round (when that many places have one); the rest give the name. */
export const ABBREVIATION_QUESTIONS = 5;
export const MAP_TRIES = 2;
/** Places smaller than this can't be clicked fairly on the whole-China map. */
export const MIN_CHARACTERS_AREA_KM2 = 1_000;

export type CharacterQuestion = {
  unitId: string;
  /** 'name': the Chinese name is shown; 'abbr': only the one-character 简称 is shown. */
  kind: 'name' | 'abbr';
};

export const abbreviationFor = (unitId: string) => CHINA_ABBREVIATIONS[unitId] ?? null;

export const characterScore = (triesUsed: number, found: boolean): number =>
  !found ? 0 : triesUsed <= 1 ? ROUND_MAX : Math.round(ROUND_MAX / 2);

/** Ten different places: five asked by their 简称 (sourced ones only), the rest by their Chinese name. */
export const buildCharacterRound = (units: readonly GeoUnitRecord[], seed: number, size = CHARACTERS_SIZE): CharacterQuestion[] => {
  const rng = mulberry32(seed);
  const ids = units.filter((u) => u.areaKm2.value >= MIN_CHARACTERS_AREA_KM2 && u.nameLocal).map((u) => u.id);
  const abbr = shuffled(ids.filter((id) => abbreviationFor(id)), rng).slice(0, Math.min(ABBREVIATION_QUESTIONS, size));
  const rest = shuffled(ids.filter((id) => !abbr.includes(id)), rng).slice(0, size - abbr.length);
  return shuffled([...abbr.map((unitId) => ({ unitId, kind: 'abbr' as const })), ...rest.map((unitId) => ({ unitId, kind: 'name' as const }))], rng);
};
