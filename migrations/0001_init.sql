-- Geofusion beta: players, Daily scores, leagues and records of play (docs/LEADERBOARD-PLAN.md).
-- Applied by `wrangler d1 migrations apply` in the deploy workflows. Times are ISO 8601 UTC text,
-- days are YYYY-MM-DD (UTC). Everything is deleted 12 months after it was recorded
-- (scripts/retention.sql) or at once when the player leaves the beta (server/routes.ts leave).

-- One row per tester. `id` is the public id shown on boards: 64 random bits as 16 hex characters.
-- The device key itself is never stored, only its SHA-256 (hex).
CREATE TABLE players (
  id TEXT PRIMARY KEY,
  key_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  name_kind TEXT NOT NULL CHECK (name_kind IN ('madeup', 'own')),
  terms_version INTEGER NOT NULL,
  terms_accepted_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  name_changed_at TEXT,
  -- 1 when someone reported the (own) name: boards show a made-up stand-in until WM reviews it.
  reported INTEGER NOT NULL DEFAULT 0,
  -- Last day with a join, post or events: players idle for 12 months are deleted.
  last_seen_day TEXT NOT NULL
);
CREATE INDEX players_last_seen ON players (last_seen_day);

-- Records of play: one row per round finished or error. `data` is the rest of the event as JSON.
CREATE TABLE events (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL,
  at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('round', 'error')),
  app_version TEXT NOT NULL,
  data TEXT NOT NULL
);
CREATE INDEX events_received ON events (received_at);
CREATE INDEX events_player ON events (player_id);

-- The start token: the server's own time when question 1 of a Daily opened.
CREATE TABLE daily_starts (
  player_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  day TEXT NOT NULL,
  start_id TEXT NOT NULL UNIQUE,
  started_at INTEGER NOT NULL, -- milliseconds since 1970 (UTC)
  PRIMARY KEY (player_id, scope, day)
) WITHOUT ROWID;
CREATE INDEX daily_starts_day ON daily_starts (day);

-- Posted Dailies, re-scored on the server. `untimed` posts are kept for the player but left off the
-- public boards. `streak` is the player's run of consecutive days with a post, as of this day.
CREATE TABLE daily_scores (
  player_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  day TEXT NOT NULL,
  score INTEGER NOT NULL,
  max INTEGER NOT NULL,
  per_question TEXT NOT NULL,
  answers TEXT NOT NULL,
  data_version TEXT NOT NULL,
  seconds REAL,
  posted_at TEXT NOT NULL,
  untimed INTEGER NOT NULL,
  streak INTEGER NOT NULL,
  PRIMARY KEY (player_id, scope, day)
) WITHOUT ROWID;
CREATE INDEX daily_scores_board ON daily_scores (scope, day, untimed, score DESC);
CREATE INDEX daily_scores_day ON daily_scores (day, player_id);

-- Friend leagues: a 6-character code (Crockford base 32). owner_id is cleared if the owner leaves the beta.
CREATE TABLE leagues (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  owner_id TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE league_members (
  league_id INTEGER NOT NULL,
  player_id TEXT NOT NULL,
  joined_at TEXT NOT NULL,
  PRIMARY KEY (league_id, player_id)
) WITHOUT ROWID;
CREATE INDEX league_members_player ON league_members (player_id);

-- Rate-limit counters (server/rateLimit.ts). Keys hold a device-key hash or an HMAC of the IP address,
-- never an address. window_start is sortable text, so old windows are deleted with one comparison.
CREATE TABLE rate_counters (
  key TEXT NOT NULL,
  window_start TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (key, window_start)
) WITHOUT ROWID;
CREATE INDEX rate_counters_window ON rate_counters (window_start);

-- "Report name": one row per reporter and reported player, with the name as it was then.
CREATE TABLE name_reports (
  reporter_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  name TEXT NOT NULL,
  at TEXT NOT NULL,
  PRIMARY KEY (reporter_id, player_id)
) WITHOUT ROWID;
CREATE INDEX name_reports_player ON name_reports (player_id);
