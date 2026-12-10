// The closed beta (docs/LEADERBOARD-PLAN.md, with WM's changes of 8 Dec 2026): the join prompt over Home,
// Not now (the tab leaves for wikipedia.org, nothing stored), joining, links (which ask like any first launch),
// records of play, the Daily's start token and Post my score, Boards and leagues, Leave the beta, a
// changed text, and a beta that isn't open yet. There is no server here: /api/* is answered by a mock
// (page.route) that follows src/api/contract.ts and counts every request; wikipedia.org is answered locally.
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Request, Route } from '@playwright/test';
import { expect, mutedTest as test } from './fixtures';

const SHOTS = 'docs/screenshots/feature-beta-ui';
const DIMENSIONS = /^(Outline|Location|Capital|Population|Area|Chinese Name)$/;
const KEY = 'k'.repeat(43);
const TODAY = new Date().toISOString().slice(0, 10);

const isPhone = (info: { project: { name: string } }): boolean => info.project.name.startsWith('phone');

const axeViolations = async (page: Page): Promise<string[]> => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
};

/** Screenshots for the PR, at 390×664 and 375×548, from the Chromium phone profile only. */
const shoot = async (page: Page, name: string, prepare?: () => Promise<unknown>): Promise<void> => {
  if (test.info().project.name !== 'phone') return;
  const before = page.viewportSize();
  for (const [width, height] of [
    [390, 664],
    [375, 548],
  ]) {
    await page.setViewportSize({ width, height });
    await prepare?.();
    await page.waitForTimeout(300);
    await page.screenshot({ path: `${SHOTS}/${name}-${width}x${height}.png` });
  }
  if (before) await page.setViewportSize(before);
};

// ---- The mock API ------------------------------------------------------------------------------

type Board = { rows: Array<{ rank: number; playerId: string; name: string; score: number; untimed?: boolean }>; me: { rank: number; playerId: string; name: string; score: number } | null; count: number };
const board = (me = true): Board => ({
  rows: Array.from({ length: 12 }, (_, i) =>
    i === 11
      ? { rank: 12, playerId: '42', name: 'Amber Heron 27', score: 13500 }
      : { rank: i + 1, playerId: String(100 + i), name: ['Bold Otter 31', 'Quiet Lynx 58', 'Sunny Koala 14', 'Witty Crane 77'][i % 4], score: 24000 - i * 900 },
  ),
  me: me ? { rank: 12, playerId: '42', name: 'Amber Heron 27', score: 13500 } : null,
  count: 40,
});

type Mock = {
  calls: Array<{ method: string; path: string; auth: string | null; body: unknown }>;
  /** What was added to the visit totals: the join window shown, Not now. */
  visits: string[];
  /** While true, POST /api/events fails as if offline. */
  eventsOffline: { value: boolean };
  /** Events the mock server has stored. */
  stored: Array<Record<string, unknown>>;
  count: (method: string, path: string | RegExp) => number;
  bodies: (method: string, path: string | RegExp) => unknown[];
};

type MockOptions = {
  /** Read on each request, so a test can change it between loads. */
  join?: 'ok' | 503 | 'offline' | 'cloudflare-503';
  leave?: 'ok' | 'offline';
  post?: Record<string, unknown>;
};

const mockApi = async (page: Page, options: MockOptions = {}): Promise<Mock> => {
  const calls: Mock['calls'] = [];
  const visits: string[] = [];
  const eventsOffline = { value: false };
  const stored: Mock['stored'] = [];
  const leagues: Array<{ code: string; name: string; members: number }> = [];
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
  const league = (code: string, name: string) => ({
    code,
    name,
    members: 3,
    daily: {
      world: { rows: [{ rank: 1, playerId: '42', name: 'Amber Heron 27', score: 21000 }, { rank: 2, playerId: '7', name: 'Bold Otter 31', score: 18000 }, { rank: 3, playerId: '8', name: 'Quiet Lynx 58', score: 23000, untimed: true }], me: { rank: 1, playerId: '42', name: 'Amber Heron 27', score: 21000 }, count: 3 },
      china: { rows: [], me: null, count: 0 },
    },
    week: { points: board(), streak: { rows: [{ rank: 1, playerId: '42', name: 'Amber Heron 27', score: 4 }], me: null, count: 1 } },
  });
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
    const visit = /^\/api\/count\/(shown|notnow)$/.exec(path);
    if (visit && method === 'POST') {
      expect([request.headers().authorization ?? null, request.postData()]).toEqual([null, null]); // a count, and nothing else
      visits.push(visit[1]);
      return json(route, 200, { counted: true });
    }
    calls.push({ method, path, auth: request.headers().authorization ?? null, body });
    if (method === 'POST' && path === '/api/beta/join') {
      if (options.join === 'offline') return route.abort('failed');
      if (options.join === 'cloudflare-503') return route.fulfill({ status: 503, contentType: 'text/html', body: '<!doctype html><title>Error 1102</title>' });
      if (options.join === 503) return json(route, 503, { error: 'server_error', message: 'The beta is closed.' });
      const join = body as { name: string; nameKind: string; termsVersion: number };
      if (join.name.toLowerCase().includes('rude')) return json(route, 422, { error: 'name_rejected', message: 'That name can’t be used. Try another.' });
      return json(route, 200, { playerId: '42', name: join.name, nameKind: join.nameKind, termsVersion: join.termsVersion });
    }
    if (method === 'POST' && path === '/api/beta/accept') return json(route, 200, { playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: (body as { termsVersion: number }).termsVersion });
    if (method === 'POST' && path === '/api/count/policy') return json(route, 200, { counted: true });
    if (method === 'GET' && path === '/api/beta/me') return json(route, 200, { playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: 2 });
    if (method === 'PATCH' && path === '/api/player') {
      const rename = body as { name: string; nameKind: string };
      if (rename.name.toLowerCase().includes('rude')) return json(route, 400, { error: 'name_rejected', message: 'That name can’t be used. Try another.' });
      if (rename.name.toLowerCase().includes('tomorrow')) return json(route, 429, { error: 'rate_limited', message: 'You can change your name once a day. Try again tomorrow.' });
      return json(route, 200, { playerId: '42', name: rename.name, nameKind: rename.nameKind, termsVersion: 2 });
    }
    if (method === 'DELETE' && path === '/api/player') {
      if (options.leave === 'offline') return route.abort('failed');
      return json(route, 200, { deleted: true });
    }
    if (method === 'POST' && path === '/api/events' && eventsOffline.value) return route.abort('internetdisconnected');
    if (method === 'POST' && path === '/api/events') {
      const events = (body as { events: Array<Record<string, unknown>> }).events;
      stored.push(...events);
      return json(route, 200, { stored: events.length });
    }
    if (method === 'POST' && /^\/api\/daily\/(world|china)\/\d{4}-\d{2}-\d{2}\/start$/.test(path)) return json(route, 200, { startId: 'S1', startedAt: new Date().toISOString() });
    if (method === 'POST' && /^\/api\/daily\/(world|china)\/\d{4}-\d{2}-\d{2}$/.test(path)) {
      if (options.post && 'already' in options.post) {
        return json(route, 409, { error: 'already_posted', message: 'You’ve already posted today’s Daily.', result: options.post.already });
      }
      return json(route, 200, options.post ?? { score: 18450, max: 25000, perQuestion: [5000, 4000, 3450, 3000, 3000], untimed: false, rank: 12, of: 40, beatPercent: 64 });
    }
    if (method === 'GET' && path.startsWith('/api/board/daily/')) return json(route, 200, board());
    if (method === 'GET' && path.startsWith('/api/board/week/')) return json(route, 200, path.endsWith('/streak') ? { rows: [{ rank: 1, playerId: '42', name: 'Amber Heron 27', score: 4 }], me: { rank: 1, playerId: '42', name: 'Amber Heron 27', score: 4 }, count: 1 } : board());
    if (method === 'GET' && path === '/api/leagues/me') return json(route, 200, { leagues });
    if (method === 'POST' && path === '/api/league') {
      const created = { code: 'K7QX2M', name: (body as { name: string }).name, members: 1 };
      leagues.push(created);
      return json(route, 200, league(created.code, created.name));
    }
    if (method === 'POST' && path === '/api/league/join') {
      const code = (body as { code: string }).code;
      if (code !== 'FRND42') return json(route, 404, { error: 'not_found', message: 'No league has that code.' });
      leagues.push({ code, name: 'Friday quiz', members: 3 });
      return json(route, 200, league(code, 'Friday quiz'));
    }
    const leagueMatch = /^\/api\/league\/([A-Z0-9]{6})(\/me)?$/.exec(path);
    if (leagueMatch && method === 'GET') return json(route, 200, league(leagueMatch[1], leagues.find((l) => l.code === leagueMatch[1])?.name ?? 'Friday quiz'));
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
    count: (method, path) => calls.filter((c) => matches(c, method, path)).length,
    bodies: (method, path) => calls.filter((c) => matches(c, method, path)).map((c) => c.body),
  };
};

