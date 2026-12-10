-- What the beta counts from version 2 of its text (WM, 10 Dec 2026): rounds left unfinished, help and
-- data policy opens, which places each Daily asked, and daily totals with no ids. Like everything else,
-- a tester's rows go when they leave (server/routes.ts leave) and after 12 months (scripts/retention.sql).

-- A round's own id (the app's run id), so a finished round sent twice is stored once, and a finished
-- round can be told from an unfinished one. Empty for rounds from before this.
ALTER TABLE events ADD COLUMN round_id TEXT;
CREATE UNIQUE INDEX events_round ON events (player_id, round_id) WHERE round_id IS NOT NULL;

-- Rounds started and not finished. Finishing one deletes its row (the finished round is in `events`), so
-- a row untouched for 24 hours is an abandoned round. `questions` is 0 for Size Off, which has no end.
CREATE TABLE unfinished_rounds (
  player_id TEXT NOT NULL,
  round_id TEXT NOT NULL,
  mode TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  questions INTEGER NOT NULL,
  answered INTEGER NOT NULL DEFAULT 0, -- how many questions, never the answers
  started_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  device TEXT NOT NULL,
  app_version TEXT NOT NULL,
  PRIMARY KEY (player_id, round_id)
) WITHOUT ROWID;
CREATE INDEX unfinished_rounds_updated ON unfinished_rounds (updated_at);

-- A help panel or the data policy opened by a tester (HELP_PAGES in src/api/contract.ts).
CREATE TABLE opens (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL,
  at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  what TEXT NOT NULL,
  screen TEXT NOT NULL,
  before_joining INTEGER NOT NULL DEFAULT 0, -- the data policy, read before joining in the same visit
  device TEXT NOT NULL,
  app_version TEXT NOT NULL
);
CREATE INDEX opens_player ON opens (player_id);
CREATE INDEX opens_received ON opens (received_at);

-- The five questions of each Daily someone has posted: JSON [{ dimension, id, name }]. Nothing personal.
CREATE TABLE daily_questions (
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  day TEXT NOT NULL,
  data_version TEXT NOT NULL,
  questions TEXT NOT NULL,
  PRIMARY KEY (scope, day)
) WITHOUT ROWID;

-- Plain totals by day (UTC), with nothing about anyone: accounts joined, accounts left, and the data
-- policy opened by someone not in the beta.
CREATE TABLE daily_counts (
  day TEXT NOT NULL,
  what TEXT NOT NULL CHECK (what IN ('joined', 'left', 'policy')),
  count INTEGER NOT NULL,
  PRIMARY KEY (day, what)
) WITHOUT ROWID;
