-- Totals for answers, from version 3 of the beta's text (WM, 23 Dec 2026): counted, not kept. Each answer of a finished
-- round adds one to rows here (server/api/totals.ts). Nothing says whose an answer was or when it was given: these
-- tables have no player, no key and no day, and no row ids (WITHOUT ROWID), so not even the order answers came in.
-- A tester's answers can't be told from anyone else's, so leaving the beta (server/deletePlayer.ts) and the clean-up
-- after 12 months (scripts/retention.sql) remove nothing here.
--
-- `rules` is ANSWER_RULES (src/api/contract.ts). It goes up when a mark, a band or a level comes to mean something
-- else, and what was counted before then stays apart.

-- How answers went: a row for each way an answer to one kind of question about one place has gone.
CREATE TABLE answer_totals (
  rules INTEGER NOT NULL,
  mode TEXT NOT NULL,     -- the game, as a round's `mode`
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  level TEXT NOT NULL,    -- the level it was asked at; '' where a game has none
  place TEXT NOT NULL,    -- the place asked about, by its id
  asking TEXT NOT NULL,   -- the kind of question
  marks INTEGER NOT NULL, -- how close: 0 to 10, before a hint's cost
  took INTEGER NOT NULL,  -- how long, as a band of seconds (TIME_EDGES); -1: not timed
  hint INTEGER NOT NULL,  -- 1: with a hint
  how TEXT NOT NULL,      -- '', 'skip' (skipped, given up or out of time), or an estimate's 'over' or 'under'
  count INTEGER NOT NULL,
  PRIMARY KEY (rules, mode, scope, level, place, asking, marks, took, hint, how)
) WITHOUT ROWID;

-- Wrong picks: how often `picked` was named, pointed at or chosen when `place` was the answer.
CREATE TABLE pick_totals (
  rules INTEGER NOT NULL,
  mode TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  place TEXT NOT NULL,
  asking TEXT NOT NULL,
  picked TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (rules, mode, scope, place, asking, picked)
) WITHOUT ROWID;

-- Review: how often a place was remembered, and how long after it was last asked (`days`: a band, DAY_EDGES).
CREATE TABLE review_totals (
  rules INTEGER NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('world', 'china')),
  place TEXT NOT NULL,
  asking TEXT NOT NULL,
  days INTEGER NOT NULL,
  remembered INTEGER NOT NULL, -- 1: remembered
  count INTEGER NOT NULL,
  PRIMARY KEY (rules, scope, place, asking, days, remembered)
) WITHOUT ROWID;
