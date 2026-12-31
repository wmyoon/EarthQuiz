import { isDayText as isDay, shiftDay, utcDayOf } from '../lib/days';
import type { Measure } from '../lib/measure';
import { GeoScope, ProgressState, QuestionResult, QuizDimension } from '../types';
import { mergeForward, SavedRound } from './round';
import { applyRoundToCards, StoredCard } from '../engine/srs';
import { applyRoundToPassport, Passport, sanitizePassport } from '../engine/passport';
import { answersXp, convertOldXp, coveredDays, currentDayStreak, dailyXp, DayStreak, levelFromXp, LevelInfo, practiceXp, replayStreak, xpForScore } from '../engine/levels';
import { ANSWER_TEXT_MAX, type DailyAnswer, type DailyPostResponse, type Moved, type NameKind } from '../api/contract';

const LEGACY_STORAGE_KEY = 'geo-fusion-progress-v1';
const storageKey = (scope: GeoScope): string => `geo-fusion-progress-v2-${scope}`;

const emptyDimension = (): { attempts: number; totalScore: number; bestScore: number } => ({
  attempts: 0,
  totalScore: 0,
  bestScore: 0,
});

export const createEmptyProgress = (): ProgressState => ({
  roundsPlayed: 0,
  totalQuestions: 0,
  bestRoundScore: 0,
  dimensions: {
    outline: emptyDimension(),
    location: emptyDimension(),
    capital: emptyDimension(),
    population: emptyDimension(),
    area: emptyDimension(),
    chineseName: emptyDimension(),
  },
  units: {},
  streakDays: 0,
  lastPlayedDay: null,
});

export const localDay = (date = new Date()): string =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

const dayBefore = (day: string): string => {
  const [y, m, d] = day.split('-').map(Number);
  return localDay(new Date(y, m - 1, d - 1));
};

const DIMENSIONS: QuizDimension[] = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
const isDimension = (value: string): value is QuizDimension => (DIMENSIONS as string[]).includes(value);
const SCOPES: GeoScope[] = ['world', 'china'];

// --- geofusion-v3: one versioned record for both scopes ------------------------------------------
//
// v1 (one record, both scopes mixed) and v2 (one record per scope) stored scores on a 0–100 scale.
// v3 stores them on the 5,000-point scale, so migrated numbers are multiplied by 50. The old keys are
// left in place as a backup; v3 wins whenever it exists.

export const STORE_KEY = 'geofusion-v3';
export const STORE_VERSION = 3;
const LEGACY_SCALE = 50;

/** The games and screens that answer or pick on a map; each keeps its own globe / flat map choice. */
export type MapGame = 'classic' | 'daily' | 'pinpoint' | 'review' | 'learn';
export const MAP_GAMES: MapGame[] = ['classic', 'daily', 'pinpoint', 'review', 'learn'];
export type MapChoice = 'auto' | 'flat';

/** Device preferences. Optional fields, so adding one never needs a migration. */
export type Settings = {
  /**
   * Per game (WM, 9 Dec 2026: a choice in one game never changes another, and stays for that game):
   * 'flat' always uses the 2D map; 'auto' uses the globe where the device can run it.
   */
  surfaces?: Partial<Record<MapGame, MapChoice>>;
  /** Before 9 Dec 2026: one choice for every game. Read once into `surfaces` (each game keeps it). */
  surface?: MapChoice;
  /** Sound effects; on unless turned off. */
  sound?: 'on' | 'off';
  /** Kilometres or miles on screen; metric unless changed (WM, 16 Dec 2026). Nothing is scored or kept in miles. */
  measure?: Measure;
  /** How to play the Daily has been read on this device (it comes up before the first one only). */
  dailyHelp?: 'seen';
  /**
   * Games whose start screen is skipped from Play ("Skip this screen next time", WM, 13 Dec 2026). Per game:
   * ticking it in one never hides another's. Never the Daily: a mis-tap there would spend the day's one go. Learn's
   * window is kept here too (WM, 26 Dec 2026).
   */
  skipStart?: Partial<Record<IntroScreen, boolean>>;
  // Each game's difficulty, by its code, as chosen on Games or in the game's window: read and set through
  // store/difficulty.ts, which says what a game is at when nothing is kept. Each map keeps its own (WM, 28 Dec 2026).
  /** Pinpoint's on each map. (China hasn't got the last one; the World's `medium` is no longer Pinpoint's: tierIn.) */
  pinTier?: Partial<Record<GeoScope, 'easy' | 'medium' | 'hard' | 'borderless'>>;
  /**
   * Pinpoint's region on each map, by its id (WM, 30 Dec 2026): kept as the difficulty is, and read through
   * store/difficulty.ts, which says what it is when none is kept or the one kept can't be played.
   */
  pinRegion?: Partial<Record<GeoScope, string>>;
  /** Quick Pick's (the World). */
  nameLevel?: 'untimed' | 'easy' | 'medium';
  /** Characters' (China). */
  charLevel?: 'easy' | 'advanced';
  /** Silhouette's on each map. */
  outlineLevels?: Partial<Record<GeoScope, 'upright' | 'rotated'>>;
  /** Silhouette's while both maps shared one (until 28 Dec 2026): a map with none of its own yet starts from it. */
  outlineLevel?: 'upright' | 'rotated';
  /** Capital Flight's on each map. (China has no easy one.) */
  flightLevel?: Partial<Record<GeoScope, 'easy' | 'medium' | 'hard'>>;
  /** Learn's Map / Tables switch and its choice of table as last left, so the Learn tab reopens there. */
  learnView?: 'map' | 'tables';
  learnTable?: 'capitals' | 'ranks';
  /** Learn's Capitals switch: a dot on every capital (WM, 21 Dec 2026). The chosen place's capital shows either way. */
  learnCapitals?: boolean;
};

/** The games with a start screen that can be skipped. */
export type StartGame = 'classic' | 'pinpoint' | 'review' | 'choice' | 'bigger' | 'silhouette' | 'flight' | 'characters';
export const START_GAMES: StartGame[] = ['classic', 'pinpoint', 'review', 'choice', 'bigger', 'silhouette', 'flight', 'characters'];
/**
 * Every screen with a window that says how to use it: the games', and Learn's (WM, 26 Dec 2026). Learn is not a game
 * and is not in START_GAMES, so what the beta records about the games' windows (beta/visitRecord.ts) never names it.
 */
export type IntroScreen = StartGame | 'learn';
export const INTRO_SCREENS: IntroScreen[] = [...START_GAMES, 'learn'];

/** A finished Daily Challenge: its scores, for the summary and the share card, and the answers behind them. */
export type DailyRecord = {
  scope: GeoScope;
  day: string;
  number: number;
  dimensions: QuizDimension[];
  unitIds: string[];
  scores: number[];
  max: number;
  completedAt: string;
  /** Per-question feedback for the summary (guess, answer, score); stays on this device. */
  results?: QuestionResult[];
  /** Beta: each answer as given, for the player's leagues (the server re-scores them). */
  answers?: DailyAnswer[];
  /** Beta: the server's start id for this Daily (null or absent: none; the post counts all the same). */
  startId?: string;
  /** Beta: what the server answered when it was sent. */
  post?: DailyPostResponse;
  /** Beta: it was due to a league and couldn't be sent, so far (beta/send.ts). */
  unsent?: true;
  /** Beta: the registry's data version this Daily was played with, sent with it (COR-5). */
  dataVersion?: string;
};

