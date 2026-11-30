// XP, levels and streak freezes: pure rules, tested without a browser.
//
// XP = round score ÷ 100 (a perfect 25,000 round is 250 XP). Each level needs about 15% more XP than
// the one before, starting at 200 XP for level 1 → 2.

export const xpForScore = (score: number): number => Math.max(0, Math.round(score / 100));

const FIRST_STEP = 200;
const GROWTH = 1.15;

/** XP needed to go from `level` to `level + 1`. */
export const levelStep = (level: number): number => Math.round(FIRST_STEP * GROWTH ** (level - 1));

export type LevelInfo = {
  level: number;
  /** XP earned inside the current level. */
  into: number;
  /** XP the current level needs in total. */
  needed: number;
  /** 0–1 through the current level. */
  progress: number;
};

export const levelFromXp = (xp: number): LevelInfo => {
  let level = 1;
  let remaining = Math.max(0, Math.floor(xp));
  while (remaining >= levelStep(level)) {
    remaining -= levelStep(level);
    level += 1;
  }
  const needed = levelStep(level);
  return { level, into: remaining, needed, progress: remaining / needed };
};

// --- Day streak with freezes ---------------------------------------------------------------------
//
// Only today's Daily (later, a Review session) extends the streak, counted in UTC days. Every 7 days
// of streak earns a freeze, holding at most 2. A missed day is covered by a freeze automatically when
// the player next plays, so missing a day is forgiven rather than punished (brief: keep the bar low).

export const FREEZE_EVERY = 7;
export const MAX_FREEZES = 2;

export type DayStreak = { days: number; lastDay: string | null; freezes?: number };

const DAY_MS = 86_400_000;
const dayIndex = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

/** Days missed between the last counted day and `day` (0 when consecutive). */
const missedBefore = (streak: DayStreak, day: string): number =>
  streak.lastDay ? dayIndex(day) - dayIndex(streak.lastDay) - 1 : Infinity;

export const extendStreak = (streak: DayStreak | undefined, day: string): DayStreak => {
  const current: DayStreak = { days: 0, lastDay: null, freezes: 0, ...streak };
  const freezes = current.freezes ?? 0;
  if (current.lastDay === day) return current;
  const missed = missedBefore(current, day);
  if (missed < 0) {
    // An older day never rewrites the streak, except the day just before the current run: a Daily
    // started before midnight and finished after today's still joins the run (Gate 1, N12).
    if (current.lastDay && dayIndex(day) === dayIndex(current.lastDay) - current.days) {
      const days = current.days + 1;
      const earned = days % FREEZE_EVERY === 0 ? 1 : 0;
      return { ...current, days, freezes: Math.min(MAX_FREEZES, freezes + earned) };
    }
    return current;
  }
  const kept = missed === 0 || missed <= freezes;
  const days = kept ? current.days + 1 : 1;
  const left = kept ? freezes - Math.max(0, missed) : freezes;
  const earned = days % FREEZE_EVERY === 0 ? 1 : 0;
  return { days, lastDay: day, freezes: Math.min(MAX_FREEZES, left + earned) };
};

/** The streak shown today: alive while the missed days so far can still be covered by freezes. */
export const currentDayStreak = (streak: DayStreak | undefined, today: string): number => {
  if (!streak?.lastDay) return 0;
  const missedSoFar = dayIndex(today) - dayIndex(streak.lastDay) - 1; // -1 if played today
  return missedSoFar <= (streak.freezes ?? 0) ? streak.days : 0;
};

/**
 * The streak from a starting point plus the days that counted, applied in date order. Finishing Dailies
 * out of order (yesterday's, started before midnight, after today's) gives the same streak and freezes
 * as finishing them in order (Gate 1, N12).
 */
export const replayStreak = (base: DayStreak | undefined, days: string[]): DayStreak =>
  [...new Set(days)].sort().reduce<DayStreak>((streak, day) => extendStreak(streak, day), base ?? { days: 0, lastDay: null, freezes: 0 });
