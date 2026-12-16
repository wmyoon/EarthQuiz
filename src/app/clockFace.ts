// What the Daily's clock shows, from the attempt as saved (DailyClock draws it).
import { DAILY_MAX_SECONDS, QUESTION_MAX_SECONDS } from '../api/contract';
import type { SavedRound } from '../store/round';

/** A question's own limit shows in the Daily's place for its last seconds. */
const QUESTION_WARN_SECONDS = 15;

export type ClockFace = { kind: 'daily' | 'question'; seconds: number } | { kind: 'over' };

/**
 * What the clock shows, by the server's own limits (server/api/daily.ts). Null for an attempt begun before its
 * start was kept. Pure.
 */
export const clockFace = (round: Partial<Pick<SavedRound, 'clockFrom' | 'shownAt' | 'submitted' | 'answers'>> | null, now: number): ClockFace | null => {
  if (!round || round.clockFrom === undefined) return null;
  const left = DAILY_MAX_SECONDS - (now - round.clockFrom) / 1000;
  const questionLeft = round.submitted || round.shownAt === undefined ? Infinity : QUESTION_MAX_SECONDS - (now - round.shownAt) / 1000;
  if (left < 0 || questionLeft < 0 || round.answers?.some((answer) => answer && answer.seconds > QUESTION_MAX_SECONDS)) return { kind: 'over' };
  if (questionLeft <= QUESTION_WARN_SECONDS && questionLeft < left) return { kind: 'question', seconds: Math.ceil(questionLeft) };
  // A device clock put back mid-Daily never shows more than the whole time.
  return { kind: 'daily', seconds: Math.min(DAILY_MAX_SECONDS, Math.ceil(left)) };
};

export const digits = (seconds: number): string => `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

const count = (n: number, unit: string): string => `${n} ${unit}${n === 1 ? '' : 's'}`;
/** The same for a screen reader. */
export const spoken = (face: ClockFace): string => {
  if (face.kind === 'over') return 'Over time: this Daily won’t count in your leagues';
  const [minutes, seconds] = [Math.floor(face.seconds / 60), face.seconds % 60];
  const time = [minutes ? count(minutes, 'minute') : '', seconds || !minutes ? count(seconds, 'second') : ''].filter(Boolean).join(' ');
  return `${time} left ${face.kind === 'question' ? 'on this question' : 'for the Daily'}`;
};

/** On the Post button, for a screen reader: by the minute, so the button's name doesn't change every second. */
export const spokenRoughly = (face: ClockFace): string =>
  face.kind === 'over' ? 'over time' : face.seconds < 60 ? 'less than a minute left' : `${count(Math.floor(face.seconds / 60), 'minute')} left`;