/**
 * The beta. Absent: not joined, so nothing can be played (Root shows the welcome).
 * Joined: the device key (a secret, sent only to EarthQuiz's own /api), the public player id and name,
 * and which version of the beta text was accepted, and when. Kept here so Export/Import carries it.
 */
export type BetaState = {
  key?: string;
  playerId?: string;
  name?: string;
  nameKind?: NameKind;
  termsVersion?: number;
  acceptedAt?: string;
  /**
   * Joined from a link (possible until 10 Dec 2026) with a made-up name it couldn't ask about: the name step comes
   * first in Results, Settings, Boards and Post my score.
   */
  nameUnchosen?: true;
  /** In a league, when the server last said: only for what a result says with no connection (beta/send.ts). */
  inLeague?: true;
  /**
   * The key of the account this device had before Settings' Import moved it to a file's account, while that account's
   * leagues are still to be joined or it is still to be deleted (beta/membership.ts, finishSwitch). Never in an exported
   * file, and never taken from one: a file can't name an account to delete.
   */
  leftBehind?: string;
  /**
   * One copy plays (beta/moved.ts): the count of the account's moves that this copy holds, sent with every call made
   * with its key. Absent: 0. Never in an exported file: the copy that imports one is given a count of its own.
   */
  moves?: number;
  /**
   * The server has said the account is now played in another copy: when it moved, and whether into an app on a Home
   * Screen. Root then shows where to play, and nothing else, until this copy takes the account back. Never in a file.
   */
  moved?: Moved;
  /**
   * This copy has exported its progress, so the account can move to whichever copy imports the file: it asks the server
   * each time it opens (beta/accountCheck.ts). Never in a file.
   */
  exported?: true;
};

// One streak for the player (not per scope), counted in UTC days like the Daily, with freezes.
export type { DayStreak } from '../engine/levels';
export { currentDayStreak, extendStreak } from '../engine/levels';

export type ProgressStore = {
  version: typeof STORE_VERSION;
  savedAt: string;
  scopes: Record<GeoScope, ProgressState>;
  settings?: Settings;
  dailies?: Record<string, DailyRecord>;
  streak?: DayStreak;
  /** Best round total per setup, e.g. "pinpoint:world:easy:africa". */
  bests?: Record<string, number>;
  /** Experience points, all modes and scopes together (rules in engine/levels.ts). */
  xp?: number;
  /** 2 once `xp` is on the scoring-review 5.6 curve (older XP is converted once, keeping the level). */
  xpCurve?: 2;
  /** Practice XP earned today before the daily soft cap, per UTC day (engine/levels.ts practiceXp). */
  practiceToday?: { day: string; earned: number };
  /**
   * Dailies started but not finished, per "scope:day". Kept in localStorage (all tabs, survives closing
   * the tab) from the first question on, so a Daily can only ever be resumed, never restarted (Gate 1, F2).
   */
  dailyProgress?: Record<string, SavedRound>;
  /** The streak carried over from before Dailies existed: the replay below starts from it. */
  streakBase?: DayStreak;
  /** UTC days that counted for the streak; the streak is replayed from these in date order. */
  streakDays?: string[];
  /** FSRS cards, one per "scope:unitId:dimension" (see engine/srs.ts). */
  srs?: Record<string, StoredCard>;
  /** Stamps and recent answers per "scope:unitId" (see engine/passport.ts). */
  passport?: Passport;
  /** Finished rounds, newest last, for the Results page (WM, 7 Dec 2026). Kept on this device only. */
  history?: HistoryEntry[];
  /** The beta: joined, or (absent) not. */
  beta?: BetaState;
};

export const PLAY_MODES = ['classic', 'daily', 'pinpoint', 'review', 'silhouette', 'bigger', 'characters', 'choice', 'flight'] as const;
export type PlayMode = (typeof PLAY_MODES)[number];

/**
 * One finished round. `score` is the round's points; `max` when the round has one; `note` a short extra ("7 in a row").
 * `marks` and `outOf`: the round in marks, on every round finished since the games went over to them. A row without
 * them was played in points and is shown in points: nothing old is converted (WM, 22 Dec 2026).
 * `level`: Pinpoint's difficulty, by its code, on rounds finished since its difficulties were named Easy, Normal and
 * Hard (28 Dec 2026); the list names it from this, and `note` is then the round's region alone. An older round has the
 * name of its day in `note`, which the list reads as today's (historyNote, engine/results.ts).
 */
export type HistoryEntry = {
  at: string;
  scope: GeoScope;
  mode: PlayMode;
  score: number;
  max?: number;
  marks?: number;
  outOf?: number;
  xp: number;
  note?: string;
  level?: string;
};
export type HistoryLog = Omit<HistoryEntry, 'at' | 'xp'>;

/** The most rounds kept; older ones drop off (their XP and stats stay). */
export const HISTORY_LIMIT = 300;

const isMode = (value: unknown): value is PlayMode => (PLAY_MODES as readonly unknown[]).includes(value);

export const sanitizeHistory = (input: unknown): HistoryEntry[] | undefined => {
  if (!Array.isArray(input)) return undefined;
  const out: HistoryEntry[] = [];
  for (const raw of input as Array<Partial<HistoryEntry> | null>) {
    if (!raw || typeof raw !== 'object' || !isScope(raw.scope) || !isMode(raw.mode)) continue;
    if (typeof raw.at !== 'string' || Number.isNaN(Date.parse(raw.at))) continue;
    const entry: HistoryEntry = {
      at: raw.at,
      scope: raw.scope,
      mode: raw.mode,
      score: Math.max(0, Number(raw.score) || 0),
      xp: Math.max(0, Math.floor(Number(raw.xp) || 0)),
    };
    if (Number(raw.max) > 0) entry.max = Number(raw.max);
    if (Number(raw.outOf) > 0) {
      entry.outOf = Math.floor(Number(raw.outOf));
      entry.marks = Math.min(entry.outOf, Math.max(0, Math.floor(Number(raw.marks) || 0)));
    }
    if (typeof raw.note === 'string' && raw.note) entry.note = raw.note.slice(0, 60);
    if (typeof raw.level === 'string' && /^[a-z]{1,20}$/.test(raw.level)) entry.level = raw.level;
    out.push(entry);
  }
  return out.slice(-HISTORY_LIMIT);
};

const isScope = (value: unknown): value is GeoScope => value === 'world' || value === 'china';

const sanitizeDailies = (input: unknown): Record<string, DailyRecord> => {
  const out: Record<string, DailyRecord> = {};
  if (!input || typeof input !== 'object') return out;
  for (const value of Object.values(input as Record<string, Partial<DailyRecord>>)) {
    if (!value || !isScope(value.scope) || !isDay(value.day) || !Array.isArray(value.scores)) continue;
    const scores = value.scores.map((n) => Math.max(0, Number(n) || 0));
    out[`${value.scope}:${value.day}`] = {
      scope: value.scope,
      day: value.day,
      number: Number(value.number) || 0,
      dimensions: (Array.isArray(value.dimensions) ? value.dimensions : []).filter((d): d is QuizDimension => isDimension(String(d))),
      unitIds: (Array.isArray(value.unitIds) ? value.unitIds : []).map(String),
      scores,
      max: Number(value.max) || scores.length * 5000,
      completedAt: typeof value.completedAt === 'string' ? value.completedAt : new Date(0).toISOString(),
      results: Array.isArray(value.results)
        ? value.results
            .filter((r): r is QuestionResult => Boolean(r) && typeof r === 'object' && isDimension(String((r as QuestionResult).dimension)))
            .map((r) => ({
              dimension: r.dimension,
              rawScore: Number(r.rawScore) || 0,
              finalScore: Number(r.finalScore) || 0,
              hintUsed: Boolean(r.hintUsed),
              isCorrect: Boolean(r.isCorrect),
              guessLabel: String(r.guessLabel ?? ''),
              answerLabel: String(r.answerLabel ?? ''),
              feedback: String(r.feedback ?? ''),
              detail: r.detail === undefined ? undefined : String(r.detail),
            }))
        : undefined,
      ...dailyExtras(value),
    };
  }
  return out;
};

