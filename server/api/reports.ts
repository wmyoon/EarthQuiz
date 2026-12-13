// The beta API: reported player names.
// Split out of server/routes.ts by topic, which keeps the routing (audit A-01, 13 Dec 2026).
import { fail, json, readJson } from '../http';
import { onlyKeys, string } from '../validate';
import { playerOf, limit, iso, type Ctx } from './context';

// ---- Reports -------------------------------------------------------------------------------------

export const reportName = async (ctx: Ctx): Promise<Response> => {
  const player = await playerOf(ctx);
  await limit(ctx, 'report', player.keyHash);
  const body = await readJson(ctx.request);
  onlyKeys(body, ['playerId'], 'the request');
  const target = string(body.playerId, 'playerId', 16);
  if (!/^[0-9a-f]{16}$/.test(target)) fail('not_found', 'No player has that id.');
  if (target === player.id) fail('bad_request', 'You can’t report your own name.');
  const reported = await ctx.db.prepare('SELECT id, name FROM players WHERE id = ?').bind(target).first<{ id: string; name: string }>();
  if (!reported) fail('not_found', 'No player has that id.');
  // Shown as a made-up name until WM reviews it (README: "Reviewing reported names"). The report is always kept,
  // but only a reporter who has posted a Daily hides the name, so new accounts made to hide names can't (audit
  // S-03, 13 Dec 2026).
  await ctx.db.batch([
    ctx.db
      .prepare('INSERT INTO name_reports (reporter_id, player_id, name, at) VALUES (?, ?, ?, ?) ON CONFLICT (reporter_id, player_id) DO NOTHING')
      .bind(player.id, target, reported!.name, iso(ctx.now)),
    ctx.db
      .prepare("UPDATE players SET reported = 1 WHERE id = ? AND name_kind = 'own' AND EXISTS (SELECT 1 FROM daily_scores WHERE player_id = ?)")
      .bind(target, player.id),
  ]);
  return json({ reported: true });
};
