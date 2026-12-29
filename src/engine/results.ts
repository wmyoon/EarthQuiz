// The Results page (WM, 7 Dec 2026): play history, level and streak figures. Pure rules, tested without
// a browser. Level and streak are one for the player (both scopes); history and skills are per scope.
import { DAY_MS, shiftDay } from '../lib/days';
import { formatNumber } from '../lib/strings';
import { GeoScope } from '../types';
import { DAILY_EPOCH } from './daily';
import { DayStreak, extendStreak, FREEZE_EVERY, LevelInfo, MAX_FREEZES, xpForScore } from './levels';
import { isTier, TIER_LABEL, type Tier } from './pinpoint';
import { dailyLabel } from './share';
import type { DailyRecord, HistoryEntry, PlayMode } from '../store/progress';

export const MODE_LABEL: Record<PlayMode, string> = {
  classic: 'Free Practice',
  daily: 'Daily',
  pinpoint: 'Pinpoint',
  review: 'Review',
  silhouette: 'Silhouette',
  bigger: 'Size Off',
  flight: 'Capital Flight',
  characters: 'Characters',
  choice: 'Quick Pick',
};

const dayIndex = (day: string): number => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);

/** The device's calendar day of a timestamp (history is shown in local days). */
export const localDayOf = (at: string | Date): string => {
  const d = typeof at === 'string' ? new Date(at) : at;
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * The rounds to show: the history, plus Dailies finished before the history began (they were always
 * kept), oldest first.
 */
export const combinedHistory = (history: HistoryEntry[], dailies: Record<string, DailyRecord>): HistoryEntry[] => {
  const logged = new Set(history.filter((h) => h.mode === 'daily').map((h) => `${h.scope}:${h.note ?? ''}`));
  const older: HistoryEntry[] = Object.values(dailies)
    .filter((d) => !logged.has(`${d.scope}:Daily #${d.number}`))
    .map((d) => {
      const score = d.scores.reduce((sum, n) => sum + n, 0);
      return { at: d.completedAt, scope: d.scope, mode: 'daily', score, max: d.max, xp: xpForScore(score), note: `Daily #${d.number}` };
    });
  return [...older, ...history].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
};

/**
 * A round's score in the list of rounds, in the scale it was played in (WM, 22 Dec 2026: nothing old is converted).
 * A round finished since the games went over to marks says "30 out of 50"; an older one keeps its points,
 * "15,000 / 25,000". Size Off is a chain, and an older Quick Pick round is its picks.
 */
export const historyScore = (h: HistoryEntry): string => {
  if (h.mode === 'bigger') return h.note ?? formatNumber(h.score);
  if (h.outOf) return `${formatNumber(h.marks ?? 0)} out of ${formatNumber(h.outOf)}`;
  // A Quick Pick round from before marks has its count for a score, saved in the words of its day: "7 of 10 right".
  if (h.mode === 'choice') return h.note?.replace(/ right$/, ' correct') ?? formatNumber(h.score);
  return h.max ? `${formatNumber(h.score)} / ${formatNumber(h.max)}` : formatNumber(h.score);
};

/**
 * Pinpoint's difficulties under the names rounds were recorded with before 28 Dec 2026, when a round's note held the
 * name of its day: by what they asked (from 23 Dec), two of the World's under earlier names (until 26 Dec), and before
 * all that Easy, Normal and Hard, where the World's Hard was every country, which is Normal now. The World's middle one
 * (Normal, then Most, then All but the smallest) is no longer a difficulty: such a round keeps the last name it had.
 */
const PINPOINT_NAMED: Record<GeoScope, Record<string, Tier>> = {
  world: { 'Well-known': 'easy', Easy: 'easy', 'All but the smallest': 'medium', Most: 'medium', Normal: 'medium', All: 'hard', Hard: 'hard', 'Borders hidden': 'borderless', 'No borders': 'borderless' },
  china: { English: 'easy', Easy: 'easy', Chinese: 'medium', Normal: 'medium', 'Short names': 'hard', Hard: 'hard' },
};

/** A Pinpoint round's note: its difficulty as it is called today, then its region if it had one ("Easy · Africa"). */
const pinpointNote = (h: HistoryEntry): string => {
  // Since 28 Dec 2026 a round has its difficulty's code, and its note is the region alone.
  if (h.level) return [isTier(h.level) ? TIER_LABEL[h.scope][h.level] : '', h.note ?? ''].filter(Boolean).join(' · ');
  const [named, ...rest] = (h.note ?? '').split(' · ');
  const was = Object.prototype.hasOwnProperty.call(PINPOINT_NAMED[h.scope], named) ? PINPOINT_NAMED[h.scope][named] : undefined;
  return [was ? TIER_LABEL[h.scope][was] : named, ...rest].filter(Boolean).join(' · ');
};

/**
 * A round's note in the list of rounds. A Daily from before #1 is named by its date, as everywhere else ("Daily preview
 * 28 Nov"); a Pinpoint round by its difficulty as it is called today.
 */
export const historyNote = (h: HistoryEntry): string => {
  if (h.mode === 'pinpoint') return pinpointNote(h);
  const before = h.mode === 'daily' ? /^Daily #(0|-\d+)$/.exec(h.note ?? '') : null;
  return before ? `Daily ${dailyLabel(Number(before[1]), shiftDay(DAILY_EPOCH, Number(before[1]) - 1))}` : h.note ?? '';
};

/** XP per local day for the last `days` days, oldest first (today last). */
export const xpByDay = (history: HistoryEntry[], days: number, today: string): Array<{ day: string; xp: number }> => {
  const totals = new Map<string, number>();
  for (const h of history) totals.set(localDayOf(h.at), (totals.get(localDayOf(h.at)) ?? 0) + h.xp);
  return Array.from({ length: days }, (_, i) => {
    const day = shiftDay(today, i - days + 1);
    return { day, xp: totals.get(day) ?? 0 };
  });
};

/** About how many more rounds reach the next level, at the average XP of those of the last 10 that earned any. */
export const roundsToNextLevel = (info: LevelInfo, history: HistoryEntry[]): number | null => {
  const recent = history.slice(-10).filter((h) => h.xp > 0);
  if (!recent.length) return null;
  const average = recent.reduce((sum, h) => sum + h.xp, 0) / recent.length;
  return Math.max(1, Math.ceil((info.needed - info.into) / average));
};

export type StreakFacts = {
  /** The longest run so far, including the one carried over from before Dailies. */
  longest: number;
  /** Days that counted, in total. */
  daysPlayed: number;
  /** UTC days covered by a freeze. */
  frozen: Set<string>;
  /** Freezes earned, in total. */
  earned: number;
};

/** Replays the streak days (as the store does) and notes the longest run and the days freezes covered. */
export const streakFacts = (base: DayStreak | undefined, days: string[]): StreakFacts => {
  let streak: DayStreak = base ?? { days: 0, lastDay: null, freezes: 0 };
  let longest = streak.days;
  const frozen = new Set<string>();
  let earned = 0;
  for (const day of [...new Set(days)].sort()) {
    const before = streak;
    streak = extendStreak(streak, day);
    let used = 0;
    if (before.lastDay && streak.days === before.days + 1 && streak.lastDay === day) {
      for (let i = dayIndex(before.lastDay) + 1; i < dayIndex(day); i += 1) {
        frozen.add(new Date(i * DAY_MS).toISOString().slice(0, 10));
        used += 1;
      }
    }
    earned += (streak.freezes ?? 0) - (before.freezes ?? 0) + used;
    longest = Math.max(longest, streak.days);
  }
  return { longest, daysPlayed: new Set(days).size, frozen, earned };
};

/**
 * What a round that counted for the streak did with freezes, for its results: "A freeze saved your streak",
 * "You earned a freeze", both, or nothing (''). Compares whole replays, so yesterday's Daily finished after
 * today's, which gives a spent freeze back, isn't taken for earning one.
 */
export const freezeNote = (base: DayStreak | undefined, before: string[], after: string[]): string => {
  const was = streakFacts(base, before);
  const now = streakFacts(base, after);
  const used = [...now.frozen].filter((day) => !was.frozen.has(day)).length;
  const earned = now.earned > was.earned;
  if (used) return `${used === 1 ? 'A freeze' : `${used} freezes`} saved your streak${earned ? ', and you earned another' : ''}`;
  return earned ? 'You earned a freeze' : '';
};

/**
 * The Streak card's line while freezes cover missed days (`covered`), or '' when none do. It names what counts: a
 * round of any other game wouldn't keep the streak.
 */
export const coveringNote = (covered: string[], freezes: number, today: string): string => {
  if (!covered.length) return '';
  const who =
    covered.length > 1
      ? `${covered.length} freezes are covering the days you missed`
      : `A freeze is covering ${covered[0] === shiftDay(today, -1) ? 'yesterday' : 'the day you missed'}`;
  return `${who}. Play today’s Daily or a Review to keep your ${freezes > covered.length ? 'other freeze' : 'streak'}.`;
};

/** Days until the next freeze is earned, or null when the freezes are full or there's no streak. */
export const nextFreezeIn = (streak: number, freezes: number): number | null =>
  streak > 0 && freezes < MAX_FREEZES ? FREEZE_EVERY - (streak % FREEZE_EVERY) : null;

/** Rounds per mode for one scope, most played first. */
export const roundsByMode = (history: HistoryEntry[], scope: GeoScope): Array<{ mode: PlayMode; rounds: number }> => {
  const counts = new Map<PlayMode, number>();
  for (const h of history) if (h.scope === scope) counts.set(h.mode, (counts.get(h.mode) ?? 0) + 1);
  return [...counts].map(([mode, rounds]) => ({ mode, rounds })).sort((a, b) => b.rounds - a.rounds);
};

/** Recent rounds for one scope, newest first, grouped by local day. */
export const recentByDay = (history: HistoryEntry[], scope: GeoScope, limit = 30): Array<{ day: string; rounds: HistoryEntry[] }> => {
  const groups: Array<{ day: string; rounds: HistoryEntry[] }> = [];
  for (const h of history.filter((entry) => entry.scope === scope).slice(-limit).reverse()) {
    const day = localDayOf(h.at);
    const last = groups[groups.length - 1];
    if (last?.day === day) last.rounds.push(h);
    else groups.push({ day, rounds: [h] });
  }
  return groups;
};
