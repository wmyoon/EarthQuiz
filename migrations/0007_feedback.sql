-- What a tester sends in their own words, from version 3 of the beta's text (WM, 24 Dec 2026): feedback written in
-- Settings, and a mistake reported in a question from an answer's window after a round (server/api/feedback.ts).
-- Both are kept under the player, so a tester's rows go when they leave (server/deletePlayer.ts) and after 12 months
-- (scripts/retention.sql).

-- Feedback: what was typed, and when it arrived.
CREATE TABLE feedback (
  id INTEGER PRIMARY KEY,
  player_id TEXT NOT NULL,
  at TEXT NOT NULL,          -- when it arrived, by the server's clock
  text TEXT NOT NULL,        -- as typed: at most FEEDBACK_MAX characters (src/api/contract.ts)
  device TEXT NOT NULL,
  app_version TEXT NOT NULL
);
CREATE INDEX feedback_player ON feedback (player_id);
CREATE INDEX feedback_at ON feedback (at);

-- A question a tester says is wrong. One row for each tester and question: reported again, it keeps the later time,
-- and the later note if that one says anything.
CREATE TABLE question_reports (
  player_id TEXT NOT NULL,
  mode TEXT NOT NULL,        -- the game, as a round's `mode`
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  place TEXT NOT NULL,       -- the place asked about, by its id
  asking TEXT NOT NULL,      -- the kind of question
  note TEXT NOT NULL,        -- what they say is wrong, at most QUESTION_NOTE_MAX characters; '' if they left it empty
  at TEXT NOT NULL,          -- when it arrived, by the server's clock
  device TEXT NOT NULL,
  app_version TEXT NOT NULL,
  PRIMARY KEY (player_id, mode, scope, place, asking)
) WITHOUT ROWID;
CREATE INDEX question_reports_at ON question_reports (at);
