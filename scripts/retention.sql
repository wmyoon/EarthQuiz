-- Daily clean-up of the beta database (.github/workflows/beta-retention.yml runs it with
-- `wrangler d1 execute --remote --file`). Keeps 12 months: RETENTION_DAYS = 365 in src/api/contract.ts
-- (a unit test checks that every interval below of more than 2 days matches it). Safe to run any number of times.

-- Players with no join, post, feedback or records of play for 12 months, and everything linked to them.
DELETE FROM events WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM unfinished_rounds WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM opens WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM visits WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM daily_starts WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM daily_scores WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM league_members WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM name_reports WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'))
  OR reporter_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM feedback WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM question_reports WHERE player_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
UPDATE leagues SET owner_id = NULL WHERE owner_id IN (SELECT id FROM players WHERE last_seen_day < date('now', '-365 days'));
DELETE FROM players WHERE last_seen_day < date('now', '-365 days');

-- Rows recorded more than 12 months ago.
DELETE FROM events WHERE received_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days');
DELETE FROM unfinished_rounds WHERE updated_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days');
DELETE FROM opens WHERE received_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days');
DELETE FROM visits WHERE received_at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days');
DELETE FROM daily_scores WHERE day < date('now', '-365 days');
DELETE FROM daily_questions WHERE day < date('now', '-365 days');
DELETE FROM daily_counts WHERE day < date('now', '-365 days');
DELETE FROM early_errors WHERE day < date('now', '-365 days');
DELETE FROM name_reports WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days');
DELETE FROM feedback WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days');
DELETE FROM question_reports WHERE at < strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-365 days');

-- Short-lived rows: start tokens are only needed until the Daily is posted (1 hour grace),
-- rate-limit counters for at most a day.
DELETE FROM daily_starts WHERE day < date('now', '-2 days');
DELETE FROM rate_counters WHERE window_start < date('now', '-1 days');

-- Not here, on purpose: the totals for answers (answer_totals, pick_totals, review_totals). They hold no player and no
-- day, so there is nothing of anyone's in them to delete, and nothing to say how old a count is (migrations/0006).

-- Leagues left with no members.
DELETE FROM leagues WHERE NOT EXISTS (SELECT 1 FROM league_members WHERE league_members.league_id = leagues.id);
