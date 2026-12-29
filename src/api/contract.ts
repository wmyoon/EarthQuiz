// The beta and leaderboard API, shared by the app and the Pages Functions under functions/api/.
// How the server is built and set up: "Beta API" in README.md. Same origin only; every request is JSON.
//
// Authentication: `Authorization: Device <key>`, where <key> is the device key, 32 random bytes as
// base64url (43 characters). The server stores only SHA-256(key). Endpoints marked [key] need it.
//
// Errors: a non-2xx status with `{ error: ApiErrorCode, message: string }`. `message` is plain English
// that the app may show as is.
import { QuizDimension } from '../types';

export type Scope = 'world' | 'china';

/**
 * Bump when what the beta records, or what a league sees, changes; testers on an older version are asked again.
 * 3 (WM, 23 Dec 2026): a league member's Daily is sent as it is finished, and the league sees each answer's marks.
 */
export const BETA_TERMS_VERSION = 3;

/**
 * A Daily finished in less than this is refused. There is no longest time (WM, 22 Dec 2026: no limit; until then
 * five minutes for the Daily and 60 seconds a question decided whether a post counted in a league).
 */
export const DAILY_MIN_SECONDS = 10;
/**
 * The number of the rules by which a day's five questions are chosen, sent with every call (`DRAW_HEADER`). It goes up
 * when those rules change. The server may then answer a phone that sends a lower one with `app_outdated`, and the
 * phone says it needs updating (beta/outdated.ts).
 *
 * 2: the same order every day, and a memory (engine/dailyDraw.ts), from `DAILY_ORDER_FROM`. A copy that knows those
 * rules sends 2 from the day it is installed, but until that day the first rules still give the Daily, so the server
 * asks for 2 only from then (`drawNeededOn`): nobody is behind before it.
 */
export const DAILY_DRAW = 2;
/**
 * The set day (UTC): the first Daily drawn by the second rules. A Monday, and at least a week after the release that
 * first carries them is live, so that phones have the new copy before it matters: an older copy works out a
 * different five from this day on. If that release slips, move this day before releasing (README, "The Daily's
 * questions").
 */
export const DAILY_ORDER_FROM = '2027-01-11';
/** The rules a copy must play by for the server to take its Daily on `day` (YYYY-MM-DD, UTC). */
export const drawNeededOn = (day: string): number => (day >= DAILY_ORDER_FROM ? 2 : 1);
export const DRAW_HEADER = 'X-EarthQuiz-Draw';
/**
 * What a copy of the app that is too old for the server says, beside an Update button (ui/OutdatedNote), and what
 * the server answers with `app_outdated`, for a copy that doesn't know that code and shows the words as they come.
 * WM's words (23 Dec 2026).
 */
export const APP_OUTDATED_MESSAGE = 'EarthQuiz needs updating.';
/**
 * One copy plays (WM, 27 Dec 2026). An account is played in one copy of EarthQuiz at a time: the browser, or the app on
 * a Home Screen, that last imported it (until one does, wherever it was made). An iPhone keeps Safari's storage apart
 * from a Home Screen app's, so after an import the same player was in two places that couldn't be told apart, each with
 * its own progress. The server counts an account's moves, and a copy sends the count it holds with every call made with
 * its own key. A copy that is behind is told the account has moved (`moved`, and `MeResponse`), and says where to play.
 */
export const MOVE_HEADER = 'X-EarthQuiz-Move';
/** Where an account went, as the copy left behind is told: when, and whether into an app on a Home Screen. */
export type Moved = { at: string; home: boolean };
/** What `moved` says to a copy from before it knew the code, which shows the words as they come. */
export const MOVED_MESSAGE = 'Your progress has moved to another copy of EarthQuiz.';
/** The longest typed answer kept and accepted, on the device and the server alike (audit C-04, 13 Dec 2026). */
export const ANSWER_TEXT_MAX = 200;

