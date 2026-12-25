// What a round's answers add to the totals (api/contract.ts AnswerCount): counted for each place, not kept under any
// player. Each answer is held on this device from the moment it's given until its round is recorded, and goes with the
// round (records.ts recordRound), so that the server counts a round's answers once however often the round arrives.
//
// Only for a tester who has joined on the current text; for anyone else nothing is held. A round that is never finished
// sends none: its answers are dropped here when it's thrown away, or once twenty newer rounds have been held.
import { ANSWERS_MAX, bandOf, DAY_EDGES, PICKS_MAX, TIME_EDGES, type AnswerCount } from '../api/contract';
import { MARK_MAX, markOf, srsRating } from '../engine/scoring';
import { savingIsStopped } from '../store/progress';
import type { QuestionResult, QuizDimension } from '../types';
import { activeBeta } from './state';

export const ANSWERS_KEY = 'geofusion-beta-answers';
/** How many rounds' answers are held; the round untouched longest goes first. */
export const ANSWER_ROUNDS_CAP = 20;

const DAY_MS = 86_400_000;

/** A round's answers by the number of the question, the round touched longest ago first. */
type Held = [roundId: string, answers: Record<string, AnswerCount>];

const readHeld = (): Held[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(ANSWERS_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((e): e is Held => Array.isArray(e) && typeof e[0] === 'string' && Boolean(e[1]) && typeof e[1] === 'object') : [];
  } catch {
    return [];
  }
};

const writeHeld = (rounds: Held[]): void => {
  if (savingIsStopped()) return; // left the beta: nothing is kept
  try {
    if (rounds.length) localStorage.setItem(ANSWERS_KEY, JSON.stringify(rounds.slice(-ANSWER_ROUNDS_CAP)));
    else localStorage.removeItem(ANSWERS_KEY);
  } catch {
    // storage full or unavailable: this round's answers aren't counted, play carries on
  }
};

/**
 * Question `index` of a round has its answer. The latest for a question stands, so one held twice (two tabs, a second
 * press) is still one, and a round begun again from its first question replaces what it had.
 */
export const holdAnswer = (roundId: string | null | undefined, index: number, answer: AnswerCount): void => {
  if (!roundId || !activeBeta()) return;
  // Marks the server would refuse aren't held: one such answer would take its round's record with it.
  if (!Number.isInteger(answer.marks)) return;
  const rounds = readHeld();
  const held: Record<string, AnswerCount> = { ...rounds.find(([id]) => id === roundId)?.[1], [index]: answer };
  // No more than can be sent: of a very long chain, the last ones.
  const asked = Object.keys(held).map(Number).sort((a, b) => a - b);
  for (const early of asked.slice(0, Math.max(0, asked.length - ANSWERS_MAX))) delete held[early];
  writeHeld([...rounds.filter(([id]) => id !== roundId), [roundId, held]]);
};

/**
 * This device isn't in the beta any more, though Leave wasn't pressed here (its account was deleted elsewhere): the
 * answers held go, with the key. Leave itself wipes everything (store/progress.ts wipeAppStorage).
 */
export const forgetAnswers = (): void => {
  try {
    localStorage.removeItem(ANSWERS_KEY);
  } catch {
    // storage unavailable: nothing was held
  }
};

/** A round was thrown away, or is over: its answers aren't held any longer. */
export const dropAnswers = (roundId: string | null | undefined): void => {
  if (!roundId) return;
  const rounds = readHeld();
  if (rounds.some(([id]) => id === roundId)) writeHeld(rounds.filter(([id]) => id !== roundId));
};

/** A finished round's answers, in the order asked: at most `ANSWERS_MAX`, the last ones. They are then forgotten here. */
export const takeAnswers = (roundId: string | null | undefined): AnswerCount[] => {
  if (!roundId) return [];
  const held = readHeld().find(([id]) => id === roundId)?.[1];
  if (!held) return [];
  dropAnswers(roundId);
  return Object.entries(held)
    .sort(([a], [b]) => Number(a) - Number(b))
    .map(([, answer]) => answer)
    .slice(-ANSWERS_MAX);
};

/** How long an answer took (ms), as the totals' band of seconds: never the time itself. */
export const tookBand = (ms: number): number => bandOf(Math.max(0, ms) / 1000, TIME_EDGES);

/**
 * What one answer adds: the place, the kind of question and how close it was (`score`, before a hint's cost), with what
 * else the game knows. `picked`: the places named, pointed at or chosen; those that are another place than the answer
 * count as wrong picks, and only where the answer lost marks.
 */
export const answerCount = (
  place: string,
  asking: QuizDimension,
  score: number,
  more: { ms?: number; level?: string; hint?: boolean; skip?: boolean; way?: 'over' | 'under'; picked?: ReadonlyArray<string | null | undefined> } = {},
): AnswerCount => {
  const marks = markOf(score);
  const wrong = marks < MARK_MAX ? [...new Set((more.picked ?? []).filter((id): id is string => Boolean(id) && id !== place))].slice(0, PICKS_MAX) : [];
  return {
    place,
    asking,
    marks,
    ...(more.ms === undefined ? {} : { took: tookBand(more.ms) }),
    ...(more.level ? { level: more.level } : {}),
    ...(more.hint ? { hint: true as const } : {}),
    ...(more.skip ? { skip: true as const } : {}),
    ...(more.way && !more.skip ? { way: more.way } : {}),
    ...(wrong.length ? { picked: wrong } : {}),
  };
};

/**
 * Review: how long since the place was last asked (a band of days), and whether it was remembered, which is any rating
 * but "again" (engine/scoring.ts srsRating). `lastAsked`: the card's last review, as it was before this answer.
 */
export const reviewCount = (answer: AnswerCount, result: Pick<QuestionResult, 'rawScore' | 'hintUsed' | 'isCorrect'>, lastAsked: string | undefined, now = Date.now()): AnswerCount => {
  const then = lastAsked ? Date.parse(lastAsked) : NaN;
  if (!Number.isFinite(then)) return answer;
  return { ...answer, after: bandOf(Math.max(0, now - then) / DAY_MS, DAY_EDGES), remembered: srsRating(result.rawScore, result.hintUsed, result.isCorrect) !== 'again' };
};
