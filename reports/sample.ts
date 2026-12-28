// Made-up accounts, for the tests and for looking at the site on this computer (reports/dev.ts). Never real ones.
import { NodeD1 } from '../scripts/tests/d1-shim.ts';
import { addDays, utcDay } from '../server/time.ts';
import china from '../public/data/china-facts.json';
import world from '../public/data/world-facts.json';
import { ANSWER_RULES, GAME_NAMES, NEXT_STEPS, PRESSES, type DeviceClass, type GameMode, type ScreenName, type VisitEvent } from '../src/api/contract.ts';
import { COUNTING_SINCE } from './src/data.ts';

// The seventh has no name yet: none is asked for on joining, only when a league is started or joined.
const NAMES = ['Your Own Phone', 'Amber Heron 27', 'Coral Lynx 8', '<b>Sly</b> & "Co"', 'Jade Otter 51', 'Misty Falcon 3', '', '小熊猫'];
export const sampleId = (i: number): string => 'a'.repeat(15) + i.toString(16);

export const sampleDb = (now: number): NodeD1 => {
  const db = NodeD1.migrated();
  let seed = 7;
  const random = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)];
  // What's recorded from version 3 of the beta text comes from dice of its own, so that adding to it moves no figure above.
  let other = 11;
  const chance = (of: number): boolean => (other = (other * 16807) % 2147483647) / 2147483647 < of;
  const some = (most: number): number => ((other = (other * 16807) % 2147483647) % (most + 1));
  const today = utcDay(now);
  const run = (sql: string, ...values: Array<string | number | null>): void => void db.sqlite.prepare(sql).run(...values);
  const questions = JSON.stringify([['outline', 'PER', 'Peru'], ['location', 'LAO', 'Laos'], ['capital', 'KEN', 'Kenya'], ['population', 'JPN', 'Japan'], ['area', 'ISL', 'Iceland']].map(([dimension, id, name]) => ({ dimension, id, name })));
  const questionsChina = JSON.stringify([['outline', 'CN-SC', 'Sichuan'], ['location', 'CN-YN', 'Yunnan'], ['capital', 'CN-GD', 'Guangdong'], ['population', 'CN-HN', 'Hunan'], ['chineseName', 'CN-GS', 'Gansu']].map(([dimension, id, name]) => ({ dimension, id, name })));
  const answersChina = [{ dimension: 'outline', input: { text: 'Sichuan' }, hintUsed: false, seconds: 8 }, { dimension: 'location', input: { point: [102.7, 25] }, hintUsed: false, seconds: 11 }, { dimension: 'capital', input: { text: 'Shenzhen' }, hintUsed: true, seconds: 20 }, { dimension: 'population', input: { number: 66000000 }, hintUsed: false, seconds: 15 }, { dimension: 'chineseName', input: { pickedId: 'CN-GS' }, hintUsed: false, seconds: 6 }];
  const devices: DeviceClass[] = ['phone', 'desktop', 'tablet', 'small'];
  const deviceOf = (i: number): DeviceClass => devices[i % devices.length];
  /** How a round was set up and went. The first ten days of each account are from before any of it was kept. */
  const setupOf = (mode: GameMode, scope: string): string | undefined => {
    if (mode === 'pinpoint') return ['easy', 'medium', 'hard:africa', 'medium:north-america'][some(3)];
    if (mode === 'nameit') return scope === 'china' ? undefined : ['easy', 'medium', 'south-america'][some(2)];
    return mode === 'characters' ? ['easy', 'advanced'][some(1)] : undefined;
  };
  const findsPlaces = (mode: GameMode): boolean => ['classic', 'daily', 'pinpoint', 'review'].includes(mode);
  const detailOf = (mode: GameMode, scope: string, hour: number): object => ({
    setup: setupOf(mode, scope),
    ...(findsPlaces(mode) ? { map: scope === 'china' || chance(0.2) ? 'flat' : 'globe' } : {}),
    ...(mode === 'bigger' ? {} : { medals: [some(3), some(1), some(1)] }),
    ...(findsPlaces(mode) || mode === 'silhouette' ? { hints: some(1), skips: some(1) } : {}),
    hour: hour % 24,
    ...(chance(0.15) ? { back: 1 + some(1) } : {}),
    ...(chance(0.4) ? { [NEXT_STEPS[some(3)]]: true } : {}),
  });

  /** One visit a day, as the app sends it (VisitEvent): the screens by name, how it ran, and now and then a problem. */
  const visit = (id: string, i: number, day: string): void => {
    const screens: Array<[ScreenName, number]> = [['home', 4 + some(9)], ['games', 6 + some(20)], ['daily', 90 + some(60)], ['results', 15 + some(30)], [['learn', 'league', 'pinpoint'][some(2)] as ScreenName, 60 + some(400)]];
    const at = `${day}T05:5${some(6)}:00.000Z`;
    const data: Partial<VisitEvent> = {
      ...(i % 2 ? { home: true } : {}),
      ...(chance(0.15) ? { via: (['invite', 'shared', 'link'] as const)[some(2)] } : {}),
      ...(chance(0.1) ? { offline: true } : {}),
      language: i === 7 ? 'zh' : 'en',
      screens,
      settings: { sound: i !== 2, miles: i === 5, flat: i === 4 ? ['pinpoint', 'learn'] : [], skip: i === 1 ? ['classic', 'nameit'] : [] },
      loads: { app: 300 + some(1500), map: 200 + some(900), ...(chance(0.7) ? { globe: 500 + some(2500) } : {}) },
      ...(chance(0.15) ? { problems: { [['globe-slow', 'api-events-server_error', 'upright'][some(2)]]: 1 + some(2) } } : {}),
    };
    run('INSERT INTO visits (player_id, visit_id, at, received_at, seconds, data, device, app_version) VALUES (?,?,?,?,?,?,?,?)', id, `v-${i}-${day}`, at, at, screens.reduce((n, [, seconds]) => n + seconds, 0), JSON.stringify(data), deviceOf(i), 'abc1234');
  };

  NAMES.forEach((name, i) => {
    const id = sampleId(i);
    const joined = addDays(today, -26 + i * 3);
    // The fifth stops after five days; the others play on, some more than others.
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
        // The names the app sends (a list of this file's own once had `choice` for Quick Pick, which hid that the site did too).
        const picked = pick(Object.keys(GAME_NAMES) as GameMode[]);
        const mode = picked === 'daily' ? 'classic' : picked; // the Daily is once a day, below
        const place = random() < 0.8 ? 'world' : 'china';
        const data = { mode, scope: mode === 'characters' ? 'china' : place, score: mode === 'bigger' ? Math.floor(random() * 15) : 1000 + Math.floor(random() * 4000), max: mode === 'bigger' ? 0 : 5000, questions: 5, seconds: 40 + Math.floor(random() * 90), device: deviceOf(i) };
        const known = day >= addDays(joined, 10);
        if (random() < 0.12) {
          const left = known ? { setup: setupOf(mode, data.scope), ...(findsPlaces(mode) ? { asking: ['outline', 'location', 'capital'][some(2)], map: 'globe' } : {}), ...(chance(0.6) ? { left: chance(0.5) ? 'saved' : 'quit' } : {}) } : {};
          run('INSERT INTO unfinished_rounds VALUES (?,?,?,?,?,?,?,?,?,?,?)', id, `u-${i}-${day}-${n}`, mode, data.scope, mode === 'bigger' ? 0 : 5, Math.floor(random() * 4), at, at, data.device, 'abc1234', JSON.stringify(left));
        } else run('INSERT INTO events (player_id, at, received_at, kind, app_version, data, round_id) VALUES (?,?,?,?,?,?,?)', id, at, at, 'round', 'abc1234', JSON.stringify({ ...data, ...(known ? detailOf(mode, data.scope, n + 1 + i) : {}) }), `r-${i}-${day}-${n}`);
      }
      if (day >= addDays(joined, 10)) visit(id, i, day);
      if (random() < 0.7) {
        const answers = [{ dimension: 'outline', input: { text: i === 3 ? '<script>alert(1)</script>' : 'Peru' }, hintUsed: false, seconds: 9 }, { dimension: 'location', input: { point: [102.4, 18.2] }, hintUsed: true, seconds: 14 }, { dimension: 'capital', input: { text: '' }, hintUsed: false, seconds: 60 }, { dimension: 'population', input: { number: 120000000 }, hintUsed: false, seconds: 12 }, { dimension: 'area', input: {}, hintUsed: false, seconds: 8 }];
        const untimed = random() < 0.2 ? 1 : 0;
        // What's posted was finished first, and one Daily in five is finished and never posted. Every third, 中国's is played too.
        const turn = Math.round((Date.parse(day) - Date.parse(joined)) / 86_400_000) + i;
        const daily = (scope: string, score: number, at: string): void =>
          run('INSERT INTO events (player_id, at, received_at, kind, app_version, data, round_id) VALUES (?,?,?,?,?,?,?)', id, at, at, 'round', 'abc1234', JSON.stringify({ mode: 'daily', scope, score, max: 5000, questions: 5, seconds: 103, device: deviceOf(i), ...(day >= addDays(joined, 10) ? detailOf('daily', scope, 5 + i) : {}) }), `d-${scope}-${i}-${day}`);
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
    run('INSERT INTO players VALUES (?,?,?,?,?,?,?,?,?,?,?,0,NULL,0)', id, `hash${i}`, name, i === 3 ? 'own' : 'madeup', 2, `${joined}T00:30:00.000Z`, `${joined}T00:30:00.000Z`, null, i === 3 ? 1 : 0, last, i === 0 ? 1 : 0);
    if (joined >= COUNTING_SINCE) run('INSERT INTO daily_counts VALUES (?,?,1) ON CONFLICT DO UPDATE SET count = count + 1', joined, 'joined');
    run('INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?,?,?,?,?,?,?,?)', id, `${joined}T00:30:00.000Z`, `${joined}T00:30:00.000Z`, 'policy', 'welcome', 1, deviceOf(i), 'abc1234');
    PRESSES.forEach((what, n) => {
      const at = `${addDays(joined, 1 + n)}T07:1${n}:00.000Z`;
      if ((i + n) % 3 === 0 && at.slice(0, 10) <= today) run("INSERT INTO opens (player_id, at, received_at, what, screen, before_joining, device, app_version) VALUES (?,?,?,?,'',0,?,?)", id, at, at, what, deviceOf(i), 'abc1234');
    });
  });
  // The join window, each day since counting began: whoever joined that day saw it, and so did some who didn't join.
  for (let turn = 0; turn < 27; turn += 1) {
    const day = addDays(today, turn - 26);
    if (day < COUNTING_SINCE) continue;
    const joined = Number((db.sqlite.prepare("SELECT count FROM daily_counts WHERE day = ? AND what = 'joined'").get(day) as { count: number } | undefined)?.count ?? 0);
    const notNow = [1, 2, 0, 1][turn % 4];
    const shown = joined + notNow + [0, 1, 1][turn % 3];
    run("INSERT INTO daily_counts VALUES (?,'shown',?), (?,'notnow',?), (?,'policy',?)", day, shown, day, notNow, day, Math.min(shown, [0, 1, 0, 2, 1][turn % 5]));
    if (turn % 4 === 0) run("INSERT INTO daily_counts VALUES (?,'invite',1), (?,'shared',?)", day, day, 1 + (turn % 3));
  }
  run("INSERT INTO daily_counts VALUES (?,'left',1)", addDays(today, -3));
  const fault = (i: number, day: string, message: string, more: object = {}): void => run('INSERT INTO events (player_id, at, received_at, kind, app_version, data) VALUES (?,?,?,?,?,?)', sampleId(i), `${day}T09:00:00.000Z`, `${day}T09:00:00.000Z`, 'error', 'abc1234', JSON.stringify({ message, screen: '#/learn/world', device: deviceOf(i), ...more }));
  for (const i of [1, 2, 2]) fault(i, addDays(today, -1), 'undefined is not an object (evaluating <img src=x onerror=alert(1)>)');
  fault(5, addDays(today, -12), 'Failed to fetch');
  fault(5, addDays(today, -2), 'Failed to fetch', { where: 'index-D3kq9.js:12:3456 < App-Bx71a.js:4:88', system: 'ios', mode: 'nameit', offline: true });
  // Met by people not in the beta: a message and a number, each day.
  for (const [ago, message, count] of [[1, 'Failed to fetch', 3], [4, 'Failed to fetch', 1], [9, 'ReferenceError: <u>x</u> is not defined', 1]] as const) run('INSERT INTO early_errors VALUES (?,?,?)', addDays(today, -ago), message, count);
  run('INSERT INTO leagues VALUES (1, ?, ?, ?, ?)', 'ABC123', 'Map <i>nerds</i>', sampleId(1), `${addDays(today, -15)}T10:00:00.000Z`);
  for (const i of [1, 2]) run('INSERT INTO league_members VALUES (1, ?, ?)', sampleId(i), `${addDays(today, -15 + i)}T10:00:00.000Z`);
  // Two that can be deleted: one not seen for over a month, and a second Amber Heron 27 in the same league, left behind.
  const idle = (i: number, name: string, joined: number, seen: number): void => {
    const at = `${addDays(today, -joined)}T10:00:00.000Z`;
    run('INSERT INTO players VALUES (?,?,?,?,?,?,?,?,?,?,?,0,NULL,0)', sampleId(i), `hash${i}`, name, 'own', 2, at, at, null, 0, addDays(today, -seen), 0);
    run('INSERT INTO league_members VALUES (1, ?, ?)', sampleId(i), at);
  };
  idle(8, 'Old <u>Kestrel</u>', 60, 45);
  idle(9, NAMES[1], 8, 7);
  // What testers sent in their own words (migration 0007). In more than one script, on more than one line, and with
  // something a browser would run if it were let: all of it is only ever text. The first account is WM's own.
  const sentAt = (ago: number, clock: string): string => `${addDays(today, -ago)}T${clock}:00.000Z`;
  const wrote = (i: number, ago: number, clock: string, text: string): void =>
    run('INSERT INTO feedback (player_id, at, text, device, app_version) VALUES (?,?,?,?,?)', sampleId(i), sentAt(ago, clock), text, deviceOf(i), 'abc1234');
  wrote(1, 0, '00:40', 'The dial is much easier than typing a number.\n\nCould the answer stay on screen a little longer before the next question?');
  wrote(3, 1, '19:05', '<script>alert("feedback")</script> Pinpoint is my favourite. The <b>No borders</b> level is hard in a good way.');
  wrote(7, 2, '08:15', '中国地图很好玩。希望有更多城市的题目。');
  wrote(0, 3, '10:00', 'Trying the box on my own phone.');
  wrote(2, 4, '21:30', 'اللعبة ممتعة جداً، شكراً لكم');
  wrote(1, 9, '07:20', `I play the Daily on the train every morning. ${'Some days the globe takes a while to appear, and I answer the first question on the flat map instead. '.repeat(4)}It would help to see yesterday’s answers again.`);
  wrote(5, 10, '12:00', 'The sound after a result is too loud.');
  ['Quick Pick is the one I come back to.', 'More of 中国, please.', 'I can’t find where to change my name.', 'Size Off is over too quickly.', 'Could Silhouette show the answer on the globe afterwards?', 'Good on a small phone.', 'The league table is hard to read in the sun.'].forEach((text, n) =>
    wrote([1, 2, 3, 5][n % 4], 11 + n, '18:00', text),
  );
  const reported = (i: number, ago: number, clock: string, mode: GameMode, scope: string, place: string, asking: string, note = ''): void =>
    run('INSERT INTO question_reports VALUES (?,?,?,?,?,?,?,?,?)', sampleId(i), mode, scope, place, asking, note, sentAt(ago, clock), deviceOf(i), 'abc1234');
  // One question three of them reported, one of those with nothing to say about it.
  reported(5, 0, '00:55', 'flight', 'world', 'PRY', 'capital', 'Asunción has an accent. <i>Please</i> fix.');
  reported(1, 1, '09:30', 'flight', 'world', 'PRY', 'capital', 'The game says Asuncion. It should be Asunción.');
  reported(2, 3, '16:45', 'flight', 'world', 'PRY', 'capital');
  reported(3, 2, '11:10', 'daily', 'world', 'JPN', 'population', 'Japan’s population is lower now: about 123 million.');
  reported(7, 1, '13:00', 'characters', 'china', 'CN-GS', 'chineseName', '短名称应该是“甘”还是“陇”？');
  reported(0, 2, '10:05', 'pinpoint', 'world', 'LAO', 'location', 'My own test.');
  reported(7, 4, '13:20', 'daily', 'china', 'CN-YN', 'location', 'The pin for Yunnan lands in Sichuan.');
  reported(2, 10, '20:00', 'silhouette', 'world', 'ISL', 'outline');
  reported(4, 12, '06:30', 'classic', 'world', 'KEN', 'area');
  sampleTotals(db);
  return db;
};

