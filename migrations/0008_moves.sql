-- One copy plays (WM, 27 Dec 2026). An account is played in one copy of EarthQuiz at a time: the browser or Home Screen
-- app that last imported it. The server counts those moves; a copy that sends an older count is told the account has
-- moved, when, and whether into an app on a Home Screen (server/api/membership.ts, claim). Part of the player's row,
-- so it goes when they leave. The data policy's full list names all three (src/beta/kept.ts).
ALTER TABLE players ADD COLUMN moves INTEGER NOT NULL DEFAULT 0;
ALTER TABLE players ADD COLUMN moved_at TEXT;
ALTER TABLE players ADD COLUMN moved_home INTEGER NOT NULL DEFAULT 0 CHECK (moved_home IN (0, 1));