/** Not now sends the tab to wikipedia.org: answered here, so no test ever loads the real site. */
const WIKIPEDIA = /^https:\/\/www\.wikipedia\.org\/?$/;
const fakeWikipedia = async (page: Page): Promise<string[]> => {
  const visits: string[] = [];
  await page.context().route('https://www.wikipedia.org/**', (route) => {
    visits.push(route.request().url());
    return route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>Wikipedia</title><p>Somewhere else</p>' });
  });
  return visits;
};

const prompt = (page: Page) => page.getByRole('dialog', { name: 'Welcome to EarthQuiz! beta' });
const nameStep = (page: Page) => page.getByRole('dialog', { name: 'Choose your player name' });

/** Join the beta from the prompt: the name step comes next, then the join (with the suggested name). */
const joinFromPrompt = async (page: Page): Promise<string> => {
  await prompt(page).getByRole('button', { name: 'Join the beta' }).click();
  const step = nameStep(page);
  const name = (await step.locator('.beta-name').innerText()).trim();
  await step.getByRole('button', { name: 'Confirm' }).click();
  return name;
};

/** A tester who has already joined (current text), plus anything else in the store. */
const seedJoined = async (page: Page, extra: Record<string, unknown> = {}, termsVersion = 2): Promise<void> => {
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
          ...extraStore,
        }),
      );
    },
    [KEY, extra, termsVersion] as const,
  );
};

// ---- Playing ------------------------------------------------------------------------------------

const questionHeading = (page: Page) => page.locator('.quiz-card h2').first();