/**
 * The public boards (WM, 11 Dec 2026: hidden until there are enough players; leagues stay). Null: hidden.
 * A Monday (UTC), 'YYYY-MM-DD': Dailies from that day on are public, and none from before it ever are, as
 * those were posted to leagues only. README, "The public boards": what else to do before setting it.
 */
export const PUBLIC_BOARDS_FROM: string | null = null;

/** Whether the Daily of `day` (YYYY-MM-DD) is on the public boards. */
export const isPublicDay = (day: string, from: string | null = PUBLIC_BOARDS_FROM): boolean => from !== null && day >= from;

/** Retention (WM): everything is deleted 12 months after it was recorded. */
export const RETENTION_DAYS = 365;

export type ApiErrorCode =
  | 'bad_request'
  | 'unauthorised' // no device key, or one that isn't valid
  | 'not_joined' // key unknown: the app should treat the player as not in the beta
  | 'terms_outdated' // accepted terms version is older than BETA_TERMS_VERSION
  | 'app_outdated' // this copy of the app is older than the server can work with: it should update
  | 'moved' // the account is now played in another copy of EarthQuiz; the answer carries `moved: Moved`
  | 'wrong_day' // not today's Daily (UTC, 1 hour grace)
  | 'stale_data' // registry version differs from the deployed one: reload
  | 'already_posted'
  | 'name_rejected'
  | 'name_needed' // no player name yet: one is chosen before a league is started or joined, or a Daily posted
  | 'rate_limited'
  | 'not_found'
  | 'league_full'
  | 'too_many_leagues'
  | 'server_error';

export type ApiError = { error: ApiErrorCode; message: string };

export type NameKind = 'madeup' | 'own';

// ---- Beta membership -------------------------------------------------------------------------

/**
 * POST /api/beta/join [key]. No name is asked for on joining (WM, 20 Dec 2026): it's chosen when a league is started or
 * joined. One may still be sent: by someone joining from a league's invitation, or by an app loaded before then.
 */
export type JoinRequest = { name?: string; nameKind?: NameKind; termsVersion: number };
/** `name` is '' until the player has chosen one (`nameKind` is then 'madeup', and means nothing). */
export type Me = { playerId: string; name: string; nameKind: NameKind; termsVersion: number };
export type JoinResponse = Me;

/**
 * GET /api/beta/me [key] → Me, or 401 not_joined (e.g. after importing an old backup). With `moved` when the copy that
 * asks is behind (MOVE_HEADER): this is how a copy finds out as it opens, so it is an answer here, never a refusal.
 */
export type MeResponse = Me & { moved?: Moved };

/**
 * POST /api/beta/claim [key]: the copy that asks takes the account, and every other copy of it is left behind. Made by
 * a copy that has just imported the account, and by one left behind whose player chose to play there instead.
 * `home`: the copy is an app on a Home Screen. `moves`: the count this copy now holds, and sends (MOVE_HEADER).
 */
export type ClaimRequest = { home: boolean };
export type ClaimResponse = Me & { moves: number };

/** POST /api/beta/accept [key] */
export type AcceptRequest = { termsVersion: number };

/** PATCH /api/player [key] → Me. At most one name change per day, not counting the first; choosing a first name isn't a change. */
export type RenameRequest = { name: string; nameKind: NameKind };

/** DELETE /api/player [key] → { deleted: true }. Leave the beta: everything for this key, at once. */
export type LeaveResponse = { deleted: true };

// ---- Records of play -------------------------------------------------------------------------

/** One word about the device. 'small': a phone with a small screen, such as an iPhone SE (WM, 23 Dec 2026). */
export const DEVICE_CLASSES = ['small', 'phone', 'tablet', 'desktop'] as const;
export type DeviceClass = (typeof DEVICE_CLASSES)[number];

/**
 * The games, by the name each sends as a round's `mode`, and what each is called. The app can record no other, and
 * the reports site names and filters rounds by this list (reports/src/pages.ts), so a new game goes here first. A
 * test keeps the names the same as the titles of the app's own screens (src/app/pageTitle.ts).
 */
