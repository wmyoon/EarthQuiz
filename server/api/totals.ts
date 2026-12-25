// The beta API: totals for answers. Counted, not kept (WM, 23 Dec 2026): each answer of a finished round adds one to
// a total for its place and kind of question, and no row of a total says whose it was or when (migrations/0006).
//
// The answers come with their round (api/events.ts), so the device key is there to limit how many one device can add,
// and a round that arrives twice is counted once. Nothing of them is stored with the round or under the player.
import { ANSWER_RULES, ANSWERS_MAX, DAY_EDGES, GAME_NAMES, PICKS_MAX, TIME_EDGES, type AnswerCount, type Scope } from '../../src/api/contract';
import { isPlace } from '../answerKeys';
import { ApiFailure, fail } from '../http';
import { type D1PreparedStatement, type D1Value } from '../types';
import { boolean, integer, object, oneOf, onlyKeys, string } from '../validate';
import { DIMENSIONS, limit, type Ctx } from './context';

/** What the totals need of a finished round: the game, the map, and its answers. Nothing of the player. */
export type RoundAnswers = { mode: string; scope: Scope; answers: AnswerCount[] };

const placeOf = (value: unknown, what: string): string => {
  const id = string(value, what, 12, 2);
  return /^[A-Z][A-Z0-9-]+$/.test(id) ? id : fail('bad_request', `${what} is not valid.`);
};

const optional = <T>(value: unknown, read: (value: unknown) => T): T | undefined => (value === undefined ? undefined : read(value));
const trueOnly = (what: string) => (value: unknown): true => (value === true ? true : fail('bad_request', `${what} must be true.`));

/** Checks a round's answers: every field, and no field the totals don't count. */
export const answersOf = (value: unknown): AnswerCount[] => {
  if (!Array.isArray(value) || value.length > ANSWERS_MAX) return fail('bad_request', `answers must be a list of at most ${ANSWERS_MAX}.`);
  return value.map((item) => {
    const answer = object(item, 'An answer');
    onlyKeys(answer, ['place', 'asking', 'marks', 'took', 'level', 'hint', 'skip', 'way', 'picked', 'after', 'remembered'], 'an answer');
    const level = optional(answer.level, (given) => string(given, 'level', 20, 1));
    if (level !== undefined && !/^[a-z]+(-[a-z]+)*$/.test(level)) fail('bad_request', 'level is not valid.');
    const picked = optional(answer.picked, (given) =>
      Array.isArray(given) && given.length <= PICKS_MAX ? given.map((id) => placeOf(id, 'A pick')) : fail('bad_request', `picked must be a list of at most ${PICKS_MAX}.`),
    );
    return {
      place: placeOf(answer.place, 'place'),
      asking: oneOf(answer.asking, DIMENSIONS, 'asking'),
      marks: integer(answer.marks, 'marks', 0, 10),
      took: optional(answer.took, (given) => integer(given, 'took', 0, TIME_EDGES.length)),
      level,
      hint: optional(answer.hint, trueOnly('hint')),
      skip: optional(answer.skip, trueOnly('skip')),
      way: optional(answer.way, (given) => oneOf(given, ['over', 'under'] as const, 'way')),
      picked,
      after: optional(answer.after, (given) => integer(given, 'after', 0, DAY_EDGES.length)),
      remembered: optional(answer.remembered, (given) => boolean(given, 'remembered')),
    };
  });
};

/** Rows to add, by what they count: the same thing twice in a request is one row, with 2. */
class Tally {
  private readonly rows = new Map<string, { key: D1Value[]; count: number }>();
  add(key: D1Value[]): void {
    const id = JSON.stringify(key);
    const row = this.rows.get(id);
    if (row) row.count += 1;
    else this.rows.set(id, { key, count: 1 });
  }
  get size(): number {
    return this.rows.size;
  }
  /** As JSON, for one statement: [[...key, count], ...]. */
  json(): string {
    return JSON.stringify([...this.rows.values()].map(({ key, count }) => [...key, count]));
  }
}

/** One statement adds every row of a tally: `columns` are the key's, in the order the tally holds them. */
const addTo = (ctx: Ctx, table: string, columns: string[], tally: Tally): D1PreparedStatement =>
  ctx.db
    .prepare(
      `INSERT INTO ${table} (rules, ${columns.join(', ')}, count) ` +
        `SELECT ?1, ${[...columns, 'count'].map((_, i) => `json_extract(value, '$[${i}]')`).join(', ')} FROM json_each(?2) WHERE true ` +
        `ON CONFLICT (rules, ${columns.join(', ')}) DO UPDATE SET count = count + excluded.count`,
    )
    .bind(ANSWER_RULES, tally.json());

/**
 * Adds the answers of rounds stored for the first time to the totals. An answer about a place this server doesn't know,
 * or from a game it doesn't know, isn't counted. Over the day's limit for one device, none of the request's are.
 * Counting never gets in a player's way: if it fails, the round is still recorded.
 */
export const countAnswers = async (ctx: Ctx, keyHash: string, rounds: RoundAnswers[]): Promise<void> => {
  try {
    const known = (id: string): boolean => isPlace(ctx.deps.keys, id);
    const answers = new Tally();
    const picks = new Tally();
    const reviews = new Tally();
    let counted = 0;
    for (const { mode, scope, answers: given } of rounds) {
      if (!Object.keys(GAME_NAMES).includes(mode)) continue;
      for (const answer of given) {
        if (!known(answer.place)) continue;
        counted += 1;
        answers.add([mode, scope, answer.level ?? '', answer.place, answer.asking, answer.marks, answer.took ?? -1, answer.hint ? 1 : 0, answer.skip ? 'skip' : (answer.way ?? '')]);
        for (const picked of new Set(answer.picked ?? [])) {
          if (picked !== answer.place && known(picked)) picks.add([mode, scope, answer.place, answer.asking, picked]);
        }
        if (mode === 'review' && answer.after !== undefined && answer.remembered !== undefined) {
          reviews.add([scope, answer.place, answer.asking, answer.after, answer.remembered ? 1 : 0]);
        }
      }
    }
    if (!counted) return;
    await limit(ctx, 'answers', keyHash, counted);
    await ctx.db.batch([
      addTo(ctx, 'answer_totals', ['mode', 'scope', 'level', 'place', 'asking', 'marks', 'took', 'hint', 'how'], answers),
      ...(picks.size ? [addTo(ctx, 'pick_totals', ['mode', 'scope', 'place', 'asking', 'picked'], picks)] : []),
      ...(reviews.size ? [addTo(ctx, 'review_totals', ['scope', 'place', 'asking', 'days', 'remembered'], reviews)] : []),
    ]);
  } catch (error) {
    // Over the limit: quietly not counted. Anything else is worth a line in the log, and no more.
    if (!(error instanceof ApiFailure && error.code === 'rate_limited')) console.error('Not counted:', error instanceof Error ? error.message.slice(0, 200) : error);
  }
};
