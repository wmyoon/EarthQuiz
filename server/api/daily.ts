// The beta API: the Daily, its start kept, and posted and scored again on the server.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import {
  ANSWER_TEXT_MAX,
  DAILY_MIN_SECONDS,
  type DailyAnswer,
  type DailyPostResponse,
  type Scope,
} from '../../src/api/contract';
import { dailyQuestions, scoreDaily } from '../answerKeys';
import { fail, json, readJson } from '../http';
import { addDays, openDays } from '../time';
import { boolean, number, object, oneOf, onlyKeys, string } from '../validate';
import { DIMENSIONS, randomHex, playerOf, needName, limit, iso, touch, bestEffort, type Ctx } from './context';

// ---- The Daily -----------------------------------------------------------------------------------

export const openDay = (ctx: Ctx, day: string): void => {
  if (!openDays(ctx.now).includes(day)) fail('wrong_day', "That Daily isn't open any more. Today's is ready.");
};

export const start = async (ctx: Ctx, scope: Scope, day: string): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'start', player.keyHash);
  openDay(ctx, day);
  // A second start for the same Daily keeps the first, so reloading doesn't begin it again.
  const [, row] = await ctx.db.batch<{ start_id: string; started_at: number }>([
    ctx.db
      .prepare('INSERT INTO daily_starts (player_id, scope, day, start_id, started_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (player_id, scope, day) DO NOTHING')
      .bind(player.id, scope, day, randomHex(16), ctx.now),
    ctx.db.prepare('SELECT start_id, started_at FROM daily_starts WHERE player_id = ? AND scope = ? AND day = ?').bind(player.id, scope, day),
  ]);
  const started = row.results[0];
  return json({ startId: started.start_id, startedAt: iso(started.started_at) });
};

export const parseAnswer = (value: unknown, index: number): DailyAnswer => {
  const what = `Answer ${index + 1}`;
  const answer = object(value, what);
  onlyKeys(answer, ['dimension', 'input', 'hintUsed', 'seconds'], what.toLowerCase());
  const input = object(answer.input, `${what}'s input`);
  onlyKeys(input, ['text', 'number', 'point', 'pickedId'], `${what.toLowerCase()}'s input`);
  const parsed: DailyAnswer['input'] = {};
  if (input.text !== undefined) parsed.text = string(input.text, `${what}'s text`, ANSWER_TEXT_MAX);
  if (input.number !== undefined) parsed.number = number(input.number, `${what}'s number`, -1e15, 1e15);
  if (input.pickedId !== undefined) {
    parsed.pickedId = string(input.pickedId, `${what}'s pick`, 16, 1);
  }
  if (input.point !== undefined) {
    const point = input.point;
    if (!Array.isArray(point) || point.length !== 2) fail('bad_request', `${what}'s point must be [lng, lat].`);
    parsed.point = [number((point as unknown[])[0], `${what}'s longitude`, -540, 540), number((point as unknown[])[1], `${what}'s latitude`, -90, 90)];
  }
  return {
    dimension: oneOf(answer.dimension, DIMENSIONS, `${what}'s dimension`),
    input: parsed,
    hintUsed: boolean(answer.hintUsed, `${what}'s hintUsed`),
    // Capped, not refused: a question can be left open over a day (a Daily started just after midnight and posted
    // in the next day's first hour; audit C-04, 13 Dec 2026).
    seconds: Math.min(number(answer.seconds, `${what}'s seconds`, 0, 1e9), 86_400),
  };
};

export const resultOf = async (ctx: Ctx, playerId: string, scope: Scope, day: string): Promise<DailyPostResponse> => {
  const own = await ctx.db
    .prepare('SELECT score, max, per_question, untimed FROM daily_scores WHERE player_id = ? AND scope = ? AND day = ?')
    .bind(playerId, scope, day)
    .first<{ score: number; max: number; per_question: string; untimed: number }>();
  if (!own) return fail('not_found', 'No post for that Daily.');
  const counts = await ctx.db
    .prepare('SELECT COUNT(*) AS total, SUM(score > ?1) AS above, SUM(score < ?1) AS below FROM daily_scores WHERE scope = ?2 AND day = ?3 AND untimed = 0')
    .bind(own.score, scope, day)
    .first<{ total: number; above: number | null; below: number | null }>();
  const total = Number(counts?.total ?? 0);
  const untimed = Boolean(own.untimed);
  return {
    score: own.score,
    max: own.max,
    perQuestion: JSON.parse(own.per_question) as number[],
    untimed,
    rank: untimed ? null : Number(counts?.above ?? 0) + 1,
    of: total,
    // "You beat N% today": the share of the other timed players with a lower score.
    beatPercent: untimed || total < 2 ? null : Math.round((100 * Number(counts?.below ?? 0)) / (total - 1)),
  };
};

