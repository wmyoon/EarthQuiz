// How each game outside the Daily is marked, in words: what "How scoring works" says on that game's result (the
// Daily plan, package 6b). Each line is made from the rule's own figures, so the words can't drift from the rule.
// The how-to-play windows still say nothing about scoring (WM): these lines are reached only from a result.
import { GeoScope } from '../types';
import { MAP_TRIES, characterScore } from './characters';
import { SPOT_FULL_SECONDS, SPOT_SECONDS, timedPoints } from './choice';
import { FLIGHT_MARKS, GAME_LEVELS, LEVEL_MARKS, FlightLevel } from './flight';
import { GUESS_SCORES, MARK_MAX, markOf } from './scoring';
import { NEAR_MISS_SCORE } from './silhouette';

/** "10, 9, 7, 6, 4, then 3". */
const inOrder = (marks: readonly number[]): string => `${marks.slice(0, -1).join(', ')}, then ${marks[marks.length - 1]}`;

/** Quick Pick: by the clock. */
export const nameItScoring = (): string[] => [
  `A correct pick scores ${MARK_MAX} in the first ${SPOT_FULL_SECONDS === 1 ? 'second' : `${SPOT_FULL_SECONDS} seconds`}, and one less for each second after it. It never scores less than ${markOf(timedPoints(Infinity))}.`,
  `A wrong pick, or none in ${SPOT_SECONDS} seconds, scores 0.`,
];

/** Silhouette: by the guess that names the outline. A neighbour found counts on the World map only. */
export const silhouetteScoring = (scope: GeoScope): string[] => [
  `An outline scores by the guess that names it: ${inOrder(GUESS_SCORES.map(markOf))}.`,
  scope === 'world'
    ? `An outline you don’t name scores ${markOf(NEAR_MISS_SCORE)} if you used every guess and one of them borders it. Otherwise it scores 0.`
    : 'An outline you don’t name scores 0.',
];

/** Characters: by the try that finds the place. */
export const charactersScoring = (): string[] => [
  `A place found on the first try scores ${markOf(characterScore(1, true))}. On the second try it scores ${markOf(characterScore(MAP_TRIES, true))}.`,
  `A place not found in ${MAP_TRIES === 2 ? 'two' : MAP_TRIES} tries scores 0.`,
];

const LEVEL_WORD: Record<FlightLevel, string> = { easy: 'an easy', medium: 'a medium', hard: 'a hard' };

/** Capital Flight: by the question's level, in the game being played. */
export const flightScoring = (scope: GeoScope): string[] => {
  const levels = [...new Set(GAME_LEVELS[scope])];
  // "10 on an easy question, 20 on a medium one and 40 on a hard one".
  const each = levels.map((level, i) => `${LEVEL_MARKS[scope][level]} on ${LEVEL_WORD[level]} ${i === 0 ? 'question' : 'one'}`);
  const listed = each.length > 1 ? `${each.slice(0, -1).join(', ')} and ${each[each.length - 1]}` : each[0];
  return [
    `A correct answer scores ${listed}. The ${GAME_LEVELS[scope].length === 5 ? 'five' : GAME_LEVELS[scope].length} questions add up to ${FLIGHT_MARKS}.`,
    'A wrong pick scores up to half as much: the further away it is, the more.',
    'A correct answer wins gold. A wrong pick wins silver at half the question’s marks, and bronze from three tenths.',
  ];
};
