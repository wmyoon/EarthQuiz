-- What the beta records from version 3 of its text (WM, 23 Dec 2026): visits, how a game was set up and went, and
-- errors before joining. What is pressed (Share, Invite, a league looked at, progress exported or imported) goes in
-- `opens`, by its own word. Like everything else, a tester's rows go when they leave (server/deletePlayer.ts) and after
-- 12 months (scripts/retention.sql).

-- What is known of a round before it ends, as JSON: { setup, map, asking, left, back }. The same words as a finished
-- round's `events.data`, and `asking` (the kind of question on screen) and `left` ('saved' or 'quit').
ALTER TABLE unfinished_rounds ADD COLUMN data TEXT NOT NULL DEFAULT '{}';

-- One row per visit: opened, on screen for so long, closed. It is written again as the visit goes on (the same
-- `visit_id`), so `received_at` is when it was last added to. `data` is the rest as JSON (VisitEvent in
-- src/api/contract.ts): the screens by name only, never a place read about.
CREATE TABLE visits (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL,
  visit_id TEXT NOT NULL,
  at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  seconds INTEGER NOT NULL,
  data TEXT NOT NULL,
  device TEXT NOT NULL,
  app_version TEXT NOT NULL
);
CREATE UNIQUE INDEX visits_once ON visits (player_id, visit_id);
CREATE INDEX visits_received ON visits (received_at);

-- Errors met by someone not in the beta: a day, the message and a number, with nothing about anyone.
CREATE TABLE early_errors (
  day TEXT NOT NULL,
  message TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (day, message)
) WITHOUT ROWID;

-- Two more plain daily totals: an invitation to a league ('invite') and a shared result ('shared') opened by someone
-- not in the beta. SQLite can't change a CHECK, so the table is made again with the same rows, as in 0003.
CREATE TABLE daily_counts_new (
  day TEXT NOT NULL,
  what TEXT NOT NULL CHECK (what IN ('joined', 'left', 'policy', 'shown', 'notnow', 'invite', 'shared')),
  count INTEGER NOT NULL,
  PRIMARY KEY (day, what)
) WITHOUT ROWID;
INSERT INTO daily_counts_new (day, what, count) SELECT day, what, count FROM daily_counts;
DROP TABLE daily_counts;
ALTER TABLE daily_counts_new RENAME TO daily_counts;
