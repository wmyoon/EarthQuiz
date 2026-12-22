// Made-up accounts, for the tests and for looking at the site on this computer (reports/dev.ts). Never real ones.
import { NodeD1 } from '../scripts/tests/d1-shim.ts';
import { addDays, utcDay } from '../server/time.ts';
import { GAME_NAMES, type GameMode } from '../src/api/contract.ts';
import { COUNTING_SINCE } from './src/data.ts';

// The seventh has no name yet: none is asked for on joining, only when a league is started or joined.
const NAMES = ['Your Own Phone', 'Amber Heron 27', 'Coral Lynx 8', '<b>Sly</b> & "Co"', 'Jade Otter 51', 'Misty Falcon 3', '', '小熊猫'];
export const sampleId = (i: number): string => 'a'.repeat(15) + i.toString(16);

export const sampleDb = (now: number): NodeD1 => {
  const db = NodeD1.migrated();
  let seed = 7;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  const today = utcDay(now);
  const run = (sql: string, ...values: Array<string | number | null>): void => void db.sqlite.prepare(sql).run(...values);
  const questions = JSON.stringify([['outline', 'PER', 'Peru'], ['location', 'LAO', 'Laos'], ['capital', 'KEN', 'Kenya'], ['population', 'JPN', 'Japan'], ['area', 'ISL', 'Iceland']].map(([dimension, id, name]) => ({ dimension, id, name })));
  const questionsChina = JSON.stringify([['outline', 'CN-SC', 'Sichuan'], ['location', 'CN-YN', 'Yunnan'], ['capital', 'CN-GD', 'Guangdong'], ['population', 'CN-HN', 'Hunan'], ['chineseName', 'CN-GS', 'Gansu']].map(([dimension, id, name]) => ({ dimension, id, name })));
  const answersChina = [{ dimension: 'outline', input: { text: 'Sichuan' }, hintUsed: false, seconds: 8 }, { dimension: 'location', input: { point: [102.7, 25] }, hintUsed: false, seconds: 11 }, { dimension: 'capital', input: { text: 'Shenzhen' }, hintUsed: true, seconds: 20 }, { dimension: 'population', input: { number: 66000000 }, hintUsed: false, seconds: 15 }, { dimension: 'chineseName', input: { pickedId: 'CN-GS' }, hintUsed: false, seconds: 6 }];
  const devices = ['phone', 'desktop', 'tablet'];

  NAMES.forEach((name, i) => {
    const id = sampleId(i);
    const joined = addDays(today, -26 + i * 3);
    // The fifth stops after ten days; the others play on, some more than others.
    const stops = i === 4 ? addDays(joined, 5) : today;
    let last = joined;
    let streak = 0;
    for (let day = joined; day <= stops; day = addDays(day, 1)) {
      if (random() < 0.25 && day !== joined) {
        streak = 0;
        continue;
      }
      last = day;
      for (let n = 0; n < 1 + Math.floor(random() * 4); n += 1) {
        const at = `${day}T${String(n + 1).padStart(2, '0')}:${String(Math.floor(random() * 60)).padStart(2, '0')}:00.000Z`;
        // The names the app sends (a list of this file's own once had `choice` for Name It, which hid that the site did too).
        const picked = pick(Object.keys(GAME_NAMES) as GameMode[]);
        const mode = picked === 'daily' ? 'classic' : picked; // the Daily is once a day, below
        const place = random() < 0.8 ? 'world' : 'china';
        const data = { mode, scope: mode === 'characters' ? 'china' : place, score: mode === 'bigger' ? Math.floor(random() * 15) : 1000 + Math.floor(random() * 4000), max: mode === 'bigger' ? 0 : 5000, questions: 5, seconds: 40 + Math.floor(random() * 90), device: devices[i % 3] };
        if (random() < 0.12) run('INSERT INTO unfinished_rounds VALUES (?,?,?,?,?,?,?,?,?,?)', id, `u-${i}-${day}-${n}`, mode, data.scope, mode === 'bigger' ? 0 : 5, Math.floor(random() * 4), at, at, data.device, 'abc1234');
        else run('INSERT INTO events (player_id, at, received_at, kind, app_version, data, round_id) VALUES (?,?,?,?,?,?,?)', id, at, at, 'round', 'abc1234', JSON.stringify(data), `r-${i}-${day}-${n}`);
      }
      if (random() < 0.7) {
        const answers = [{ dimension: 'outline', input: { text: i === 3 ? '<script>alert(1)</script>' : 'Peru' }, hintUsed: false, seconds: 9 }, { dimension: 'location', input: { point: [102.4, 18.2] }, hintUsed: true, seconds: 14 }, { dimension: 'capital', input: { text: '' }, hintUsed: false, seconds: 60 }, { dimension: 'population', input: { number: 120000000 }, hintUsed: false, seconds: 12 }, { dimension: 'area', input: {}, hintUsed: false, seconds: 8 }];
        const untimed = random() < 0.2 ? 1 : 0;
        // What's posted was finished first, and one Daily in five is finished and never posted. Every third, 中国's is played too.
        const turn = Math.round((Date.parse(day) - Date.parse(joined)) / 86_400_000) + i;
        const daily = (scope: string, score: number, at: string): void =>
          run('INSERT INTO events (player_id, at, received_at, kind, app_version, data, round_id) VALUES (?,?,?,?,?,?,?)', id, at, at, 'round', 'abc1234', JSON.stringify({ mode: 'daily', scope, score, max: 5000, questions: 5, seconds: 103, device: devices[i % 3] }), `d-${scope}-${i}-${day}`);
        daily('world', 3150, `${day}T05:58:00.000Z`);
        if (turn % 5 === 4) streak = 0;
        else {
          streak += 1;
          run('INSERT INTO daily_scores VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, 'world', day, 3150, 5000, JSON.stringify([1000, 850, 0, 900, 400]), JSON.stringify(answers), 'v', 103, `${day}T06:00:00.000Z`, untimed, streak);
          run('INSERT OR IGNORE INTO daily_questions VALUES (?,?,?,?)', 'world', day, 'v', questions);
        }
        if (turn % 3 === 0) {
          daily('china', 2600, `${day}T06:08:00.000Z`);
          run('INSERT INTO daily_scores VALUES (?,?,?,?,?,?,?,?,?,?,?,?)', id, 'china', day, 2600, 5000, JSON.stringify([900, 700, 0, 600, 400]), JSON.stringify(answersChina), 'v', 96, `${day}T06:10:00.000Z`, 0, 1);
          run('INSERT OR IGNORE INTO daily_questions VALUES (?,?,?,?)', 'china', day, 'v', questionsChina);
        }
      } else streak = 0;
    }
    run('INSERT INTO players VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, `hash${i}`, name, i === 3 ? 'own' : 'madeup', 2, `${joined}T00:30:00.000Z`, `${joined}T00:30:00.000Z`, null, i === 3 ? 1 : 0, last, i === 0 ? 1 : 0);
    if (joined >= COUNTING_SINCE) run('INSERT INTO daily_counts VALUES (?,?,1) ON CONFLICT DO UPDATE SET count = count + 1', joined, 'joined');
    run('INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?,?,?,?,?,?,?,?)', id, `${joined}T00:30:00.000Z`, `${joined}T00:30:00.000Z`, 'policy', 'welcome', 1, devices[i % 3], 'abc1234');
  });
  // The join window, each day since counting began: whoever joined that day saw it, and so did some who didn't join.
  for (let turn = 0; turn < 27; turn += 1) {
    const day = addDays(today, turn - 26);
    if (day < COUNTING_SINCE) continue;
    const joined = Number((db.sqlite.prepare("SELECT count FROM daily_counts WHERE day = ? AND what = 'joined'").get(day) as { count: number } | undefined)?.count ?? 0);
    const notNow = [1, 2, 0, 1][turn % 4];
    const shown = joined + notNow + [0, 1, 1][turn % 3];
    run("INSERT INTO daily_counts VALUES (?,'shown',?), (?,'notnow',?), (?,'policy',?)", day, shown, day, notNow, day, Math.min(shown, [0, 1, 0, 2, 1][turn % 5]));
  }
  run("INSERT INTO daily_counts VALUES (?,'left',1)", addDays(today, -3));
  const fault = (i: number, day: string, message: string): void => run('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,?,?,?)', sampleId(i), `${day}T09:00:00.000Z`, `${day}T09:00:00.000Z`, 'error', 'abc1234', JSON.stringify({ message, screen: '#/learn/world', device: devices[i % 3] }));
  for (const i of [1, 2, 2]) fault(i, addDays(today, -1), 'undefined is not an object (evaluating <img src=x onerror=alert(1)>)');
  fault(5, addDays(today, -12), 'Failed to fetch');
  fault(5, addDays(today, -2), 'Failed to fetch');
  run('INSERT INTO leagues VALUES (1, ?, ?, ?, ?)', 'ABC123', 'Map <i>nerds</i>', sampleId(1), `${addDays(today, -15)}T10:00:00.000Z`);
  for (const i of [1, 2]) run('INSERT INTO league_members VALUES (1, ?, ?)', sampleId(i), `${addDays(today, -15 + i)}T10:00:00.000Z`);
  // Two that can be deleted: one not seen for over a month, and a second Amber Heron 27 in the same league, left behind.
  const idle = (i: number, name: string, joined: number, seen: number): void => {
    const at = `${addDays(today, -joined)}T10:00:00.000Z`;
    run('INSERT INTO players VALUES (?,?,?,?,?,?,?,?,?,?,?)', sampleId(i), `hash${i}`, name, 'own', 2, at, at, null, 0, addDays(today, -seen), 0);
    run('INSERT INTO league_members VALUES (1, ?, ?)', sampleId(i), at);
  };
  idle(8, 'Old <u>Kestrel</u>', 60, 45);
  idle(9, NAMES[1], 8, 7);
  return db;
};
