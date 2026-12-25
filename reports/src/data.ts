// What the reports read from the beta's database. Only ever SELECT (checked by scripts/tests/reports.test.ts).
// Days are UTC. A record's time is the device's, but never later than when the server received it.
import { addDays, DAY_MS, utcDay } from '../../server/time';
import type { D1Database, D1Value } from '../../server/types';
import { ANSWER_RULES, DAY_EDGES, PRESSES, TIME_EDGES, type NextStep, type Press, type VisitEvent } from '../../src/api/contract';
import { MARK_MAX } from '../../src/engine/scoring';

/** When the live site began counting joins, leaving and unfinished rounds: nothing is known from before. */
export const COUNTING_SINCE = '2026-12-10';
export const ABANDONED_MS = DAY_MS;

export class Reader {
  rows = 0;
  constructor(
    private readonly db: D1Database,
    readonly now: number,
  ) {}
  async all<T>(sql: string, ...values: D1Value[]): Promise<T[]> {
    const result = await this.db.prepare(sql).bind(...values).all<T>();
    this.rows += (result.meta as { rows_read?: number } | undefined)?.rows_read ?? 0;
    return result.results;
  }
  get today(): string {
    return utcDay(this.now);
  }
}

export type Player = {
  id: string;
  /** As this site shows it: the player's name, or `nameOf` their id while they have none. */
  name: string;
  /** False until the player chooses a name, which they do when they start or join a league (WM, 20 Dec 2026). */
  named: boolean;
  name_kind: 'madeup' | 'own';
  terms_version: number;
  terms_accepted_at: string;
  created_at: string;
  name_changed_at: string | null;
  reported: number;
  last_seen_day: string;
  /** 1 for WM's own accounts: left out of every total, and hidden in Accounts. */
  is_mine: number;
};

/**
 * What an account is called here: its player's name, or "Player" and the first 8 characters of its id until they choose
 * one (WM, 20 Dec 2026: no name is asked for on joining). The whole id is on the account's own page.
 */
export const nameOf = (id: string, name: string): string => name || `Player ${id.slice(0, 8)}`;

export const players = async (r: Reader): Promise<Player[]> =>
  (
    await r.all<Omit<Player, 'named'>>(
      'SELECT id, name, name_kind, terms_version, terms_accepted_at, created_at, name_changed_at, reported, last_seen_day, is_mine FROM players ORDER BY created_at, id',
    )
  ).map((p) => ({ ...p, named: Boolean(p.name), name: nameOf(p.id, p.name) }));

const ownIds = (everyone: Player[]): Set<string> => new Set(everyone.filter((p) => p.is_mine).map((p) => p.id));

/**
 * The two tables of what testers send (migration 0007) may not be there yet: this site is deployed a few minutes
 * before the game's deploy applies its migrations, and stays up if that deploy fails. Until they are there, nothing
 * has been sent. Any other error is still one.
 */
const notThereYet = (error: unknown): boolean => /no such table: (feedback|question_reports)\b/.test(String(error instanceof Error ? error.message : error));
const sentSoFar = <T>(reading: Promise<T[]>): Promise<T[]> =>
  reading.catch((error: unknown) => {
    if (notThereYet(error)) return [];
    throw error;
  });

type EventRow = { id: number; player_id: string; at: string; kind: 'round' | 'error'; app_version: string; data: string };
/** From version 3 of the beta text (WM, 23 Dec 2026): how a round was set up and went. Older records have none of it. */
export type RoundDetail = { setup?: string; map?: string; medals?: number[]; hints?: number; skips?: number; hour?: number; back?: number } & Partial<Record<NextStep, boolean>>;
/** From the same version: more about an error. */
export type ErrorDetail = { where?: string; system?: string; asking?: string; offline?: boolean };
export type EventData = { mode?: string; scope?: string; score?: number; max?: number; questions?: number; seconds?: number; device?: string; message?: string; screen?: string } & RoundDetail & ErrorDetail;
export type PlayEvent = Omit<EventRow, 'data'> & { data: EventData };

/** What a column holds as JSON; nothing known where it can't be read. */
const json = <T extends object>(text: string): Partial<T> => {
  try {
    const value: unknown = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Partial<T>) : {};
  } catch {
    return {};
  }
};
const parsed = <T extends EventRow>(row: T): Omit<T, 'data'> & { data: EventData } => ({ ...row, data: json<EventData>(row.data) });

/** The help pages opened share their table with what was pressed (server/api/events.ts). */
const isPress = (what: string): what is Press => (PRESSES as readonly string[]).includes(what);

const EVENT = 'SELECT id, player_id, MIN(at, received_at) AS at, kind, app_version, data FROM events';
const eventsSince = async (r: Reader, day: string): Promise<PlayEvent[]> =>
  (await r.all<EventRow>(`${EVENT} WHERE received_at >= ?`, `${day}T00:00:00.000Z`)).map(parsed).filter((e) => e.at.slice(0, 10) >= day);

type DailyDay = { player_id: string; day: string };
type Unfinished = { player_id: string; round_id: string; mode: string; scope: string; questions: number; answered: number; started_at: string; updated_at: string; device: string; app_version: string; data: string };
export const isAbandoned = (u: Pick<Unfinished, 'updated_at'>, now: number): boolean => now - Date.parse(u.updated_at) >= ABANDONED_MS;

