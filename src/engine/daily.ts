// The Daily Challenge: one puzzle per scope per UTC day (decision D2), the same on every device.
import { DAY_MS } from '../lib/days';
import { mulberry32 } from '../lib/random';
import { GeoScope, GeoUnitRecord, QuizDimension } from '../types';
import { buildRoundQuestions, RoundQuestion, shuffled } from './picker';
import { questionOrderForScope } from './questions';

export const DAILY_ROUNDS = 5;
/** Daily #1. Change only before launch: every later number is counted from here. */
export const DAILY_EPOCH = '2026-12-01';


/** The UTC calendar day, YYYY-MM-DD. The daily rolls over at 00:00 UTC everywhere. */
export const utcDay = (date = new Date()): string => date.toISOString().slice(0, 10);

const dayMs = (day: string): number => {
  const [y, m, d] = day.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
};

/** "World #12": days since the epoch, counting the epoch as #1. */
export const dailyNumber = (day: string): number => Math.round((dayMs(day) - dayMs(DAILY_EPOCH)) / DAY_MS) + 1;

export const msUntilNextDaily = (now = new Date()): number => dayMs(utcDay(now)) + DAY_MS - now.getTime();

/** Time left as H:MM:SS ("4:05:09"), rounded down to the second; never negative. */
export const formatCountdown = (ms: number): string => {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

/** FNV-1a, 32-bit: a stable string hash that gives the same seed in every JS engine. */
export const hashString = (value: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
};

export const dailySeed = (scope: GeoScope, day: string): number => hashString(`geofusion:daily:${scope}:${day}`);

/**
 * Five questions for (scope, day). Deterministic: no player history, no "avoid last round", and units
 * sorted by id first (the registry's name order uses localeCompare, which can differ between devices).
 * China has six question types; the seed picks which five appear.
 */
export const buildDailyQuestions = (scope: GeoScope, units: GeoUnitRecord[], day: string): RoundQuestion[] => {
  const seed = dailySeed(scope, day);
  const stable = [...units].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const allTypes = questionOrderForScope(scope, stable);
  const types: QuizDimension[] =
    allTypes.length > DAILY_ROUNDS
      ? allTypes.filter((type) => shuffled(allTypes, mulberry32(seed ^ 0x5bd1e995)).slice(0, DAILY_ROUNDS).includes(type))
      : allTypes;
  return buildRoundQuestions(scope, stable, types, seed, new Set(), {});
};