const DAILY_DIMENSIONS = new Set<string>(['outline', 'location', 'capital', 'population', 'area', 'chineseName']);

/** One raw Daily answer from untrusted JSON, or null. */
export const sanitizeDailyAnswer = (input: unknown): DailyAnswer | null => {
  const raw = input as Partial<DailyAnswer> | null;
  if (!raw || typeof raw !== 'object' || !DAILY_DIMENSIONS.has(String(raw.dimension))) return null;
  const given = (raw.input && typeof raw.input === 'object' ? raw.input : {}) as DailyAnswer['input'];
  const answer: DailyAnswer['input'] = {};
  if (typeof given.text === 'string') answer.text = given.text.slice(0, ANSWER_TEXT_MAX);
  if (typeof given.number === 'number' && Number.isFinite(given.number)) answer.number = given.number;
  if (Array.isArray(given.point) && given.point.length === 2 && given.point.every((n) => typeof n === 'number' && Number.isFinite(n))) {
    answer.point = [given.point[0], given.point[1]];
  }
  if (typeof given.pickedId === 'string') answer.pickedId = given.pickedId.slice(0, 40);
  return {
    dimension: raw.dimension as QuizDimension,
    input: answer,
    hintUsed: Boolean(raw.hintUsed),
    seconds: Math.max(0, Math.round((Number(raw.seconds) || 0) * 10) / 10),
  };
};

const sanitizePost = (input: unknown): DailyPostResponse | undefined => {
  const raw = input as Partial<DailyPostResponse> | null;
  if (!raw || typeof raw !== 'object' || !Number.isFinite(Number(raw.score))) return undefined;
  const nullableNumber = (value: unknown): number | null => (value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value));
  return {
    score: Number(raw.score),
    max: Number(raw.max) || 0,
    perQuestion: Array.isArray(raw.perQuestion) ? raw.perQuestion.map((n) => Number(n) || 0) : [],
    rank: nullableNumber(raw.rank),
    of: Number(raw.of) || 0,
    beatPercent: nullableNumber(raw.beatPercent),
  };
};

/** The beta's fields of a Daily record (answers as given, start id, the server's answer to a post). */
const dailyExtras = (value: Partial<DailyRecord>): Pick<DailyRecord, 'answers' | 'startId' | 'post' | 'unsent' | 'dataVersion'> => {
  const out: Pick<DailyRecord, 'answers' | 'startId' | 'post' | 'unsent' | 'dataVersion'> = {};
  if (typeof value.dataVersion === 'string' && /^[0-9a-f]{1,64}$/.test(value.dataVersion)) out.dataVersion = value.dataVersion;
  if (Array.isArray(value.answers)) out.answers = value.answers.map(sanitizeDailyAnswer).filter((a): a is DailyAnswer => a !== null);
  if (typeof value.startId === 'string' && value.startId) out.startId = value.startId.slice(0, 100);
  const post = sanitizePost(value.post);
  if (post) out.post = post;
  if (value.unsent === true) out.unsent = true;
  return out;
};

/** The beta state from untrusted JSON (a stored store or an imported file); undefined when absent or empty. */
export const sanitizeBeta = (input: unknown): BetaState | undefined => {
  const raw = input as Partial<BetaState> | null;
  if (!raw || typeof raw !== 'object') return undefined;
  if (typeof raw.key === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw.key) && typeof raw.playerId === 'string' && raw.playerId) {
    const beta: BetaState = {
      key: raw.key,
      playerId: raw.playerId.slice(0, 40),
      name: typeof raw.name === 'string' ? raw.name.slice(0, 40) : '',
      nameKind: raw.nameKind === 'own' ? 'own' : 'madeup',
      termsVersion: Math.max(0, Math.floor(Number(raw.termsVersion) || 0)),
      acceptedAt: typeof raw.acceptedAt === 'string' ? raw.acceptedAt : new Date(0).toISOString(),
    };
    if (raw.nameUnchosen === true) beta.nameUnchosen = true;
    if (raw.inLeague === true) beta.inLeague = true;
    if (typeof raw.leftBehind === 'string' && /^[A-Za-z0-9_-]{43}$/.test(raw.leftBehind) && raw.leftBehind !== raw.key) beta.leftBehind = raw.leftBehind;
    if (Number.isInteger(raw.moves) && (raw.moves as number) > 0) beta.moves = raw.moves;
    if (raw.moved && typeof raw.moved === 'object' && typeof raw.moved.at === 'string' && typeof raw.moved.home === 'boolean') {
      beta.moved = { at: raw.moved.at.slice(0, 40), home: raw.moved.home };
    }
    if (raw.exported === true) beta.exported = true;
    return beta;
  }
  return undefined; // not joined, or a "declined" from before 10 Dec 2026, which let people play without joining
};

const sanitizeStreak = (input: unknown): DayStreak | undefined => {
  const raw = input as Partial<DayStreak> | null;
  if (!raw || typeof raw !== 'object') return undefined;
  return {
    days: Math.max(0, Math.floor(Number(raw.days) || 0)),
    lastDay: isDay(raw.lastDay) ? raw.lastDay : null,
    freezes: Math.min(2, Math.max(0, Math.floor(Number(raw.freezes) || 0))),
  };
};


/**
 * v1/v2 counted any round on a local calendar day. Carry an unbroken streak over once (best of the two
 * scopes), so nobody loses their streak to the rule change; from then on it follows the Daily.
 */
export const legacyStreak = (scopes: Record<GeoScope, ProgressState>, today: string): DayStreak => {
  const alive = Object.values(scopes).filter((p) => p.lastPlayedDay === today || p.lastPlayedDay === shiftDay(today, -1));
  const best = alive.sort((a, b) => b.streakDays - a.streakDays)[0];
  return best ? { days: best.streakDays, lastDay: best.lastPlayedDay, freezes: 0 } : { days: 0, lastDay: null, freezes: 0 };
};

