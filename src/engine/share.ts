// Spoiler-free share text for a finished Daily: scope, number, marks out of 50, streak, one disc per answer in its
// medal's colour, and a link. Never a place name, an answer or a guess (tested).
import { GeoScope } from '../types';
import { perfectLine } from './dailyResult';
import { MARK_MAX, marksOf, MEDAL_DISC, scoreBand } from './scoring';

export type ShareInput = {
  scope: GeoScope;
  day: string;
  number: number;
  /** Each answer's exact score. */
  scores: number[];
  /** The day's streak; 0 leaves it out (a past day's Daily never counted for one). */
  streak: number;
  /** How long the answers took, for a perfect day's time; null when it wasn't kept. */
  seconds?: number | null;
  url: string;
};

const SCOPE_NAME: Record<GeoScope, string> = { world: 'World', china: 'China' };

/** "#12", or "preview 30 Nov" for days before Daily #1. */
export const dailyLabel = (number: number, day: string): string => {
  if (number >= 1) return `#${number}`;
  const [y, m, d] = day.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return `preview ${date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })}`;
};

/** "17/50", and on a perfect day its time: "50/50 in 0:41" (WM, 22 Dec 2026). */
export const shareText = ({ scope, day, number, scores, streak, seconds = null, url }: ShareInput): string => {
  const marks = marksOf(scores);
  const most = scores.length * MARK_MAX;
  const time = marks === most && seconds !== null ? perfectLine(seconds).replace('Perfect', '') : '';
  const head = [`EarthQuiz ${SCOPE_NAME[scope]} ${dailyLabel(number, day)}`, `${marks}/${most}${time}`];
  if (streak > 0) head.push(`🔥${streak}`);
  return [head.join(' • '), scores.map((s) => MEDAL_DISC[scoreBand(s)]).join(''), url].join('\n');
};
