// The beta API: what a tester sends in their own words (WM, 24 Dec 2026). Feedback written in Settings, and a mistake
// reported in a question from an answer's window after a round. Both are kept under the player (migrations/0007).
import { FEEDBACK_MAX, GAME_NAMES, QUESTION_NOTE_MAX, saysSomething, type GameMode } from '../../src/api/contract';
import { isPlaceOn } from '../answerKeys';
import { fail, json, readJson } from '../http';
import { oneOf, onlyKeys, string } from '../validate';
import { DIMENSIONS, SCOPES, iso, limit, playerOf, touch, type Ctx } from './context';
import { appVersionOf, DEVICES } from './events';

/** The games whose answers are listed after a round. Size Off lists none, so no question of its can be reported. */
const GAMES = (Object.keys(GAME_NAMES) as GameMode[]).filter((mode) => mode !== 'bigger');

/** As typed, less what can't be shown: one kind of line end, no control characters but tabs and new lines, no space at either end. */
const tidy = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/[^\P{Cc}\n\t]/gu, '').trim();

/** POST /api/feedback: one more row, as typed. */
export const sendFeedback = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'feedback', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['text', 'device', 'appVersion'], 'the request');
  const text = tidy(string(body.text, 'text', FEEDBACK_MAX));
  if (!saysSomething(text)) fail('bad_request', 'Write something first.');
  const device = oneOf(body.device, DEVICES, 'device');
  const appVersion = appVersionOf(body.appVersion);
  await ctx.db.batch([
    ctx.db.prepare('INSERT INTO feedback (player_id, at, text, device, app_version) VALUES (?, ?, ?, ?, ?)').bind(player.id, iso(ctx.now), text, device, appVersion),
    touch(ctx, player.id),
  ]);
  return json({ sent: true });
};

/**
 * POST /api/report-question: this tester says a question is wrong. Kept once for each tester and question, so the
 * number of reports of a question is the number of testers who made one. A later report of the same one changes the
 * row only if it has a note: the note, the time and the device are then the later one's. So a note is never lost to a
 * report without one, and never kept beyond 12 months from when it was sent (scripts/retention.sql goes by the time).
 * Only a question a game could have asked is taken: the place is on that map, and Chinese names are asked of China's alone.
 */
export const reportQuestion = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'questionReport', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['mode', 'scope', 'place', 'asking', 'note', 'device', 'appVersion'], 'the request');
  const mode = oneOf(body.mode, GAMES, 'mode');
  const scope = oneOf(body.scope, SCOPES, 'scope');
  const place = string(body.place, 'place', 12, 2);
  if (!isPlaceOn(ctx.deps.keys, scope, place)) fail('bad_request', 'place is not valid.');
  const asking = oneOf(body.asking, DIMENSIONS, 'asking');
  if ((mode === 'characters' || asking === 'chineseName') && scope !== 'china') fail('bad_request', 'scope is not valid.');
  const said = body.note === undefined ? '' : tidy(string(body.note, 'note', QUESTION_NOTE_MAX));
  const note = saysSomething(said) ? said : '';
  const device = oneOf(body.device, DEVICES, 'device');
  const appVersion = appVersionOf(body.appVersion);
  await ctx.db.batch([
    ctx.db
      .prepare(
        'INSERT INTO question_reports (player_id, mode, scope, place, asking, note, at, device, app_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ' +
          'ON CONFLICT (player_id, mode, scope, place, asking) DO UPDATE SET note = excluded.note, at = excluded.at, device = excluded.device, app_version = excluded.app_version ' +
          "WHERE excluded.note <> ''",
      )
      .bind(player.id, mode, scope, place, asking, note, iso(ctx.now), device, appVersion),
    touch(ctx, player.id),
  ]);
  return json({ sent: true });
};
