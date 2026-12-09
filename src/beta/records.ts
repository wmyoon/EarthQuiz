// Records of play for the closed beta (docs/LEADERBOARD-PLAN.md, "Records of play"): one event per
// finished round and one per error, sent in small batches to EarthQuiz's own /api/events. Only for a
// tester who has joined on the current text; for anyone else every function here returns at once and
// nothing is stored or sent. Never blocks the UI: sending happens later, and failures stay queued.
import type { DeviceClass, ErrorEvent, PlayEvent, RoundEvent, Scope } from '../api/contract';
import { api, isApiError } from '../api/client';
import { saveBeta, savingIsStopped } from '../store/progress';
import { activeBeta } from './state';

declare const __APP_VERSION__: string | undefined;

/** The build: package version and commit, fixed at build time (vite.config.ts). */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' && __APP_VERSION__ ? __APP_VERSION__ : 'dev';

/** Phone, tablet or computer, from the screen's size only (its shorter side) and whether it is touch-first. */
export const deviceClass = (
  width = typeof screen === 'undefined' ? 1280 : screen.width,
  height = typeof screen === 'undefined' ? 800 : screen.height,
  coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches,
): DeviceClass => {
  const short = Math.min(width, height);
  if (short < 600) return 'phone';
  return coarse && short < 1100 ? 'tablet' : 'desktop';
};

// ---- The queue: localStorage, at most QUEUE_CAP events, oldest dropped first ----------------------

export const QUEUE_KEY = 'geofusion-beta-events';
export const QUEUE_CAP = 100;
export const BATCH_SIZE = 20;

/** Adds an event, dropping the oldest beyond `cap`. Pure. */
export const enqueue = (queue: PlayEvent[], event: PlayEvent, cap = QUEUE_CAP): PlayEvent[] => [...queue, event].slice(-cap);

/** The queue after a batch was stored: those events removed (by content), anything added meanwhile kept. Pure. */
export const withoutSent = (queue: PlayEvent[], sent: PlayEvent[]): PlayEvent[] => {
  const left = new Map<string, number>();
  sent.forEach((event) => {
    const key = JSON.stringify(event);
    left.set(key, (left.get(key) ?? 0) + 1);
  });
  return queue.filter((event) => {
    const key = JSON.stringify(event);
    const count = left.get(key) ?? 0;
    if (!count) return true;
    left.set(key, count - 1);
    return false;
  });
};

export const readQueue = (): PlayEvent[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(QUEUE_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? (parsed.filter((e) => e && typeof e === 'object' && (e.kind === 'round' || e.kind === 'error')) as PlayEvent[]) : [];
  } catch {
    return [];
  }
};

const writeQueue = (queue: PlayEvent[]): void => {
  if (savingIsStopped()) return; // left the beta: nothing is kept
  try {
    if (queue.length) localStorage.setItem(QUEUE_KEY, JSON.stringify(queue));
    else localStorage.removeItem(QUEUE_KEY);
  } catch {
    // storage full or unavailable: these events are lost, play carries on
  }
};

let flushing: Promise<void> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

/** Sends what is queued, BATCH_SIZE at a time. Offline or a server error: kept for the next try. */
export const flushEvents = (): Promise<void> => {
  if (flushing) return flushing;
  const beta = activeBeta();
  if (!beta) return Promise.resolve();
  flushing = (async () => {
    for (let guard = 0; guard < QUEUE_CAP / BATCH_SIZE + 1; guard += 1) {
      const batch = readQueue().slice(0, BATCH_SIZE);
      if (!batch.length) return;
      try {
        await api.events(beta.key, { events: batch });
      } catch (error) {
        if (isApiError(error) && error.code === 'bad_request') {
          // The server can't take these (a bug on one side): drop them rather than retry for ever.
          writeQueue(withoutSent(readQueue(), batch));
          continue;
        }
        if (isApiError(error) && (error.code === 'not_joined' || error.code === 'unauthorised')) {
          // The server doesn't know this key (deleted elsewhere): not in the beta any more, nothing more is sent.
          writeQueue([]);
          saveBeta({ declined: true });
          return;
        }
        return; // offline, rate limited, terms outdated or a server error: kept for the next try
      }
      writeQueue(withoutSent(readQueue(), batch));
    }
  })().finally(() => {
    flushing = null;
  });
  return flushing;
};

/** Sends soon, so a few events go in one request. */
const scheduleFlush = (): void => {
  if (flushTimer) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushEvents();
  }, 1500);
};

const record = (event: PlayEvent): void => {
  writeQueue(enqueue(readQueue(), event));
  scheduleFlush();
};

// ---- Rounds -------------------------------------------------------------------------------------

/** When the round on screen began (set when a screen enters its in-round state, see ui/AppShell useInRound). */
let roundStartedAt: number | null = null;
export const noteRoundStart = (now = Date.now()): void => {
  roundStartedAt = now;
};

export type RoundRecord = Pick<RoundEvent, 'mode' | 'scope' | 'score' | 'max' | 'questions'>;

/** One finished round, from any mode. Nothing happens unless the tester has joined (current text). */
export const recordRound = (round: RoundRecord, now = Date.now()): void => {
  if (!activeBeta()) return;
  const seconds = roundStartedAt === null ? 0 : Math.max(0, Math.round((now - roundStartedAt) / 1000));
  record({
    kind: 'round',
    at: new Date(now).toISOString(),
    mode: round.mode,
    scope: round.scope as Scope,
    score: Math.round(round.score),
    max: Math.round(round.max),
    questions: round.questions,
    seconds,
    device: deviceClass(),
    appVersion: APP_VERSION,
  });
};

// ---- Errors -------------------------------------------------------------------------------------

export const ERROR_MESSAGE_MAX = 300;
/** At most this many error reports per page load, so a loop can't flood the queue. */
const ERRORS_PER_LOAD = 10;
const reported = new Set<string>();

/** The error's message only (no stack, no values), trimmed to ERROR_MESSAGE_MAX characters. */
export const errorText = (error: unknown): string => {
  const raw = error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : 'Unknown error';
  return raw.replace(/\s+/g, ' ').trim().slice(0, ERROR_MESSAGE_MAX);
};

/** The route without anything after the screen and scope (no place codes or days). */
export const screenOf = (hash: string): string => `#/${hash.replace(/^#\/?/, '').split('/').filter(Boolean).slice(0, 2).join('/')}`;

export const recordError = (error: unknown): void => {
  if (!activeBeta() || reported.size >= ERRORS_PER_LOAD) return;
  const message = errorText(error);
  if (reported.has(message)) return;
  reported.add(message);
  const event: ErrorEvent = {
    kind: 'error',
    at: new Date().toISOString(),
    message,
    screen: screenOf(window.location.hash),
    device: deviceClass(),
    appVersion: APP_VERSION,
  };
  record(event);
};

let installed = false;
/**
 * Once per page: report uncaught errors, and send what's queued now, whenever the page is shown again and
 * when the connection comes back. Not as the page is hidden or closed: an answer that never arrives would
 * leave the batch queued and it would be sent twice.
 */
export const installRecords = (): void => {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (event) => recordError(event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => recordError(event.reason));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void flushEvents();
  });
  window.addEventListener('online', () => void flushEvents());
  void flushEvents();
};