const answerByKeyboard = async (page: Page): Promise<void> => {
  await page.waitForTimeout(500);
  const dimension = (await questionHeading(page).innerText()).trim();
  if (dimension === 'Location') {
    await page.locator('.globe-canvas, .world-map').first().waitFor();
    const globe = page.locator('.globe-canvas');
    if (await globe.count()) {
      await globe.focus();
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      await page.keyboard.press('Enter');
    } else {
      await page.locator('.world-map').first().focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
    }
  } else if (dimension === 'Chinese Name') {
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
  } else if (dimension === 'Outline') {
    await page.keyboard.press('Enter');
    await page.getByRole('searchbox', { name: 'Search places' }).waitFor();
    await page.keyboard.type('a');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('Enter');
  } else {
    await page.keyboard.type(dimension === 'Population' || dimension === 'Area' ? '2m' : 'Paris');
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

// ---- Tests --------------------------------------------------------------------------------------

test.describe('beta', () => {
  test('first launch on Home: Home loads behind a see-through welcome that fits 375×548, passes axe, and links to the detail page', async ({ page }) => {
    const api = await mockApi(page);
    await page.goto('/');
    const dialog = prompt(page);
    await expect(dialog).toBeVisible();
    await expect(dialog).toBeFocused();
    await expect(dialog.getByRole('heading', { level: 2, name: 'Welcome to EarthQuiz! beta' })).toBeVisible();
    // The welcome (WM, 10 Dec 2026), word for word, with the agreement in one line under the buttons.
    await expect(dialog.getByRole('heading', { level: 2 })).toHaveText('Welcome to EarthQuiz! beta');
    await expect(dialog.getByRole('listitem')).toHaveText([
      '🌍Play: quick geography games, from pinning places on a map to naming them by shape',
      '📅The Daily: five new questions every day, the same for everyone',
      '🏆Compete: climb the leaderboards or start a league with friends',
      '📖Explore: read up on places and fill your passport with stamps',
    ]);
    await expect(dialog.locator('.welcome-text > p')).toHaveText('You’re one of the first to play, so tell me what you think!');
    await expect(dialog.locator('.welcome-terms')).toHaveText(
      'For adults (18+). By joining the beta test, you agree to the app collecting data on how you play. Data policy',
    );
    await expect(dialog.locator('.welcome-text')).not.toContainText('As a tester');
    await expect(dialog.getByRole('button', { name: 'Not now' })).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Join the beta' })).toBeVisible();
    // Home is drawn behind it, visible but inert: nothing behind can be reached until it's answered.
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
        return r.top >= 0 && r.bottom <= window.innerHeight && r.left >= 0 && r.right <= window.innerWidth;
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
    for (const text of [
      'when you start, plus your answers and score if you post them',
      'Your player name and posted Daily scores appear on leaderboards and in your leagues.',
      'a scrambled version of your IP address is kept for up to 3 days',
      'EarthQuiz doesn’t use cookies. All your progress is stored on your device, along with a key that connects you to your scores. Clearing your browser’s data for this site erases both, so your progress is lost and you can’t get back to your scores.',
      'Your email, exact location, contacts or photos.',
      'Cloudflare counts visits and measures how fast EarthQuiz loads, without cookies.',
      'including games you start but don’t finish and how far you got',
      'when you open a help page or this data policy',
      'Me, and an AI that runs on my own computer to help me spot problems. The AI isn’t given names.',
      'Each day, EarthQuiz also counts how many people who haven’t joined see the welcome window, choose Not now or open this page, with nothing about who they are.',
      'Western Europe',
      'Game records are deleted after 12 months',
      'leave the beta test',
      'Last updated 10 December 2026.',
    ]) {
      await expect(detail).toContainText(text);
    }
    await expect(detail).not.toContainText('@'); // no email address on the page
    expect(await axeViolations(page)).toEqual([]);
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
    await expect.poll(() => api.stored.map((e) => [e.kind, e.what, e.screen, e.beforeJoining])).toEqual([['open', 'policy', 'welcome', true]]);
    expect(api.count('POST', '/api/count/policy')).toBe(1);
  });

  test('the data policy’s Back: to wherever it was opened from, or Home', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page);
    const heading = page.getByRole('heading', { level: 1, name: 'Data policy' });
    const back = page.getByRole('link', { name: 'Back', exact: true });
    // Its own address, opened first: Home.
    await page.goto('/#/beta');
    await expect(heading).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/\/#\/$/);
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    // Awards, for China: back to it.
    await page.goto('/#/results/china');
    await page.locator('.beta-card').getByRole('link', { name: 'Data policy' }).click();
    await expect(heading).toBeVisible();
    await back.click();
    await expect(page).toHaveURL(/#\/results\/china$/);
    await expect(page.locator('.beta-card')).toBeVisible();
  });

  test('a link opened first, then the data policy and Back: the linked screen still shows after joining', async ({ page }) => {
    await mockApi(page);
    await page.goto('/#/learn/world');
    await prompt(page).getByRole('link', { name: 'Data policy' }).click();
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(prompt(page)).toBeVisible();
    await joinFromPrompt(page);
    await expect(page).toHaveURL(/#\/learn\/world$/);
    await expect(page.getByRole('searchbox', { name: /Search/ })).toBeVisible();
  });

  test('help pages and the data policy: each open is recorded for a tester, with the screen it was on', async ({ page }) => {
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/classic/world');
    await page.getByRole('button', { name: 'How scoring works' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await page.goto('/#/results/world');
    await page.locator('.beta-card').getByRole('link', { name: 'Data policy' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Data policy' })).toBeVisible();
    await expect.poll(() => api.stored.map((e) => [e.kind, e.what, e.screen])).toEqual([
      ['open', 'classic', '#/classic/world'],
      ['open', 'policy', 'awards'],
    ]);
    expect(api.count('POST', '/api/count/policy')).toBe(0); // a tester is never counted as a visitor
    expect(api.visits).toEqual([]);
  });

  test('a round left unfinished: its start and how many questions were answered are sent, never the answers', async ({ page }) => {
    test.setTimeout(90_000);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect.poll(() => api.stored.map((e) => e.kind)).toEqual(['start']);
    await answerByKeyboard(page);
    await next(page);
    await answerByKeyboard(page);
    await expect.poll(() => api.stored.filter((e) => e.kind === 'progress').at(-1)?.answered, { timeout: 20_000 }).toBe(2);
    // A reload takes the same round up again.
    await page.reload();
    await page.getByRole('button', { name: /^Resume round/ }).click();
    await expect.poll(() => api.stored.filter((e) => e.kind === 'start').length).toBe(2);
    expect(new Set(api.stored.map((e) => e.roundId)).size).toBe(1);
    expect(api.stored.some((e) => e.kind === 'round')).toBe(false);
    const fields = new Set(api.stored.flatMap((e) => Object.keys(e)));
    expect([...fields].sort()).toEqual(['answered', 'appVersion', 'at', 'device', 'kind', 'mode', 'questions', 'roundId', 'scope']);
  });

  test('Not now: the tab goes to wikipedia.org, only the visit totals are sent and nothing is stored, and the prompt shows again next time', async ({ page }) => {
    const api = await mockApi(page);
    const wikipedia = await fakeWikipedia(page);
    await page.goto('/');
    await prompt(page).getByRole('button', { name: 'Not now' }).click();
    await page.waitForURL(WIKIPEDIA);
    expect(wikipedia).toHaveLength(1);
    await expect.poll(() => api.visits).toEqual(['shown', 'notnow']); // two daily totals, nothing about them
    await page.goto('/');
    await expect(prompt(page)).toBeVisible();
    await expect.poll(() => api.visits).toEqual(['shown', 'notnow', 'shown']);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').beta ?? null)).toBeNull();
    // A screen opened by hand from Home while unanswered stays behind the prompt (Home is drawn instead).
    await page.evaluate(() => (window.location.hash = '#/classic/world/play'));
    await expect(prompt(page)).toBeVisible();
    await expect(page.locator('.quiz-card')).toHaveCount(0);
    expect(api.calls).toEqual([]);
  });

  for (const [label, hash] of [
    ['today’s Daily', `#/daily/world/${TODAY}`],
    ['Learn', '#/learn/world'],
    ['a league', '#/league/world/FRND42'],
    ['a game', '#/silhouette/world'],
  ] as const) {
    test(`a link to ${label}, opened first: asks like any first launch (nothing sent), and shows the screen after joining`, async ({ page }) => {
      const api = await mockApi(page);
      await page.goto(`/${hash}`);
      // The welcome, over Home (inert); the linked screen waits behind the question.
      await expect(prompt(page)).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
      await expect(page.locator('nav.mode-tiles')).toBeVisible();
      await page.waitForTimeout(1000);
      expect(api.calls).toEqual([]);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').beta ?? null)).toBeNull();
      await joinFromPrompt(page);
      await expect(prompt(page)).toHaveCount(0);
      // A Daily link shows Home with the Daily's own dialog (WM, 10 Dec 2026), not a screen of its own.
      if (hash.startsWith('#/daily')) await expect(page.getByRole('dialog', { name: 'Today’s Daily' })).toBeVisible();
      else if (hash.startsWith('#/learn')) await expect(page.getByRole('searchbox', { name: /Search/ })).toBeVisible();
      else if (hash.startsWith('#/league')) await expect(page.getByRole('list', { name: /today’s Daily, World/ })).toBeVisible();
      else await expect(page.getByRole('button', { name: 'How it works' })).toBeVisible();
      expect(page.url()).toContain(hash);
      expect(api.count('POST', '/api/beta/join')).toBe(1);
      await expect(nameStep(page)).toHaveCount(0); // the name was asked for while joining
    });
  }

  test('Not now while the app is still loading: a file cut off by leaving doesn’t reload the app instead', async ({ page }) => {
    const api = await mockApi(page);
    await fakeWikipedia(page);
    await page.goto('/');
    await expect(prompt(page)).toBeVisible();
    // Leaving cancels files still on their way: to the app that looks like one it couldn't load.
    await prompt(page)
      .getByRole('button', { name: 'Not now' })
      .evaluate((button: HTMLButtonElement) => {
        button.click();
        window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
      });
    await page.waitForURL(WIKIPEDIA);
    expect(api.calls).toEqual([]);
  });

  test('a link opened first, then Not now: the tab goes to wikipedia.org, nothing sent or stored', async ({ page }) => {
    const api = await mockApi(page);
    await fakeWikipedia(page);
    await page.goto(`/#/daily/world/${TODAY}`);
    await prompt(page).getByRole('button', { name: 'Not now' }).click();
    await page.waitForURL(WIKIPEDIA);
    expect(api.calls).toEqual([]);
  });

  test('someone who joined from a link before links asked: still picks a name first, in Results and the Boards', async ({ page }) => {
    await seedJoined(page, { beta: { key: KEY, playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: 2, acceptedAt: '2026-12-08T09:00:00.000Z', joinedVia: 'deeplink', nameUnchosen: true } });
    const api = await mockApi(page);
    await page.goto('/#/boards/world');
    const step = nameStep(page);
    await expect(step).toBeVisible();
    await expect(step.locator('.beta-name')).toHaveText('Amber Heron 27');
    await page.keyboard.press('Escape');
    await expect(step).toBeVisible(); // required
    await step.getByRole('button', { name: 'Use my own name' }).click();
    await step.getByRole('textbox', { name: /Your own name/ }).fill('Mei');
    await step.getByRole('button', { name: 'Use this name' }).click();
    await expect(step).toHaveCount(0);
    expect(api.bodies('PATCH', '/api/player')).toEqual([{ name: 'Mei', nameKind: 'own' }]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.nameUnchosen ?? null)).toBeNull();
    await page.goto('/#/results/world');
    await expect(page.locator('.beta-card').getByRole('button', { name: 'leave the beta test', exact: true })).toBeVisible();
    await expect(nameStep(page)).toHaveCount(0);
  });

  test('Join: a device key and a made-up name; a finished round is sent as a record of play', async ({ page }) => {
    test.setTimeout(150_000);
    const api = await mockApi(page);
    await page.goto('/');
    await prompt(page).getByRole('button', { name: 'Join the beta' }).click();
    // Choosing a name comes before joining: nothing is sent until then.
    const step = nameStep(page);
    await expect(step).toBeFocused();
    await expect(step).toContainText('It’s shown on the boards and in leagues. You can change it later in Awards.');
    expect(api.calls).toEqual([]);
    expect(await axeViolations(page)).toEqual([]);
    await page.setViewportSize({ width: 375, height: 548 });
    const inView = await step.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return r.top >= 0 && r.bottom <= window.innerHeight;
    });
    expect(inView).toBe(true);
    await shoot(page, 'join-name');
    const first = (await step.locator('.beta-name').innerText()).trim();
    await step.getByRole('button', { name: 'Pick another' }).click();
    await expect(step.locator('.beta-name')).not.toHaveText(first);
    // Own name: the server's rules are shown when it says no.
    await step.getByRole('button', { name: 'Use my own name' }).click();
    await step.getByRole('textbox', { name: /Your own name/ }).fill('Rude Name');
    await step.getByRole('button', { name: 'Confirm' }).click();
    await expect(step.getByRole('alert')).toHaveText('That name can’t be used. Try another.');
    await step.getByRole('button', { name: 'Use a made-up name' }).click();
    const chosen = (await step.locator('.beta-name').innerText()).trim();
    await step.getByRole('button', { name: 'Confirm' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    expect(api.count('POST', '/api/beta/join')).toBe(2);
    const join = api.calls.filter((c) => c.path === '/api/beta/join')[1];
    expect(join.body).toMatchObject({ name: chosen });
    expect(join.path).toBe('/api/beta/join');
    expect(join.auth).toMatch(/^Device [A-Za-z0-9_-]{43}$/);
    expect(join.body).toMatchObject({ nameKind: 'madeup', termsVersion: 2 });
    expect((join.body as { name: string }).name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ [1-9]\d$/);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta);
    expect(stored).toMatchObject({ playerId: '42', termsVersion: 2, key: join.auth!.slice('Device '.length) });

    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playRound(page);
    await expect(page.getByRole('heading', { name: /\/ 25,000/ })).toBeVisible();
    await expect.poll(() => api.stored.filter((e) => e.kind === 'round').length).toBe(1);
    // Its start, its progress and its end, all under one id.
    expect(api.stored[0].kind).toBe('start');
    expect(new Set(api.stored.map((e) => e.roundId)).size).toBe(1);
    const events = { events: api.stored.filter((e) => e.kind === 'round') };
    expect(events.events[0]).toMatchObject({ kind: 'round', mode: 'classic', scope: 'world', max: 25000, questions: 5 });
    expect(events.events[0].seconds).toBeGreaterThan(0);
    expect(['phone', 'tablet', 'desktop']).toContain(events.events[0].device);
    expect(String(events.events[0].appVersion)).toMatch(/^\d+\.\d+\.\d+/);
    expect(api.calls.slice(api.calls.indexOf(join)).every((c) => c.auth === join.auth)).toBe(true); // from the join on, one key
    // Sent once: nothing left queued.
    expect(await page.evaluate(() => localStorage.getItem('geofusion-beta-events'))).toBeNull();
  });

  test('offline: records of play wait in a queue and go on the next visit', async ({ page }) => {
    test.setTimeout(150_000);
    await seedJoined(page);
    const api = await mockApi(page);
    api.eventsOffline.value = true;
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playRound(page);
    await expect(page.getByRole('heading', { name: /\/ 25,000/ })).toBeVisible();
    await expect.poll(() => api.count('POST', '/api/events')).toBeGreaterThan(0); // tried, failed
    const queued = await page.evaluate(() => (JSON.parse(localStorage.getItem('geofusion-beta-events') ?? '[]') as Array<{ kind: string }>).map((e) => e.kind));
    expect(queued.sort()).toEqual(['progress', 'round', 'start']);
    expect(api.stored).toEqual([]);
    api.eventsOffline.value = false;
    await page.reload();
    await expect.poll(() => api.stored.length).toBe(3);
    expect(api.stored.find((e) => e.kind === 'round')).toMatchObject({ mode: 'classic' });
    await expect.poll(() => page.evaluate(() => localStorage.getItem('geofusion-beta-events'))).toBeNull();
  });

  test('own name: a refused change, then back to the own name, still posts (no "not one of the made-up names")', async ({ page }) => {
    // The bug (WM, 10 Dec 2026): a tester who joined with their own name tried another when posting, got
    // "once a day", went back to their name and was told it wasn't a made-up name, so couldn't post.
    test.setTimeout(180_000);
    await seedJoined(page, { beta: { key: KEY, playerId: '42', name: 'Mei', nameKind: 'own', termsVersion: 2, acceptedAt: '2026-12-08T09:00:00.000Z' } });
    const api = await mockApi(page);
    await page.goto(`/#/daily/world/${TODAY}/play`);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playRound(page);
    await page.getByRole('button', { name: 'Post your score to the Leaderboard' }).click();
    const sheet = page.getByRole('dialog', { name: 'Post your score to the Leaderboard' });
    await expect(sheet.locator('.beta-name')).toHaveText('Mei');
    await sheet.getByRole('button', { name: 'Use my own name' }).click();
    await sheet.getByRole('textbox', { name: /Your own name/ }).fill('Mei Tomorrow');
    await sheet.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(sheet.getByRole('alert')).toHaveText('You can change your name once a day. Try again tomorrow.');
    await sheet.getByRole('button', { name: 'Use a made-up name' }).click();
    await expect(sheet.locator('.beta-name')).toHaveText('Mei');
    await sheet.getByRole('button', { name: 'Post', exact: true }).click();
    await expect.poll(() => api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    // Mei is still an own name: nothing more to send, and never as a made-up name.
    expect(api.bodies('PATCH', '/api/player')).toEqual([{ name: 'Mei Tomorrow', nameKind: 'own' }]);
  });

  test('the Daily: the clock starts once at question 1 (kept over a reload), five answers are posted, and the result shows', async ({ page }) => {
    test.setTimeout(180_000);
    await seedJoined(page);
    const api = await mockApi(page);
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
    await expect(page.getByRole('heading', { name: /\/ 25,000/ })).toBeVisible();
    expect(api.count('POST', /\/start$/)).toBe(1);
    // A records-of-play event for the Daily too.
    await expect.poll(() => api.count('POST', '/api/events')).toBeGreaterThan(0);
    const events = (api.bodies('POST', '/api/events') as Array<{ events: Array<{ mode: string }> }>).flatMap((b) => b.events);
    expect(events.map((e) => e.mode)).toContain('daily');

    // Never automatic.
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(0);
    const postButton = page.getByRole('button', { name: 'Post your score to the Leaderboard' });
    await expect(postButton).toBeVisible();
    // Post is the one highlighted; Copy result is plain (WM, 9 Dec 2026).
    await expect(postButton).toHaveClass(/\bprimary\b/);
    await expect(page.getByRole('button', { name: 'Copy result' })).toHaveClass(/\bsecondary\b/);
    await shoot(page, 'daily-summary-post');
    await postButton.click();
    const sheet = page.getByRole('dialog', { name: 'Post your score to the Leaderboard' });
    await expect(sheet).toContainText('Amber Heron 27');
    // The two name links stand apart (WM, 9 Dec 2026: they ran together, "Pick anotherUse my own name",
    // because the Daily page didn't load the beta styles).
    const another = await sheet.getByRole('button', { name: 'Pick another' }).boundingBox();
    const own = await sheet.getByRole('button', { name: 'Use my own name' }).boundingBox();
    expect(own!.y >= another!.y + another!.height || own!.x - (another!.x + another!.width) >= 12).toBe(true);
    await sheet.getByRole('button', { name: 'Use my own name' }).click();
    await sheet.getByRole('textbox', { name: /Your own name/ }).fill('Rude Name');
    await sheet.getByRole('button', { name: 'Post', exact: true }).click();
    await expect(sheet.getByRole('alert')).toHaveText('That name can’t be used. Try another.');
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(0);
    await sheet.getByRole('button', { name: 'Use a made-up name' }).click();
    await sheet.getByRole('button', { name: 'Post', exact: true }).click();

    await expect.poll(() => api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    const [post] = api.bodies('POST', `/api/daily/world/${TODAY}`) as Array<{ startId: string; dataVersion: string; answers: Array<{ dimension: string; input: Record<string, unknown>; hintUsed: boolean; seconds: number }> }>;
    expect(post.startId).toBe('S1');
    expect(post.dataVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(post.answers).toHaveLength(5);
    for (const answer of post.answers) {
      expect(answer.dimension).toMatch(/^(outline|location|capital|population|area|chineseName)$/);
      // As given: one field, or for a number the text as typed and the number read from it.
      expect(Object.keys(answer.input).sort()).toEqual(/^(population|area)$/.test(answer.dimension) ? ['number', 'text'] : [expect.any(String)]);
      expect(answer.seconds).toBeGreaterThanOrEqual(0);
      expect(answer.seconds).toBeLessThan(90);
    }
    const byDimension = Object.fromEntries(post.answers.map((a) => [a.dimension, a.input]));
    if (byDimension.location) expect(byDimension.location.point).toHaveLength(2);
    if (byDimension.capital) expect(byDimension.capital.text).toBe('Paris');
    if (byDimension.population) expect(byDimension.population).toEqual({ text: '2m', number: 2_000_000 });

    const result = page.getByRole('dialog', { name: /Today’s Daily · World/ });
    await expect(result).toContainText('You beat 64% of players today (World #12)');
    await expect(result.locator('.board-list').first().locator('li')).toHaveCount(10);
    await expect(result.locator('.board-own')).toContainText('Amber Heron 27');
    await expect(result.getByRole('link', { name: 'See all the boards' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'daily-after-posting');
    await result.getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('.post-result')).toContainText('You beat 64% of players today (World #12)');

    // Already posted: the stored result, no second post.
    await page.reload();
    await expect(page.locator('.post-result')).toContainText('You beat 64% of players today (World #12)');
    await expect(page.getByRole('button', { name: 'Post your score to the Leaderboard' })).toHaveCount(0);
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
  });

  for (const [why, startId, note, short] of [
    ['took too long', 'S1', 'Took a while? Games that take too long don’t go on the board, so everyone’s playing the same game.', 'Took a while?'],
    ['started offline', undefined, 'No connection when you started, so this one’s off the board. Your score still counts on your Results.', 'No connection when you started'],
  ] as const) {
  test(`an untimed Daily says why it isn’t on the board (${why})`, async ({ page }) => {
    // Daily #1 (1 Dec 2026), finished and posted earlier: the stored result is shown.
    const results = ['outline', 'capital', 'area', 'population', 'location'].map((dimension) => ({
      dimension, rawScore: 3000, finalScore: 3000, hintUsed: false, isCorrect: true, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'Close',
    }));
    await seedJoined(page, {
      dailies: {
        'world:2026-12-01': {
          scope: 'world', day: '2026-12-01', number: 1,
          dimensions: ['outline', 'capital', 'area', 'population', 'location'], unitIds: ['CHE', 'THA', 'SVK', 'SRB', 'MAR'],
          scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: '2026-12-01T10:00:00.000Z', results, ...(startId ? { startId } : {}),
          post: { score: 15000, max: 25000, perQuestion: [3000, 3000, 3000, 3000, 3000], untimed: true, rank: null, of: 12, beatPercent: null },
        },
      },
    });
    const api = await mockApi(page);
    await page.goto('/#/daily/world/2026-12-01');
    await expect(page.locator('.post-result')).toContainText(note);
    await page.getByRole('button', { name: 'Today’s board' }).click();
    await expect(page.getByRole('dialog')).toContainText(short);
    expect(api.count('POST', /\/api\/daily\//)).toBe(0);
  });
  }

  test('a Daily posted before (409 already_posted): the first result is shown and kept', async ({ page }) => {
    const results = ['outline', 'capital', 'area', 'population', 'location'].map((dimension) => ({
      dimension, rawScore: 3000, finalScore: 3000, hintUsed: false, isCorrect: true, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'Close',
    }));
    const answers = ['outline', 'capital', 'area', 'population', 'location'].map((dimension) => ({ dimension, input: { text: 'Paris' }, hintUsed: false, seconds: 5 }));
    await seedJoined(page, {
      dailies: {
        [`world:${TODAY}`]: {
          scope: 'world', day: TODAY, number: 8,
          dimensions: ['outline', 'capital', 'area', 'population', 'location'], unitIds: ['CHE', 'THA', 'SVK', 'SRB', 'MAR'],
          scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: new Date().toISOString(), results, answers, startId: 'S1',
        },
      },
    });
    const api = await mockApi(page, { post: { already: { score: 21000, max: 25000, perQuestion: [5000, 4000, 4000, 4000, 4000], untimed: false, rank: 3, of: 40, beatPercent: 93 } } });
    await page.goto(`/#/daily/world/${TODAY}`);
    await page.getByRole('button', { name: 'Post your score to the Leaderboard' }).click();
    await page.getByRole('dialog', { name: 'Post your score to the Leaderboard' }).getByRole('button', { name: 'Post', exact: true }).click();
    await expect(page.locator('.post-result')).toContainText('You beat 93% of players today (World #3)');
    expect(api.count('POST', `/api/daily/world/${TODAY}`)).toBe(1);
    expect(await page.evaluate((day) => JSON.parse(localStorage.getItem('geofusion-v3')!).dailies[`world:${day}`].post.score, TODAY)).toBe(21000);
  });

  test('Boards: today’s Daily, this week, and leagues (create, join by code, open, leave)', async ({ page, context, browserName }) => {
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/results/world');
    // The Boards have a section of their own at the top of Achievements, above Level (WM, 9 Dec 2026).
    await expect(page.getByRole('heading', { level: 2, name: 'This beta test' })).toBeVisible();
    const order = await page.evaluate(() => [...document.querySelectorAll('main h2')].map((h) => h.textContent));
    expect(order[0]).toBe('Leaderboards');
    expect(order.indexOf('This beta test')).toBeGreaterThan(order.indexOf('Leaderboards'));
    await expect(page.locator('#results-beta').locator('xpath=ancestor::section').getByRole('button', { name: 'Leaderboards' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Leaderboards' }).click();
    await expect(page).toHaveURL(/#\/boards\/world$/);
    // Called Leaderboards, as the button says (WM, 9 Dec 2026; was Boards).
    await expect(page.getByRole('heading', { name: 'Leaderboards', level: 1 })).toBeAttached();
    await expect(page.locator('.site-title')).toHaveText('Leaderboards');
    const today = page.getByRole('list', { name: 'Today’s Daily, World' });
    await expect(today.locator('li')).toHaveCount(12);
    await expect(today.locator('.board-me')).toContainText('Amber Heron 27');
    expect(api.calls.find((c) => c.path === `/api/board/daily/world/${TODAY}`)?.auth).toBe(`Device ${KEY}`);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'boards');
    // 中国 from the top bar's switch.
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
    await expect(page).toHaveURL(/#\/boards\/china$/);
    await expect.poll(() => api.count('GET', `/api/board/daily/china/${TODAY}`)).toBe(1);

    await page.getByRole('button', { name: 'This week' }).click();
    await expect(page.getByRole('heading', { name: 'This week · Daily points' })).toBeVisible();
    await page.getByRole('button', { name: 'Streak' }).click();
    await expect(page.getByRole('list', { name: 'This week, Streak' })).toContainText('4 days');
    expect(api.calls.some((c) => /^\/api\/board\/week\/streak$/.test(c.path))).toBe(true);

    await page.getByRole('button', { name: 'Leagues' }).click();
    await expect(page.getByText('No leagues yet.')).toBeVisible();
    // The name and code boxes: nearly full width, 16 px text, ink on the box in light and dark.
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      for (const label of [/Start a league/, /Join a league/]) {
        const box = page.getByRole('textbox', { name: label });
        const look = await box.evaluate((el) => {
          const style = getComputedStyle(el);
          const main = el.closest('main')!.getBoundingClientRect();
          return { share: el.getBoundingClientRect().width / main.width, size: parseFloat(style.fontSize), color: style.color, background: style.backgroundColor };
        });
        expect(look.share, `${scheme} width`).toBeGreaterThan(0.6);
        expect(look.size).toBeGreaterThanOrEqual(16);
        expect(look.color).not.toBe(look.background);
      }
    }
    await page.getByRole('textbox', { name: /Start a league/ }).fill('Friday quiz night');
    expect(await axeViolations(page)).toEqual([]);
    await page.emulateMedia({ colorScheme: 'light' });
    await shoot(page, 'boards-leagues');
    await page.getByRole('textbox', { name: /Start a league/ }).fill('');
    await page.getByRole('textbox', { name: /Start a league/ }).fill('Office');
    await page.getByRole('button', { name: 'Create' }).click();
    await expect(page.locator('.league-created')).toContainText('K7QX2M');
    await expect(page.getByRole('link', { name: 'Office' })).toBeVisible();
    if (browserName === 'chromium') {
      await page.locator('.league-created').getByRole('button', { name: 'Copy code' }).click();
      await expect(page.locator('.league-created')).toContainText('Code copied.');
    }
    // A wrong code says so; the right one opens the league.
    await page.getByRole('textbox', { name: /Join a league/ }).fill('nope12');
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page.getByRole('alert')).toHaveText('No league has that code.');
    await page.getByRole('textbox', { name: /Join a league/ }).fill('frnd-42');
    await expect(page.getByRole('textbox', { name: /Join a league/ })).toHaveValue('FRND42');
    await page.getByRole('button', { name: 'Join', exact: true }).click();
    await expect(page).toHaveURL(/#\/league\/china\/FRND42$/);
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: 'World' }).click();
    await expect(page).toHaveURL(/#\/league\/world\/FRND42$/);
    const leagueToday = page.getByRole('list', { name: /Friday quiz, today’s Daily, World/ });
    await expect(leagueToday.locator('li')).toHaveCount(3);
    await expect(leagueToday.locator('li').nth(2)).toContainText('(untimed)');
    await expect(leagueToday.locator('.board-clock svg')).toHaveCount(1);
    expect(await axeViolations(page)).toEqual([]);
    await shoot(page, 'league');
    await page.getByRole('button', { name: 'Leave this league' }).click();
    await page.getByRole('alertdialog', { name: 'Leave this league?' }).getByRole('button', { name: 'Leave', exact: true }).click();
    await expect(page).toHaveURL(/#\/boards\/world$/);
    expect(api.count('DELETE', '/api/league/FRND42/me')).toBe(1);
  });

  test('Results: the tester’s name and changing it; the server’s rules are shown on error', async ({ page }) => {
    await seedJoined(page);
    const api = await mockApi(page);
    await page.goto('/#/results/world');
    const card = page.locator('.beta-card');
    await expect(card).toContainText('You’re in the beta test as Amber Heron 27.');
    await shoot(page, 'results-beta', () => card.evaluate((el) => el.scrollIntoView({ block: 'center' })));
    await card.getByRole('button', { name: 'Change name' }).click();
    const sheet = page.getByRole('dialog', { name: 'Change your name' });
    const suggested = (await sheet.locator('.beta-name').innerText()).trim();
    await sheet.getByRole('button', { name: 'Pick another' }).click();
    await sheet.getByRole('button', { name: 'Use my own name' }).click();
    await sheet.getByRole('textbox', { name: /Your own name/ }).fill('rude word');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(sheet.getByRole('alert')).toHaveText('That name can’t be used. Try another.');
    await sheet.getByRole('textbox', { name: /Your own name/ }).fill('Mei');
    await sheet.getByRole('button', { name: 'Save' }).click();
    await expect(card).toContainText('You’re in the beta test as Mei.');
    expect(api.bodies('PATCH', '/api/player').at(-1)).toEqual({ name: 'Mei', nameKind: 'own' });
    expect(suggested).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+ \d\d$/);
  });

  test('the "beta" mark beside EarthQuiz: on Play only, and it opens the beta test part of Awards', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page);
    await page.goto('/');
    const mark = page.locator('.site-bar').getByRole('link', { name: 'The beta test' });
    await expect(mark).toHaveText('beta');
    await shoot(page, 'home-beta-mark');
    await mark.click();
    await expect(page).toHaveURL(/#\/results\/world\/beta$/);
    const heading = page.getByRole('heading', { level: 2, name: 'This beta test' });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    // Not on any other screen, Achievements included.
    await expect(page.locator('.beta-mark')).toHaveCount(0);
    await page.goto('/#/learn/world');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.locator('.beta-mark')).toHaveCount(0);
    await page.goto('/#/china');
    await expect(page.locator('.site-bar').getByRole('link', { name: 'The beta test' })).toHaveAttribute('href', '#/results/china/beta');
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
    await page.goto('/#/results/world');
    await page.locator('.beta-card').getByRole('button', { name: 'leave the beta test', exact: true }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Leave the beta test?' });
    await expect(confirm).toContainText(
      'This deletes everything: your scores, name, leagues and records of play on the server, and all your progress on this device. You’ll start again from the beginning. This can’t be undone.',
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
    await page.goto('/');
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
    // Then the link's own dialog, offering the Daily (WM, 10 Dec 2026): the only one left.
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(page.getByRole('dialog', { name: 'Today’s Daily' })).toBeVisible();
    expect(api.count('POST', '/api/beta/join')).toBe(1);
  });

  test('Leave the beta while offline: nothing is deleted anywhere, and it says so', async ({ page }) => {
    await seedJoined(page, { xp: 900 });
    const api = await mockApi(page, { leave: 'offline' });
    await page.goto('/#/results/world');
    const before = await page.evaluate(() => localStorage.getItem('geofusion-v3'));
    await page.locator('.beta-card').getByRole('button', { name: 'leave the beta test', exact: true }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Leave the beta test?' });
    await confirm.getByRole('button', { name: 'Leave and delete everything' }).click();
    await expect(confirm.getByRole('alert')).toHaveText('Couldn’t reach EarthQuiz. Nothing has been deleted; try again when you’re online.');
    expect(api.count('DELETE', '/api/player')).toBe(1);
    expect(await page.evaluate(() => localStorage.getItem('geofusion-v3'))).toBe(before);
    await confirm.getByRole('button', { name: 'Stay' }).click();
    await expect(page.locator('.beta-card')).toContainText('You’re in the beta test as Amber Heron 27.');
  });

  test('a newer beta text: asked again (with Leave offered), nothing sent until accepted', async ({ page }) => {
    test.setTimeout(120_000);
    await seedJoined(page, {}, 1);
    const api = await mockApi(page);
    await page.goto('/');
    const dialog = page.getByRole('dialog', { name: 'EarthQuiz beta update' });
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.welcome-text')).toContainText('What’s new');
    await expect(dialog.getByRole('listitem')).toHaveCount(3);
    await expect(dialog.getByRole('listitem').first()).toHaveText('The app now also records rounds you start but don’t finish, and how far you got.');
    await expect(dialog.locator('.welcome-text')).toContainText('As a tester, the app records how you play');
    await expect(page.getByRole('button', { name: 'Leave the beta' })).toBeVisible();
    expect(await axeViolations(page)).toEqual([]);
    // Reading the data policy first sends nothing either (they're in the beta, so nothing is counted as a visitor's).
    await dialog.getByRole('link', { name: 'Data policy' }).click();
    await expect(page.getByRole('heading', { level: 1, name: 'Data policy' })).toBeVisible();
    await page.getByRole('link', { name: 'Back', exact: true }).click();
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(/\/#\/$/); // where they were, not Awards
    expect(api.calls).toEqual([]);
    expect(api.visits).toEqual([]);
    await page.getByRole('button', { name: 'Stay in the beta' }).click();
    // Accepted: that they read it is now in their history.
    await expect.poll(() => api.stored.map((e) => [e.kind, e.what, e.screen, e.beforeJoining ?? false])).toEqual([['open', 'policy', 'changed', false]]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('nav.mode-tiles')).toBeVisible();
    expect(api.bodies('POST', '/api/beta/accept')).toEqual([{ termsVersion: 2 }]);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta.termsVersion)).toBe(2);
  });

  for (const [label, failure, message, tries] of [
    ['without a connection', 'offline', 'Couldn’t reach EarthQuiz. Check your connection and try again.', 2],
    ['while Cloudflare is failing', 'cloudflare-503', 'Something went wrong on EarthQuiz’s side. Try again later.', 2],
    ['while the beta is closed', 503, 'The beta is closed.', 1],
  ] as const) {
    test(`joining ${label}: says so, lets nobody in, and works later with the same key`, async ({ page }) => {
      const options: Parameters<typeof mockApi>[1] = { join: failure };
      const api = await mockApi(page, options);
      await page.goto('/');
      await joinFromPrompt(page);
      const step = nameStep(page);
      await expect(step.getByRole('alert')).toHaveText(message);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').beta ?? null)).toBeNull();
      expect(api.count('POST', '/api/beta/join')).toBe(tries);
      // Still outside: nothing behind can be reached, whatever address is tried.
      await page.evaluate(() => (window.location.hash = '#/classic/world/play'));
      await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
      await expect(page.locator('.quiz-card')).toHaveCount(0);
      options.join = 'ok';
      await step.getByRole('button', { name: 'Confirm' }).click();
      await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta?.playerId)).toBe('42');
      await expect(page.locator('.join-overlay')).toHaveCount(0);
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
    await page.goto('/');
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
    await page.goto('/');
    await expect(prompt(page)).toBeVisible();
    await expect(page.locator('.beta-behind')).toHaveAttribute('inert', '');
  });

  test('export and import: at the bottom of Awards, and no longer in Classic', async ({ page }) => {
    await seedJoined(page);
    await mockApi(page);
    await page.goto('/#/results/world');
    const card = page.locator('main.results > section').last();
    await expect(card.getByRole('heading', { name: 'Back up your progress' })).toBeVisible();
    // Export: the file holds this device's progress.
    const [download] = await Promise.all([page.waitForEvent('download'), card.getByRole('button', { name: 'Export progress' }).click()]);
    expect(download.suggestedFilename()).toMatch(/^earthquiz-progress-\d{4}-\d\d-\d\d\.json$/);
    const saved = JSON.parse(await readFile((await download.path())!, 'utf8'));
    await expect(card.getByRole('status')).toHaveText('Progress exported.');
    // A file that isn't one of ours: says so, and nothing changes.
    const choose = (text: string) => card.locator('input[type="file"]').setInputFiles({ name: 'p.json', mimeType: 'application/json', buffer: Buffer.from(text) });
    await choose('{}');
    await expect(card.getByRole('status')).toHaveText('That isn’t an EarthQuiz progress file.');
    // Import: Awards shows the imported progress straight away.
    const totalXp = page.locator('.results-stats').first().locator('dd').first();
    await expect(totalXp).not.toHaveText('4,321');
    await choose(JSON.stringify({ ...saved, xp: 4321 }));
    await expect(card.getByRole('status')).toHaveText('Progress imported.');
    await expect(totalXp).toHaveText('4,321');
    expect(await axeViolations(page)).toEqual([]);
    await page.goto('/#/classic/world');
    await page.getByRole('button', { name: 'Progress and data' }).click();
    await expect(page.getByRole('dialog').getByRole('heading', { name: 'About the data' })).toBeVisible();
    await expect(page.getByText('Export progress')).toHaveCount(0);
  });

  test('an imported backup whose key the server no longer knows drops the beta', async ({ page }, info) => {
    test.skip(isPhone(info), 'the import control is the same on every profile; desktop is enough');
    await seedJoined(page);
    const calls: string[] = [];
    await page.context().route('**/api/**', (route) => {
      calls.push(new URL(route.request().url()).pathname);
      return route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'not_joined', message: 'Not in the beta.' }) });
    });
    await page.goto('/#/results/world');
    const file = JSON.stringify({ app: 'geofusion', version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, beta: { key: 'o'.repeat(43), playerId: '9', name: 'Old Name 10', nameKind: 'madeup', termsVersion: 2, acceptedAt: '2026-12-01T00:00:00Z' } });
    await page.locator('input[type="file"]').setInputFiles({ name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(file) });
    await expect.poll(() => calls[0]).toBe('/api/beta/me');
    await expect(prompt(page)).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta ?? null)).toBeNull();
    // Dropped, not joined again from the screen it was on: only the join window's anonymous total is added to.
    await expect.poll(() => calls).toEqual(['/api/beta/me', '/api/count/shown']);
  });
});
