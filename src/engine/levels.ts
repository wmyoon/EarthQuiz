// XP, levels and streak freezes: pure rules, tested without a browser.
//
// Scoring review 5.6 (WM, 8 Dec 2026), revised 11 Dec 2026: the Daily carries most XP and grows with the
// streak, up to double; practice pays for good answers, with a daily soft cap; each level costs a fixed
// amount more than the one before.
//
// - Daily (each scope): (600 + score ÷ 40) × streak multiplier. A perfect Daily (25,000) is 1,225 × it.
// - Streak multiplier: ×1 plus 0.25 for every full 7 days of streak, at most ×2, from day 28 (WM, 11 Dec
//   2026; it had no cap, and a broken year's streak fell from ×14 to ×1). Freezes work as before.
// - Practice (every other mode): each answer pays by its band: great 4, good 2, close 1, miss 0 (WM,
//   11 Dec 2026; was 18 XP for any round that earned points, so a quick loss paid as well as a perfect
//   round). Size Off pays 4 a link; Quick Pick pays 4 a pick beyond what guessing would get (choice.ts);
//   Review stays at 18 a round, because it asks the places the player finds hardest.
//   Full rate up to 600 XP a UTC day, then 25%.
// - Chain records (Size Off, each scope): every new best chain earns 5 × n² XP for each link n
//   it adds beyond the old best (WM, 9 Dec 2026). Longer records are much rarer, so each link is worth
//   more than the one before: 1 → 10 is 1,925 XP, 20 → 21 is 2,205, 30 → 31 is 4,805.
// - Levels: level 1 → 2 costs 125 XP, and each level after costs 850 more than the one before (about a
//   third of the cost before the cap, 380 and 2,580). An avid player still reaches level 50 in about a
//   year: one Daily a day at 70% with an unbroken streak, 30 practice rounds a day and a few chain
//   records (tested in scripts/run-tests.ts). Stored XP isn't converted: it only ever buys a higher
//   level than before, never a lower one.
import { DAY_MS, shiftDay } from '../lib/days';
import { formatNumber } from '../lib/strings';
import { MEDAL_WORD, ScoreBand, scoreBand } from './scoring';

/** The old rule (score ÷ 100): still used to convert play from before XP existed. */
export const xpForScore = (score: number): number => Math.max(0, Math.round(score / 100));

export const DAILY_BASE_XP = 600;
export const DAILY_SCORE_PER_XP = 40;
export const STREAK_WEEK = 7;
export const STREAK_STEP = 0.25;
export const MAX_STREAK_MULTIPLIER = 2;

/** The Daily's multiplier for a streak of `days` (counting today's Daily). */
export const streakMultiplier = (days: number): number =>
  Math.min(MAX_STREAK_MULTIPLIER, 1 + STREAK_STEP * Math.floor(Math.max(0, days) / STREAK_WEEK));

/** XP for a finished Daily, given the streak including it. */
export const dailyXp = (score: number, streakDays: number): number =>
  Math.round((DAILY_BASE_XP + Math.max(0, score) / DAILY_SCORE_PER_XP) * streakMultiplier(streakDays));

/** Practice XP for one answer, by its medal: gold 4, silver 2, bronze 1, and none without a medal. */
export const ANSWER_XP: Record<ScoreBand, number> = { great: 4, good: 2, close: 1, miss: 0 };
/** A Review round that earned points. */
export const REVIEW_ROUND_XP = 18;
export const PRACTICE_FULL_RATE_XP = 600;
export const PRACTICE_OVER_RATE = 0.25;

/** Practice XP counted at full rate up to the day's limit, then at a quarter. */
const practiceCurve = (raw: number): number =>
  raw <= PRACTICE_FULL_RATE_XP ? raw : PRACTICE_FULL_RATE_XP + (raw - PRACTICE_FULL_RATE_XP) * PRACTICE_OVER_RATE;

/** Full-rate practice XP for a round's answers, from their final scores. */
export const answersXp = (scores: number[]): number => scores.reduce((sum, score) => sum + ANSWER_XP[scoreBand(score)], 0);

