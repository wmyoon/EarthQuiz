// The reports site (reports/): who it lets in, that its pages only read and its buttons change only what they say,
// that testers' text is only ever text, and that its figures are right. Run by scripts/run-tests.ts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isAllowed, keyStore } from '../../reports/src/access.ts';
import { handleReports, type Site } from '../../reports/src/app.ts';
import { CSS } from '../../reports/src/assets.ts';
import { setMine } from '../../reports/src/actions.ts';
import { accounts, account, cleanUpMissed, DELETE_UNSEEN_DAYS, feedback, FEWEST_LISTED, middleBand, MOST_KEPT, overview, questions, Reader, SETTLED_MS, TOTALS_KEPT_MS, type Memory, type Overview, type OverviewMemory } from '../../reports/src/data.ts';
import { FEEDBACK_LISTED, MISTAKES_LISTED, PLACES_LISTED } from '../../reports/src/pages.ts';
import { placeFact, placeName } from '../../reports/src/places.ts';
import { sampleDb, sampleId } from '../../reports/sample.ts';
import chinaFacts from '../../public/data/china-facts.json';
import worldFacts from '../../public/data/world-facts.json';
import { ANSWER_RULES, GAME_NAMES, NEXT_STEPS, PRESSES, SCREENS, SYSTEMS, WAYS_IN } from '../../src/api/contract.ts';
import type { FactsFile } from '../../src/data/facts.ts';
import { capitalsOf } from '../../src/engine/capitals.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import { LEAGUE_UNSEEN_DAYS } from '../../server/api/leagues.ts';
import { deletePlayer } from '../../server/deletePlayer.ts';
import type { D1Value } from '../../server/types.ts';
import { NodeD1 } from './d1-shim.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};
const equal = <T>(actual: T, expected: T, message: string): void => {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error(`${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
};

const NOW = Date.parse('2027-01-20T12:00:00Z');
const SITE = 'https://reports.example.com';
// With a memory of its own, as the real site has: asked twice, the second Overview reads only what's new.
const site = (db: NodeD1 | undefined, more: Partial<Site> = {}): Site => ({ db, staging: false, now: NOW, allowed: async () => true, memory: {}, ...more });
const get = (where: string, s: Site, method = 'GET') => handleReports(new Request(SITE + where, { method }), s);
const PAGES = ['/', '/live', '/accounts', '/accounts?mine=1', '/accounts?sort=-rounds&q=a&days=90', '/errors', '/questions', '/questions?game=pinpoint&level=hard&sort=-answers&all=1', '/questions?game=review&kind=capital&sort=place', '/questions?game=nothing&scope=moon&level=x&kind=y&sort=z', '/feedback', '/feedback?all=written&all=mistakes', ...[...Array(10).keys()].map((i) => `/account/${sampleId(i)}`), `/account/${sampleId(1)}?type=daily&game=daily&scope=world&page=9`, `/account/${sampleId(7)}?type=mistake&scope=china`, '/account/ffffffffffffffff', '/nothing'];

/** As a round begun before migration 0005 stands: nothing is known of how it was set up, or left. */
const UNFINISHED = '(player_id, round_id, mode, scope, questions, answered, started_at, updated_at, device, app_version)';

/** A small database, every figure known. */
const small = (): { db: NodeD1; reader: Reader } => {
  const db = NodeD1.migrated();
  const player = (id: string, name: string): void => void db.sqlite.prepare('INSERT INTO players VALUES (?,?,?,?,2,?,?,NULL,0,?,?,0,NULL,0)').run(id, id, name, 'madeup', '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', '2027-01-20', name === 'Mine' ? 1 : 0);
  for (const [id, name] of [['a', 'Ann'], ['b', 'Bob'], ['m', 'Mine']]) player(id.repeat(16), name);
  const event = (id: string, at: string, kind: string, data: unknown, received = at): void => void db.sqlite.prepare('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,?,?,?)').run(id.repeat(16), at, received, kind, 'v1', JSON.stringify(data));
  const round = { mode: 'classic', scope: 'world', score: 10, max: 50, questions: 5, seconds: 9, device: 'phone' };
  event('a', '2027-01-20T08:00:00.000Z', 'round', round);
  event('a', '2027-01-14T08:00:00.000Z', 'round', round); // the first of the last 7 days
  event('b', '2027-01-13T08:00:00.000Z', 'round', round); // the last of the week before
  event('b', '2027-01-21T08:00:00.000Z', 'round', round, '2027-01-20T09:00:00.000Z'); // a device whose clock is a day ahead: today
  event('m', '2027-01-20T08:00:00.000Z', 'round', round);
  event('a', '2027-01-20T08:10:00.000Z', 'round', { ...round, mode: 'daily' });
  event('b', '2027-01-13T08:10:00.000Z', 'round', { ...round, mode: 'daily', scope: 'china' });
  event('m', '2027-01-20T08:10:00.000Z', 'round', { ...round, mode: 'daily' });
  event('a', '2027-01-20T08:30:00.000Z', 'error', { message: 'Oops', screen: '#/learn', device: 'phone' });
  const unfinished = (id: string, round: string, at: string): void => void db.sqlite.prepare(`INSERT INTO unfinished_rounds ${UNFINISHED} VALUES (?,?,'classic','world',5,2,?,?,'phone','v1')`).run(id.repeat(16), round, at, at);
  unfinished('a', 'r1', '2027-01-19T11:00:00.000Z'); // 25 hours ago: abandoned
  unfinished('a', 'r2', '2027-01-19T13:00:00.000Z'); // 23 hours ago: still in progress
  db.sqlite.prepare("INSERT INTO daily_scores VALUES (?, 'world', '2027-01-19', 4000, 5000, '[]', '[]', 'v', 60, '2027-01-19T10:00:00.000Z', 0, 3)").run('b'.repeat(16));
  db.sqlite.exec("INSERT INTO daily_counts VALUES ('2027-01-20','joined',2), ('2027-01-13','joined',1), ('2027-01-20','left',1), ('2027-01-20','policy',9), ('2027-01-19','shown',4), ('2027-01-20','shown',6), ('2027-01-20','notnow',3), ('2027-01-19','invite',7), ('2027-01-20','invite',3), ('2027-01-20','shared',1)");
  return { db, reader: new Reader(db, NOW) };
};

/** An empty database, and a hand to put totals in it (migration 0006), by the rules of now. */
const counted = () => {
  const db = NodeD1.migrated();
  const total = (mode: string, scope: string, level: string, place: string, asking: string, marks: number, took: number, hint: number, how: string, count: number): void =>
    void db.sqlite.prepare('INSERT INTO answer_totals VALUES (?,?,?,?,?,?,?,?,?,?,?)').run(ANSWER_RULES, mode, scope, level, place, asking, marks, took, hint, how, count);
  const pick = (mode: string, scope: string, place: string, asking: string, picked: string, count: number): void =>
    void db.sqlite.prepare('INSERT INTO pick_totals VALUES (?,?,?,?,?,?,?)').run(ANSWER_RULES, mode, scope, place, asking, picked, count);
  return { db, reader: new Reader(db, NOW), total, pick };
};

const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

const [ANN, BOB, MINE, GONE] = ['a', 'b', 'm', 'f'].map((c) => c.repeat(16));
/**
 * The small database, and hands to put in it what a tester sends in their own words (migration 0007): feedback, and a
 * mistake reported in a question. `sent`: four pieces of feedback and seven questions that count, and some that don't
 * (WM's own, and an account that has just left). Today is 20 January: the last 7 days begin on the 14th.
 */
const withFeedback = () => {
  const { db, reader } = small();
  const wrote = (player: string, at: string, text: string, device = 'phone'): void => void db.sqlite.prepare('INSERT INTO feedback (player_id, at, text, device, app_version) VALUES (?,?,?,?,?)').run(player, at, text, device, 'v1');
  const reported = (player: string, at: string, mode: string, scope: string, place: string, asking: string, note = ''): void =>
    void db.sqlite.prepare('INSERT INTO question_reports VALUES (?,?,?,?,?,?,?,?,?)').run(player, mode, scope, place, asking, note, at, 'tablet', 'v2');
  const sent = (): void => {
    wrote(ANN, '2027-01-13T23:59:59.000Z', 'Seven days ago');
    wrote(ANN, '2027-01-13T23:59:59.000Z', 'In the same second, sent after it');
    wrote(BOB, '2027-01-14T00:00:00.000Z', 'Six days ago', 'desktop');
    wrote(ANN, '2027-01-20T09:00:00.000Z', 'The newest.\nOn two lines.');
    wrote(MINE, '2027-01-20T10:00:00.000Z', 'From my own phone');
    wrote(GONE, '2027-01-20T11:00:00.000Z', 'From an account that has just left');
    reported(BOB, '2027-01-19T08:00:00.000Z', 'flight', 'world', 'PRY', 'capital', 'It should be Asunción.');
    reported(ANN, '2027-01-12T08:00:00.000Z', 'flight', 'world', 'PRY', 'capital'); // the same question: one line, two accounts
    reported(MINE, '2027-01-20T08:00:00.000Z', 'flight', 'world', 'PRY', 'capital', 'My own note');
    reported(GONE, '2027-01-20T08:30:00.000Z', 'flight', 'world', 'PRY', 'capital', 'A note that has gone');
    reported(MINE, '2027-01-20T08:40:00.000Z', 'pinpoint', 'world', 'LAO', 'location'); // questions nobody else reported
    reported(GONE, '2027-01-20T08:50:00.000Z', 'pinpoint', 'world', 'KEN', 'location');
    reported(ANN, '2027-01-20T07:00:00.000Z', 'daily', 'world', 'PRY', 'capital'); // the same place and kind in another game: another question
    reported(ANN, '2027-01-10T07:00:00.000Z', 'daily', 'world', 'PRY', 'population', 'Too high'); // and another kind
    reported(BOB, '2027-01-14T00:00:00.000Z', 'characters', 'china', 'CN-GS', 'chineseName');
    reported(BOB, '2027-01-13T23:00:00.000Z', 'silhouette', 'world', 'ISL', 'outline');
    reported(BOB, '2027-01-11T00:00:00.000Z', 'daily', 'china', 'CN-AH', 'area');
    reported(BOB, '2027-01-09T00:00:00.000Z', 'daily', 'world', '<b>X</b>', 'capital'); // a place this site doesn't know
  };
  return { db, reader, wrote, reported, sent };
};
/** How many times `part` is in `text`. */
const timesIn = (text: string, part: string): number => text.split(part).length - 1;

export const reportsTests = [
  {
    name: 'Reports: refused, every page is the same plain 403, and the database is never read',
    run: async () => {
      const db = sampleDb(NOW);
      db.log.length = 0;
      for (const where of [...PAGES, '/style.css', '/app.js']) {
        const response = await get(where, site(db, { allowed: async () => false }));
        equal([response.status, await response.text()], [403, 'This site is private.'], where);
      }
      equal(db.log, [], 'no queries');
    },
  },
  {
    name: 'Reports: only a token Access signed, for this site and WM, in date, is let in; unset settings refuse everyone',
    run: async () => {
      const algorithm = { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' };
      const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
      const stranger = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']);
      const jwk = { ...(await crypto.subtle.exportKey('jwk', pair.publicKey)), kid: 'k1' };
      const settings = { team: 'team.cloudflareaccess.com', aud: 'f'.repeat(64), email: 'Someone@example.com' };
      const claims = { iss: 'https://team.cloudflareaccess.com', aud: [settings.aud], email: 'someone@example.com', exp: NOW / 1000 + 60, nbf: NOW / 1000 - 60 };
      const token = async (c: object = claims, header: object = { alg: 'RS256', kid: 'k1' }, key = pair.privateKey): Promise<string> => {
        const text = `${encode(header)}.${encode(c)}`;
        return `${text}.${Buffer.from(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(text))).toString('base64url')}`;
      };
      const ask = (jwt: string | null, s: object = settings, fetcher = async () => [jwk]) =>
        isAllowed(new Request(SITE, { headers: jwt === null ? {} : { 'Cf-Access-Jwt-Assertion': jwt } }), s, keyStore(fetcher), NOW);
      const good = await token();
      equal(await ask(good), true, 'the right token');
      const refused: Array<[string, Promise<boolean>]> = [
        ['no token', ask(null)],
        ['nonsense', ask('a.b.c')],
        ['another email', ask(await token({ ...claims, email: 'other@example.com' }))],
        ['no email (a service token)', ask(await token({ ...claims, email: undefined }))],
        ['another site', ask(await token({ ...claims, aud: ['0'.repeat(64)] }))],
        ['another team', ask(await token({ ...claims, iss: 'https://evil.cloudflareaccess.com' }))],
        ['out of date', ask(await token({ ...claims, exp: NOW / 1000 - 1 }))],
        ['no end date', ask(await token({ ...claims, exp: undefined }))],
        ['not yet', ask(await token({ ...claims, nbf: NOW / 1000 + 600 }))],
        ['signed by someone else', ask(await token(claims, undefined, stranger.privateKey))],
        ['unsigned', ask(`${encode({ alg: 'none', kid: 'k1' })}.${encode(claims)}.`)],
        ['an unknown key', ask(await token(claims, { alg: 'RS256', kid: 'k2' }))],
        ['changed after signing', ask(good.replace(good.split('.')[1], encode({ ...claims, exp: NOW })))],
        ['Access unreachable', ask(good, settings, async () => { throw new Error('down'); })],
        ['nothing set', ask(good, {})],
        ...(['team', 'aud', 'email'] as const).map((k): [string, Promise<boolean>] => [`${k} empty`, ask(good, { ...settings, [k]: '' })]),
        ['team not an Access address', ask(good, { ...settings, team: 'evil.example.com/x.cloudflareaccess.com' })],
      ];
      for (const [what, answer] of refused) equal(await answer, false, what);
    },
  },
  {
    name: 'Reports: every page loads, only reads the database, and allows no script but its own; a page answers only GET',
    run: async () => {
      const db = sampleDb(NOW);
      db.log.length = 0;
      for (const where of PAGES) {
        const response = await get(where, site(db));
        equal(response.status, where === '/nothing' || where.includes('ffff') ? 404 : 200, where);
        const csp = response.headers.get('Content-Security-Policy') ?? '';
        check(csp.includes("default-src 'none'") && !csp.includes('unsafe'), `${where}: its policy`);
        // That policy lets no element style itself: a chart sized that way would be drawn with no size at all.
        check(!/\sstyle=/.test(await response.text()), `${where}: nothing is styled in the page itself`);
        equal(response.headers.get('Cache-Control'), 'private, no-store', where);
      }
      check(db.log.length > 20 && db.log.every((sql) => sql.startsWith('SELECT ')), 'only SELECT');
      for (const method of ['POST', 'PUT', 'DELETE']) equal((await get('/', site(db), method)).status, 405, method);
      equal((await get('/', site(undefined))).status, 503, 'no database');
      equal((await get('/', site(new NodeD1()))).status, 500, 'a broken database says nothing more');
    },
  },
  {
    name: 'Reports: names, answers, leagues and errors typed by testers are shown as text, never run',
    run: async () => {
      const s = site(sampleDb(NOW));
      const everything = (await Promise.all(PAGES.map(async (where) => (await get(where, s)).text()))).join('');
      for (const bad of ['<b>Sly', '<script>alert', '<img src=x', '<i>nerds', '<b>No borders', '<i>Please']) check(!everything.includes(bad), `${bad} is escaped`);
      // What they wrote as feedback, and beside a mistake they reported, too.
      for (const shown of ['&lt;b&gt;Sly&lt;/b&gt; &amp; &quot;Co&quot;', '&lt;script&gt;alert(1)', '&lt;img src=x', '&lt;i&gt;nerds', '小熊猫', '&lt;script&gt;alert(&quot;feedback&quot;)&lt;/script&gt; Pinpoint', 'The &lt;b&gt;No borders&lt;/b&gt; level', '&lt;i&gt;Please&lt;/i&gt; fix.', '希望有更多城市的题目', 'اللعبة ممتعة']) check(everything.includes(shown), `${shown} is shown`);
      const search = await (await get(`/accounts?${new URLSearchParams({ q: '"><script>x', sort: '"><script>y' })}`, s)).text();
      check(!search.includes('<script>x') && !search.includes('<script>y'), 'what is in the address is escaped');
    },
  },
  {
    name: 'Reports: Overview counts the right weeks, clock-ahead devices and abandoned rounds, and leaves WM’s own out',
    run: async () => {
      const { reader } = small();
      const report = await overview(reader);
      equal(report.accounts, 2, 'accounts');
      equal(
        Object.fromEntries(report.measures.map((m) => [m.label, [m.now, m.before]])),
        { 'Active accounts': [2, 1], 'Rounds finished': [4, 2], 'Rounds abandoned': [1, 0], 'Dailies finished': [1, 1], 'Dailies finished, World': [1, 0], 'Dailies finished, 中国': [0, 1], 'Dailies posted': [1, 0], Joined: [2, 1], Left: [1, 0], Errors: [1, 0], 'Accounts with an error': [1, 0] },
        'this week and the one before',
      );
      equal(report.signUps, { from: '2027-01-20', shown: 6, joined: 2, notNow: 3, leftUnanswered: 1, policy: 9, invite: 3, shared: 1 }, 'sign-ups, from the day after counting began');
      const shown = await (await get('/', site(small().db))).text();
      check(shown.includes('The Data policy was opened in <strong>9</strong> visits by someone not in the beta.'), 'the Data policy, opened by people not in the beta, is on the page');
      check(shown.includes('<strong>3</strong> visits by someone not in the beta began at a league’s invitation, and <strong>1</strong> at a shared result.'), 'and so are the invitations and shared results they came by');
      equal(report.chart.length, 28, '28 days');
      equal([report.chart.at(-1), report.chart.at(-2)], [{ day: '2027-01-20', active: 2 }, { day: '2027-01-19', active: 1 }], 'today and yesterday');
      equal(report.attention.map((a) => a.text), ['New error this week, once: Oops'], 'needs attention');
      // The nightly clean-up leaves no flood-control row from before yesterday. A night missed is said, before the 3 days the
      // Data policy gives are up; before 06:00 UTC today's run isn't due yet.
      const cleanUp = async (oldest: string, at = NOW): Promise<string[]> => {
        const t = small();
        t.db.sqlite.prepare("INSERT INTO rate_counters VALUES ('join:hour:ip:x', ?, 1), ('events:day:k:y', '2027-01-20', 3)").run(oldest);
        return (await overview(new Reader(t.db, at))).attention.map((a) => a.text).filter((text) => text.includes('clean-up'));
      };
      const NIGHT = Date.parse('2027-01-20T02:00:00Z');
      equal(await cleanUp('2027-01-19T00:05'), [], 'yesterday’s: last night’s run left them, rightly');
      equal(await cleanUp('2027-01-18T23'), ['The nightly clean-up hasn’t run. The codes kept to stop flooding go back to 18 January, and the Data policy says they’re deleted within 3 days. Run “Beta clean-up” under Actions on GitHub.'], 'the day before yesterday’s, after 06:00: last night was missed');
      equal(await cleanUp('2027-01-18', NIGHT), [], 'the same before 06:00: tonight’s run isn’t due yet');
      equal((await cleanUp('2027-01-17T23:59', NIGHT)).length, 1, 'but a row older than that means last night’s was missed');
      equal(cleanUpMissed(null, NOW), null, 'no rows at all: nothing kept too long');
      const uncounted = small();
      uncounted.db.sqlite.exec("DELETE FROM daily_counts WHERE what IN ('invite', 'shared')");
      check(!(await (await get('/', site(uncounted.db))).text()).includes('at a shared result'), 'nothing is said of invitations until one has been counted');
      uncounted.db.sqlite.exec("DELETE FROM daily_counts WHERE what = 'shown'");
      equal((await overview(uncounted.reader)).signUps.from, null, 'no sign-up figures before counting');
      const early = await overview(new Reader(small().db, Date.parse('2026-12-12T12:00:00Z')));
      equal(early.measures.filter((m) => m.before === null).map((m) => m.label), ['Rounds abandoned', 'Joined', 'Left'], 'not counted before 10 December 2026');
    },
  },
  {
    name: 'Reports: live updates send nothing until something is new, then the new figures',
    run: async () => {
      const { db } = small();
      const s = site(db);
      const mark = /data-live="([^"]+)"/.exec(await (await get('/', s)).text())![1];
      const ask = () => get(`/live?seen=${encodeURIComponent(mark)}`, s);
      equal((await ask()).status, 204, 'nothing new');
      db.sqlite.prepare('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,?,?,?)').run('a'.repeat(16), '2027-01-20T11:59:00.000Z', '2027-01-20T11:59:00.000Z', 'round', 'v1', '{}');
      const fresh = await ask();
      equal(fresh.status, 200, 'something new');
      check(Boolean(fresh.headers.get('X-Mark')) && fresh.headers.get('X-Mark') !== mark, 'a new mark');
      check((await fresh.text()).includes('<h2 id="week">'), 'the figures');
    },
  },
  {
    name: 'Reports: Overview keeps what it has read and reads only what’s new, and always shows what reading everything would',
    run: async () => {
      const db = sampleDb(NOW);
      const memory: OverviewMemory = {};
      // How many rows each query gave, by table.
      const reads: Array<[string, number]> = [];
      class Noting extends Reader {
        override async all<T>(sql: string, ...values: D1Value[]): Promise<T[]> {
          const rows = await super.all<T>(sql, ...values);
          reads.push([/ FROM (\w+)/.exec(sql)![1], rows.length]);
          return rows;
        }
      }
      const read = (table: string): number => reads.filter(([t]) => t === table).reduce((n, [, rows]) => n + rows, 0);
      /** Overview at a moment, from memory and what's new: it must be what reading everything gives. */
      const same = async (at: number, what: string): Promise<Overview> => {
        reads.length = 0;
        const report = await overview(new Noting(db, at), memory);
        equal(report, await overview(new Reader(db, at)), what);
        return report;
      };
      const figure = (o: Overview, label: string): number | null => o.measures.find((m) => m.label === label)!.now;
      const run = (sql: string, ...values: Array<string | number>): void => void db.sqlite.prepare(sql).run(...values);
      const at = (ms: number): string => new Date(ms).toISOString();
      const event = (player: number, when: string, received: number, kind = 'round', data: unknown = { mode: 'daily', scope: 'china' }): void =>
        run('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,?,?,?)', sampleId(player), when, at(received), kind, 'abc1234', JSON.stringify(data));
      const MINUTE = 60_000;
      const [today, yesterday] = ['2027-01-20', '2027-01-19'];

      // The made-up accounts may have posted these two Dailies already: the test posts them itself, further down.
      run("DELETE FROM daily_scores WHERE scope = 'china' AND ((player_id = ? AND day = ?) OR (player_id = ? AND day = ?))", sampleId(1), today, sampleId(6), yesterday);
      const first = await same(NOW, 'the first read');
      const everything = read('events');
      check(everything > 60 && read('daily_scores') > 60, `the first read is of all 28 days (${everything} records, ${read('daily_scores')} Dailies)`);
      await same(NOW, 'asked again');
      equal([read('events'), read('daily_counts') < 12, read('daily_scores') < 17], [0, true, true], 'nothing new: no record is read again, and only the last two days of Dailies and counts');

      // A round arrives. It's read once, counted, and from five minutes on it's kept.
      event(1, at(NOW + MINUTE), NOW + MINUTE);
      const second = await same(NOW + 2 * MINUTE, 'a new round');
      equal([read('events'), figure(second, 'Rounds finished'), figure(second, 'Dailies finished, 中国')], [1, figure(first, 'Rounds finished')! + 1, figure(first, 'Dailies finished, 中国')! + 1], 'only the new round is read');
      await same(NOW + 2 * MINUTE, 'not kept yet: it’s read again');
      equal(read('events'), 1, 'for five minutes a record is read each time');
      const third = await same(NOW + MINUTE + SETTLED_MS + 1, 'five minutes on');
      await same(NOW + MINUTE + SETTLED_MS + 1, 'and now it’s kept');
      equal([read('events'), figure(third, 'Rounds finished')], [0, figure(second, 'Rounds finished')], 'kept, and still counted');

      // Whatever can happen next, by a time T that moves on.
      let T = NOW + 10 * MINUTE;
      event(2, `2027-01-17T10:00:00.000Z`, T); // finished three days ago with no signal, sent now: counted three days ago
      event(3, `2027-01-21T10:00:00.000Z`, T); // a device whose clock is a day ahead: counted when it arrived
      event(4, `2026-12-20T10:00:00.000Z`, T); // before the 28 days, on the device: not counted, though it arrived today
      event(5, at(T), T, 'error', { message: 'Out of memory', screen: '#/learn', device: 'tablet' });
      run("INSERT INTO daily_scores VALUES (?, 'china', ?, 100, 5000, '[]', '[]', 'v', 60, ?, 0, 1)", sampleId(1), today, at(T));
      run("INSERT INTO daily_scores VALUES (?, 'china', ?, 100, 5000, '[]', '[]', 'v', 60, ?, 0, 1)", sampleId(6), yesterday, at(T)); // in the hour after midnight a Daily can still be yesterday's
      run("INSERT INTO daily_counts VALUES (?, 'shown', 1), (?, 'left', 2) ON CONFLICT DO UPDATE SET count = count + 5", today, today);
      const busy = await same((T += MINUTE), 'late and early records, an error, two Dailies and the day’s counts');
      equal(read('events'), 4, 'four new records, and no old one');
      check(busy.attention.some((a) => a.text === 'New error this week, once: Out of memory'), 'the new error needs attention');
      equal(figure(busy, 'Left'), figure(first, 'Left')! + 2, 'the count of today');
      check(busy.attention.some((a) => a.text === 'Jade Otter 51 played on 3 days, but not since 10 January.'), 'a round from before the 28 days isn’t a day played in them');

      // An account leaves: nothing of it is counted, or kept.
      const leaver = sampleId(2);
      check(memory.events!.rows.some((e) => e.player_id === leaver) && memory.dailies!.rows.some((d) => d.player_id === leaver), 'the one about to leave has records and Dailies in memory');
      await deletePlayer(db, leaver, 'hash2');
      const fewer = await same((T += MINUTE), 'an account has left');
      equal(fewer.accounts, busy.accounts - 1, 'one account fewer');
      check(!memory.events!.rows.some((e) => e.player_id === leaver) && !memory.dailies!.rows.some((d) => d.player_id === leaver), 'nothing of it is kept');

      // This is mine and Not mine change what counts, not what's kept.
      await setMine(db, sampleId(5), true);
      const mine = await same((T += MINUTE), 'This is mine');
      equal([mine.accounts, mine.own], [fewer.accounts - 1, fewer.own + 1], 'left out');
      await setMine(db, sampleId(5), false);
      await setMine(db, sampleId(0), false);
      const all = await same((T += MINUTE), 'Not mine');
      equal([all.accounts, all.own], [fewer.accounts + 1, 0], 'and back in, with the one that was WM’s from the start');

      // The next day everything is read again, once. A round left unfinished is abandoned a day on, with nothing new recorded.
      const DAY = 24 * 60 * MINUTE;
      const left = T + MINUTE;
      run(`INSERT INTO unfinished_rounds ${UNFINISHED} VALUES (?, 'left', 'classic', 'world', 5, 2, ?, ?, 'phone', 'v1')`, sampleId(1), at(left), at(left));
      await same(left + MINUTE, 'a round in progress');
      const nearly = await same(left + DAY - MINUTE, 'the next day');
      check(read('events') > 60, `the next day starts afresh (${read('events')} records read)`);
      const over = await same(left + DAY + MINUTE, 'and then only what’s new again');
      equal([read('events'), figure(over, 'Rounds abandoned')], [0, figure(nearly, 'Rounds abandoned')! + 1], 'nothing new to read, and one more round abandoned');
      run("DELETE FROM unfinished_rounds WHERE round_id = 'left'");
      equal(figure(await same(left + DAY + 2 * MINUTE, 'the round is finished after all'), 'Rounds abandoned'), figure(nearly, 'Rounds abandoned'), 'no longer abandoned');
      // This site's clock goes back 20 minutes (it shouldn't) as a round arrives: nothing new is settled, and nothing is lost.
      event(1, at(left + DAY + 3 * MINUTE), left + DAY + 3 * MINUTE);
      const back = await same(left + DAY - 17 * MINUTE, 'the clock went back');
      equal([read('events'), figure(back, 'Rounds finished')], [1, figure(over, 'Rounds finished')! + 1], 'the round is read and counted');
      await same(left + DAY + 4 * MINUTE, 'and forward again');

      // Too many records to keep: each refresh reads them all, as it always did.
      const many = small();
      many.db.sqlite
        .prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i <= ${MOST_KEPT}) INSERT INTO events (player_id, at, received_at, kind, app_version, data) SELECT ?, '2027-01-18T08:00:00.000Z', '2027-01-18T08:00:00.000Z', 'round', 'v1', '{"mode":"classic","scope":"world"}' FROM n`)
        .run('a'.repeat(16));
      const crowded: OverviewMemory = {};
      for (const turn of ['first', 'second']) {
        const report = await overview(new Reader(many.db, NOW), crowded);
        equal([figure(report, 'Rounds finished'), crowded.events === undefined, crowded.day], [MOST_KEPT + 5, true, today], `too many to keep, ${turn} time`);
      }
    },
  },
  {
    name: 'Reports: Accounts and one account’s history: every kind of entry, newest first, with Previous and Next',
    run: async () => {
      const { reader } = small();
      const rows = await accounts(reader, 28);
      equal(rows.map((a) => [a.name, a.own, a.rounds, a.dailies, a.streak, a.device]), [['Ann', false, 3, 0, 0, 'phone'], ['Bob', false, 3, 1, 1, 'phone'], ['Mine', true, 2, 0, 0, 'phone']], 'accounts');
      // Days in a row, from the days themselves (the stored count isn't read any more): yesterday back to a missed day.
      const more = small();
      for (const day of ['2027-01-18', '2027-01-17', '2027-01-15']) {
        more.db.sqlite.prepare("INSERT INTO daily_scores VALUES (?, 'china', ?, 4000, 5000, '[]', '[]', 'v', 60, ?, 0, 0)").run('b'.repeat(16), day, `${day}T10:00:00.000Z`);
      }
      equal((await accounts(more.reader, 28)).find((a) => a.name === 'Bob')!.streak, 3, 'three days in a row');
      const ann = (await account(reader, 'a'.repeat(16)))!;
      equal(ann.entries.map((e) => e.type), ['error', 'round', 'round', 'unfinished', 'unfinished', 'round', 'account'], 'newest first');
      equal(ann.entries.flatMap((e) => (e.type === 'unfinished' ? [e.abandoned] : [])), [false, true], 'in progress, abandoned');
      equal([ann.previous?.name ?? null, ann.next?.name], [null, 'Bob'], 'neighbours');
      equal(await account(reader, 'f'.repeat(16)), null, 'someone who left');
      const db = sampleDb(NOW);
      const shown = await (await get(`/account/${sampleId(1)}?type=daily`, site(db))).text();
      for (const text of ['Posted Daily', 'Iceland', 'pin at 18.2°N 102.4°E', '(blank)', '120,000,000', '(no answer)']) check(shown.includes(text), text);
      check(!shown.includes('Opened <strong>'), 'only what was asked for');
      equal((await (await get(`/account/${sampleId(1)}?type=open`, site(db))).text()).includes('Opened <strong>Data policy'), true, 'help and data policy');
      // No name yet (WM, 20 Dec 2026: none is asked for on joining): the account goes by the start of its id, everywhere.
      const unnamed = sampleId(6);
      const label = `Player ${unnamed.slice(0, 8)}`;
      const sample = await accounts(new Reader(db, NOW), 28);
      equal(sample.filter((a) => !a.named).map((a) => [a.id, a.name]), [[unnamed, label]], 'the one with no name');
      const list = async (q: string): Promise<string> => (await get(`/accounts?q=${encodeURIComponent(q)}`, site(db))).text();
      check((await list('')).includes(`<a href="/account/${unnamed}"><bdi>${label}</bdi></a>`), 'in the list');
      check((await list(label)).includes(`/account/${unnamed}"`) && (await list(unnamed)).includes(`/account/${unnamed}"`), 'found by what it’s called, and by its whole id');
      check(!(await list('Heron')).includes(`/account/${unnamed}"`) && !(await list('a1')).includes(`/account/${unnamed}"`), 'not by someone else’s name, nor by the middle of an id');
      const page = await (await get(`/account/${unnamed}`, site(db))).text();
      for (const text of [`<h1><bdi>${label}</bdi>`, '· no name yet ·', `id <code>${unnamed}</code>`]) check(page.includes(text), text);
    },
  },
  {
    name: 'Reports: every game the app records has its name and can be picked, a game’s help is called by it, and Settings is Settings',
    run: async () => {
      const { db } = small();
      const ann = 'a'.repeat(16);
      const round = (mode: string, minute: number): void =>
        void db.sqlite.prepare("INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?, ?, ?, 'round', 'v1', ?)").run(ann, `2027-01-20T09:0${minute}:00.000Z`, `2027-01-20T09:0${minute}:00.000Z`, JSON.stringify({ mode, scope: 'world', score: 3, max: 10, questions: 10, seconds: 30, device: 'phone' }));
      round('nameit', 1);
      round('flight', 2);
      round('tomorrow', 3); // a game this site hasn't heard of yet: shown as it came
      const page = async (more = ''): Promise<string> => (await get(`/account/${ann}${more}`, site(db))).text();
      const all = await page();
      for (const name of ['Quick Pick', 'Capital Flight', 'Free Practice', 'Daily', 'tomorrow']) check(all.includes(`<strong>${name}</strong> · World`), `${name}, in the history`);
      for (const [mode, name] of Object.entries(GAME_NAMES)) check(all.includes(`<option value="${mode}">${name}</option>`), `${name}, in the filter`);
      check(!all.includes('value="choice"'), 'Quick Pick isn’t looked for by the name of its address');
      const only = await page('?game=nameit');
      check(only.includes('<strong>Quick Pick</strong>') && !only.includes('<strong>Capital Flight</strong>') && !only.includes('<strong>Free Practice</strong>'), 'the filter finds Quick Pick’s rounds, and only those');
      check((await page('?game=flight')).includes('<strong>Capital Flight</strong> · World'), 'and Capital Flight’s');

      const open = (what: string, screen: string): void =>
        void db.sqlite.prepare("INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?, '2027-01-20T09:05:00.000Z', '2027-01-20T09:05:00.000Z', ?, ?, 0, 'phone', 'v1')").run(ann, what, screen);
      open('policy', 'awards');
      open('policy', 'welcome');
      open('flight', '#/flight/world');
      open('classic', '#/classic/world');
      open('globe', '#/pinpoint/world');
      const opens = await page('?type=open');
      for (const text of [
        'Opened <strong>Data policy</strong> <span class="meta">from Settings</span>',
        'Opened <strong>Data policy</strong> <span class="meta">from the join window</span>',
        'Opened <strong>How to play (Capital Flight)</strong> <span class="meta">from #/flight/world</span>',
        'Opened <strong>How to play (Free Practice)</strong> <span class="meta">from #/classic/world</span>',
        'Opened <strong>How to use the globe</strong> <span class="meta">from #/pinpoint/world</span>',
      ]) check(opens.includes(text), text);
      check(!opens.includes('awards'), 'Settings’ old name is nowhere');
    },
  },
  {
    name: 'Reports: how a round was set up and went is said in the game’s own words; an older record has nothing beneath it',
    run: async () => {
      const { db } = small();
      const bob = 'b'.repeat(16);
      let minute = 0;
      const played = async (kind: 'round' | 'error', data: object): Promise<string> => {
        const at = `2027-01-20T10:${String((minute += 1)).padStart(2, '0')}:00.000Z`;
        db.sqlite.prepare('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?, ?, ?, ?, ?, ?)').run(bob, at, at, kind, 'v1', JSON.stringify({ device: 'small', ...data }));
        const page = await (await get(`/account/${bob}?type=${kind}`, site(db))).text();
        return new RegExp(`<time[^>]*>10:${String(minute).padStart(2, '0')}</time>\\s*<div>(.*?)</div>\\s*</li>`, 's').exec(page)?.[1] ?? `nothing at ${at}`;
      };
      const round = { mode: 'pinpoint', scope: 'world', score: 41, max: 50, questions: 5, seconds: 95 };
      equal(await played('round', round), '<strong>Pinpoint</strong> · World: 41 of 50 <span class="meta">5 questions, 1 min 35 s</span> <span class="meta">small phone · v1</span>', 'as it always was');
      equal(
        await played('round', { ...round, setup: 'medium:north-america', map: 'globe', medals: [3, 0, 1], hints: 1, skips: 2, hour: 23, back: 2, again: true, shared: true }),
        '<strong>Pinpoint</strong> · All but the smallest, North America · World: 41 of 50 <span class="meta">5 questions, 1 min 35 s</span> <span class="meta">small phone · v1</span>' +
          '<div class="meta">3 gold, 1 bronze · 1 hint · 2 skipped · on the globe · taken up again twice · their clock: 23:00 to 00:00 · then played again, shared</div>',
        'everything known of it',
      );
      const detail = async (data: object): Promise<string> => /<div class="meta">(.*)<\/div>/.exec(await played('round', { ...round, ...data }))?.[1] ?? '';
      equal([await detail({ medals: [0, 0, 0] }), await detail({ hints: 0, skips: 0, hour: 7 }), await detail({ map: 'flat' })], ['no medals', 'their clock: 07:00 to 08:00', 'on the flat map'], 'nothing is made of a nought');
      const next: Record<string, string> = { again: 'then played again', practised: 'then practised the misses', shared: 'then shared', learn: 'then opened Learn' };
      for (const what of NEXT_STEPS) equal(await detail({ [what]: true }), next[what], what);
      for (const [mode, scope, setup, words] of [
        // Easy, Normal and Hard in every game (28 Dec 2026), by each game's own codes: a code is not called the same
        // from one game to the next, nor from one map to the other.
        ['pinpoint', 'world', 'easy', 'Easy · World'], ['pinpoint', 'world', 'hard', 'Normal · World'], ['pinpoint', 'world', 'borderless', 'Hard · World'],
        ['pinpoint', 'world', 'medium', 'All but the smallest · World'], // no longer one of Pinpoint's: by the last name it had
        ['pinpoint', 'china', 'hard', 'Hard · 中国'], ['pinpoint', 'china', 'easy:hk-macau-taiwan', 'Easy, Hong Kong, Macau and Taiwan · 中国'],
        ['nameit', 'world', 'untimed', 'Easy · World'], ['nameit', 'world', 'easy', 'Normal · World'], ['nameit', 'world', 'medium', 'Hard · World'], ['nameit', 'world', 'north-america', 'North America · World'],
        ['flight', 'world', 'medium', 'Normal · World'], ['flight', 'china', 'medium', 'Easy · 中国'], ['flight', 'china', 'hard', 'Normal · 中国'],
        ['silhouette', 'world', 'rotated', 'Hard · World'], ['silhouette', 'china', 'upright', 'Normal · 中国'],
        ['characters', 'china', 'advanced', 'Hard · 中国'], ['characters', 'china', 'easy', 'Normal · 中国'], ['tomorrow', 'world', 'constructor', 'constructor · World'],
      ]) check((await played('round', { ...round, mode, scope, setup })).startsWith(`<strong>${mode in GAME_NAMES ? GAME_NAMES[mode as keyof typeof GAME_NAMES] : mode}</strong> · ${words}: `), `${mode}, ${setup}`);

      // An error: in which game, on what, and where in the code.
      equal(await played('error', { message: 'Oops', screen: '#/choice' }), '<strong class="bad">Error</strong>: <code>Oops</code> <span class="meta">on #/choice</span> <span class="meta">small phone · v1</span>', 'an older error');
      check(
        (await played('error', { message: 'Oops', screen: '#/choice', where: 'App-x1.js:1:2 < b.js:3', system: 'ios', mode: 'daily', asking: 'chineseName', offline: true })).endsWith(
          '<div class="meta">in Daily, at Chinese name · iPhone or iPad · no connection · <code>App-x1.js:1:2 &lt; b.js:3</code></div>',
        ),
        'everything known of an error',
      );

      // A round that isn't finished: the question it stands at, and how it was left.
      const left = async (data: string): Promise<string> => {
        db.sqlite.prepare("INSERT OR REPLACE INTO unfinished_rounds VALUES (?, 'u1', 'classic', 'world', 5, 2, '2027-01-20T09:00:00.000Z', '2027-01-20T09:01:00.000Z', 'phone', 'v1', ?)").run(bob, data);
        return /<strong>Free Practice<\/strong>.*?<\/li>/s.exec(await (await get(`/account/${bob}?type=unfinished`, site(db))).text())![0];
      };
      check((await left('{"asking":"location","map":"flat","left":"saved","back":1}')).includes('<div class="meta">last question: Location · pressed Save and leave · on the flat map · taken up again once</div>'), 'saved');
      check((await left('{"left":"quit"}')).includes('<div class="meta">pressed Quit round</div>'), 'quit');
      check(!(await left('{}')).includes('<div class="meta">'), 'nothing known');
      check((await left('not JSON')).includes('2 of 5 answered'), 'a row that can’t be read is still a round');
    },
  },
  {
    name: 'Reports: visits and what was pressed are in one account’s history, in plain words, and can be picked out',
    run: async () => {
      const { db } = small();
      const [ann, bob] = ['a', 'b'].map((c) => c.repeat(16));
      const visit = (id: string, at: string, seconds: number, data: unknown): void =>
        void db.sqlite.prepare("INSERT INTO visits (player_id, visit_id, at, received_at, seconds, data, device, app_version) VALUES (?, ?, ?, ?, ?, ?, 'small', 'v1')").run(ann, id, at, at, seconds, typeof data === 'string' ? data : JSON.stringify(data));
      visit('v1', '2027-01-20T07:55:00.000Z', 750, {
        home: true, via: 'invite', offline: true, language: 'zh', screens: [['games', 30], ['nameit', 620], ['league', 100]], settings: { sound: false, miles: true, flat: ['daily', 'pinpoint'], skip: ['nameit'] },
        loads: { app: 870, map: 1234, globe: 95 }, problems: { 'globe-slow': 1, 'api-events-rate_limited': 3 },
      });
      visit('v2', '2027-01-20T07:00:00.000Z', 0, { screens: [['tomorrow', 0]], settings: { sound: true, miles: false, flat: [], skip: [] }, problems: { '<b>new</b>': 1 }, language: 'zz' });
      visit('v3', '2027-01-20T06:00:00.000Z', 5, '{}');
      visit('v4', '2027-01-20T05:00:00.000Z', 5, 'not JSON');
      for (const what of [...PRESSES, 'tomorrow']) db.sqlite.prepare("INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?, '2027-01-20T07:58:00.000Z', '2027-01-20T07:58:00.000Z', ?, '', 0, 'phone', 'v1')").run(ann, what);
      const page = async (more = '', who = ann): Promise<string> => (await (await get(`/account/${who}${more}`, site(db))).text()).replace(/\n/g, '');

      const visits = await page('?type=visit');
      for (const text of [
        '<strong>Visit</strong>: 12 min 30 s on screen <span class="meta">from the Home Screen · by a league’s invitation · without a connection for some of it · small phone · v1</span> <span class="tag warn">2 problems</span>',
        '<p><strong>Screens:</strong> Games 30 s, Quick Pick 10 min 20 s, a league 1 min 40 s</p>',
        '<p><strong>Problems:</strong> the globe was too slow (once), a request was refused (events: rate limited) (3 times)</p>',
        '<p><strong>Loading:</strong> EarthQuiz 0.9 s, the maps 1.2 s, the globe 0.1 s</p>',
        '<p><strong>Settings:</strong> sound off; miles; the flat map in Daily, Pinpoint; no start window in Quick Pick</p>',
        '<p><strong>Language:</strong> Chinese</p>',
        // One with less to say, and words this site doesn't know yet, as they came.
        '<strong>Visit</strong>: 0 s on screen <span class="meta">small phone · v1</span> <span class="tag warn">1 problem</span>',
        '<p><strong>Screens:</strong> tomorrow 0 s</p>', '<p><strong>Problems:</strong> &lt;b&gt;new&lt;/b&gt; (once)</p>', '<p><strong>Settings:</strong> sound on; kilometres</p>', '<p><strong>Language:</strong> zz</p>',
      ]) check(visits.includes(text), text);
      equal(visits.match(/<strong>Visit<\/strong>/g)!.length, 4, 'all four, the ones with nothing in them too');
      check(!visits.includes('<strong>Error</strong>') && !visits.includes('Looked at a league'), 'only visits');

      const presses = await page('?type=press');
      for (const text of ['Looked at a league', 'Pressed Share on a result', 'Pressed Share or Copy on a league’s invitation', 'Exported their progress', 'Imported their progress']) check(presses.includes(`<div>${text}</div>`), text);
      equal(presses.match(/>07:58</g)!.length, PRESSES.length, 'each press, and nothing else');
      const helps = await page('?type=open');
      check(helps.includes('Opened <strong>tomorrow</strong>') && !helps.includes('Looked at a league'), 'help pages and the data policy keep their own kind');

      const all = await page();
      const order = ['Looked at a league', '12 min 30 s on screen', '<strong>Visit</strong>: 0 s'].map((text) => all.indexOf(text));
      check(order.every((i) => i > 0) && order[0] < order[1] && order[1] < order[2], 'newest first, by when each began');
      check(!(await page('', bob)).includes('<strong>Visit</strong>'), 'and only in their own history');
      // Every word the app can send has its own here.
      visit('v5', '2027-01-20T04:00:00.000Z', 5, { screens: SCREENS.map((name) => [name, 1]) });
      const every = (await page('?type=visit')).split('<strong>Screens:</strong> ').at(-1)!.split('</p>')[0].split(', ');
      equal([every.length, every.filter((text) => /^[a-z]+ 1 s$/.test(text))], [SCREENS.length, []], 'every screen is known by the name players see');
      for (const via of WAYS_IN) {
        visit(`w-${via}`, '2027-01-20T03:00:00.000Z', 1, { via });
        check(!(await page('?type=visit')).includes(`<span class="meta">${via} `), `${via} has its words`);
      }
    },
  },
  {
    name: 'Reports: Errors says where in the code, on what system, in which game and with no connection; those met before joining are counted apart',
    run: async () => {
      const { db } = small();
      const page = async (): Promise<string> => (await get('/errors', site(db))).text();
      const first = await page();
      check(first.includes('<h2 id="early">Before joining</h2>\n<p>None in the last 28 days.</p>') && !first.includes('In the code'), 'nothing before joining, and an older error says no more than it knew');
      const error = (who: string, at: string, data: object): void =>
        void db.sqlite.prepare("INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?, ?, ?, 'error', 'v2', ?)").run(who.repeat(16), at, at, JSON.stringify({ message: 'Oops', screen: '#/learn', device: 'small', ...data }));
      error('a', '2027-01-20T09:00:00.000Z', { where: 'App-new.js:7:8', system: 'ios', mode: 'daily', offline: true });
      error('b', '2027-01-20T08:45:00.000Z', { where: 'App-old.js:1:2', system: 'android', mode: 'nameit', offline: true });
      error('m', '2027-01-20T10:00:00.000Z', { where: 'App-mine.js:1:2', system: 'windows' }); // WM's own
      db.sqlite.exec(`INSERT INTO early_errors VALUES ('2027-01-19', 'Failed to fetch', 3), ('2027-01-18', 'Failed to fetch', 1), ('2027-01-11', '<u>x</u> is not defined', 1), ('2026-11-01', 'Long ago', 9)`);
      const shown = await page();
      for (const text of [
        '<strong>2 accounts</strong> · 3 times',
        '<p class="meta">On <code>#/learn</code> · phone, small phone · Android, iPhone or iPad · app v1, v2</p>',
        '<p class="meta">In Daily, Quick Pick · twice with no connection</p>',
        '<p class="meta">In the code: <code>App-new.js:7:8</code></p>',
        'Met by people not in the beta. Only the message is counted, each day, with nothing about who.',
        '<p class="reach">4 times · last seen yesterday</p><p><code>Failed to fetch</code></p>',
        '<p class="reach">Once · last seen 9 days ago</p><p><code>&lt;u&gt;x&lt;/u&gt; is not defined</code></p>',
      ]) check(shown.includes(text), `${text} in ${shown.slice(shown.indexOf('class="errors"'), shown.indexOf('class="errors"') + 900)}`);
      check(shown.indexOf('Failed to fetch') < shown.indexOf('is not defined') && !shown.includes('Long ago') && !shown.includes('App-mine') && !shown.includes('App-old'), 'the commonest first; this period’s; never WM’s own; and the newest place in the code');
      check((await (await get('/errors?days=90', site(db))).text()).includes('Long ago'), 'a longer period reaches further back');
      for (const system of SYSTEMS) error('a', '2027-01-20T09:30:00.000Z', { system });
      check(/iPhone or iPad.*another system/.test((await page()).split('<p class="meta">On <code>#/learn')[1].split('</p>')[0]) && !/· (?:ios|mac|windows|other)\b/.test(await page()), 'every system has its words');
    },
  },
  {
    name: 'Reports: This is mine leaves an account out of the totals and the list, and Not mine brings it back',
    run: async () => {
      const { db, reader } = small();
      const s = site(db);
      const post = (where: string, headers: Record<string, string> = { Origin: SITE }, to = s) => handleReports(new Request(SITE + where, { method: 'POST', headers }), to);
      const marked = (): unknown[] => db.sqlite.prepare('SELECT name FROM players WHERE is_mine = 1 ORDER BY name').all().map((row) => row.name);
      const [ann, bob] = ['a', 'b'].map((c) => `/account/${c.repeat(16)}`);

      for (const [what, answer, status] of [
        ['another website', post(`${ann}/mine`, { Origin: 'https://evil.example' }), 403],
        ['a hidden origin', post(`${ann}/mine`, { Origin: 'null' }), 403],
        ['no origin', post(`${ann}/mine`, {}), 403],
        ['signed out', post(`${ann}/mine`, undefined, site(db, { allowed: async () => false })), 403],
        ['a plain link', get(`${ann}/mine`, s), 404],
        ['another method', get(`${ann}/mine`, s, 'DELETE'), 405],
      ] as Array<[string, Promise<Response>, number]>) equal((await answer).status, status, what);
      equal(marked(), ['Mine'], 'none of those changed anything');
      equal((await get(ann, s)).headers.get('Referrer-Policy'), 'same-origin', 'browsers say where a button was pressed');

      check((await (await get(ann, s)).text()).includes('<button>This is mine</button>'), 'the button');
      const before = /data-live="([^"]+)"/.exec(await (await get('/', s)).text())![1];
      const done = await post(`${ann}/mine`);
      equal([done.status, done.headers.get('Location')], [303, ann], 'back to the account');
      equal(marked(), ['Ann', 'Mine'], 'only that account');
      equal((await get(`/live?seen=${encodeURIComponent(before)}`, s)).status, 200, 'an open Overview updates');
      const report = await overview(reader);
      equal([report.accounts, report.own, report.measures.find((m) => m.label === 'Errors')!.now], [1, 2, 0], 'left out of the totals');
      check(!(await (await get('/errors', s)).text()).includes('Oops'), 'and of Errors');
      const hidden = await (await get('/accounts', s)).text();
      check(!hidden.includes('>Ann<') && hidden.includes('>Bob<') && hidden.includes('Show mine (2)'), 'hidden in Accounts');
      const all = await (await get('/accounts?mine=1', s)).text();
      check(all.includes('>Ann<') && all.includes('Hide mine') && all.includes('&amp;mine=1'), 'shown when asked for, and kept when sorting');
      const own = await (await get(ann, s)).text();
      check(own.includes('<button>Not mine</button>') && own.includes('>Yours<'), 'its page says so');
      equal((await account(reader, 'b'.repeat(16)))!.previous, null, 'Previous and Next pass it by');
      equal((await get(bob, s)).status, 200, 'the others are as they were');

      equal((await post(`${ann}/not-mine`)).status, 303, 'undone');
      equal(marked(), ['Mine'], 'back in the totals');
      equal((await overview(reader)).accounts, 2, 'counted again');
      await post('/account/ffffffffffffffff/mine');
      equal(marked(), ['Mine'], 'an account that has left: nothing');
    },
  },
  {
    name: 'Reports: Delete account: only an unused account, only with its name typed, and nothing of anyone else’s',
    run: async () => {
      const [A, B, M] = ['a', 'b', 'm'].map((c) => (c === 'm' ? 'c' : c).repeat(16));
      const fresh = () => {
        const { db } = small();
        const run = (sql: string, ...values: Array<string | number>): void => void db.sqlite.prepare(sql).run(...values);
        run("UPDATE players SET id = ?, key_hash = ? WHERE name = 'Mine'", M, 'hash-m');
        // Ann and Bob share a league; Ann started it, and is alone in another. Each has a rate counter and has reported the other's name.
        for (const [id, code, owner] of [[1, 'AAA111', A], [2, 'BBB222', A]] as const) run('INSERT INTO leagues VALUES (?,?,?,?,?)', id, code, `League ${id}`, owner, '2027-01-02');
        for (const [league, who] of [[1, A], [1, B], [2, A]] as const) run('INSERT INTO league_members VALUES (?,?,?)', league, who, '2027-01-02');
        for (const who of [A, B]) {
          run("INSERT INTO rate_counters VALUES (?, '2027-01-20', 1)", `join:k:${who}`);
          run("INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?, '2027-01-02', '2027-01-02', 'policy', 'welcome', 1, 'phone', 'v1')", who);
          run("INSERT INTO visits (player_id, visit_id, at, received_at, seconds, data, device, app_version) VALUES (?, 'v1', '2027-01-02', '2027-01-02', 60, '{}', 'phone', 'v1')", who);
          run("INSERT INTO daily_starts VALUES (?, 'world', '2027-01-20', ?, '2027-01-20')", who, `start-${who}`);
          run("INSERT INTO name_reports (reporter_id, player_id, name, at) VALUES (?, ?, 'x', '2027-01-20')", who, who === A ? B : A);
        }
        run("INSERT INTO daily_scores VALUES (?, 'world', '2027-01-19', 4000, 5000, '[]', '[]', 'v', 60, '2027-01-19T10:00:00.000Z', 0, 3)", A);
        const seen = (who: string, day: string): void => run('UPDATE players SET last_seen_day = ? WHERE id = ?', day, who);
        const s = site(db);
        const press = (who: string, name: string, headers: Record<string, string> = { Origin: SITE }, to = s) => handleReports(new Request(`${SITE}/account/${who}/delete`, { method: 'POST', headers, body: new URLSearchParams({ name }) }), to);
        const went = async (answer: Promise<Response>): Promise<unknown> => [(await answer).status, (await answer).headers.get('Location')];
        const page = async (who: string, more = ''): Promise<string> => (await get(`/account/${who}${more}`, s)).text();
        const names = (): unknown[] => db.sqlite.prepare('SELECT name FROM players ORDER BY name').all().map((row) => row.name);
        return { db, run, seen, s, press, went, page, names };
      };
      const BUTTON = 'Delete account</button>';
      equal(DELETE_UNSEEN_DAYS, LEAGUE_UNSEEN_DAYS, 'the same days as a league stops listing someone');

      // Who can be deleted: 31 days unseen, not 30; never one of WM's own.
      const t = fresh();
      check(!(await t.page(A)).includes(BUTTON), 'in use: no button');
      equal(await t.went(t.press(A, 'Ann')), [303, `/account/${A}?delete=kept#delete`], 'and a press from an old page is refused');
      t.seen(A, '2026-12-21');
      check(!(await t.page(A)).includes(BUTTON), 'seen 30 days ago: no button');
      equal(await t.went(t.press(A, 'Ann')), [303, `/account/${A}?delete=kept#delete`], 'and refused');
      check((await t.page(A, '?delete=kept')).includes('Nothing was deleted'), 'and the page says so');
      t.seen(A, '2026-12-20');
      const offered = await t.page(A);
      check(offered.includes(BUTTON) && offered.includes('1 posted Daily') && offered.includes('“League 1”, “League 2”') && !offered.includes('<details open>'), '31 days: offered, folded, with what goes');
      t.seen(M, '2026-12-01');
      check(!(await t.page(M)).includes('Delete account'), 'WM’s own: nothing about it');
      equal(await t.went(t.press(M, 'Mine')), [303, `/account/${M}?delete=kept#delete`], 'and refused');

      // Who can press it, and with what typed.
      for (const [what, answer, status] of [
        ['another website', t.press(A, 'Ann', { Origin: 'https://evil.example' }), 403],
        ['no origin', t.press(A, 'Ann', {}), 403],
        ['signed out', t.press(A, 'Ann', undefined, site(t.db, { allowed: async () => false })), 403],
        ['a plain link', get(`/account/${A}/delete`, t.s), 404],
      ] as Array<[string, Promise<Response>, number]>) equal((await answer).status, status, what);
      for (const typed of ['', 'ann', 'Bob', 'Ann 2']) equal(await t.went(t.press(A, typed)), [303, `/account/${A}?delete=name#delete`], `“${typed}” typed`);
      equal((await handleReports(new Request(`${SITE}/account/${A}/delete`, { method: 'POST', headers: { Origin: SITE } }), t.s)).headers.get('Location'), `/account/${A}?delete=name#delete`, 'nothing sent');
      const wrong = await t.page(A, '?delete=name');
      check(wrong.includes('<details open>') && wrong.includes('That isn’t the name. Nothing was deleted.'), 'the page says why, still open');
      equal(t.names(), ['Ann', 'Bob', 'Mine'], 'nobody has gone');

      // Deleted: all of Ann's, and nothing of Bob's.
      const tables = (who: string): number[] =>
        [['players', 'id'], ['league_members', 'player_id'], ['events', 'player_id'], ['unfinished_rounds', 'player_id'], ['opens', 'player_id'], ['visits', 'player_id'], ['daily_starts', 'player_id'], ['daily_scores', 'player_id']]
          .map(([table, column]) => Number(t.db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`).get(who)!.n));
      const count = (sql: string): number => Number(t.db.sqlite.prepare(sql).get()!.n);
      const [bobs, left] = [tables(B), count("SELECT SUM(count) AS n FROM daily_counts WHERE what = 'left'")];
      const mark = /data-live="([^"]+)"/.exec(await (await get('/', t.s)).text())![1];
      equal(await t.went(t.press(A, ' Ann ')), [303, '/accounts?done=deleted'], 'spaces at the ends don’t matter');
      equal([tables(A), tables(B)], [[0, 0, 0, 0, 0, 0, 0, 0], bobs], 'all of it, and only it');
      equal([count('SELECT COUNT(*) AS n FROM name_reports'), count('SELECT COUNT(*) AS n FROM rate_counters')], [0, 1], 'names it reported or had reported, and its counters');
      equal(t.db.sqlite.prepare('SELECT id, owner_id FROM leagues').all().map((row) => [row.id, row.owner_id]), [[1, null]], 'the shared league carries on; the one it was alone in goes');
      equal(count("SELECT SUM(count) AS n FROM daily_counts WHERE what = 'left'"), left, 'not counted as leaving');
      check((await (await get('/accounts?done=deleted', t.s)).text()).includes('Account deleted.'), 'it says so');
      equal((await get(`/live?seen=${encodeURIComponent(mark)}`, t.s)).status, 200, 'an open Overview updates');
      equal((await get(`/account/${A}`, t.s)).status, 404, 'its page has gone');
      equal(await t.went(t.press(A, 'Ann')), [303, '/accounts?done=gone'], 'pressed twice: already gone');

      // A duplicate: the same name in the same league, seen less recently. Only that one of the two.
      const d = fresh();
      d.run("UPDATE players SET name = ' ann' WHERE id = ?", B);
      check(![await d.page(A), await d.page(B)].some((text) => text.includes(BUTTON)), 'both seen the same day: neither');
      d.seen(A, '2027-01-19');
      const twin = await d.page(A);
      check(twin.includes(BUTTON) && twin.includes('Looks like a duplicate') && twin.includes(`/account/${B}`) && !(await d.page(B)).includes(BUTTON), 'the one seen less recently, with a link to the other');
      d.run('DELETE FROM league_members WHERE player_id = ?', B);
      check(!(await d.page(A)).includes(BUTTON), 'the same name in no league of theirs: not a duplicate');
      equal(await d.went(d.press(A, 'Ann')), [303, `/account/${A}?delete=kept#delete`], 'and refused');

      // A name someone typed is only ever text here too.
      const nasty = await (await get(`/account/${sampleId(8)}`, site(sampleDb(NOW)))).text();
      check(nasty.includes(BUTTON) && nasty.includes('Old &lt;u&gt;Kestrel') && !nasty.includes('<u>'), 'shown as text');
    },
  },
  {
    name: 'Reports: Overview leads with one figure and four cards, each with its 28 days, and says in words how each moved',
    run: async () => {
      const { db, reader } = small();
      const report = await overview(reader);
      const of = (o: Overview, key: string) => o.measures.find((m) => m.key === key)!;
      // Each figure's 28 days, oldest first: what the small charts draw, and what a week's figure is the sum of.
      const sum = (days: Array<number | null>): number => days.reduce<number>((n, d) => n + (d ?? 0), 0);
      for (const m of report.measures) {
        equal(m.days.length, 28, `${m.label}: 28 days`);
        if (m.key !== 'active' && m.key !== 'errorAccounts') equal([sum(m.days.slice(-7)), sum(m.days.slice(-14, -7))], [m.now, m.before], `${m.label}: a week is the sum of its days`);
      }
      equal([of(report, 'rounds').days.at(-1), of(report, 'rounds').days.at(-7), of(report, 'rounds').days.at(-8)], [3, 1, 2], 'rounds today, on the first of the 7 days, and the day before that');
      // Accounts aren't added up: Ann and Bob each played on two of the 7 days, and are two accounts that week.
      equal([of(report, 'active').days.slice(-7), of(report, 'active').now], [[1, 0, 0, 0, 0, 1, 2], 2], 'active accounts, each day and in the week');
      equal([of(report, 'errorAccounts').days.at(-1), of(report, 'errorAccounts').now, of(report, 'errorAccounts').before], [1, 1, 0], 'accounts with an error');
      const early = await overview(new Reader(small().db, Date.parse('2026-12-12T12:00:00Z')));
      equal([of(early, 'joined').days.filter((d) => d === null).length, of(early, 'joined').days.slice(-3)], [25, [0, 0, 0]], 'no figure for a day before counting began');

      const page = async (now = NOW, from = db): Promise<string> => (await get('/', site(from, { now }))).text();
      const count = (text: string, piece: string): number => text.split(piece).length - 1;
      const shown = await page();
      equal([count(shown, 'class="hero"'), count(shown, 'class="card"'), count(shown, 'data-chart'), count(shown, 'data-readout')], [1, 4, 5, 5], 'one leading figure, four cards, and a read-out for each one’s chart');
      const UP = '<span aria-hidden="true">▲</span>';
      const DOWN = '<span aria-hidden="true">▼</span>';
      for (const [text, what] of [
        [`<h3>Active accounts</h3>\n<p class="hero">2</p>\n<p class="moved"><span class="change"><strong class="better">${UP} 1 more</strong> than the week before</span></p>`, 'the leading figure: more active accounts is for the better'],
        ['<p class="meta">of <a href="/accounts">2 accounts</a> in the beta</p>', 'out of how many accounts'],
        [`<h3><a href="/errors">Errors</a></h3>\n<p class="figure">1</p>\n<p class="moved"><span class="change"><strong class="worse">${UP} 1 more</strong> than the week before</span></p>`, 'more errors is for the worse'],
        ['<h3>Dailies finished</h3>\n<p class="figure">1</p>\n<p class="moved"><span class="change">The same as the week before</span></p>', 'no change, in words'],
        [`<div><dt>中国</dt><dd><b>0</b> <span class="change"><strong class="worse">${DOWN} 1 fewer</strong> <span class="sr">than the week before</span></span></dd></div>`, 'a supporting figure: fewer Dailies is for the worse'],
        [`<div><dt>Abandoned</dt><dd><b>1</b> <span class="change"><strong class="worse">${UP} 1 more</strong> <span class="sr">than the week before</span></span></dd></div>`, 'and more abandoned rounds too'],
      ]) check(shown.includes(text), what);
      const later = await page(NOW + 7 * 86_400_000);
      check(later.includes(`<h3><a href="/errors">Errors</a></h3>\n<p class="figure">0</p>\n<p class="moved"><span class="change"><strong class="better">${DOWN} 1 fewer</strong> than the week before</span></p>`), 'a week on: fewer errors is for the better');
      check(later.includes(`<p class="hero">0</p>\n<p class="moved"><span class="change"><strong class="worse">${DOWN} 2 fewer</strong> than the week before</span></p>`), 'and fewer active accounts for the worse');
      equal(count(await page(Date.parse('2026-12-12T12:00:00Z')), 'Not counted the week before'), 3, 'Abandoned, Joined and Left weren’t counted before 10 December 2026');
      check((await page(Date.parse('2026-12-05T12:00:00Z'))).includes('<h3>Joined</h3>\n<p class="figure">–</p>\n<p class="moved"><span class="change">Not counted yet</span></p>'), 'and a week before then has a dash, not a nought');

      // The charts: every day can be read out; the last 7 days are in colour and the three weeks before them pale.
      equal([count(shown, 'data-tip="'), count(shown, 'class="bar"'), count(shown, 'class="old"')], [28 * 5, 8, 4], 'the days of the five charts');
      check(shown.includes('data-tip="Wed 20 Jan: 2 active accounts"') && shown.includes('data-tip="Wed 20 Jan: 3 rounds finished"') && shown.includes('data-tip="Wed 20 Jan: 1 Daily finished"'), 'a day, as it’s read out');
      check(shown.includes('<tr><th scope="row">Today</th><td class="n">2</td><td class="n">3</td><td class="n">1</td><td class="n">2</td><td class="n">1</td></tr>'), 'the table has the same figures, today’s first');
      equal(count(shown.slice(shown.indexOf('Show each day as a table')), '<th scope="row">'), 28, 'for all 28 days');

      const calm = small();
      calm.db.sqlite.exec("DELETE FROM events WHERE kind = 'error'");
      check((await page(NOW, calm.db)).includes('<h2 id="attention">Needs attention</h2>\n<p>Nothing at the moment.</p>'), 'nothing to attend to, and no count of it');
    },
  },
  {
    name: 'Reports: Needs attention says what kind each line is, and counts the accounts that stopped past the first five',
    run: async () => {
      const { db, reader } = small();
      const day = (n: number): string => `2027-01-${String(n).padStart(2, '0')}`;
      // Seven accounts that each played on three days and then stopped: the first on 13 January, each of the others a day earlier.
      for (let i = 0; i < 7; i += 1) {
        const id = String(i).repeat(16);
        db.sqlite.prepare('INSERT INTO players VALUES (?,?,?,?,2,?,?,NULL,0,?,0,0,NULL,0)').run(id, id, `Stopped ${i}`, 'madeup', '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', day(13 - i));
        for (const back of [0, 1, 2]) db.sqlite.prepare("INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,'round','v1','{}')").run(id, `${day(13 - i - back)}T08:00:00.000Z`, `${day(13 - i - back)}T08:00:00.000Z`);
      }
      db.sqlite.exec("UPDATE players SET reported = 1 WHERE name = 'Bob'");
      const report = await overview(reader);
      equal(
        report.attention.map((a) => [a.kind, a.text]),
        [
          ['name', 'The name “Bob” has been reported, and is hidden on the boards.'],
          ['error', 'New error this week, once: Oops'],
          ...[0, 1, 2, 3, 4].map((i) => ['stopped', `Stopped ${i} played on 3 days, but not since ${13 - i} January.`]),
          ['stopped', '2 more played on three days or more, then stopped. Accounts lists everyone by when they were last seen.'],
        ],
        'whoever stopped most lately comes first, and past five they’re counted',
      );
      equal(report.attention.at(-1)!.href, '/accounts', 'the count leads to Accounts');
      const shown = await (await get('/', site(db))).text();
      for (const text of [
        '<h2 id="attention">Needs attention <span class="count">8</span></h2>',
        `<li><span class="tag">Name reported</span> <span><a href="/account/${'b'.repeat(16)}">The name “Bob” has been reported, and is hidden on the boards.</a></span></li>`,
        '<li><span class="tag">Error</span> <span><a href="/errors">New error this week, once: Oops</a></span></li>',
        `<li><span class="tag">Stopped playing</span> <span><a href="/account/${'0'.repeat(16)}">Stopped 0 played on 3 days, but not since 13 January.</a></span></li>`,
        '<li><span class="tag">Stopped playing</span> <span><a href="/accounts">2 more played on three days or more, then stopped. Accounts lists everyone by when they were last seen.</a></span></li>',
      ]) check(shown.includes(text), text);
      // The other two kinds: nobody playing, and the nightly clean-up missed.
      const quiet = small();
      quiet.db.sqlite.exec("INSERT INTO rate_counters VALUES ('join:hour:ip:x', '2027-01-17', 1)");
      const THREE_DAYS_ON = NOW + 3 * 86_400_000;
      equal((await overview(new Reader(quiet.db, THREE_DAYS_ON))).attention.map((a) => a.kind), ['cleanup', 'error', 'quiet'], 'the clean-up first, then errors, then that nobody is playing');
      const said = await (await get('/', site(quiet.db, { now: THREE_DAYS_ON }))).text();
      check(said.includes('<li><span class="tag">Clean-up</span> <span>The nightly clean-up hasn’t run.') && said.includes('<li><span class="tag">No play</span> <span>Nobody has played since 20 January.</span></li>'), 'each with its label, and no link where there’s nowhere to go');
    },
  },
  {
    name: 'Reports: a split bar prints each part’s number where there’s room, names the parts beneath, and gives percentages only from 20',
    run: async () => {
      const { db } = small();
      const page = async (): Promise<string> => (await get('/', site(db))).text();
      const few = await page();
      for (const text of [
        '<p class="says"><strong>2</strong> joined, of 6 visits that saw the join window</p>',
        'aria-label="Of 6 visits that saw the join window: Joined 2, Not now 3, Left without choosing 1."',
        '<rect class="p1" x="0.00%" width="33.33%" height="28" rx="4"><title>Joined: 2 of 6</title></rect><text class="on1" x="0.00%" dx="8" y="19">2</text>',
        '<rect class="p3" x="83.33%" width="16.67%" height="28" rx="4"><title>Left without choosing: 1 of 6</title></rect><text class="on3" x="83.33%" dx="8" y="19">1</text>',
        // Six visits: no percentages (one visit would move them by 17 points), and a number on the bar isn't said again.
        '<ul class="legend"><li><span class="key p1"></span>Joined</li><li><span class="key p2"></span>Not now</li><li><span class="key p3"></span>Left without choosing</li></ul>',
      ]) check(few.includes(text), text);
      db.sqlite.exec("UPDATE daily_counts SET count = 40 WHERE what = 'shown' AND day = '2027-01-20'; UPDATE daily_counts SET count = 30 WHERE what = 'notnow'");
      const many = await page();
      for (const text of [
        // 2 of 40 is too narrow a part for its number, on a phone: it's beneath, with the name.
        '<li><span class="key p1"></span>Joined <strong>2</strong> <span class="meta">5%</span></li><li><span class="key p2"></span>Not now <span class="meta">75%</span></li>',
        '<title>Joined: 2 of 40 (5%)</title></rect><rect class="p2" x="5.00%" width="75.00%" height="28" rx="4"><title>Not now: 30 of 40 (75%)</title></rect><text class="on2" x="5.00%" dx="8" y="19">30</text>',
      ]) check(many.includes(text), text);
      // A part of none has no block, but keeps its name and its nought.
      db.sqlite.exec("UPDATE daily_counts SET count = 38 WHERE what = 'notnow'");
      const none = await page();
      check(!none.includes('class="p3"><title>') && !none.includes('<rect class="p3"') && none.includes('<li><span class="key p3"></span>Left without choosing <strong>0</strong> <span class="meta">0%</span></li>'), 'nobody left without choosing');
    },
  },
  {
    name: 'Reports: Accounts says who has been seen lately and how many of its days each account played; an account and Errors lead with their figures',
    run: async () => {
      const { db, reader } = small();
      const run = (sql: string, ...values: Array<string | number>): void => void db.sqlite.prepare(sql).run(...values);
      // Created today, on a device whose clock is two days behind: its rounds are on days before it existed.
      run('INSERT INTO players VALUES (?,?,?,?,2,?,?,NULL,0,?,0,0,NULL,0)', 'c'.repeat(16), 'hash-c', 'Cy', 'madeup', '2027-01-20T07:00:00.000Z', '2027-01-20T07:00:00.000Z', '2027-01-20');
      for (const day of ['18', '19']) run("INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,'round','v1','{}')", 'c'.repeat(16), `2027-01-${day}T08:00:00.000Z`, '2027-01-20T08:00:00.000Z');
      equal((await accounts(reader, 28)).map((a) => [a.name, a.activeDays, a.possibleDays]), [['Ann', 2, 20], ['Bob', 3, 20], ['Mine', 1, 20], ['Cy', 2, 2]], 'days played, of the days each account has existed: never more than there were');

      const s = site(sampleDb(NOW));
      const list = async (more = ''): Promise<string> => (await get(`/accounts${more}`, s)).text();
      const all = await list();
      for (const text of [
        '<p class="says"><strong>6</strong> of 9 accounts seen in the last 7 days</p>',
        'aria-label="Of 9 accounts, by when each was last seen: Seen in the last 7 days 6, 7 to 30 days ago 2, Over 30 days ago 1."',
        // Days ago, to run the eye down; past a month, the date.
        '<td>Today</td>',
        '<td>2 days ago</td>',
        '<td>7 days ago</td>',
        '<td>6 Dec 2026</td>',
        // Never active in the 28 days: a track with nothing on it.
        '<svg class="meter" width="56" height="8" aria-hidden="true"><rect class="track" width="56" height="8" rx="4" /></svg>0 <span class="meta">of 28</span>',
      ]) check(all.includes(text), text);
      equal([...all.matchAll(/<th scope="col"[^>]*><a [^>]*>([^<]+)/g)].map((m) => m[1]).slice(0, 3), ['Name', 'Last seen', 'Active days'], 'what says who is playing comes first');
      const active = (text: string): number[] => [...text.matchAll(/<\/svg>(\d+) <span class="meta">of \d+<\/span>/g)].map((m) => Number(m[1]));
      const most = active(await list('?sort=-active'));
      equal([most.length, most, most[0] > 0, most.at(-1)], [9, [...most].sort((a, b) => b - a), true, 0], 'sorted by active days, the most first');
      check((await list('?mine=1')).includes('<strong>7</strong> of 10 accounts seen in the last 7 days'), 'WM’s own is counted only when it’s shown');

      // Ann takes up Pinpoint today, after Free Practice and the Daily, and plays it more than either.
      [300, 100, 200].forEach((score, i) => run("INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,'round','v1',?)", 'a'.repeat(16), `2027-01-20T10:0${i}:00.000Z`, `2027-01-20T10:0${i}:00.000Z`, JSON.stringify({ mode: 'pinpoint', scope: 'world', score, max: 5000, questions: 5, seconds: 30, device: 'phone' })));
      const ann = await (await get(`/account/${'a'.repeat(16)}`, site(db))).text();
      for (const text of [
        '<div><dt>Last seen</dt><dd><span class="figure">Today</span></dd></div>',
        '<div><dt>Active days</dt><dd><span class="figure">2</span> <span class="meta">of 20 since joining</span></dd></div>',
        '<div><dt>Rounds finished</dt><dd><span class="figure">6</span> <span class="meta">1 abandoned, 1 in progress</span></dd></div>',
        '<div><dt>Dailies posted</dt><dd><span class="figure">0</span></dd></div>',
        '<div><dt>Errors</dt><dd><span class="figure">1</span></dd></div>',
        // A row for each game: rounds, the latest score, the best, and what it's out of.
        '<tr><th scope="row">Pinpoint · World</th><td class="n">3</td><td class="n">200</td><td class="n">300</td><td class="n">5,000</td>',
        '<tr><th scope="row">Free Practice · World</th><td class="n">2</td><td class="n">10</td><td class="n">10</td><td class="n">50</td>',
        '<tr><th scope="row">Daily · World</th><td class="n">1</td><td class="n">10</td><td class="n">10</td><td class="n">50</td>',
      ]) check(ann.includes(text), text);
      equal(['Pinpoint', 'Free Practice', 'Daily'].map((name) => ann.indexOf(`${name} · World</th>`)).every((at, i, all) => at > 0 && (i === 0 || at > all[i - 1])), true, 'the game played most comes first, whenever it was taken up');
      check((await (await get(`/account/${'c'.repeat(16)}`, site(db))).text()).includes('<span class="figure">2</span> <span class="meta">of 2 since joining</span>'), 'never on more days than there were');

      const errors = await (await get('/errors', site(db))).text();
      for (const text of [
        '<div><dt>Accounts affected</dt><dd><span class="figure">1</span></dd></div>',
        '<div><dt>Different errors</dt><dd><span class="figure">1</span> <span class="meta">1 new in the last 7 days</span></dd></div>',
        '<div><dt>Times in all</dt><dd><span class="figure">1</span></dd></div>',
        '<p class="reach"><strong>1 account</strong> · once · last seen today <span class="tag warn">New</span></p>',
      ]) check(errors.includes(text), text);
      const sample = await (await get('/errors', s)).text();
      for (const text of [
        '<dt>Accounts affected</dt><dd><span class="figure">3</span>',
        '<dt>Different errors</dt><dd><span class="figure">2</span> <span class="meta">1 new in the last 7 days</span>',
        '<dt>Times in all</dt><dd><span class="figure">5</span>',
        '<p class="reach"><strong>2 accounts</strong> · 3 times · last seen yesterday <span class="tag warn">New</span></p>',
        // First seen twelve days ago: not new.
        '<p class="reach"><strong>1 account</strong> · twice · last seen 2 days ago</p>',
      ]) check(sample.includes(text), text);
      check(sample.indexOf('2 accounts</strong>') < sample.indexOf('1 account</strong>'), 'the error that reaches the most accounts is first');
    },
  },
  {
    name: 'Reports: the charts’ colours can be read and told apart, in light and in dark',
    run: () => {
      const schemes = [...CSS.matchAll(/--bg:[^}]+/g)].map((m) => Object.fromEntries(m[0].split(';').map((pair) => pair.split(':'))) as Record<string, string>);
      equal(schemes.length, 2, 'light, then dark');
      const linear = (hex: string): number[] => {
        const six = hex.length === 4 ? [...hex.slice(1)].map((c) => c + c).join('') : hex.slice(1);
        return [0, 2, 4].map((i) => parseInt(six.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      };
      /** How well one colour stands out on another, as the accessibility guidelines (WCAG) measure it: 1 to 21. */
      const contrast = (a: string, b: string): number => {
        const [high, low] = [a, b].map((hex) => linear(hex).reduce((n, c, i) => n + c * [0.2126, 0.7152, 0.0722][i], 0)).sort((x, y) => y - x);
        return (high + 0.05) / (low + 0.05);
      };
      /** How far apart two colours look (the distance between them in OKLab, times 100). */
      const apart = (a: string, b: string): number => {
        const lab = (hex: string): number[] => {
          const [r, g, b2] = linear(hex);
          const [l, m, s] = [0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b2, 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b2, 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b2].map(Math.cbrt);
          return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
        };
        const [x, y] = [lab(a), lab(b)];
        return 100 * Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]);
      };
      equal([contrast('#000', '#ffffff').toFixed(1), contrast('#777777', '#fff').toFixed(2), apart('#ff0000', '#ff0000')], ['21.0', '4.48', 0], 'the measures themselves');
      for (const [i, c] of schemes.entries()) {
        const mode = i ? 'dark' : 'light';
        // Words and figures: 4.5 to 1, as for any small text. "Better" and "worse" are words on the page and on a panel;
        // the split bar's numbers sit on its parts; a count and Delete are the page's colour on the accent.
        for (const [ink, on] of [['--good', '--bg'], ['--good', '--surface'], ['--accent', '--bg'], ['--accent', '--surface'], ['--on1', '--accent'], ['--on2', '--part2'], ['--on3', '--part3'], ['--bg', '--accent']]) {
          check(contrast(c[ink], c[on]) >= 4.5, `${mode}: ${ink} on ${on} is ${contrast(c[ink], c[on]).toFixed(2)} to 1`);
        }
        // Marks that have to be seen to read a chart: 3 to 1. The paler columns on a panel and in the key; a meter on its track.
        for (const [mark, on] of [['--mute', '--surface'], ['--mute', '--bg'], ['--accent', '--track']]) {
          check(contrast(c[mark], c[on]) >= 3, `${mode}: ${mark} on ${on} is ${contrast(c[mark], c[on]).toFixed(2)} to 1`);
        }
        // Told apart: the split bar's parts from each other and the last from its panel, and the two tones of the columns.
        for (const [a, b] of [['--accent', '--part2'], ['--part2', '--part3'], ['--accent', '--part3'], ['--part3', '--surface'], ['--accent', '--mute']]) {
          check(apart(c[a], c[b]) >= 15, `${mode}: ${a} and ${b} are ${apart(c[a], c[b]).toFixed(1)} apart`);
        }
      }
    },
  },
  {
    name: 'Reports: Questions adds up one game on one map, by level: marks, skips, hints and time; a place and a wrong place are listed from five',
    run: async () => {
      const { db, reader, total, pick } = counted();
      // Pinpoint, World. Peru at the first level: 4 right in 3 to 5 s, 2 near with a hint, 1 skipped before it could be timed.
      total('pinpoint', 'world', 'easy', 'PER', 'location', 10, 1, 0, '', 4);
      total('pinpoint', 'world', 'easy', 'PER', 'location', 6, 3, 1, '', 2);
      total('pinpoint', 'world', 'easy', 'PER', 'location', 0, -1, 0, 'skip', 1);
      total('pinpoint', 'world', 'hard', 'PER', 'location', 0, 6, 0, '', 3);
      total('pinpoint', 'world', 'hard', 'LAO', 'location', 10, 0, 0, '', 4); // one short of being listed
      // Not this game's, not this map's, and counted by rules that no longer hold.
      total('daily', 'world', '', 'PER', 'location', 10, 0, 0, '', 50);
      total('pinpoint', 'china', 'easy', 'CN-SC', 'location', 10, 0, 0, '', 9);
      db.sqlite.prepare("INSERT INTO answer_totals VALUES (?, 'pinpoint', 'world', 'easy', 'PER', 'location', 10, 0, 0, '', 100)").run(ANSWER_RULES - 1);
      pick('pinpoint', 'world', 'PER', 'location', 'BOL', 6);
      pick('pinpoint', 'world', 'PER', 'location', 'ECU', 4); // one short
      pick('pinpoint', 'world', 'LAO', 'location', 'VNM', 5);
      pick('daily', 'world', 'PER', 'location', 'CHL', 40);
      equal(FEWEST_LISTED, 5, 'from five');

      const q = await questions(reader, 'pinpoint', 'world', '', '');
      const whole = { answers: 14, marks: 92, byMarks: [4, 0, 0, 0, 0, 0, 2, 0, 0, 0, 8], full: 8, none: 4, skipped: 1, hints: 2, over: 0, under: 0, took: [4, 4, 0, 2, 0, 0, 3], timed: 13 };
      equal(q.all, whole, 'every level');
      equal([q.places, q.levels, q.asked, q.level, q.kind, q.few], [2, ['easy', 'hard'], ['location'], '', '', 1], 'what it is about');
      equal(q.byLevel.map((l) => [l.level, l.answers, l.marks, l.full, l.none, l.timed]), [['easy', 7, 52, 4, 1, 6], ['hard', 7, 40, 4, 3, 7]], 'each level');
      equal(q.lines.map((l) => [l.place, l.asking, l.answers, l.marks, l.picked.map((w) => [w.picked, w.count])]), [['PER', 'location', 10, 52, [['BOL', 6]]]], 'Peru is listed, Laos has too few; Ecuador was given too seldom');
      equal(q.mixed.map((w) => [w.place, w.picked, w.count]), [['PER', 'BOL', 6], ['LAO', 'VNM', 5]], 'given instead, the most frequent first');
      // Half of the 13 timed answers were in by the second band: 4 under 3 s, then 4 more under 5.
      equal([middleBand(q.all), middleBand({ took: [0, 0, 0, 0, 0, 0, 0], timed: 0 }), middleBand({ took: [1, 0, 0, 0, 0, 0, 1], timed: 2 })], [1, -1, 0], 'the middle band');
      const hard = await questions(reader, 'pinpoint', 'world', 'hard', '');
      equal([hard.level, hard.all.answers, hard.all.full, hard.lines.length, hard.few, hard.byLevel.length], ['hard', 7, 4, 0, 2, 2], 'one level: its answers, and each level still');
      equal((await questions(reader, 'pinpoint', 'world', 'nonsense', 'nonsense')).all, whole, 'a level or kind it hasn’t got is every one');
      equal((await questions(reader, 'pinpoint', 'china', '', '')).all.answers, 9, 'the other map');

      const s = site(db);
      const text = await (await get('/questions?game=pinpoint', s)).text();
      for (const shown of [
        '<p class="says"><strong>8</strong> of 14 answers had full marks</p>',
        'aria-label="Of 14 answers, by their marks: Full marks 8, Some marks 2, No marks 4."',
        '<dt>Average marks</dt><dd><span class="figure">6.6</span> <span class="meta">out of 10</span></dd>',
        '<dt>Skipped</dt><dd><span class="figure">1</span>',
        '<dt>With a hint</dt><dd><span class="figure">2</span>',
        '<dt>Half answered in</dt><dd><span class="figure">Under 5 s</span> <span class="meta">of 13 timed</span></dd>',
        'Pinpoint, World: every answer of a finished round. 2 places have been asked. The totals carry no dates, so nothing here is by day.',
        // Both charts can be read: a step pointed at, and all of it for a screen reader.
        'data-tip="10 marks: 8 answers"',
        'data-tip="1 mark: 0 answers"',
        'data-tip="Under 3 s: 4 answers"',
        'data-tip="3 to 5 s: 4 answers"',
        'data-tip="60 s or more: 3 answers"',
        '13 answers timed, 1 not.',
        'aria-label="Seconds to answer: Under 3 s, 4; 3 to 5 s, 4; 5 to 10 s, 0; 10 to 20 s, 2; 20 to 30 s, 0; 30 to 60 s, 0; 60 s or more, 3."',
        // The levels, in the words Pinpoint's start window uses.
        '<option value="easy">Easy</option><option value="hard">Normal</option>',
        '>Easy</a></th><td class="n">7</td>',
        '>Normal</a></th><td class="n">7</td>',
        // Peru, by name, with what was given instead of it most often. Laos only where a wrong place is listed.
        '<th scope="row">Peru</th><td class="n">10</td>',
        'Bolivia <span class="meta">6</span>',
        '1 more has fewer.',
        '<th scope="row">Laos</th><td>Vietnam</td><td class="n">5</td>',
        '<th scope="col" aria-sort="ascending"><a href="/questions?game=pinpoint&amp;scope=world&amp;sort=-marks#places">Average marks',
      ]) check(text.includes(shown), shown);
      for (const absent of ['Ecuador', 'Chile', 'Sichuan', 'id="kinds"', 'id="estimates"', 'id="review"', 'Show all', 'Read at']) check(!text.includes(absent), `no ${absent}`);
      equal(text.match(/<th scope="row">Laos<\/th>/g)?.length, 1, 'Laos isn’t among the places');
      const atHard = await (await get('/questions?game=pinpoint&level=hard', s)).text();
      for (const shown of ['<strong>4</strong> of 7 answers had full marks', '<option value="hard" selected>Normal</option>', 'Pinpoint, World, Normal: every answer', 'No place has 5 answers yet.', '2 more have fewer.', 'the wrong place given most often, over every level.', 'id="mixed"']) check(atHard.includes(shown), shown);
      check(!atHard.includes('id="levels"'), 'one level has no table of levels');
      equal([placeName('PER'), placeName('CN-SC'), placeName('XX-NEW')], ['Peru', 'Sichuan', 'XX-NEW'], 'a place by its name; one not known here by its id');
    },
  },
  {
    name: 'Reports: Questions tells the kinds of question apart, estimates too low from too high, and what Review remembered by how long ago; the places can be put in another order',
    run: async () => {
      const { db, reader, total } = counted();
      total('daily', 'world', '', 'PER', 'capital', 10, 1, 0, '', 5);
      total('daily', 'world', '', 'PER', 'capital', 0, 2, 0, '', 1);
      total('daily', 'world', '', 'KEN', 'capital', 10, 1, 0, '', 6);
      total('daily', 'world', '', 'PER', 'population', 4, 3, 0, 'under', 3);
      total('daily', 'world', '', 'PER', 'population', 7, 3, 0, 'over', 2);
      total('daily', 'world', '', 'PER', 'population', 10, 3, 0, '', 1);
      const q = await questions(reader, 'daily', 'world', '', '');
      equal(q.kinds.map((k) => [k.asking, k.answers, k.marks, k.under, k.over]), [['capital', 12, 110, 0, 0], ['population', 6, 36, 3, 2]], 'each kind, in the Daily’s order');
      equal([q.asked, q.levels, q.byLevel], [['capital', 'population'], [], []], 'kinds, and no levels');
      const capital = await questions(reader, 'daily', 'world', '', 'capital');
      equal([capital.kind, capital.all.answers, capital.places, capital.lines.map((l) => l.place).sort()], ['capital', 12, 2, ['KEN', 'PER']], 'one kind');

      const s = site(db);
      const page = async (more: string): Promise<string> => (await get(`/questions${more}`, s)).text();
      const daily = await page('');
      for (const shown of [
        '<option value="daily" selected>Daily</option>',
        '<option value="capital">Capital</option><option value="population">Population</option>',
        '<h2 id="kinds">Kinds of question</h2>',
        '>Capital</a></th><td class="n">12</td>',
        '>Population</a></th><td class="n">6</td>',
        'aria-label="Population: of 5 estimates that missed the figure: Too low 3, Too high 2."',
        'A place is listed from 5 answers of one kind',
      ]) check(daily.includes(shown), shown);
      for (const mode of Object.keys(GAME_NAMES)) check(daily.includes(`<option value="${mode}"`), `${mode} can be picked`);
      // The lowest average marks first; a heading tapped turns the order round, and tapped again turns it back.
      const order = (text: string): string[] => [.../<table class="places">.*?<\/table>/s.exec(text)![0].matchAll(/<th scope="row">([^<]+)<\/th><td>([^<]+)</g)].map((m) => `${m[1]} ${m[2]}`);
      equal(order(daily), ['Peru Population', 'Peru Capital', 'Kenya Capital'], 'hardest first');
      equal(order(await page('?sort=-marks')), ['Kenya Capital', 'Peru Capital', 'Peru Population'], 'best known first');
      equal(order(await page('?sort=place')), ['Kenya Capital', 'Peru Capital', 'Peru Population'], 'by name');
      equal(order(await page('?sort=-answers')), ['Kenya Capital', 'Peru Capital', 'Peru Population'], 'most answers first: 6, 6 and 6, then by name');
      check((await page('?sort=-marks')).includes('aria-sort="descending"><a href="/questions?game=daily&amp;scope=world&amp;sort=marks#places">Average marks'), 'and back');
      const one = await page('?kind=capital');
      for (const shown of ['<option value="capital" selected>Capital</option>', 'Daily, World, Capital: every answer', '<strong>11</strong> of 12 answers had full marks', 'A place is listed from 5 answers:']) check(one.includes(shown), shown);
      for (const absent of ['id="kinds"', 'id="estimates"', '>Kind</a>']) check(!one.includes(absent), `one kind: no ${absent}`);

      // Review: remembered or not, by how long since the place was last asked. Capital Flight names its own levels.
      total('review', 'world', '', 'PER', 'capital', 10, 1, 0, '', 4);
      total('review', 'world', '', 'PER', 'area', 2, 1, 0, 'over', 2);
      const review = (asking: string, days: number, remembered: number, count: number): void => void db.sqlite.prepare("INSERT INTO review_totals VALUES (?, 'world', 'PER', ?, ?, ?, ?)").run(ANSWER_RULES, asking, days, remembered, count);
      review('capital', 2, 1, 3);
      review('capital', 2, 0, 1);
      review('area', 0, 0, 2);
      review('capital', 7, 1, 2);
      total('flight', 'china', 'medium', 'CN-SC', 'capital', 10, 1, 0, '', 2);
      total('flight', 'china', 'hard', 'CN-SC', 'capital', 0, 1, 0, '', 2);
      total('flight', 'china', 'later', 'CN-SC', 'capital', 0, 1, 0, '', 1);
      const fresh = site(db);
      const remembered = await (await get('/questions?game=review', fresh)).text();
      for (const shown of [
        '<h2 id="review">Remembered</h2>',
        '<th scope="row">The same day</th><td class="n">2</td>',
        '<th scope="row">2 to 3 days</th><td class="n">4</td>',
        '<th scope="row">91 days or more</th><td class="n">2</td>',
        '</svg>3</td><td class="n">1</td>',
      ]) check(remembered.includes(shown), shown);
      const ofCapital = await (await get('/questions?game=review&kind=capital', fresh)).text();
      check(!ofCapital.includes('The same day') && ofCapital.includes('2 to 3 days'), 'Review, one kind');
      const flight = await (await get('/questions?game=flight&scope=china', fresh)).text();
      // 中国's two levels, `medium` and `hard`, are its Easy and Normal (28 Dec 2026).
      for (const shown of ['<option value="china" selected>中国</option>', '>Easy</a>', '>Normal</a>', '>later</a>']) check(flight.includes(shown), shown);
      // Characters is played on 中国 only; a game with nothing counted says so, and so does a game this site doesn't know.
      check((await (await get('/questions?game=characters&scope=world', fresh)).text()).includes('No answers have been counted for Characters, 中国 yet.'), 'Characters');
      check((await (await get('/questions?game=bigger', fresh)).text()).includes('No answers have been counted for Size Off, World yet.'), 'nothing yet');
      check((await (await get('/questions?game=tomorrow', fresh)).text()).includes('<option value="daily" selected>'), 'a game it doesn’t know is the Daily');
    },
  },
  {
    name: 'Reports: Questions keeps a game’s totals for five minutes, lists 25 places until asked for all, and shows a place it doesn’t know as text',
    run: async () => {
      const db = sampleDb(NOW);
      const memory: Memory = {};
      const at = (minutes: number): Site => site(db, { memory, now: NOW + minutes * 60_000 });
      const reads = async (where: string, s: Site): Promise<[number, string]> => {
        db.log.length = 0;
        const text = await (await get(where, s)).text();
        return [db.log.length, text];
      };
      const [first, page] = await reads('/questions', at(0));
      equal(first, 2, 'the answers and the wrong places: two reads');
      check(!page.includes('Read at'), 'just read');
      const rows = (text: string): number => (/<table class="places">.*?<\/table>/s.exec(text)![0].match(/<tr>/g)?.length ?? 0) - 1;
      const all = Number(/<button>Show all ([\d,]+)<\/button>/.exec(page)?.[1].replace(',', ''));
      equal([rows(page), all > PLACES_LISTED], [PLACES_LISTED, true], 'the first 25');
      // Another kind, another order, all the places: nothing is read again.
      const [second, capital] = await reads('/questions?kind=capital&sort=-answers', at(1));
      equal(second, 0, 'kept');
      check(capital.includes('Read at 12:00, and kept for 5 minutes.'), 'and says when it was read');
      const [third, whole] = await reads('/questions?all=1', at(4.9));
      equal([third, rows(whole)], [0, all], 'every place');
      check(whole.includes(`<button>Show the first ${PLACES_LISTED}</button>`) && !whole.includes('name="all"'), 'and back to the first 25');
      equal((await reads('/questions?game=pinpoint', at(4.9)))[0], 2, 'another game is read');
      equal(TOTALS_KEPT_MS, 5 * 60_000, 'five minutes');
      const [later, again] = await reads('/questions', at(5));
      equal(later, 2, 'read again after five minutes');
      check(!again.includes('Read at'), 'and no longer says so');
      equal((await reads('/questions', site(db, { memory: undefined })))[0] + (await reads('/questions', site(db, { memory: undefined })))[0], 4, 'with no memory, every time');
      equal((await reads('/questions?game=review', at(5)))[0], 3, 'Review reads what was remembered too');
      // What's kept: each game read in the last five minutes, and nothing older.
      equal([...memory.totals!.keys()], ['pinpoint world', 'daily world', 'review world'], 'three games kept');
      await reads('/questions?game=flight', at(9.95));
      equal([...memory.totals!.keys()], ['daily world', 'review world', 'flight world'], 'Pinpoint’s were read over five minutes ago, and go');
      await reads('/questions?game=flight', at(-1));
      equal([...memory.totals!.keys()], ['flight world'], 'a clock that has gone back keeps nothing from ahead of it');

      // A place and a level the app has since been given, or text that isn't either: shown as it came, never run.
      const { db: odd, total, pick } = counted();
      total('silhouette', 'world', '<i>new</i>', '<b>X</b>', 'outline', 10, 0, 0, '', 6);
      total('silhouette', 'world', 'rotated', 'PER', '<u>kind</u>', 10, 0, 0, '', 6);
      pick('silhouette', 'world', '<b>X</b>', 'outline', '<img src=x>', 9);
      const text = await (await get(`/questions?${new URLSearchParams({ game: 'silhouette', sort: '"><script>y', level: '"><script>z' })}`, site(odd))).text();
      for (const bad of ['<b>X', '<i>new', '<u>kind', '<img src=x', '<script>y', '<script>z']) check(!text.includes(bad), `${bad} is escaped`);
      for (const shown of ['&lt;b&gt;X&lt;/b&gt;', '&lt;i&gt;new&lt;/i&gt;', '&lt;u&gt;kind&lt;/u&gt;', '&lt;img src=x&gt;', '>Hard</a>']) check(text.includes(shown), shown);
    },
  },
  {
    name: 'Reports: Feedback lists what testers wrote, and each reported question once with everyone who reported it, the newest first; WM’s own and an account that has left are left out',
    run: async () => {
      const { db, reader, sent } = withFeedback();
      const nothing = await (await get('/feedback', site(db))).text();
      for (const text of ['<a href="/feedback" aria-current="page">Feedback</a>', 'Nobody has written any yet.', 'No mistake has been reported yet.', '<dt>Feedback</dt><dd><span class="figure">0</span> <span class="meta">none in the last 7 days</span>', '<dt>Questions reported</dt><dd><span class="figure">0</span> <span class="meta">none in the last 7 days</span>']) check(nothing.includes(text), text);
      sent();
      const report = await feedback(reader);
      equal(report.said.map((f) => [f.name, f.at.slice(5, 16), f.text, f.device, f.version]), [
        ['Ann', '01-20T09:00', 'The newest.\nOn two lines.', 'phone', 'v1'],
        ['Bob', '01-14T00:00', 'Six days ago', 'desktop', 'v1'],
        ['Ann', '01-13T23:59', 'In the same second, sent after it', 'phone', 'v1'],
        ['Ann', '01-13T23:59', 'Seven days ago', 'phone', 'v1'],
      ], 'the feedback, the newest first, and of two sent in one second the later');
      equal(report.reported.map((q) => [q.mode, q.scope, q.place, q.asking, q.last.slice(5, 13), q.reporters.map((who) => `${who.name}: ${who.note}`)]), [
        ['daily', 'world', 'PRY', 'capital', '01-20T07', ['Ann: ']],
        ['flight', 'world', 'PRY', 'capital', '01-19T08', ['Bob: It should be Asunción.', 'Ann: ']],
        ['characters', 'china', 'CN-GS', 'chineseName', '01-14T00', ['Bob: ']],
        ['silhouette', 'world', 'ISL', 'outline', '01-13T23', ['Bob: ']],
        ['daily', 'china', 'CN-AH', 'area', '01-11T00', ['Bob: ']],
        ['daily', 'world', 'PRY', 'population', '01-10T07', ['Ann: Too high']],
        ['daily', 'world', '<b>X</b>', 'capital', '01-09T00', ['Bob: ']],
      ], 'each question once, by when it was last reported, with whoever reported it, the latest first');
      equal([report.senders, report.accounts, report.own], [2, 2, 1], 'two accounts sent something, of two that count');
      equal(report.reported[1].reporters.map((who) => [who.player, who.device, who.version]), [[BOB, 'tablet', 'v2'], [ANN, 'tablet', 'v2']], 'whose each report is, and what it was sent on');

      const page = await (await get('/feedback', site(db))).text();
      for (const text of [
        '<dt>Feedback</dt><dd><span class="figure">4</span> <span class="meta">2 in the last 7 days</span>',
        '<dt>Questions reported</dt><dd><span class="figure">7</span> <span class="meta">3 in the last 7 days, 1 by more than one account</span>',
        '<dt>Accounts that wrote or reported</dt><dd><span class="figure">2</span> <span class="meta">of 2 in the beta</span>',
        'Your own account is left out.',
        // Whose it is, when, and that it's new; then the words as they were typed, on their own lines; then what it was sent on.
        `<p class="reach"><a href="/account/${ANN}"><bdi>Ann</bdi></a> <span class="meta">20 Jan 2027, 09:00</span> <span class="tag warn">New</span></p>\n<p class="said" dir="auto">The newest.\nOn two lines.</p>\n<p class="meta">phone · app v1</p>`,
        `<p class="reach"><a href="/account/${BOB}"><bdi>Bob</bdi></a> <span class="meta">14 Jan 2027, 00:00</span> <span class="tag warn">New</span></p>\n<p class="said" dir="auto">Six days ago</p>\n<p class="meta">desktop · app v1</p>`,
        `<span class="meta">13 Jan 2027, 23:59</span></p>\n<p class="said" dir="auto">Seven days ago</p>`,
        // A question: what it asks about, its game (which leads to how it's answered), by how many, and when last.
        '<p class="reach"><strong>Paraguay</strong>, Capital <span class="tag warn">New</span></p>\n<p><a href="/questions?game=flight&amp;scope=world&amp;kind=capital">Capital Flight, World</a> · <strong>2 accounts</strong> · last reported yesterday</p>',
        '<a href="/questions?game=daily&amp;scope=world&amp;kind=capital">Daily, World</a> · <strong>1 account</strong> · last reported today</p>',
        '<a href="/questions?game=characters&amp;scope=china&amp;kind=chineseName">Characters, 中国</a> · <strong>1 account</strong> · last reported 6 days ago</p>',
        '<p class="reach"><strong>Iceland</strong>, Outline</p>',
        // What someone said of it, and who; then whoever said nothing.
        `<p class="said" dir="auto">It should be Asunción.</p><p class="meta from"><a href="/account/${BOB}"><bdi>Bob</bdi></a> <span class="meta">19 Jan 2027, 08:00 · tablet · app v2</span></p>`,
        `<p class="meta">With no note: <a href="/account/${ANN}"><bdi>Ann</bdi></a> <span class="meta">12 Jan 2027, 08:00 · tablet · app v2</span></p>`,
        '<p class="reach"><strong>&lt;b&gt;X&lt;/b&gt;</strong>, Capital</p>',
      ]) check(page.includes(text), text);
      equal(timesIn(page, '<span class="tag warn">New</span>'), 5, 'New: two pieces of feedback and three questions from the last 7 days, the first of them 6 days ago');
      for (const hidden of ['From my own phone', 'just left', 'My own note', 'A note that has gone', 'Laos', 'Kenya', 'Pinpoint', '<b>X']) check(!page.includes(hidden), `${hidden} isn’t shown`);
      const order = ['The newest.', 'Six days ago', 'In the same second', 'Seven days ago', 'Daily, World', 'Capital Flight, World', 'Characters, 中国', 'Silhouette, World', 'Daily, 中国', 'Too high', '&lt;b&gt;X'].map((text) => page.indexOf(text));
      check(order.every((at, i) => at > (order[i - 1] ?? 0)), `the feedback, then the questions, each the newest first (${order})`);

      // Beside a question, what the game holds as its answer: nothing for one answered on the map, or a place not known here.
      const item = (name: string, kind: string): string => page.slice(page.indexOf(`<strong>${name}</strong>, ${kind}`)).split('</li>')[0];
      const paraguay = worldFacts.units.find((unit) => unit.id === 'PRY')!;
      const anhui = chinaFacts.units.find((unit) => unit.id === 'CN-AH')!;
      const people = `${paraguay.population.value.toLocaleString('en-GB')} people (${paraguay.population.year})`;
      const land = `${anhui.area.value.toLocaleString('en-GB')} km² (${anhui.area.refDate.slice(0, 4)})`;
      equal(
        [['Paraguay', 'Capital'], ['Paraguay', 'Population'], ['Gansu', 'Chinese name'], ['Anhui', 'Area'], ['Iceland', 'Outline'], ['&lt;b&gt;X&lt;/b&gt;', 'Capital']].map(([name, kind]) => /In the data: <bdi>([^<]*)<\/bdi>/.exec(item(name, kind))?.[1] ?? null),
        ['Asuncion', people, '甘肃省; short name 甘 or 陇', land, null, null],
        'in the data',
      );
      equal([placeFact('PRY', 'capital'), placeFact('PRY', 'population'), placeFact('CN-AH', 'area'), placeFact('PRY', 'chineseName'), placeFact('CN-AH', 'outline'), placeFact('CN-AH', 'location'), placeFact('PRY', 'x'), placeFact('nowhere', 'capital')], ['Asuncion', people, land, '', '', '', '', ''], 'what the game holds, or nothing');
      check(/^\d{1,3}(,\d{3})+ people \(20\d\d\)$/.test(people) && /^\d{1,3}(,\d{3})+ km² \(20\d\d\)$/.test(land), `a figure, what it counts and its year (${people}; ${land})`);
      // The capital is the one the game shows, which isn't always the file's: it corrects some as it loads them, and
      // takes a second capital too. Every place is held to the game's own list of right cities.
      const right = (facts: unknown): Array<[string, string[]]> => lightUnitsFromFacts(facts as FactsFile).map((unit) => [unit.id, capitalsOf(unit).map((city) => city.label)]);
      const places = [...right(worldFacts), ...right(chinaFacts)];
      for (const [id, [shown, ...also]] of places) equal(placeFact(id, 'capital'), also.length ? `${shown}; also right: ${also.join(', ')}` : shown, `the capital of ${id}`);
      check(places.length > 240 && places.filter(([, cities]) => cities.length > 1).length >= 10, `every place of both maps, some with a second capital (${places.length})`);
      equal(['UKR', 'BDI', 'ISR', 'ZAF', 'CN-AH'].map((id) => placeFact(id, 'capital')), ['Kyiv', 'Gitega; also right: Bujumbura', 'Jerusalem; also right: Tel Aviv', 'Pretoria; also right: Cape Town, Bloemfontein', 'Hefei'], 'a corrected capital, and a second one');
      equal(worldFacts.units.find((unit) => unit.id === 'UKR')!.capital, 'Kiev', 'the file’s own isn’t what the game shows');
      // Characters asks the name or, at Short names, its one character: a report doesn't say which, so both are given.
      equal(['CN-AH', 'CN-GS', 'CN-SN'].map((id) => placeFact(id, 'chineseName')), ['安徽省; short name 皖', '甘肃省; short name 甘 or 陇', '陕西省; short name 陕 or 秦'], 'the name in Chinese and its short names');
    },
  },
  {
    name: 'Reports: Feedback lists the newest 10 pieces and 25 questions until asked for all, and each list has a button of its own',
    run: async () => {
      const { db, wrote, reported } = withFeedback();
      const pad = (n: number): string => String(n).padStart(2, '0');
      for (let n = 1; n <= FEEDBACK_LISTED + 2; n += 1) wrote(ANN, `2027-01-18T10:${pad(n)}:00.000Z`, `Piece ${pad(n)}.`);
      for (let n = 1; n <= MISTAKES_LISTED + 2; n += 1) reported(BOB, `2027-01-18T11:${pad(n)}:00.000Z`, 'daily', 'world', `P${pad(n)}`, 'capital');
      const shown = (page: string): unknown => [timesIn(page, '>Piece '), timesIn(page, '<strong>P'), page.includes('Piece 03.'), page.includes('Piece 02.'), page.includes('<strong>P03</strong>'), page.includes('<strong>P02</strong>')];
      const first = await (await get('/feedback', site(db))).text();
      equal(shown(first), [FEEDBACK_LISTED, MISTAKES_LISTED, true, false, true, false], 'the newest of each');
      equal([FEEDBACK_LISTED, MISTAKES_LISTED], [10, 25], 'as the page’s name for this test says');
      // Ann only wrote, and Bob only reported: two accounts sent something.
      for (const text of ['<form action="/feedback#written"><input type="hidden" name="all" value="written"><button>Show all 12 pieces of feedback</button></form>', '<form action="/feedback#mistakes"><input type="hidden" name="all" value="mistakes"><button>Show all 27 reported questions</button></form>', '<span class="figure">12</span>', '<span class="figure">27</span>', '<dt>Accounts that wrote or reported</dt><dd><span class="figure">2</span>']) check(first.includes(text), text);
      // Each button brings all of its own list, and leaves the other as it is: its form carries what the other shows.
      const written = await (await get('/feedback?all=written', site(db))).text();
      equal(shown(written), [FEEDBACK_LISTED + 2, MISTAKES_LISTED, true, true, true, false], 'all the feedback, and the questions as they were');
      for (const text of ['<form action="/feedback#written"><button>Show only the newest 10</button></form>', '<form action="/feedback#mistakes"><input type="hidden" name="all" value="written"><input type="hidden" name="all" value="mistakes"><button>Show all 27 reported questions</button></form>']) check(written.includes(text), text);
      const reportedOnly = await (await get('/feedback?all=mistakes', site(db))).text();
      equal(shown(reportedOnly), [FEEDBACK_LISTED, MISTAKES_LISTED + 2, true, false, true, true], 'all the questions, and the feedback as it was');
      for (const text of ['<form action="/feedback#written"><input type="hidden" name="all" value="written"><input type="hidden" name="all" value="mistakes"><button>Show all 12 pieces of feedback</button></form>', '<form action="/feedback#mistakes"><button>Show only the newest 25</button></form>']) check(reportedOnly.includes(text), text);
      const all = await (await get('/feedback?all=written&all=mistakes', site(db))).text();
      equal(shown(all), [FEEDBACK_LISTED + 2, MISTAKES_LISTED + 2, true, true, true, true], 'all of both');
      for (const text of ['<form action="/feedback#written"><input type="hidden" name="all" value="mistakes"><button>Show only the newest 10</button></form>', '<form action="/feedback#mistakes"><input type="hidden" name="all" value="written"><button>Show only the newest 25</button></form>']) check(all.includes(text), text);
      equal(shown(await (await get('/feedback?all=1&all=yes', site(db))).text()), shown(first), 'only a list’s own name asks for all of it');
      // With no more than are listed, there's nothing to ask for.
      db.sqlite.exec("DELETE FROM feedback WHERE text IN ('Piece 01.', 'Piece 02.'); DELETE FROM question_reports WHERE place IN ('P01', 'P02')");
      const exact = await (await get('/feedback', site(db))).text();
      equal([shown(exact), exact.includes('Show all'), exact.includes('Show only the newest')], [[FEEDBACK_LISTED, MISTAKES_LISTED, true, false, true, false], false, false], 'ten and twenty-five: no button');
    },
  },
  {
    name: 'Reports: Dealt with deletes the reports of one question and nothing else, and leaves one sent since the page was drawn; only a press from this site counts',
    run: async () => {
      const { db, reported, sent } = withFeedback();
      sent();
      const s = site(db);
      const rows = (): string[] => db.sqlite.prepare('SELECT player_id, mode, scope, place, asking FROM question_reports ORDER BY mode, scope, place, asking, player_id').all().map((row) => `${String(row.player_id)[0]} ${row.mode} ${row.scope} ${row.place} ${row.asking}`);
      const without = (list: string[], ...gone: string[]): string[] => list.filter((row) => !gone.includes(row));
      const counts = (): unknown => ['feedback', 'players', 'events'].map((table) => db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n);
      const [everything, others] = [rows(), counts()];
      equal(everything.length, 12, 'twelve reports, of nine questions');
      type Fields = Record<'mode' | 'scope' | 'place' | 'asking' | 'until', string>;
      const press = (fields: Partial<Fields>, headers: Record<string, string> = { Origin: SITE }, to = s, more: string[][] = []) =>
        handleReports(new Request(`${SITE}/feedback/dealt`, { method: 'POST', headers, body: new URLSearchParams([...Object.entries(fields), ...more]) }), to);
      // The Capital Flight question: Bob reported it last of those the page shows, Ann before him. WM's own account
      // and one that has left reported it later still; the page shows neither.
      const FLIGHT: Fields = { mode: 'flight', scope: 'world', place: 'PRY', asking: 'capital', until: '2027-01-19T08:00:00.000Z' };

      // The button: under each question, behind a line that says what it does. Its form names the question and the
      // time of the latest report shown, as the database holds them.
      const page = await (await get('/feedback', s)).text();
      const form = (q: Fields, kept = ''): string => `<form method="post" action="/feedback/dealt"><input type="hidden" name="mode" value="${q.mode}"><input type="hidden" name="scope" value="${q.scope}"><input type="hidden" name="place" value="${q.place}"><input type="hidden" name="asking" value="${q.asking}"><input type="hidden" name="until" value="${q.until}">${kept}<button class="danger">Delete the reports</button></form></details>\n</li>`;
      for (const text of [
        '<details><summary>Dealt with…</summary>\n<p>This deletes every report of this question, and what was said with them. A report sent after this page was opened is kept. <strong>It can’t be undone.</strong></p>\n<form method="post" action="/feedback/dealt">',
        form(FLIGHT),
        form({ mode: 'daily', scope: 'world', place: 'PRY', asking: 'capital', until: '2027-01-20T07:00:00.000Z' }),
        // A place's id is whatever the database holds: it is text here too.
        form({ mode: 'daily', scope: 'world', place: '&lt;b&gt;X&lt;/b&gt;', asking: 'capital', until: '2027-01-09T00:00:00.000Z' }),
      ]) check(page.includes(text), text);
      equal([timesIn(page, '<summary>Dealt with…</summary>'), timesIn(page, 'action="/feedback/dealt"'), timesIn(page, 'role="status"')], [7, 7, 0], 'one for each of the seven questions shown, none for feedback, and nothing said yet');
      check(!page.includes('<details open'), 'closed until asked for');
      const allOfBoth = await (await get('/feedback?all=written&all=mistakes&all=x', s)).text();
      check(allOfBoth.includes(form(FLIGHT, '<input type="hidden" name="all" value="written"><input type="hidden" name="all" value="mistakes">')), 'the form carries which lists show all of theirs');

      // Only a press of the site's own button, by someone signed in.
      for (const [what, answer, status] of [
        ['another website', press(FLIGHT, { Origin: 'https://evil.example' }), 403],
        ['a hidden origin', press(FLIGHT, { Origin: 'null' }), 403],
        ['no origin', press(FLIGHT, {}), 403],
        ['signed out', press(FLIGHT, undefined, site(db, { allowed: async () => false })), 403],
        ['no database', press(FLIGHT, undefined, site(undefined)), 503],
        ['a plain link', get('/feedback/dealt', s), 404],
        ['another method', get('/feedback/dealt', s, 'PUT'), 405],
        ['another address', handleReports(new Request(`${SITE}/feedback`, { method: 'POST', headers: { Origin: SITE }, body: new URLSearchParams(FLIGHT) }), s), 405],
      ] as Array<[string, Promise<Response>, number]>) equal((await answer).status, status, what);
      equal(rows(), everything, 'none of those deleted anything');
      // Nor does a press that doesn't say which question, or up to when.
      const { place: _place, ...noPlace } = FLIGHT;
      const { until: _until, ...noTime } = FLIGHT;
      void [_place, _until];
      for (const fields of [{}, noPlace, noTime, { ...FLIGHT, until: '2027-01-20' }, { ...FLIGHT, until: 'z' }, { ...FLIGHT, until: '2027-01-20T08:00:00.000Z OR 1' }, { ...FLIGHT, mode: 'x'.repeat(81) }, { ...FLIGHT, asking: '' }]) {
        const answer = await press(fields);
        equal([answer.status, answer.headers.get('Location')], [303, '/feedback?done=nothing#mistakes'], `incomplete: ${JSON.stringify(fields).slice(0, 60)}`);
      }
      equal((await handleReports(new Request(`${SITE}/feedback/dealt`, { method: 'POST', headers: { Origin: SITE } }), s)).headers.get('Location'), '/feedback?done=nothing#mistakes', 'nothing sent');
      equal(rows(), everything, 'nor did those');

      // Overview, open in another tab, before anything goes.
      const home = await (await get('/', s)).text();
      check(home.includes('A mistake has been reported in 3 questions in the last 7 days.'), 'three questions in the last 7 days');
      let mark = /data-live="([^"]+)"/.exec(home)![1];
      const live = async (): Promise<number> => {
        const answer = await get(`/live?seen=${encodeURIComponent(mark)}`, s);
        mark = answer.headers.get('X-Mark') ?? mark;
        return answer.status;
      };
      equal(await live(), 204, 'nothing new yet');

      // The press. Bob's and Ann's reports of that question go; the two sent after the time the page showed stay
      // (and stay out of sight), and so does the same place and kind in another game.
      db.log.length = 0;
      const done = await press(FLIGHT);
      equal([done.status, done.headers.get('Location'), done.headers.get('Cache-Control')], [303, '/feedback?done=dealt#mistakes', 'private, no-store'], 'back to the list');
      equal(db.log, ['DELETE FROM question_reports WHERE mode = ? AND scope = ? AND place = ? AND asking = ? AND at <= ?'], 'one statement, and nothing read');
      equal(rows(), without(everything, 'a flight world PRY capital', 'b flight world PRY capital'), 'those two reports and no other');
      check(rows().includes('m flight world PRY capital') && rows().includes('f flight world PRY capital') && rows().includes('a daily world PRY capital'), 'later ones, and another game’s question, are kept');
      equal(counts(), others, 'no feedback, account or record goes');
      const after = await (await get(done.headers.get('Location')!.split('#')[0], s)).text();
      for (const text of ['<h2 id="mistakes">Reported mistakes</h2>\n<p class="note" role="status">The reports of that question have been deleted.</p>', '<dt>Questions reported</dt><dd><span class="figure">6</span>']) check(after.includes(text), text);
      check(!after.includes('Capital Flight, World') && !after.includes('It should be Asunción.') && timesIn(after, '<summary>Dealt with…</summary>') === 6, 'the question has gone from the list, with what was said of it');
      // Its last report was within the 7 days, though not the newest of all: the open Overview finds out.
      equal([await live(), await live()], [200, 204], 'an open Overview updates, once');
      check((await (await get('/', s)).text()).includes('A mistake has been reported in 2 questions in the last 7 days.'), 'one question fewer there');

      // Pressed again (the page still open in another tab): there is nothing to delete.
      const again = await press(FLIGHT);
      equal(again.headers.get('Location'), '/feedback?done=nothing#mistakes', 'nothing the second time');
      check((await (await get('/feedback?done=nothing', s)).text()).includes('<p class="note" role="status">Nothing was deleted: those reports had already gone.</p>'), 'and the page says so');
      equal(timesIn(await (await get('/feedback?done=x', s)).text(), 'role="status"'), 0, 'any other word says nothing');
      equal(rows().length, 10, 'ten reports left');

      // A report sent since the page was drawn hasn't been read: it stays, and its question stays listed. One of
      // WM's own accounts goes with the rest, though the page never showed it.
      const GANSU: Fields = { mode: 'characters', scope: 'china', place: 'CN-GS', asking: 'chineseName', until: '2027-01-14T00:00:00.000Z' };
      reported(MINE, '2027-01-13T00:00:00.000Z', 'characters', 'china', 'CN-GS', 'chineseName', 'My own, before');
      reported(ANN, '2027-01-14T00:00:00.001Z', 'characters', 'china', 'CN-GS', 'chineseName', 'Sent a moment after the page was drawn');
      const kept = await press(GANSU, undefined, s, [['all', 'mistakes'], ['all', 'x'], ['all', 'written'], ['done', 'x']]);
      equal(kept.headers.get('Location'), '/feedback?done=dealt&all=mistakes&all=written#mistakes', 'back to the lists as they were shown');
      equal(rows().filter((row) => row.includes('CN-GS')), ['a characters china CN-GS chineseName'], 'Bob’s, sent at that very time, and WM’s own go; Ann’s, a millisecond later, stays');
      const still = await (await get('/feedback?done=dealt', s)).text();
      check(still.includes('<strong>Gansu</strong>, Chinese name') && still.includes('Sent a moment after the page was drawn') && still.includes(form({ ...GANSU, until: '2027-01-14T00:00:00.001Z' })), 'the question is still listed, with the new report, and can be dealt with again');

      // In the 7 days one report went and one came, of the same question: Overview shows what it did. Nor does it
      // change for a question whose reports are older than that.
      equal(await live(), 204, 'Overview shows the same, and doesn’t update');
      const old = await press({ mode: 'daily', scope: 'china', place: 'CN-AH', asking: 'area', until: '2027-01-11T00:00:00.000Z' });
      equal([old.headers.get('Location'), await live()], ['/feedback?done=dealt#mistakes', 204], 'an old question goes without Overview updating');
      // A place the site doesn't know is dealt with by the same button.
      await press({ mode: 'daily', scope: 'world', place: '<b>X</b>', asking: 'capital', until: '2027-01-09T00:00:00.000Z' });
      equal(rows().sort(), without(everything, 'a flight world PRY capital', 'b flight world PRY capital', 'b characters china CN-GS chineseName', 'b daily china CN-AH area', 'b daily world <b>X</b> capital').concat('a characters china CN-GS chineseName').sort(), 'five reports gone in all, and one arrived');
      equal(counts(), others, 'and still nothing else');
    },
  },
  {
    name: 'Reports: before the game’s database has the tables of what testers send, every page still opens, with nothing sent',
    run: async () => {
      // This site is deployed minutes before the game's deploy applies a new migration, and stays up if that fails.
      const db = sampleDb(NOW);
      db.sqlite.exec('DROP TABLE feedback; DROP TABLE question_reports');
      const s = site(db);
      // As with them: one of these addresses is of an account that isn't there.
      const usual = site(sampleDb(NOW));
      for (const where of PAGES) equal([where, (await get(where, s)).status], [where, (await get(where, usual)).status], 'opens as it does with the tables');
      equal([(await get('/', s)).status, (await get('/live', s)).status, (await get('/feedback', s)).status, (await get(`/account/${sampleId(7)}`, s)).status], [200, 200, 200, 200], 'the four that read them');
      const page = await (await get('/feedback', s)).text();
      for (const text of ['Nobody has written any yet.', 'No mistake has been reported yet.', '<dt>Accounts that wrote or reported</dt><dd><span class="figure">0</span>']) check(page.includes(text), text);
      const home = await (await get('/', s)).text();
      check(home.includes('Needs attention') && !home.includes('Mistake reported') && !home.includes('pieces of feedback'), 'Overview has its other lines, and none of these two');
      const mark = /data-live="([^"]+)"/.exec(home)![1];
      equal((await get(`/live?seen=${encodeURIComponent(mark)}`, s)).status, 204, 'and its update finds nothing new');
      const history = await (await get(`/account/${sampleId(7)}`, s)).text();
      check(history.includes('Joined the beta') && !history.includes('Reported a mistake'), 'an account’s history has the rest');
      // Only those two tables are forgiven: any other that is missing is still an error.
      db.sqlite.exec('DROP TABLE visits');
      equal([(await get(`/account/${sampleId(7)}`, s)).status, (await get('/feedback', s)).status], [500, 200], 'another missing table is an error on the page that reads it');
      const whole = sampleDb(NOW);
      whole.sqlite.exec('DROP TABLE feedback');
      equal([(await get('/feedback', site(whole))).status, (await get('/', site(whole))).status, (await get('/live', site(whole))).status], [200, 200, 200], 'one of the two there and the other not');
      check((await (await get('/feedback', site(whole))).text()).includes('<strong>Paraguay</strong>, Capital'), 'the one that is there is read');
      // And only their absence is forgiven: anything else wrong with one of them is an error.
      const odd = sampleDb(NOW);
      odd.sqlite.exec('ALTER TABLE question_reports RENAME COLUMN at TO sent_at');
      equal(await Promise.all(['/', '/live', '/feedback', `/account/${sampleId(7)}`].map(async (where) => (await get(where, site(odd))).status)), [500, 500, 500, 500], 'a column that has gone is an error wherever the table is read');
    },
  },
  {
    name: 'Reports: what an account wrote and reported is in its history, and can be picked out; Overview says how much came in the last 7 days, and updates when more does',
    run: async () => {
      const { db, reader, wrote, reported, sent } = withFeedback();
      sent();
      const ann = (await account(reader, ANN))!;
      equal(ann.entries.flatMap((e) => (e.type === 'feedback' ? [[e.at.slice(5, 16), e.text, e.device, e.version]] : [])), [['01-20T09:00', 'The newest.\nOn two lines.', 'phone', 'v1'], ['01-13T23:59', 'In the same second, sent after it', 'phone', 'v1'], ['01-13T23:59', 'Seven days ago', 'phone', 'v1']], 'what Ann wrote, and nobody else: the newest first, and of two sent in one second the later, as on Feedback');
      equal(ann.entries.flatMap((e) => (e.type === 'mistake' ? [[e.at.slice(5, 10), e.mode, e.scope, e.place, e.asking, e.note, e.device, e.version]] : [])), [['01-20', 'daily', 'world', 'PRY', 'capital', '', 'tablet', 'v2'], ['01-12', 'flight', 'world', 'PRY', 'capital', '', 'tablet', 'v2'], ['01-10', 'daily', 'world', 'PRY', 'population', 'Too high', 'tablet', 'v2']], 'what Ann reported');
      const history = async (who: string, more: string): Promise<string> => (await get(`/account/${who}?${more}`, site(db))).text();
      const everything = await history(ANN, '');
      for (const text of [
        '<option value="feedback">Feedback</option><option value="mistake">Reported mistakes</option>',
        '<strong>Feedback</strong> <span class="meta">phone · v1</span><p class="said" dir="auto">The newest.\nOn two lines.</p>',
        'Reported a mistake: <strong>Paraguay</strong>, Capital · Capital Flight, World <span class="meta">tablet · v2</span></div>',
        'Reported a mistake: <strong>Paraguay</strong>, Population · Daily, World <span class="meta">tablet · v2</span><p class="said" dir="auto">Too high</p>',
      ]) check(everything.includes(text), text);
      const picked = async (who: string, more: string): Promise<unknown> => {
        const page = await history(who, more);
        return [timesIn(page, '<strong>Feedback</strong>'), timesIn(page, 'Reported a mistake:'), /(\d+) entr/.exec(page)?.[1]];
      };
      equal(await picked(ANN, 'type=feedback'), [3, 0, '3'], 'only the feedback');
      equal(await picked(ANN, 'type=mistake'), [0, 3, '3'], 'only the mistakes');
      equal(await picked(ANN, 'type=mistake&game=flight'), [0, 1, '1'], 'in one game');
      equal(await picked(BOB, 'type=mistake&scope=china'), [0, 2, '2'], 'on one map');
      equal(await picked(BOB, 'type=feedback&game=daily'), [0, 0, '0'], 'feedback belongs to no game');
      check(!(await history(BOB, '')).includes('The newest.') && !(await history(BOB, '')).includes('Too high'), 'nothing of Ann’s is in Bob’s');

      // Overview: what came in the last 7 days, which begin on 14 January. A question two accounts reported is one.
      const attention = async (): Promise<unknown> => (await overview(new Reader(db, NOW))).attention.map((a) => [a.kind, a.text, a.href]);
      const error = ['error', 'New error this week, once: Oops', '/errors'];
      equal(await attention(), [['mistake', 'A mistake has been reported in 3 questions in the last 7 days.', '/feedback#mistakes'], ['feedback', '2 pieces of feedback in the last 7 days.', '/feedback'], error], 'three questions and two pieces, before the errors; WM’s own and the one that left aren’t counted');
      const s = site(db);
      const shown = await (await get('/', s)).text();
      for (const text of [
        '<li><span class="tag">Mistake reported</span> <span><a href="/feedback#mistakes">A mistake has been reported in 3 questions in the last 7 days.</a></span></li>',
        '<li><span class="tag">Feedback</span> <span><a href="/feedback">2 pieces of feedback in the last 7 days.</a></span></li>',
      ]) check(shown.includes(text), text);
      // It updates when a piece of feedback arrives, and when a question is reported.
      let mark = /data-live="([^"]+)"/.exec(shown)![1];
      const live = async (): Promise<number> => {
        const answer = await get(`/live?seen=${encodeURIComponent(mark)}`, s);
        mark = answer.headers.get('X-Mark') ?? mark;
        return answer.status;
      };
      equal(await live(), 204, 'nothing new');
      wrote(BOB, '2027-01-20T11:30:00.000Z', 'One more.\n\n\n \n\n\nAfter six line breaks.\n\nAnd two.');
      equal([await live(), await live()], [200, 204], 'new feedback is something new, once');
      for (const where of ['/feedback', `/account/${BOB}`]) check((await (await get(where, s)).text()).includes('<p class="said" dir="auto">One more.\n\nAfter six line breaks.\n\nAnd two.</p>'), `a run of empty lines is shown as one (${where})`);
      // Ann reports the Capital Flight question again, now with a note: the server keeps one row for each account and question, and changes it.
      db.sqlite.prepare("UPDATE question_reports SET note = 'Ann again, now with a note', at = '2027-01-20T11:40:00.000Z' WHERE player_id = ? AND mode = 'flight'").run(ANN);
      equal([await live(), await live()], [200, 204], 'and so is a question reported again with a note');
      reported(BOB, '2027-01-20T11:50:00.000Z', 'daily', 'world', 'PRY', 'capital');
      equal([await live(), await live()], [200, 204], 'and one reported by someone else');
      equal(((await attention()) as unknown[][]).slice(0, 2).map((line) => line[1]), ['A mistake has been reported in 3 questions in the last 7 days.', '3 pieces of feedback in the last 7 days.'], 'a question reported again, or by a second account, is still one question');
      // One of each is said in the singular; none, and there's no line.
      db.sqlite.exec("DELETE FROM feedback WHERE at >= '2027-01-14T00:00:00.001Z'; DELETE FROM question_reports WHERE at >= '2027-01-14T00:00:00.001Z'");
      equal(await attention(), [['mistake', 'A mistake has been reported in 1 question in the last 7 days.', '/feedback#mistakes'], ['feedback', '1 piece of feedback in the last 7 days.', '/feedback'], error], 'one of each, sent in the first second of the 7 days');
      db.sqlite.exec("DELETE FROM feedback WHERE at >= '2027-01-14'; DELETE FROM question_reports WHERE at >= '2027-01-14'");
      equal(await attention(), [error], 'nothing from before the 7 days');
    },
  },
  {
    name: 'Reports: deploy settings: right for each copy, empty Access allowed, wrong ones stopped without being printed',
    run: () => {
      const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'reports-')), 'wrangler.toml');
      const script = new URL('../write-reports-config.mjs', import.meta.url).pathname;
      const write = (stage: string, more: Record<string, string> = {}): string => {
        execFileSync(process.execPath, [script, stage], { stdio: 'pipe', env: { PATH: process.env.PATH, WRANGLER_CONFIG_OUT: out, DATABASE_ID: '01234567-89ab-cdef-0123-456789abcdef', ...more } });
        return fs.readFileSync(out, 'utf8');
      };
      const real = write('production', { ACCESS_TEAM: 'team.cloudflareaccess.com', ACCESS_AUD: 'a'.repeat(64), REPORTS_EMAIL: 'x@example.com' });
      for (const line of ['name = "earthquiz-reports"', 'workers_dev = false', 'database_name = "geofusion"', 'REPORTS_EMAIL = "x@example.com"']) check(real.includes(`${line}\n`), line);
      const test = write('staging');
      for (const line of ['name = "earthquiz-reports-staging"', 'workers_dev = true', 'database_name = "geofusion-staging"', 'ACCESS_AUD = ""']) check(test.includes(`${line}\n`), line);
      for (const [name, value] of [['DATABASE_ID', 'wrong'], ['ACCESS_TEAM', 'evil.example.com'], ['ACCESS_AUD', 'short'], ['REPORTS_EMAIL', 'a"b@example.com']]) {
        let said = '';
        try {
          write('staging', { [name]: value });
        } catch (error) {
          said = String((error as { stderr: Buffer }).stderr);
        }
        check(said.includes(name) && !said.includes(value), `${name}: stopped, and its value not printed (${said})`);
      }
    },
  },
];
