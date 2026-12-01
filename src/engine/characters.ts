// Characters (China only): read the Chinese name, find the place on the map, then pick its short name.
// Where an official source gives a one-character short name (简称, data/china-abbreviations.ts), that is
// the answer. Where none was found, the answer is the place's short Chinese name (广东, 内蒙古, 香港),
// and the other choices are short names of the same kind, so length never gives the answer away.
//
// Scoring, 5,000 a question like every other mode:
//   map:        first click right = 2,500, second click right = 1,250, else 0 (the answer is shown)
//   short name: right = 2,500, wrong = 0
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { mulberry32 } from '../lib/random';
import { shortChineseName } from '../lib/strings';
import { GeoUnitRecord } from '../types';
import { shuffled } from './picker';
import { ROUND_MAX } from './scoring';

export const CHARACTERS_SIZE = 10;
export const CHAR_CHOICES = 4;
export const MAP_TRIES = 2;

export type CharacterQuestion = {
  unitId: string;
  choices: string[];
  /** Every accepted answer (a 简称 and its sourced alternates, or the short name). */
  accepted: string[];
  /** True when the answer is a sourced one-character 简称. */
  sourced: boolean;
};

export const abbreviationFor = (unitId: string) => CHINA_ABBREVIATIONS[unitId] ?? null;

/** The answer for a place: its sourced 简称 (with alternates), else its short Chinese name. */
export const answerFor = (unit: GeoUnitRecord): { main: string; accepted: string[]; sourced: boolean } => {
  const a = abbreviationFor(unit.id);
  if (a) return { main: a.char, accepted: [a.char, ...(a.also ?? [])], sourced: true };
  const name = shortChineseName(unit.nameLocal ?? '');
  return { main: name, accepted: [name], sourced: false };
};

export const isRightChoice = (question: Pick<CharacterQuestion, 'accepted'>, choice: string): boolean => question.accepted.includes(choice);

export const MAP_SHARE = ROUND_MAX / 2;
export const mapScore = (triesUsed: number, found: boolean): number => (!found ? 0 : triesUsed <= 1 ? MAP_SHARE : Math.round(MAP_SHARE / 2));
export const charScore = (right: boolean): number => (right ? ROUND_MAX / 2 : 0);

/**
 * Ten different places. Distractors are other places' main answers of the same kind (one-character
 * 简称 with 简称, short names with short names), never an alternate of the answer, so exactly one
 * button is right.
 */
export const buildCharacterRound = (units: readonly GeoUnitRecord[], seed: number, size = CHARACTERS_SIZE): CharacterQuestion[] => {
  const rng = mulberry32(seed);
  const usable = units.filter((u) => u.nameLocal);
  const answers = new Map(usable.map((u) => [u.id, answerFor(u)]));
  const picked = shuffled(usable, rng).slice(0, size);
  return picked.map((unit) => {
    const own = answers.get(unit.id)!;
    const pool = [...answers.entries()]
      .filter(([id, a]) => id !== unit.id && a.sourced === own.sourced && !own.accepted.includes(a.main))
      .map(([, a]) => a.main);
    const distractors = shuffled([...new Set(pool)], rng).slice(0, CHAR_CHOICES - 1);
    return { unitId: unit.id, choices: shuffled([own.main, ...distractors], rng), accepted: own.accepted, sourced: own.sourced };
  });
};