const sanitizeSettings = (input: unknown): Settings => {
  const raw = (input && typeof input === 'object' ? input : {}) as Settings;
  const out: Settings = {};
  const surfaces: Partial<Record<MapGame, MapChoice>> = {};
  const legacy = raw.surface === 'flat' || raw.surface === 'auto' ? raw.surface : undefined;
  for (const game of MAP_GAMES) {
    const value = raw.surfaces?.[game] ?? legacy;
    if (value === 'flat' || value === 'auto') surfaces[game] = value;
  }
  if (Object.keys(surfaces).length) out.surfaces = surfaces;
  if (raw.sound === 'on' || raw.sound === 'off') out.sound = raw.sound;
  if (raw.measure === 'metric' || raw.measure === 'imperial') out.measure = raw.measure;
  if (raw.dailyHelp === 'seen') out.dailyHelp = 'seen';
  const skipStart: Partial<Record<IntroScreen, boolean>> = {};
  for (const game of INTRO_SCREENS) {
    const value = raw.skipStart?.[game];
    if (typeof value === 'boolean') skipStart[game] = value;
  }
  if (Object.keys(skipStart).length) out.skipStart = skipStart;
  const pinTier: Settings['pinTier'] = {};
  for (const scope of ['world', 'china'] as const) {
    const value = raw.pinTier?.[scope];
    if (value === 'easy' || value === 'medium' || value === 'hard' || value === 'borderless') pinTier[scope] = value;
  }
  if (Object.keys(pinTier).length) out.pinTier = pinTier;
  // A region's id, by its shape: whether the map has it, and at this difficulty, is asked where it is read.
  const pinRegion: Settings['pinRegion'] = {};
  for (const scope of ['world', 'china'] as const) {
    const value = raw.pinRegion?.[scope];
    if (typeof value === 'string' && /^[a-z]+(-[a-z]+)*$/.test(value) && value.length <= 40) pinRegion[scope] = value;
  }
  if (Object.keys(pinRegion).length) out.pinRegion = pinRegion;
  if (raw.nameLevel === 'untimed' || raw.nameLevel === 'easy' || raw.nameLevel === 'medium') out.nameLevel = raw.nameLevel;
  if (raw.charLevel === 'easy' || raw.charLevel === 'advanced') out.charLevel = raw.charLevel;
  if (raw.outlineLevel === 'upright' || raw.outlineLevel === 'rotated') out.outlineLevel = raw.outlineLevel;
  const outlineLevels: Settings['outlineLevels'] = {};
  for (const scope of ['world', 'china'] as const) {
    const value = raw.outlineLevels?.[scope];
    if (value === 'upright' || value === 'rotated') outlineLevels[scope] = value;
  }
  if (Object.keys(outlineLevels).length) out.outlineLevels = outlineLevels;
  const flightLevel: Settings['flightLevel'] = {};
  for (const scope of ['world', 'china'] as const) {
    const value = raw.flightLevel?.[scope];
    if (value === 'easy' || value === 'medium' || value === 'hard') flightLevel[scope] = value;
  }
  if (Object.keys(flightLevel).length) out.flightLevel = flightLevel;
  if (raw.learnView === 'map' || raw.learnView === 'tables') out.learnView = raw.learnView;
  if (raw.learnTable === 'capitals' || raw.learnTable === 'ranks') out.learnTable = raw.learnTable;
  if (typeof raw.learnCapitals === 'boolean') out.learnCapitals = raw.learnCapitals;
  return out;
};

const num = (value: unknown, scale = 1): number => (Number(value) || 0) * scale;

/** Rebuilds a progress record from untrusted JSON, keeping only known fields and finite numbers. */
export const sanitizeProgress = (input: unknown, scale = 1, options: { worldUnitsOnly?: boolean; dropChineseName?: boolean } = {}): ProgressState => {
  const parsed = (input && typeof input === 'object' ? input : {}) as Partial<ProgressState>;
  const progress = createEmptyProgress();
  progress.roundsPlayed = num(parsed.roundsPlayed);
  progress.totalQuestions = num(parsed.totalQuestions);
  progress.bestRoundScore = num(parsed.bestRoundScore, scale);
  progress.streakDays = num(parsed.streakDays);
  progress.lastPlayedDay = typeof parsed.lastPlayedDay === 'string' ? parsed.lastPlayedDay : null;

  for (const [key, value] of Object.entries(parsed.dimensions ?? {})) {
    if (!isDimension(key) || (options.dropChineseName && key === 'chineseName') || !value || typeof value !== 'object') {
      continue;
    }
    progress.dimensions[key] = {
      attempts: num(value.attempts),
      totalScore: num(value.totalScore, scale),
      bestScore: num(value.bestScore, scale),
    };
  }

  const units = parsed.units && typeof parsed.units === 'object' && !Array.isArray(parsed.units) ? parsed.units : {};
  for (const [key, value] of Object.entries(units)) {
    if (!value || typeof value !== 'object' || (options.worldUnitsOnly && !key.startsWith('world:'))) {
      continue;
    }
    progress.units[key] = {
      rounds: num(value.rounds),
      totalScore: num(value.totalScore, scale),
      bestScore: num(value.bestScore, scale),
      lastScore: num(value.lastScore, scale),
      lastPlayedAt: typeof value.lastPlayedAt === 'string' ? value.lastPlayedAt : new Date(0).toISOString(),
    };
  }
  return progress;
};

const readJson = (key: string): unknown => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
};

/** Builds a v3 store from whatever v1/v2 records exist (pure apart from the reader). */
export const migrateLegacy = (read: (key: string) => unknown): ProgressStore => {
  const scopes = {} as Record<GeoScope, ProgressState>;
  for (const scope of SCOPES) {
    const own = read(storageKey(scope));
    if (own) {
      scopes[scope] = sanitizeProgress(own, LEGACY_SCALE);
      continue;
    }
    // v1 mixed both scopes into one record; it is carried over once as World progress.
    const legacy = scope === 'world' ? read(LEGACY_STORAGE_KEY) : null;
    scopes[scope] = legacy
      ? sanitizeProgress(legacy, LEGACY_SCALE, { worldUnitsOnly: true, dropChineseName: true })
      : createEmptyProgress();
  }
  return { version: STORE_VERSION, savedAt: new Date().toISOString(), scopes };
};

// Imported files are checked field by field (audit S-01, 13 Dec 2026): a damaged or hand-made file could
// otherwise put NaN into a card's schedule or a Daily that can't be resumed.
const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;
const isTime = (value: unknown): boolean => typeof value === 'string' && !Number.isNaN(Date.parse(value));

/** A spaced-repetition card, its numbers finite; counts missing from an older card start at 0. */
export const sanitizeCard = (input: unknown): StoredCard | null => {
  const card = input as Partial<StoredCard> | null;
  if (!card || typeof card !== 'object' || !isTime(card.due) || !isCount(card.stability) || !isCount(card.difficulty)) return null;
  if (!Number.isInteger(card.state) || (card.state as number) < 0 || (card.state as number) > 3) return null;
  const count = (value: unknown): number => (isCount(value) ? Math.floor(value) : 0);
  return {
    due: card.due as string,
    stability: card.stability,
    difficulty: card.difficulty,
    scheduled_days: count(card.scheduled_days),
    reps: count(card.reps),
    lapses: count(card.lapses),
    learning_steps: count(card.learning_steps),
    state: card.state as number,
    ...(isTime(card.last_review) ? { last_review: card.last_review } : {}),
  };
};

const isResult = (input: unknown): input is QuestionResult => {
  const r = input as Partial<QuestionResult> | null;
  return (
    !!r &&
    typeof r === 'object' &&
    typeof r.dimension === 'string' &&
    isCount(r.rawScore) &&
    isCount(r.finalScore) &&
    typeof r.isCorrect === 'boolean' &&
    typeof r.guessLabel === 'string' &&
    typeof r.answerLabel === 'string'
  );
};

/** A Daily under way: its questions, a whole-number place in them, and well-formed answers so far. */
export const sanitizeSavedDaily = (input: unknown): SavedRound | null => {
  const round = input as Partial<SavedRound> | null;
  if (!round || typeof round !== 'object' || (round.scope !== 'world' && round.scope !== 'china')) return null;
  const { questions, results, index } = round;
  if (!Array.isArray(questions) || !questions.length || !questions.every((q) => q && typeof q.dimension === 'string' && typeof q.unitId === 'string')) return null;
  // Up to the length: a resume clamps it to the last question.
  if (!Number.isInteger(index) || (index as number) < 0 || (index as number) > questions.length) return null;
  if (!Array.isArray(results) || results.length > questions.length || !results.every(isResult)) return null;
  if (round.submitted != null && !isResult(round.submitted)) return null;
  return round as SavedRound;
};

