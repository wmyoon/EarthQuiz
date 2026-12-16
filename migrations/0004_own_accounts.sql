-- WM's own accounts (WM, 16 Dec 2026), marked on the reports site: left out of its totals and hidden in its
-- list. The game never reads or sends this. It's part of the player's row, so it goes when they leave.
ALTER TABLE players ADD COLUMN is_mine INTEGER NOT NULL DEFAULT 0 CHECK (is_mine IN (0, 1));