/** Full-rate practice XP for a Review round: flat, whatever the score, if it earned any points. */
export const reviewXp = (points: number): number => (points > 0 ? REVIEW_ROUND_XP : 0);

/** Full-rate practice XP for a Size Off chain. */
export const chainXp = (chain: number): number => ANSWER_XP.great * Math.max(0, Math.floor(chain));

/**
 * The XP a practice round pays, given its full-rate XP (`roundXp`) and the full-rate XP already earned in
 * practice today (`earnedToday`, before the cap is applied). Returns the XP and the new day total.
 */
export const practiceXp = (roundXp: number, earnedToday: number): { xp: number; earnedToday: number } => {
  if (!(roundXp > 0)) return { xp: 0, earnedToday };
  const after = earnedToday + roundXp;
  return { xp: Math.round(practiceCurve(after)) - Math.round(practiceCurve(earnedToday)), earnedToday: after };
};

// --- Where a round's XP came from, in words (WM, 15 Dec 2026) -------------------------------------------
// The parts add up to the XP beside them, so "+17 XP" and "+963 XP" explain themselves.

/** "600 for playing the Daily + 363 for your score", or with a streak "600 for playing + 363 for your score + 240 for
 * your streak": short enough for one line on the smallest phone, where the results have no room for two. */
export const dailyXpNote = (score: number, streakDays: number): string => {
  const forScore = Math.round(Math.max(0, score) / DAILY_SCORE_PER_XP);
  const forStreak = dailyXp(score, streakDays) - DAILY_BASE_XP - forScore;
  return [
    `${formatNumber(DAILY_BASE_XP)} for playing${forStreak > 0 ? '' : ' the Daily'}`,
    ...(forScore ? [`${formatNumber(forScore)} for your score`] : []),
    ...(forStreak > 0 ? [`${formatNumber(forStreak)} for your streak`] : []),
  ].join(' + ');
};

/** Added when the day's practice limit took some of it. */
const overLimit = (gained: number, full: number): string =>
  gained < full ? `, less after ${formatNumber(PRACTICE_FULL_RATE_XP)} practice XP in a day` : '';

/** "12 for 3 gold answers + 2 for 1 silver"; `gained` is what the round paid. */
export const answersXpNote = (scores: number[], gained: number): string => {
  const parts = (['great', 'good', 'close'] as const).flatMap((band) => {
    const count = scores.filter((score) => scoreBand(score) === band).length;
    return count ? [{ xp: count * ANSWER_XP[band], count, band }] : [];
  });
  if (!parts.length) return 'Answers that win a medal earn XP.';
  const words = parts.map(({ xp, count, band }, i) => `${xp} for ${count} ${MEDAL_WORD[band]}${i ? '' : count === 1 ? ' answer' : ' answers'}`);
  return words.join(' + ') + overLimit(gained, answersXp(scores));
};

/** Review pays the same whatever the score. */
export const reviewXpNote = (points: number, gained: number): string =>
  points > 0 ? `${REVIEW_ROUND_XP} for a Review, whatever the score${overLimit(gained, REVIEW_ROUND_XP)}` : 'A Review that scores earns XP.';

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

const FIRST_STEP = 125;
const STEP_GROWTH = 850;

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
 * The missed days freezes are holding the streak over, until the player next plays (that is when they are
 * spent). None when nothing was missed, or when too much was and the streak has ended.
 */
export const coveredDays = (streak: DayStreak | undefined, today: string): string[] => {
  if (!streak?.lastDay || !currentDayStreak(streak, today)) return [];
  return Array.from({ length: Math.max(0, missedBefore(streak, today)) }, (_, i) => shiftDay(streak.lastDay!, i + 1));
};

/**
 * The streak from a starting point plus the days that counted, applied in date order. Finishing Dailies
 * out of order (yesterday's, started before midnight, after today's) gives the same streak and freezes
 * as finishing them in order (Gate 1, N12).
 */
export const replayStreak = (base: DayStreak | undefined, days: string[]): DayStreak =>
  [...new Set(days)].sort().reduce<DayStreak>((streak, day) => extendStreak(streak, day), base ?? { days: 0, lastDay: null, freezes: 0 });