const parseStore = (input: unknown): ProgressStore | null => {
  const raw = input as Partial<ProgressStore> | null;
  if (!raw || typeof raw !== 'object' || raw.version !== STORE_VERSION || !raw.scopes || typeof raw.scopes !== 'object') {
    return null;
  }
  return {
    version: STORE_VERSION,
    savedAt: typeof raw.savedAt === 'string' ? raw.savedAt : new Date().toISOString(),
    scopes: { world: sanitizeProgress(raw.scopes.world), china: sanitizeProgress(raw.scopes.china) },
    settings: sanitizeSettings(raw.settings),
    dailies: sanitizeDailies(raw.dailies),
    streak: sanitizeStreak(raw.streak),
    bests: Object.fromEntries(
      Object.entries(raw.bests && typeof raw.bests === 'object' ? raw.bests : {})
        .map(([key, value]) => [key, Number(value)] as const)
        .filter(([, value]) => Number.isFinite(value) && value >= 0),
    ),
    xp: Number.isFinite(Number(raw.xp)) && Number(raw.xp) >= 0 ? Math.floor(Number(raw.xp)) : undefined,
    ...(raw.xpCurve === 2 ? { xpCurve: 2 as const } : {}),
    ...(raw.practiceToday && typeof raw.practiceToday === 'object' && isDay(raw.practiceToday.day) && Number(raw.practiceToday.earned) >= 0
      ? { practiceToday: { day: raw.practiceToday.day, earned: Math.floor(Number(raw.practiceToday.earned)) } }
      : {}),
    streakBase: sanitizeStreak(raw.streakBase),
    srs: Object.fromEntries(
      Object.entries(raw.srs && typeof raw.srs === 'object' ? raw.srs : {})
        .filter(([key]) => /^(world|china):[^:]+:[a-zA-Z]+$/.test(key))
        .map(([key, card]) => [key, sanitizeCard(card)] as const)
        .filter((entry): entry is readonly [string, StoredCard] => entry[1] !== null),
    ),
    streakDays: Array.isArray(raw.streakDays) ? raw.streakDays.filter(isDay) : undefined,
    passport: sanitizePassport(raw.passport),
    history: sanitizeHistory(raw.history),
    beta: sanitizeBeta(raw.beta),
    dailyProgress: Object.fromEntries(
      Object.entries(raw.dailyProgress && typeof raw.dailyProgress === 'object' ? raw.dailyProgress : {})
        .map(([key, round]) => [key, sanitizeSavedDaily(round)] as const)
        .filter((entry): entry is readonly [string, SavedRound] => entry[1] !== null),
    ),
  };
};

// --- Saving, and noticing when it fails ------------------------------------------------------------

let saveFailed = false;
const saveFailureListeners = new Set<() => void>();

/** True once a save has failed in this page's lifetime (private browsing, storage full). */
export const hasSaveFailed = (): boolean => saveFailed;

let newerStore = false;
/** True once this page has found a record saved by a newer version of EarthQuiz (COR-1): reload to carry on. */
export const hasNewerStore = (): boolean => newerStore;

/** Called the first time a save fails, or a newer version's record is found; returns an unsubscribe. */
export const onSaveFailure = (listener: () => void): (() => void) => {
  saveFailureListeners.add(listener);
  return () => saveFailureListeners.delete(listener);
};

const settingsListeners = new Set<() => void>();
/** Called after the settings may have changed in this tab (saved, or a progress file imported). */
export const onSettingsChange = (listener: () => void): (() => void) => {
  settingsListeners.add(listener);
  return () => settingsListeners.delete(listener);
};
const settingsChanged = (): void => settingsListeners.forEach((listener) => listener());

/**
 * The last parsed store, keyed by the exact string it was parsed from. Another tab's write changes the
 * string, so it is re-read then; nothing else needs to invalidate it. Callers get a copy of the top
 * level (and of `scopes`), so replacing a field never touches the cached object. Nested records are
 * shared: callers replace them (`{ ...store.dailies, ... }`), never change them in place.
 */
let cache: { raw: string; store: ProgressStore } | null = null;
const copyStore = (store: ProgressStore): ProgressStore => ({ ...store, scopes: { ...store.scopes } });

/** For tests: how many times the store string has been parsed. */
export const storeParseCount = { value: 0 };

/**
 * After Leave the beta has deleted everything, nothing is saved again in this page (a screen being
 * closed, or a late timer, would otherwise write a fresh store back). A new visit starts as usual.
 */
let savingStopped = false;
export const stopSaving = (): void => {
  savingStopped = true;
};
export const savingIsStopped = (): boolean => savingStopped;
/** For tests only: the unit tests share one page. */
export const resumeSavingForTests = (): void => {
  savingStopped = false;
};

/**
 * Inside `inOneWrite`: the one working copy every read and change goes to, written once at the end
 * (PERF-2, 14 Dec 2026). Null otherwise.
 */
let batch: ProgressStore | null = null;

const writeStore = (store: ProgressStore): void => {
  if (batch) {
    batch = store;
    return;
  }
  if (savingStopped) return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ ...store, savedAt: new Date().toISOString() }));
    // Saved: the next read parses the new string once (sanitised exactly as on a fresh load).
    cache = null;
  } catch {
    // Private browsing / storage full: progress won't persist. Say so once (B6); the cache is left
    // as it was, so reads still show what is really stored.
    if (!saveFailed) {
      saveFailed = true;
      saveFailureListeners.forEach((listener) => listener());
    }
  }
};

/** Dailies older than this keep their scores but drop the per-question details (D4c). */
export const DAILY_DETAIL_DAYS = 60;

/**
 * Drops the per-question `results` of Dailies more than DAILY_DETAIL_DAYS before `today` (UTC). Their
 * scores, max, number and date stay, which is all Results, Home, streaks, XP and the history use.
 * Idempotent; returns whether anything was dropped.
 */
export const pruneDailies = (store: ProgressStore, today = new Date().toISOString().slice(0, 10)): boolean => {
  const cutoff = shiftDay(today, -DAILY_DETAIL_DAYS);
  let pruned = false;
  const next: Record<string, DailyRecord> = {};
  for (const [key, record] of Object.entries(store.dailies ?? {})) {
    if (record.results && record.day < cutoff) {
      const { results: _dropped, ...rest } = record;
      next[key] = rest;
      pruned = true;
    } else {
      next[key] = record;
    }
  }
  if (pruned) store.dailies = next;
  return pruned;
};

const readRaw = (): string | null => {
  try {
    return localStorage.getItem(STORE_KEY);
  } catch {
    return null;
  }
};

const parseRaw = (raw: string | null): ProgressStore | null => {
  if (!raw) return null;
  try {
    storeParseCount.value += 1;
    return parseStore(JSON.parse(raw));
  } catch {
    return null;
  }
};

/** Where an unreadable `geofusion-v3` record is copied before anything replaces it (COR-1). */
export const UNREADABLE_KEY = 'geofusion-v3-unreadable';

