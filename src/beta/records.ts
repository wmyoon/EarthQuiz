// Records of play for the closed beta (docs/LEADERBOARD-PLAN.md, "Records of play"): rounds started, how
// far they've got and finished, help pages opened, and errors, sent in small batches to EarthQuiz's own /api/events. Only for a
// tester who has joined on the current text; for anyone else every function here returns at once and
// nothing is stored or sent. Never blocks the UI: sending happens later, and failures stay queued.
import type { DeviceClass, ErrorEvent, HelpPage, PlayEvent, RoundEvent, Scope } from '../api/contract';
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
/** The server takes requests of up to 4 KB (server/http.ts MAX_BODY_BYTES); this leaves some room. */
export const BATCH_BYTES = 3800;
const KINDS: ReadonlyArray<PlayEvent['kind']> = ['round', 'error', 'start', 'progress', 'open'];

/** The events to send next: the oldest, as many as the server takes in one request (always at least one). Pure. */
export const nextBatch = (queue: PlayEvent[]): PlayEvent[] => {
  const batch: PlayEvent[] = [];
  let bytes = JSON.stringify({ events: [] }).length;
  for (const event of queue.slice(0, BATCH_SIZE)) {
    bytes += new TextEncoder().encode(JSON.stringify(event)).length + 1;
    if (batch.length && bytes > BATCH_BYTES) break;
    batch.push(event);
  }
  return batch;
};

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
    return Array.isArray(parsed) ? (parsed.filter((e) => e && typeof e === 'object' && KINDS.includes(e.kind)) as PlayEvent[]) : [];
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

