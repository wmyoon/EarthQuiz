// A note from Home to the Daily's result: open on this answer. A tap on the mark of the place in front on Home's
// globe (screens/Front.tsx) opens the day's result with that answer's window over it. The note is kept in memory
// only, for one taking: the result page takes it as it opens (RoundSummaryView.tsx), and a note not taken within a
// quarter of a minute is forgotten, so an old one can never open a window on a later visit. Nothing is added to the address:
// a link to a Daily's result is the same link as before.
import type { GeoScope } from '../types';

/** ms: how long a note waits for the result page. */
const NOTE_MS = 15_000;

let note: { scope: GeoScope; day: string; index: number; at: number } | null = null;

/** The next time this Daily's result opens, and soon, it opens on the answer with this number (0 for the first). */
export const openAnswerNext = (scope: GeoScope, day: string, index: number, now: number = Date.now()): void => {
  note = { scope, day, index, at: now };
};

/** The answer to open on, for this Daily's result as it opens; null for none. Taking the note uses it up, whoever takes it. */
export const takeOpenAnswer = (scope: GeoScope, day: string | null, now: number = Date.now()): number | null => {
  const taken = note;
  note = null;
  return taken && taken.scope === scope && taken.day === day && now - taken.at >= 0 && now - taken.at < NOTE_MS ? taken.index : null;
};
