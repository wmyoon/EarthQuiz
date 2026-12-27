// A league member's Daily goes to their leagues by itself (src/beta/send.ts): when, how often, and what the result says.
// Run before the store's own tests (run-tests.ts): once one of those has met a store from a newer version, nothing is
// sent from that page any more.
import { BETA_TERMS_VERSION } from '../../src/api/contract.ts';
import { forgetSending, loadMyLeagues, sendAgain, sendDailies, sendStatus } from '../../src/beta/send.ts';
import { SENDING_TEXT } from '../../src/beta/text.ts';
import { DailyRecord, loadBeta, loadDaily, saveBeta, STORE_KEY } from '../../src/store/progress.ts';

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};
const same = (actual: unknown, expected: unknown, message: string): void =>
  check(JSON.stringify(actual) === JSON.stringify(expected), `${message} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);

const KEY = 'A'.repeat(43);
const freshStorage = (): void => {
  const data = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, String(v)),
    removeItem: (k: string) => void data.delete(k),
    clear: () => data.clear(),
    key: (i: number) => [...data.keys()][i] ?? null,
    get length() {
      return data.size;
    },
  } as Storage;
};

export const sendTests = [
  {
    name: 'Beta: a league member’s finished Daily is sent by itself, once; with no connection it waits and is sent later; someone in no league sends nothing',
    run: async () => {
      freshStorage();
      forgetSending();
      const real = globalThis.fetch;
      const today = new Date().toISOString().slice(0, 10);
      const record = (day = today): DailyRecord => ({
        scope: 'world', day, number: 1, dimensions: ['outline'], unitIds: ['FRA'], scores: [5000], max: 5000, completedAt: `${day}T00:10:00.000Z`, dataVersion: 'abc',
        answers: [{ dimension: 'outline', input: { text: 'France' }, hintUsed: false, seconds: 20 }],
      });
      const keep = (...dailies: DailyRecord[]): void =>
        localStorage.setItem(STORE_KEY, JSON.stringify({ version: 3, scopes: { world: {}, china: {} }, beta: loadBeta(), dailies: Object.fromEntries(dailies.map((d) => [`${d.scope}:${d.day}`, d])) }));
      let calls: string[] = [];
      let leagues: unknown[] = [];
      let answer: () => Response = () => Response.json({ score: 5000, max: 5000, perQuestion: [5000], rank: 1, of: 1, beatPercent: null });
      let online = true;
      globalThis.fetch = (async (url: string, init?: RequestInit) => {
        calls.push(`${init?.method} ${url}`);
        if (!online) throw new TypeError('offline');
        return String(url).endsWith('/leagues/me') ? Response.json({ leagues }) : answer();
      }) as typeof fetch;
      const POST = `POST /api/daily/world/${today}`;
      const ASK = 'GET /api/leagues/me';
      const joined = { key: KEY, playerId: 'p1', name: 'Amber Heron 27', nameKind: 'madeup' as const, termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-08T00:00:00.000Z' };
      try {
        keep(record());
        await sendDailies();
        same(calls, [], 'not in the beta: nothing is asked or sent');
        saveBeta({ ...joined, termsVersion: BETA_TERMS_VERSION - 1 });
        await sendDailies();
        same(calls, [], 'nor before the new text is agreed to');

        saveBeta(joined);
        await sendDailies();
        same([calls, sendStatus(record()).state, loadDaily('world', today)?.post], [[ASK], 'none', undefined], 'in no league: asked which, and nothing sent or said');
        online = false;
        calls = [];
        await sendDailies();
        same([sendStatus(record()).state, loadDaily('world', today)?.unsent], ['none', undefined], 'nor said with no connection');

        online = true;
        leagues = [{ code: 'K7QX2M', name: 'Map Club', members: 2 }];
        await loadMyLeagues();
        same(loadBeta()?.inLeague, true, 'in a league: remembered');
        calls = [];
        await Promise.all([loadMyLeagues(), loadMyLeagues()]);
        same(calls, [ASK], 'asked twice at once, as a result does: one request');
        online = false;
        calls = [];
        await sendDailies();
        same([calls, sendStatus(record()).state, loadDaily('world', today)?.unsent], [[ASK], 'waiting', true], 'no connection: it waits, and the result says so');
        online = true;
        calls = [];
        await sendDailies();
        same([calls, sendStatus(record()).state, loadDaily('world', today)?.post?.score, loadDaily('world', today)?.unsent], [[ASK, POST], 'sent', 5000, undefined], 'back online: sent');
        calls = [];
        await sendDailies();
        same(calls, [], 'and never again');

        // The server refuses it: said once, and not tried again until asked. A server that is only busy is.
        keep(record());
        forgetSending();
        answer = () => Response.json({ error: 'stale_data', message: 'Played with older data.' }, { status: 409 });
        await sendDailies();
        same(sendStatus(record()), { state: 'failed', message: 'Played with older data.' }, 'refused: in the server’s words');
        calls = [];
        await sendDailies();
        same(calls, [], 'not tried again by itself');
        answer = () => Response.json({ error: 'server_error', message: 'Busy.' }, { status: 500 });
        await sendAgain();
        same([calls, sendStatus(record()).state], [[ASK, POST], 'failed'], 'tried again when asked');
        calls = [];
        answer = () => Response.json({ error: 'already_posted', message: 'x', result: { score: 4000, max: 5000, perQuestion: [4000], rank: 1, of: 1, beatPercent: null } }, { status: 409 });
        await sendDailies();
        same([calls, sendStatus(record()).state, loadDaily('world', today)?.post?.score], [[ASK, POST], 'sent', 4000], 'busy: tried again, and sent from another device already: that one stands');

        // Its day has closed: said only of one that was waiting, or begun in time and finished after.
        const old = '2026-12-01';
        keep({ ...record(old), unsent: true });
        same([sendStatus(record(old)).state, SENDING_TEXT.late], ['late', 'Not sent: this Daily closed at 1 am UTC. It still counts on your Results.'], 'waiting when its day closed');
        keep({ ...record(old), startId: 's1', completedAt: '2026-12-02T01:30:00.000Z' });
        same(sendStatus(record(old)).state, 'late', 'begun in time, finished after');
        keep({ ...record(old), startId: 's1' });
        same(sendStatus(record(old)).state, 'none', 'finished in time, before the player was in a league');
        keep({ ...record(old), completedAt: '2026-12-20T09:00:00.000Z' });
        same(sendStatus(record(old)).state, 'none', 'a past Daily from the calendar, played long after');
        calls = [];
        await sendDailies();
        same(calls, [], 'an old one is never sent');
      } finally {
        globalThis.fetch = real;
        forgetSending();
      }
    },
  },
];
