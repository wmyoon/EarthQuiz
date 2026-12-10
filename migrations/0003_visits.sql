-- Two more plain daily totals (WM, 10 Dec 2026): the join window shown to someone not in the beta ('shown'),
-- and Not now chosen on it ('notnow'). Still a day, a word and a number, with nothing about anyone.
-- SQLite can't change a CHECK, so the table is made again with the same rows.
CREATE TABLE daily_counts_new (
  day TEXT NOT NULL,
  what TEXT NOT NULL CHECK (what IN ('joined', 'left', 'policy', 'shown', 'notnow')),
  count INTEGER NOT NULL,
  PRIMARY KEY (day, what)
) WITHOUT ROWID;
INSERT INTO daily_counts_new (day, what, count) SELECT day, what, count FROM daily_counts;
DROP TABLE daily_counts;
ALTER TABLE daily_counts_new RENAME TO daily_counts;