export const GAME_NAMES = {
  classic: 'Free Practice',
  daily: 'Daily',
  pinpoint: 'Pinpoint',
  review: 'Review',
  nameit: 'Quick Pick',
  silhouette: 'Silhouette',
  bigger: 'Size Off',
  flight: 'Capital Flight',
  characters: 'Characters',
} as const;
export type GameMode = keyof typeof GAME_NAMES;

export type RoundEvent = {
  kind: 'round';
  /** The round's own id, as in its StartEvent: stored once however often it is sent. Absent in old queues. */
  roundId?: string;
  at: string; // ISO time on the device
  mode: GameMode; // the server takes any lowercase word, as a copy of the app older or newer than it may send another
  scope: Scope;
  score: number;
  max: number;
  questions: number;
  seconds: number;
  /** Its level and any other choice made ('easy', 'medium:europe'); absent where a game has none. */
  setup?: string;
  /** What its places were found on; absent when no question asked for one. */
  map?: MapUsed;
  /** How many answers won gold, silver and bronze; absent for Size Off, which has no medals. */
  medals?: [gold: number, silver: number, bronze: number];
  hints?: number;
  skips?: number;
  /** The hour on the player's own clock when it ended, 0 to 23. */
  hour?: number;
  /** How many times it was left and taken up again. */
  back?: number;
  /**
   * Its answers, for the totals (below). They travel with the round so that a round sent twice is counted once; the
   * server counts them and stores none of them with the round, or anywhere under the player.
   */
  answers?: AnswerCount[];
  device: DeviceClass;
  appVersion: string;
};

export type MapUsed = 'globe' | 'flat';

// ---- Totals for answers ------------------------------------------------------------------------
//
// Counted, not kept (WM, 23 Dec 2026): each answer of a finished round adds one to a total for its place and kind of
// question (server/api/totals.ts). A total has no player, no key and no day on it, so nothing in it says whose an
// answer was or when it was given. The answers are sent with the device key, which only limits how many one device
// can add.

/**
 * The number of the rules the totals are counted by. It goes up when a mark, a band or a level comes to mean something
 * else, so that what was counted before is kept apart: the totals have no day on them to tell by.
 */
export const ANSWER_RULES = 1;

/** How long an answer took, as a band: under 3 seconds, under 5, 10, 20, 30 or 60, or a minute and more. Never the time itself. */
export const TIME_EDGES = [3, 5, 10, 20, 30, 60] as const;
/** Review: how long since the place was last asked, as a band: the same day, 1 day, 2 to 3, 4 to 7, 8 to 14, 15 to 30, 31 to 90, or more. */
export const DAY_EDGES = [1, 2, 4, 8, 15, 31, 91] as const;
/** The band a number falls in: how many of the edges it has reached (0 for one below them all). */
export const bandOf = (value: number, edges: readonly number[]): number => edges.filter((edge) => value >= edge).length;

/** At most this many answers travel with a round: the last ones, of a chain longer than that. */
export const ANSWERS_MAX = 40;
/** At most this many wrong picks are counted for one answer (Silhouette's six guesses, less the right one). */
export const PICKS_MAX = 6;

/** One answer, as the totals count it. */
export type AnswerCount = {
  /** The place asked about, by its id. */
  place: string;
  /** The kind of question. */
  asking: QuizDimension;
  /** How close it was: 0 to 10, before a hint's cost. */
  marks: number;
  /** How long it took, as a band of seconds (`TIME_EDGES`); absent where a game doesn't time it. */
  took?: number;
  /** The level it was asked at ('easy', 'rotated'); absent where a game has none. */
  level?: string;
  hint?: true;
  /** Skipped or given up, or the time ran out. */
  skip?: true;
  /** An estimate: too high or too low. */
  way?: 'over' | 'under';
  /** The wrong places picked instead, by their ids, in order. */
  picked?: string[];
  /** Review: how long since the place was last asked, as a band of days (`DAY_EDGES`), and whether it was remembered. */
  after?: number;
  remembered?: boolean;
};

