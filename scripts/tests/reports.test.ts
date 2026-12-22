// The reports site (reports/): who it lets in, that it only reads, that testers' text is only ever text, and
// that its figures are right. Run by scripts/run-tests.ts.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isAllowed, keyStore } from '../../reports/src/access.ts';
import { handleReports, type Site } from '../../reports/src/app.ts';
import { setMine } from '../../reports/src/actions.ts';
import { accounts, account, cleanUpMissed, DELETE_UNSEEN_DAYS, MOST_KEPT, overview, Reader, SETTLED_MS, type Overview, type OverviewMemory } from '../../reports/src/data.ts';
import { sampleDb, sampleId } from '../../reports/sample.ts';
import { GAME_NAMES } from '../../src/api/contract.ts';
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
const PAGES = ['/', '/live', '/accounts', '/accounts?mine=1', '/accounts?sort=-rounds&q=a&days=90', '/errors', ...[...Array(10).keys()].map((i) => `/account/${sampleId(i)}`), `/account/${sampleId(1)}?type=daily&game=daily&scope=world&page=9`, '/account/ffffffffffffffff', '/nothing'];

/** A small database, every figure known. */
const small = (): { db: NodeD1; reader: Reader } => {
  const db = NodeD1.migrated();
  const player = (id: string, name: string): void => void db.sqlite.prepare('INSERT INTO players VALUES (?,?,?,?,2,?,?,NULL,0,?,?)').run(id, id, name, 'madeup', '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:00.000Z', '2027-01-20', name === 'Mine' ? 1 : 0);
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
  const unfinished = (id: string, round: string, at: string): void => void db.sqlite.prepare("INSERT INTO unfinished_rounds VALUES (?,?,'classic','world',5,2,?,?,'phone','v1')").run(id.repeat(16), round, at, at);
  unfinished('a', 'r1', '2027-01-19T11:00:00.000Z'); // 25 hours ago: abandoned
  unfinished('a', 'r2', '2027-01-19T13:00:00.000Z'); // 23 hours ago: still in progress
  db.sqlite.prepare("INSERT INTO daily_scores VALUES (?, 'world', '2027-01-19', 4000, 5000, '[]', '[]', 'v', 60, '2027-01-19T10:00:00.000Z', 0, 3)").run('b'.repeat(16));
  db.sqlite.exec("INSERT INTO daily_counts VALUES ('2027-01-20','joined',2), ('2027-01-13','joined',1), ('2027-01-20','left',1), ('2027-01-20','policy',9), ('2027-01-19','shown',4), ('2027-01-20','shown',6), ('2027-01-20','notnow',3)");
  return { db, reader: new Reader(db, NOW) };
};

const encode = (value: unknown): string => Buffer.from(JSON.stringify(value)).toString('base64url');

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
      for (const bad of ['<b>Sly', '<script>alert', '<img src=x', '<i>nerds']) check(!everything.includes(bad), `${bad} is escaped`);
      for (const shown of ['&lt;b&gt;Sly&lt;/b&gt; &amp; &quot;Co&quot;', '&lt;script&gt;alert(1)', '&lt;img src=x', '&lt;i&gt;nerds', '小熊猫']) check(everything.includes(shown), `${shown} is shown`);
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
        { 'Active accounts': [2, 1], 'Rounds finished': [4, 2], 'Rounds abandoned': [1, 0], 'Dailies finished, World': [1, 0], 'Dailies finished, 中国': [0, 1], 'Dailies posted': [1, 0], Joined: [2, 1], Left: [1, 0], Errors: [1, 0] },
        'this week and the one before',
      );
      equal(report.signUps, { from: '2027-01-20', shown: 6, joined: 2, notNow: 3, leftUnanswered: 1, policy: 9 }, 'sign-ups, from the day after counting began');
      const shown = await (await get('/', site(small().db))).text();
      check(shown.includes('<dt>Opened the Data policy</dt><dd><span class="figure">9</span>'), 'the Data policy, opened by people not in the beta, is on the page');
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
      run("INSERT INTO unfinished_rounds VALUES (?, 'left', 'classic', 'world', 5, 2, ?, ?, 'phone', 'v1')", sampleId(1), at(left), at(left));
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
      equal(rows.map((a) => [a.name, a.own, a.rounds, a.dailies, a.streak, a.device]), [['Ann', false, 3, 0, 0, 'phone'], ['Bob', false, 3, 1, 3, 'phone'], ['Mine', true, 2, 0, 0, 'phone']], 'accounts');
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
      for (const name of ['Name It', 'Capital Flight', 'Free Play', 'Daily', 'tomorrow']) check(all.includes(`<strong>${name}</strong> · World`), `${name}, in the history`);
      for (const [mode, name] of Object.entries(GAME_NAMES)) check(all.includes(`<option value="${mode}">${name}</option>`), `${name}, in the filter`);
      check(!all.includes('value="choice"'), 'Name It isn’t looked for by the name of its address');
      const only = await page('?game=nameit');
      check(only.includes('<strong>Name It</strong>') && !only.includes('<strong>Capital Flight</strong>') && !only.includes('<strong>Free Play</strong>'), 'the filter finds Name It’s rounds, and only those');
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
        'Opened <strong>How to play (Free Play)</strong> <span class="meta">from #/classic/world</span>',
        'Opened <strong>How to use the globe</strong> <span class="meta">from #/pinpoint/world</span>',
      ]) check(opens.includes(text), text);
      check(!opens.includes('awards'), 'Settings’ old name is nowhere');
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
        [['players', 'id'], ['league_members', 'player_id'], ['events', 'player_id'], ['unfinished_rounds', 'player_id'], ['opens', 'player_id'], ['daily_starts', 'player_id'], ['daily_scores', 'player_id']]
          .map(([table, column]) => Number(t.db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${column} = ?`).get(who)!.n));
      const count = (sql: string): number => Number(t.db.sqlite.prepare(sql).get()!.n);
      const [bobs, left] = [tables(B), count("SELECT SUM(count) AS n FROM daily_counts WHERE what = 'left'")];
      const mark = /data-live="([^"]+)"/.exec(await (await get('/', t.s)).text())![1];
      equal(await t.went(t.press(A, ' Ann ')), [303, '/accounts?done=deleted'], 'spaces at the ends don’t matter');
      equal([tables(A), tables(B)], [[0, 0, 0, 0, 0, 0, 0], bobs], 'all of it, and only it');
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
