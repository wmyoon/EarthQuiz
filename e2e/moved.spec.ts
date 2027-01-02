// One copy plays (WM, 27 Dec 2026): an account is played in one copy of EarthQuiz at a time. The copy that imports a
// progress file takes its account; the copy the file came from then shows where to play, and nothing else (the layout
// WM chose: the app's own page, with no tabs). On an iPhone that is Safari, once the file is in the app on the Home
// Screen. There is no server here: /api/* is answered by a mock that follows src/api/contract.ts.
//
// The import itself (the file's account taken, and the window that says so) is in e2e/beta.spec.ts, with the imports.
import { readFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import type { Page, Request, Route } from '@playwright/test';
import { BETA_TERMS_VERSION, MOVE_HEADER, MOVED_MESSAGE } from '../src/api/contract';
import { expect, mutedTest as test } from './fixtures';
import { expectMainOnRight } from './layout';

const KEY = 'k'.repeat(43);
const ME = { playerId: '42', name: 'Amber Heron 27', nameKind: 'madeup', termsVersion: BETA_TERMS_VERSION };
const FRIDAY = { code: 'FRND42', name: 'Friday quiz', members: 4 };
/** When the account went, and how far this copy's progress goes: the page says both as days. */
const MOVED_AT = '2026-12-27T19:40:00.000Z';
const LAST_PLAYED = '2026-12-26T08:15:00.000Z';
const TO_HOME = { at: MOVED_AT, home: true };
const ELSEWHERE = { at: MOVED_AT, home: false };

// The day after: a date from an earlier year is written with its year (src/beta/movedWords.ts), so on the real clock
// these words would change each New Year.
test.beforeEach(({ page }) => page.clock.install({ time: new Date('2026-12-28T12:00:00Z') }));

const axeViolations = async (page: Page): Promise<string[]> => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
};

type Server = {
  /** Read on each request. Where the account is played now, as the server tells a copy left behind; null: here. */
  moved: { at: string; home: boolean } | null;
  /** The count the server holds: each taking adds one. */
  moves: number;
  /** The account has no name yet: a league can't be joined until it has one. */
  unnamed?: boolean;
  /** Taking the account fails as if offline. */
  claimOffline?: boolean;
};
type Call = { method: string; path: string; auth: string | null; move: string | null; body: unknown };

/** A joined tester with a little progress, in a copy that doesn't yet know its account has gone (or does: `beta`). */
const seed = (page: Page, beta: Record<string, unknown> = {}): Promise<void> =>
  page.addInitScript(
    ([key, me, extra, at]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({
          version: 3,
          savedAt: '2026-12-26T08:16:00.000Z',
          scopes: { world: {}, china: {} },
          xp: 1200,
          xpCurve: 2,
          history: [{ mode: 'classic', scope: 'world', at, score: 3, total: 5, xp: 0 }],
          beta: { key, ...me, acceptedAt: '2026-12-08T09:00:00.000Z', ...extra },
          settings: { dailyHelp: 'seen' },
        }),
      );
    },
    [KEY, ME, beta, LAST_PLAYED] as const,
  );