/** What an error came from: the kind of system, never its version, the browser or the model. */
export const SYSTEMS = ['ios', 'android', 'mac', 'windows', 'other'] as const;
export type SystemKind = (typeof SYSTEMS)[number];

export type ErrorEvent = {
  kind: 'error';
  at: string;
  message: string; // at most 300 characters; never answers or personal data
  screen: string; // route, e.g. '#/learn'
  /** Where in EarthQuiz's own code: file names and line numbers, nothing else ('App-x1.js:1:2 < index-y2.js:3:4'). */
  where?: string;
  system?: SystemKind;
  /** The game under way, and the kind of question on screen. */
  mode?: GameMode;
  asking?: string;
  offline?: true;
  device: DeviceClass;
  appVersion: string;
};

/** A round has begun (or been taken up again: the first start stands). Unfinished for 24 hours: abandoned. */
export type StartEvent = {
  kind: 'start';
  at: string;
  roundId: string;
  mode: GameMode;
  scope: Scope;
  questions: number; // 0: no fixed length (Size Off)
  setup?: string;
  asking?: string; // the kind of question it begins, or is taken up again, at
  back?: number;
  device: DeviceClass;
  appVersion: string;
};

/**
 * How many of a started round's questions have been answered so far, never the answers; `asking`: the kind of question
 * on screen (never the place it is about); `left`: Leave was pressed, and whether the round was kept or thrown away.
 */
export type ProgressEvent = { kind: 'progress'; at: string; roundId: string; answered: number; asking?: string; map?: MapUsed; left?: 'saved' | 'quit' };

/** What the player did straight after a finished round, from its result. */
export const NEXT_STEPS = ['again', 'practised', 'shared', 'learn'] as const;
export type NextStep = (typeof NEXT_STEPS)[number];
export type NextEvent = { kind: 'next'; at: string; roundId: string; what: NextStep };

/** The screens a visit names. A name only: never the place, the day or the league on it. */
export const SCREENS = [
  'home', 'games', 'daily', 'classic', 'pinpoint', 'review', 'nameit', 'silhouette', 'bigger', 'flight', 'characters',
  'learn', 'passport', 'results', 'history', 'settings', 'policy', 'boards', 'league', 'invitation',
] as const;
export type ScreenName = (typeof SCREENS)[number];

/** What was timed (milliseconds, the first of each in a visit). */
export const LOADS = ['app', 'map', 'globe'] as const;
export type LoadName = (typeof LOADS)[number];

/** How EarthQuiz was opened, where that is known. */
export const WAYS_IN = ['invite', 'shared', 'link'] as const;
export type WayIn = (typeof WAYS_IN)[number];

/** At most this many screens are named in a visit; past it, the ones in the middle go (records keep the ends). */
export const VISIT_SCREENS_MAX = 60;
/** At most this many kinds of problem in a visit. */
export const VISIT_PROBLEMS_MAX = 20;

/** The settings, as they are when the visit is sent. `flat`: the games set to the flat map. `skip`: start windows off. */
export type VisitSettings = { sound: boolean; miles: boolean; flat: string[]; skip: string[] };

/** One visit. Sent as it begins and again as it goes on; the newest stands (the server keeps one row for each). */
export type VisitEvent = {
  kind: 'visit';
  at: string; // when it began
  visitId: string;
  /** How long EarthQuiz was on screen, in seconds. */
  seconds: number;
  /** Opened from the Home Screen, not in a browser. */
  home?: true;
  via?: WayIn;
  /** The device had no connection at some point. */
  offline?: true;
  /** The language the browser asks for: 'en', 'zh'. Never the region that can follow it, which would say the country. */
  language?: string;
  screens: Array<[screen: ScreenName, seconds: number]>;
  settings: VisitSettings;
  loads?: Partial<Record<LoadName, number>>;
  /** Problems EarthQuiz dealt with by itself (beta/noticed.ts), and how often. */
  problems?: Record<string, number>;
  device: DeviceClass;
  appVersion: string;
};

