// The beta ("Beta API" in README.md): the join prompt over Games or Home,
// Not now (the tab leaves for About, nothing stored), joining, links (which ask like any first launch),
// records of play, the Daily's start token and its score going to the player's leagues by itself (the public boards are
// hidden: WM, 11 Dec 2026), leagues, Leave the beta, a
// changed text, and a beta that isn't open yet. There is no server here: /api/* is answered by a mock
// (page.route) that follows src/api/contract.ts and counts every request; wikipedia.org is answered locally.
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Request, Route } from '@playwright/test';
import { BETA_TERMS_VERSION, type League } from '../src/api/contract';
import { KEPT } from '../src/beta/kept';
import { shiftDay } from '../src/lib/days';
import { moveOnTo, moveOnUntil, note, stopClock } from './clock';
import { expect, mutedTest as test } from './fixtures';
import { turnDial } from './dial';
import { beginAnswer } from './begin';
import { lowerKeyboard, raiseKeyboard } from './keyboard';
import { expectMainOnRight } from './layout';
import { searchBox } from './pickerSearch';
import { shot } from './shot';

const SHOTS = 'docs/screenshots/feature-beta-ui';
const DIMENSIONS = /^(Outline|Location|Capital|Population|Area|Chinese name)$/;
const KEY = 'k'.repeat(43);
/** Joined, with no name yet: none is asked for on joining, only when a league is started or joined (WM, 20 Dec 2026). */
const UNNAMED = { key: KEY, playerId: '42', name: '', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-08T09:00:00.000Z' };
/** Joined, with a name. */
const NAMED = { ...UNNAMED, name: 'Amber Heron 27' };
/** What joining or starting a league agrees to, said where it is done. */
const AGREES = 'Your Daily score goes to your leagues as soon as you finish.';
/** The player's place in the leagues below, today. */
const PLACE = /1st of 3 today\. Level with Bold Otter 31 on 40, and closer\./;
/** The account in a backup from before. */
const OLD_KEY = 'o'.repeat(43);
/** One place due for review, as a progress file has it: once it is in, the Games page has a Review row. */
const DUE = { 'world:FRA:capital': { due: '2026-01-01T00:00:00.000Z', stability: 1, difficulty: 5, scheduled_days: 1, reps: 1, lapses: 1, learning_steps: 0, state: 2 } };
const TODAY = new Date().toISOString().slice(0, 10);

const isPhone = (info: { project: { name: string } }): boolean => info.project.name.startsWith('phone');

const axeViolations = async (page: Page): Promise<string[]> => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
};

/** Screenshots for the PR, at 390×664 and 375×548, from the Chromium phone profile only. */
const shoot = async (page: Page, name: string, prepare?: () => Promise<unknown>): Promise<void> => {
  if (!process.env.SHOTS || test.info().project.name !== 'phone') return;
  const before = page.viewportSize();
  for (const [width, height] of [
    [390, 664],
    [375, 548],
  ]) {
    await page.setViewportSize({ width, height });
    await prepare?.();
    await page.waitForTimeout(300);
    await shot(page, { path: `${SHOTS}/${name}-${width}x${height}.png` });
  }
  if (before) await page.setViewportSize(before);
};

// ---- The mock API ------------------------------------------------------------------------------

type Mock = {
  calls: Array<{ method: string; path: string; auth: string | null; body: unknown }>;
  /** What was added to the visit totals: the join window shown, Not now, an invitation or a shared result opened. */
  visits: string[];
  /** While true, POST /api/events fails as if offline. */
  eventsOffline: { value: boolean };
  /** Events the mock server has stored. */
  stored: Array<Record<string, unknown>>;
  /** The same, without the visits': a visit's record goes with whatever is sent, whatever the test is about. */
  play: () => Array<Record<string, unknown>>;
  count: (method: string, path: string | RegExp) => number;
  bodies: (method: string, path: string | RegExp) => unknown[];
};

type MockOptions = {
  /** Read on each request, so a test can change it between loads. */
  join?: 'ok' | 503 | 'offline' | 'cloudflare-503';
  leave?: 'ok' | 'offline';
  post?: Record<string, unknown>;
  /** Read on each request: the name the server has for the tester ('' for none yet). Joining and naming set it. */
  name?: string;
  /** The leagues the tester is in to begin with. */
  leagues?: Array<{ code: string; name: string; members: number }>;
  /** Just arrived: in the leagues they join, but with no score there yet. */
  newcomer?: boolean;
  /** Read on each request: while true, a Daily isn't taken: Cloudflare is failing. */
  postFails?: boolean;
  /** Read on each request: while true, GET /api/leagues/me fails as if offline. */
  leaguesOffline?: boolean;
  /** Read on each request: the account in a backup (OLD_KEY), by its name; 'gone', or no answer. */
  oldAccount?: { name: string } | 'gone' | 'offline';
  /** The leagues the backup's account (OLD_KEY) is in, when they aren't the tester's own. It can't join TOOMNY: it's in as many as it may be. */
  oldLeagues?: Array<{ code: string; name: string; members: number }>;
  /**
   * Read on each request: while true, what the beta records has changed since this copy of the app was made, so the
   * server refuses whatever needs the current text (server/api/context.ts playerOf). The list of leagues can still be read.
   */
  outdated?: boolean;
  /** Read on each request: while 'offline', feedback and a reported mistake get no answer; while 'hold', not until `release` is called. */
  notes?: 'ok' | 'offline' | 'hold';
  /** Set by a held request: lets its answer go. */
  release?: () => void;
};

const FRIDAY = { code: 'FRND42', name: 'Friday quiz', members: 4 };
const OFFICE = { code: 'K7QX2M', name: 'Office', members: 2 };

const mockApi = async (page: Page, options: MockOptions = {}): Promise<Mock> => {
  const calls: Mock['calls'] = [];
  const visits: string[] = [];
  const eventsOffline = { value: false };
  const stored: Mock['stored'] = [];
  const leagues = [...(options.leagues ?? [])];
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const league = (code: string, name: string, members = 3): League => {
    const full = fullLeague(code, name, members);
    if (!options.newcomer) return full;
    // Under the name they chose, with no scores of their own.
    const chosen = calls.filter((c) => c.path === '/api/beta/join').map((c) => (c.body as { name: string }).name).at(-1);
    const others = <T extends { playerId: string }>(rows: T[]): T[] => rows.filter((row) => row.playerId !== '42');
    return {
      ...full,
      players: [...others(full.players), { playerId: '42', name: chosen ?? 'Amber Heron 27' }],
      today: { ...full.today, world: others(full.today.world) },
      week: { ...full.week, world: others(full.week.world) },
    };
  };
  // As the server sends it (src/api/contract.ts): marks for each answer, and the week's best six days. World's top two
  // are level on 40 today, the player's answers the closer; Quiet Lynx has played all seven days, and Tuesday falls away.
  const fullLeague = (code: string, name: string, members: number): League => {
    const players = [{ playerId: '42', name: 'Amber Heron 27' }, { playerId: '7', name: 'Bold Otter 31' }, { playerId: '8', name: 'Quiet Lynx 58' }, { playerId: '9', name: 'Sunny Koala 14' }].slice(0, members);
    const inIt = <T extends { playerId: string }>(rows: T[]): T[] => rows.filter((row) => players.some((player) => player.playerId === row.playerId));
    return {
      code,
      name,
      members,
      players,
      day: TODAY,
      today: {
        world: inIt([
          { playerId: '7', marks: 40, exact: 20600, answers: [10, 10, 10, 6, 4] },
          { playerId: '42', marks: 40, exact: 21000, answers: [8, 8, 8, 8, 8] },
          { playerId: '8', marks: 20, exact: 11000, answers: [10, 5, 3, 2, 0] },
        ]),
        china: [],
      },
      week: {
        world: inIt([
          { playerId: '8', marks: 214, exact: 109800, days: [36, 20, 38, 41, 35, 32, 32], dropped: 1 },
          { playerId: '42', marks: 121, exact: 62400, days: [null, 41, 40, 40, null, null, null], dropped: null },
          { playerId: '7', marks: 126, exact: 64300, days: [44, 42, 40, null, null, null, null], dropped: null },
        ]),
        china: [],
      },
    };
  };
  await page.context().route('**/api/**', async (route: Route, request: Request) => {
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();
    let body: unknown;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }
    // The visit totals are kept apart from `calls`: the window sends one before anyone joins.
    const visit = /^\/api\/count\/(shown|notnow|invite|shared)$/.exec(path);
    if (visit && method === 'POST') {
      expect([request.headers().authorization ?? null, request.postData()]).toEqual([null, null]); // a count, and nothing else
      visits.push(visit[1]);
      return json(route, 200, { counted: true });
    }
    calls.push({ method, path, auth: request.headers().authorization ?? null, body });
    const needsCurrentText = (method === 'POST' && /^\/api\/(events|daily\/.+|league|league\/join|report-name|feedback|report-question)$/.test(path)) || (method === 'PATCH' && path === '/api/player') || (method === 'GET' && /^\/api\/league\/[A-Z0-9]{6}$/.test(path));
    if (options.outdated && needsCurrentText) return json(route, 403, { error: 'terms_outdated', message: 'What the beta records has changed. Please accept the new text first.' });
    if (method === 'POST' && path === '/api/beta/join') {
      if (options.join === 'offline') return route.abort('failed');
      if (options.join === 'cloudflare-503') return route.fulfill({ status: 503, contentType: 'text/html', body: '<!doctype html><title>Error 1102</title>' });
      if (options.join === 503) return json(route, 503, { error: 'server_error', message: 'The beta is closed.' });
      // No name is sent on joining, unless a league's invitation or a backup brought one (WM, 20 Dec 2026).
      const join = body as { name?: string; nameKind?: string; termsVersion: number };
      if (join.name?.toLowerCase().includes('rude')) return json(route, 422, { error: 'name_rejected', message: 'That name can’t be used. Try another.' });
      options.name = join.name ?? '';
      return json(route, 200, { playerId: '42', name: options.name, nameKind: join.nameKind ?? 'madeup', termsVersion: join.termsVersion });
    }
    if (method === 'POST' && path === '/api/beta/accept') return json(route, 200, { playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: (body as { termsVersion: number }).termsVersion });
    if (method === 'POST' && /^\/api\/(count\/policy|early-error)$/.test(path)) return json(route, 200, { counted: true });
    // The backup's account: asked about (me), or taken by the copy that imports it (claim; one copy plays, 27 Dec 2026).
    const taking = method === 'POST' && path === '/api/beta/claim';
    if (((method === 'GET' && path === '/api/beta/me') || taking) && request.headers().authorization === `Device ${OLD_KEY}`) {
      if (options.oldAccount === 'offline') return route.abort('internetdisconnected');
      if (!options.oldAccount || options.oldAccount === 'gone') return json(route, 401, { error: 'not_joined', message: 'You’re not in the beta.' });
      return json(route, 200, { playerId: '9', name: options.oldAccount.name, nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, ...(taking ? { moves: 1 } : {}) });
    }
    if (method === 'GET' && path === '/api/beta/me') return json(route, 200, { playerId: '42', name: options.name ?? 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION });
    // The tester's own account, taken by this copy: Settings' Import of a file for it.
    if (taking) return json(route, 200, { playerId: '42', name: options.name ?? 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, moves: 1 });
    if (method === 'PATCH' && path === '/api/player') {
      const rename = body as { name: string; nameKind: string };
      if (rename.name.toLowerCase().includes('rude')) return json(route, 400, { error: 'name_rejected', message: 'That name can’t be used. Try another.' });
      if (rename.name.toLowerCase().includes('tomorrow')) return json(route, 429, { error: 'rate_limited', message: 'You can change your name once a day. Try again tomorrow.' });
      options.name = rename.name;
      return json(route, 200, { playerId: '42', name: rename.name, nameKind: rename.nameKind, termsVersion: BETA_TERMS_VERSION });
    }
    if (method === 'DELETE' && path === '/api/player') {
      if (options.leave === 'offline') return route.abort('failed');
      return json(route, 200, { deleted: true });
    }
    if (method === 'POST' && /^\/api\/(feedback|report-question)$/.test(path)) {
      if (options.notes === 'offline') return route.abort('internetdisconnected');
      if (options.notes === 'hold') await new Promise<void>((resolve) => (options.release = resolve));
      return json(route, 200, { sent: true });
    }
    if (method === 'POST' && path === '/api/events' && eventsOffline.value) return route.abort('internetdisconnected');
    if (method === 'POST' && path === '/api/events') {
      const events = (body as { events: Array<Record<string, unknown>> }).events;
      stored.push(...events);
      return json(route, 200, { stored: events.length });
    }
    if (method === 'POST' && /^\/api\/daily\/(world|china)\/\d{4}-\d{2}-\d{2}\/start$/.test(path)) return json(route, 200, { startId: 'S1', startedAt: new Date().toISOString() });
    if (method === 'POST' && /^\/api\/daily\/(world|china)\/\d{4}-\d{2}-\d{2}$/.test(path)) {
      if (options.postFails) return route.fulfill({ status: 503, contentType: 'text/html', body: '<!doctype html><title>Error 1102</title>' });
      if (options.post && 'already' in options.post) {
        return json(route, 409, { error: 'already_posted', message: 'You’ve already posted today’s Daily.', result: options.post.already });
      }
      return json(route, 200, options.post ?? { score: 18450, max: 25000, perQuestion: [5000, 4000, 3450, 3000, 3000], rank: 12, of: 40, beatPercent: 64 });
    }
    // The public boards are hidden: the server answers 404, and the app shouldn't ask.
    if (method === 'GET' && path.startsWith('/api/board/')) return json(route, 404, { error: 'not_found', message: 'There’s no public leaderboard at the moment. Your leagues are still here.' });
    if (method === 'GET' && path === '/api/leagues/me' && options.leaguesOffline) return route.abort('internetdisconnected');
    const asOld = Boolean(options.oldLeagues) && request.headers().authorization === `Device ${OLD_KEY}`;
    if (method === 'GET' && path === '/api/leagues/me' && asOld) return json(route, 200, { leagues: options.oldLeagues });
    if (method === 'GET' && path === '/api/leagues/me') return json(route, 200, { leagues });
    if (method === 'POST' && path === '/api/league/join' && asOld) {
      const wanted = leagues.find((l) => l.code === (body as { code: string }).code);
      if (!wanted) return json(route, 404, { error: 'not_found', message: 'No league has that code.' });
      if (wanted.code === 'TOOMNY') return json(route, 409, { error: 'too_many_leagues', message: 'You can be in at most 10 leagues.' });
      options.oldLeagues!.push(wanted);
      return json(route, 200, league(wanted.code, wanted.name, wanted.members));
    }
    if (method === 'POST' && path === '/api/league') {
      const created = { code: 'K7QX2M', name: (body as { name: string }).name, members: 1 };
      leagues.push(created);
      return json(route, 200, league(created.code, created.name, 1));
    }
    if (method === 'POST' && path === '/api/league/join') {
      const code = (body as { code: string }).code;
      if (code !== 'FRND42') return json(route, 404, { error: 'not_found', message: 'No league has that code.' });
      leagues.push({ ...FRIDAY });
      return json(route, 200, league(code, 'Friday quiz', 4));
    }
    const inviteMatch = /^\/api\/league\/([A-Z0-9]{6})\/invite$/.exec(path);
    if (inviteMatch && method === 'GET') {
      if (inviteMatch[1] !== 'FRND42') return json(route, 404, { error: 'not_found', message: 'No league has that code.' });
      return json(route, 200, { ...FRIDAY, joined: leagues.some((l) => l.code === 'FRND42') });
    }
    const leagueMatch = /^\/api\/league\/([A-Z0-9]{6})(\/me)?$/.exec(path);
    if (leagueMatch && method === 'GET') return json(route, 200, league(leagueMatch[1], leagues.find((l) => l.code === leagueMatch[1])?.name ?? 'Friday quiz', leagues.find((l) => l.code === leagueMatch[1])?.members));
    if (leagueMatch && method === 'DELETE') {
      leagues.splice(leagues.findIndex((l) => l.code === leagueMatch[1]), 1);
      return json(route, 200, { left: true });
    }
    return json(route, 404, { error: 'not_found', message: 'Not found.' });
  });
  const matches = (call: Mock['calls'][number], method: string, path: string | RegExp) =>
    call.method === method && (typeof path === 'string' ? call.path === path : path.test(call.path));
  return {
    calls,
    visits,
    eventsOffline,
    stored,
    play: () => stored.filter((e) => e.kind !== 'visit'),
    count: (method, path) => calls.filter((c) => matches(c, method, path)).length,
    bodies: (method, path) => calls.filter((c) => matches(c, method, path)).map((c) => c.body),
  };
};

/** Close, after leaving the beta, sends the tab to wikipedia.org: answered here, so no test ever loads the real site. */
const WIKIPEDIA = /^https:\/\/www\.wikipedia\.org\/?$/;
const fakeWikipedia = async (page: Page): Promise<string[]> => {
  const visits: string[] = [];
  await page.context().route('https://www.wikipedia.org/**', (route) => {
    visits.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Wikipedia</title><p>Somewhere else</p>' });
  });
  return visits;
};

/** Not now sends the tab to About, a plain page with no app in it. */
const expectAbout = async (page: Page): Promise<void> => {
  await page.waitForURL(/\/about$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('About EarthQuiz');
};

const prompt = (page: Page) => page.getByRole('dialog', { name: 'Welcome to EarthQuiz! beta' });
const nameStep = (page: Page) => page.getByRole('dialog', { name: 'Choose your player name' });

/**
 * The window once a file's account has moved to this copy (one copy plays, 27 Dec 2026): it's played here from now on,
 * and the copy it came from will say so. OK closes it.
 */
const closeImported = async (page: Page): Promise<void> => {
  const note = page.getByRole('dialog', { name: 'Progress imported' });
  await expect(note).toHaveText('Progress importedFrom now on, play EarthQuiz here.Where you played before, EarthQuiz will now say to play here.OK');
  await expect(note.getByRole('button', { name: 'OK' })).toBeFocused();
  await note.getByRole('button', { name: 'OK' }).click();
  await expect(note).toHaveCount(0);
};

/** Join the beta from the prompt: one button, and no name is asked for (WM, 20 Dec 2026: that waits for a league). */
const joinFromPrompt = async (page: Page): Promise<void> => {
  await prompt(page).getByRole('button', { name: 'Join the beta' }).click();
};

/** A tester who has already joined (current text), plus anything else in the store. */
const seedJoined = async (page: Page, extra: Record<string, unknown> = {}, termsVersion = BETA_TERMS_VERSION): Promise<void> => {
  await page.addInitScript(
    ([key, extraStore, version]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({
          version: 3,
          savedAt: new Date().toISOString(),
          scopes: { world: {}, china: {} },
          beta: { key, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: version, acceptedAt: '2026-12-08T09:00:00.000Z' },
          settings: { dailyHelp: 'seen' }, // how to play has its own test
          ...extraStore,
        }),
      );
    },
    [KEY, extra, termsVersion] as const,
  );
};

// ---- Playing ------------------------------------------------------------------------------------

/** The result's row about its league: its score sent by itself, and the player's place. */
const leagueRow = (page: Page) => page.locator('.league-sent');
const questionHeading = (page: Page) => page.locator('.quiz-card h2').first();

