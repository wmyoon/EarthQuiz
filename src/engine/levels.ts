// XP, levels and streak freezes: pure rules, tested without a browser.
//
// Scoring review 5.6 (WM, 8 Dec 2026): the Daily carries most XP and grows with the streak; practice
// earns a flat amount with a daily soft cap; each level costs a fixed amount more than the one before.
//
// - Daily (each scope): (600 + score ÷ 40) × streak multiplier. A perfect Daily (25,000) is 1,225 × it.
//   Set (WM, 9 Dec 2026) so an avid player reaches level 50 in about a year: one Daily a day at about
//   70% (17,500) with an unbroken streak, plus 30 practice rounds a day (all at full rate) and a few chain records
//   (tested in scripts/run-tests.ts, "an avid player's year"). Was (100 + score ÷ 250): level ~20. Day 362 in the test.
// - Streak multiplier: ×1 plus 0.25 for every full 7 days of streak, no cap (×1.25 on day 7, ×14 after
//   a year). Freezes work as before.
// - Practice (every other mode): 18 XP a round that earned points, full rate up to 600 XP a UTC day
//   (about 33 rounds; was 60 until WM, 9 Dec 2026), then 25%.
// - Chain records (Bigger or Smaller, each scope): every new best chain earns 5 × n² XP for each link n
//   it adds beyond the old best (WM, 9 Dec 2026). Longer records are much rarer, so each link is worth
//   more than the one before: 1 → 10 is 1,925 XP, 20 → 21 is 2,205, 30 → 31 is 4,805.
// - Levels: level 1 → 2 costs 380 XP, and each level after costs 2,580 more than the one before.

/** The old rule (score ÷ 100): still used to convert play from before XP existed. */
export const xpForScore = (score: number): number => Math.max(0, Math.round(score / 100));

export const DAILY_BASE_XP = 600;
export const DAILY_SCORE_PER_XP = 40;
export const STREAK_WEEK = 7;
export const STREAK_STEP = 0.25;

/** The Daily's multiplier for a streak of `days` (counting today's Daily). */
export const streakMultiplier = (days: number): number => 1 + STREAK_STEP * Math.floor(Math.max(0, days) / STREAK_WEEK);

/** XP for a finished Daily, given the streak including it. */
export const dailyXp = (score: number, streakDays: number): number =>
  Math.round((DAILY_BASE_XP + Math.max(0, score) / DAILY_SCORE_PER_XP) * streakMultiplier(streakDays));

export const PRACTICE_ROUND_XP = 18;
export const PRACTICE_FULL_RATE_XP = 600;
export const PRACTICE_OVER_RATE = 0.25;

/** Practice XP counted at full rate up to the day's limit, then at a quarter. */
const practiceCurve = (raw: number): number =>
  raw <= PRACTICE_FULL_RATE_XP ? raw : PRACTICE_FULL_RATE_XP + (raw - PRACTICE_FULL_RATE_XP) * PRACTICE_OVER_RATE;

/**
 * XP for one practice round, given the full-rate XP already earned in practice today (`earnedToday`, before
 * the cap is applied). A round with no points earns nothing. Returns the XP and the new day total.
 */
export const practiceXp = (points: number, earnedToday: number): { xp: number; earnedToday: number } => {
  if (!(points > 0)) return { xp: 0, earnedToday };
  const after = earnedToday + PRACTICE_ROUND_XP;
  return { xp: Math.round(practiceCurve(after)) - Math.round(practiceCurve(earnedToday)), earnedToday: after };
};

export const CHAIN_LINK_XP = 5;

/** 1² + 2² + … + n². */
const squares = (n: number): number => (n * (n + 1) * (2 * n + 1)) / 6;

/**
 * Bonus XP for a new best chain: CHAIN_LINK_XP × n² for each link n beyond the old best (none yet: 0).
 * Nothing unless the chain beats the record.
 */
export const chainRecordXp = (previous: number | null, chain: number): number => {
  const from = Math.max(0, Math.floor(previous ?? 0));
  const to = Math.floor(chain);
  return to > from ? CHAIN_LINK_XP * (squares(to) - squares(from)) : 0;
};

const FIRST_STEP = 380;
const STEP_GROWTH = 2580;

/** XP needed to go from `level` to `level + 1`. */
export const levelStep = (level: number): number => FIRST_STEP + STEP_GROWTH * (level - 1);

/** The curve before 5.6 (200 XP, then +15% a level): only for converting stored XP. */
const oldLevelStep = (level: number): number => Math.round(200 * 1.15 ** (level - 1));

/** XP needed in all to reach `level` on the current curve. */
export const xpToReach = (level: number): number => {
  let total = 0;
  for (let l = 1; l < level; l += 1) total += levelStep(l);
  return total;
};

export type LevelInfo = {
  level: number;
  /** XP earned inside the current level. */
  into: number;
  /** XP the current level needs in total. */
  needed: number;
  /** 0–1 through the current level. */
  progress: number;
};

const levelOn = (xp: number, step: (level: number) => number): LevelInfo => {
  let level = 1;
  let remaining = Math.max(0, Math.floor(xp));
  while (remaining >= step(level)) {
    remaining -= step(level);
    level += 1;
  }
  const needed = step(level);
  return { level, into: remaining, needed, progress: remaining / needed };
};

export const levelFromXp = (xp: number): LevelInfo => levelOn(xp, levelStep);

/**
 * Stored XP from the old curve, converted so the player keeps their level and how far through it they
 * are (scoring review 5.5, option A). Done once per store.
 */
export const convertOldXp = (oldXp: number): number => {
  const { level, progress } = levelOn(oldXp, oldLevelStep);
  return xpToReach(level) + Math.floor(progress * levelStep(level));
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