/** Something looked at or pressed, with when, and nothing about to whom or what. Kept beside the help pages opened. */
export const PRESSES = ['league', 'share', 'invite', 'export', 'import'] as const;
export type Press = (typeof PRESSES)[number];
export type PressEvent = { kind: 'press'; at: string; what: Press; device: DeviceClass; appVersion: string };

/** The data policy and the app's help panels: each is recorded when it's opened. */
export const HELP_PAGES = [
  'policy',
  'classic',
  'daily',
  'pinpoint',
  'silhouette',
  'bigger',
  'flight',
  'nameit',
  'nameit-xp',
  'characters',
  'review',
  'passport',
  'progress',
  'learn',
  'globe',
] as const;
export type HelpPage = (typeof HELP_PAGES)[number];

export type OpenEvent = {
  kind: 'open';
  at: string;
  what: HelpPage;
  screen: string; // where it was opened from: a route, or for the policy 'welcome' | 'changed' | 'awards' | 'link'
  beforeJoining?: true; // the data policy, read in the same visit before joining
  device: DeviceClass;
  appVersion: string;
};

export type PlayEvent = RoundEvent | ErrorEvent | StartEvent | ProgressEvent | OpenEvent | NextEvent | VisitEvent | PressEvent;

/** POST /api/count/:what (no key) → { counted: boolean }. Someone not in the beta opened the data policy, saw
 * the join window (`invite`, `shared`: having opened a league's invitation or a shared result), or chose Not now on it:
 * one more in that day's total, with nothing about them kept (no id, no address), up to this many a day. */
export const VISIT_COUNT_MAX = { policy: 200, shown: 1000, notnow: 1000, invite: 1000, shared: 1000 } as const;
export type VisitCount = keyof typeof VISIT_COUNT_MAX;

/** POST /api/early-error (no key) { message } → { counted: boolean }. An error met by someone not in the beta: the
 * message only, one more in its total for the day. So many different ones a day, and so many times each. */
export type EarlyErrorRequest = { message: string };
export const EARLY_ERRORS_MAX = { messages: 50, times: 1000 } as const;

/** POST /api/events [key] → { stored: number }. At most 20 events per request. */
export type EventsRequest = { events: PlayEvent[] };

// ---- The Daily ---------------------------------------------------------------------------------

/** POST /api/daily/:scope/:day/start [key] → same start for the same player, scope and day. */
export type StartResponse = { startId: string; startedAt: string };

/**
 * One Daily answer as the player gave it, before any scoring. The server rebuilds the question from
 * (scope, day, index) and scores `input` with the same engine code the app uses. An `input` with nothing in
 * it is a skipped question: 0 points.
 */
export type DailyAnswer = {
  dimension: QuizDimension;
  input: {
    text?: string; // an answer as text (capital, population, area, outline if typed)
    number?: number; // population, area
    point?: [number, number]; // [lng, lat] for location
    pickedId?: string; // a unit id picked from options
  };
  hintUsed: boolean;
  seconds: number; // from the question appearing to the answer, measured on the device
};

/** POST /api/daily/:scope/:day [key] */
export type DailyPostRequest = {
  startId: string | null;
  /**
   * The registry the app played with: the first 16 hex characters of SHA-256 over the exact bytes of
   * /data/country-registry.min.json (world) or /data/prc-province-registry.min.json (china), as served.
   */
  dataVersion: string;
  /** The places the Daily was played with, in order (COR-5); absent from apps loaded before 14 Dec 2026. */
  unitIds?: string[];
  answers: DailyAnswer[]; // exactly the Daily's 5, in order
};