/**
 * The record is there but can't be used (COR-1, 14 Dec 2026). One saved by a newer version is never
 * written over: this page saves nothing and asks for a reload. Anything else unreadable (cut-off JSON,
 * a damaged record) is copied aside once, and only then may a fresh store replace it; if it can't be
 * copied (storage full, or an earlier copy is already there) this page saves nothing.
 */
const keepUnreadable = (raw: string): void => {
  let version: unknown;
  try {
    version = (JSON.parse(raw) as { version?: unknown } | null)?.version;
  } catch {
    version = undefined;
  }
  if (typeof version === 'number' && version > STORE_VERSION) {
    stopSaving();
    if (!newerStore) {
      newerStore = true;
      saveFailureListeners.forEach((listener) => listener());
    }
    return;
  }
  try {
    const kept = localStorage.getItem(UNREADABLE_KEY);
    if (kept === null) localStorage.setItem(UNREADABLE_KEY, raw);
    else if (kept !== raw) stopSaving();
  } catch {
    stopSaving();
  }
};

export const loadStore = (): ProgressStore => {
  if (batch) return batch;
  const raw = readRaw();
  if (raw !== null && cache && cache.raw === raw) return copyStore(cache.store);
  const existing = parseRaw(raw);
  if (raw !== null && !existing) keepUnreadable(raw);
  const store = existing ?? migrateLegacy(readJson);
  // One-time conversions, done at load so they can never include a round saved later (Gate 1, N1/N5):
  // XP from past play, and an unbroken old-style streak.
  let changed = !existing;
  if (store.xp === undefined) {
    store.xp = legacyXp(store.scopes);
    changed = true;
  }
  if (store.xpCurve !== 2) {
    store.xp = convertOldXp(store.xp ?? 0);
    store.xpCurve = 2;
    changed = true;
  }
  if (!store.streak) {
    store.streak = legacyStreak(store.scopes, new Date().toISOString().slice(0, 10));
    changed = true;
  }
  if (!store.streakBase || !store.streakDays) {
    store.streakBase = store.streak;
    store.streakDays = [];
    changed = true;
  }
  if (pruneDailies(store)) changed = true;
  if (changed) {
    writeStore(store);
    return store;
  }
  // Unchanged and parsed from `raw`: keep it for the next read.
  cache = { raw: raw!, store };
  return copyStore(store);
};

/**
 * Runs `apply` with one store (PERF-2, 14 Dec 2026): it is read and parsed once, every save inside changes
 * that copy, and it is written once at the end, so finishing a round is all-or-nothing. If `apply` throws,
 * nothing is written. Synchronous only: no other tab can write in between.
 */
export const inOneWrite = <T,>(apply: () => T): T => {
  if (batch) return apply();
  batch = loadStore();
  try {
    const result = apply();
    const store = batch;
    batch = null;
    writeStore(store);
    return result;
  } finally {
    batch = null;
  }
};

export const loadProgress = (scope: GeoScope): ProgressState => loadStore().scopes[scope];

export const saveProgress = (scope: GeoScope, progress: ProgressState): void => {
  const store = loadStore();
  store.scopes[scope] = progress;
  writeStore(store);
};

export const loadSettings = (): Settings => loadStore().settings ?? {};

/** This game's globe / flat map choice ('auto' unless the player chose the flat map here). */
export const mapChoice = (game: MapGame): MapChoice => loadSettings().surfaces?.[game] ?? 'auto';

const utcToday = (): string => utcDayOf(Date.now());

/**
 * Yesterday's Daily in this scope (or any scope) that was started on its own day and isn't finished:
 * finishing it still counts for the streak (Gate 1, N15).
 */
export const pendingYesterdayDaily = (scope: GeoScope | null, today = utcToday()): SavedRound | null => {
  const store = loadStore();
  const yesterday = shiftDay(today, -1);
  for (const candidate of scope ? [scope] : (['world', 'china'] as GeoScope[])) {
    const round = store.dailyProgress?.[`${candidate}:${yesterday}`];
    if (round && round.startedDay === yesterday && !store.dailies?.[`${candidate}:${yesterday}`]) return round;
  }
  return null;
};

/** While yesterday's started Daily can still be finished, the streak is shown as it stood yesterday (N17). */
const streakDayFor = (today: string): string => (pendingYesterdayDaily(null, today) ? shiftDay(today, -1) : today);

export const loadDayStreak = (today = utcToday()): number => currentDayStreak(loadStore().streak, streakDayFor(today));

/** Freezes in hand. They outlast the streak: one that ends keeps them for the next (WM, 22 Dec 2026). */
export const loadFreezes = (): number => loadStore().streak?.freezes ?? 0;

/** Missed UTC days that freezes are covering now, spent when the player next plays. */
export const loadCoveredDays = (today = utcToday()): string[] => coveredDays(loadStore().streak, streakDayFor(today));

/**
 * XP before this feature existed: what past rounds would have earned under the old rule (total score ÷ 100, then converted to the current curve), so existing
 * players don't start again at level 1.
 */
export const legacyXp = (scopes: Record<GeoScope, ProgressState>): number =>
  Object.values(scopes).reduce(
    (sum, progress) => sum + Object.values(progress.dimensions).reduce((s, d) => s + xpForScore(d.totalScore), 0),
    0,
  );

export const loadXp = (): number => loadStore().xp ?? 0;

export const loadLevel = (): LevelInfo => levelFromXp(loadXp());

/** The XP a round gained, and the level before and after it, for the result screen. */
export type XpAward = { gained: number; before: LevelInfo; after: LevelInfo };

/** Adds XP to the store and, given `log`, the round to the history; saves. */
const addXp = (store: ProgressStore, gained: number, log: HistoryLog | undefined, now: Date): XpAward => {
  const start = store.xp ?? 0;
  store.xp = start + gained;
  if (log) store.history = [...(store.history ?? []), { ...log, at: now.toISOString(), xp: gained }].slice(-HISTORY_LIMIT);
  writeStore(store);
  return { gained, before: levelFromXp(start), after: levelFromXp(store.xp) };
};

/** A finished Daily's XP, from its score and the streak including it. */
export const awardDailyXp = (score: number, streakDays: number, log: HistoryLog, now = new Date()): XpAward =>
  addXp(loadStore(), dailyXp(score, streakDays), log, now);

/**
 * A finished practice round's XP (every mode but the Daily): `roundXp` is its full-rate XP (engine/levels.ts),
 * soft-capped per UTC day. `bonus` (a chain record's) comes on top, never capped.
 */
export const awardPracticeXp = (roundXp: number, log?: HistoryLog, now = new Date(), bonus = 0): XpAward => {
  const store = loadStore();
  const day = now.toISOString().slice(0, 10);
  const earned = store.practiceToday?.day === day ? store.practiceToday.earned : 0;
  const { xp, earnedToday } = practiceXp(roundXp, earned);
  store.practiceToday = { day, earned: earnedToday };
  return addXp(store, xp + Math.max(0, Math.round(bonus)), log, now);
};

export const loadCards = (): Record<string, StoredCard> => loadStore().srs ?? {};

/**
 * Records a finished, scored round from Silhouette or Quick Pick: stats (re-read and merged), XP and FSRS cards.
 * Returns the XP result for the summary.
 */