const answerByKeyboard = async (page: Page): Promise<void> => {
  await page.waitForTimeout(500);
  const dimension = (await questionHeading(page).innerText()).trim();
  if (dimension === 'Location') {
    await page.locator('.globe-canvas, .world-map').first().waitFor();
    const globe = page.locator('.globe-canvas');
    if (await globe.count()) {
      await globe.focus();
      await page.keyboard.press('Enter'); // the answer, once the pin lands
    } else {
      await page.locator('.world-map').first().focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
    }
  } else if (dimension === 'Chinese name') {
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
  } else if (dimension === 'Outline' || dimension === 'Capital') {
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('searchbox').fill('a');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('Enter');
  } else {
    await turnDial(page); // an estimate: the dial, one stop up from where it stands
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.feedback')).toBeVisible();
};

const next = async (page: Page): Promise<void> => {
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
};

const playRound = async (page: Page, questions = 5): Promise<void> => {
  for (let i = 0; i < questions; i += 1) {
    await answerByKeyboard(page);
    await next(page);
  }
};

/**
 * A finished round's answers, as they go for the totals: one for each question, and only what the totals count. A place
 * by its id, the kind of question, marks, a band of time; never what was typed, where the pin was, or when.
 */
const ANSWER_FIELDS = ['place', 'asking', 'marks', 'took', 'level', 'hint', 'skip', 'way', 'picked', 'after', 'remembered'];
type Counted = { place: string; asking: string; marks: number; took?: number; level?: string; hint?: true; skip?: true; way?: string; picked?: string[]; after?: number; remembered?: boolean };
const expectAnswers = (round: Record<string, unknown> | undefined, questions: number): Counted[] => {
  const answers = (round?.answers ?? []) as Counted[];
  expect(answers).toHaveLength(questions);
  for (const answer of answers) {
    expect(Object.keys(answer).filter((field) => !ANSWER_FIELDS.includes(field))).toEqual([]);
    expect(answer.place).toMatch(/^([A-Z]{3}|CN-[A-Z]{2})$/);
    expect(answer.marks).toBeGreaterThanOrEqual(0);
    expect(answer.marks).toBeLessThanOrEqual(10);
    expect([0, 1, 2, 3, 4, 5, 6]).toContain(answer.took);
    for (const picked of answer.picked ?? []) expect(picked).toMatch(/^([A-Z]{3}|CN-[A-Z]{2})$/);
    expect(answer.picked ?? []).not.toContain(answer.place);
  }
  return answers;
};

// ---- Tests --------------------------------------------------------------------------------------

test.describe('beta', () => {
  test('first launch on Home: Home loads behind a see-through welcome that fits 375×548, passes axe, and links to the detail page', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto('/#/');
    const dialog = prompt(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeFocused();
    await expect(dialog.getByRole('heading', { level: 2, name: 'Welcome to EarthQuiz! beta' })).toBeVisible();
    // The welcome (WM, 10 Dec 2026), word for word, with the agreement in one line under the buttons.
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('Welcome to EarthQuiz! beta');
    await expect(dialog.getByRole('listitem')).toHaveText([
      'Play: quick geography games, from pinning places on a map to naming them by shape',
      'The Daily: five new questions every day, the same for everyone',
      'Compete: start a league and take on your friends',
      'Explore: read up on places and fill your passport with stamps',
    ]);
    await expect(dialog.locator('.welcome-text > p')).toHaveText('You’re one of the first to play, so tell me what you think!');
    // For someone who already plays: here since joining has no name step (WM, 20 Dec 2026).
    await expect(dialog.locator('.welcome-import')).toHaveText('Played EarthQuiz before? Import your progress to keep your name, scores and leagues.');
    await expect(dialog.locator('.welcome-terms')).toHaveText(
      'By joining, you agree to share how you play with EarthQuiz, to help make it better. Data policy',
    );
    await expect(dialog.locator('.welcome-text')).not.toContainText('As a tester');
    // No "For adults (18+)" here (WM, 21 Dec 2026): the About page says the beta is for adults.
    await expect(dialog).not.toContainText('18+');
    await expect(dialog.getByRole('button', { name: 'Not now' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Join the beta' })).toBeVisible();
    // Games is drawn behind it, visible but inert: nothing behind can be reached until it's answered.
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    expect(await page.locator('.beta-behind').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    const background = await dialog.evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(background).toMatch(/^(rgba|color)\(.*(0\.\d+|\/ 0\.\d+)\)$/); // see-through
    expect(await axeViolations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await axeViolations(page), 'dark').toEqual([]);
    await page.emulateMedia({ colorScheme: 'light' });

    // Fits the smallest phone without scrolling: the whole window, buttons and link in view.
    await page.setViewportSize({ width: 375, height: 548 });
    await page.waitForTimeout(200);
    const fit = await page.evaluate(() => {
      const text = document.querySelector('.welcome-text')!;
      const inView = (el: Element | null) => {
        const r = el!.getBoundingClientRect();
        return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= document.documentElement.clientWidth;
      };
      return {
        text: text.scrollHeight - text.clientHeight,
        card: inView(document.querySelector('.join-card')),
        buttons: [...document.querySelectorAll('.welcome-actions button, .welcome-actions a')].every(inView),
      };
    });
    expect(fit).toEqual({ text: 0, card: true, buttons: true });
    await shoot(page, 'welcome');

    // The detail page, then back to the prompt.
    await dialog.getByRole('link', { name: 'Data policy' }).click();
    await expect(page).toHaveURL(/#\/beta$/);
    const detail = page.locator('main.beta-info');
    await expect(page.getByRole('heading', { level: 1, name: 'Data policy' })).toBeVisible();
    // What isn't collected comes first, and only that has ticks (WM, 17 Dec 2026).
    await expect(detail.getByRole('heading', { level: 2 })).toHaveText([
      'What’s not collected',
      'What never leaves your device',
      'What EarthQuiz keeps',
      'What other players see',
      'Delete it all, at once',
    ]);
    await expect(detail.locator('.policy-ticks').getByRole('listitem')).toHaveText([
      'No real name, email or password. You choose a player name, like “Amber Heron 27”, only for a league.',
      'No cookies, unlike most popular websites.',
      'No exact location, contacts or photos.',
      'Nothing for advertisers. There are no ads, and your data is never sold.',
    ]);
    for (const text of [
      'EarthQuiz never asks who you are.',
      'Your level, your skills and the passport stamps you earn never leave your device, and EarthQuiz keeps no list of the places you find hard, because it doesn’t need them.',
      'Whatever it does keep, you can delete at once.',
      'Only your browser keeps your level and XP, your skills, the passport stamps you earn and your list of places to review.',
      'EarthQuiz has no copy, so there’s nothing to sell, share or leak.',
      'so export a copy in Settings to be safe.',
      'A score sheet for each game: the name of the game, how it was set up, your score, any hints or skips, and how long it took. Your answers aren’t on it, except the Daily’s if you’re in a league.',
      'EarthQuiz also records each visit: when you open it, for how long, and which screens you use. Never which places you read about.',
      'It’s all kept under a random ID number, and under your player name once you choose one, to run leagues, fix problems and make the games better.',
      'Each answer also adds to a total for that place, such as how many players found France on the map. The total isn’t kept under your ID number or your player name.',
      'Only people in your leagues can see your player name, your score for each of the Daily’s five answers, and your time when it’s a perfect day or settles a tie. There’s no need to use your real name.',
      'Go to Settings → Delete everything. Everything EarthQuiz keeps about you is deleted straight away, and so is your progress on this device.',
      'The web host’s automatic backup clears within 7 days.',
      'If you just stop playing, it’s all deleted after 12 months. An account that hasn’t been used for 30 days, or a duplicate, may be deleted sooner.',
      'The totals for each place stay: nothing in them says which answers were yours.',
      'Last updated 28 December 2026.',
    ]) {
      await expect(detail).toContainText(text);
    }
    // Two lists are folded until they're asked for.
    for (const [fold, line] of [
      ['The full list: everything that’s kept', 'EarthQuiz keeps one word about it: small phone, phone, tablet or computer. It also keeps the language it asks for'],
      ['Technical details, including IP addresses', 'EarthQuiz never saves it. It keeps only a code made from it'],
    ]) {
      await expect(detail.getByText(line)).toBeHidden();
      await detail.getByText(fold, { exact: true }).click();
      await expect(detail.getByText(line)).toBeVisible();
    }
    // The list says it's complete, and is (a unit test compares it with what the server stores).
    await expect(detail).toContainText('If something isn’t on this list, EarthQuiz doesn’t keep it.');
    await expect(detail.locator('details').first().getByRole('listitem')).toHaveText(KEPT.map(([what, items]) => `${what}: ${items}`));
    await expect(detail).toContainText('The records of visits, games, Dailies, help pages and errors, and the feedback and mistakes you send, are deleted after 12 months, even if you keep playing.');
    await expect(detail).toContainText('Totals: each answer is sent with your device’s secret key, so that nobody can flood the totals. The key isn’t kept with them.');
    await expect(detail).toContainText('the browser and operating system, with their versions');
    await expect(detail).toContainText('or arrive by a league’s invitation or a shared result, how many people join or leave, and any errors new visitors meet. None of this is linked to a player.');
    // Nobody speaks on it (WM, 17 Dec 2026): "EarthQuiz", never "I" or "me".
    expect(await detail.textContent()).not.toMatch(/\b(I|[Mm]e|[Mm]y|[Ww]e|[Oo]ur)\b/);
    await expect(detail).not.toContainText('@'); // no email address on the page
    expect(await axeViolations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await axeViolations(page), 'dark').toEqual([]);
    await page.emulateMedia({ colorScheme: 'light' });
    await shoot(page, 'detail-page');
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(prompt(page)).toBeVisible();
    // Only that the policy was read is counted: once a visit, with no key and nothing about them.
    await dialog.getByRole('link', { name: 'Data policy' }).click();
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(prompt(page)).toBeVisible();
    expect(api.calls).toEqual([{ method: 'POST', path: '/api/count/policy', auth: null, body: null }]);
    expect(api.visits).toEqual(['shown']); // once, though the window opened three times
    expect(await page.evaluate(() => Object.keys(localStorage).filter((k) => /policy|count/i.test(k)))).toEqual([]);
    // Joining in the same visit: their own history says they read it first.
    await joinFromPrompt(page);
    await expect.poll(() => api.play().map((e) => [e.kind, e.what, e.screen, e.beforeJoining])).toEqual([['open', 'policy', 'welcome', true]]);
    expect(api.count('POST', '/api/count/policy')).toBe(1);
  });

  test('first launch at the bare address: the welcome is over Home, the screen with the globe, and joining leaves the new player there (WM, 22 Dec 2026)', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    const dialog = prompt(page);
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/#\/home$/);
    // Behind the window: Home, drawn and out of reach, with no tab lit. The games are not what a new player meets.
    await expect(page.locator('.beta-behind .front-stage .hero-globe-box')).toBeVisible();
    expect(await page.locator('.beta-behind').evaluate((el) => (el as HTMLElement).inert)).toBe(true);
    await expect(page.locator('nav.mode-tiles')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Main', includeHidden: true }).locator('[aria-current]')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await axeViolations(page), 'dark').toEqual([]);
    await page.emulateMedia({ colorScheme: 'light' });

    await joinFromPrompt(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/#\/home$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Home: World' })).toBeFocused();
    await expect(page.locator('.daily-card .daily-says')).toHaveText('Five questions. One go.');
    // The one thing to do there is the Daily: its first question opens at once, the rule in a line over it (WM,
    // 23 Dec 2026; a window said how to play first). A moment first: the second tap of a double tap on Join the beta is
    // ignored for a third of a second, so it can't start the Daily by mistake.
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.first-rule')).toHaveText('The same five questions for everyone, every day. You get one go.');
  });

  test('first launch at the bare address, Not now: the tab goes to About, as from any other page', async ({ page }) => {
    await mockApi(page);
    await page.goto('/');
    await expect(page).toHaveURL(/#\/home$/);
    await prompt(page).getByRole('button', { name: 'Not now' }).click();
    await expectAbout(page);
  });

  test('the data policy’s Back, and the arrow at the top: to wherever it was opened from, or Home', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page);
    const heading = page.getByRole('heading', { level: 1, name: 'Data policy' });
    const back = page.getByRole('link', { name: 'Back', exact: true });
    // Its own address, opened first: Games.
    await page.goto('/#/beta');
    await expect(heading).toBeVisible();
    await expect(page.getByRole('group', { name: 'World or China' })).toHaveCount(0); // nothing here depends on the map
    await back.click();
    await expect(page).toHaveURL(/\/#\/$/);
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    // Settings, from Results for China: back to it, and from there to Results. The arrow (WM, 17 Dec 2026) needs no scrolling.
    await page.goto('/#/results/china');
    await page.getByRole('link', { name: 'Settings' }).click();
    for (const way of [back, page.getByRole('button', { name: 'Data policy, back to Settings' })]) {
      await page.getByRole('region', { name: 'Help and about' }).getByRole('link', { name: 'Data policy' }).click();
      await expect(heading).toBeVisible();
      if (way !== back) await expect(way).toBeInViewport({ ratio: 1 });
      await way.click();
      await expect(page).toHaveURL(/#\/settings\/china$/);
    }
    await page.getByRole('button', { name: 'Settings, back to Results' }).click();
    await expect(page).toHaveURL(/#\/results\/china$/);
  });

  test('a link opened first, then the data policy and Back: the linked screen still shows after joining', async ({ page }) => {
    await mockApi(page);
    await page.goto('/#/learn/world');
    for (const way of [page.getByRole('link', { name: 'Back', exact: true }), page.getByRole('button', { name: 'Data policy, back to Learn' })]) {
      await prompt(page).getByRole('link', { name: 'Data policy' }).click();
      await way.click();
      await expect(prompt(page)).toBeVisible();
    }
    await joinFromPrompt(page);
    await expect(page).toHaveURL(/#\/learn\/world$/);
    await expect(page.getByRole('searchbox', { name: /Search/ })).toBeVisible();
  });

  test('help pages and the data policy: each open is recorded for a tester, with the screen it was on', async ({ page }) => {
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/classic/world/play');
    await page.getByRole('button', { name: 'How to play' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Back to the game' }).click();
    await page.goto('/#/settings/world');
    await page.getByRole('region', { name: 'Back up your progress' }).getByRole('link', { name: 'data policy' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Data policy' })).toBeVisible();
    await expect.poll(() => api.stored.filter((e) => e.kind === 'open').map((e) => [e.kind, e.what, e.screen])).toEqual([
      ['open', 'classic', '#/classic/world'],
      ['open', 'policy', 'awards'],
    ]);
    expect(api.count('POST', '/api/count/policy')).toBe(0); // a tester is never counted as a visitor
    expect(api.visits).toEqual([]);
  });

  test('first launch on Home: “turn the globe” waits for the welcome to be answered, and is written two seconds after it has gone (WM, 27 Dec 2026)', async ({ page }) => {
    // The page's clock stands still but when it is moved on from here (e2e/clock.ts).
    await stopClock(page);
    await note(page, 'globe', '.turn-prompt[data-attract="still"]');
    await note(page, 'joined', '.beta-behind:not([inert])');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await mockApi(page);
    await page.goto('/'); // the bare address opens on Home until a first Daily is finished
    await moveOnUntil(page, 'globe');
    await expect(prompt(page)).toBeVisible();
    await page.clock.runFor(10_000);
    await expect(page.locator('.turn-words'), 'under the welcome').toHaveCount(0);
    await joinFromPrompt(page);
    await moveOnUntil(page, 'joined');
    await expect(prompt(page)).toHaveCount(0);
    await moveOnTo(page, 'joined', 1900);
    await expect(page.locator('.turn-words'), '1.9 seconds after joining').toHaveCount(0);
    await moveOnTo(page, 'joined', 2100);
    await expect(page.locator('.turn-words'), '2.1 seconds after joining').toBeVisible();
  });

  test('a round left unfinished: its start and how many questions were answered are sent, never the answers', async ({ page }) => {
    test.setTimeout(90_000);
    await page.clock.install();
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect.poll(() => api.play().map((e) => e.kind)).toEqual(['start']);
    await answerByKeyboard(page);
    await next(page);
    await answerByKeyboard(page);
    await page.clock.fastForward(10_000); // progress waits this long, so a quick player's answers go in one request
    await expect.poll(() => api.stored.filter((e) => e.kind === 'progress').at(-1)?.answered).toBe(2);
    // A reload takes the same round up again.
    await page.reload();
    await expect.poll(() => api.stored.filter((e) => e.kind === 'start').length).toBe(2);
    expect(new Set(api.play().map((e) => e.roundId)).size).toBe(1);
    expect(api.stored.some((e) => e.kind === 'round')).toBe(false);
    // The second says it was taken up again, and each what kind of question was on screen. Never the answers.
    expect(api.stored.filter((e) => e.kind === 'start').map((e) => e.back ?? 0)).toEqual([0, 1]);
    // (Free Practice asks its five kinds in an order of its own each round: when the second is a place to find, its progress
    // also says on which map, the globe or the flat one. That isn't an answer either.)
    const fields = new Set(api.play().flatMap((e) => Object.keys(e)));
    fields.delete('map');
    expect([...fields].sort()).toEqual(['answered', 'appVersion', 'asking', 'at', 'back', 'device', 'kind', 'mode', 'questions', 'roundId', 'scope']);
    // Nor are they sent for the totals: those go with a round that is finished, and wait on the device until then.
    expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('geofusion-beta-answers') ?? '[]')[0]?.[1] ?? {}))).toEqual(['0', '1']);
    // Leave says which button it was, and taking the round up again from Games is one more start of the same round.
    await page.getByRole('button', { name: 'Leave this round' }).click();
    await page.getByRole('button', { name: 'Save and leave' }).click();
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    await page.clock.fastForward(10_000);
    await expect.poll(() => api.play().at(-1)).toMatchObject({ kind: 'progress', answered: 2, left: 'saved' });
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await page.clock.fastForward(2000);
    await expect.poll(() => api.stored.filter((e) => e.kind === 'start').map((e) => e.back ?? 0)).toEqual([0, 1, 2]);
    expect(new Set(api.play().map((e) => e.roundId)).size).toBe(1);
  });

  test('a visit is one record: the screens by name, the settings and how fast it loaded, never which place; a reload carries it on', async ({ page }) => {
    await seedJoined(page, { settings: { dailyHelp: 'seen', sound: 'off', measure: 'imperial' } });
    const api = await mockApi(page);
    const visits = () => api.stored.filter((e) => e.kind === 'visit');
    const screens = () => ((visits().at(-1)?.screens ?? []) as Array<[string, number]>).map(([name]) => name);
    // Out of sight, as behind another app: it's sent at once, as it may be over.
    const hide = () =>
      page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    await page.goto('/#/');
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    await page.goto('/#/learn/world/FRA');
    await expect(page.getByRole('heading', { name: 'France' }).first()).toBeVisible();
    await hide();
    await expect.poll(screens).toEqual(['games', 'learn']);
    const first = visits().at(-1)!;
    expect(first).toEqual({
      kind: 'visit', at: expect.any(String), visitId: expect.any(String), seconds: expect.any(Number), language: 'en', screens: expect.any(Array),
      settings: { sound: false, miles: true, flat: [], skip: [] }, loads: expect.any(Object), device: 'phone', appVersion: expect.any(String),
    });
    // The app and its map are always timed. Learn's globe is too, when it was ready before the page went out of sight:
    // on a computer with a graphics chip it sometimes is, and on one without, the flat map is drawn.
    const { globe = 0, ...loads } = first.loads as Record<string, number>;
    expect({ ...loads, globe }).toEqual({ app: expect.any(Number), map: expect.any(Number), globe: expect.any(Number) });
    expect(JSON.stringify(first)).not.toMatch(/FRA|France/);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'France' }).first()).toBeVisible();
    await page.goto('/#/passport/world');
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await hide();
    await expect.poll(screens).toEqual(['games', 'learn', 'passport']);
    expect(new Set(visits().map((e) => `${e.visitId} ${e.at}`)).size).toBe(1);
  });

  // A script of the site's own, which breaks: as an error in the app's code does, it has a place in a file.
  const breakSomething = async (page: Page): Promise<void> => {
    await page.route('**/broken.js', (route) => route.fulfill({ contentType: 'text/javascript', body: 'setTimeout(function broken() { throw new TypeError("x is not a function"); });' }));
    await page.addScriptTag({ url: '/broken.js' });
  };

  test('an error: its message, where in the code, in which game and on what kind of question, and the kind of system', async ({ page }, info) => {
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    const asking = { Outline: 'outline', Location: 'location', Capital: 'capital', Population: 'population', Area: 'area' }[await questionHeading(page).innerText()];
    await breakSomething(page);
    await expect.poll(() => api.stored.filter((e) => e.kind === 'error')).toEqual([
      {
        kind: 'error', at: expect.any(String), message: 'TypeError: x is not a function', screen: '#/classic/world', where: expect.stringMatching(/^broken\.js:1:\d+$/),
        system: info.project.name === 'phone-webkit' ? 'ios' : 'android', mode: 'classic', asking, device: expect.any(String), appVersion: expect.any(String),
      },
    ]);
  });

  test('before joining, a shared result opened and an error met are daily totals, with nothing about who; nothing is kept', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto(`/#/daily/world/${TODAY}`);
    await expect(prompt(page)).toBeVisible();
    await expect.poll(() => [...api.visits].sort()).toEqual(['shared', 'shown']);
    // The same page again isn't someone else arriving.
    await page.reload();
    await expect(prompt(page)).toBeVisible();
    await expect.poll(() => [...api.visits].sort()).toEqual(['shared', 'shown', 'shown']);
    expect(api.calls).toEqual([]);
    await breakSomething(page);
    await expect.poll(() => api.calls).toEqual([{ method: 'POST', path: '/api/early-error', auth: null, body: { message: 'TypeError: x is not a function' } }]);
    expect(await page.evaluate(() => [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((key) => key.startsWith('geofusion-beta')))).toEqual([]);
  });

  test('how long a round took is the time it was on screen: not an hour in another app, and a reload doesn’t start it again', async ({ page }) => {
    test.setTimeout(150_000);
    await page.clock.install();
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    // Five minutes with the round on screen: the clock adds it up every 15 seconds.
    for (let tick = 0; tick < 20; tick += 1) await page.clock.fastForward(15_000);
    // An hour out of sight, as behind another app or a locked screen.
    await page.evaluate(() => {
      const now = Date.now;
      const set = (state: string): void => {
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
        document.dispatchEvent(new Event('visibilitychange'));
      };
      set('hidden');
      Date.now = () => now() + 3_600_000;
      set('visible');
      Date.now = now;
    });
    await next(page);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    // What the round has so far is on the device, under its id, and the hour isn't in it.
    const kept = (): Promise<Array<[string, number]>> => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-beta-clock') ?? '[]'));
    await expect.poll(async () => (await kept()).length).toBe(1);
    const [[roundId, before]] = await kept();
    expect(roundId).toBe(api.stored.find((e) => e.kind === 'start')?.roundId);
    expect(before).toBeGreaterThanOrEqual(300_000);
    expect(before).toBeLessThan(450_000);
    // A reload takes the round up again, and its time with it.
    await page.reload();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect.poll(() => api.stored.filter((e) => e.kind === 'start').length).toBe(2);
    await playRound(page, 4);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50$/ })).toBeVisible();
    await page.clock.fastForward(2000); // records go a moment later, a few at a time
    await expect.poll(() => api.stored.filter((e) => e.kind === 'round').length).toBe(1);
    const seconds = api.stored.find((e) => e.kind === 'round')!.seconds as number;
    expect(seconds).toBeGreaterThanOrEqual(300); // the five minutes before the reload are counted
    expect(seconds).toBeLessThan(450); // the hour out of sight isn't (this test can't itself take 150 seconds)
    // Once the round is recorded, nothing of its time is left on the device.
    expect(await page.evaluate(() => localStorage.getItem('geofusion-beta-clock'))).toBeNull();
  });

  test('Not now: the tab goes to About, only the visit totals are sent and nothing is stored, and Play there asks again', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto('/#/');
    await prompt(page).getByRole('button', { name: 'Not now' }).click();
    await expectAbout(page);
    await expect.poll(() => api.visits).toEqual(['shown', 'notnow']); // two daily totals, nothing about them
    await page.getByRole('link', { name: 'Play EarthQuiz' }).click();
    await expect(prompt(page)).toBeVisible();
    await expect.poll(() => api.visits).toEqual(['shown', 'notnow', 'shown']);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').beta ?? null)).toBeNull();
    // A screen opened by hand from Home while unanswered stays behind the prompt (Games is drawn instead).
    await page.evaluate(() => (window.location.hash = '#/classic/world/play'));
    await expect(prompt(page)).toBeVisible();
    await expect(page.locator('.quiz-card')).toHaveCount(0);
    expect(api.calls).toEqual([]);
  });

  // (A link to Learn: the test above on the data policy. A link to a game: the next one.)
  for (const [label, hash] of [
    ['today’s Daily', `#/daily/world/${TODAY}`],
    ['a league', '#/league/world/FRND42'],
    ['the leagues (an invitation)', '#/boards/world'],
  ] as const) {
    test(`a link to ${label}, opened first: asks like any first launch (nothing sent), and shows the screen after joining`, async ({ page }) => {
      const api = await mockApi(page);
      await page.goto(`/${hash}`);
      // The welcome, over Games (inert); the linked screen waits behind the question.
      await expect(prompt(page)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
      await expect(page.locator('nav.mode-tiles')).toBeVisible();
      await page.waitForTimeout(1000);
      expect(api.calls).toEqual([]);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').beta ?? null)).toBeNull();
      await joinFromPrompt(page);
      await expect(prompt(page)).toHaveCount(0);
      // A Daily link shows Games with a window over it, not a screen of its own: the one asking to play it (WM,
      // 10 Dec 2026), for someone new too (23 Dec 2026: the rule is said on question 1, not in a window first).
      if (hash.startsWith('#/daily')) await expect(page.getByRole('dialog', { name: 'Today’s Daily' })).toContainText('You get one go.');
      else if (hash.startsWith('#/league')) await expect(page.getByRole('table', { name: 'Friday quiz: World today' })).toBeVisible();
      else await expect(page.getByRole('button', { name: 'Join a league' })).toBeVisible();
      // The Leagues page has gone (WM, 11 Dec 2026): its old address opens Results, whose card lists them.
      expect(page.url()).toContain(hash.startsWith('#/boards') ? '#/results/world' : hash);
      expect(api.count('POST', '/api/beta/join')).toBe(1);
      await expect(nameStep(page)).toHaveCount(0); // no name is asked for until a league is started or joined
    });
  }

  // One place takes /play or /resume off the address, whatever the game (Root.tsx); that every game then opens
  // behind how to play is in start.spec.ts.
  for (const hash of ['#/classic/world/play', '#/choice/world/all/play', '#/classic/world/resume'] as const) {
    test(`someone new with a link that starts a game at once (${hash}): how to play first (WM, 15 Dec 2026)`, { tag: '@desktop' }, async ({ page }) => {
      await mockApi(page);
      await page.goto(`/${hash}`);
      await joinFromPrompt(page);
      const how = page.getByRole('dialog', { name: /^(Free Practice Practise the Daily|Quick Pick Name countries on the map)$/ });
      await expect(how).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`${hash.replace(/\/(play|resume)$/, '')}$`));
      await page.waitForTimeout(500); // at human speed: taps just after joining are ignored (Root.tsx)
      await how.getByRole('button', { name: 'Play', exact: true }).click();
      await expect(how).toHaveCount(0);
      await expect(page.locator('.round-bar')).toBeVisible();
    });
  }

  test('a tester’s link that starts a game at once still does, asked again about a newer text or not', async ({ page }) => {
    await seedJoined(page, {}, BETA_TERMS_VERSION - 1);
    await mockApi(page);
    await page.goto('/#/classic/world/play');
    await page.getByRole('button', { name: 'Stay in the beta' }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goto('/#/silhouette/world/play');
    await expect(page.locator('.guess-form')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a double tap on Join the beta: the second tap does nothing to the screen they arrive at (WM, 15 Dec 2026)', async ({ page }) => {
    await mockApi(page);
    await page.goto('/#/');
    await expect(prompt(page)).toBeVisible();
    // The worst moment for the second tap: as soon as the window has gone, on a game's tile.
    await page.evaluate(() => {
      const seen = { presses: 0, opened: false };
      Object.assign(window, { seen });
      new MutationObserver((_changes, observer) => {
        if (document.querySelector('.join-overlay')) return;
        observer.disconnect();
        const tile = document.querySelector<HTMLElement>('nav.mode-tiles a, nav.mode-tiles button')!;
        tile.addEventListener('click', () => (seen.presses += 1));
        tile.click();
        seen.opened = true;
      }).observe(document.body, { childList: true, subtree: true });
    });
    await prompt(page).getByRole('button', { name: 'Join the beta' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { seen: unknown }).seen)).toEqual({ presses: 0, opened: true });
    await page.waitForTimeout(500);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/(#\/)?$/);
    // A moment later the same tile works as usual.
    await page.locator('nav.mode-tiles').locator('a, button').first().click();
    await expect(page.getByRole('dialog', { name: 'Practise the Daily' })).toBeVisible();
  });

  test('Not now while the app is still loading: a file cut off by leaving doesn’t reload the app instead', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto('/#/');
    await expect(prompt(page)).toBeVisible();
    // Leaving cancels files still on their way: to the app that looks like one it couldn't load.
    await prompt(page)
      .getByRole('button', { name: 'Not now' })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      });
    await expectAbout(page);
    expect(api.calls).toEqual([]);
  });

  test('a link opened first, then Not now: the tab goes to About, nothing sent or stored', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto(`/#/daily/world/${TODAY}`);
    await prompt(page).getByRole('button', { name: 'Not now' }).click();
    await expectAbout(page);
    expect(api.calls).toEqual([]);
  });

  test('someone who joined from a link before links asked: still picks a name first, in Results and the Boards', async ({ page }) => {
    await seedJoined(page, { beta: { key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-08T09:00:00.000Z', joinedVia: 'deeplink', nameUnchosen: true } });
    const api = await mockApi(page);
    await page.goto('/#/boards/world');
    const step = nameStep(page);
    await expect(step).toBeVisible();
    await expect(step.getByRole('textbox', { name: 'Player name' })).toHaveValue('Amber Heron 27');
    await page.keyboard.press('Escape');
    await expect(step).toBeVisible(); // required
    await step.getByRole('textbox', { name: 'Player name' }).fill('Mei');
    await step.getByRole('button', { name: 'Use this name' }).click();
    await expect(step).toHaveCount(0);
    expect(api.bodies('PATCH', '/api/player')).toEqual([{ name: 'Mei', nameKind: 'own' }]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.nameUnchosen ?? null)).toBeNull();
    for (const screen of ['results', 'settings']) {
      await page.goto(`/#/${screen}/world`);
      await expect(page.getByRole('heading', { level: 2 }).first()).toBeVisible();
      await expect(nameStep(page)).toHaveCount(0);
    }
    await expect(page.locator('.setting').filter({ hasText: 'Player name' })).toContainText('Mei');
  });

  // The other typed fields are in keyboard.spec.ts; this window needs a tester who hasn't chosen a name.
  test('the name step stays above the iPhone keyboard', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    await page.setViewportSize({ width: 375, height: 548 }); // an iPhone SE, which keeps 321 px above its keyboard
    await seedJoined(page, { beta: { key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-08T09:00:00.000Z', joinedVia: 'deeplink', nameUnchosen: true } });
    await mockApi(page, { leagues: [FRIDAY] });
    await page.goto('/#/results/world');
    const sheet = nameStep(page);
    const field = sheet.getByRole('textbox', { name: 'Player name' });
    await field.focus();
    await raiseKeyboard(page, 227, 17);
    for (const item of [field, sheet.getByRole('button', { name: 'Use this name', exact: true })]) {
      const box = (await item.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(321.5);
      // Nothing lies over it.
      expect(await item.evaluate((el, [x, y]) => el.contains(document.elementFromPoint(x, y)), [box.x + box.width / 2, box.y + box.height / 2] as const)).toBe(true);
    }
  });

  test('Join: a device key and no name; a finished round is sent as a record of play', async ({ page }) => {
    test.setTimeout(150_000);
    const api = await mockApi(page);
    await page.goto('/#/');
    await expect(prompt(page)).toBeVisible();
    expect(api.calls).toEqual([]); // nothing is sent until they join
    // One button, and they're in: no name is asked for (WM, 20 Dec 2026). That waits until a league is started or joined.
    await prompt(page).getByRole('button', { name: 'Join the beta' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    expect(api.count('POST', '/api/beta/join')).toBe(1);
    const join = api.calls.filter((c) => c.path === '/api/beta/join')[0];
    expect(join.auth).toMatch(/^Device [A-Za-z0-9_-]{43}$/);
    expect(join.body).toEqual({ termsVersion: BETA_TERMS_VERSION });
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta);
    expect(stored).toMatchObject({ playerId: '42', name: '', termsVersion: BETA_TERMS_VERSION, key: join.auth!.slice('Device '.length) });
    // Settings has no name to show or change yet, and nothing asks for one.
    await page.goto('/#/settings/world');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page.getByText('Player name')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Player name' })).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playRound(page);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50$/ })).toBeVisible();
    await expect.poll(() => api.stored.filter((e) => e.kind === 'round').length).toBe(1);
    // Its start, its progress and its end, all under one id.
    expect(api.play()[0].kind).toBe('start');
    expect(new Set(api.play().map((e) => e.roundId)).size).toBe(1);
    const events = { events: api.stored.filter((e) => e.kind === 'round') };
    expect(events.events[0]).toMatchObject({ kind: 'round', mode: 'classic', scope: 'world', max: 25000, questions: 5 });
    // And nothing else: the data policy says level, XP, skills, stamps and the list of places to review never leave the
    // device. Its answers go with it for the totals, which are kept under no player (the tests of the totals, below).
    expect(Object.keys(events.events[0]).sort()).toEqual([
      'answers', 'appVersion', 'at', 'device', 'hints', 'hour', 'kind', 'map', 'max', 'medals', 'mode', 'questions', 'roundId', 'scope', 'score', 'seconds', 'skips',
    ]);
    expectAnswers(events.events[0], 5);
    expect((events.events[0].answers as Array<{ asking: string }>).map((a) => a.asking).sort()).toEqual(['area', 'capital', 'location', 'outline', 'population']);
    expect(events.events[0]).toMatchObject({ hints: 0, skips: 0, map: expect.stringMatching(/^(globe|flat)$/), hour: await page.evaluate((at) => new Date(at).getHours(), String(events.events[0].at)) });
    expect(events.events[0].seconds).toBeGreaterThan(0);
    expect(['phone', 'tablet', 'desktop']).toContain(events.events[0].device);
    expect(String(events.events[0].appVersion)).toMatch(/^\d+\.\d+\.\d+/);
    expect(api.calls.slice(api.calls.indexOf(join)).every((c) => c.auth === join.auth)).toBe(true); // from the join on, one key
    // Sent once: nothing left queued.
    expect(await page.evaluate(() => localStorage.getItem('geofusion-beta-events'))).toBeNull();
    // What came straight after it, on the same record: here Learn, from the bar.
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Learn' }).click();
    await expect.poll(() => api.stored.filter((e) => e.kind === 'next').map((e) => [e.what, e.roundId])).toEqual([['learn', events.events[0].roundId]]);
  });

  // ---- The totals: counted, not kept (WM, 23 Dec 2026). Each game's answers go with its finished round. ----------

  /** The one finished round the mock server has been sent: only it carries answers, and none wait on the device after it. */
  const sentRound = async (page: Page, api: Mock, mode: string): Promise<Record<string, unknown>> => {
    await expect.poll(() => api.stored.filter((e) => e.kind === 'round').length).toBe(1);
    const round = api.stored.find((e) => e.kind === 'round')!;
    expect(round.mode).toBe(mode);
    expect(api.stored.filter((e) => e.kind !== 'round' && 'answers' in e)).toEqual([]);
    expect(await page.evaluate(() => localStorage.getItem('geofusion-beta-answers'))).toBeNull();
    return round;
  };

  test('totals: Pinpoint’s answers go with its round: the place, the level and how close, and the place a pin fell in', async ({ page }) => {
    test.setTimeout(150_000); // five globes, drawn in software on GitHub
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/pinpoint/world/easy/all/play');
    await expect(questionHeading(page)).toHaveText('Location');
    await playRound(page);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50$/ })).toBeVisible();
    const answers = expectAnswers(await sentRound(page, api, 'pinpoint'), 5);
    for (const answer of answers) {
      expect(answer).toMatchObject({ asking: 'location', level: 'easy' });
      expect((answer.picked ?? []).length).toBeLessThanOrEqual(1); // the one place the pin was in, if it was another
      expect(Object.keys(answer).filter((field) => ['skip', 'way', 'after', 'remembered'].includes(field))).toEqual([]);
    }
  });

  test('totals: Review says how many days since a place was last asked, and whether it was remembered', async ({ page }) => {
    test.setTimeout(60_000);
    // One place due: France's capital, last asked five days ago.
    const asked = new Date(Date.now() - 5 * 86_400_000).toISOString();
    await seedJoined(page, { srs: { 'world:FRA:capital': { ...DUE['world:FRA:capital'], last_review: asked } } });
    const api = await mockApi(page);
    await page.goto('/#/review/world/play');
    await expect(questionHeading(page)).toHaveText('Capital');
    await answerByKeyboard(page); // the first capital the list offers for "a": not Paris
    await next(page);
    const [answer] = expectAnswers(await sentRound(page, api, 'review'), 1);
    expect(answer).toMatchObject({ place: 'FRA', asking: 'capital', after: 3, remembered: false }); // four to seven days
    expect(answer.marks).toBeLessThan(4);
    expect(answer.picked).toHaveLength(1); // the place whose capital was picked
    expect(answer.level).toBeUndefined();
  });

  test('totals: Quick Pick’s picks go with its round: right or wrong, how fast, and the wrong place picked', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/choice/world/all');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    for (let i = 0; i < 10; i += 1) {
      await expect(page.locator('.choice-option')).toHaveCount(4);
      await page.waitForTimeout(400);
      await page.keyboard.press(String((i % 4) + 1));
      await expect(page.locator('.spot-answer')).toBeVisible();
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
    }
    const heading = page.getByRole('heading', { name: /out of 100\. \d+ of 10 correct$/ });
    await expect(heading).toBeVisible();
    const right = Number((await heading.getAttribute('aria-label') ?? await heading.innerText()).match(/(\d+) of 10 correct/)![1]);
    const round = await sentRound(page, api, 'nameit');
    const answers = expectAnswers(round, 10);
    for (const answer of answers) {
      expect(answer).toMatchObject({ asking: 'location', level: round.setup });
      // A right pick has marks, by how fast; a wrong one has none, and says which place was picked.
      expect((answer.picked ?? []).length).toBe(answer.marks === 0 ? 1 : 0);
      expect(answer.skip).toBeUndefined();
    }
    expect(answers.filter((answer) => answer.marks > 0)).toHaveLength(right);
  });

  test('totals: Size Off’s answers go with its chain: the bigger place each time, and the one wrongly picked at the end', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/bigger/world');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.pair-option')).toHaveCount(2);
    for (let i = 0; i < 60; i += 1) {
      await page.waitForTimeout(450);
      await page.keyboard.press(i < 2 ? '1' : '2'); // sooner or later the smaller one
      await expect(page.locator('.pair-value')).toHaveCount(2);
      const over = (await page.locator('.pair-window.miss').count()) > 0;
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
      if (over) break;
    }
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ in a row/ })).toBeVisible();
    const round = await sentRound(page, api, 'bigger');
    const answers = expectAnswers(round, Number(round.questions));
    expect(answers.map((answer) => answer.marks)).toEqual([...Array(answers.length - 1).fill(10), 0]);
    for (const answer of answers) {
      expect(['population', 'area']).toContain(answer.asking);
      expect(answer.level).toBeUndefined();
    }
    expect(answers.slice(0, -1).filter((answer) => answer.picked)).toEqual([]);
    expect(answers.at(-1)!.picked).toHaveLength(1); // the smaller of the two
  });

  test('totals: Silhouette’s answers go with its round: the level, the wrong guesses, and giving up as a skip', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/silhouette/world');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.name-picker-field')).toBeVisible();
    // Two guesses at the first outline, then every outline given up (one that was guessed right has nothing to give up).
    for (const name of ['Brazil', 'Japan']) {
      if ((await page.locator('.guess-form').count()) === 0) break;
      await page.waitForTimeout(400);
      await page.locator('.name-picker-field').first().click();
      await (await searchBox(page)).fill(name);
      await page.getByRole('dialog').locator('.name-picker-option').filter({ hasText: new RegExp(`^${name}`) }).first().click();
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.keyboard.press('Enter');
    }
    for (let i = 0; i < 5; i += 1) {
      if (await page.locator('.guess-form').count()) {
        // Give up asks once more, and its second tap ends the outline.
        await page.getByRole('button', { name: 'Give up', exact: true }).click();
        await page.getByRole('button', { name: 'Give up?', exact: true }).click();
      }
      await expect(page.locator('.feedback')).toBeVisible();
      if (i === 4) {
        await page.getByRole('button', { name: 'See results' }).click();
        break;
      }
      await page.getByRole('button', { name: 'Next outline →' }).click();
    }
    await expect(page.getByRole('heading', { name: /out of 50\. \d of 5 solved$/ })).toBeVisible();
    const answers = expectAnswers(await sentRound(page, api, 'silhouette'), 5);
    for (const answer of answers) expect(answer).toMatchObject({ asking: 'outline', level: 'upright' });
    const [first, ...rest] = answers;
    // The first: its wrong guesses in the order made, up to the right one if it happened to be Brazil or Japan.
    expect(first.picked).toEqual(first.place === 'BRA' ? undefined : first.place === 'JPN' ? ['BRA'] : ['BRA', 'JPN']);
    expect(first.skip).toBe(first.place === 'BRA' || first.place === 'JPN' ? undefined : true);
    for (const answer of rest) expect(answer).toMatchObject({ marks: 0, skip: true });
    expect(rest.filter((answer) => answer.picked)).toEqual([]);
  });

  test('totals: Capital Flight’s answers go with its round: the furthest capital’s place, the question’s level, and the capital wrongly picked', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/flight/world');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const choices = page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button');
    for (let i = 0; i < 5; i += 1) {
      await expect(page.locator('.round-bar')).toContainText(`${i + 1}/5`);
      await page.waitForTimeout(400); // past the double-tap guard
      await choices.first().click();
      await page.getByRole('button', { name: i < 4 ? 'Next question →' : 'See results' }).click();
    }
    const heading = page.getByRole('heading', { name: /^Round complete: \d+ out of 100\. \d of 5 correct$/ });
    await expect(heading).toBeVisible();
    const right = Number((await heading.getAttribute('aria-label') ?? await heading.innerText()).match(/(\d) of 5 correct/)![1]);
    const answers = expectAnswers(await sentRound(page, api, 'flight'), 5);
    for (const answer of answers) {
      expect(answer.asking).toBe('capital');
      expect(['easy', 'medium', 'hard']).toContain(answer.level);
      expect((answer.picked ?? []).length).toBe(answer.marks === 10 ? 0 : 1);
    }
    expect(answers.filter((answer) => answer.marks === 10)).toHaveLength(right);
  });

  test('totals: Characters’ answers go with its round: the place, the level, and found or not', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/characters');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.characters-name')).toBeVisible();
    const map = page.locator('.world-map').first();
    for (let q = 0; q < 10; q += 1) {
      const box = (await map.boundingBox())!;
      // Two taps in the corner, where no place is: both tries used, and no other place named.
      for (let t = 0; t < 2; t += 1) {
        await page.waitForTimeout(300);
        await page.mouse.click(box.x + 6, box.y + box.height - 6);
      }
      await expect(page.locator('.characters-feedback')).toContainText('This is');
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.getByRole('button', { name: q < 9 ? 'Next' : 'See results' }).click();
    }
    await expect(page.getByText('Characters complete')).toBeVisible();
    const round = await sentRound(page, api, 'characters');
    const answers = expectAnswers(round, 10);
    for (const answer of answers) {
      expect(answer).toMatchObject({ asking: 'chineseName', level: round.setup, marks: 0 });
      expect(answer.place).toMatch(/^CN-/);
      expect(answer.picked).toBeUndefined();
    }
    expect(new Set(answers.map((answer) => answer.place)).size).toBe(10); // ten different places
  });

  /** The answers held on the device for the round being played, by the number of the question. */
  const heldAnswers = (page: Page): Promise<Record<string, Counted>> =>
    page.evaluate(() => (JSON.parse(localStorage.getItem('geofusion-beta-answers') ?? '[]') as Array<[string, Record<string, unknown>]>).at(-1)?.[1] ?? {}) as Promise<Record<string, Counted>>;

  test('totals: an outline skipped before it was drawn isn’t timed; the answers before it are', async ({ page }) => {
    test.setTimeout(150_000);
    await seedJoined(page);
    await mockApi(page);
    await page.goto('/#/classic/world/play');
    // Up to the outline, wherever this round asks for it.
    let at = 0;
    for (; at < 5; at += 1) {
      await page.waitForTimeout(500);
      if ((await questionHeading(page).innerText()).trim() === 'Outline') break;
      await answerByKeyboard(page);
      await next(page);
    }
    expect(at, 'a round asks for one outline').toBeLessThan(5);
    // Its file never comes, as on a slow connection, and the page is loaded again: for three seconds there is nothing
    // to name, so no time is running. On a machine too slow to press Skip within them, the page is loaded once more.
    await page.route('**/data/outlines/*.json', () => undefined);
    let skipped = false;
    for (let tries = 0; tries < 6 && !skipped; tries += 1) {
      await page.reload();
      await expect(questionHeading(page)).toHaveText('Outline');
      await expect(page.getByRole('button', { name: 'Skip', exact: true })).toBeVisible();
      await page.waitForTimeout(400); // past the double-tap guard
      skipped = await page.evaluate(() => {
        if (document.querySelector('.quiz-card > .outline-preview svg')?.getAttribute('aria-label') !== 'Loading…') return false;
        document.querySelector<HTMLButtonElement>('button.skip')!.click();
        return true;
      });
    }
    expect(skipped, 'Skip was pressed while the outline was still loading').toBe(true);
    await expect(page.locator('.feedback')).toBeVisible();
    const held = await heldAnswers(page);
    expect(held[at]).toEqual({ place: expect.stringMatching(/^[A-Z]{3}$/), asking: 'outline', marks: 0, skip: true }); // no `took`
    for (let i = 0; i < at; i += 1) expect([0, 1, 2, 3, 4, 5, 6], `question ${i + 1} was timed`).toContain(held[i].took);
  });

  test('totals: a question that replaces one left unanswered is timed from when it appeared (Capital Flight, Characters)', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page);
    await mockApi(page);
    // The first question stays up for two minutes (the page's stopwatch is put on by that much), then the page is out
    // of sight for longer than three seconds. A new question takes its place, and its answer comes at once.
    const leftAndBack = (): Promise<void> =>
      page.evaluate(() => {
        const stopwatch = performance.now.bind(performance);
        performance.now = () => stopwatch() + 120_000;
        const now = Date.now;
        const set = (state: string): void => {
          Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
          document.dispatchEvent(new Event('visibilitychange'));
        };
        set('hidden');
        Date.now = () => now() + 3_500;
        set('visible');
        Date.now = now;
      });

    await page.goto('/#/flight/world');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.round-bar')).toContainText('1/5');
    await leftAndBack();
    await expect(page.locator('.away-note')).toContainText('here’s a new question');
    await page.waitForTimeout(400); // past the double-tap guard
    await page.getByRole('group', { name: 'Four capitals: pick the furthest' }).getByRole('button').first().click();
    await expect.poll(async () => (await heldAnswers(page))[0]?.asking).toBe('capital');
    expect((await heldAnswers(page))[0].took, 'Capital Flight: not the two minutes of the question before').toBeLessThan(6);

    await page.goto('/#/characters');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.characters-name')).toBeVisible();
    await leftAndBack();
    await expect(page.locator('.characters-feedback')).toContainText('here’s a new question');
    const box = (await page.locator('.world-map').first().boundingBox())!;
    for (let tap = 0; tap < 2; tap += 1) {
      await page.waitForTimeout(400);
      await page.mouse.click(box.x + 6, box.y + box.height - 6); // open sea: both tries used
    }
    await expect.poll(async () => (await heldAnswers(page))[0]?.asking).toBe('chineseName');
    expect((await heldAnswers(page))[0].took, 'Characters: not the two minutes of the question before').toBeLessThan(6);
  });

  test('offline: records of play wait in a queue and go on the next visit', async ({ page }) => {
    test.setTimeout(150_000);
    await seedJoined(page);
    const api = await mockApi(page);
    api.eventsOffline.value = true;
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playRound(page);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50$/ })).toBeVisible();
    await expect.poll(() => api.count('POST', '/api/events')).toBeGreaterThan(0); // tried, failed
    const queued = await page.evaluate(() => (JSON.parse(localStorage.getItem('geofusion-beta-events') ?? '[]') as Array<{ kind: string }>).map((e) => e.kind));
    expect(queued.sort()).toEqual(['progress', 'round', 'start', 'visit']);
    expect(api.stored).toEqual([]);
    api.eventsOffline.value = false;
    await page.reload();
    await expect.poll(() => api.play().length).toBe(3);
    expect(api.stored.find((e) => e.kind === 'round')).toMatchObject({ mode: 'classic' });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('geofusion-beta-events'))).toBeNull();
  });

  test('own name: a score sent to a league carries no name change (no "not one of the made-up names")', async ({ page }) => {
    // The bug (WM, 10 Dec 2026): posting with an own name could send it as a made-up one, which the server refused.
    await seedJoined(page, { ...finishedDaily(TODAY), beta: { key: KEY, playerId: '42', name: 'Mei', nameKind: 'own', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-08T09:00:00.000Z' } });
    const api = await mockApi(page, { leagues: [FRIDAY] });
    await page.goto(`/#/daily/world/${TODAY}`);
    await expect(leagueRow(page)).toContainText(PLACE);
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    expect(api.bodies('PATCH', '/api/player')).toEqual([]);
  });

  test('the Daily: its start is recorded once at question 1 (kept over a reload), five answers go to the league by themselves, and the result shows the place', async ({ page }) => {
    test.setTimeout(180_000);
    await seedJoined(page, {
      // A freeze is spent by this Daily, so its line is in the fullest summary, below (WM, 22 Dec 2026).
      streakBase: { days: 2, lastDay: shiftDay(TODAY, -2), freezes: 1 }, streakDays: [], streak: { days: 2, lastDay: shiftDay(TODAY, -2), freezes: 1 },
    });
    const api = await mockApi(page, { leagues: [FRIDAY] });
    await page.goto(`/#/daily/world/${TODAY}/play`);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect.poll(() => api.count('POST', /\/start$/)).toBe(1);
    expect(api.calls.find((c) => c.path.endsWith('/start'))!.path).toBe(`/api/daily/world/${TODAY}/start`);
    await answerByKeyboard(page);
    await next(page);
    await answerByKeyboard(page);
    // A reload mid-Daily: the attempt keeps its start id and answers, and resumes where it was.
    await page.reload();
    await page.waitForTimeout(500);
    const saved = await page.evaluate((day) => JSON.parse(localStorage.getItem('geofusion-v3')!).dailyProgress[`world:${day}`], TODAY);
    expect(saved.startId).toBe('S1');
    expect(saved.answers.filter(Boolean)).toHaveLength(2);
    // A reload goes straight back to the question, no screen between (WM, 10 Dec 2026).
    await expect(page.locator('.feedback')).toBeVisible(); // question 2, answered, as it was
    await next(page);
    await playRound(page, 3);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50\. (Traveller|Explorer|Pathfinder|Navigator|Cartographer|Perfect in \d+:\d\d)$/ })).toBeVisible();
    expect(api.count('POST', /\/start$/)).toBe(1);
    // A records-of-play event for the Daily too.
    await expect.poll(() => api.count('POST', '/api/events')).toBeGreaterThan(0);
    const events = (api.bodies('POST', '/api/events') as Array<{ events: Array<{ mode: string }> }>).flatMap((b) => b.events);
    expect(events.map((e) => e.mode)).toContain('daily');

    // Sent by itself as the last answer was given, once: no button to press (WM, 22 Dec 2026).
    const row = leagueRow(page);
    await expect(row).toHaveText(/^Friday quiz\s*1st of 3 today\. Level with Bold Otter 31 on 40, and closer\.\s*›$/);
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    await expect(page.getByRole('button', { name: /^Post/ })).toHaveCount(0);
    // Sharing is the one highlighted (Copy where the browser can't share).
    const canShare = await page.evaluate(() => 'share' in navigator);
    // One button for it, never the two, and it is on the right of Practise (the keyboard's answers leave some to practise).
    const pass = page.getByRole('button', { name: canShare ? 'Share' : 'Copy result', exact: true });
    await expect(pass).toHaveClass(/\bprimary\b/);
    await expect(page.getByRole('button', { name: canShare ? 'Copy result' : 'Share', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Play Free Practice' })).toHaveCount(0);
    await expectMainOnRight(pass, page.getByRole('button', { name: /^Practise \d again \(unscored\)$/ }));
    await expect(page.locator('.round-summary .button.primary:visible')).toHaveCount(1);
    // Where the XP came from, shown with the league part in place too (WM, 15 Dec 2026).
    await expect(page.locator('.level-note')).toBeVisible();
    await expect(page.locator('.level-note')).toHaveText(/^600 for playing the Daily( \+ \d+ for your score)?$/);
    await expect(page.locator('.freeze-note')).toHaveText('A freeze saved your streak');
    await shoot(page, 'daily-summary-league');
    // The fullest summary there is: every answer still shows as a whole row, with the buttons on screen, at the
    // smallest iPhone's size too (WM, 15 Dec 2026).
    const before = page.viewportSize()!;
    for (const [width, height] of [[390, 760], [390, 664], [375, 548]]) {
      await page.setViewportSize({ width, height });
      const at = `${width}×${height}`;
      const list = await page.locator('.answer-rows').evaluate((el) => ({ hidden: el.scrollHeight - el.clientHeight, rows: [...el.children].map((li) => li.getBoundingClientRect().height) }));
      expect(list.rows, at).toHaveLength(5);
      const [rows, main] = [(await page.locator('.answer-rows').boundingBox())!, (await page.locator('main').boundingBox())!];
      expect(main.width - rows.width, `${at}: the full width`).toBeLessThan(30);
      expect(Math.min(...list.rows), `${at}: row height`).toBeGreaterThanOrEqual(27.5);
      const [note, score] = [(await page.locator('.freeze-note').boundingBox())!, (await page.locator('.summary-max').boundingBox())!];
      expect(note.x >= score.x + score.width || note.y >= score.y + score.height, `${at}: the freeze's line is clear of the score`).toBe(true);
      expect(list.hidden, `${at}: no row out of sight`).toBeLessThanOrEqual(1);
      expect(await page.locator('.quiz-card').evaluate((el) => el.scrollHeight - el.clientHeight), `${at}: nothing to scroll`).toBeLessThanOrEqual(1);
    }
    await page.setViewportSize(before);
    const [post] = api.bodies('POST', `/api/daily/world/${TODAY}`) as Array<{ startId: string; dataVersion: string; answers: Array<{ dimension: string; input: Record<string, unknown>; hintUsed: boolean; seconds: number }> }>;
    expect(post.startId).toBe('S1');
    expect(post.dataVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(post.answers).toHaveLength(5);
    for (const answer of post.answers) {
      expect(answer.dimension).toMatch(/^(outline|location|capital|population|area|chineseName)$/);
      // As given: one field, or for a number the dial's figure, as text and as a number.
      expect(Object.keys(answer.input).sort()).toEqual(/^(population|area)$/.test(answer.dimension) ? ['number', 'text'] : [expect.any(String)]);
      expect(answer.seconds).toBeGreaterThanOrEqual(0);
      expect(answer.seconds).toBeLessThan(90);
    }
    const byDimension = Object.fromEntries(post.answers.map((a) => [a.dimension, a.input]));
    if (byDimension.location) expect(byDimension.location.point).toHaveLength(2);
    if (byDimension.capital) expect(byDimension.capital.text).toBe('Abidjan'); // the first city with an A
    if (byDimension.population) expect(byDimension.population).toEqual({ text: '1600000', number: 1_600_000 }); // the dial, one stop up from 1.5 million

    // The row opens the league's table, with a way there; no public board.
    await expect(page.locator('main')).not.toContainText(/You beat|leaderboard/i);
    expect(await axeViolations(page)).toEqual([]);

    // That it was shared is recorded, and that this is what came next: never what was in it.
    await page.evaluate(() => void Object.defineProperty(navigator, 'share', { configurable: true, value: async () => undefined }));
    await pass.click();
    await expect.poll(() => api.stored.filter((e) => e.kind === 'press' || e.kind === 'next').map((e) => [e.kind, e.what, e.roundId])).toEqual([
      ['press', 'share', undefined],
      ['next', 'shared', `daily-world-${TODAY}`],
    ]);

    // Opened again: the place once more, and no second post.
    await page.reload();
    await expect(row).toContainText(PLACE);
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    await row.click();
    const scores = page.getByRole('dialog', { name: 'Today’s scores' });
    await expect(scores.locator('.league-place')).toHaveText(PLACE);
    await scores.getByRole('button', { name: 'Go to the league' }).click();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42$/);
    expect(api.calls.filter((c) => c.path.startsWith('/api/board'))).toEqual([]);
  });

  // WM, 22 Dec 2026 (the Daily plan, package 4): no clock and no limits. Until then a Daily of over five minutes, or with
  // over 60 seconds on one question, didn't count in a league, and a clock beside the question showed the time left.
  test('the Daily has no clock, no limit and no hint: twenty minutes on a question changes nothing, and each answer’s own time is still kept and sent', async ({ page }) => {
    test.setTimeout(180_000);
    await page.clock.install({ time: new Date(`${TODAY}T12:00:00Z`) });
    await seedJoined(page);
    const api = await mockApi(page, { leagues: [FRIDAY] });
    await page.goto(`/#/daily/china/${TODAY}/play`); // its maps are flat: no globe to wait for
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    const nothingCountsDown = async (when: string): Promise<void> => {
      await expect(page.getByRole('timer'), when).toHaveCount(0);
      // No "4:59" or "Question 0:14". (The result's "00:00 UTC" is when the next Daily comes.)
      await expect(page.locator('main'), when).not.toContainText(/over time|(?<!\d)\d:\d\d/i);
    };
    await nothingCountsDown('question 1');
    // No Hint either, so the question has the whole line.
    await expect(page.getByRole('button', { name: /hint/i })).toHaveCount(0);
    const line = await page.locator('.prompt-row').evaluate((row) => ({ row: row.getBoundingClientRect().width, question: row.querySelector('.prompt')!.getBoundingClientRect().width, parts: row.children.length }));
    expect(line.parts, 'the question alone').toBe(1);
    expect(line.row - line.question, 'the whole line').toBeLessThan(1);
    expect(await axeViolations(page)).toEqual([]);

    // Twenty minutes on question 1, with a reload half-way: four times what a whole Daily was allowed.
    await page.clock.fastForward(600_000);
    await page.reload();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await page.clock.fastForward(600_000);
    await nothingCountsDown('twenty minutes later');
    await answerByKeyboard(page);
    await nothingCountsDown('answered');
    await next(page);
    await playRound(page, 4);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50\. (Traveller|Explorer|Pathfinder|Navigator|Cartographer|Perfect in \d+:\d\d)$/ })).toBeVisible();
    await nothingCountsDown('the result');

    await expect.poll(() => api.count('POST', `/api/daily/china/${TODAY}`)).toBe(1);
    const [post] = api.bodies('POST', `/api/daily/china/${TODAY}`) as Array<{ startId: string; answers: Array<{ hintUsed: boolean; seconds: number }> }>;
    expect(post.startId).toBe('S1'); // the start is still told to the server, as a record of a Daily begun
    // The time of each answer, from when its question could be answered: a perfect day's time, and a tie's, is their sum.
    expect(post.answers).toHaveLength(5);
    expect(post.answers[0].seconds, 'question 1: its twenty minutes, over the reload').toBeGreaterThanOrEqual(1200);
    expect(post.answers[0].seconds).toBeLessThan(1500);
    for (const answer of post.answers.slice(1)) {
      expect(answer.seconds).toBeGreaterThan(0);
      expect(answer.seconds).toBeLessThan(90);
    }
    expect(post.answers.map((a) => a.hintUsed)).toEqual([false, false, false, false, false]);
  });

  test('a Daily begun with no connection goes to the league like any other', async ({ page }) => {
    // No start id: the phone had no connection when question 1 appeared. Until 22 Dec 2026 it was posted "untimed".
    await seedJoined(page, finishedDaily(TODAY, { startId: undefined }));
    const api = await mockApi(page, { leagues: [FRIDAY] });
    await page.goto(`/#/daily/world/${TODAY}`);
    await expect(leagueRow(page)).toContainText(PLACE);
    expect((api.bodies('POST', `/api/daily/world/${TODAY}`) as Array<{ startId: string | null }>).map((post) => post.startId)).toEqual([null]);
  });

  test('no clock anywhere, and Hint only outside the Daily: today’s Daily, an old one, and Free Practice', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page, { leagues: [FRIDAY] });
    for (const [path, hint] of [[`/#/daily/china/${TODAY}/play`, 0], ['/#/daily/china/2026-12-02/play', 0], ['/#/classic/china/play', 1]] as const) {
      await page.goto(path);
      // A past Daily's link says first that it doesn't count, however it ends (23 Dec 2026).
      if (path.includes('2026-12-02')) await page.getByRole('button', { name: 'Play this past Daily' }).click();
      await expect(questionHeading(page)).toHaveText(DIMENSIONS);
      await page.waitForTimeout(600);
      await expect(page.getByRole('timer'), path).toHaveCount(0);
      await expect(page.locator('.hint-button'), path).toHaveCount(hint);
    }
  });

  // A phone still on an older copy when what the beta records changes (the Daily plan, package 4): the server refuses
  // it, and until 22 Dec 2026 the phone said nothing until a post failed, in words about a text it couldn't show.
  test('a copy of EarthQuiz too old for the server says so, with Update, on every screen but a question', async ({ page }) => {
    test.setTimeout(120_000);
    const options: MockOptions = { leagues: [FRIDAY], outdated: true };
    await seedJoined(page, finishedDaily(TODAY));
    const api = await mockApi(page, options);
    await page.goto(`/#/daily/world/${TODAY}`);
    const note = page.locator('.outdated-note');
    const SAYS = 'EarthQuiz needs updating.';
    // The score isn't taken, and the league's row says so in the same sentence: not in the server's, which asks for a step
    // this copy can't offer.
    await expect(leagueRow(page)).toHaveText(new RegExp(`^Friday quiz\\s*${SAYS.replace('.', '\\.')}$`));
    await expect(page.locator('body')).not.toContainText('accept the new text');
    await expect(note).toHaveText(new RegExp(`^${SAYS.replace('.', '\\.')}\\s*Update$`));
    await expect(note.getByRole('button', { name: 'Update' })).toBeEnabled();
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'outdated-note');

    // It stays as the player moves about, over Games' own "A new version is ready"; their leagues are still listed.
    await page.goto('/#/');
    await expect(note).toBeVisible();
    await expect(page.locator('.update-notice')).toHaveCount(0);
    await page.goto('/#/boards/world');
    await expect(note).toBeVisible();
    await expect(page.getByRole('link', { name: /Friday quiz/ })).toBeVisible();
    const fits = await note.evaluate((el) => ({ over: document.documentElement.scrollWidth - innerWidth, button: el.querySelector('button')!.getBoundingClientRect().height }));
    expect(fits.over, 'no wider than the screen').toBeLessThanOrEqual(0);
    expect(fits.button, 'a button a thumb can press').toBeGreaterThanOrEqual(44);

    // Never over a question, which has no room for it.
    await page.goto('/#/classic/china/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(note).toBeHidden();

    // Update: with no copy stored on the device (as in these tests), the page is fetched again.
    await page.goto('/#/results/world');
    await expect(note).toBeVisible();
    options.outdated = false; // the copy the server sends now is current
    const loaded = page.waitForEvent('load');
    await note.getByRole('button', { name: 'Update' }).click();
    await loaded;
    await expect(page.locator('main h1, main h2').first()).toBeVisible();
    await expect(note).toHaveCount(0);
  });

  test('the Daily’s skipped questions stay skipped over a reload, and are sent as no answer, whatever was begun', async ({ page }) => {
    test.setTimeout(180_000);
    await seedJoined(page);
    const api = await mockApi(page, { leagues: [FRIDAY] });
    await page.goto(`/#/daily/world/${TODAY}/play`);
    const skip = page.getByRole('button', { name: 'Skip', exact: true });
    for (let i = 0; i < 5; i += 1) {
      await skip.waitFor({ timeout: 60_000 }); // a map question's comes with the globe
      await page.waitForTimeout(500);
      await beginAnswer(page);
      await skip.click();
      await expect(page.locator('.feedback')).toContainText('Skipped.');
      if (i === 0) {
        await page.reload();
        await expect(page.locator('.feedback')).toContainText('Skipped.');
      }
      await next(page);
    }
    await expect.poll(() => api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    const [post] = api.bodies('POST', `/api/daily/world/${TODAY}`) as Array<{ answers: Array<{ input: object; hintUsed: boolean }> }>;
    expect(post.answers.map((a) => [a.input, a.hintUsed])).toEqual([[{}, false], [{}, false], [{}, false], [{}, false], [{}, false]]);
  });

  /** A Daily already finished on this device: today's (which can still be sent), or an old one. */
  const finishedDaily = (day: string, extra: Record<string, unknown> = {}) => ({
    dailies: {
      [`world:${day}`]: {
        scope: 'world', day, number: 8,
        dimensions: ['outline', 'capital', 'area', 'population', 'location'], unitIds: ['CHE', 'THA', 'SVK', 'SRB', 'MAR'],
        scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: `${day}T00:00:01.000Z`, startId: 'S1',
        results: ['outline', 'capital', 'area', 'population', 'location'].map((dimension) => ({
          dimension, rawScore: 3000, finalScore: 3000, hintUsed: false, isCorrect: true, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'Close',
        })),
        answers: ['outline', 'capital', 'area', 'population', 'location'].map((dimension) => ({ dimension, input: { text: 'Paris' }, hintUsed: false, seconds: 5 })),
        ...extra,
      },
    },
  });
  const POSTED = { score: 15000, max: 25000, perQuestion: [3000, 3000, 3000, 3000, 3000], rank: 3, of: 40, beatPercent: 93 };

  test('a Daily posted before (409 already_posted): the first result is shown and kept', async ({ page }) => {
    await seedJoined(page, finishedDaily(TODAY));
    const api = await mockApi(page, { leagues: [FRIDAY, OFFICE], post: { already: { ...POSTED, score: 21000 } } });
    await page.goto(`/#/daily/world/${TODAY}`);
    // In more than one league: the place in the one with the most players.
    await expect(leagueRow(page)).toHaveText(new RegExp(`^Friday quiz\\s*${PLACE.source}`));
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    expect(await page.evaluate((day) => JSON.parse(localStorage.getItem('geofusion-v3')!).dailies[`world:${day}`].post.score, TODAY)).toBe(21000);
  });

  test('the result’s row opens the biggest league’s table: your row, your place today, and a switch between leagues', async ({ page, browserName }) => {
    await seedJoined(page, finishedDaily(TODAY));
    await mockApi(page, { leagues: [OFFICE, FRIDAY], post: POSTED }); // the smaller one joined first
    await page.goto(`/#/daily/world/${TODAY}`);
    const row = leagueRow(page);
    await expect(row).toContainText(PLACE);
    await shoot(page, 'daily-league-row');
    await row.click();
    const sheet = page.getByRole('dialog', { name: 'Today’s scores' });
    await expect(sheet.getByRole('heading', { name: 'Friday quiz' })).toBeVisible();
    await expect(sheet.locator('.league-place')).toHaveText(PLACE);
    await expect(sheet.locator('.league-card-note')).toHaveText('World today');
    // Everyone in it, with a medal for each answer; the tie's reason under the name of the row that came out above.
    await expect(sheet.locator('tbody th')).toHaveText([/^You\s*closer$/, 'Bold Otter 31', 'Quiet Lynx 58', 'Sunny Koala 14']);
    await expect(sheet.locator('tbody tr').first()).toHaveClass(/league-me/);
    // Its tint is on the cells: Safari draws none on a row.
    const tints = await sheet.locator('tbody tr').evaluateAll((rows) => rows.map((tr) => new Set([...tr.children].map((cell) => getComputedStyle(cell).backgroundColor)).size === 1 && getComputedStyle(tr.children[0]).backgroundColor));
    expect(tints[0]).toBeTruthy();
    expect(tints[1]).not.toBe(tints[0]);
    await expect(sheet.locator('tbody tr').nth(1).locator('.league-medals')).toHaveText('gold, gold, gold, silver, bronze');
    await expect(sheet.locator('tbody tr').nth(1).locator('.score-chip')).toHaveClass([/\bgreat\b/, /\bgreat\b/, /\bgreat\b/, /\bgood\b/, /\bclose\b/]);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league-result');
    for (const [width, height] of [[390, 664], [375, 548]]) {
      await page.setViewportSize({ width, height });
      await expect(sheet.locator('.league-place p')).toBeInViewport({ ratio: 1 });
      await expect(sheet.getByRole('heading', { name: 'Friday quiz' })).toBeInViewport({ ratio: 1 });
      await expect(sheet.locator('.league-me')).toBeInViewport({ ratio: 1 });
      await expect(sheet.getByRole('button', { name: 'Go to the league' })).toBeInViewport({ ratio: 1 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    }
    // The switch wears the site's own look, not a plain browser button's (its styles were once lost with Play's region
    // buttons): no box round the target, and the chosen league filled in ink.
    const looks = await sheet.getByRole('group', { name: 'Your leagues' }).getByRole('button').evaluateAll((buttons) =>
      buttons.map((el) => ({ border: getComputedStyle(el).borderTopWidth, tall: el.getBoundingClientRect().height >= 40, face: getComputedStyle(el.firstElementChild!).backgroundColor })),
    );
    expect(looks.map(({ border, tall }) => [border, tall])).toEqual([['0px', true], ['0px', true]]);
    expect(looks[0].face).not.toBe(looks[1].face);
    await sheet.getByRole('button', { name: 'Office' }).click();
    await expect(sheet.getByRole('heading', { name: 'Office' })).toBeVisible();
    await expect(sheet.locator('.league-place')).toHaveText('1st of 2 today. Level with Bold Otter 31 on 40, and closer.');
    await expect(sheet.locator('tbody tr')).toHaveCount(2);
    await expect(sheet.getByRole('button', { name: 'Office' })).toHaveAttribute('aria-pressed', 'true');
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    if (browserName !== 'webkit') await expect(row).toBeFocused(); // Safari doesn't focus a button on a click
    await row.click();
    await sheet.getByRole('button', { name: 'Go to the league' }).click();
    await expect(page).toHaveURL(/#\/league\/world\/[A-Z0-9]{6}$/);
  });

  test('a first Daily opens on question 1, the rule in a line over it; not on question 2 or the next Daily, and the ? has the rules', async ({ page }) => {
    await seedJoined(page, { settings: {} });
    const api = await mockApi(page, { leagues: [FRIDAY], newcomer: true });
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    // No window before it (WM, 23 Dec 2026): the question at once, and its start recorded.
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => api.count('POST', /\/start$/)).toBe(1);
    const rule = page.locator('.first-rule');
    await expect(rule).toHaveText('The same five questions for everyone, every day. You get one go.');
    // Never a word about scoring, as in every how to play.
    await expect(rule).not.toContainText(/5,000|points|score|\bmarks?\b|medal/i);
    const [line, question] = [(await rule.boundingBox())!, (await page.locator('.prompt').boundingBox())!];
    expect(line.y + line.height, 'over the question').toBeLessThanOrEqual(question.y);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'daily-first-question');
    const size = page.viewportSize()!;
    for (const [width, height] of [[390, 664], [375, 548]]) {
      await page.setViewportSize({ width, height });
      // On one screen with the question and its button, and "You get one go." in one piece. On a day whose first
      // question is a Location one, the app measures the map's height itself (surfaces/fitScreen.ts), a frame or two
      // after the window changes size: the page is given that long to settle. Read at once, it was 76 px too tall in
      // half the runs (26 Dec 2026). One that stays too tall still fails.
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), `${width} × ${height}`).toBeLessThanOrEqual(0);
      expect(await rule.locator('strong').evaluate((el) => el.getClientRects().length), `${width} × ${height}: one piece`).toBe(1);
    }
    await page.setViewportSize(size);
    // The rules are behind the ?, all of them on one screen.
    await page.getByRole('button', { name: 'How to play' }).click();
    const sheet = page.getByRole('dialog', { name: 'How to play' });
    await expect(sheet.locator('.how-kinds li')).toHaveText(['Outline', 'Location', 'Capital', 'Population', 'Area']);
    await expect(sheet.getByRole('button')).toHaveText(['Back to the game']);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'daily-question-help');
    for (const [width, height] of [[390, 664], [375, 548]]) {
      await page.setViewportSize({ width, height });
      // Nothing under the button or scrolled out of sight.
      expect(await sheet.locator('.glass-body').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
      // The medals a round gives (gold, silver, bronze, none), each a disc in its colour with the marks that win it, not
      // the share text's discs (WM, 15 Dec 2026).
      await expect(sheet.locator('.how-score p')).toHaveText('Each answer scores up to 10. A Daily is out of 50.');
      await expect(sheet.locator('.how-score li')).toHaveText(['Gold 8 to 10', 'Silver 5 to 7', 'Bronze 3 and 4', 'No medal 0 to 2']);
      await expect(sheet.locator('.how-score li .score-chip')).toHaveClass([/\bgreat\b/, /\bgood\b/, /\bclose\b/, /\bmiss\b/]);
      const [last, buttons] = await Promise.all([sheet.locator('.how-steps').boundingBox(), sheet.locator('.glass-foot').boundingBox()]);
      expect(last!.y + last!.height).toBeLessThanOrEqual(buttons!.y + 1);
      expect(buttons!.y + buttons!.height).toBeLessThanOrEqual(height + 1);
    }
    await page.setViewportSize(size);
    await sheet.getByRole('button', { name: 'Back to the game' }).click();
    await expect(sheet).toHaveCount(0);

    // The line stays as long as question 1 does: over a reload, and beside its answer.
    await page.reload();
    await expect(rule).toBeVisible();
    await answerByKeyboard(page);
    await expect(rule).toBeVisible();
    await next(page);
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 2 of 5');
    await expect(rule).toHaveCount(0);
    // Said once: another Daily starts without it.
    await page.goto('/#/daily/china/' + TODAY + '/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');
    await expect(rule).toHaveCount(0);
  });

  test('a first 中国 Daily on the smallest phone, in the dark: the rule, the question and its button on one screen, and the rules behind the ?', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await seedJoined(page, { settings: {} });
    await mockApi(page);
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto(`/#/daily/china/${TODAY}/play`);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.locator('.first-rule')).toHaveText('The same five questions for everyone, every day. You get one go.');
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    const button = (await page.locator('.answer-dock .button.primary').boundingBox())!;
    expect(button.y + button.height).toBeLessThanOrEqual(548);
    expect(await axeViolations(page)).toEqual([]);
    await page.getByRole('button', { name: 'How to play' }).click();
    const sheet = page.getByRole('dialog', { name: 'How to play' });
    await expect(sheet.locator('.how-kinds li')).toHaveCount(6);
    expect(await sheet.locator('.glass-body').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
    expect(await axeViolations(page)).toEqual([]);
  });

  test('the Daily with no league: nothing about leagues, and nothing sent (WM, 11 Dec 2026); one started from Results, today’s score goes to it by itself', async ({ page }) => {
    await seedJoined(page, finishedDaily(TODAY));
    const api = await mockApi(page);
    await page.goto(`/#/daily/world/${TODAY}`);
    await expect(page.locator('.share-text')).toBeVisible();
    await expect.poll(() => api.count('GET', '/api/leagues/me')).toBeGreaterThan(0); // are they in one by now?
    await expect(leagueRow(page)).toHaveCount(0);
    await expect(page.locator('main')).not.toContainText(/league/i);
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(0);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'daily-no-league');
    await page.goto('/#/results/world');
    await page.locator('.leagues-box').getByRole('button', { name: 'Start a league' }).click();
    await page.getByRole('textbox', { name: 'League name' }).fill('Office');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Your league is ready!' })).toBeVisible();
    await expect.poll(() => api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    await page.goto(`/#/daily/world/${TODAY}`);
    await expect(leagueRow(page)).toContainText('Office');
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
  });

  test('a score posted when the boards were public, and an old Daily: nothing about ranks', async ({ page }) => {
    await seedJoined(page, { dailies: { ...finishedDaily(TODAY, { post: POSTED }).dailies, ...finishedDaily('2026-12-01', { post: POSTED }).dailies } });
    await mockApi(page);
    await page.goto(`/#/daily/world/${TODAY}`);
    await expect(page.locator('.share-text')).toBeVisible();
    // The rank it was given, 3, on its own ("#3"), not the Daily's own number: from 30 Dec 2026 to 8 Jan 2027 that is
    // "#30" to "#39", which a looser /#3/ took for the rank.
    await expect(page.locator('main')).not.toContainText(/You beat|#3\b/);
    await page.goto('/#/daily/world/2026-12-01');
    await expect(page.locator('.share-text')).toBeVisible();
    await expect(leagueRow(page)).toHaveCount(0); // too old to send: nothing to say
    await expect(page.locator('main')).not.toContainText(/You beat|#3\b/);
  });

  test('no connection: a member’s result says the score isn’t sent yet, and it goes when they’re back online', async ({ page }) => {
    // Known to be in a league from the last time EarthQuiz could ask.
    await seedJoined(page, { ...finishedDaily(TODAY), beta: { ...NAMED, inLeague: true } });
    const options: MockOptions = { leagues: [FRIDAY], leaguesOffline: true };
    const api = await mockApi(page, options);
    await page.goto(`/#/daily/world/${TODAY}`);
    const row = leagueRow(page);
    await expect(row).toHaveText(/^Your leagues\s*Not sent yet: no connection\. EarthQuiz will send it when you’re back online\.$/);
    await expect(row.getByRole('button')).toHaveCount(0); // nothing for them to do
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'daily-league-waiting');
    // Still to go after a reload, and gone as soon as there is a connection.
    await page.reload();
    await expect(row).toContainText('Not sent yet: no connection.');
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(0);
    options.leaguesOffline = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect.poll(() => api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    await expect(row).toContainText(PLACE);
  });

  test('no connection, and never known to be in a league: the result says nothing about leagues', async ({ page }) => {
    await seedJoined(page, finishedDaily(TODAY));
    const api = await mockApi(page, { leagues: [FRIDAY], leaguesOffline: true });
    await page.goto(`/#/daily/world/${TODAY}`);
    await expect(page.locator('.share-text')).toBeVisible();
    await expect.poll(() => api.count('GET', '/api/leagues/me')).toBeGreaterThan(0);
    await page.waitForTimeout(500);
    await expect(leagueRow(page)).toHaveCount(0);
  });

  test('the Daily’s result fits 375×548 and 390×664 in every case, all its buttons above the tab bar', async ({ page }) => {
    await page.addInitScript(() => {
      if (!('share' in navigator)) Object.defineProperty(navigator, 'share', { value: async () => undefined });
    });
    const long = { code: 'L0NG42', name: 'The Thursday Night Map Society', members: 3 }; // 30 characters, the longest
    const options: MockOptions = {};
    // An earlier Daily, begun in time and finished after it had closed (an hour after midnight UTC).
    await seedJoined(page, { dailies: { ...finishedDaily(TODAY).dailies, ...finishedDaily(shiftDay(TODAY, -2), { completedAt: `${TODAY}T02:00:00.000Z` }).dailies } });
    for (const [what, leagues, day, says] of [
      ['no league', [], TODAY, null],
      ['sent', [long], TODAY, PLACE],
      ['not sent yet', [long], TODAY, 'Not sent yet: no connection.'],
      ['not taken', [long], TODAY, 'Something went wrong on EarthQuiz’s side. Try again later.'],
      ['too late', [long], shiftDay(TODAY, -2), 'Not sent: this Daily closed at 1 am UTC.'],
    ] as const) {
      await page.context().unrouteAll({ behavior: 'ignoreErrors' });
      options.leagues = [...leagues];
      options.leaguesOffline = what === 'not sent yet';
      options.postFails = what === 'not taken';
      await mockApi(page, options);
      await page.goto('/#/');
      await page.evaluate(([key, inLeague]) => {
        const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
        delete store.dailies[key].post;
        delete store.dailies[key].unsent;
        store.beta.inLeague = inLeague;
        localStorage.setItem('geofusion-v3', JSON.stringify(store));
      }, [`world:${day}`, leagues.length > 0] as const);
      // A fresh load, not a reload: Safari sometimes cuts a reload short after a change of address.
      await page.goto('about:blank');
      await page.goto(`/#/daily/world/${day}`);
      if (says) await expect(leagueRow(page)).toContainText(says);
      // With no league, nothing about leagues: the result and its Share button alone.
      if (!says) await expect(page.locator('.share-text')).toBeVisible();
      for (const [width, height] of [[375, 548], [390, 664]] as const) {
        const at = `${what} at ${width}×${height}`;
        await page.setViewportSize({ width, height });
        await page.waitForTimeout(300);
        const hidden = await page.evaluate(() => {
          const bar = document.querySelector('.tab-bar')!.getBoundingClientRect().top;
          return [...document.querySelectorAll('.round-summary .quiz-card > .actions-row .button, .league-sent, .league-sent *')]
            .filter((el) => {
              const r = el.getBoundingClientRect();
              return r.top < 0 || r.left < 0 || r.right > document.documentElement.clientWidth + 1 || r.bottom > bar + 1;
            })
            .map((el) => el.textContent);
        });
        const shotDir = process.env.SUMMARY_SHOTS;
        if (shotDir) await page.screenshot({ path: `${shotDir}/${test.info().project.name}-${what.replace(/\W+/g, '-')}-${width}x${height}.png` });
        expect(hidden, at).toEqual([]);
        expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), `${at}: scrolls`).toBeLessThanOrEqual(0);
      }
    }
  });

  test('Leagues: from Results, with no public boards (create, join by code, open, leave)', async ({ page, context, browserName }) => {
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/results/world');
    // A section of their own at the top of Results, above the Daily and Level (WM, 9 Dec 2026).
    await expect(page.getByRole('heading', { level: 2, name: 'Level' })).toBeVisible();
    const order = await page.evaluate(() => [...document.querySelectorAll('main h2')].map((h) => h.textContent));
    expect(order).toEqual(['Leagues', 'World · Daily', 'Level', 'World · skills', 'World · stamps', 'World · recent rounds']);
    await expect(page.locator('main')).not.toContainText(/leaderboard/i);
    // The leagues' card (WM, 11 Dec 2026): Start and Join, and how they work behind the ? in its corner. No
    // league yet, so no way to a list of them.
    const leaguesCard = page.locator('.leagues-box');
    await expect(leaguesCard.getByRole('heading', { level: 2 })).toHaveText('Leagues');
    await expect(leaguesCard.getByRole('button')).toHaveText(['?', 'Start a league', 'Join a league']);
    await expect(leaguesCard.getByRole('link')).toHaveCount(0);
    const help = leaguesCard.getByRole('button', { name: 'How leagues work' });
    const [card, mark] = await Promise.all([leaguesCard.boundingBox(), help.boundingBox()]);
    expect(mark!.x + mark!.width).toBeGreaterThan(card!.x + card!.width - 16); // top right
    expect(mark!.y).toBeLessThan(card!.y + 16);
    await help.click();
    // A see-through window: the page behind still shows; Close or a click anywhere else puts it away.
    const how = page.getByRole('dialog', { name: 'How leagues work' });
    await expect(how.locator('.league-steps li')).toHaveCount(3);
    await expect(how.locator('.league-table tbody tr')).toHaveCount(2);
    await expect(how).toContainText('Only people in your leagues can see your player name, your score for each of the Daily’s five answers, and your time when it’s a perfect day or settles a tie.');
    await expect(how).toContainText('This week counts your best six days, Monday to Sunday. World and 中国 each have a table.');
    await expect(how.getByRole('button')).toHaveText(['Close']);
    // No bigger than the welcome (WM, 11 Dec 2026), which is 499 px tall at this size, and nothing to scroll.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 664 });
    const window = (await how.locator('.join-card').boundingBox())!;
    expect(window.height).toBeLessThan(499);
    expect(await how.locator('.glass-body').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0);
    await page.setViewportSize(size);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'leagues-how');
    await page.mouse.click(4, 4);
    await expect(how).toHaveCount(0);
    if (browserName !== 'webkit') await expect(help).toBeFocused(); // Safari doesn't focus a button on a click
    await help.click();
    await how.getByRole('button', { name: 'Close' }).click();
    await expect(how).toHaveCount(0);
    // The Leagues page has gone (WM, 11 Dec 2026): an old link to it opens Results, under Results' address.
    await page.goto('/#/boards/world');
    await expect(page).toHaveURL(/#\/results\/world$/);
    await expect(page.locator('.site-title')).toHaveText('Results');
    await expect(page.locator('.tab-bar a[aria-current="page"]')).toHaveText('Results');
    await expect(page.locator('.leagues-box')).toBeVisible();
    // 中国 from the top bar's switch.
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
    await expect(page).toHaveURL(/#\/results\/china$/);
    await expect(page.locator('.leagues-box')).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // The name and code boxes: nearly full width, 16 px text, ink on the box in light and dark.
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const [title, label] of [['Start a league', 'League name'], ['Join a league', 'Code']]) {
        await page.getByRole('button', { name: title }).click();
        const form = page.getByRole('dialog', { name: title });
        const box = form.getByRole('textbox', { name: label });
        await expect(box).toBeFocused();
        const look = await box.evaluate((el) => {
          const style = getComputedStyle(el);
          return { share: el.getBoundingClientRect().width / el.closest('dialog')!.getBoundingClientRect().width, size: parseFloat(style.fontSize), color: style.color, background: style.backgroundColor };
        });
        expect(look.share, `${scheme} width`).toBeGreaterThan(0.6);
        expect(look.size).toBeGreaterThanOrEqual(16);
        expect(look.color).not.toBe(look.background);
        expect(await axeViolations(page)).toEqual([]);
        await form.getByRole('button', { name: 'Close' }).click();
        await expect(form).toHaveCount(0);
      }
    }
    await page.emulateMedia({ colorScheme: 'light' });
    await page.getByRole('button', { name: 'Start a league' }).click();
    await page.getByRole('textbox', { name: 'League name' }).fill('Office');
    // What starting one agrees to, said before it's done (WM, 22 Dec 2026).
    await expect(page.getByRole('dialog', { name: 'Start a league' })).toContainText(AGREES);
    await shoot(page, 'league-start');
    await page.getByRole('button', { name: 'Start', exact: true }).click();
    // Its welcome: congratulations, and friends to invite. Nothing else on the page.
    await expect(page).toHaveURL(/#\/league\/china\/K7QX2M\/welcome$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Your league is ready!' })).toBeVisible();
    await expect(page.locator('main')).toContainText('You’ve started Office. Now invite your friends.');
    await expect(page.locator('.league-code')).toContainText('K7QX2M');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.inLeague)).toBe(true); // for a Daily finished with no connection
    await expect(page.locator('.tab-bar')).toBeHidden();
    await expect(page.locator('.button.primary:visible')).toHaveCount(1);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league-new');
    if (browserName === 'chromium') {
      await page.getByRole('button', { name: 'Copy code' }).click();
      await expect(page.getByText('Code copied.')).toBeVisible();
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('K7QX2M');
    }
    await page.getByRole('button', { name: 'Go to the league' }).click();
    await expect(page).toHaveURL(/#\/league\/china\/K7QX2M$/);
    await expect(page.locator('.tab-bar a[aria-current="page"]')).toHaveText('Results');
    // Nobody has played the 中国 Daily: everyone is listed all the same, with the way to play it.
    await expect(page.getByRole('table', { name: 'Office: 中国 today' }).locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('.league-scores .eyebrow')).toHaveText(/^Daily #\d+ · 中国 · nobody yet$/);
    await expect(page.getByRole('button', { name: 'Play today’s Daily' })).toBeVisible();
    // The way back: Results, where the card now lists it.
    // Titled Leagues (WM, 12 Dec 2026); the arrow goes back to Results, as its label says.
    await expect(page.locator('.site-back')).toHaveText('Leagues');
    await expect(page.locator('.site-back')).toHaveAccessibleName('Leagues, back to Results');
    await page.getByRole('button', { name: 'Back to Results' }).click();
    await expect(page).toHaveURL(/#\/results\/china$/);
    await expect(page.locator('.leagues-box').getByRole('link', { name: /Office/ })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'leagues-list');
    // A wrong code says so; the right one opens the league.
    await page.getByRole('button', { name: 'Join a league' }).click();
    const codeBox = page.getByRole('textbox', { name: 'Code' });
    await expect(page.getByRole('dialog', { name: 'Join a league' })).toContainText(AGREES);
    await codeBox.fill('nope12');
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('No league has that code.');
    await codeBox.fill('frnd-42');
    await expect(codeBox).toHaveValue('FRND42');
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    // Joined: congratulations, everyone's scores, and one thing to do next.
    await expect(page).toHaveURL(/#\/league\/china\/FRND42\/welcome$/);
    await expect(page.getByRole('heading', { level: 2, name: 'You’re in!' })).toBeVisible();
    await page.getByRole('button', { name: 'Go to the league' }).click();
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: 'World' }).click();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42$/);
    // Today's Daily first: everyone in it, best first, whether they've played or not (board S4; WM, 23 Dec 2026).
    const today = page.getByRole('table', { name: 'Friday quiz: World today' });
    await expect(page.locator('.league-scores .eyebrow')).toHaveText(/^Daily #\d+ · World · 3 played$/);
    await expect(today.getByRole('columnheader')).toHaveText([/Place$/, 'Player', 'Medals', 'Points', 'What settled it']);
    await expect(today.locator('tbody th')).toHaveText([/^You/, /^Bold Otter 31/, /^Quiet Lynx 58/, /^Sunny Koala 14/]);
    await expect(today.locator('tbody tr').nth(0).locator('td')).toHaveText(['1', 'gold, gold, gold, gold, gold', '40', 'closer']);
    await expect(today.locator('tbody tr').nth(1).locator('td')).toHaveText(['2', 'gold, gold, gold, silver, bronze', '40', '']);
    await expect(today.locator('tbody tr').nth(2).locator('td')).toHaveText(['3', 'gold, silver, bronze, no medal, no medal', '20', '']);
    await expect(today.locator('tbody tr').nth(3).locator('td')).toHaveText(['no place yet', /none yet/, /none yet/, '']);
    const rules = page.locator('.league-rules');
    await expect(rules).toContainText('Level on points: the closer answers rank higher.');
    await expect(rules).toContainText('A perfect day shows its time. Of two, the quicker ranks higher.');
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league');
    // The week: a column for each day, the best six added up; the seventh is struck through and not in the total.
    await page.getByRole('group', { name: 'Which scores' }).getByRole('button', { name: 'This week' }).click();
    const week = page.getByRole('table', { name: 'Friday quiz: World this week' });
    await expect(page.locator('.league-scores .eyebrow')).toHaveText(/^World · (last day|\d days left) this week$/);
    await expect(week.locator('tbody th')).toHaveText(['Quiet Lynx 58', 'Bold Otter 31', 'You', 'Sunny Koala 14']);
    await expect(week.locator('tbody tr').nth(0).locator('td')).toHaveText(['1', '36', '20, not counted', '38', '41', '35', '32', '32', '214']);
    await expect(week.locator('s')).toHaveText(['20']);
    await expect(rules).toContainText('This week: each player’s best six days count, for points and time.');
    await expect(rules).not.toContainText('A perfect day'); // that line is about today's time
    for (const [width, height] of [[390, 664], [375, 548], [320, 568]]) {
      await page.setViewportSize({ width, height });
      const table = await week.evaluate((el) => ({ over: document.documentElement.scrollWidth - innerWidth, cut: [...el.querySelectorAll('td, thead th')].filter((cell) => cell.scrollWidth > cell.clientWidth + 1 && !cell.querySelector('.sr-only')).length }));
      expect(table, `${width} × ${height}`).toEqual({ over: 0, cut: 0 });
    }
    await page.setViewportSize(size);
    await expect(page.getByRole('button', { name: 'Play today’s Daily' })).toHaveCount(0); // played already
    // Scores first, then inviting more friends.
    expect(await page.locator('main h2').allTextContents()).toEqual(['Friday quiz', 'Invite friends']);
    await expect(page.locator('main .text-button')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league-week');
    await page.getByRole('button', { name: 'Leave this league' }).click();
    await page.getByRole('alertdialog', { name: 'Leave this league?' }).getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(page).toHaveURL(/#\/results\/world$/);
    expect(api.count('DELETE', '/api/league/FRND42/me')).toBe(1);
    expect(api.calls.filter((c) => c.path.startsWith('/api/board'))).toEqual([]);
  });

  test('a league: players level for the week go by their total time, and share the place as 1= if that is level too', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page, { leagues: [FRIDAY] });
    const day = (playerId: string, marks: number, exact: number, seconds?: number) => ({ playerId, marks, exact, days: [marks, null, null, null, null, null, null], dropped: null, ...(seconds === undefined ? {} : { seconds }) });
    // World: two perfect Mondays, the quicker first. 中国: the same time too, in the order sent, which isn't A to Z.
    const two = (stork: number) => [day('8', 50, 25_000, 22), day('7', 50, 25_000, stork), day('42', 44, 22_300)];
    await page.route('**/api/league/FRND42', (route) =>
      route.fulfill({
        json: {
          ...FRIDAY,
          players: [{ playerId: '42', name: 'Amber Heron 27' }, { playerId: '7', name: 'Clever Stork 18' }, { playerId: '8', name: 'Mighty Hedgehog' }, { playerId: '9', name: 'Sunny Koala 14' }],
          day: TODAY,
          today: { world: [], china: [] },
          week: { world: two(42).reverse(), china: two(22) },
        },
      }),
    );
    await page.goto('/#/league/world/FRND42');
    await page.getByRole('group', { name: 'Which scores' }).getByRole('button', { name: 'This week' }).click();
    const settled = page.getByRole('table', { name: 'Friday quiz: World this week' });
    await expect(settled.locator('tbody th')).toHaveText([/^Mighty Hedgehog.*total time 0:22$/, /^Clever Stork 18.*total time 0:42$/, 'You', 'Sunny Koala 14']);
    await expect(settled.locator('tbody td:first-child')).toHaveText(['1', '2', '3', 'no place yet']);
    await shoot(page, 'league-week-time');
    await page.goto('/#/league/china/FRND42');
    await page.getByRole('group', { name: 'Which scores' }).getByRole('button', { name: 'This week' }).click();
    const week = page.getByRole('table', { name: 'Friday quiz: 中国 this week' });
    await expect(week.locator('tbody th')).toHaveText([/^Mighty Hedgehog/, /^Clever Stork 18/, 'You', 'Sunny Koala 14']);
    await expect(week.locator('tbody td:first-child')).toHaveText(['1=joint 1st', '1=joint 1st', '3', 'no place yet']);
    await expect(page.locator('.league-rules')).toContainText('Still level: the quicker total time ranks higher. The same time shares the place, shown as 1=.');
    for (const [width, height] of [[390, 664], [320, 568]]) {
      await page.setViewportSize({ width, height });
      const place = await week.locator('tbody td:first-child [aria-hidden]').first().evaluate((el) => ({ over: document.documentElement.scrollWidth - innerWidth, lines: el.getClientRects().length, inside: el.getBoundingClientRect().right <= el.parentElement!.getBoundingClientRect().right }));
      expect(place, `${width} × ${height}`).toEqual({ over: 0, lines: 1, inside: true });
    }
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league-shared-place');
  });

  test('a league: an invitation says where to enter the code; a finished Daily is in it without being asked', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: { text: string }) => void ((window as unknown as { shared: string }).shared = data.text) });
    });
    await seedJoined(page, {
      dailies: Object.fromEntries(Object.entries(finishedDaily(TODAY).dailies).map(([, daily]) => [`china:${TODAY}`, { ...daily, scope: 'china', unitIds: ['CN-GD', 'CN-SC', 'CN-YN', 'CN-HN', 'CN-HB'] }])),
    });
    const api = await mockApi(page, { leagues: [{ code: 'L0NG42', name: 'The Thursday Night Map Society', members: 50 }, FRIDAY] });
    // The longest name there can be: cut short in the list, so it stays inside its card on the smallest phone.
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/results/china');
    await expect(page.getByRole('link', { name: /Thursday Night/ })).toBeVisible();
    const [card, list] = await Promise.all(['section:has(.league-list)', '.league-list'].map((selector) => page.locator(selector).boundingBox()));
    expect(list!.x + list!.width).toBeLessThan(card!.x + card!.width - 8);
    await page.goto('/#/league/china/FRND42');
    await page.getByRole('button', { name: 'Share…' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: string }).shared)).toBe(
      'Join my EarthQuiz league “Friday quiz” (code FRND42):\nhttp://localhost:4173/#/join/FRND42',
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'How leagues work' }).click();
    await expect(page.getByRole('dialog', { name: 'How leagues work' })).toBeVisible();
    await page.keyboard.press('Escape');
    // Recorded: that a league was looked at, and Share pressed. Never which league, or who it went to.
    await expect.poll(() => api.stored.filter((e) => e.kind === 'press').map((e) => [e.what, JSON.stringify(e).includes('FRND42')])).toEqual([['league', false], ['invite', false]]);
    // Finished before this visit: sent when EarthQuiz opened, once, and nothing here asks for it.
    expect(api.count('POST', `/api/daily/china/${TODAY}`)).toBe(1);
    await expect(page.getByRole('button', { name: /^(Post|Play|Finish)/ })).toHaveCount(0);
  });

  test('a league: Share where the browser can’t share shows the message, to copy or email', async ({ page }) => {
    await page.addInitScript(() => {
      delete (Navigator.prototype as unknown as { share?: unknown }).share;
      Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async (text: string) => void ((window as unknown as { copied: string }).copied = text) } });
    });
    await seedJoined(page);
    await mockApi(page, { leagues: [FRIDAY] });
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/league/world/FRND42');
    const button = page.getByRole('button', { name: 'Share…' });
    await expect(button).toHaveClass(/\bprimary\b/);
    await shoot(page, 'league-invite', () => button.evaluate((el) => el.scrollIntoView({ block: 'center' })));
    await button.click();
    const sheet = page.getByRole('dialog', { name: 'Invite friends' });
    const message = 'Join my EarthQuiz league “Friday quiz” (code FRND42):\nhttp://localhost:4173/#/join/FRND42';
    await expect(sheet.getByText(message)).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league-invite-message');
    await expect(sheet.getByRole('link', { name: 'Email…' })).toHaveAttribute('href', `mailto:?subject=Join%20my%20EarthQuiz%20league&body=${encodeURIComponent(message)}`);
    await sheet.getByRole('button', { name: 'Copy message' }).click();
    await expect(sheet.getByRole('status')).toHaveText('Message copied.');
    expect(await page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe(message);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
    await page.getByRole('button', { name: 'Copy link' }).click();
    await expect(page.locator('.league-status')).toHaveText('Link copied.');
    expect(await page.evaluate(() => (window as unknown as { copied?: string }).copied)).toBe('http://localhost:4173/#/join/FRND42');
  });

  test('an invite link: the league’s name and Join; Back doesn’t return to it; a member goes straight in', async ({ page }) => {
    await seedJoined(page);
    const api = await mockApi(page);
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/passport/world');
    await expect(page.getByRole('heading', { level: 1, name: 'World Passport' })).toBeAttached(); // started, so it hears the address change
    await page.goto('/#/join/FRND42');
    await expect(page.getByRole('heading', { level: 2, name: 'Friday quiz' })).toBeVisible();
    await expect(page.locator('.site-title')).toHaveText('Invitation');
    await expect(page.locator('.tab-bar')).toBeHidden(); // nothing else to press
    const join = page.getByRole('button', { name: 'Join the league' });
    const notNow = page.getByRole('button', { name: 'Not now' });
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league-invited');
    // Both answers in sight on the smallest phone.
    await expect(join).toBeInViewport({ ratio: 1 });
    await expect(notNow).toBeInViewport({ ratio: 1 });
    await expect(page.locator('main')).toContainText(AGREES);
    expect(api.count('POST', '/api/league/join')).toBe(0); // never by itself
    await join.click();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42\/welcome$/);
    expect(api.bodies('POST', '/api/league/join')).toEqual([{ code: 'FRND42' }]);
    await page.goBack();
    await expect(page).toHaveURL(/#\/passport\/world$/);
    // Opened again by a member: the league itself.
    await page.goto('/#/join/FRND42');
    await expect(page).toHaveURL(/#\/league\/world\/FRND42$/);
    expect(api.count('POST', '/api/league/join')).toBe(1);
    // One that no longer works.
    await page.goto('/#/join/G0NE42');
    await expect(page.getByText('This invitation doesn’t work any more.')).toBeVisible();
    await page.locator('main').getByRole('button', { name: 'Back to Results' }).click();
    await expect(page).toHaveURL(/#\/results\/world$/);
  });

  test('an invite link opened by someone new: the invitation, a name, and straight into the league', async ({ page }) => {
    const api = await mockApi(page, { newcomer: true });
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/join/FRND42');
    // 1. The invitation, in place of the general welcome, with nothing showing behind it.
    const invitation = page.getByRole('dialog', { name: 'Friday quiz' });
    await expect(invitation).toContainText('You’re invited to join');
    await expect(invitation).toContainText('4 players');
    await expect(invitation.getByRole('link')).toHaveText(['Data policy']);
    const overlay = await page.locator('.join-overlay').evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(document.body).backgroundColor]);
    expect(overlay[0]).not.toMatch(/rgba|\//); // not see-through
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'invite-new-1');
    // Only the league was asked for: no key, nothing about them.
    for (const call of api.calls) expect(call).toEqual({ method: 'GET', path: '/api/league/FRND42/invite', auth: null, body: null });
    expect(api.calls.length).toBeGreaterThan(0);
    expect([...api.visits].sort()).toEqual(['invite', 'shown']); // two daily totals
    await invitation.getByRole('button', { name: 'Accept' }).click();
    // 2. A name, and no more than that.
    const step = nameStep(page);
    await expect(step).toContainText(AGREES);
    await expect(step.locator('a, .text-button')).toHaveCount(0);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'invite-new-2');
    expect(api.calls.every((c) => c.path.endsWith('/invite'))).toBe(true);
    await step.getByRole('button', { name: 'Join the league' }).click();
    // 3. In: not asked again.
    await expect(page).toHaveURL(/#\/league\/world\/FRND42\/welcome$/);
    expect(api.count('POST', '/api/league/join')).toBe(1);
    await expect(page.getByRole('heading', { level: 2, name: 'You’re in!' })).toBeVisible();
    await expect(page.locator('main')).toContainText(/Congratulations, .+\. You’re now a member of Friday quiz\./);
    await expect(page.getByRole('table', { name: 'Friday quiz: scores' }).locator('tbody tr')).toHaveCount(4);
    await expect(page.locator('.tab-bar')).toBeHidden();
    const play = page.getByRole('button', { name: 'Play today’s Daily' });
    const league = page.getByRole('button', { name: 'Go to the league' });
    await expect(play).toHaveClass(/\bprimary\b/);
    await expect(page.locator('.button.primary:visible')).toHaveCount(1);
    await expect(play).toBeInViewport({ ratio: 1 });
    await expect(league).toBeInViewport({ ratio: 1 });
    await expectMainOnRight(play, league);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'invite-new-3', () => page.waitForTimeout(2500)); // the confetti has landed
    // Their first Daily, at its first question; Back comes to the league, not to the welcome again.
    await play.click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.locator('.first-rule')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42$/);
  });

  test('an invite link that no longer works, opened by someone new: the general welcome', async ({ page }) => {
    await mockApi(page);
    await page.goto('/#/join/G0NE42');
    await expect(prompt(page)).toBeVisible();
    await joinFromPrompt(page);
    await expect(page.getByText('This invitation doesn’t work any more.')).toBeVisible();
  });

  test('an invite link, but the league is full: in EarthQuiz all the same, and told why', async ({ page }) => {
    await mockApi(page);
    await page.context().route('**/api/league/join', (route) =>
      route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ error: 'bad_request', message: 'That league is full.' }) }),
    );
    await page.goto('/#/join/FRND42');
    await page.getByRole('button', { name: 'Accept' }).click();
    await page.getByRole('button', { name: 'Join the league' }).click();
    await expect(page.getByRole('alert')).toHaveText('That league is full.');
    await page.waitForTimeout(500); // at human speed: taps just after joining are ignored (Root.tsx)
    await page.getByRole('button', { name: 'Not now' }).click();
    await expect(page).toHaveURL(/#\/results\/world$/);
    await expect(page.locator('.tab-bar')).toBeVisible();
  });

  test('the first league: its window asks for a player name as well, once, and Settings then has it (WM, 20 Dec 2026)', async ({ page }) => {
    await seedJoined(page, { beta: UNNAMED });
    const api = await mockApi(page, { name: '' });
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/results/world');
    await page.getByRole('button', { name: 'Start a league' }).click();
    const sheet = page.getByRole('dialog', { name: 'Start a league' });
    // A made-up name is already in the box, to keep, swap or type over.
    const box = sheet.getByRole('textbox', { name: 'Player name' });
    await expect(box).toHaveValue(/^[A-Z][a-z]+ [A-Z][a-z]+ [1-9]\d$/);
    await expect(sheet).toContainText('Your leagues will see it. Keep this one or type another.');
    await expect(sheet.locator('a, .text-button')).toHaveCount(0); // proper buttons, no text links (WM, 11 Dec 2026)
    const first = await box.inputValue();
    await sheet.getByRole('button', { name: 'Suggest another' }).click();
    await expect(box).not.toHaveValue(first);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league-first-name');
    // The server's rules for a name are shown when it says no, and no league is made.
    await sheet.getByRole('textbox', { name: 'League name' }).fill('Map Club');
    await box.fill('Rude Name');
    await sheet.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(sheet.getByRole('alert')).toHaveText('That name can’t be used. Try another.');
    expect(api.count('POST', '/api/league')).toBe(0);
    await box.fill('Mei');
    await sheet.getByRole('button', { name: 'Start', exact: true }).click();
    await expect(page).toHaveURL(/#\/league\/world\/K7QX2M\/welcome$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Your league is ready!' })).toBeVisible();
    await expect(page.locator('main')).toContainText('Congratulations, Mei.');
    expect(api.bodies('PATCH', '/api/player')).toEqual([{ name: 'Rude Name', nameKind: 'own' }, { name: 'Mei', nameKind: 'own' }]);
    expect(api.bodies('POST', '/api/league')).toEqual([{ name: 'Map Club' }]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.name)).toBe('Mei');
    // Not asked again: the next league's window has its code and nothing else.
    await page.goto('/#/results/world');
    await page.getByRole('button', { name: 'Join a league' }).click();
    const joining = page.getByRole('dialog', { name: 'Join a league' });
    await expect(joining.getByRole('textbox')).toHaveCount(1);
    await joining.getByRole('textbox', { name: 'Code' }).fill('FRND42');
    await joining.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42\/welcome$/);
    await expect(page.getByRole('heading', { level: 2, name: 'You’re in!' })).toBeVisible();
    expect(api.count('PATCH', '/api/player')).toBe(2);
    // And Settings shows the name, on the row that opens its window.
    await page.goto('/#/settings/world');
    await expect(page.locator('.setting').filter({ hasText: 'Player name' })).toContainText('Mei');
    await expect(page.getByRole('button', { name: 'Player name' })).toBeVisible();
  });

  test('joining a first league, by its code or its invitation: the name is asked for first (WM, 20 Dec 2026)', async ({ page }) => {
    await seedJoined(page, { beta: UNNAMED });
    const api = await mockApi(page, { name: '' });
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/results/world');
    await page.getByRole('button', { name: 'Join a league' }).click();
    const sheet = page.getByRole('dialog', { name: 'Join a league' });
    await expect(sheet.getByRole('textbox', { name: 'Player name' })).toHaveValue(/^[A-Z][a-z]+ [A-Z][a-z]+ [1-9]\d$/);
    expect(await axeViolations(page)).toEqual([]);
    await page.keyboard.press('Escape');
    expect(api.count('PATCH', '/api/player')).toBe(0); // looking at the window names nobody
    // The invitation is as it was; Join the league asks for the name in a window of its own.
    await page.goto('/#/join/FRND42');
    await expect(page.getByRole('heading', { level: 2, name: 'Friday quiz' })).toBeVisible();
    await expect(page.locator('main').getByRole('textbox')).toHaveCount(0);
    await page.getByRole('button', { name: 'Join the league' }).click();
    const step = nameStep(page);
    const box = step.getByRole('textbox', { name: 'Player name' });
    const chosen = await box.inputValue();
    expect(chosen).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ [1-9]\d$/);
    await expect(step).toContainText('Your leagues will see it. Keep this one or type another.');
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'invite-first-name');
    expect(api.count('POST', '/api/league/join')).toBe(0);
    await step.getByRole('button', { name: 'Join the league' }).click();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42\/welcome$/);
    await expect(page.getByRole('heading', { level: 2, name: 'You’re in!' })).toBeVisible();
    expect(api.bodies('PATCH', '/api/player')).toEqual([{ name: chosen, nameKind: 'madeup' }]);
    expect(api.bodies('POST', '/api/league/join')).toEqual([{ code: 'FRND42' }]);
  });

  test('the way to the leagues is the card at the top of Results: not Home (WM, 11 Dec 2026)', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page, { leagues: [FRIDAY, OFFICE] });
    await page.goto('/#/');
    await expect(page.locator('.hero, main').first()).toBeVisible();
    await expect(page.getByRole('link', { name: /Leagues/ })).toHaveCount(0);
    await page.locator('.tab-bar').getByRole('link', { name: 'Results' }).click();
    // Their leagues in the card itself (WM, 11 Dec 2026: no Leagues page), each the way into its own.
    const card = page.locator('.leagues-box');
    await expect(card.getByRole('list', { name: 'Your leagues' }).getByRole('link')).toHaveText([/^Friday quiz/, /^Office/]);
    await expect(card.getByRole('button')).toHaveText(['?', 'Start a league', 'Join a league']);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'awards-leagues');
    await card.getByRole('link', { name: /^Friday quiz/ }).click();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42$/);
  });

  test('Results opened at Level has it in view, below the leagues’ card, however slowly that loads (WM, 11 Dec 2026)', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page, { leagues: [FRIDAY, OFFICE] });
    // A short phone: with nothing played yet, the parts under Level are short, and on a tall one the page ends before
    // Level reaches the row of buttons (the Daily's part, with its calendar, is above Level since 27 Dec 2026).
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/results/world/level');
    await expect(page.locator('.leagues-box .league-list')).toBeVisible();
    const level = page.getByRole('heading', { name: 'Level', level: 2 });
    await expect(level).toBeFocused();
    // Still in view once the leagues' card has loaded above it: right under the top bar and the row of buttons, which stay.
    await page.waitForTimeout(500);
    const under = async (): Promise<number> => {
      const row = (await page.getByRole('navigation', { name: 'Parts of this page' }).boundingBox())!;
      return (await level.boundingBox())!.y - (row.y + row.height);
    };
    const before = await under();
    expect(before).toBeGreaterThanOrEqual(0);
    expect(before).toBeLessThan(40);
    // A slow leagues' card, loading after the page has scrolled: Level stays where it was put.
    await page.context().route('**/api/leagues/me', async (route) => {
      await new Promise((done) => setTimeout(done, 800));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ leagues: [FRIDAY, OFFICE] }) });
    });
    await page.reload(); // going to the address it is already at would load nothing
    await expect(level).toBeFocused();
    await expect(page.locator('.leagues-box .league-list')).toHaveCount(0);
    await expect(page.locator('.leagues-box .league-list')).toBeVisible();
    await page.waitForTimeout(300);
    const after = await under();
    expect(after).toBeGreaterThanOrEqual(0);
    expect(after).toBeLessThan(40);
  });

  test('in ten leagues: all of them in Results’ card, and none cut off', async ({ page }) => {
    const names = ['Friday quiz', 'Office', 'The Thursday Night Map Society', 'Family', 'Book club', 'Uni friends', 'Running club', 'Neighbours', 'Geography nerds', 'Mum & Dad'];
    const leagues = names.map((name, n) => ({ code: `LG${String(n).padStart(2, '0')}AB`, name, members: [4, 2, 50, 6, 9, 12, 25, 3, 40, 2][n] }));
    await seedJoined(page);
    await mockApi(page, { leagues });
    await page.goto('/#/results/world');
    const card = page.locator('.leagues-box');
    await expect(card.getByRole('list', { name: 'Your leagues' }).getByRole('listitem')).toHaveCount(10);
    const box = (await card.boundingBox())!;
    for (const row of await card.locator('.league-list a').all()) {
      const r = (await row.boundingBox())!;
      expect(r.x + r.width).toBeLessThanOrEqual(box.x + box.width);
    }
    // More than three: the list scrolls in place (WM, 11 Dec 2026), three rows and half the fourth on show.
    const list = card.locator('.league-list');
    const rowHeight = (await card.locator('.league-list li').first().boundingBox())!.height;
    const shown = (await list.boundingBox())!.height / rowHeight;
    expect(shown).toBeGreaterThan(3.2);
    expect(shown).toBeLessThan(3.8);
    expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
    await expect(card.getByRole('button', { name: 'Start a league' })).toBeInViewport();
    await card.getByRole('link', { name: /^Mum & Dad/ }).scrollIntoViewIfNeeded();
    await expect(card.getByRole('link', { name: /^Mum & Dad/ })).toBeInViewport();
    await list.evaluate((el) => el.scrollTo(0, 0));
    await page.evaluate(() => window.scrollTo(0, 0));
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'awards-ten-leagues');
  });

  test('a first-timer’s link to today’s Daily asks to play it, like anyone’s; then question 1, with the rule over it', async ({ page }) => {
    await seedJoined(page, { settings: {} });
    const api = await mockApi(page);
    await page.goto(`/#/daily/world/${TODAY}`);
    const asks = page.getByRole('dialog', { name: 'Today’s Daily' });
    await expect(asks).toContainText('Five questions, the same for everyone today. You get one go.');
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await asks.getByRole('button', { name: 'Not now' }).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(api.count('POST', /\/start$/)).toBe(0);
    await page.goto(`/#/daily/world/${TODAY}`);
    await asks.getByRole('button', { name: 'Play now' }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.first-rule')).toHaveText('The same five questions for everyone, every day. You get one go.');
    await expect.poll(() => api.count('POST', /\/start$/)).toBe(1);
  });

  test('Settings: the tester’s name and changing it; the server’s rules are shown on error', async ({ page }) => {
    await seedJoined(page);
    const api = await mockApi(page, { leagues: [FRIDAY, OFFICE] });
    await page.goto('/#/settings/world');
    const setting = page.locator('.setting').filter({ hasText: 'Player name' });
    await expect(setting).toContainText('Amber Heron 27');
    // The row is pressed whole (WM, 26 Dec 2026): there is no Change button on it.
    await expect(setting.locator('.mini-button')).toHaveCount(0);
    const row = setting.getByRole('button', { name: 'Player name' });
    await expect(row).toHaveText('Player nameAmber Heron 27');
    await row.click();
    const sheet = page.getByRole('dialog', { name: 'Change your name' });
    // The player's leagues, each with how many play in it (WM, 26 Dec 2026): they are who sees the name. Over the name,
    // in Results' own rows.
    const leagues = sheet.getByRole('list', { name: 'Your leagues' });
    await expect(leagues.getByRole('listitem')).toHaveText(['Friday quiz4 players ›', 'Office2 players ›']);
    expect((await leagues.boundingBox())!.y, 'over the name').toBeLessThan((await sheet.getByRole('textbox', { name: 'Player name' }).boundingBox())!.y);
    expect(await axeViolations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await axeViolations(page), 'dark').toEqual([]);
    await page.emulateMedia({ colorScheme: 'light' });
    // WM, 16 Dec 2026: the first change is free (server/api/membership.ts), and the rule is said up front.
    await expect(sheet).toContainText('You can change your name once a day. The first change after you join doesn’t count.');
    await expectMainOnRight(sheet.getByRole('button', { name: 'Save' }), sheet.getByRole('button', { name: 'Cancel' }));
    await shoot(page, 'change-name');
    const box = sheet.getByRole('textbox', { name: 'Player name' });
    await expect(box).toHaveValue('Amber Heron 27');
    await sheet.getByRole('button', { name: 'Suggest another' }).click();
    expect(await box.inputValue()).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \d\d$/);
    await box.fill('rude word');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('alert')).toHaveText('That name can’t be used. Try another.');
    await box.fill('Mei');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet).toHaveCount(0);
    await expect(setting.locator('.meta')).toHaveText('Mei');
    expect(api.bodies('PATCH', '/api/player').at(-1)).toEqual({ name: 'Mei', nameKind: 'own' });
  });

  test('Settings: each league in the name’s window opens that league, on the map Settings was opened from (WM, 26 Dec 2026)', async ({ page }) => {
    await seedJoined(page);
    const api = await mockApi(page, { leagues: [FRIDAY, OFFICE] });
    for (const scope of ['world', 'china']) {
      await page.goto(`/#/results/${scope}`);
      await page.locator('.site-bar').getByRole('link', { name: 'Settings' }).click();
      await page.getByRole('button', { name: 'Player name' }).click();
      const sheet = page.getByRole('dialog', { name: 'Change your name' });
      const rows = sheet.getByRole('list', { name: 'Your leagues' }).getByRole('link');
      await expect(rows).toHaveText(['Friday quiz4 players ›', 'Office2 players ›']);
      for (const row of await rows.all()) expect((await row.boundingBox())!.height, 'a finger’s height').toBeGreaterThanOrEqual(44);
      // A name typed and not saved is left behind, unsent, with the window.
      await sheet.getByRole('textbox', { name: 'Player name' }).fill('Mei');
      await rows.nth(1).click();
      await expect(page).toHaveURL(new RegExp(`#/league/${scope}/K7QX2M$`));
      await expect(page.getByRole('heading', { level: 2, name: 'Office' })).toBeVisible();
      // The window went with Settings, and left nothing over the league's page: its own arrow can be pressed.
      await expect(page.getByRole('dialog')).toHaveCount(0);
      await page.locator('.site-back').click();
      await expect(page).toHaveURL(new RegExp(`#/results/${scope}$`));
      // The browser's Back, twice, is Settings again: with no window open, and the name as it was.
      await page.goBack();
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`#/settings/${scope}$`));
      await expect(page.getByRole('button', { name: 'Player name' })).toHaveText('Player nameAmber Heron 27');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
    expect(api.count('PATCH', '/api/player'), 'no name was sent').toBe(0);
  });

  test('Settings: the name’s window says so when the player is in no league, or the leagues can’t be read', async ({ page }) => {
    await seedJoined(page);
    const options: MockOptions = { leagues: [], leaguesOffline: true };
    await mockApi(page, options);
    await page.goto('/#/settings/world');
    await page.getByRole('button', { name: 'Player name' }).click();
    const sheet = page.getByRole('dialog', { name: 'Change your name' });
    const leagues = sheet.getByRole('region', { name: 'Your leagues' });
    // Not read: it says so, so that it doesn't look as if they have none. The name can still be changed.
    await expect(leagues.getByRole('alert')).toContainText('Couldn’t reach EarthQuiz. Check your connection and try again.');
    await expect(sheet.getByRole('textbox', { name: 'Player name' })).toHaveValue('Amber Heron 27');
    options.leaguesOffline = false;
    await leagues.getByRole('button', { name: 'Try again' }).click();
    await expect(leagues).toHaveText('Your leaguesYou aren’t in a league.');
    await expect(leagues.getByRole('alert')).toHaveCount(0);
  });

  // ---- What a tester sends in their own words (WM, 24 Dec 2026): src/ui/TesterNote.tsx ----------------------------

  /** The phones of e2e/keyboard.spec.ts: what each one's keyboard covers. */
  const KEYBOARDS = [
    { width: 390, height: 664, ios: 18, covered: 336 },
    { width: 375, height: 548, ios: 17, covered: 227 },
  ] as const;

  /** With the keyboard up, each is wholly on show above it, and a tap on its middle reaches it. The keyboard is up for the
      box, which has the focus: after a press of Send, the player has tapped the box again. */
  const aboveKeyboard = async (page: Page, what: string, items: Record<string, ReturnType<Page['locator']>> & { box: ReturnType<Page['locator']> }): Promise<void> => {
    for (const phone of KEYBOARDS) {
      await page.setViewportSize({ width: phone.width, height: phone.height });
      await items.box.focus();
      await raiseKeyboard(page, phone.covered, phone.ios);
      for (const [name, item] of Object.entries(items)) {
        const at = `${what}, ${phone.width}×${phone.height}: ${name}`;
        await expect(item, at).toBeVisible();
        const box = (await item.boundingBox())!;
        expect(box.y, `${at}, top`).toBeGreaterThanOrEqual(-0.5);
        expect(box.y + box.height, `${at}, foot`).toBeLessThanOrEqual(phone.height - phone.covered + 0.5);
        expect(await item.evaluate((el) => { const r = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)); }), `${at}, can be tapped`).toBe(true);
      }
      await lowerKeyboard(page);
    }
  };

  /** More in a box than it lets anyone type here: Safari's limit counts a whole emoji as one, where the server counts two or more. */
  const overfill = (box: ReturnType<Page['locator']>, length: number): Promise<void> =>
    box.evaluate((el, text) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(el, text);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, 'x'.repeat(length));

  test('feedback: a box in Settings; what’s typed is sent once, as typed, and the row says Sent.; with no connection it says so and keeps the text', async ({ page }) => {
    await seedJoined(page);
    const options: MockOptions = { notes: 'offline' };
    const api = await mockApi(page, options);
    await page.goto('/#/settings/world');
    const row = page.locator('.setting').filter({ hasText: 'Feedback' });
    await expect(row.locator('.meta')).toHaveText('Report a problem, or say what you think of EarthQuiz');
    // The whole row is pressed (WM, 26 Dec 2026): it has an arrow, and no button of its own.
    const write = row.getByRole('button', { name: /^Feedback/ });
    await expect(write).toHaveText('FeedbackReport a problem, or say what you think of EarthQuiz');
    expect((await write.boundingBox())!.width).toBeGreaterThanOrEqual((await row.boundingBox())!.width - 1);
    await write.click();
    const sheet = page.getByRole('dialog', { name: 'Feedback' });
    const box = sheet.getByRole('textbox', { name: 'What works, and what doesn’t?' });
    const send = sheet.getByRole('button', { name: 'Send', exact: true });
    const cancel = sheet.getByRole('button', { name: 'Cancel', exact: true });
    await expect(box).toBeFocused(); // ready to type
    await expect(box).toHaveValue('');
    await expect(send).toBeDisabled(); // nothing to send yet
    for (const nothing of ['  \n ', '\u200B', ' \u200D\uFEFF ']) {
      await box.fill(nothing);
      await expect(send, 'space, or characters that show nothing').toBeDisabled();
    }
    await expectMainOnRight(send, cancel);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'feedback-empty', () => box.fill(''));
    const typed = 'The dial is quick once you know it.\nOn Pinpoint, small islands are hard to hit.';
    await box.fill(typed);
    await shoot(page, 'feedback-typed');
    // The box and both buttons stay above the keyboard on both phones, and nothing has to be scrolled to.
    await aboveKeyboard(page, 'feedback', { box, Send: send, Cancel: cancel, Close: sheet.getByRole('button', { name: 'Close' }) });
    // Longer than the server takes (Safari's box counts a whole emoji as one): said here, and not sent.
    await overfill(box, 1001);
    await send.click();
    await expect(sheet.getByRole('alert')).toHaveText('Use at most 1,000 characters.');
    expect(api.count('POST', '/api/feedback')).toBe(0);
    await box.fill(typed);
    // No connection: it says so, and what was typed is still there, also after the window was shut.
    await send.click();
    await expect(sheet.getByRole('alert')).toHaveText('Couldn’t reach EarthQuiz. Check your connection and try again.');
    await expect(box).toHaveValue(typed);
    await aboveKeyboard(page, 'feedback, with a message', { box, Send: send, Cancel: cancel });
    await cancel.click();
    await expect(sheet).toHaveCount(0);
    await expect(row.getByRole('status')).toHaveText('');
    await write.click();
    await expect(box).toHaveValue(typed);
    await expect(sheet.getByRole('alert')).toHaveCount(0);
    // While it's on its way the box can't be changed (what was added would be lost) and it can't be sent twice.
    options.notes = 'hold';
    await send.click();
    await expect.poll(() => typeof options.release).toBe('function');
    await expect(sheet.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await expect(box).toHaveJSProperty('readOnly', true);
    await expect(box).toHaveValue(typed);
    options.release!();
    await expect(sheet).toHaveCount(0);
    await expect(row.getByRole('status')).toHaveText('Sent.');
    await expect(row.locator('.setting-done')).toHaveText('Sent.'); // in the row, for the eye
    await shoot(page, 'feedback-sent');
    const sent = api.bodies('POST', '/api/feedback') as Array<Record<string, unknown>>;
    expect(sent.map((body) => body.text)).toEqual([typed, typed]); // the try without a connection, then the one that arrived
    expect(Object.keys(sent[1]).sort()).toEqual(['appVersion', 'device', 'text']); // and nothing else: not the screen, not a name
    expect(api.calls.filter((c) => c.path === '/api/feedback').every((c) => c.auth === `Device ${KEY}`)).toBe(true);
    // Another one starts empty, and "Sent." goes as the box opens.
    await write.click();
    await expect(box).toHaveValue('');
    await expect(row.getByRole('status')).toHaveText('');
    await expect(row.locator('.setting-done')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(write).toBeFocused();
  });

  test('Report a mistake: a link in an answer’s window after a round; its form sends the game, the place and the kind of question, with a note or without', async ({ page }) => {
    test.setTimeout(180_000);
    await seedJoined(page);
    const options: MockOptions = { leagues: [FRIDAY] };
    const api = await mockApi(page, options);
    await page.goto(`/#/daily/world/${TODAY}/play`);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playRound(page);
    await expect(page.locator('.answer-rows')).toBeVisible();
    const rows = page.locator('.answer-row');
    await expect(rows).toHaveCount(5);
    const sheet = page.locator('dialog.sheet[open]');
    const link = sheet.getByRole('button', { name: 'Report a mistake', exact: true });
    const learn = sheet.getByRole('link', { name: /^See .+ in Learn$/ });
    const box = sheet.getByRole('textbox', { name: 'What’s wrong with it?' });
    const send = sheet.getByRole('button', { name: 'Send', exact: true });
    const cancel = sheet.getByRole('button', { name: 'Cancel', exact: true });
    const sentLine = sheet.getByText('Sent. EarthQuiz will check this question.');
    /** Opens answer `index`: what its window says it is, from its title and its way to Learn. */
    const open = async (index: number): Promise<{ title: string; place: string; asking: string }> => {
      await rows.nth(index).click();
      await expect(learn).toBeVisible();
      const title = await sheet.locator('.sheet-head h2').innerText();
      const kind = title.split(' · ')[0];
      const asking = { Outline: 'outline', Location: 'location', Capital: 'capital', Population: 'population', Area: 'area', 'Chinese name': 'chineseName' }[kind]!;
      return { title, place: (await learn.getAttribute('href'))!.split('/').pop()!, asking };
    };

    // The link is above the way to Learn, and is a link in looks: most people here have nothing to report.
    const first = await open(2);
    await expect(link).toHaveClass(/\btext-button\b/);
    expect((await link.boundingBox())!.y + (await link.boundingBox())!.height).toBeLessThanOrEqual((await learn.boundingBox())!.y);
    expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(24); // WCAG 2.2: a target of 24 px
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'mistake-link');
    // Its form takes the answer's place: the window still names the question, and the cursor is in the box.
    await link.click();
    await expect(box).toBeFocused();
    await expect(box).toHaveAttribute('placeholder', 'You can leave this empty');
    await expect(sheet.locator('.sheet-head h2')).toHaveText(first.title);
    await expect(learn).toHaveCount(0);
    await expect(send).toBeEnabled(); // a note isn't needed
    await expectMainOnRight(send, cancel);
    expect(await axeViolations(page)).toEqual([]);
    const note = 'This is the 2020 figure.';
    await box.fill(note);
    await shoot(page, 'mistake-form');
    await aboveKeyboard(page, 'a mistake', { box, Send: send, Cancel: cancel, Close: sheet.getByRole('button', { name: 'Close' }) });
    // Longer than the server takes: said here, and not sent.
    await overfill(box, 301);
    await send.click();
    await expect(sheet.getByRole('alert')).toHaveText('Use at most 300 characters.');
    expect(api.count('POST', '/api/report-question')).toBe(0);
    await box.fill(note);
    // No connection: it says so, and the note stays.
    options.notes = 'offline';
    await send.click();
    await expect(sheet.getByRole('alert')).toHaveText('Couldn’t reach EarthQuiz. Check your connection and try again.');
    await expect(box).toHaveValue(note);
    await aboveKeyboard(page, 'a mistake, with a message', { box, Send: send, Cancel: cancel });
    // While it's on its way the note can't be changed, nor the form left for the answer: it would turn to "Sent" by itself.
    options.notes = 'hold';
    await send.click();
    await expect.poll(() => typeof options.release).toBe('function');
    await expect(sheet.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await expect(cancel).toBeDisabled();
    await expect(box).toHaveJSProperty('readOnly', true);
    options.notes = 'ok';
    options.release!();
    // Sent: the answer is back, with a line where the link was.
    await expect(sentLine).toBeVisible();
    await expect(sentLine).toBeFocused(); // so that it is read out
    await expect(link).toHaveCount(0);
    await expect(learn).toBeVisible();
    expect((await sentLine.boundingBox())!.y).toBeLessThan((await learn.boundingBox())!.y);
    await shoot(page, 'mistake-sent');
    const expected = { mode: 'daily', scope: 'world', place: first.place, asking: first.asking };
    const sent = () => api.bodies('POST', '/api/report-question') as Array<Record<string, unknown>>;
    expect(sent().map(({ device, appVersion, ...rest }) => [rest, typeof device, typeof appVersion])).toEqual([
      [{ ...expected, note }, 'string', 'string'],
      [{ ...expected, note }, 'string', 'string'],
    ]);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);

    // Another answer: Cancel leads back to it, with the link in focus; sent without a note, no note goes.
    const second = await open(0);
    await link.click();
    await box.fill('Never mind');
    await cancel.click();
    await expect(learn).toBeVisible();
    await expect(link).toBeFocused();
    await link.click();
    await expect(box).toHaveValue(''); // a note that was cancelled isn't kept
    await box.fill(' \u200B ');
    await send.click();
    await expect(sentLine).toBeVisible();
    expect(sent().at(-1)).toEqual({ mode: 'daily', scope: 'world', place: second.place, asking: second.asking, device: expect.any(String), appVersion: expect.any(String) });
    expect(sent()).toHaveLength(3);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toHaveCount(0);
  });

  test('the "beta" mark beside EarthQuiz: on Play only, and it opens Settings, as the old link to it does', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page);
    await page.goto('/#/');
    const mark = page.locator('.site-bar').getByRole('link', { name: 'The beta test' });
    await expect(mark).toHaveText('beta');
    await shoot(page, 'home-beta-mark');
    await mark.click();
    await expect(page).toHaveURL(/#\/settings\/world$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Delete everything' })).toBeVisible();
    // Not on any other screen, Settings included.
    await expect(page.locator('.beta-mark')).toHaveCount(0);
    await page.goto('/#/learn/world');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.beta-mark')).toHaveCount(0);
    await page.goto('/#/china');
    await expect(page.locator('.site-bar').getByRole('link', { name: 'The beta test' })).toHaveAttribute('href', '#/settings/china');
    // Until 16 Dec 2026 it was the foot of Results: that link opens Settings, at Settings' own address.
    await page.goto('/#/results/china/beta');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    await expect(page).toHaveURL(/#\/settings\/china$/);
  });

  test('Leave the beta: once the server confirms, everything on this device goes and play ends on a final screen', async ({ page }) => {
    await seedJoined(page, { xp: 900, history: [{ at: new Date().toISOString(), scope: 'world', mode: 'classic', score: 18000, max: 25000, xp: 180 }] });
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded-extra')) return;
      sessionStorage.setItem('seeded-extra', '1');
      sessionStorage.setItem('geofusion-beta-later', '1');
      localStorage.setItem('geofusion-spot-ledger-v1', '{"world":{"balance":3}}');
      localStorage.setItem('geofusion-beta-events', '[]');
      localStorage.setItem('geo-fusion-progress-v2-world', '{"roundsPlayed":3}');
      localStorage.setItem('another-site', 'stays');
    });
    const api = await mockApi(page);
    const visits = await fakeWikipedia(page);
    await page.goto('/#/settings/world');
    // In Settings it is "Delete everything", with the button Delete (WM, 26 Dec 2026); its window is as it was.
    await expect(page.getByRole('button', { name: 'Delete everything', exact: true })).toHaveText('Delete');
    await page.getByRole('button', { name: 'Delete everything', exact: true }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Leave the beta test?' });
    await expect(confirm).toContainText(
      'This deletes everything: your scores, name, leagues and records of play on the server, and all your progress on this device. You’ll start again from the beginning. This can’t be undone.',
    );
    // After an import two copies share the account, so leaving in one ends it for both (WM, 19 Dec 2026).
    await expect(confirm).toContainText(
      'If you also use EarthQuiz in another browser or as a Home Screen app with this player name, you’ll lose your name, scores, leagues and records of play there too. Only your progress saved on that copy stays.',
    );
    await expect(confirm.getByRole('button', { name: 'Stay' })).toBeFocused();
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'leave-confirmation');
    await confirm.getByRole('button', { name: 'Leave and delete everything' }).click();

    // The final screen, alone: no bars, no game, no join prompt, one button.
    await expect(page.getByRole('heading', { level: 1, name: 'You’ve left the beta' })).toBeVisible();
    await expect(page.locator('main.left-beta')).toHaveText(
      'You’ve left the beta' + 'Everything has been deleted, on the server and on this device. Thanks for testing EarthQuiz.' + 'Close',
    );
    await expect(page.locator('nav.tab-bar, .site-bar, .quiz-card, nav.mode-tiles')).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('button, a, input, select, textarea, [tabindex]:not([tabindex="-1"])')).toHaveCount(1);
    expect(api.count('DELETE', '/api/player')).toBe(1);
    expect(api.calls.find((c) => c.method === 'DELETE')?.auth).toBe(`Device ${KEY}`);
    const storage = () =>
      page.evaluate(() => ({
        local: Object.keys(localStorage).sort(),
        session: Object.keys(sessionStorage).filter((k) => /^geo-?fusion/i.test(k)),
      }));
    // Everything went.
    expect(await storage()).toEqual({ local: ['another-site'], session: [] });
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'after-leaving');
    // No game is reachable from here, and nothing is saved again.
    await page.evaluate(() => (window.location.hash = '#/classic/world/play'));
    await page.waitForTimeout(500);
    await expect(page.getByRole('heading', { level: 1, name: 'You’ve left the beta' })).toBeVisible();
    await expect(page.locator('.quiz-card, nav.tab-bar')).toHaveCount(0);
    expect(await storage()).toEqual({ local: ['another-site'], session: [] });
    // Close: the tab leaves (answered locally, never the real site).
    await page.getByRole('button', { name: 'Close' }).click();
    await page.waitForURL(WIKIPEDIA);
    expect(visits).toHaveLength(1);
    // A later visit is like any first visit: the prompt, nothing joined.
    await page.goto('/#/');
    await expect(prompt(page)).toBeVisible();
    await expect(page.getByText('You’ve left the beta')).toHaveCount(0);
    // A shared link opened later asks first, as for anyone: no calls.
    const before = api.calls.length;
    await page.goto(`/#/daily/world/${TODAY}`);
    await page.reload(); // a cold load at the link
    await expect(prompt(page)).toBeVisible();
    await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
    await page.waitForTimeout(1000);
    expect(api.calls.length).toBe(before);
    expect(api.count('POST', '/api/beta/join')).toBe(0);
    // Join works as usual.
    await joinFromPrompt(page);
    // Then the link's own window (WM, 10 Dec 2026): the only one left.
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: 'Today’s Daily' })).toBeVisible();
    expect(api.count('POST', '/api/beta/join')).toBe(1);
  });

  test('Leave the beta while offline: nothing is deleted anywhere, and it says so', async ({ page }) => {
    await seedJoined(page, { xp: 900 });
    const api = await mockApi(page, { leave: 'offline' });
    await page.goto('/#/settings/world');
    const before = await page.evaluate(() => localStorage.getItem('geofusion-v3'));
    // In Settings it is "Delete everything", with the button Delete (WM, 26 Dec 2026); its window is as it was.
    await expect(page.getByRole('button', { name: 'Delete everything', exact: true })).toHaveText('Delete');
    await page.getByRole('button', { name: 'Delete everything', exact: true }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Leave the beta test?' });
    await confirm.getByRole('button', { name: 'Leave and delete everything' }).click();
    await expect(confirm.getByRole('alert')).toHaveText('Couldn’t reach EarthQuiz. Nothing has been deleted; try again when you’re online.');
    expect(api.count('DELETE', '/api/player')).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('geofusion-v3'))).toBe(before);
    await confirm.getByRole('button', { name: 'Stay' }).click();
    await expect(page.locator('.setting').filter({ hasText: 'Player name' })).toContainText('Amber Heron 27');
  });

  test('a newer beta text: asked again (with Leave offered), nothing sent until accepted', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page, {}, BETA_TERMS_VERSION - 1);
    const api = await mockApi(page, { leagues: [{ code: 'K7QX2M', name: 'Office', members: 3 }] });
    await page.goto('/#/');
    const dialog = page.getByRole('dialog', { name: 'EarthQuiz beta update' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.welcome-text')).toContainText('What’s new');
    await expect(dialog.getByRole('listitem')).toHaveText([
      'When you finish a Daily, your score goes to your leagues by itself. They see your score for each answer.',
      'EarthQuiz now records each visit: when you open it, for how long, and which screens you use.',
      'A game’s score sheet also says how the game was set up, any hints or skips, and where you stopped if you left.',
      'Each answer adds to a total for that place, such as how many players found France on the map. The total isn’t kept under your ID number.',
      'It also records how fast EarthQuiz loads, your settings, your language, and more about anything that goes wrong.',
      'You can send feedback, and report a mistake in a question.',
    ]);
    await expect(dialog.locator('.welcome-text')).toContainText(
      'EarthQuiz records how you play (visits, games, scores, settings, feedback, your player name, errors and type of device) to help improve it. Never your email or exact location.',
    );
    await expect(dialog.locator('.welcome-text')).toContainText('It’s kept for up to 12 months.'); // sooner if unused (WM, 19 Dec 2026)
    await expect(page.getByRole('button', { name: 'Leave the beta' })).toBeVisible();
    // Two answers, to leave or to stay: it can't be put off with "Not now", which was confusing (WM, 26 Dec 2026).
    await expect(dialog.getByRole('button')).toHaveText(['Leave the beta', 'Stay in the beta']);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // Longer than the smallest phone shows: the buttons stay, and the rest of the text is reached from the keyboard too.
    const before = page.viewportSize()!;
    await page.setViewportSize({ width: 375, height: 548 });
    const text = dialog.locator('.welcome-text');
    const below = () => text.evaluate((el) => Math.round(el.scrollHeight - el.clientHeight - el.scrollTop));
    expect(await below()).toBeGreaterThan(0);
    expect(await axeViolations(page)).toEqual([]);
    await text.focus();
    await page.keyboard.press('End');
    await expect.poll(below).toBeLessThanOrEqual(1);
    await expect(page.getByRole('button', { name: 'Stay in the beta' })).toBeInViewport({ ratio: 1 });
    await shoot(page, 'update-window');
    await page.setViewportSize(before);
    // Reading the data policy first sends nothing either (they're in the beta, so nothing is counted as a visitor's).
    await dialog.getByRole('link', { name: 'Data policy' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Data policy' })).toBeVisible();
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/#\/$/); // where they were, not Results
    expect(api.calls).toEqual([]);
    expect(api.visits).toEqual([]);
    await page.getByRole('button', { name: 'Stay in the beta' }).click();
    // Accepted: that they read it is now in their history.
    await expect.poll(() => api.play().map((e) => [e.kind, e.what, e.screen, e.beforeJoining ?? false])).toEqual([['open', 'policy', 'changed', false]]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    expect(api.bodies('POST', '/api/beta/accept')).toEqual([{ termsVersion: BETA_TERMS_VERSION }]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.termsVersion)).toBe(BETA_TERMS_VERSION);
    // That they're in a league is learnt at once: a Daily they then finish with no connection says it's waiting.
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.inLeague)).toBe(true);
  });

  for (const [label, failure, message, tries] of [
    ['without a connection', 'offline', 'Couldn’t reach EarthQuiz. Check your connection and try again.', 2],
    ['while Cloudflare is failing', 'cloudflare-503', 'Something went wrong on EarthQuiz’s side. Try again later.', 2],
    ['while the beta is closed', 503, 'The beta is closed.', 1],
  ] as const) {
    test(`joining ${label}: says so, lets nobody in, and works later with the same key`, async ({ page }) => {
      const options: Parameters<typeof mockApi>[1] = { join: failure };
      const api = await mockApi(page, options);
      await page.goto('/#/');
      await joinFromPrompt(page);
      const step = prompt(page);
      await expect(step.getByRole('alert')).toHaveText(message);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').beta ?? null)).toBeNull();
      expect(api.count('POST', '/api/beta/join')).toBe(tries);
      // Still outside: nothing behind can be reached, whatever address is tried.
      await page.evaluate(() => (window.location.hash = '#/classic/world/play'));
      await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
      await expect(page.locator('.quiz-card')).toHaveCount(0);
      options.join = 'ok';
      await step.getByRole('button', { name: 'Join the beta' }).click();
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta?.playerId)).toBe('42');
      await expect(step).toHaveCount(0); // the welcome has gone (the game's how to play, in a window like it, comes next)
      const joins = api.calls.filter((call) => call.path === '/api/beta/join');
      expect(joins).toHaveLength(tries + 1);
      expect(new Set(joins.map((call) => call.auth)).size).toBe(1);
    });
  }

  test('joining after a moment’s lost connection: the second try works, and nothing is said', async ({ page }) => {
    const options: Parameters<typeof mockApi>[1] = { join: 'offline' };
    const api = await mockApi(page, options);
    page.on('requestfailed', (request) => {
      if (new URL(request.url()).pathname === '/api/beta/join') options.join = 'ok';
    });
    await page.goto('/#/');
    await joinFromPrompt(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta?.playerId)).toBe('42');
    expect(api.count('POST', '/api/beta/join')).toBe(2);
  });

  test('someone let in without joining before 10 Dec 2026 is asked to join, with their progress kept', async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.getItem('geofusion-v3')) return;
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, xp: 500, beta: { declined: true } }));
    });
    const api = await mockApi(page);
    for (const hash of ['#/', '#/classic/world/play', `#/daily/world/${TODAY}/play`, '#/results/world']) {
      await page.goto(`/${hash}`);
      await page.reload();
      await expect(prompt(page)).toBeVisible();
      await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
      await expect(page.locator('.quiz-card')).toHaveCount(0);
    }
    expect(api.calls).toEqual([]);
    await joinFromPrompt(page);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta?.playerId)).toBe('42');
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).xp)).toBeGreaterThanOrEqual(500);
  });

  test('a tester the server no longer knows is asked to join again, not left playing', async ({ page }) => {
    await seedJoined(page);
    await page.addInitScript(() => {
      const event = { kind: 'error', at: new Date().toISOString(), message: 'x', screen: '#/', device: 'phone', appVersion: 'test' };
      if (!sessionStorage.getItem('queued')) localStorage.setItem('geofusion-beta-events', JSON.stringify([event]));
      sessionStorage.setItem('queued', '1');
    });
    await page.context().route('**/api/**', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'not_joined', message: 'Not in the beta.' }) }),
    );
    await page.goto('/#/');
    await expect(prompt(page)).toBeVisible();
    await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
  });

  test('an account deleted while its player was away: the welcome is there as EarthQuiz opens, and progress stays (WM, 19 Dec 2026)', async ({ page }) => {
    await seedJoined(page, { savedAt: '2026-11-01T09:00:00.000Z', xp: 777, xpCurve: 2 });
    const api = await mockApi(page);
    await page.context().route('**/api/beta/me', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'not_joined', message: 'Not in the beta.' }) }),
    );
    await page.goto('/#/');
    await expect(prompt(page)).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!));
    expect([saved.beta ?? null, saved.xp]).toEqual([null, 777]);
    expect(api.calls).toEqual([]); // nothing was played or sent first
  });

  test('an account the server still has: asked once that day, with nothing to see; no connection changes nothing', async ({ page }) => {
    await seedJoined(page, { savedAt: '2026-11-01T09:00:00.000Z' });
    const api = await mockApi(page);
    let offline = true;
    let tried = 0;
    await page.context().route('**/api/beta/me', (route) => {
      tried += 1;
      return offline ? route.abort('internetdisconnected') : route.fallback();
    });
    const key = () => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta?.key);
    await page.goto('/#/');
    await expect.poll(() => tried).toBeGreaterThan(0);
    await expect(page.locator('.beta-behind')).not.toHaveAttribute('inert', '');
    expect(await key()).toBe(KEY);
    offline = false;
    await page.evaluate(() => {
      // As if nothing had been saved meanwhile.
      const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, savedAt: '2026-11-01T09:00:00.000Z' }));
    });
    await page.reload();
    await expect.poll(() => api.count('GET', '/api/beta/me')).toBe(1);
    await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).savedAt.slice(0, 10))).toBe(new Date().toISOString().slice(0, 10));
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
    await page.waitForTimeout(1000);
    expect(api.count('GET', '/api/beta/me')).toBe(1);
    await expect(prompt(page)).toHaveCount(0);
    expect(await key()).toBe(KEY);
  });

  // A map that failed to download once is fetched again (audit C-08): checked in scripts/tests/globe-land.test.ts since
  // Home's globe, which this watched, left the page (22 Dec 2026).

  test('export and import: in Settings', async ({ page }) => {
    await seedJoined(page);
    const api = await mockApi(page, { oldAccount: { name: 'Old Name 10' }, leagues: [FRIDAY, { code: 'TOOMNY', name: 'Too Many', members: 3 }], oldLeagues: [OFFICE] });
    await page.goto('/#/settings/world');
    const card = page.locator('main.settings > section').filter({ has: page.getByRole('heading', { name: 'Back up your progress' }) });
    await expect(card).toBeVisible();
    // Why a copy is worth having (WM, 17 Dec 2026).
    await expect(card).toContainText(
      'Some browsers, such as Safari, can delete your progress after 7 days without a visit. EarthQuiz’s data policy is not to ask who you are or keep a copy of your progress, so export one now and then to be safe.',
    );
    // Two rows, each with one button (WM, 26 Dec 2026): what a row last said stands in that row.
    const [exportRow, importRow] = [card.locator('.setting').filter({ hasText: 'Export progress' }), card.locator('.setting').filter({ hasText: 'Import progress' })];
    await expect(exportRow).toHaveText('Export progressSave a copy, or move it to another device.Export');
    await expect(importRow).toHaveText('Import progressReplaces the progress on this device.Import');
    // The file holds the beta key, and says so (audit S-02, 13 Dec 2026).
    await expect(card.locator('.file-key')).toHaveText('The file also holds your beta key, which lets anyone with it play as you. Keep it to yourself.');
    // Export: the file holds this device's progress.
    const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Export progress' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^earthquiz-progress-\d{4}-\d\d-\d\d\.json$/);
    const saved = JSON.parse(await readFile((await download.path())!, 'utf8'));
    await expect(exportRow.getByRole('status')).toHaveText('Progress exported.');
    // A file that isn't one of ours: says so, and nothing changes.
    const choose = (text: string) => card.locator('input[type="file"]').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await choose('{}');
    await expect(importRow.getByRole('status')).toHaveText('That isn’t an EarthQuiz progress file.');
    await expect(card.getByRole('status')).toHaveCount(1); // one answer at a time: Export's has gone
    // Import: the choices in the file are on the page straight away, and its progress is on Results.
    const xpOnResults = async (): Promise<string> => {
      await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Results' }).click();
      const xp = await page.locator('section[aria-labelledby="results-level"] .results-stats dd').first().innerText();
      await page.getByRole('link', { name: 'Settings' }).click();
      await expect(card).toBeVisible();
      return xp;
    };
    expect(await xpOnResults()).not.toBe('4,321');
    await choose(JSON.stringify({ ...saved, xp: 4321, settings: { ...saved.settings, measure: 'imperial', sound: 'off' } }));
    await expect(card.getByRole('status')).toHaveText('Progress imported.');
    // The file is for this copy's own account: the copy takes it (one copy plays, 27 Dec 2026), so that another copy of
    // the account says to play here. Nothing is said about it here, where nothing has changed for the player.
    await expect.poll(async () => (await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.moves)) ?? null).toBe(1);
    await expect(page.getByRole('dialog', { name: 'Progress imported' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Imperial', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('switch', { name: 'Sound' })).toHaveAttribute('aria-checked', 'false');
    expect(await xpOnResults()).toBe('4,321');
    expect(await axeViolations(page)).toEqual([]);
    // Recorded: that it was done, never the file. (The one that isn't ours wasn't an import.)
    await expect.poll(() => api.stored.filter((e) => e.kind === 'press').map((e) => [e.what, Object.keys(e).sort().join()])).toEqual([
      ['export', 'appVersion,at,device,kind,what'],
      ['import', 'appVersion,at,device,kind,what'],
    ]);
    // A file for another beta account that the server has (WM, 18 Dec 2026): the device moves to it, as on the welcome.
    // There is no choice of account any more; its name differs, so it says what will happen first.
    const account = () => page.evaluate(() => { const { key, name } = JSON.parse(localStorage.getItem('geofusion-v3')!).beta; return [key, name]; });
    const older = (xp: number, name = 'Older Name') => JSON.stringify({ ...saved, xp, beta: { ...saved.beta, key: OLD_KEY, name } });
    await choose(older(5555));
    // It asks in a window, as every other question is asked (WM, 26 Dec 2026).
    const ask = page.getByRole('alertdialog', { name: 'Import this file?' });
    // Its name now, not when the file was made.
    await expect(ask).toContainText('This file is for the beta account Old Name 10. This device will switch to it and keep the leagues of both. Amber Heron 27 and its posted scores will be deleted.');
    await expect(ask).not.toContainText('more progress'); // the file has more than this device
    expect(await axeViolations(page)).toEqual([]);
    await expectMainOnRight(ask.getByRole('button', { name: 'Import', exact: true }), ask.getByRole('button', { name: 'Cancel' }));
    await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused(); // the one that changes nothing
    await ask.getByRole('button', { name: 'Cancel' }).click();
    await expect(ask).toHaveCount(0);
    expect(await account()).toEqual([KEY, 'Amber Heron 27']);
    expect(api.count('POST', '/api/league/join')).toBe(0);
    // Import: the file's account joins the leagues this device's account was in, the device moves to it, and the
    // account left behind is deleted. A league it couldn't join is named.
    await choose(older(6666));
    await ask.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(card.getByRole('status')).toHaveText('Progress imported. Your name is now Old Name 10. These leagues couldn’t be joined: Too Many.');
    // The file's account is taken by this copy in the one step, and it says where to play from now on. Cancel took nothing.
    // (The first: the import of this copy's own file, above, which took its own account and said nothing.)
    expect(api.calls.filter((c) => c.path === '/api/beta/claim').map((c) => [c.auth, c.body])).toEqual([
      [`Device ${KEY}`, { home: false }],
      [`Device ${OLD_KEY}`, { home: false }],
    ]);
    expect(await axeViolations(page)).toEqual([]);
    await closeImported(page);
    await expect(page.locator('.setting').filter({ hasText: 'Player name' })).toContainText('Old Name 10');
    expect(await account()).toEqual([OLD_KEY, 'Old Name 10']);
    expect(api.calls.filter((c) => c.path === '/api/league/join').map((c) => [c.auth, c.body])).toEqual([
      [`Device ${OLD_KEY}`, { code: 'FRND42' }],
      [`Device ${OLD_KEY}`, { code: 'TOOMNY' }],
    ]);
    expect(api.calls.filter((c) => c.method === 'DELETE' && c.path === '/api/player').map((c) => c.auth)).toEqual([`Device ${KEY}`]);
    expect(await xpOnResults()).toBe('6,666');
  });

  test('importing in Settings: the same name asks nothing, and a file with less progress says so first (WM, 18 Dec 2026)', async ({ page }) => {
    await seedJoined(page, { xp: 9000, xpCurve: 2 });
    const api = await mockApi(page, { oldAccount: { name: 'Amber Heron 27' }, leagues: [FRIDAY], oldLeagues: [] });
    await page.goto('/#/settings/world');
    const card = page.locator('main.settings > section').filter({ has: page.getByRole('heading', { name: 'Back up your progress' }) });
    const file = (xp: number) => JSON.stringify({ app: 'earthquiz', version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, xp, xpCurve: 2, beta: { key: OLD_KEY, playerId: '9', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-01T00:00:00Z' } });
    const choose = (xp: number) => card.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(file(xp)) });
    const now = () => page.evaluate(() => { const { beta, xp } = JSON.parse(localStorage.getItem('geofusion-v3')!); return [beta?.key, beta?.name, xp ?? 0]; });
    const ask = page.getByRole('alertdialog', { name: 'Import this file?' });
    // Another account under the same name, with more progress: one player to anyone who looks, so nothing is asked.
    await choose(20000);
    await expect(card.getByRole('status')).toHaveText('Progress imported.');
    await expect(ask).toHaveCount(0);
    await closeImported(page);
    expect(await now()).toEqual([OLD_KEY, 'Amber Heron 27', 20000]);
    expect(api.bodies('POST', '/api/league/join')).toEqual([{ code: 'FRND42' }]);
    expect(api.calls.filter((c) => c.method === 'DELETE' && c.path === '/api/player').map((c) => c.auth)).toEqual([`Device ${KEY}`]);
    // A file with less progress than this device: it says so, and Cancel keeps what's here.
    await choose(100);
    await expect(ask).toHaveText(/^Import this file\?This device has more progress than this file \(20,000 XP here, 100 XP in the file\)\./);
    expect(await axeViolations(page)).toEqual([]);
    await ask.getByRole('button', { name: 'Cancel' }).click();
    expect((await now())[2]).toBe(20000);
    await choose(100);
    await ask.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(card.getByRole('status')).toHaveText('Progress imported.');
    expect((await now())[2]).toBe(100);
  });

  test('importing in Settings, interrupted: the old account is deleted the next time EarthQuiz opens (WM, 18 Dec 2026)', async ({ page }) => {
    await seedJoined(page);
    const server: MockOptions = { oldAccount: { name: 'Amber Heron 27' }, leagues: [FRIDAY], oldLeagues: [], leave: 'offline' };
    const api = await mockApi(page, server);
    await page.goto('/#/settings/world');
    const card = page.locator('main.settings > section').filter({ has: page.getByRole('heading', { name: 'Back up your progress' }) });
    const text = JSON.stringify({ app: 'earthquiz', version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, xp: 777, xpCurve: 2, settings: { dailyHelp: 'seen' }, beta: { key: OLD_KEY, playerId: '9', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-01T00:00:00Z' } });
    await card.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    // The connection goes as the old account is being deleted: the device has moved, and says the rest will follow.
    await expect(card.getByRole('status')).toHaveText('Progress imported. The leagues of this device’s old account will be added the next time EarthQuiz opens with a connection.');
    await closeImported(page);
    const beta = () => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta);
    expect(await beta()).toMatchObject({ key: OLD_KEY, leftBehind: KEY });
    // An export made meanwhile doesn't hold the old account's key.
    const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Export progress' }).click()]);
    expect(await readFile((await download.path())!, 'utf8')).not.toContain(KEY);
    // Opened again with a connection: it's finished, with nothing asked or shown.
    server.leave = 'ok';
    await page.reload();
    await expect.poll(async () => (await beta()).leftBehind ?? null).toBeNull();
    expect(api.calls.filter((c) => c.method === 'DELETE' && c.path === '/api/player').map((c) => c.auth)).toEqual([`Device ${KEY}`, `Device ${KEY}`]);
    expect((await beta()).key).toBe(OLD_KEY);
  });

  test('import on the welcome: the file’s account moves to this device, and nobody signs up twice (WM, 18 Dec 2026)', async ({ page }) => {
    const server: MockOptions = { oldAccount: 'offline' };
    const api = await mockApi(page, server);
    await page.goto('/#/');
    const step = prompt(page); // on the welcome itself: joining has no name step (WM, 20 Dec 2026)
    await expect(step).toContainText('Played EarthQuiz before? Import your progress to keep your name, scores and leagues.');
    await expect(step).not.toContainText('Importing replaces'); // nothing on this device to replace
    expect(await axeViolations(page)).toEqual([]);
    const file = (xp: number) => JSON.stringify({ app: 'earthquiz', version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, xp, xpCurve: 2, srs: DUE, settings: { dailyHelp: 'seen' }, beta: { key: OLD_KEY, playerId: '9', name: 'Older Name', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-01T00:00:00Z' } });
    const choose = (text: string) => step.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    const now = () => page.evaluate(() => { const { beta, xp } = JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}'); return [beta?.key ?? null, beta?.name ?? null, xp ?? 0]; });
    // Not one of ours, then no connection: each says so, and nothing is kept.
    await choose('{}');
    await expect(step.getByRole('alert')).toHaveText('That isn’t an EarthQuiz progress file.');
    await choose(file(1111));
    await expect(step.getByRole('alert')).toHaveText('Connect to the internet to import your progress.');
    expect(await now()).toEqual([null, null, 0]);
    // The server no longer has the account: the progress comes in on joining, under a new account with the file's name.
    server.oldAccount = 'gone';
    await choose(file(2222));
    await expect(step.getByRole('status')).toHaveText('EarthQuiz can’t find the beta account in this file. Join the beta again; your progress will be imported.');
    expect(await now()).toEqual([null, null, 0]);
    expect(await axeViolations(page)).toEqual([]);
    await expect(page.locator('nav.mode-tiles .mode-review')).toHaveCount(0);
    // The server has it: the welcome closes, they are who they were (by its name now), and no account was made.
    server.oldAccount = { name: 'Old Name 10' };
    await choose(file(3333));
    await expect(prompt(page)).toHaveCount(0);
    // Taken in the one step: the copy the file came from is left behind, and this one says it's played here now.
    expect(api.calls.filter((c) => c.path === '/api/beta/claim').map((c) => [c.auth, c.body]).slice(-1)).toEqual([[`Device ${OLD_KEY}`, { home: false }]]);
    expect(await axeViolations(page)).toEqual([]);
    await closeImported(page);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await now()).toEqual([OLD_KEY, 'Old Name 10', 3333]);
    expect(api.count('POST', '/api/beta/join')).toBe(0);
    // The Games page, drawn behind the welcome before the file came in, shows its progress: a place to review.
    await expect(page.getByRole('button', { name: /^Review\s*1 place due/ })).toBeVisible();
  });

  test('import on the welcome, account gone: joining brings the file’s progress in under the new account', async ({ page }) => {
    const api = await mockApi(page, { oldAccount: 'gone' });
    await page.goto('/#/');
    const step = prompt(page);
    const text = JSON.stringify({ app: 'earthquiz', version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, xp: 4444, xpCurve: 2, srs: DUE, settings: { dailyHelp: 'seen' }, beta: { key: OLD_KEY, playerId: '9', name: 'Old Name 10', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-01T00:00:00Z' } });
    await expect(page.locator('nav.mode-tiles .mode-review')).toHaveCount(0);
    await step.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await expect(step.getByRole('status')).toContainText('Join the beta again');
    await step.getByRole('button', { name: 'Join the beta' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // They keep the file's name without being asked: not one of the made-up names, so it's sent as their own.
    expect(api.bodies('POST', '/api/beta/join')).toEqual([{ name: 'Old Name 10', nameKind: 'own', termsVersion: BETA_TERMS_VERSION }]);
    expect(await page.evaluate(() => { const { beta, xp } = JSON.parse(localStorage.getItem('geofusion-v3')!); return [beta.key.length, beta.playerId, beta.name, xp]; })).toEqual([43, '42', 'Old Name 10', 4444]);
    expect(await page.evaluate((old) => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.key !== old, OLD_KEY)).toBe(true);
    await expect(page.getByRole('button', { name: /^Review\s*1 place due/ })).toBeVisible();
    // A new account: no copy has been left behind, so nothing is said about where to play.
    await expect(page.getByRole('dialog', { name: 'Progress imported' })).toHaveCount(0);
  });

  test('a backup whose account has gone: its name can still be used, and nobody is asked to sign up again (WM, 17 Dec 2026)', async ({ page }) => {
    await seedJoined(page);
    const server: MockOptions = { oldAccount: 'gone' };
    const api = await mockApi(page, server);
    await page.goto('/#/settings/world');
    const card = page.locator('main.settings > section').filter({ has: page.getByRole('heading', { name: 'Back up your progress' }) });
    const file = (xp: number, name: string) => JSON.stringify({ app: 'geofusion', version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, xp, xpCurve: 2, beta: { key: OLD_KEY, playerId: '9', name, nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION, acceptedAt: '2026-12-01T00:00:00Z' } });
    const choose = (xp: number, name = 'Old Name 10') => card.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(file(xp, name)) });
    const now = () => page.evaluate(() => { const { beta, xp } = JSON.parse(localStorage.getItem('geofusion-v3')!); return [beta?.key, beta?.name, xp ?? 0]; });
    const which = page.getByRole('alertdialog', { name: 'Which player name should this device use?' });
    // Cancel leaves the device as it was.
    await choose(1111);
    await expect(which).toContainText('EarthQuiz can’t find the beta account in this file, but you can still use its name. This device: Amber Heron 27 · File: Old Name 10');
    await expect(which).toContainText('Either way the file’s progress comes in, and you stay in your leagues.');
    expect(await axeViolations(page)).toEqual([]);
    await which.getByRole('button', { name: 'Cancel' }).click();
    await expect(which).toHaveCount(0);
    expect(await now()).toEqual([KEY, 'Amber Heron 27', 0]);
    // Use: this device's own account takes the name.
    await choose(2222);
    await which.getByRole('button', { name: 'Use Old Name 10' }).click();
    await expect(card.getByRole('status')).toHaveText('Progress imported. Your name is now Old Name 10.');
    expect(await now()).toEqual([KEY, 'Old Name 10', 2222]);
    expect(api.bodies('PATCH', '/api/player')).toEqual([{ name: 'Old Name 10', nameKind: 'madeup' }]);
    // The same name here and in the file: nothing to choose.
    await choose(3333);
    await expect(card.getByRole('status')).toHaveText('Progress imported.');
    expect((await now())[2]).toBe(3333);
    // The name is refused: it says why, nothing has changed, and Keep still works.
    await choose(4444, 'Tomorrow 10');
    await which.getByRole('button', { name: 'Use Tomorrow 10' }).click();
    await expect(which.getByRole('alert')).toHaveText('You can change your name once a day. Try again tomorrow.'); // in the window, which stays
    expect((await now())[2]).toBe(3333);
    await which.getByRole('button', { name: /^Keep / }).click();
    await expect(card.getByRole('status')).toHaveText('Progress imported.');
    expect((await now())[2]).toBe(4444);
    // No connection: the file's account can't be looked up, so it isn't taken over on trust (that ended in signing up
    // later), and there's nothing to choose until there is one.
    server.oldAccount = 'offline';
    await choose(5555, 'Older Name');
    await expect(which).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveText('Couldn’t reach EarthQuiz. Check your connection and try again.');
    expect((await now()).slice(0, 1)).toEqual([KEY]);
    expect((await now())[2]).toBe(4444);
    await expect(page.locator('.join-overlay')).toHaveCount(0);
    expect(api.count('POST', '/api/beta/join')).toBe(0);
  });
});