const said = (day: string): string => new Date(`${day}T00:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });

export const daysBack = (today: string, count: number): string[] => Array.from({ length: count }, (_, i) => addDays(today, i - count + 1));

// ---- Overview ------------------------------------------------------------------------------------

export type MeasureKey = 'active' | 'rounds' | 'abandoned' | 'dailies' | 'dailyWorld' | 'dailyChina' | 'posted' | 'joined' | 'left' | 'errors' | 'errorAccounts';
/**
 * A figure for the last 7 days (`now`) and the 7 before (`before`), null where it wasn't counted yet. `days`: each of the
 * 28 days, oldest first, for the small charts. `bad`: more of it is worse.
 */
export type Measure = { key: MeasureKey; label: string; now: number | null; before: number | null; bad?: boolean; days: Array<number | null> };
/** `kind` says what sort of thing it is, so the list can be scanned by it. */
export type Attention = { kind: 'cleanup' | 'name' | 'mistake' | 'feedback' | 'error' | 'quiet' | 'stopped'; text: string; href: string | null };
/** How many accounts that played, then stopped, are listed one by one: the rest are counted in a last line. */
export const MOST_STOPPED = 5;
/**
 * What became of the join window (visits, not people). `from` is null until a full day has been counted. `policy`: visits
 * in which someone not in the beta opened the Data policy, whether or not they then joined (WM, 10 Dec 2026). `invite`
 * and `shared`: visits by someone not in the beta that began at a league's invitation or a shared result.
 */
export type SignUps = { from: string | null; shown: number; joined: number; notNow: number; leftUnanswered: number; policy: number; invite: number; shared: number };
export type Overview = { signUps: SignUps; accounts: number; own: number; measures: Measure[]; chart: Array<{ day: string; active: number }>; attention: Attention[] };

/**
 * The nightly clean-up (scripts/retention.sql, which GitHub runs at 03:17 UTC) leaves no flood-control row from before
 * yesterday, and the Data policy says those are "deleted within 3 days". Nothing else watches that it ran, and GitHub
 * switches a schedule off in a repository that has been quiet for 60 days. By this hour it should have run today.
 */
export const CLEAN_UP_BY_HOUR = 6;

/** The day of the oldest flood-control row, if the clean-up has missed a night; null if it hasn't. */
export const cleanUpMissed = (oldest: string | null | undefined, now: number): string | null => {
  if (!oldest) return null;
  const day = oldest.slice(0, 10);
  // Run today: nothing is left from before yesterday. Not due yet today: nothing from before the day before that.
  const due = new Date(now).getUTCHours() >= CLEAN_UP_BY_HOUR;
  return day < addDays(utcDay(now), due ? -1 : -2) ? day : null;
};

type Count = { day: string; what: string; count: number };
type Arrived = PlayEvent & { received_at: string };
/** Every row from before `until`, as it was read: nothing can still be added before it. */
type Kept<T> = { until: string; rows: T[] };

/**
 * What Overview has read today, kept in the running site's own memory so that a refresh reads only what has been recorded
 * since the one before. It used to read the last 28 days every time anything changed: about 17,000 rows a time for 30
 * accounts that record 20 things a day, out of the 5 million a day the game shares (reports/README.md).
 *
 * It holds nothing that isn't in the database, and is kept nowhere else. A new day starts it afresh, and so does
 * Cloudflare whenever it restarts the site, which it may at any time: the next refresh then reads the 28 days once, as
 * every refresh used to. An account that has gone is dropped from it at the next refresh.
 */
export type OverviewMemory = { day?: string; events?: Kept<Arrived>; dailies?: Kept<DailyDay>; counts?: Kept<Count> };

/**
 * A record is stamped with the server's own clock as it arrives (server/api/events.ts), so none can turn up later with
 * a stamp older than a request can last. After this long, what has been read is all there will ever be.
 */
export const SETTLED_MS = 5 * 60_000;
/** More records than this in the 28 days aren't kept (they'd crowd the 128 MB a Worker may use): each refresh reads them, as before. */
export const MOST_KEPT = 100_000;

/**
 * The rows from `start` on: those `kept` by an earlier refresh, and what has come since, which is all that's read. Rows
 * from before `settled` can no longer be joined by another, so they're kept for the next refresh.
 */
const keptAnd = async <T>(kept: Kept<T> | undefined, start: string, settled: string, when: (row: T) => string, read: (from: string) => Promise<T[]>): Promise<{ rows: T[]; keep: Kept<T> }> => {
  const fresh = await read(kept ? kept.until : start);
  const rows = kept ? [...kept.rows, ...fresh] : fresh;
  // A clock that has gone back (it shouldn't) settles nothing new.
  if (kept && settled <= kept.until) return { rows, keep: kept };
  return { rows, keep: { until: settled, rows: [...(kept?.rows ?? []), ...fresh.filter((row) => when(row) < settled)] } };
};

/** Where the last 7 days begin, today among them, for what is found by the time it was sent. */
const weekStartOf = (today: string): string => `${addDays(today, -6)}T00:00:00.000Z`;

/** Cheap to read: changes whenever Overview would. */
export const overviewMark = async (r: Reader): Promise<string> => {
  const read = (sent: boolean): Promise<Array<Record<string, unknown>>> =>
    r.all<Record<string, unknown>>(
      'SELECT (SELECT MAX(id) FROM events) AS e, (SELECT MAX(updated_at) FROM unfinished_rounds) AS u, ' +
        '(SELECT COUNT(*) FROM daily_scores WHERE day >= ?1) AS d, (SELECT SUM(count) FROM daily_counts WHERE day >= ?1) AS c, ' +
        // What a tester wrote or reported: the newest of each, which its index gives without reading the rest. And
        // how many reports the last 7 days have, a few rows found by their time: a question dealt with on Feedback
        // loses its reports, which the newest alone wouldn't show.
        (sent ? '(SELECT MAX(id) FROM feedback) AS f, (SELECT MAX(at) FROM question_reports) AS q, (SELECT COUNT(*) FROM question_reports WHERE at >= ?2) AS k, ' : '') +
        // One pass over the accounts, not three: this is asked every 30 seconds.
        'p, m, n FROM (SELECT SUM(reported) AS p, SUM(is_mine) AS m, COUNT(*) AS n FROM players)',
      addDays(r.today, -1),
      ...(sent ? [weekStartOf(r.today)] : []),
    );
  const [row] = await read(true).catch((error: unknown) => {
    if (notThereYet(error)) return read(false);
    throw error;
  });
  // Rounds become abandoned, and days pass, with nothing new recorded: so it changes each hour too.
  return [new Date(r.now).toISOString().slice(0, 13), row.e, row.u, row.d, row.c, row.f, row.q, row.k, row.p, row.m, row.n].join('|').replace(/[^\w|:.-]/g, '');
};

/** `memory`: what an earlier refresh read, if the site has kept it; it's brought up to date. Without one, everything is read. */
export const overview = async (r: Reader, memory?: OverviewMemory): Promise<Overview> => {
  const { today, now } = r;
  const start = addDays(today, -27);
  const yesterday = addDays(today, -1);
  const kept = memory?.day === today ? memory : {};
  const weekStart = weekStartOf(today);
  const [everyone, arrived, posts, unfinished, tallies, [first], [counters], written, mistakes] = await Promise.all([
    players(r),
    keptAnd(kept.events, `${start}T00:00:00.000Z`, new Date(now - SETTLED_MS).toISOString(), (e) => e.received_at, async (from) =>
      (await r.all<EventRow & { received_at: string }>('SELECT id, player_id, MIN(at, received_at) AS at, received_at, kind, app_version, data FROM events WHERE received_at >= ?', from)).map(parsed),
    ),
    // A Daily is posted on its own day or, in the first hour, the day after (server/time.ts): never later than that.
    keptAnd(kept.dailies, start, yesterday, (d) => d.day, (from) => r.all<DailyDay>('SELECT player_id, day FROM daily_scores WHERE day >= ?', from)),
    // Not kept: these change and go as rounds are taken up again or finished.
    r.all<{ player_id: string; updated_at: string }>('SELECT player_id, updated_at FROM unfinished_rounds WHERE updated_at >= ?', start),
    // Only the server's own day is ever added to (server/api/context.ts).
    keptAnd(kept.counts, start, yesterday, (c) => c.day, (from) => r.all<Count>('SELECT day, what, count FROM daily_counts WHERE day >= ?', from)),
    // Stops at the first day counted. MIN(day) read every row of the table.
    r.all<{ day: string }>("SELECT day FROM daily_counts WHERE what = 'shown' ORDER BY day LIMIT 1"),
    r.all<{ oldest: string | null }>('SELECT MIN(window_start) AS oldest FROM rate_counters'),
    // Sent in the last 7 days, by the server's clock. Few, and found by their time, so they aren't kept.
    sentSoFar(r.all<{ player_id: string }>('SELECT player_id FROM feedback WHERE at >= ?', weekStart)),
    sentSoFar(r.all<{ player_id: string; mode: string; scope: string; place: string; asking: string }>('SELECT player_id, mode, scope, place, asking FROM question_reports WHERE at >= ?', weekStart)),
  ]);
  const own = ownIds(everyone);
  const accounts = everyone.filter((p) => !own.has(p.id));
  // Leaving the beta deletes an account and everything of its in one go, so a row with no account has just had it
  // deleted: it isn't counted, whether it was read now or kept from before.
  const counting = new Set(accounts.map((p) => p.id));
  const not = <T extends { player_id: string }>(rows: T[]): T[] => rows.filter((x) => counting.has(x.player_id));
  if (memory) {
    const there = new Set(everyone.map((p) => p.id));
    const still = <T extends { player_id: string }>(keep: Kept<T>): Kept<T> => ({ until: keep.until, rows: keep.rows.filter((x) => there.has(x.player_id)) });
    Object.assign(memory, { day: today, events: arrived.keep.rows.length > MOST_KEPT ? undefined : still(arrived.keep), dailies: still(posts.keep), counts: tallies.keep });
  }
  const events = arrived.rows.filter((e) => e.at.slice(0, 10) >= start);
  const [dailies, counts] = [posts.rows, tallies.rows];
  const rounds = not(events).filter((e) => e.kind === 'round');
  const errors = not(events).filter((e) => e.kind === 'error');
  const posted = not(dailies);
  // Whether there are players enough for the public boards (README, "The public boards").
  const finishedDailies = (scope: string): string[] => rounds.filter((e) => e.data.mode === 'daily' && e.data.scope === scope).map((e) => e.at.slice(0, 10));
  const abandoned = not(unfinished).filter((u) => isAbandoned(u, now));

  const activeOn = new Map<string, Set<string>>();
  for (const [player, day] of [...rounds.map((e) => [e.player_id, e.at.slice(0, 10)]), ...posted.map((d) => [d.player_id, d.day])]) {
    const set = activeOn.get(day) ?? new Set<string>();
    activeOn.set(day, set.add(player));
  }
  const errorsOn = new Map<string, Set<string>>();
  for (const e of errors) errorsOn.set(e.at.slice(0, 10), (errorsOn.get(e.at.slice(0, 10)) ?? new Set<string>()).add(e.player_id));
  const weeks = [0, 7].map((ago) => ({ from: addDays(today, -6 - ago), to: addDays(today, -ago) }));
  const window = daysBack(today, 28);
  const between = (from: string, to: string): string[] => window.filter((d) => d >= from && d <= to);
  type Options = { bad?: boolean; sinceCounting?: boolean };
  const measure = (key: MeasureKey, label: string, day: (day: string) => number, week: (from: string, to: string) => number, options: Options): Measure => {
    const counting = (d: string): boolean => !(options.sinceCounting && d < COUNTING_SINCE);
    const [a, b] = weeks.map(({ from, to }) => (counting(to) ? week(from, to) : null));
    return { key, label, now: a, before: b, bad: options.bad, days: window.map((d) => (counting(d) ? day(d) : null)) };
  };
  /** Things that add up: a week is the sum of its days. */
  const summed = (key: MeasureKey, label: string, perDay: Map<string, number>, options: Options = {}): Measure =>
    measure(key, label, (d) => perDay.get(d) ?? 0, (from, to) => between(from, to).reduce((n, d) => n + (perDay.get(d) ?? 0), 0), options);
  /** Accounts: one that turns up on two days of a week is still one account that week. */
  const distinct = (key: MeasureKey, label: string, on: Map<string, Set<string>>, options: Options = {}): Measure =>
    measure(key, label, (d) => on.get(d)?.size ?? 0, (from, to) => new Set(between(from, to).flatMap((d) => [...(on.get(d) ?? [])])).size, options);
  const tally = (days: string[]): Map<string, number> => {
    const perDay = new Map<string, number>();
    for (const d of days) perDay.set(d, (perDay.get(d) ?? 0) + 1);
    return perDay;
  };
  const counted = (what: string): Map<string, number> => {
    const perDay = new Map<string, number>();
    for (const c of counts) if (c.what === what) perDay.set(c.day, (perDay.get(c.day) ?? 0) + Number(c.count));
    return perDay;
  };

  const attention: Attention[] = [];
  const uncleaned = cleanUpMissed(counters?.oldest, now);
  if (uncleaned) {
    attention.push({ kind: 'cleanup', text: `The nightly clean-up hasn’t run. The codes kept to stop flooding go back to ${said(uncleaned)}, and the Data policy says they’re deleted within 3 days. Run “Beta clean-up” under Actions on GitHub.`, href: null });
  }
  const reported = accounts.filter((p) => p.reported);
  for (const p of reported) attention.push({ kind: 'name', text: `The name “${p.name}” has been reported, and is hidden on the boards.`, href: `/account/${p.id}` });
  // What testers sent this week: how many, and where to read them. A question two of them reported is one question.
  const wrong = new Set(not(mistakes).map(questionKey)).size;
  if (wrong) attention.push({ kind: 'mistake', text: `A mistake has been reported in ${wrong === 1 ? '1 question' : `${wrong} questions`} in the last 7 days.`, href: '/feedback#mistakes' });
  const pieces = not(written).length;
  if (pieces) attention.push({ kind: 'feedback', text: `${pieces === 1 ? '1 piece' : `${pieces} pieces`} of feedback in the last 7 days.`, href: '/feedback' });
  const earlier = new Set(errors.filter((e) => e.at.slice(0, 10) < weeks[0].from).map((e) => e.data.message));
  for (const g of groupErrors(errors.filter((e) => e.at.slice(0, 10) >= weeks[0].from)).slice(0, 3)) {
    attention.push({ kind: 'error', text: `${earlier.has(g.message) ? 'Error' : 'New error'} this week, ${times(g.count)}: ${g.message}`, href: '/errors' });
  }
  const lastActive = [...activeOn].filter(([, set]) => set.size).map(([d]) => d).sort().at(-1);
  if (accounts.length && (!lastActive || lastActive < addDays(today, -1))) {
    attention.push({ kind: 'quiet', text: lastActive ? `Nobody has played since ${said(lastActive)}.` : 'Nobody has played in the last 28 days.', href: null });
  }
  // Played on three days or more, then nothing for a week. Whoever stopped most lately comes first; past a few, the
  // rest are counted, so that a long list of them can't push an error or a reported name out of sight.
  const playedOn = new Map<string, string[]>();
  for (const [day, set] of activeOn) for (const id of set) playedOn.set(id, [...(playedOn.get(id) ?? []), day]);
  const stopped = accounts
    .map((p) => ({ p, days: (playedOn.get(p.id) ?? []).sort() }))
    .filter(({ days }) => days.length >= 3 && days[days.length - 1] < weeks[0].from)
    .sort((a, b) => b.days[b.days.length - 1].localeCompare(a.days[a.days.length - 1]));
  for (const { p, days } of stopped.slice(0, MOST_STOPPED)) attention.push({ kind: 'stopped', text: `${p.name} played on ${days.length} days, but not since ${said(days[days.length - 1])}.`, href: `/account/${p.id}` });
  if (stopped.length > MOST_STOPPED) attention.push({ kind: 'stopped', text: `${stopped.length - MOST_STOPPED} more played on three days or more, then stopped. Accounts lists everyone by when they were last seen.`, href: '/accounts' });

  // From the day after counting began: that day's joins may be from before it.
  const since = first?.day ? [addDays(first.day, 1), start].sort()[1] : null;
  const from = since && since <= today ? since : null;
  const sum = (what: string): number => {
    const perDay = counted(what);
    return from ? between(from, today).reduce((n, d) => n + (perDay.get(d) ?? 0), 0) : 0;
  };
  const [shown, joined, notNow] = [sum('shown'), sum('joined'), sum('notnow')];

  return {
    signUps: { from, shown, joined, notNow, leftUnanswered: Math.max(0, shown - joined - notNow), policy: sum('policy'), invite: sum('invite'), shared: sum('shared') },
    accounts: accounts.length,
    own: own.size,
    measures: [
      distinct('active', 'Active accounts', activeOn),
      summed('rounds', 'Rounds finished', tally(rounds.map((e) => e.at.slice(0, 10)))),
      summed('abandoned', 'Rounds abandoned', tally(abandoned.map((u) => u.updated_at.slice(0, 10))), { bad: true, sinceCounting: true }),
      summed('dailies', 'Dailies finished', tally([...finishedDailies('world'), ...finishedDailies('china')])),
      summed('dailyWorld', 'Dailies finished, World', tally(finishedDailies('world'))),
      summed('dailyChina', 'Dailies finished, 中国', tally(finishedDailies('china'))),
      summed('posted', 'Dailies posted', tally(posted.map((d) => d.day))),
      summed('joined', 'Joined', counted('joined'), { sinceCounting: true }),
      summed('left', 'Left', counted('left'), { bad: true, sinceCounting: true }),
      summed('errors', 'Errors', tally(errors.map((e) => e.at.slice(0, 10))), { bad: true }),
      distinct('errorAccounts', 'Accounts with an error', errorsOn, { bad: true }),
    ],
    chart: daysBack(today, 28).map((day) => ({ day, active: activeOn.get(day)?.size ?? 0 })),
    attention,
  };
};

export const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

// ---- Errors --------------------------------------------------------------------------------------

export type ErrorGroup = { message: string; screen: string; count: number; players: string[]; versions: string[]; devices: string[]; systems: string[]; games: string[]; where: string; offline: number; first: string; last: string };

export const groupErrors = (errors: PlayEvent[]): ErrorGroup[] => {
  const groups = new Map<string, PlayEvent[]>();
  for (const e of errors) {
    const key = JSON.stringify([e.data.message, e.data.screen]);
    groups.set(key, [...(groups.get(key) ?? []), e]);
  }
  const unique = (values: Array<string | undefined>): string[] => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();
  return [...groups.values()]
    .map((list) => ({
      message: list[0].data.message || '(no message)',
      screen: list[0].data.screen || '(unknown)',
      count: list.length,
      players: unique(list.map((e) => e.player_id)),
      versions: unique(list.map((e) => e.app_version)),
      devices: unique(list.map((e) => e.data.device)),
      systems: unique(list.map((e) => e.data.system)),
      games: unique(list.map((e) => e.data.mode)),
      // Its place in the code changes with each version: the newest is the one to look at.
      where: [...list].sort((a, b) => b.at.localeCompare(a.at)).find((e) => e.data.where)?.data.where ?? '',
      offline: list.filter((e) => e.data.offline).length,
      first: list.map((e) => e.at).sort()[0],
      last: list.map((e) => e.at).sort().at(-1)!,
    }))
    .sort((a, b) => b.players.length - a.players.length || b.count - a.count || b.last.localeCompare(a.last));
};

/** An error met by people not in the beta: how often, and the last day it was. Nothing says who. */
export type EarlyError = { message: string; count: number; last: string };

export const errorsReport = async (r: Reader, days: number): Promise<{ groups: ErrorGroup[]; names: Map<string, string>; early: EarlyError[] }> => {
  const from = addDays(r.today, 1 - days);
  const [everyone, events, early] = await Promise.all([
    players(r),
    eventsSince(r, from),
    r.all<EarlyError>('SELECT message, SUM(count) AS count, MAX(day) AS last FROM early_errors WHERE day >= ? GROUP BY message ORDER BY count DESC, last DESC, message LIMIT 50', from),
  ]);
  const own = ownIds(everyone);
  return {
    groups: groupErrors(events.filter((e) => e.kind === 'error' && !own.has(e.player_id))),
    names: new Map(everyone.map((p) => [p.id, p.name])),
    early: early.map((e) => ({ ...e, count: Number(e.count) })),
  };
};

// ---- Accounts ------------------------------------------------------------------------------------

/**
 * `activeDays`: days in the period with a finished round or a posted Daily. `possibleDays`: how many days of the period
 * the account has existed, so that someone who joined on Monday isn't measured against a month.
 */
export type AccountRow = Player & { own: boolean; rounds: number; dailies: number; streak: number; leagues: number; device: string; version: string; activeDays: number; possibleDays: number };

/** Days in a row with a Daily sent, up to today or yesterday: it stands until a whole day is missed. At most the period's days. */
const streakOf = (sent: Set<string>, today: string): number => {
  const last = sent.has(today) ? today : addDays(today, -1);
  let n = 0;
  while (sent.has(addDays(last, -n))) n += 1;
  return n;
};

export const accounts = async (r: Reader, days: number): Promise<AccountRow[]> => {
  const from = addDays(r.today, 1 - days);
  const [everyone, events, dailies, leagues] = await Promise.all([
    players(r),
    eventsSince(r, from),
    r.all<DailyDay>('SELECT player_id, day FROM daily_scores WHERE day >= ? ORDER BY day', from),
    r.all<{ player_id: string; n: number }>('SELECT player_id, COUNT(*) AS n FROM league_members GROUP BY player_id'),
  ]);
  return everyone.map((p) => {
    const mine = events.filter((e) => e.player_id === p.id).sort((a, b) => a.at.localeCompare(b.at));
    const posts = dailies.filter((d) => d.player_id === p.id);
    const first = [p.created_at.slice(0, 10), from].sort()[1];
    const activeDays = new Set([...mine.filter((e) => e.kind === 'round').map((e) => e.at.slice(0, 10)), ...posts.map((d) => d.day)]).size;
    return {
      ...p,
      own: Boolean(p.is_mine),
      activeDays,
      // Never fewer than it was active on: a device whose clock is behind, or yesterday's Daily posted in the hour after
      // midnight, puts a day before the account's first.
      possibleDays: Math.max(1, activeDays, Math.round((Date.parse(r.today) - Date.parse(first)) / DAY_MS) + 1),
      rounds: mine.filter((e) => e.kind === 'round').length,
      dailies: posts.length,
      streak: streakOf(new Set(posts.map((d) => d.day)), r.today),
      leagues: Number(leagues.find((l) => l.player_id === p.id)?.n ?? 0),
      device: mine.at(-1)?.data.device ?? '',
      version: mine.at(-1)?.app_version ?? '',
    };
  });
};

// ---- One account ---------------------------------------------------------------------------------

export type DailyQuestionRow = { asked: string; kind: string; answer: string; points: number | null; hint: boolean; seconds: number | null };
export type Entry =
  | { type: 'round'; at: string; mode: string; scope: string; score: number; max: number; questions: number; seconds: number; device: string; version: string; detail: RoundDetail }
  | { type: 'unfinished'; at: string; mode: string; scope: string; answered: number; questions: number; abandoned: boolean; device: string; version: string; detail: RoundDetail; asking: string; left: string }
  | { type: 'daily'; at: string; day: string; scope: string; score: number; max: number; seconds: number | null; rows: DailyQuestionRow[] }
  | { type: 'error'; at: string; message: string; screen: string; device: string; version: string; mode: string; detail: ErrorDetail }
  | { type: 'open'; at: string; what: string; screen: string; before: boolean }
  | { type: 'press'; at: string; what: Press }
  | { type: 'visit'; at: string; seconds: number; device: string; version: string; detail: VisitDetail }
  | { type: 'feedback'; at: string; text: string; device: string; version: string }
  | { type: 'mistake'; at: string; mode: string; scope: string; place: string; asking: string; note: string; device: string; version: string }
  | { type: 'account'; at: string; text: string };

/** A visit, as src/beta/visitRecord.ts sends it. */
export type VisitDetail = Partial<Pick<VisitEvent, 'home' | 'via' | 'offline' | 'language' | 'screens' | 'settings' | 'loads' | 'problems'>>;

/**
 * An account can be deleted (src/actions.ts) once it hasn't been seen for this many days: the same 30 as a league, which
 * stops listing it then (LEAGUE_UNSEEN_DAYS in server/api/leagues.ts).
 */
export const DELETE_UNSEEN_DAYS = 30;

/** Another account with the same name, in the same league, seen more recently: usually one person who moved on. */
export type Twin = { id: string; name: string; last_seen_day: string; league: string };

/** Why an account may be deleted; null when it may not: it's WM's own, or someone may still be using it. */
export type Deletable = { why: 'unseen' } | { why: 'duplicate'; twin: Twin } | null;

export const deletable = async (r: Reader, player: Pick<Player, 'id' | 'is_mine' | 'last_seen_day'>): Promise<Deletable> => {
  if (player.is_mine) return null;
  if (player.last_seen_day < addDays(r.today, -DELETE_UNSEEN_DAYS)) return { why: 'unseen' };
  const [twin] = await r.all<Twin>(
    'SELECT p.id, p.name, p.last_seen_day, l.name AS league FROM players me JOIN league_members mine ON mine.player_id = me.id ' +
      'JOIN league_members other ON other.league_id = mine.league_id AND other.player_id <> me.id ' +
      'JOIN players p ON p.id = other.player_id JOIN leagues l ON l.id = mine.league_id ' +
      'WHERE me.id = ? AND lower(trim(p.name)) = lower(trim(me.name)) AND p.last_seen_day > me.last_seen_day ORDER BY p.last_seen_day DESC, p.id LIMIT 1',
    player.id,
  );
  return twin ? { why: 'duplicate', twin } : null;
};

export type Account = { player: Player; own: boolean; previous: Player | null; next: Player | null; entries: Entry[]; activeDays: Set<string>; reports: number; leagues: string[]; deletable: Deletable };

type Answer = { dimension: string; input?: { text?: string; number?: number; point?: [number, number]; pickedId?: string }; hintUsed?: boolean; seconds?: number };
type Question = { dimension: string; id: string; name: string };

const list = <T>(text: string | null): T[] => {
  try {
    const value: unknown = JSON.parse(text ?? '[]');
    return Array.isArray(value) ? (value as T[]) : [];
  } catch {
    return [];
  }
};

const answerText = (answer: Answer | undefined, question: Question | undefined): string => {
  const input = answer?.input ?? {};
  if (typeof input.text === 'string') return input.text.trim() ? `“${input.text}”` : '(blank)';
  if (typeof input.number === 'number') return input.number.toLocaleString('en-GB');
  if (Array.isArray(input.point)) {
    const [lng, lat] = input.point;
    return `pin at ${Math.abs(lat).toFixed(1)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lng).toFixed(1)}°${lng < 0 ? 'W' : 'E'}`;
  }
  if (input.pickedId) return input.pickedId === question?.id ? 'picked the right one' : `picked ${input.pickedId}`;
  return '(no answer)';
};

type DailyRow = { scope: string; day: string; score: number; max: number; per_question: string; answers: string; seconds: number | null; posted_at: string; questions: string | null };

const dailyEntry = (d: DailyRow): Entry => {
  const questions = list<Question>(d.questions);
  const points = list<number>(d.per_question);
  return {
    type: 'daily',
    at: d.posted_at,
    day: d.day,
    scope: d.scope,
    score: d.score,
    max: d.max,
    seconds: d.seconds,
    rows: list<Answer>(d.answers).map((a, i) => ({
      asked: questions[i]?.name ?? '(not recorded)',
      kind: a.dimension,
      answer: answerText(a, questions[i]),
      points: points[i] ?? null,
      hint: Boolean(a.hintUsed),
      seconds: a.seconds ?? null,
    })),
  };
};

export const account = async (r: Reader, id: string): Promise<Account | null> => {
  const everyone = await players(r);
  const index = everyone.findIndex((p) => p.id === id);
  if (index < 0) return null;
  const player = everyone[index];
  const [events, dailies, unfinished, opens, visits, leagues, [reports], canDelete, written, mistakes] = await Promise.all([
    r.all<EventRow>(`${EVENT} WHERE player_id = ?`, id),
    r.all<DailyRow>(
      'SELECT s.scope, s.day, s.score, s.max, s.per_question, s.answers, s.seconds, s.posted_at, q.questions FROM daily_scores s ' +
        'LEFT JOIN daily_questions q ON q.scope = s.scope AND q.day = s.day WHERE s.player_id = ?',
      id,
    ),
    r.all<Unfinished>('SELECT * FROM unfinished_rounds WHERE player_id = ?', id),
    r.all<{ at: string; what: string; screen: string; before_joining: number }>('SELECT MIN(at, received_at) AS at, what, screen, before_joining FROM opens WHERE player_id = ?', id),
    r.all<{ at: string; seconds: number; data: string; device: string; app_version: string }>('SELECT MIN(at, received_at) AS at, seconds, data, device, app_version FROM visits WHERE player_id = ?', id),
    r.all<{ name: string; joined_at: string; owner_id: string | null }>('SELECT l.name, m.joined_at, l.owner_id FROM league_members m JOIN leagues l ON l.id = m.league_id WHERE m.player_id = ?', id),
    r.all<{ n: number }>('SELECT COUNT(*) AS n FROM name_reports WHERE player_id = ?', id),
    deletable(r, player),
    // The later first, so that of two sent in the same instant the later stays first once sorted by time below.
    sentSoFar(r.all<SaidRow>(`${SAID} WHERE player_id = ? ORDER BY id DESC`, id)),
    sentSoFar(r.all<MistakeRow>(`${MISTAKE} WHERE player_id = ?`, id)),
  ]);
  const entries: Entry[] = [
    ...events.map(parsed).map((e): Entry => {
      const common = { at: e.at, device: e.data.device ?? '', version: e.app_version };
      return e.kind === 'error'
        ? { type: 'error', ...common, message: e.data.message || '(no message)', screen: e.data.screen ?? '', mode: e.data.mode ?? '', detail: e.data }
        : { type: 'round', ...common, mode: e.data.mode ?? '', scope: e.data.scope ?? '', score: e.data.score ?? 0, max: e.data.max ?? 0, questions: e.data.questions ?? 0, seconds: e.data.seconds ?? 0, detail: e.data };
    }),
    ...dailies.map(dailyEntry),
    ...unfinished.map((u): Entry => {
      const detail = json<RoundDetail & { asking?: string; left?: string }>(u.data);
      return { type: 'unfinished', at: u.started_at, mode: u.mode, scope: u.scope, answered: u.answered, questions: u.questions, abandoned: isAbandoned(u, r.now), device: u.device, version: u.app_version, detail, asking: detail.asking ?? '', left: detail.left ?? '' };
    }),
    ...opens.map((o): Entry => (isPress(o.what) ? { type: 'press', at: o.at, what: o.what } : { type: 'open', at: o.at, what: o.what, screen: o.screen, before: Boolean(o.before_joining) })),
    ...visits.map((v): Entry => ({ type: 'visit', at: v.at, seconds: v.seconds, device: v.device, version: v.app_version, detail: json<VisitDetail>(v.data) })),
    ...written.map((f): Entry => ({ type: 'feedback', at: f.at, text: f.text, device: f.device, version: f.app_version })),
    ...mistakes.map((m): Entry => ({ type: 'mistake', at: m.at, mode: m.mode, scope: m.scope, place: m.place, asking: m.asking, note: m.note, device: m.device, version: m.app_version })),
    ...leagues.map((l): Entry => ({ type: 'account', at: l.joined_at, text: l.owner_id === id ? `Started the league “${l.name}”` : `Joined the league “${l.name}”` })),
    { type: 'account', at: player.created_at, text: 'Joined the beta' },
  ];
  if (player.terms_accepted_at > player.created_at) entries.push({ type: 'account', at: player.terms_accepted_at, text: `Accepted version ${player.terms_version} of the beta text` });
  if (player.name_changed_at) entries.push({ type: 'account', at: player.name_changed_at, text: 'Last changed their name' });
  entries.sort((a, b) => b.at.localeCompare(a.at));
  const activeDays = new Set(entries.flatMap((e) => (e.type === 'round' ? [e.at.slice(0, 10)] : e.type === 'daily' ? [e.day] : [])));
  const others = (list: Player[]): Player[] => list.filter((p) => !p.is_mine);
  return { player, own: Boolean(player.is_mine), previous: others(everyone.slice(0, index)).at(-1) ?? null, next: others(everyone.slice(index + 1))[0] ?? null, entries, activeDays, reports: Number(reports?.n ?? 0), leagues: leagues.map((l) => l.name), deletable: canDelete };
};

// ---- Feedback ------------------------------------------------------------------------------------
//
// What testers send in their own words (server/api/feedback.ts): feedback written in Settings, and a mistake reported
// in a question from an answer's window. Both are kept under the player, for 12 months at most, so everything there is
// is read: a tester may send 10 pieces of feedback and report 40 questions a day, and few send any.

type SaidRow = { id: number; player_id: string; at: string; text: string; device: string; app_version: string };
type MistakeRow = { player_id: string; mode: string; scope: string; place: string; asking: string; note: string; at: string; device: string; app_version: string };
const SAID = 'SELECT id, player_id, at, text, device, app_version FROM feedback';
const MISTAKE = 'SELECT player_id, mode, scope, place, asking, note, at, device, app_version FROM question_reports';
/** One question: a game, a map, a place and a kind of question. */
const questionKey = (q: { mode: string; scope: string; place: string; asking: string }): string => JSON.stringify([q.mode, q.scope, q.place, q.asking]);

/** A piece of feedback, and whose it is. */
export type Said = { id: number; player: string; name: string; at: string; text: string; device: string; version: string };
/** Someone who reported a question: `note` is '' if they left it empty. */
export type Reporter = { player: string; name: string; at: string; note: string; device: string; version: string };
/** A question reported, with everyone who reported it, the latest first. `last`: when the latest did. */
export type Reported = { mode: string; scope: string; place: string; asking: string; last: string; reporters: Reporter[] };
/**
 * `said` and `reported` are the newest first. `senders`: the accounts that wrote or reported anything, of the
 * `accounts` in the beta. WM's own accounts (`own` of them) are left out of all of it.
 */
export type Feedback = { said: Said[]; reported: Reported[]; senders: number; accounts: number; own: number };

export const feedback = async (r: Reader): Promise<Feedback> => {
  const [everyone, written, mistakes] = await Promise.all([players(r), sentSoFar(r.all<SaidRow>(SAID)), sentSoFar(r.all<MistakeRow>(MISTAKE))]);
  const own = ownIds(everyone);
  // Leaving the beta deletes an account and everything it sent in one go: a row with no account has just lost it.
  const names = new Map(everyone.filter((p) => !own.has(p.id)).map((p) => [p.id, p.name]));
  const counted = <T extends { player_id: string }>(rows: T[]): T[] => rows.filter((row) => names.has(row.player_id));
  const pieces = counted(written)
    .map((f): Said => ({ id: f.id, player: f.player_id, name: names.get(f.player_id)!, at: f.at, text: f.text, device: f.device, version: f.app_version }))
    .sort((a, b) => b.at.localeCompare(a.at) || b.id - a.id);
  const reported = [...grouped(counted(mistakes), questionKey).values()]
    .map((group): Reported => {
      const reporters = group
        .map((m): Reporter => ({ player: m.player_id, name: names.get(m.player_id)!, at: m.at, note: m.note, device: m.device, version: m.app_version }))
        .sort((a, b) => b.at.localeCompare(a.at) || a.player.localeCompare(b.player));
      const { mode, scope, place, asking } = group[0];
      return { mode, scope, place, asking, last: reporters[0].at, reporters };
    })
    .sort((a, b) => b.last.localeCompare(a.last) || b.reporters.length - a.reporters.length || questionKey(a).localeCompare(questionKey(b)));
  return { said: pieces, reported, senders: new Set([...pieces.map((f) => f.player), ...reported.flatMap((q) => q.reporters.map((who) => who.player))]).size, accounts: names.size, own: own.size };
};

// ---- Questions -----------------------------------------------------------------------------------
//
// What the answers add up to, for one game on one map: the totals of server/api/totals.ts, which are kept under no
// player. A total has no day either, so there is no "last 7 days" here: everything since the totals began, under the
// rules of now (ANSWER_RULES).
//
// Each page reads one game's rows on one map and nothing else: the tables are in that order, so the database reads
// only those (it counts every row read against the day's allowance, which the game shares).

/** A place's line, and a wrong place picked, are listed only from this many answers: fewer could be one player's. */
export const FEWEST_LISTED = 5;

type TotalRow = { level: string; place: string; asking: string; marks: number; took: number; hint: number; how: string; count: number };
type PickRow = { place: string; asking: string; picked: string; count: number };
type ReviewRow = { asking: string; days: number; remembered: number; count: number };

/**
 * Answers added up. `marks`: all their marks together, and `byMarks` how many answers had each mark, 0 to 10. `none`
 * has the skipped ones in it. `took`: how many took each band of seconds (TIME_EDGES), and `timed` how many of those
 * there are: an answer skipped before it could be given has no time.
 */
export type Tally = { answers: number; marks: number; byMarks: number[]; full: number; none: number; skipped: number; hints: number; over: number; under: number; took: number[]; timed: number };
const BANDS = TIME_EDGES.length + 1;
const tally = (rows: TotalRow[]): Tally => {
  const t: Tally = { answers: 0, marks: 0, byMarks: Array.from({ length: MARK_MAX + 1 }, () => 0), full: 0, none: 0, skipped: 0, hints: 0, over: 0, under: 0, took: Array.from({ length: BANDS }, () => 0), timed: 0 };
  for (const row of rows) {
    const n = Number(row.count);
    t.answers += n;
    t.marks += n * row.marks;
    if (Number.isInteger(row.marks) && row.marks >= 0 && row.marks <= MARK_MAX) t.byMarks[row.marks] += n;
    if (row.marks >= MARK_MAX) t.full += n;
    if (row.marks === 0) t.none += n;
    if (row.how === 'skip') t.skipped += n;
    if (row.how === 'over') t.over += n;
    if (row.how === 'under') t.under += n;
    if (row.hint) t.hints += n;
    if (Number.isInteger(row.took) && row.took >= 0 && row.took < BANDS) {
      t.took[row.took] += n;
      t.timed += n;
    }
  }
  return t;
};

/** The band of seconds half of the timed answers were within; -1 if none was timed. */
export const middleBand = (t: Pick<Tally, 'took' | 'timed'>): number => {
  let seen = 0;
  return t.timed ? t.took.findIndex((n) => (seen += n) * 2 >= t.timed) : -1;
};

const grouped = <T>(rows: T[], key: (row: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = groups.get(k);
    if (group) group.push(row);
    else groups.set(k, [row]);
  }
  return groups;
};

export type WrongPick = { place: string; asking: string; picked: string; count: number };
/** One place for one kind of question. `picked`: the wrong places given instead, the most frequent first. */
export type PlaceTally = Tally & { place: string; asking: string; picked: WrongPick[] };
export type Questions = {
  game: string;
  scope: string;
  /** The level and the kind of question asked for; '' is every one. */
  level: string;
  kind: string;
  /** The levels and kinds this game has answers at, on this map. */
  levels: string[];
  asked: string[];
  /** Everything at that level and of that kind, and how many places it's about. */
  all: Tally;
  places: number;
  /** At that level, each kind; of that kind, each level. */
  kinds: Array<Tally & { asking: string }>;
  byLevel: Array<Tally & { level: string }>;
  /** Every place and kind with enough answers to list, and how many have too few. */
  lines: PlaceTally[];
  few: number;
  /** Wrong places given often enough to list, the most frequent first. Not by level: the totals don't keep it. */
  mixed: WrongPick[];
  /** Review: by how long since the place was last asked (DAY_EDGES). */
  review: Array<{ days: number; remembered: number; forgotten: number }>;
  /** When these totals were read: now, or up to TOTALS_KEPT_MS ago. */
  readAt: number;
};

/**
 * A game's totals as they were read, kept for this long: choosing a level, a kind or another order then reads nothing.
 * Like Overview's memory, it lasts only as long as Cloudflare keeps this copy of the site running.
 */
export const TOTALS_KEPT_MS = 5 * 60_000;
type KeptTotals = { at: number; answers: TotalRow[]; picks: PickRow[]; reviews: ReviewRow[] };
export type Memory = OverviewMemory & { totals?: Map<string, KeptTotals> };

const KIND_ORDER = ['outline', 'location', 'capital', 'population', 'area', 'chineseName'];
const LEVEL_ORDER = ['upright', 'rotated', 'easy', 'medium', 'hard', 'advanced', 'borderless'];
const inOrder = (order: string[]) => (a: string, b: string): number => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99) || a.localeCompare(b);

const readTotals = async (r: Reader, game: string, scope: string): Promise<KeptTotals> => {
  const [answers, picks, reviews] = await Promise.all([
    r.all<TotalRow>('SELECT level, place, asking, marks, took, hint, how, count FROM answer_totals WHERE rules = ? AND mode = ? AND scope = ?', ANSWER_RULES, game, scope),
    r.all<PickRow>('SELECT place, asking, picked, count FROM pick_totals WHERE rules = ? AND mode = ? AND scope = ?', ANSWER_RULES, game, scope),
    game === 'review' ? r.all<ReviewRow>('SELECT asking, days, remembered, SUM(count) AS count FROM review_totals WHERE rules = ? AND scope = ? GROUP BY asking, days, remembered', ANSWER_RULES, scope) : Promise.resolve([]),
  ]);
  return { at: r.now, answers, picks, reviews };
};

/** `level`, `kind`: '' for every one. `memory`: what an earlier request read, if the site has kept it. */
export const questions = async (r: Reader, game: string, scope: string, level: string, kind: string, memory?: Memory): Promise<Questions> => {
  const key = `${game} ${scope}`;
  const kept = memory?.totals?.get(key);
  const inDate = (held: KeptTotals): boolean => r.now - held.at >= 0 && r.now - held.at < TOTALS_KEPT_MS;
  const fresh = kept && inDate(kept) ? kept : await readTotals(r, game, scope);
  if (memory && fresh !== kept) {
    // What's out of date goes. No more is held than a Worker's memory should (MOST_KEPT, over every game kept): past
    // that the other games go, and a game too large by itself is read at every request.
    const totals = (memory.totals ??= new Map());
    const size = (held: KeptTotals): number => held.answers.length + held.picks.length;
    for (const [name, held] of totals) if (name === key || !inDate(held)) totals.delete(name);
    if ([...totals.values()].reduce((n, held) => n + size(held), size(fresh)) > MOST_KEPT) totals.clear();
    if (size(fresh) <= MOST_KEPT) totals.set(key, fresh);
  }
  const { answers, picks, reviews } = fresh;
  const levels = [...new Set(answers.map((row) => row.level).filter(Boolean))].sort(inOrder(LEVEL_ORDER));
  const asked = [...new Set(answers.map((row) => row.asking))].sort(inOrder(KIND_ORDER));
  const atLevel = levels.includes(level) ? level : '';
  const ofKind = asked.includes(kind) ? kind : '';
  const thisLevel = atLevel ? answers.filter((row) => row.level === atLevel) : answers;
  const thisKind = ofKind ? answers.filter((row) => row.asking === ofKind) : answers;
  const rows = ofKind ? thisLevel.filter((row) => row.asking === ofKind) : thisLevel;
  const mostFirst = (a: WrongPick, b: WrongPick): number => b.count - a.count || a.place.localeCompare(b.place) || a.asking.localeCompare(b.asking) || a.picked.localeCompare(b.picked);
  const mixed = picks.map((pick) => ({ ...pick, count: Number(pick.count) })).filter((pick) => pick.count >= FEWEST_LISTED && (!ofKind || pick.asking === ofKind)).sort(mostFirst);
  const wrong = grouped(mixed, (pick) => `${pick.place} ${pick.asking}`);
  const byPlace = [...grouped(rows, (row) => `${row.place} ${row.asking}`).values()].map((group) => ({ ...tally(group), place: group[0].place, asking: group[0].asking }));
  return {
    game,
    scope,
    level: atLevel,
    kind: ofKind,
    levels,
    asked,
    all: tally(rows),
    places: new Set(rows.map((row) => row.place)).size,
    kinds: [...grouped(thisLevel, (row) => row.asking).entries()].map(([asking, group]) => ({ ...tally(group), asking })).sort((a, b) => inOrder(KIND_ORDER)(a.asking, b.asking)),
    byLevel: [...grouped(thisKind.filter((row) => row.level), (row) => row.level).entries()].map(([name, group]) => ({ ...tally(group), level: name })).sort((a, b) => inOrder(LEVEL_ORDER)(a.level, b.level)),
    lines: byPlace.filter((line) => line.answers >= FEWEST_LISTED).map((line) => ({ ...line, picked: wrong.get(`${line.place} ${line.asking}`) ?? [] })),
    few: byPlace.filter((line) => line.answers < FEWEST_LISTED).length,
    mixed,
    review: Array.from({ length: DAY_EDGES.length + 1 }, (_, days) => {
      const of = (remembered: number): number => reviews.filter((row) => row.days === days && Number(row.remembered) === remembered && (!ofKind || row.asking === ofKind)).reduce((n, row) => n + Number(row.count), 0);
      return { days, remembered: of(1), forgotten: of(0) };
    }).filter((line) => line.remembered + line.forgotten > 0),
    readAt: fresh.at,
  };
};