export const recordScoredRound = (
  scope: GeoScope,
  questions: Array<{ dimension: QuizDimension; unit: { id: string } }>,
  results: QuestionResult[],
  /** The round's XP, when not from its answers' scores (Quick Pick: right answers above chance). */
  roundXp?: number,
  /** The round, for the history. */
  log?: HistoryLog,
): XpAward & { newStamps: string[] } => inOneWrite(() => {
  // Picks from four (recognition) stay out of the recall skill averages and best round (Gate 3, R1-11).
  const recalled = results.map((r, i) => [r, i] as const).filter(([r]) => !r.recognition);
  if (recalled.length) {
    saveProgress(
      scope,
      applyRoundToProgress(
        loadProgress(scope),
        recalled.map(([, i]) => `${scope}:${questions[i].unit.id}`),
        recalled.map(([r]) => r),
      ),
    );
  }
  const newStamps = recordCards(scope, questions, results);
  return { ...awardPracticeXp(roundXp ?? answersXp(results.map((r) => r.finalScore)), log), newStamps };
});

/**
 * Reschedules the cards for a finished, scored round and folds it into the Passport (re-read first, so
 * tabs don't overwrite). Returns the ids of places stamped by this round.
 */
export const recordCards = (
  scope: GeoScope,
  questions: Array<{ dimension: QuizDimension; unit: { id: string } }>,
  results: QuestionResult[],
  now = new Date(),
): string[] => {
  const store = loadStore();
  store.srs = applyRoundToCards(store.srs ?? {}, scope, questions, results, now);
  const { passport, newStamps } = applyRoundToPassport(store.passport ?? {}, scope, questions, results, now);
  store.passport = passport;
  writeStore(store);
  return newStamps;
};

export const loadPassport = (): Passport => loadStore().passport ?? {};

export const loadHistory = (): HistoryEntry[] => loadStore().history ?? [];

/** What the Results page needs from the store, read in one go. */
export const loadResultsData = (): {
  history: HistoryEntry[];
  dailies: Record<string, DailyRecord>;
  streakBase: DayStreak | undefined;
  streakDays: string[];
  scopes: Record<GeoScope, ProgressState>;
  xp: number;
} => {
  const store = loadStore();
  return {
    history: store.history ?? [],
    dailies: store.dailies ?? {},
    streakBase: store.streakBase,
    streakDays: store.streakDays ?? [],
    scopes: store.scopes,
    xp: store.xp ?? 0,
  };
};

/**
 * A finished Review session extends the streak, like the Daily (brief). A session started yesterday (UTC)
 * and finished after midnight counts for yesterday, as a Daily does (Gate 2, R2-1). Returns the streak.
 */
export const recordReviewSession = (today = utcToday(), startedDay?: string): number => {
  const store = loadStore();
  const day = startedDay && startedDay === shiftDay(today, -1) ? startedDay : today;
  store.streakDays = [...new Set([...(store.streakDays ?? []), day])].sort();
  store.streak = replayStreak(store.streakBase, store.streakDays);
  writeStore(store);
  return currentDayStreak(store.streak, today);
};

/** Fastest time per setup (lower is better), e.g. "sprint:world:europe" (Sprint is parked; kept for its return). */
export const recordBestTime = (key: string, ms: number): { previous: number | null; isNew: boolean } => {
  const store = loadStore();
  const previous = store.bests?.[key] ?? null;
  const isNew = previous === null || ms < previous;
  if (isNew) {
    store.bests = { ...store.bests, [key]: ms };
    writeStore(store);
  }
  return { previous, isNew };
};

export const loadBest = (key: string): number | null => loadStore().bests?.[key] ?? null;

/** Records a finished round's total; returns the previous best (null if none) and whether it was beaten. */
export const recordBest = (key: string, total: number): { previous: number | null; isNew: boolean } => {
  const store = loadStore();
  const previous = store.bests?.[key] ?? null;
  const isNew = previous === null || total > previous;
  if (isNew) {
    store.bests = { ...store.bests, [key]: total };
    writeStore(store);
  }
  return { previous, isNew };
};

export const loadDailyProgress = (scope: GeoScope, day: string): SavedRound | null =>
  loadStore().dailyProgress?.[`${scope}:${day}`] ?? null;

export const saveDailyProgress = (scope: GeoScope, day: string, round: SavedRound | null): void => {
  const store = loadStore();
  const key = `${scope}:${day}`;
  const next = { ...store.dailyProgress };
  // Re-read and merge forward: another tab may have answered further since this one last looked.
  if (round) next[key] = mergeForward(next[key] ?? null, round);
  else delete next[key];
  store.dailyProgress = next;
  writeStore(store);
};

export const loadDaily = (scope: GeoScope, day: string): DailyRecord | null => loadStore().dailies?.[`${scope}:${day}`] ?? null;

/**
 * Saves a finished Daily (first attempt only) and extends the streak if it is today's, or if it was
 * started on its own day and finished after 00:00 UTC (08:00 in China: Gate 1, N2).
 */
export const recordDaily = (
  record: DailyRecord,
  today = utcToday(),
  startedDay?: string,
): { record: DailyRecord; streak: number; counted: boolean } => {
  const store = loadStore();
  const key = `${record.scope}:${record.day}`;
  const existing = store.dailies?.[key];
  const countsForStreak = record.day === today || (startedDay === record.day && record.day === shiftDay(today, -1));
  if (existing) return { record: existing, streak: loadDayStreak(today), counted: countsForStreak };
  store.dailies = { ...store.dailies, [key]: record };
  if (countsForStreak) {
    store.streakDays = [...new Set([...(store.streakDays ?? []), record.day])].sort();
    store.streak = replayStreak(store.streakBase, store.streakDays);
  }
  writeStore(store);
  return { record, streak: currentDayStreak(store.streak, today), counted: countsForStreak };
};

// --- The beta ----------------------------------------------------------------------------------------

const betaListeners = new Set<() => void>();
/** Called after the beta state may have changed in this tab (joined, renamed, imported). */
export const onBetaChange = (listener: () => void): (() => void) => {
  betaListeners.add(listener);
  return () => betaListeners.delete(listener);
};
const betaChanged = (): void => betaListeners.forEach((listener) => listener());

export const loadBeta = (): BetaState | undefined => loadStore().beta;

/** Replaces the beta state (undefined: not joined, so the welcome screen shows). */
export const saveBeta = (beta: BetaState | undefined): void => {
  const store = loadStore();
  store.beta = beta ? sanitizeBeta(beta) : undefined;
  writeStore(store);
  betaChanged();
};

/** Stores the Daily's start id with the attempt in progress, or with the finished Daily if it is already done. */
export const rememberDailyStart = (scope: GeoScope, day: string, startId: string): void => {
  const store = loadStore();
  const key = `${scope}:${day}`;
  const done = store.dailies?.[key];
  if (done) {
    if (done.startId) return;
    store.dailies = { ...store.dailies, [key]: { ...done, startId } };
  } else {
    const round = store.dailyProgress?.[key];
    if (!round || round.startId) return;
    store.dailyProgress = { ...store.dailyProgress, [key]: { ...round, startId } };
  }
  writeStore(store);
};

/** Keeps the server's answer with the Daily that was sent, so it is never sent twice. */
export const saveDailyPost = (scope: GeoScope, day: string, post: DailyPostResponse): void => {
  const store = loadStore();
  const key = `${scope}:${day}`;
  const done = store.dailies?.[key];
  if (!done) return;
  store.dailies = { ...store.dailies, [key]: { ...done, post, unsent: undefined } };
  writeStore(store);
};

/** This Daily was due to a league and couldn't be sent: kept, so the result can still say so once its day has closed. */
export const markDailyUnsent = (scope: GeoScope, day: string): void => {
  const store = loadStore();
  const key = `${scope}:${day}`;
  const done = store.dailies?.[key];
  if (!done || done.post || done.unsent) return;
  store.dailies = { ...store.dailies, [key]: { ...done, unsent: true } };
  writeStore(store);
};

