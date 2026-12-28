// How each game outside the Daily is marked, in words: what "How scoring works" says on that game's result (the
// Daily plan, package 6b). Each line is made from the rule's own figures, so the words can't drift from the rule.
// The how-to-play windows still say nothing about scoring (WM): these lines are reached only from a result.
import { GeoScope } from '../types';
import { MAP_TRIES, characterScore } from './characters';
import { SPOT_FULL_SECONDS, SPOT_SECONDS, timedPoints } from './choice';
import { FLIGHT_MARK_POINTS, flightMax, FlightLevel, FlightQuestion, GLOBE_MARKS, questionMarks } from './flight';
import { GUESS_SCORES, MARK_MAX, markOf } from './scoring';
import { NEAR_MISS_SCORE } from './silhouette';

/** "10, 9, 7, 6, 4, then 3". */
const inOrder = (marks: readonly number[]): string => `${marks.slice(0, -1).join(', ')}, then ${marks[marks.length - 1]}`;

/** Quick Pick: by the clock, or, at the whole World's Easy, which has none (`timed` false), by the pick alone. */
export const nameItScoring = (timed = true): string[] =>
  timed
    ? [
        `A correct pick scores ${MARK_MAX} in the first ${SPOT_FULL_SECONDS === 1 ? 'second' : `${SPOT_FULL_SECONDS} seconds`}, and one less for each second after it. It never scores less than ${markOf(timedPoints(Infinity))}.`,
        `A wrong pick, or none in ${SPOT_SECONDS} seconds, scores 0.`,
      ]
    : [`A correct pick scores ${MARK_MAX}. A wrong pick scores 0.`];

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

/** The middle level is Normal to a player (FLIGHT_LEVEL_LABEL), in a game from before the name too. */
const LEVEL_WORD: Record<FlightLevel, string> = { easy: 'an easy', medium: 'a normal', hard: 'a hard' };

/**
 * Capital Flight, by the game that was played. All five questions are of one level and worth the same (WM, 26 Dec
 * 2026). A game begun before then went from easy to hard, each level worth more: it is told by its questions' own marks.
 */
export const flightScoring = (scope: GeoScope, questions: ReadonlyArray<Pick<FlightQuestion, 'level' | 'marks'>>): string[] => {
  const worth = new Map(questions.map((question) => [question.level, questionMarks(scope, question)]));
  // "10 on an easy question, 20 on a normal one and 40 on a hard one"; or, in a game of one level, "20".
  const each = [...worth].map(([level, marks], i) => `${marks} on ${LEVEL_WORD[level]} ${i === 0 ? 'question' : 'one'}`);
  const listed = each.length > 1 ? `${each.slice(0, -1).join(', ')} and ${each[each.length - 1]}` : `${[...worth.values()][0]}`;
  return [
    `A correct answer scores ${listed}. The ${questions.length === 5 ? 'five' : questions.length} questions add up to ${flightMax(scope, questions) / FLIGHT_MARK_POINTS}.`,
    'A wrong pick scores up to half as much: the further away it is, the more.',
    `Showing the globe costs ${GLOBE_MARKS} marks.`,
    // (A correct answer with the globe shown has half the question's marks.)
    'A correct answer wins gold, or silver if you showed the globe. A wrong pick wins silver at half the question’s marks, and bronze from three tenths.',
  ];
};