export type DailyPostResponse = {
  score: number; // the server's score, never the client's total
  max: number;
  perQuestion: number[];
  rank: number | null; // null only in an answer kept from before 2027, when a Daily could be untimed
  of: number; // scores sent for that Daily
  beatPercent: number | null; // "you beat N% today"; null when first
};

// ---- Boards ------------------------------------------------------------------------------------

/** A public board's row. `score`: the exact score (a day's, or a week's days added). `marks`: the same in marks, each answer's added. */
export type BoardRow = { rank: number; playerId: string; name: string; score: number; marks?: number };
export type Board = { rows: BoardRow[]; me: BoardRow | null; count: number };

/** Both public boards are 404 not_found for days and weeks before PUBLIC_BOARDS_FROM. */
/** GET /api/board/daily/:scope/:day → Board (top 100; `me` when a key is sent). */
/** GET /api/board/week/points?week=YYYY-MM-DD (the Monday, UTC) → Board. */

// ---- Leagues -----------------------------------------------------------------------------------

export const LEAGUE_MAX_MEMBERS = 50;
export const LEAGUES_PER_PLAYER = 10;

/** POST /api/league [key] { name } → League. POST /api/league/join [key] { code } → League. */
export type CreateLeagueRequest = { name: string };
export type JoinLeagueRequest = { code: string };
/** DELETE /api/league/:code/me [key] → { left: true }. GET /api/leagues/me [key] → { leagues: LeagueSummary[] }. */
export type LeagueSummary = { code: string; name: string; members: number };
/** GET /api/league/:code/invite [key, if there is one] → LeagueInvitation: what an invite link shows, before joining anything. */
export type LeagueInvitation = LeagueSummary & { joined: boolean };
/** GET /api/league/:code [key, member only] → League. */
export type League = LeagueSummary & {
  players: Array<{ playerId: string; name: string }>; // everyone in it seen in the last 30 days (and whoever asks), played or not, in the order they joined; `members` counts the same people
  /** The day "today" is on the server (UTC). */
  day: string;
  today: Record<Scope, LeagueDay[]>;
  week: Record<Scope, LeagueWeek[]>;
};
/**
 * A member's Daily, today. `answers`: each answer's marks, 0 to 10, in order; never what was answered. `exact`: the
 * score behind the marks, which settles rows with the same marks. `seconds`: how long the five answers took, sent only
 * where a league shows it: on a perfect day, and for rows level on both marks and exact score.
 */
export type LeagueDay = { playerId: string; marks: number; exact: number; answers: number[]; seconds?: number };
/**
 * A member's week: the best six days added (engine/leagueWeek.ts). `days`: each day's marks, Monday first. `dropped`: the
 * day that falls away. `seconds`: how long the answers of the days that count took, added; sent only for players level on
 * both marks and exact score, whose places it settles.
 */
export type LeagueWeek = { playerId: string; marks: number; exact: number; days: Array<number | null>; dropped: number | null; seconds?: number };

/** POST /api/report-name [key] { playerId } → { reported: true }. */
export type ReportNameRequest = { playerId: string };

/**
 * POST /api/feedback [key] → { sent: true }. What a tester writes in Settings (WM, 24 Dec 2026): kept as typed, under
 * their ID, with the time it arrived.
 */
export const FEEDBACK_MAX = 1000;
/** Whether something typed says anything: more than space and characters that show nothing (a zero-width space, say). */
export const saysSomething = (text: string): boolean => /[^\s\p{Cf}\p{Cc}]/u.test(text);
export type FeedbackRequest = { text: string; device: DeviceClass; appVersion: string };

/**
 * POST /api/report-question [key] → { sent: true }. A tester says a question is wrong: the game and map it was asked in,
 * the place and the kind of question, with a note if they add one. Kept once for each tester and question: a later
 * report of the same one changes what is kept only if it has a note.
 */
export const QUESTION_NOTE_MAX = 300;
export type QuestionReportRequest = { mode: GameMode; scope: Scope; place: string; asking: QuizDimension; note?: string; device: DeviceClass; appVersion: string };