type Place = { id: string; neighbours: Array<{ id: string }> };
const ESTIMATES = ['population', 'area'];
const WORLD_KINDS = ['outline', 'location', 'capital', ...ESTIMATES];

/**
 * What the answers add up to (migration 0006), for every game: each place is known as well in one game as in another,
 * and what is given instead of it is a neighbour. From dice of their own, so that adding to them moves no figure above.
 */
const sampleTotals = (db: NodeD1): void => {
  let seed = 29;
  const roll = (most: number): number => (seed = (seed * 16807) % 2147483647) % (most + 1);
  const odds = (of: number): boolean => roll(999) < of * 1000;
  const totals = new Map<string, number>();
  const add = (...row: Array<string | number>): void => void totals.set(JSON.stringify(row), (totals.get(JSON.stringify(row)) ?? 0) + 1);
  const answer = (mode: GameMode, scope: string, level: string, unit: Place, asking: string): void => {
    const known = ((unit.id.charCodeAt(0) * 7 + unit.id.charCodeAt(2) * 13 + asking.length * 5) % 10) / 10;
    const skipped = mode !== 'bigger' && odds(0.05);
    const right = !skipped && odds(0.2 + known * 0.75);
    // An estimate or a point on the map earns marks by how near it was; a name or a pick is right or wrong.
    const near = mode !== 'bigger' && (ESTIMATES.includes(asking) || asking === 'location');
    const marks = skipped ? 0 : right ? (near ? 7 + roll(3) : 10) : near ? roll(6) : 0;
    const took = skipped && odds(0.3) ? -1 : Math.min(6, roll(3) + roll(3) + (right ? 0 : 1));
    const how = skipped ? 'skip' : near && asking !== 'location' && marks < 10 ? (odds(0.6) ? 'under' : 'over') : '';
    add('answer_totals', mode, scope, level, unit.id, asking, marks, took, odds(0.08) ? 1 : 0, how);
    if (!skipped && marks < 10 && !ESTIMATES.includes(asking) && unit.neighbours.length && odds(0.7)) add('pick_totals', mode, scope, unit.id, asking, unit.neighbours[odds(0.75) ? 0 : unit.neighbours.length - 1].id);
    if (mode === 'review') add('review_totals', scope, unit.id, asking, roll(7), marks >= 5 ? 1 : 0);
  };
  /** Every `step`th place, each kind and level: up to `most` answers, so that a few have too few to be listed. */
  const play = (mode: GameMode, scope: 'world' | 'china', kinds: string[], levels: string[], step: number, most: number): void => {
    const units: Place[] = (scope === 'world' ? world : china).units;
    for (const unit of units.filter((_, i) => i % step === 0)) for (const asking of kinds) for (const level of levels) for (let n = roll(most); n > 0; n -= 1) answer(mode, scope, level, unit, asking);
  };
  play('daily', 'world', WORLD_KINDS, [''], 3, 24);
  play('daily', 'china', ['outline', 'location', 'capital', 'population', 'chineseName'], [''], 2, 10);
  play('classic', 'world', WORLD_KINDS, [''], 5, 12);
  play('review', 'world', WORLD_KINDS, [''], 6, 10);
  play('pinpoint', 'world', ['location'], ['easy', 'medium', 'hard', 'borderless'], 4, 10);
  play('nameit', 'world', ['location'], ['easy', 'medium'], 4, 12);
  play('silhouette', 'world', ['outline'], ['upright', 'rotated'], 4, 12);
  play('bigger', 'world', ESTIMATES, [''], 4, 14);
  play('flight', 'world', ['capital'], ['easy', 'medium', 'hard'], 4, 10);
  play('characters', 'china', ['chineseName'], ['easy', 'advanced'], 1, 12);
  db.sqlite.exec('BEGIN');
  for (const [table, columns] of [['answer_totals', 9], ['pick_totals', 5], ['review_totals', 5]] as const) {
    const insert = db.sqlite.prepare(`INSERT INTO ${table} VALUES (${ANSWER_RULES}, ${'?, '.repeat(columns)}?)`);
    for (const [row, count] of totals) {
      const [of, ...key] = JSON.parse(row) as [string, ...Array<string | number>];
      if (of === table) insert.run(...key, count);
    }
  }
  db.sqlite.exec('COMMIT');
};