export const post = async (ctx: Ctx, scope: Scope, day: string): Promise<Response> => {
  const player = await playerOf(ctx);
  needName(player); // a posted score is shown to others, under the name
  await limit(ctx, 'post', player.keyHash);
  openDay(ctx, day);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['startId', 'dataVersion', 'unitIds', 'answers'], 'the request');
  const startId = body.startId === null ? null : string(body.startId, 'startId', 64, 1);
  const dataVersion = string(body.dataVersion, 'dataVersion', 64);
  if (!Array.isArray(body.answers) || body.answers.length > 10) fail('bad_request', 'answers must be a list.');
  const answers = (body.answers as unknown[]).map(parseAnswer);
  // The places the Daily was played with (COR-5, 14 Dec 2026); apps loaded before then don't send them.
  if (body.unitIds !== undefined && (!Array.isArray(body.unitIds) || body.unitIds.length > 10)) fail('bad_request', 'unitIds must be a list.');
  const unitIds = body.unitIds === undefined ? null : (body.unitIds as unknown[]).map((id) => string(id, 'unitIds', 64, 1));

  const keys = ctx.deps.keys.scopes[scope];
  // With its unit ids, the version is the one the Daily was played with, which a reload can't change.
  const playedWithOlder = 'This Daily was played with older data, so it can’t be posted.';
  if (dataVersion !== keys.dataVersion) fail('stale_data', unitIds ? playedWithOlder : 'EarthQuiz has new data. Please reload the page and try again.');
  const asked = keys.days[day]?.map(([, id]) => id);
  if (unitIds && asked && JSON.stringify(unitIds) !== JSON.stringify(asked)) fail('stale_data', playedWithOlder);
  const posted = await ctx.db.prepare('SELECT 1 AS posted FROM daily_scores WHERE player_id = ? AND scope = ? AND day = ?').bind(player.id, scope, day).first();
  if (posted) fail('already_posted', "You've already posted this Daily.", { result: await resultOf(ctx, player.id, scope, day) });

  // Re-scored with the app's own scoring code; the client's total is never used.
  const scored = scoreDaily(keys, day, answers);

  // The start token: the server's own time from question 1 to the post. It only shows a Daily that was too quick.
  const started = startId
    ? await ctx.db
        .prepare('SELECT started_at FROM daily_starts WHERE player_id = ? AND scope = ? AND day = ? AND start_id = ?')
        .bind(player.id, scope, day, startId)
        .first<{ started_at: number }>()
    : null;
  const elapsed = started ? (ctx.now - started.started_at) / 1000 : null;
  const deviceSeconds = answers.reduce((sum, a) => sum + a.seconds, 0);
  if ((elapsed !== null && elapsed < DAILY_MIN_SECONDS) || deviceSeconds < DAILY_MIN_SECONDS) {
    fail('bad_request', `That was too quick to count: under ${DAILY_MIN_SECONDS} seconds for the whole Daily.`);
  }
  // No longest time, and no start needed (WM, 22 Dec 2026): a Daily begun with no connection, or one that took all
  // day, counts like any other. Until then one over five minutes, with a question over 60 seconds, or with no start
  // was stored as untimed, off the boards' places and the week's points.

  // Streak: consecutive days with a post, any scope. Another post today keeps today's streak.
  const prior = await ctx.db
    .prepare('SELECT MAX(CASE WHEN day = ?2 THEN streak END) AS previous, MAX(CASE WHEN day = ?3 THEN streak END) AS same FROM daily_scores WHERE player_id = ?1 AND day IN (?2, ?3)')
    .bind(player.id, addDays(day, -1), day)
    .first<{ previous: number | null; same: number | null }>();
  const streak = prior?.same ?? (prior?.previous ? prior.previous + 1 : 1);

  const [inserted] = await ctx.db.batch([
    ctx.db
      .prepare(
        'INSERT INTO daily_scores (player_id, scope, day, score, max, per_question, answers, data_version, seconds, posted_at, untimed, streak) ' +
          'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (player_id, scope, day) DO NOTHING',
      )
      .bind(
        player.id,
        scope,
        day,
        scored.score,
        scored.max,
        JSON.stringify(scored.perQuestion),
        JSON.stringify(answers),
        dataVersion,
        elapsed,
        iso(ctx.now),
        0, // untimed: the column stays, 0 for every new post, until the posts from before are gone (server/boards.ts)
        streak,
      ),
    // Yesterday's Daily, posted in the first hour after midnight once today's already has been: today's posts were
    // counted without it, so they carry on from this one (audit C-02, 13 Dec 2026). No rows unless that happened.
    ctx.db.prepare('UPDATE daily_scores SET streak = ? WHERE player_id = ? AND day = ?').bind(streak + 1, player.id, addDays(day, 1)),
    touch(ctx, player.id),
  ]);
  // Which places this Daily asked, once per Daily, so its answers can be read later.
  await bestEffort(
    ctx.db
      .prepare('INSERT INTO daily_questions (scope, day, data_version, questions) VALUES (?, ?, ?, ?) ON CONFLICT (scope, day) DO NOTHING')
      .bind(scope, day, dataVersion, JSON.stringify(dailyQuestions(keys, day))),
  );
  if (!inserted.meta.changes) fail('already_posted', "You've already posted this Daily.", { result: await resultOf(ctx, player.id, scope, day) });
  return json(await resultOf(ctx, player.id, scope, day));
};