/** True once any Daily has been posted from this device (the first post asks about the name). */
export const hasPostedDaily = (): boolean => Object.values(loadStore().dailies ?? {}).some((record) => record.post);

export const saveSettings = (settings: Settings): void => {
  const store = loadStore();
  const clean = sanitizeSettings(settings);
  store.settings = {
    ...store.settings,
    ...clean,
    surfaces: { ...store.settings?.surfaces, ...clean.surfaces },
    skipStart: { ...store.settings?.skipStart, ...clean.skipStart },
    pinTier: { ...store.settings?.pinTier, ...clean.pinTier },
    pinRegion: { ...store.settings?.pinRegion, ...clean.pinRegion },
    outlineLevels: { ...store.settings?.outlineLevels, ...clean.outlineLevels },
    flightLevel: { ...store.settings?.flightLevel, ...clean.flightLevel },
  };
  if (!Object.keys(store.settings.surfaces ?? {}).length) delete store.settings.surfaces;
  if (!Object.keys(store.settings.skipStart ?? {}).length) delete store.settings.skipStart;
  if (!Object.keys(store.settings.pinTier ?? {}).length) delete store.settings.pinTier;
  if (!Object.keys(store.settings.pinRegion ?? {}).length) delete store.settings.pinRegion;
  if (!Object.keys(store.settings.outlineLevels ?? {}).length) delete store.settings.outlineLevels;
  if (!Object.keys(store.settings.flightLevel ?? {}).length) delete store.settings.flightLevel;
  writeStore(store);
  settingsChanged();
};

/** Save one game's globe / flat map choice; the others keep theirs. */
export const saveMapChoice = (game: MapGame, choice: MapChoice): void => saveSettings({ surfaces: { [game]: choice } });

export const clearProgress = (scope: GeoScope): void => {
  // The Quick Pick balance is kept: XP isn't reset, so forgiving a guessing deficit would pay for guessing
  // (Gate 3, R4-3).
  saveProgress(scope, createEmptyProgress());
  try {
    localStorage.removeItem(storageKey(scope));
    if (scope === 'world') {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // ignore
  }
};

// --- Export / import as a file --------------------------------------------------------------------

export const EXPORT_APP_ID = 'earthquiz';
/** Files exported before the rename to EarthQuiz (8 Dec 2026) still import. */
const EXPORT_APP_IDS: readonly unknown[] = [EXPORT_APP_ID, 'geofusion'];

export const exportProgress = (store: ProgressStore = loadStore()): string =>
  JSON.stringify(
    { app: EXPORT_APP_ID, ...store, beta: store.beta && { ...store.beta, leftBehind: undefined, moves: undefined, moved: undefined, exported: undefined }, exportedAt: new Date().toISOString() },
    null,
    2,
  );

export const exportFileName = (date = new Date()): string => `earthquiz-progress-${date.toISOString().slice(0, 10)}.json`;

/** Reads an exported file. Nothing is written unless the whole file is valid. */
export const parseProgressFile = (text: string): { ok: true; store: ProgressStore } | { ok: false; error: string } => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file isn’t valid JSON.' };
  }
  const record = parsed as { app?: unknown; version?: unknown } | null;
  if (!record || !EXPORT_APP_IDS.includes(record.app)) {
    return { ok: false, error: 'That isn’t an EarthQuiz progress file.' };
  }
  if (record.version !== STORE_VERSION) {
    return { ok: false, error: `This file is from a different version (${String(record.version)}).` };
  }
  const store = parseStore(parsed);
  if (store?.beta) {
    delete store.beta.leftBehind;
    // What a copy knows of its account's moves is the copy's own (beta/moved.ts): a file can't bring it.
    delete store.beta.moves;
    delete store.beta.moved;
    delete store.beta.exported;
  }
  return store ? { ok: true, store } : { ok: false, error: 'The file is missing its progress data.' };
};

/**
 * Imports a file over this device's progress, keeping this device's beta account (COR-2, 14 Dec 2026): a file
 * without one never drops it, and one with an older copy of it (its name, the text agreed to) never puts that back.
 * When the file holds a different key, nothing is written and `clash` names both accounts; the tester then
 * chooses which this device keeps (`keep`). 'file' only once the server has said it knows that account (importWithItsName).
 */
export const importProgress = (
  text: string,
  keep?: 'device' | 'file',
): { ok: true; store: ProgressStore } | { ok: false; error: string; clash?: { device: BetaState; file: BetaState } } => {
  const result = parseProgressFile(text);
  if (result.ok) {
    const device = loadBeta();
    const file = result.store.beta;
    if (device?.key && file?.key && file.key !== device.key && !keep) {
      return { ok: false, error: 'This file is for a different beta account.', clash: { device, file } };
    }
    if (device?.key && keep !== 'file') result.store.beta = device;
    writeStore(result.store);
    settingsChanged();
    betaChanged();
  }
  return result;
};

export const applyRoundToProgress = (
  progress: ProgressState,
  questionUnitKeys: string[],
  results: QuestionResult[],
): ProgressState => {
  const next: ProgressState = {
    roundsPlayed: progress.roundsPlayed,
    totalQuestions: progress.totalQuestions,
    bestRoundScore: progress.bestRoundScore,
    dimensions: {
      outline: { ...progress.dimensions.outline },
      location: { ...progress.dimensions.location },
      capital: { ...progress.dimensions.capital },
      population: { ...progress.dimensions.population },
      area: { ...progress.dimensions.area },
      chineseName: { ...progress.dimensions.chineseName },
    },
    units: { ...progress.units },
    streakDays: progress.streakDays,
    lastPlayedDay: progress.lastPlayedDay,
  };

  const today = localDay();
  if (next.lastPlayedDay !== today) {
    next.streakDays = next.lastPlayedDay === dayBefore(today) ? next.streakDays + 1 : 1;
    next.lastPlayedDay = today;
  }

  const roundScore =
    results.reduce((sum, result) => sum + result.finalScore, 0) / Math.max(1, results.length);

  next.roundsPlayed += 1;
  next.totalQuestions += results.length;
  next.bestRoundScore = Math.max(next.bestRoundScore, roundScore);

  results.forEach((result) => {
    const bucket = next.dimensions[result.dimension];
    bucket.attempts += 1;
    bucket.totalScore += result.finalScore;
    bucket.bestScore = Math.max(bucket.bestScore, result.finalScore);
  });

  const perUnitScores: Record<string, number[]> = {};
  results.forEach((result, index) => {
    const unitKey = questionUnitKeys[index];
    if (!unitKey) {
      return;
    }

    if (!perUnitScores[unitKey]) {
      perUnitScores[unitKey] = [];
    }

    perUnitScores[unitKey].push(result.finalScore);
  });

  Object.entries(perUnitScores).forEach(([unitKey, scores]) => {
    const average = scores.reduce((sum, score) => sum + score, 0) / scores.length;
    const unit = next.units[unitKey] ?? {
      rounds: 0,
      totalScore: 0,
      bestScore: 0,
      lastScore: 0,
      lastPlayedAt: new Date().toISOString(),
    };

    unit.rounds += 1;
    unit.totalScore += average;
    unit.bestScore = Math.max(unit.bestScore, average);
    unit.lastScore = average;
    unit.lastPlayedAt = new Date().toISOString();
    next.units[unitKey] = unit;
  });

  return next;
};
