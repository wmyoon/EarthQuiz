// Spoiler-free share text for a finished Daily: scope, number, total, streak, one square per round,
// and a link. Never a place name, an answer or a guess (tested).
import { formatNumber } from '../lib/strings';
import { GeoScope } from '../types';
import { BAND_SQUARE, scoreBand } from './scoring';

export type ShareInput = {
  scope: GeoScope;
  day: string;
  number: number;
  scores: number[];
  max: number;
  streak: number;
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

export const shareText = ({ scope, day, number, scores, max, streak, url }: ShareInput): string => {
  const total = scores.reduce((sum, s) => sum + s, 0);
  const head = [`EarthQuiz ${SCOPE_NAME[scope]} ${dailyLabel(number, day)}`, `${formatNumber(total)}/${formatNumber(max)}`];
  if (streak > 0) head.push(`🔥${streak}`);
  return [head.join(' • '), scores.map((s) => BAND_SQUARE[scoreBand(s)]).join(''), url].join('\n');
};