/** Sends what is queued, a batch at a time. Offline or a server error: kept for the next try. */
export const flushEvents = (): Promise<void> => {
  if (flushing) return flushing;
  const beta = activeBeta();
  if (!beta) return Promise.resolve();
  flushing = (async () => {
    for (let guard = 0; guard < QUEUE_CAP; guard += 1) {
      const batch = nextBatch(readQueue());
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
          saveBeta(undefined); // so the welcome comes back: no playing without joining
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

/** Sends soon, so a few events go in one request. Anything sooner than what's planned goes first. */
const SOON_MS = 1500;
let flushAt = 0;
const scheduleFlush = (ms = SOON_MS): void => {
  const at = Date.now() + ms;
  if (flushTimer) {
    if (at >= flushAt) return;
    clearTimeout(flushTimer);
  }
  flushAt = at;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    void flushEvents();
  }, ms);
};

const record = (event: PlayEvent): void => {
  writeQueue(enqueue(readQueue(), event));
  scheduleFlush();
};

// ---- How long a round took: the time it was on screen ---------------------------------------------
//
// From Play to the round's end, counted only while the page is showing: not while EarthQuiz is in the background,
// behind a locked phone or on a sleeping computer, all of which the clock used to count. A round carried on after a
// reload, or taken up again later, adds to what it had: the clock used to start again from nothing. So its running
// total is kept on this device until the round is recorded (for a tester who has joined; nothing more is sent).

export const CLOCK_KEY = 'geofusion-beta-clock';
/** How many rounds' times are remembered; the one untouched longest goes first. */
export const CLOCK_CAP = 20;
/** While a round is showing, its time is added up this often. */
export const CLOCK_TICK_MS = 15_000;
/** The longest a round can be recorded as taking (server/api/events.ts): a day. */
const MAX_SECONDS = 86_400;

/**
 * This page's time with the round on screen. `since`: when its time last began to run, or null while it doesn't (the page
 * is hidden, or the round is off screen: `on` false). `carried`: what the round had before this page took it up.
 */
type Watch = { ms: number; since: number | null; on: boolean; roundId: string | null; carried: number };
let watch: Watch | null = null;
let ticker: ReturnType<typeof setInterval> | null = null;

const showing = (): boolean => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/** Each round's time so far, as [round id, milliseconds], the one touched longest ago first. */
const readClock = (): Array<[string, number]> => {
  try {
    const parsed = JSON.parse(localStorage.getItem(CLOCK_KEY) ?? '[]') as unknown;
    return Array.isArray(parsed) ? parsed.filter((e): e is [string, number] => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'number' && e[1] >= 0) : [];
  } catch {
    return [];
  }
};

const writeClock = (times: Array<[string, number]>): void => {
  if (savingIsStopped()) return; // left the beta: nothing is kept
  try {
    if (times.length) localStorage.setItem(CLOCK_KEY, JSON.stringify(times.slice(-CLOCK_CAP)));
    else localStorage.removeItem(CLOCK_KEY);
  } catch {
    // storage full or unavailable: after a reload the round's time starts again, as it used to
  }
};

const keptTime = (roundId: string): number => readClock().find(([id]) => id === roundId)?.[1] ?? 0;

const dropTime = (roundId: string): void => {
  const times = readClock();
  if (times.some(([id]) => id === roundId)) writeClock(times.filter(([id]) => id !== roundId));
};

/**
 * Adds the time since it was last added up. While a round is showing that happens every 15 seconds, so a longer gap
 * means the page wasn't running (a computer asleep with EarthQuiz on screen, say): at most two ticks of it count.
 */
const addUp = (now: number): void => {
  if (!watch || watch.since === null) return;
  watch.ms += Math.min(Math.max(0, now - watch.since), 2 * CLOCK_TICK_MS);
  watch.since = now;
};

/** The round's time so far goes on the device, for after a reload. Only once it's known which round it is. */
const keepTime = (): void => {
  if (!watch?.roundId || !activeBeta()) return;
  const { roundId } = watch;
  writeClock([...readClock().filter(([id]) => id !== roundId), [roundId, Math.round(watch.carried + watch.ms)]]);
};

/** The tick runs only while a round's time does. */
const tend = (): void => {
  const running = watch !== null && watch.since !== null;
  if (running && ticker === null && typeof document !== 'undefined') {
    ticker = setInterval(() => addUp(Date.now()), CLOCK_TICK_MS);
    (ticker as { unref?: () => void }).unref?.(); // the unit tests run in Node: never what keeps it going
  } else if (!running && ticker !== null) {
    clearInterval(ticker);
    ticker = null;
  }
};

const startWatch = (now: number): Watch => ({ ms: 0, since: showing() ? now : null, on: true, roundId: null, carried: 0 });

/**
 * A round has come on screen (ui/AppShell useInRound), or Play was pressed on the window before it (ui/StartScreen):
 * this page's time with it starts from nothing. Which round it is comes with its first record (recordInRound).
 */
export const noteRoundStart = (now = Date.now()): void => {
  watch = startWatch(now);
  tend();
};

/** The round has left the screen (ui/AppShell useInRound). If it hasn't ended, its time is kept for when it comes back. */
export const noteRoundAway = (now = Date.now()): void => {
  if (!watch?.on) return;
  addUp(now);
  watch.on = false;
  watch.since = null;
  keepTime();
  tend();
};

/** The page has gone out of sight (another tab or app, a locked phone, or the page is closing): the round's time stops. */
export const noteRoundHidden = (now = Date.now()): void => {
  if (!watch || watch.since === null) return;
  addUp(now);
  watch.since = null;
  keepTime();
  tend();
};

/** The page is showing again: a round still on screen carries on. */
export const noteRoundShown = (now = Date.now()): void => {
  if (!watch?.on || watch.since !== null) return;
  watch.since = now;
  tend();
};

/** For the unit tests, which have no timer: what the tick does. */
export const tickRoundClock = (now: number): void => addUp(now);

/** How long the round that has just ended was on screen, in milliseconds. Its time is then forgotten. */
const endRoundTime = (roundId: string | undefined, now: number): number => {
  // Which round the watch is timing isn't always known: a round with no id of its own (practising misses) has no record.
  const mine = watch !== null && (watch.roundId === null || roundId === undefined || watch.roundId === roundId);
  let ms = 0;
  if (watch && mine) {
    addUp(now);
    ms = watch.ms + (watch.roundId === null && roundId ? keptTime(roundId) : watch.carried);
    if (watch.roundId) dropTime(watch.roundId);
    watch = null;
    tend();
  } else if (roundId) {
    ms = keptTime(roundId);
  }
  if (roundId) dropTime(roundId);
  return ms;
};

// ---- Rounds -------------------------------------------------------------------------------------

export type RoundRecord = Pick<RoundEvent, 'mode' | 'scope' | 'score' | 'max' | 'questions' | 'roundId'>;

/** A round on screen (beta/roundRecord.ts): which it is, and how many questions have been answered. */
export type RoundInProgress = Pick<RoundEvent, 'mode' | 'scope' | 'questions'> & { roundId: string; answered: number };

/** A Daily has one attempt, so its round is the Daily itself. */
export const dailyRoundId = (scope: Scope, day: string): string => `daily-${scope}-${day}`;

/** How far each round seen in this page load had got when last recorded; Infinity once it's over. */
const recorded = new Map<string, number>();
/** Progress waits this long, so a quick player's answers go in one request. */
const PROGRESS_MS = 10_000;

/**
 * A round has begun, or got further: its start once per page load, then the number of questions answered
 * (never the answers). A round that is started and never finished is an abandoned one.
 */
export const recordInRound = ({ roundId, mode, scope, questions, answered }: RoundInProgress, now = Date.now()): void => {
  if (!activeBeta()) return;
  const at = new Date(now).toISOString();
  const before = recorded.get(roundId);
  if (before === Infinity) return; // over, and recorded
  // The clock learns which round it is timing, and what that round had before a reload or an earlier visit. (A round
  // that began with nothing to say so, or in the place of another, starts its clock here; the other's time is kept.)
  if (!watch?.on || (watch.roundId !== null && watch.roundId !== roundId)) {
    noteRoundAway(now);
    watch = startWatch(now);
  }
  if (watch.roundId === null) {
    watch.roundId = roundId;
    watch.carried = keptTime(roundId);
  }
  addUp(now);
  if (before === undefined) {
    recorded.set(roundId, 0);
    record({ kind: 'start', at, roundId, mode, scope, questions, device: deviceClass(), appVersion: APP_VERSION });
  }
  if (answered > (before ?? 0)) {
    recorded.set(roundId, answered);
    // Only the newest count matters: it takes the place of one still waiting to go.
    writeQueue(enqueue(readQueue().filter((e) => !(e.kind === 'progress' && e.roundId === roundId)), { kind: 'progress', at, roundId, answered }));
    scheduleFlush(PROGRESS_MS);
  }
  // At its start and at each answer, so that a page that closes with no warning loses a question's time at most.
  keepTime();
  tend();
};

/** One finished round, from any mode. Nothing happens unless the tester has joined (current text). */
export const recordRound = (round: RoundRecord, now = Date.now()): void => {
  if (!activeBeta()) return;
  if (round.roundId) recorded.set(round.roundId, Infinity);
  const seconds = Math.min(MAX_SECONDS, Math.round(endRoundTime(round.roundId, now) / 1000));
  record({
    kind: 'round',
    at: new Date(now).toISOString(),
    ...(round.roundId ? { roundId: round.roundId } : {}),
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

// ---- Help pages and the data policy ---------------------------------------------------------------

/** A help panel, or the data policy, was opened (joined testers only). */
export const recordOpen = (what: HelpPage, screen = screenOf(window.location.hash), beforeJoining = false, now = Date.now()): void => {
  if (!activeBeta()) return;
  record({
    kind: 'open',
    at: new Date(now).toISOString(),
    what,
    screen,
    ...(beforeJoining ? { beforeJoining: true as const } : {}),
    device: deviceClass(),
    appVersion: APP_VERSION,
  });
};

let installed = false;
/**
 * Once per page: report uncaught errors, and send what's queued now, whenever the page is shown again and
 * when the connection comes back. Not as the page is hidden or closed: an answer that never arrives would
 * leave the batch queued and it would be sent twice. A round's clock stops while the page is out of sight.
 */
export const installRecords = (): void => {
  if (installed) return;
  installed = true;
  window.addEventListener('error', (event) => recordError(event.error ?? event.message));
  window.addEventListener('unhandledrejection', (event) => recordError(event.reason));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') return noteRoundHidden();
    noteRoundShown();
    void flushEvents();
  });
  // A page that is closing, or put aside whole by the browser to come back to, doesn't always say it's hidden first.
  window.addEventListener('pagehide', () => noteRoundHidden());
  window.addEventListener('pageshow', () => {
    if (showing()) noteRoundShown();
  });
  window.addEventListener('online', () => void flushEvents());
  void flushEvents();
};