/** The server: it knows where the account is, tells a copy left behind, and refuses what such a copy may not do. */
const mockApi = async (page: Page, server: Server): Promise<Call[]> => {
  const calls: Call[] = [];
  const json = (route: Route, status: number, body: unknown) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => undefined);
  await page.context().route('**/api/**', async (route: Route, request: Request) => {
    const path = new URL(request.url()).pathname;
    const method = request.method();
    let body: unknown;
    try {
      body = request.postDataJSON();
    } catch {
      body = request.postData();
    }
    if (/^\/api\/count\//.test(path)) return json(route, 200, { counted: true });
    calls.push({ method, path, auth: request.headers().authorization ?? null, move: request.headers()[MOVE_HEADER.toLowerCase()] ?? null, body });
    const behind = server.moved && Number(request.headers()[MOVE_HEADER.toLowerCase()] ?? 0) < server.moves;
    if (method === 'GET' && path === '/api/beta/me') return json(route, 200, { ...ME, name: server.unnamed ? '' : ME.name, ...(behind ? { moved: server.moved } : {}) });
    if (method === 'POST' && path === '/api/beta/claim') {
      if (server.claimOffline) return route.abort('internetdisconnected');
      server.moves += 1;
      server.moved = { at: new Date().toISOString(), home: (body as { home: boolean }).home };
      return json(route, 200, { ...ME, moves: server.moves });
    }
    if (method === 'GET' && path === '/api/league/FRND42/invite') return json(route, 200, { ...FRIDAY, joined: false });
    if (method === 'GET' && /^\/api\/league\/[A-Z0-9]{6}\/invite$/.test(path)) return json(route, 404, { error: 'not_found', message: 'No league has that code.' });
    if (method === 'PATCH' && path === '/api/player') {
      if (behind && !server.unnamed) return json(route, 409, { moved: server.moved, error: 'moved', message: MOVED_MESSAGE });
      server.unnamed = false;
      return json(route, 200, { ...ME, ...(body as { name: string; nameKind: string }) });
    }
    if (method === 'POST' && path === '/api/league/join') {
      if (server.unnamed) return json(route, 409, { error: 'name_needed', message: 'Choose a player name first.' });
      return json(route, 200, { ...FRIDAY, players: [], day: '2026-12-28', today: { world: [], china: [] }, week: { world: [], china: [] } });
    }
    if (method === 'GET' && path === '/api/leagues/me') return json(route, 200, { leagues: [] });
    // Anything else a copy left behind sends is refused, and it is told where the account went.
    if (behind) return json(route, 409, { moved: server.moved, error: 'moved', message: MOVED_MESSAGE });
    if (method === 'POST' && path === '/api/events') return json(route, 200, { stored: (body as { events: unknown[] }).events.length });
    return json(route, 200, ME);
  });
  return calls;
};

/** What is waiting to be recorded is sent now, as it is when a connection comes back. */
const sendNow = (page: Page) => page.evaluate(() => void window.dispatchEvent(new Event('online')));
const beta = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).beta as Record<string, unknown>);
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const title = (page: Page) => page.getByRole('heading', { level: 1 });
const card = (page: Page) => page.locator('main.moved-page section.league-welcome');
const instead = (page: Page) => page.locator('main.moved-page .moved-instead');

test('a copy whose account is played from the Home Screen says so as it opens, and has nowhere else to go', async ({ page }) => {
  await seed(page);
  const calls = await mockApi(page, { moved: TO_HOME, moves: 1 });
  await page.goto('/#/');
  // Asked as it opens, as ever: the answer now says the account has moved. A phone's browser is told "your Home Screen".
  await expect(title(page)).toHaveText('You now play from your Home Screen');
  await expect(title(page)).toBeFocused(); // read out, as a screen's heading is when the app moves to it
  await expect(card(page)).toHaveText('EarthQuizYou now play from your Home ScreenYour progress moved to the EarthQuiz app there on 27 December. Open it from your Home Screen to play.');
  await expect(card(page).locator('.moved-icon img')).toHaveJSProperty('complete', true);
  expect(await card(page).locator('.moved-icon img').evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  // The way back, for someone whose app has gone, with how far this copy's progress goes.
  await expect(instead(page)).toHaveText('Play here insteadOnly if the app is no longer on your Home Screen. This copy has your progress up to 26 December.Play here');
  // The app's own page: its bar, and no tabs, World and China switch or gear. Nothing on it leads anywhere.
  await expect(page.locator('header.site-bar').getByRole('img', { name: 'EarthQuiz' })).toBeVisible();
  await expect(tabs(page)).toHaveCount(0);
  await expect(page.getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('button')).toHaveText(['Play here']);
  expect(await axeViolations(page)).toEqual([]);
  // It is kept: the next time it opens it says so at once, before the server answers, and on any address.
  expect((await beta(page)).moved).toEqual(TO_HOME);
  const told = calls.length;
  await page.goto('/#/results/world');
  await page.reload();
  await expect(title(page)).toHaveText('You now play from your Home Screen');
  await expect(tabs(page)).toHaveCount(0);
  await expect(page).toHaveTitle('EarthQuiz: daily geography quiz and map games'); // the site's, not the Results page's
  // And it sends nothing more: no record of play or of a visit, even when asked to send what is waiting.
  await sendNow(page);
  await page.waitForTimeout(1500);
  expect(calls.slice(told).filter((c) => c.path !== '/api/beta/me').map((c) => `${c.method} ${c.path}`)).toEqual([]);
  // The narrowest phone: the heading and the row's button keep inside the page.
  await page.setViewportSize({ width: 320, height: 568 });
  for (const part of [title(page), instead(page).getByRole('button', { name: 'Play here' })]) {
    const box = (await part.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(320);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
});

test('an account that went to another browser or device: the page says that, with no Home Screen', async ({ page }) => {
  await seed(page, { moved: ELSEWHERE }); // told on an earlier visit
  await mockApi(page, { moved: ELSEWHERE, moves: 1 });
  await page.goto('/#/');
  await expect(card(page)).toHaveText('Your progress has movedIt moved to another browser or device on 27 December. Open EarthQuiz there to play.');
  await expect(card(page).locator('.moved-icon')).toHaveCount(0);
  await expect(instead(page)).toHaveText('Play here insteadOnly if you can no longer play there. This copy has your progress up to 26 December.Play here');
  expect(await axeViolations(page)).toEqual([]);
});

test('Play here instead: it asks first, then this copy takes the account back and the app returns', async ({ page }) => {
  await seed(page, { moved: TO_HOME });
  const server: Server = { moved: TO_HOME, moves: 1, claimOffline: true };
  const calls = await mockApi(page, server);
  await page.goto('/#/');
  await instead(page).getByRole('button', { name: 'Play here' }).click();
  const ask = page.getByRole('alertdialog', { name: 'Play here instead?' });
  await expect(ask).toHaveText(
    'Play here instead?This copy has your progress up to 26 December. Anything you’ve done since then in the Home Screen app isn’t here.After this, the Home Screen app will send you here to play.Play hereCancel',
  );
  await expectMainOnRight(ask.getByRole('button', { name: 'Play here' }), ask.getByRole('button', { name: 'Cancel' }));
  await expect(ask.getByRole('button', { name: 'Cancel' })).toBeFocused(); // the one that changes nothing
  expect(await axeViolations(page)).toEqual([]);
  // Cancel: nothing is sent and nothing changes.
  await ask.getByRole('button', { name: 'Cancel' }).click();
  await expect(ask).toHaveCount(0);
  expect(calls.filter((c) => c.path === '/api/beta/claim')).toEqual([]);
  // No connection: it says so in the window, and the copy is as it was.
  await instead(page).getByRole('button', { name: 'Play here' }).click();
  await ask.getByRole('button', { name: 'Play here' }).click();
  await expect(ask.getByRole('alert')).toHaveText('Couldn’t reach EarthQuiz. Check your connection and try again.');
  expect((await beta(page)).moved).toEqual(TO_HOME);
  // With one: the account is this copy's again, the app is back with its tabs, and its progress is as it was.
  server.claimOffline = false;
  await ask.getByRole('button', { name: 'Play here' }).click();
  await expect(tabs(page)).toBeVisible();
  await expect(page.locator('main.moved-page')).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
  // A browser took it, not an app on a Home Screen, and it holds the server's new count.
  expect(calls.filter((c) => c.path === '/api/beta/claim').map((c) => [c.auth, c.body]).slice(-1)).toEqual([[`Device ${KEY}`, { home: false }]]);
  const now = await beta(page);
  expect([now.key, now.moves, now.moved ?? null]).toEqual([KEY, 2, null]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).xp)).toBe(1200);
  // From now on it sends that count with its key, so the server knows it for the copy that plays.
  const taken = calls.length;
  await page.reload();
  await expect(tabs(page)).toBeVisible();
  await expect(async () => {
    await sendNow(page);
    expect(calls.slice(taken).filter((c) => c.path === '/api/events').length).toBeGreaterThan(0);
  }).toPass({ timeout: 15_000 });
  expect([...new Set(calls.slice(taken).map((c) => `${c.auth} ${c.move}`))]).toEqual([`Device ${KEY} 2`]);
  await expect(page.locator('main.moved-page')).toHaveCount(0);
});

test('a league’s invitation opened in a copy left behind can be accepted there, for the copy that plays', async ({ page }) => {
  await seed(page, { moved: TO_HOME });
  const calls = await mockApi(page, { moved: TO_HOME, moves: 1 });
  await page.goto('/#/join/FRND42');
  // On an iPhone a link always opens Safari, never the app on the Home Screen: the invitation is shown here.
  await expect(title(page)).toHaveText('Friday quiz');
  await expect(card(page)).toContainText('You’re invited to joinFriday quiz4 players');
  await expect(card(page)).toContainText('You’ll play it in the EarthQuiz app on your Home Screen.');
  // What joining shares is said where it is done, as on any invitation.
  await expect(card(page)).toContainText('Your Daily score goes to your leagues as soon as you finish.');
  await expect(card(page).getByRole('button')).toHaveText(['Join the league', 'Not now']);
  await expect(tabs(page)).toHaveCount(0);
  await expect(instead(page)).toHaveCount(0); // one thing to decide at a time
  expect(await axeViolations(page)).toEqual([]);
  await card(page).getByRole('button', { name: 'Join the league' }).click();
  await expect(card(page)).toHaveText('You’ve joinedFriday quizOpen EarthQuiz from your Home Screen to see its table and play today’s Daily.EarthQuiz');
  await expect(title(page)).toBeFocused();
  await expect(page.getByRole('button')).toHaveCount(0);
  expect(await axeViolations(page)).toEqual([]);
  // Joined as the account, with this copy's key: nothing else was sent.
  expect(calls.filter((c) => !['/api/beta/me', '/api/league/FRND42/invite'].includes(c.path)).map((c) => [c.method, c.path, c.auth, c.body])).toEqual([['POST', '/api/league/join', `Device ${KEY}`, { code: 'FRND42' }]]);
});

test('an invitation in a copy left behind: Not now, a code no league has, and an account with no name yet', async ({ page }) => {
  await seed(page, { moved: TO_HOME, name: '' });
  const server: Server = { moved: TO_HOME, moves: 1, unnamed: true };
  const calls = await mockApi(page, server);
  // A code no league has (any more): it says so, over the page as it is opened any other way.
  await page.goto('/#/join/GONE99');
  await expect(page.locator('main.moved-page')).toContainText('This invitation doesn’t work any more. Ask your friend for a new one.');
  await expect(title(page)).toHaveText('You now play from your Home Screen');
  await expect(instead(page)).toBeVisible();
  // Not now puts the invitation away: the page is as it is opened any other way.
  await page.goto('/#/join/FRND42');
  await expect(title(page)).toHaveText('Friday quiz');
  await card(page).getByRole('button', { name: 'Not now' }).click();
  await expect(title(page)).toHaveText('You now play from your Home Screen');
  await expect(title(page)).toBeFocused();
  await expect(instead(page)).toBeVisible();
  expect(calls.filter((c) => c.path === '/api/league/join')).toEqual([]);
  // The account has no name yet (none is chosen on joining the beta): a league needs one, so it is asked for here.
  await page.reload();
  await expect(title(page)).toHaveText('Friday quiz');
  await card(page).getByRole('button', { name: 'Join the league' }).click();
  const naming = page.getByRole('dialog', { name: 'Choose your player name' });
  await expect(naming).toContainText('Your Daily score goes to your leagues as soon as you finish.');
  expect(await axeViolations(page)).toEqual([]);
  await naming.getByRole('textbox', { name: 'Player name' }).fill('Marta of Leith');
  await naming.getByRole('button', { name: 'Join the league' }).click();
  await expect(card(page)).toContainText('You’ve joinedFriday quiz');
  await expect(naming).toHaveCount(0);
  expect(calls.filter((c) => c.method !== 'GET').map((c) => [c.method, c.path, c.body])).toEqual([
    ['POST', '/api/league/join', { code: 'FRND42' }],
    ['PATCH', '/api/player', { name: 'Marta of Leith', nameKind: 'own' }],
    ['POST', '/api/league/join', { code: 'FRND42' }],
  ]);
});

test('a copy that has exported its progress asks about its account each time it opens, and when it is looked at again', async ({ page }) => {
  // Its file can be imported somewhere else at any time: on an iPhone, Safari keeps this page as it was meanwhile.
  await seed(page);
  const server: Server = { moved: null, moves: 0 };
  const calls = await mockApi(page, server);
  const asked = () => calls.filter((c) => c.method === 'GET' && c.path === '/api/beta/me').length;
  await page.goto('/#/settings/world');
  await expect.poll(asked).toBe(1); // as any copy asks, once a day
  const backup = page.locator('main.settings > section').filter({ has: page.getByRole('heading', { name: 'Back up your progress' }) });
  const [download] = await Promise.all([page.waitForEvent('download'), backup.getByRole('button', { name: 'Export progress' }).click()]);
  // The file says nothing of copies: not that this one exported, nor any count.
  const file = JSON.parse(await readFile((await download.path())!, 'utf8')) as { beta: Record<string, unknown> };
  expect(Object.keys(file.beta).sort()).toEqual(['acceptedAt', 'key', 'name', 'nameKind', 'playerId', 'termsVersion']);
  expect((await beta(page)).exported).toBe(true);
  // Opened again the same day: asked again, though something was saved here today.
  await page.reload();
  await expect.poll(asked).toBe(2);
  await expect(tabs(page)).toBeVisible();
  const lookAgain = () =>
    page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  // Looked at again within the minute: not asked again.
  await lookAgain();
  await page.waitForTimeout(300);
  expect(asked()).toBe(2);
  // The file goes into the app on the Home Screen. Back in this tab a minute later, it asks, and says where to play.
  server.moved = TO_HOME;
  server.moves = 1;
  await page.evaluate(() => {
    const now = Date.now.bind(Date);
    Date.now = () => now() + 61_000; // a minute on
  });
  await lookAgain();
  await expect(title(page)).toHaveText('You now play from your Home Screen');
  await expect(tabs(page)).toHaveCount(0);
  await expect.poll(asked).toBe(3);
});

test('found out while playing: a record refused because the account has moved brings the page up', async ({ page }) => {
  // A copy that never exported asks about its account once a day only: it has been asked today, so the first it hears
  // is the server refusing what it sends.
  await seed(page);
  const server: Server = { moved: null, moves: 0 };
  await mockApi(page, server);
  await page.goto('/#/settings/world');
  await expect(tabs(page)).toBeVisible();
  server.moved = TO_HOME;
  server.moves = 1;
  // The record of this visit goes, and is refused.
  await expect(async () => {
    await sendNow(page);
    await expect(title(page)).toHaveText('You now play from your Home Screen', { timeout: 1000 });
  }).toPass({ timeout: 15_000 });
  await expect(tabs(page)).toHaveCount(0);
  expect((await beta(page)).moved).toEqual(TO_HOME);
});
