// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the site opens on for a new
// player, and what the logo and the site's name open for everyone.
// The games are on the Games page (#/), which every way back from a game opens, and the Games tab from anywhere
// else. On the Games page itself the Games tab opens Home (WM, 23 Dec 2026), so the first tab goes between the two.
// Home's globe is lit as the Earth is at that moment: day where the sun is up, night where it is down. Once today's
// Daily is played, the day's five places are marked on it, each in the colour of its answer's medal (WM, 23 Dec 2026).
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';
import { apart, coloursAt, facing, globe, hand, round, wrap } from './globe';

const logo = (page: Page) => page.getByRole('link', { name: 'EarthQuiz, Home' });
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Main' });

/**
 * A finished Daily for today, as the app keeps it; `unitIds` are the places it asked about. Its five answers are, in
 * order, gold, gold, silver, bronze and a miss: marks of 10, 8, 6, 3 and 0, so 27 out of 50. (The fourth was 900
 * while that was Close; bronze now starts at 3 marks, 1,500.)
 */
const playToday = (page: Page, scope: 'world' | 'china', unitIds: string[] = [], perfect = false) =>
  page.evaluate(
    ([of, ids, all]) => {
      const day = new Date().toISOString().slice(0, 10);
      const scores = all ? [5000, 5000, 5000, 5000, 5000] : [5000, 4200, 3100, 1700, 0];
      // A perfect day is kept with each answer's own time, as the app keeps it: 1 minute 42 seconds in all.
      const answers = all ? [12.4, 20.1, 31, 22.2, 16.3].map((seconds) => ({ dimension: 'outline', input: { text: 'x' }, hintUsed: false, seconds })) : undefined;
      const daily = { scope: of, day, number: 22, dimensions: [], unitIds: ids, scores, max: scores.length * 5000, completedAt: new Date().toISOString(), results: [], ...(answers ? { answers } : {}) };
      const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, dailies: { ...store.dailies, [`${of}:${day}`]: daily } }));
    },
    [scope, unitIds, perfect] as const,
  );
/** Begins today's Daily and comes back to Home with it under way: the World's globe is then only turned by hand, with no warm-up on it (e2e/warm-up.spec.ts). */
const beginToday = async (page: Page): Promise<void> => {
  await page.goto('/#/home');
  await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
  await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');
  await page.goto('/#/home');
  await expect(page.locator('.daily-card .daily-go')).toHaveText('Resume');
};
/** Board P16's five: Croatia, Czechia, Rwanda, Myanmar and Singapore, which fit in one view of the globe. */
const FIVE = ['HRV', 'CZE', 'RWA', 'MMR', 'SGP'];
/** Five of 中国's: Guangdong, Beijing, Zhejiang, Henan and Guangxi. */
const FIVE_CHINA = ['CN-GD', 'CN-BJ', 'CN-ZJ', 'CN-HA', 'CN-GX'];
/** The line under the globe: only once the day's places are marked (WM, 23 Dec 2026: no line about day and night). */
const line = (page: Page) => page.locator('.front-stage .hero-caption');
/** That line lies under everything the globe draws, and clear of the tab bar. */
const expectLineClear = async (page: Page): Promise<void> => {
  const [outer, says, bar] = await page.evaluate(() =>
    ['.front-stage .hero-globe-box', '.front-stage .hero-caption', 'nav.tab-bar'].map((selector) => {
      const { y, height } = document.querySelector(selector)!.getBoundingClientRect();
      return { y, height };
    }),
  );
  expect(says.y, 'the line is under the globe').toBeGreaterThanOrEqual(outer.y + outer.height - 1);
  expect(says.y + says.height, 'and clear of the tab bar').toBeLessThanOrEqual(bar.y + 1);
};

test('the site opens on Home for a new player, and on Games once a first Daily is finished here (WM, 22 Dec 2026)', async ({ page }) => {
  // The bare address, and no Daily finished on this phone: Home. The address says so, so a reload stays.
  await page.goto('/');
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Home: World' })).toBeAttached();
  await expect(page.locator('nav.mode-tiles')).toHaveCount(0);
  // The front door keeps the site's own title, the one a search result shows.
  await expect(page).toHaveTitle('EarthQuiz: daily geography quiz and map games');
  await page.reload();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();

  // Only the bare address is the front door. Games is Games for a new player too, and a reload stays there.
  await tabs(page).getByRole('link', { name: /^Games/ }).click();
  await expect(page).toHaveURL(/#\/$/);
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page).toHaveTitle('Games: World · EarthQuiz');
  // So is any other link: a new player sent to Learn arrives at Learn.
  await page.goto('/#/learn/world');
  await expect(page).toHaveURL(/#\/learn\/world$/);

  // A Daily begun is not a Daily finished: still Home, and the banner offers to go on with it.
  await page.goto('/');
  await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
  await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');
  await page.goto('/');
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.locator('.daily-card .daily-go')).toHaveText('Resume');

  // One Daily finished, in the World or in 中国, on any day: from then on the bare address is Games.
  await page.evaluate(() => {
    const daily = { scope: 'china', day: '2026-12-02', number: 2, dimensions: [], unitIds: [], scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: '2026-12-02T09:00:00.000Z', results: [] };
    const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
    localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, dailies: { 'china:2026-12-02': daily } }));
  });
  await page.goto('/#/learn/world');
  await page.goto('/');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  expect(new URL(page.url()).hash, 'the address is left as it was').toBe('');
  await expect(page.locator('.front-stage')).toHaveCount(0);
  // Home is still there, behind the logo.
  await logo(page).click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();
});

test('the logo and the site’s name open Home, the screen with the globe; the Games tab opens the games', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await expect(tabs(page).getByRole('link', { name: /^Games/ })).toHaveAttribute('aria-current', 'page');

  await logo(page).click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Home: World' })).toBeFocused();
  await expect(page).toHaveTitle('EarthQuiz: daily geography quiz and map games');
  await expect(globe(page)).toBeVisible();
  // A cover, not a second menu: today's Daily and the globe, nothing written under it, and nothing else to choose.
  await expect(page.locator('.daily-card')).toBeVisible();
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator('.front-stage')).not.toContainText('Day and night');
  await expect(page.locator('.mode-tile, .region-chip')).toHaveCount(0);
  // No tab is lit, and the dot that says a Daily is waiting stays on Games.
  await expect(tabs(page).locator('[aria-current]')).toHaveCount(0);
  await expect(tabs(page).locator('.tab-dot')).toHaveCount(1);
  await expect(logo(page)).toHaveAttribute('aria-current', 'page');

  // The Games tab opens the games; from there the name, with the globe as its Q (WM, 29 Dec 2026), opens Home too.
  await tabs(page).getByRole('link', { name: /^Games/ }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await expect(logo(page).locator('.wordmark')).toBeVisible();
  // Tall enough for a finger.
  expect((await logo(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await logo(page).click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();
  // Its left edge is the Daily's, on a phone and in a wide window, and the "beta" mark after it is whole (WM, 29 Dec 2026).
  const asOpened = page.viewportSize()!;
  const left = async (part: string) => (await page.locator(part).boundingBox())!.x;
  for (const width of [320, 375, 1280, asOpened.width]) {
    await page.setViewportSize({ width, height: asOpened.height });
    await expect.poll(async () => Math.abs((await left('.site-bar .wordmark')) - (await left('.daily-card'))), `in line at ${width}`).toBeLessThanOrEqual(1);
    expect(await page.locator('.site-title').evaluate((el) => el.scrollWidth > el.clientWidth), `the mark is whole at ${width}`).toBe(false);
  }

  // World or 中国 keeps the page: 中国's Home, its own Daily (five questions too), and China turned to the front.
  await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
  await expect(page).toHaveURL(/#\/home\/china$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Home: China' })).toBeAttached();
  await expect(page.locator('.daily-card .daily-says')).toHaveText('Five questions. One go.');
  await expect(page).toHaveTitle('Home: China · EarthQuiz');

  // The logo is on every page outside a game, and opens the Home of the place being played.
  for (const hash of ['#/learn/china', '#/results/china', '#/passport/china']) {
    await page.goto(`/${hash}`);
    await logo(page).click();
    await expect(page, hash).toHaveURL(/#\/home\/china$/);
  }
  // In a game the corner is the game's own arrow, as before, and there is no logo: the way out is to Games
  // (e2e/start.spec.ts follows it).
  await page.goto('/#/bigger/world');
  await expect(page.getByRole('button', { name: 'Leave this round' })).toBeVisible();
  await expect(logo(page)).toHaveCount(0);
});

test('the Games tab goes between the games and Home: on the Games page it opens Home, from anywhere else the games (WM, 23 Dec 2026)', async ({ page }) => {
  const games = tabs(page).getByRole('link', { name: /^Games/ });
  await page.goto('/#/');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  // Lit, as the page you are on; and read out with where it goes, since its own word names that page. The dot's
  // words are still said while today's Daily waits.
  await expect(games).toHaveAttribute('aria-current', 'page');
  await expect(games).toHaveAccessibleName('Games, back to Home. Today’s Daily is waiting');
  await expect(games).toHaveText('Games');
  await games.click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();
  await expect(page.getByRole('heading', { level: 1, name: 'Home: World' })).toBeFocused();

  // On Home it is the way to the games again, under its plain name (and the dot's, while today's Daily waits).
  await expect(games).not.toHaveAttribute('aria-current', 'page');
  await expect(games).toHaveAccessibleName('Games Today’s Daily is waiting');
  await games.click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  // Each is a page of its own in the browser's history.
  await page.goBack();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();

  // 中国 keeps its place both ways.
  await page.goto('/#/china');
  await games.click();
  await expect(page).toHaveURL(/#\/home\/china$/);
  await games.click();
  await expect(page).toHaveURL(/#\/china$/);

  // From every other page it opens the games, as it always has, and never Home.
  for (const hash of ['#/learn/world', '#/results/world', '#/passport/world', '#/settings/world']) {
    await page.goto(`/${hash}`);
    await expect(games, hash).toHaveAccessibleName('Games Today’s Daily is waiting');
    await games.click();
    await expect(page, hash).toHaveURL(/#\/$/);
    await expect(page.getByRole('navigation', { name: 'Games' }), hash).toBeVisible();
  }
  // Once today's Daily is played the dot goes, and its words with it.
  await playToday(page, 'world');
  await page.reload();
  await expect(games).toHaveAccessibleName('Games, back to Home');
  await expect(tabs(page).locator('.tab-dot')).toHaveCount(0);
});

test.describe('today’s Daily is at the very same place on Home and over the games: nothing jumps as the Games tab goes between them (WM, 24 Dec 2026)', () => {
  // The level and the streak were over it on the Games page, and pushed it down by 52 px; both are on Results.
  const PHONE = { width: 390, height: 664 };
  /** One who has played for a while: a level, a streak with a freeze, yesterday's Daily, and a place to review. */
  const playBefore = (page: Page) =>
    page.evaluate(() => {
      const day = (ago: number): string => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
      const daily = { scope: 'world', day: day(1), number: 21, dimensions: [], unitIds: [], scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: new Date(Date.now() - 864e5).toISOString(), results: [] };
      const card = { due: '2026-01-01T00:00:00.000Z', stability: 1, difficulty: 5, scheduled_days: 1, reps: 1, lapses: 1, learning_steps: 0, state: 2 };
      const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({
          ...store, xp: 112_340, xpCurve: 2, dailies: { [`world:${day(1)}`]: daily }, srs: { 'world:FRA:capital': card, 'china:CN-GD:capital': card },
          streakBase: { days: 0, lastDay: null, freezes: 0 }, streakDays: [8, 7, 6, 5, 4, 3, 2, 1].map(day), streak: { days: 8, lastDay: day(1), freezes: 1 },
        }),
      );
    });
  /** Where the banner is, everything in it, and the top of what is under it, to a tenth of a pixel, on a phone, the smallest iPhone and a computer. */
  const measured = async (page: Page): Promise<string[][]> => {
    const all: string[][] = [];
    for (const size of [{ width: 375, height: 548 }, { width: 1280, height: 900 }, PHONE]) {
      await page.setViewportSize(size);
      all.push(
        await page.evaluate(() =>
          [...document.querySelectorAll('.daily-card, .daily-card .daily-line, .daily-card .feature-title, .daily-card .daily-says, .daily-card .daily-new, .daily-card .daily-go, .front-stage, .games-stage')].map((el) => {
            const { left, top, height } = el.getBoundingClientRect();
            const stage = el.matches('.front-stage, .games-stage'); // its height is what the page has left, which is its own affair
            return [stage ? 'under it' : el.className, ...[left, top, ...(stage ? [] : [height])].map((value) => Math.round(value * 10) / 10)].join(' ');
          }),
        ),
      );
    }
    return all;
  };

  const STATES: Array<[string, Array<'world' | 'china'>, (page: Page) => Promise<unknown>]> = [
    ['a new player', ['world', 'china'], async () => undefined],
    ['the Daily to play', ['world', 'china'], playBefore],
    ['the Daily under way', ['world'], async (page) => (await playBefore(page), beginToday(page))],
    ['the Daily played', ['world', 'china'], async (page) => (await playBefore(page), await playToday(page, 'world', FIVE), playToday(page, 'china', FIVE_CHINA))],
  ];
  for (const [state, scopes, prepare] of STATES) {
    test(state, async ({ page }) => {
      const games = tabs(page).getByRole('link', { name: /^Games/ });
      await page.setViewportSize(PHONE);
      await page.goto('/#/home');
      await prepare(page);
      await page.reload();
      for (const scope of scopes) {
        await page.goto(scope === 'world' ? '/#/home' : '/#/home/china');
        await expect(globe(page)).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const home = await measured(page);
        // Watched through the tap, picture by picture: it is never anywhere else, or gone.
        await page.evaluate(() => {
          const w = window as unknown as { tops: Set<string>; watch: boolean };
          w.tops = new Set();
          w.watch = true;
          const look = (): void => {
            w.tops.add([...document.querySelectorAll('.daily-card')].map((card) => Math.round(card.getBoundingClientRect().top)).join(' and ') || 'gone');
            if (w.watch) requestAnimationFrame(look);
          };
          look();
        });
        await games.click();
        await expect(page.locator('nav.mode-tiles .mode-tile').first()).toBeVisible();
        await page.waitForTimeout(200);
        const tops = await page.evaluate(() => {
          const w = window as unknown as { tops: Set<string>; watch: boolean };
          w.watch = false;
          return [...w.tops];
        });
        expect(tops, `${scope}: through the tap`).toEqual(['64']);
        expect(await measured(page), scope).toEqual(home);
        await expect(page.locator('main'), scope).not.toContainText(/Level|XP/);
      }
    });
  }
});

test('Home’s globe is lit as the Earth is at that moment: day in the middle of the picture at any hour, night where the sun is down (WM, 23 Dec 2026)', async ({ page }) => {
  // The drawn globe, which a phone set to reduce motion keeps, has its night side as a shape that can be asked for.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const night = page.locator('.front-stage .hero-globe-svg .hero-night');
  /** Whether a point of the disc is in the night: `east` and `south` are shares of its radius from the middle. */
  const inNight = async (east: number, south: number): Promise<boolean> => {
    const box = (await globe(page).boundingBox())!;
    const r = box.width * 0.475; // the disc is 95% of its box across
    return page.evaluate(([x, y]) => document.elementFromPoint(x, y)?.classList.contains('hero-night') ?? false, [box.x + box.width / 2 + east * r, box.y + box.height / 2 + south * r]);
  };
  // Through a day: the World's globe opens on the daylight, with dusk coming on at its eastern side.
  for (const time of ['07:30', '12:00', '16:00', '21:00']) {
    await page.clock.setFixedTime(new Date(`2026-12-23T${time}:00Z`));
    await page.goto('/#/home');
    await page.reload();
    await expect(night, time).toBeVisible();
    expect(await inNight(0, 0), `${time}: the middle of the picture`).toBe(false);
    expect(await inNight(-0.9, 0), `${time}: its western side`).toBe(false);
    expect(await inNight(0.9, 0), `${time}: its eastern side`).toBe(true);
  }
  // While the daylight is over the open Pacific the picture is of East Asia and Australia instead, in their morning:
  // still day in the middle, and now it is the west that is dark.
  await page.clock.setFixedTime(new Date('2026-12-23T23:30:00Z'));
  await page.reload();
  await expect(night).toBeVisible();
  expect(await inNight(0, 0), 'over the Pacific: the middle').toBe(false);
  expect(await inNight(0.9, 0), 'over the Pacific: the east').toBe(false);
  expect(await inNight(-0.9, 0), 'over the Pacific: the west').toBe(true);

  // 中国's globe faces China at every hour: in daylight at noon in Beijing, in the dark at midnight there.
  await page.clock.setFixedTime(new Date('2026-12-23T04:00:00Z'));
  await page.goto('/#/home/china');
  await page.reload();
  await expect(night).toBeVisible();
  expect(await inNight(0, 0), 'China at noon').toBe(false);
  await page.clock.setFixedTime(new Date('2026-12-23T16:00:00Z'));
  await page.reload();
  await expect(night).toBeVisible();
  expect(await inNight(0, 0), 'China at midnight').toBe(true);
  // Night right to the rim, to the east and over the Arctic (Europe, at the western rim, still has its afternoon):
  // the drawn night is soft only along the line between day and night.
  for (const [east, south] of [[0.97, 0], [0.69, -0.69], [0.69, 0.69], [0, -0.97]]) expect(await inNight(east, south), `China at midnight, at the rim (${east}, ${south})`).toBe(true);
  expect(await inNight(-0.97, 0), 'China at midnight: Europe, at the western rim').toBe(false);
});

test('Home left open keeps up with the sun: it is read again each minute, and when the tab comes back into view', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-12-23T09:00:00Z') });
  await page.goto('/#/home');
  const night = page.locator('.front-stage .hero-globe-svg .hero-night');
  await expect(night).toBeVisible();
  const first = await night.getAttribute('d');
  // A minute on, by the page's own timer: the sun has gone a quarter of a degree west, and the night with it.
  await page.clock.fastForward(61_000);
  await expect.poll(() => night.getAttribute('d')).not.toBe(first);
  const second = await night.getAttribute('d');
  // Coming back to the tab part-way through a minute reads it at once.
  await page.clock.fastForward(20_000);
  expect(await night.getAttribute('d')).toBe(second);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect.poll(() => night.getAttribute('d')).not.toBe(second);
});

test('Home’s globe has its rim and nothing written under it, moving or still, and the globe fills its rim', async ({ page }) => {
  await page.goto('/#/home');
  const box = globe(page);
  await expect(box).toHaveClass(/hero-globe-lit/);
  // The moving globe, where the phone can draw it: no drawn night (it lights itself), no glow, the rim round it.
  await expect(box.locator('.hero-globe-3d canvas')).toBeVisible({ timeout: 60_000 });
  await expect(box.locator('.hero-night')).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
  /** The box, its rim and the tab bar, read together once the globe has taken its size. */
  const measured = async () => {
    const read = () =>
      page.evaluate(() => {
        const rect = (selector: string) => {
          const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
          return { x, y, width, height };
        };
        return { outer: rect('.front-stage .hero-globe-box'), rim: rect('.front-stage .hero-rim'), bar: rect('nav.tab-bar') };
      });
    let last = await read();
    await expect
      .poll(async () => {
        await page.waitForTimeout(200);
        const now = await read();
        const same = JSON.stringify(now) === JSON.stringify(last) && now.outer.width > 240;
        last = now;
        return same;
      })
      .toBe(true);
    return last;
  };
  for (const motion of ['no-preference', 'reduce'] as const) {
    await page.emulateMedia({ reducedMotion: motion });
    await page.reload();
    await expect(box.locator(motion === 'reduce' ? 'svg.hero-globe-svg' : '.hero-globe-3d canvas'), motion).toBeVisible({ timeout: 60_000 });
    const { outer, rim, bar } = await measured();
    expect(Math.abs(rim.width - outer.width * 0.95), `${motion}: the rim is 95% of the box across`).toBeLessThanOrEqual(1);
    expect(Math.abs(rim.x + rim.width / 2 - (outer.x + outer.width / 2)), `${motion}: and in its middle`).toBeLessThanOrEqual(0.5);
    // With no line under it the globe has the room to the tab bar, and stays clear of it.
    await expect(line(page)).toHaveCount(0);
    expect(outer.y + outer.height, motion).toBeLessThanOrEqual(bar.y + 1);

    // The picture itself: the globe reaches its rim. A corner of the box is bare page; nine tenths of the way out
    // from the middle, on each diagonal, there is globe (sea, land or night), not page. The moving globe stood
    // further off before (its disc 84% of the box), which would leave page there.
    const middle: [number, number] = [outer.x + outer.width / 2, outer.y + outer.height / 2];
    const r = outer.width * 0.475;
    const out = (share: number, degrees: number): [number, number] => [middle[0] + share * r * Math.cos((degrees * Math.PI) / 180), middle[1] + share * r * Math.sin((degrees * Math.PI) / 180)];
    const [paper, ...seen] = await coloursAt(page, [[outer.x + 3, outer.y + 3], out(0.9, 45), out(0.9, 135), out(0.9, 225), out(0.9, 315), out(0.5, 45), out(0.5, 225)]);
    for (const colour of seen) expect(apart(colour, paper), `${motion}: globe, not page, inside the rim (${colour} against ${paper})`).toBeGreaterThan(25);
    // And the rim itself is a band of another colour just outside the disc, at the left and the right.
    const [left, right] = await coloursAt(page, [[middle[0] - r - 3, middle[1]], [middle[0] + r + 3, middle[1]]]);
    expect(apart(left, paper), `${motion}: the rim, left`).toBeGreaterThan(25);
    expect(apart(right, paper), `${motion}: the rim, right`).toBeGreaterThan(25);
  }
});

test('Home once the Daily is played marks the day’s five places on the globe, and says so under it (WM, 23 Dec 2026)', async ({ page }) => {
  // The drawn globe, which a phone set to reduce motion keeps: each mark is a shape that can be asked for.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  // 03:00 UTC: before the Daily the globe faces East Asia in its morning, with Europe and Africa round the back and
  // still in the dark. Only two of the five places below are on that side of the Earth.
  await page.clock.setFixedTime(new Date('2026-12-23T03:00:00Z'));
  const marks = page.locator('.front-stage .hero-globe-svg .hero-place');
  const says = line(page);
  const night = page.locator('.front-stage .hero-globe-svg .hero-night');
  await page.goto('/#/home');
  await expect(night).toBeVisible();
  await expect(marks).toHaveCount(0);
  await expect(says).toHaveCount(0);

  await playToday(page, 'world', FIVE);
  await page.reload();
  // All five, which only the view turned to them has: the globe no longer faces the daylight.
  await expect(marks).toHaveCount(5);
  await expect(says).toHaveText('Today’s five places, and the medals you won.');
  await expect(says).toHaveAttribute('aria-hidden', 'true');
  await expectLineClear(page);
  // Each mark is inside the globe, and on top of whatever is there: land, sea or the night. Read in one go.
  const seen = await page.evaluate(() => {
    const box = document.querySelector('.front-stage .hero-globe-box')!.getBoundingClientRect();
    const r = box.width * 0.475; // the disc is 95% of its box across
    return [...document.querySelectorAll('.front-stage .hero-globe-svg .hero-place')].map((mark) => {
      const { x, y, width, height } = mark.getBoundingClientRect();
      const under = document.elementsFromPoint(x + width / 2, y + height / 2).map((el) => el.getAttribute('class') ?? '');
      return { out: Math.hypot(x + width / 2 - (box.x + box.width / 2), y + height / 2 - (box.y + box.height / 2)) / r, top: under[0], dark: under.includes('hero-night'), fill: getComputedStyle(mark).fill };
    });
  });
  for (const mark of seen) expect(mark.out, 'inside the globe').toBeLessThan(1);
  // Each has its answer's band, in the order asked, and is on top of whatever is under it.
  expect(seen.map((mark) => mark.top), 'the marks, on top').toEqual(['great', 'great', 'good', 'close', 'miss'].map((band) => `hero-place ${band}`));
  // The colours are the ones the scorecard's five discs have for the same five answers (the banner had them until
  // 25 Dec 2026: a disc of each band is made here, and read).
  const squares = await page.evaluate(() =>
    ['great', 'great', 'good', 'close', 'miss'].map((band) => {
      const chip = document.body.appendChild(document.createElement('span'));
      chip.className = `score-chip ${band}`;
      const colour = getComputedStyle(chip).backgroundColor;
      chip.remove();
      return colour;
    }),
  );
  expect(seen.map((mark) => mark.fill)).toEqual(squares);
  expect(new Set(squares).size, 'three medals and none: four colours').toBe(4);
  // The miss, and only the miss, has a cross.
  const stage = page.locator('.front-stage .hero-globe-svg');
  await expect(stage.locator('.hero-place-cross')).toHaveCount(1);
  await expect(stage.locator('g:has(> .hero-place.miss) > .hero-place-cross')).toHaveCount(1);
  // The night is still drawn, and at this hour Croatia, Czechia and Rwanda are in it; Myanmar and Singapore are not.
  await expect(night).toBeVisible();
  expect(seen.filter((mark) => mark.dark).length, 'places in the dark').toBe(3);
  // The page still does not scroll, and the banner has the day's score.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);
  await expect(page.locator('.daily-card .daily-go')).toHaveText('Scorecard');

  // They are the World's Daily's: 中国's Home has none until its own Daily is played, and then its own five.
  await page.goto('/#/home/china');
  await expect(night).toBeVisible();
  await expect(marks).toHaveCount(0);
  await expect(says).toHaveCount(0);
  await playToday(page, 'china', FIVE_CHINA);
  await page.reload();
  await expect(marks).toHaveCount(5);
  await expect(says).toHaveText('Today’s five places, and the medals you won.');

  // A Daily kept without its places, or with one the app no longer knows: no marks, and nothing is said under the
  // globe. With no places kept there is no line at all; with one that can't be found its room stays, empty.
  for (const ids of [[], [...FIVE.slice(0, 4), 'NOT-A-PLACE']]) {
    await playToday(page, 'world', ids);
    await page.goto('/#/home');
    // With places to look up, the app asks where they are: look only once it knows.
    const looked = ids.length ? page.waitForResponse((response) => response.url().includes('world-facts.json')) : null;
    await page.reload();
    await looked;
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => done(null)))));
    await expect(night).toBeVisible();
    await expect(page.locator('.daily-card .daily-go')).toHaveText('Scorecard');
    await expect(says).toHaveCount(ids.length ? 1 : 0);
    await expect(page.locator('.front-stage')).not.toContainText(/five places|Day and night/);
    await expect(marks).toHaveCount(0);
  }
});

test('the day’s five places go when the day does: at midnight UTC the globe is as it was before the Daily', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install({ time: new Date('2026-12-23T23:58:00Z') });
  await page.goto('/#/home');
  await playToday(page, 'world', FIVE);
  await page.reload();
  const marks = page.locator('.front-stage .hero-globe-svg .hero-place');
  await expect(marks).toHaveCount(5);
  await page.clock.fastForward(125_000);
  await expect(marks).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator('.daily-card .daily-go')).toHaveText('Play');
});

/** How many points of a part of the page ({x, y, width, height} in CSS px) are within `within` of each colour, from one picture of it. */
const countColours = async (page: Page, part: { x: number; y: number; width: number; height: number }, colours: Record<string, [number, number, number]>, within: number): Promise<Record<string, number>> => {
  const png = (await page.screenshot({ scale: 'css', clip: part })).toString('base64');
  return page.evaluate(
    async ([picture, wanted, near]) => {
      const bytes = Uint8Array.from(atob(picture), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      const { data } = context.getImageData(0, 0, image.width, image.height);
      const counts: Record<string, number> = {};
      for (const [name, [red, green, blue]] of Object.entries(wanted)) {
        let count = 0;
        for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - red) + Math.abs(data[i + 1] - green) + Math.abs(data[i + 2] - blue) <= near) count += 1;
        counts[name] = count;
      }
      return counts;
    },
    [png, colours, within] as const,
  );
};

test('the moving globe marks the day’s five places too, in their bands’ colours', async ({ page }) => {
  /** Gold, silver and bronze (the same in both themes): nothing else on the globe has them. */
  const bands: Record<string, [number, number, number]> = { gold: [212, 167, 44], silver: [185, 190, 196], bronze: [176, 112, 58] };
  const counted = async (): Promise<Record<string, number>> => countColours(page, (await globe(page).boundingBox())!, bands, 30);
  // Egypt, Libya, Sudan, Chad and Saudi Arabia: close together and near the middle of the globe's view, so they are
  // in it for the first twenty seconds of its turning. 18:00 UTC: all five are in the dark, and a mark drawn under
  // the night would be dimmed with the land, and no longer its own colour.
  const near = ['EGY', 'LBY', 'SDN', 'TCD', 'SAU'];
  await page.clock.setFixedTime(new Date('2026-12-23T18:00:00Z'));
  await page.goto('/#/home');
  const box = globe(page);
  await expect(box.locator('.hero-globe-3d canvas')).toBeVisible({ timeout: 60_000 });
  expect(await counted(), 'before the Daily: no marks').toEqual({ gold: 0, silver: 0, bronze: 0 });

  await playToday(page, 'world', near);
  await page.reload();
  await expect(box.locator('.hero-globe-3d canvas')).toBeVisible({ timeout: 60_000 });
  await expect(line(page)).toHaveText('Today’s five places, and the medals you won.');
  await expectLineClear(page);
  // No drawn marks: the moving globe has its own. Two gold (Egypt and Libya), one silver (Sudan), one bronze (Chad),
  // each about 150 points of the picture as the globe opens; all three colours are looked for in one picture.
  await expect(box.locator('.hero-place')).toHaveCount(0);
  await expect
    .poll(
      async () => {
        const now = await counted();
        return now.gold > 40 && now.silver > 15 && now.bronze > 15 ? 'all three' : JSON.stringify(now);
      },
      { timeout: 20_000 },
    )
    .toBe('all three');
});

test('Home never scrolls: the globe takes all the room the banner, the line under it and the bars leave, on every phone', async ({ page }) => {
  for (const scope of ['world', 'china'] as const) {
    await page.goto(scope === 'world' ? '/#/home' : '/#/home/china');
    for (const played of [false, true]) {
      if (played) {
        await playToday(page, scope);
        await page.reload();
        await expect(page.locator('.daily-card .daily-go')).toHaveText('Scorecard');
      }
      for (const [width, height] of [[390, 664], [393, 659], [375, 667], [375, 548], [360, 612], [320, 568], [412, 780]]) {
        await page.setViewportSize({ width, height });
        const at = `${scope}${played ? ', played' : ''} at ${width}×${height}`;
        // The globe is as wide as the column, or as tall as the room that is left: never a small picture in a big space.
        await expect
          .poll(async () => {
            const box = (await globe(page).boundingBox())!;
            // The globe's own room: the stage, less the line under the globe.
            const stage = (await page.locator('.front-stage .hero-globe').boundingBox())!;
            return Math.round(Math.min(stage.width, stage.height, 400) - box.width);
          }, { message: at })
          .toBe(0);
        const out = await page.evaluate(() => {
          const box = document.querySelector('.front-stage .hero-globe-box')!.getBoundingClientRect();
          const banner = document.querySelector('.daily-card')!.getBoundingClientRect();
          const bar = document.querySelector('.tab-bar')!.getBoundingClientRect();
          return {
            page: document.documentElement.scrollHeight - innerHeight,
            wide: document.documentElement.scrollWidth - innerWidth,
            square: Math.round(box.width - box.height),
            underBanner: box.top >= banner.bottom - 0.5,
            aboveBar: box.bottom <= bar.top + 0.5,
            inside: box.left >= 0 && box.right <= innerWidth,
            size: Math.round(box.width),
          };
        });
        expect({ ...out, size: 0 }, at).toEqual({ page: 0, wide: 0, square: 0, underBanner: true, aboveBar: true, inside: true, size: 0 });
        // The World's, before its Daily is begun, keeps room under it for the warm-up (e2e/warm-up.spec.ts).
        const least = scope === 'world' && !played ? (height < 600 ? 250 : 288) : 280;
        expect(out.size, `${at}: the globe’s size`).toBeGreaterThanOrEqual(Math.min(width - 32, least));
      }
    }
  }
});

test('the Daily plays from Home: its first question opens at once, with the rule over it on a first Daily', async ({ page }) => {
  // A first visit: no Daily played or begun.
  await page.goto('/#/home');
  await page.evaluate(() => {
    const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
    localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, settings: {} }));
  });
  await page.reload();
  // No window before it (WM, 23 Dec 2026): Play, and the Daily is at its first question, where the rule is said.
  await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.locator('.first-rule')).toHaveText('The same five questions for everyone, every day. You get one go.');
  await expect(page).toHaveURL(/#\/daily\/world\//);
  await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');

  // Back on Home with the Daily under way: its places are not marked (that would give them away).
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/home');
  await expect(page.locator('.daily-card .daily-go')).toHaveText('Resume');
  await expect(page.locator('.front-stage .hero-night')).toBeVisible();
  // Not at once, and not a moment later either (marks would come once the app had looked the places up).
  await page.waitForTimeout(500);
  await expect(page.locator('.front-stage .hero-place')).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
});

test('Home once the Daily is played: the score, and Scorecard for the day’s result; Settings comes back to Home', async ({ page }) => {
  await page.goto('/#/home');
  await playToday(page, 'world');
  await page.reload();
  const banner = page.locator('.daily-card');
  await expect(banner.locator('.daily-result strong')).toHaveText('27');
  await expect(banner.locator('.daily-result .daily-out-of')).toHaveText('out of 50');
  await expect(banner.locator('.daily-go')).toHaveText('Scorecard');
  await expect(banner.locator('.daily-says')).toHaveCount(0);
  // Nothing waits any more, so no dot; still no tab lit.
  await expect(tabs(page).locator('.tab-dot')).toHaveCount(0);
  await expect(tabs(page).locator('[aria-current]')).toHaveCount(0);

  // Settings remembers where it was opened from.
  await page.locator('.site-bar').getByRole('link', { name: 'Settings' }).click();
  await expect(page).toHaveURL(/#\/settings\/world$/);
  await page.getByRole('button', { name: 'Settings, back to Home' }).click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();
});

test('once the Daily is played the banner is its score, the largest thing on it, with Scorecard beside it; over them, the wait for the next Daily (WM, 25 Dec 2026)', async ({ page }) => {
  const read = () =>
    page.evaluate(() => {
      const rect = (el: Element) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height, right: x + width, bottom: y + height };
      };
      const one = (selector: string) => rect(document.querySelector(selector)!);
      const size = (selector: string) => parseFloat(getComputedStyle(document.querySelector(selector)!).fontSize);
      return {
        banner: one('.daily-card'),
        go: one('.daily-card .daily-go'),
        words: one('.daily-card .daily-countdown'),
        // Where the result's words end: "out of 50", or a perfect day's line.
        result: one('.daily-card .daily-out-of, .daily-card .daily-perfect'),
        figure: size('.daily-card .daily-result strong'),
        // Everything else written on the banner is smaller than the figure.
        others: Math.max(...['.daily-card .daily-line', '.daily-card .daily-go', '.daily-card .daily-out-of'].filter((selector) => document.querySelector(selector)).map(size)),
        scroll: document.documentElement.scrollHeight - window.innerHeight,
      };
    });
  // An iPhone 16's Safari, the smallest iPhone, and the narrowest phone there is.
  const PHONES = [
    { width: 390, height: 664 },
    { width: 375, height: 548 },
    { width: 320, height: 548 },
  ];
  for (const [hash, perfect] of [['#/home', false], ['#/', false], ['#/home', true], ['#/', true]] as const) {
    await page.setViewportSize(PHONES[0]);
    await page.goto(`/${hash}`);
    // The two results there are: a figure out of 50, and the widest, a perfect day's line with its time.
    await playToday(page, 'world', FIVE, perfect);
    await page.reload();
    const banner = page.locator('.daily-card');
    await expect(banner.locator('.daily-go')).toHaveText('Scorecard');
    await expect(banner.locator('.daily-result')).toContainText(perfect ? 'Perfect in 1:42' : '27 out of 50');
    // The day's number and its five marks are on the scorecard: here they are read out, and not drawn.
    await expect(banner).toHaveAccessibleName(
      perfect
        ? /^Scorecard\. See answers and share: Daily #\d+.*Perfect in 1:42\s*\. Answers: 10 out of 10, gold;/
        : /^Scorecard\. See answers and share: Daily #\d+.*27 out of 50\s*\. Answers: 10 out of 10, gold; 8 out of 10, gold; 6 out of 10, silver; 3 out of 10, bronze; 0 out of 10, miss/,
    );
    await expect(banner.locator('.score-chip')).toHaveCount(0);
    // No streak yet (a first day), so the small line is the wait alone.
    await expect(banner.locator('.daily-line')).toHaveText(/^Daily #\d+[^.]*\. Next Daily in \d{1,2}:\d\d:\d\d$/);
    await page.evaluate(() => document.fonts.ready);
    for (const phone of PHONES) {
      const where = `${hash} at ${phone.width}×${phone.height}${perfect ? ', a perfect day' : ''}`;
      await page.setViewportSize(phone);
      await expect.poll(async () => (await read()).go.height, where).toBe(phone.height > 640 ? 44 : 30);
      const at = await read();
      // "Scorecard" in a button no wider than "Play" is on a phone of full height, and hardly wider on a short one.
      expect(at.go.width, `${where}: the button's width`).toBeLessThanOrEqual(phone.height > 640 ? 108 : 90);
      if (!perfect) expect(at.figure, `${where}: the figure is the largest thing on the banner`).toBeGreaterThan(at.others * 1.5);
      // The banner is as tall as before it was played: 73 px, or 55 on a short phone (51 there before play).
      expect(at.banner.height, `${where}: the banner's height`).toBe(phone.height > 640 ? 73 : 55);
      expect(at.words.right, `${where}: the small line ends inside the banner`).toBeLessThanOrEqual(at.banner.right);
      // The result's words end clear of the button, with a gap to spare.
      expect(at.go.x - at.result.right, `${where}: the result stops short of the button`).toBeGreaterThanOrEqual(12);
      expect(at.scroll, `${where}: the page still doesn't scroll`).toBe(0);
    }
  }
});

test('the played banner’s small line: the streak from its second day, “New best” on the day the best is beaten, and all of it inside the banner on every phone (WM, 25 Dec 2026)', async ({ page }) => {
  /** Today's Daily with these scores, a Daily five days ago with those, a streak of so many days, and the best kept. */
  const played = (today: number[], earlier: number[] | null, streak: number, best: number | null) =>
    page.evaluate(
      ([scores, before, days, kept]) => {
        const day = (ago: number): string => new Date(Date.now() - ago * 864e5).toISOString().slice(0, 10);
        const daily = (on: string, of: readonly number[]) => ({ scope: 'world', day: on, number: 22, dimensions: [], unitIds: [], scores: of, max: 25000, completedAt: new Date().toISOString(), results: [] });
        const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
        const dailies = { [`world:${day(0)}`]: daily(day(0), scores), ...(before ? { [`world:${day(5)}`]: daily(day(5), before) } : {}) };
        const bests = { ...store.bests, ...(kept === null ? {} : { 'marks:daily:world': kept }) };
        localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, dailies, bests, streak: { days, lastDay: day(0), freezes: 0 } }));
      },
      [today, earlier, streak, best] as const,
    );
  const banner = page.locator('.daily-card');
  const small = banner.locator('.daily-line');
  const MARKS_27 = [5000, 4200, 3100, 1700, 0];
  const MARKS_41 = [5000, 5000, 5000, 4200, 1700];
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/#/');

  // A first day: no streak to speak of, and a first Daily sets the best without a word, as its result does.
  await played(MARKS_27, null, 1, 27);
  await page.reload();
  await expect(small).toHaveText(/^Daily #\d+[^.]*\. Next Daily in \d{1,2}:\d\d:\d\d$/);
  await expect(banner.locator('.daily-streak, .daily-best')).toHaveCount(0);

  // The fifth day in a row, and the best only equalled: the streak, then the wait.
  await played(MARKS_27, MARKS_27, 5, 27);
  await page.reload();
  await expect(banner.locator('.daily-streak')).toHaveText('5-day streak');
  await expect(banner.locator('.daily-best')).toHaveCount(0);
  await expect(small).toHaveText(/\. 5-day streak · \. Next Daily in \d{1,2}:\d\d:\d\d$/);

  // The best beaten: said first, in the gold of the result's own "New best!", and the clock's words give way.
  await played(MARKS_41, MARKS_27, 123, 41);
  await page.reload();
  await expect(banner.locator('.daily-best')).toHaveText('New best');
  await expect(small).toHaveText(/\. New best · \. 123-day streak · \. Next in \d{1,2}:\d\d:\d\d$/);
  await expect(banner).toHaveAccessibleName(/Daily #\d+[^.]*\. New best\s*\. 123-day streak\s*\. /);
  // The same on Home, which has the same banner.
  await page.goto('/#/home');
  await expect(banner.locator('.daily-best')).toHaveText('New best');
  await page.goto('/#/');
  await expect(banner.locator('.daily-best')).toHaveText('New best');
  await page.evaluate(() => document.fonts.ready);
  const fits = () =>
    page.evaluate(() => {
      const edge = document.querySelector('.daily-card')!.getBoundingClientRect().right;
      const line = document.querySelector<HTMLElement>('.daily-card .daily-line')!;
      const seen = (el: Element | null): boolean => Boolean(el) && el!.getBoundingClientRect().width > 2;
      return {
        spare: Math.floor(edge - document.querySelector('.daily-card .daily-countdown')!.getBoundingClientRect().right),
        cut: line.scrollWidth > line.clientWidth + 1,
        streak: seen(document.querySelector('.daily-card .daily-streak-too')),
        oneLine: line.getBoundingClientRect().height < 24,
        height: document.querySelector('.daily-card')!.getBoundingClientRect().height,
      };
    });
  // The longest the line gets: a new best on the 123rd day of a streak. It fits from 360 px; narrower than that the
  // streak is read out and not shown that day, so the wait for the next Daily is never the part cut off.
  for (const [width, height, streak] of [[430, 739, true], [390, 664, true], [375, 548, true], [360, 700, true], [344, 700, false], [320, 568, false]] as const) {
    await page.setViewportSize({ width, height });
    const at = await fits();
    expect({ ...at, spare: at.spare >= 0 }, `${width}×${height}`).toEqual({ spare: true, cut: false, streak, oneLine: true, height: height > 640 ? 73 : 55 });
    await expect(banner, `${width}×${height}: still read out`).toHaveAccessibleName(/123-day streak/);
  }
});

const SPACE_PHONES = [
  { width: 390, height: 664 }, // an iPhone 16's Safari
  { width: 375, height: 548 }, // the smallest iPhone
  { width: 360, height: 700 },
  { width: 390, height: 763 }, // an iPhone 16 from its Home Screen: Home's space is over the ceiling here
  { width: 430, height: 839 },
];
test('the white space under the Daily on the Games page is the white space over Home’s globe, and never more than the banner is tall; the games are on a card narrower than the page (WM, 25 Dec 2026)', async ({ page }) => {
  test.setTimeout(120_000);
  // A straight edge looks nearer than a round one: the title's capitals start 8 px lower than the top of the globe's rim.
  const OPTICAL = 8;
  /** On Home: from the foot of the banner to the top of the rim's band, and the banner's height. */
  const onHome = async (): Promise<{ space: number; banner: number }> => {
    // Once the globe has taken its size (it measures the room it has).
    await expect
      .poll(async () => {
        const first = await globe(page).boundingBox();
        await page.waitForTimeout(150);
        const second = await globe(page).boundingBox();
        return Boolean(first && second && JSON.stringify(first) === JSON.stringify(second));
      })
      .toBe(true);
    return page.evaluate(() => {
      const banner = document.querySelector('.daily-card')!.getBoundingClientRect();
      const rim = document.querySelector('.front-stage .hero-rim')!.getBoundingClientRect();
      return { space: rim.top - 4.5 - banner.bottom, banner: banner.height };
    });
  };
  /** On the Games page: from the foot of the banner to the title's capitals, and how the card stands. */
  const onGames = () =>
    page.evaluate(() => {
      const banner = document.querySelector('.daily-card')!.getBoundingClientRect();
      const head = document.querySelector('.games-head')!.getBoundingClientRect();
      const card = document.querySelector('nav.mode-tiles')!.getBoundingClientRect();
      const stage = document.querySelector('.games-stage')!;
      const rows = [...document.querySelectorAll('nav.mode-tiles .mode-tile')].map((row) => row.getBoundingClientRect());
      const art = document.querySelector('nav.mode-tiles .mode-tile-art')!.getBoundingClientRect();
      return {
        space: head.top + 3 - banner.bottom,
        banner: banner.height,
        inset: [card.left - banner.left, banner.right - card.right].map(Math.round),
        titleOverPictures: Math.abs(head.left - art.left) <= 0.5,
        cardUnderTitle: card.top - head.bottom,
        shortest: Math.min(...rows.map((row) => row.height)),
        tallest: Math.max(...rows.map((row) => row.height)),
        scroll: stage.scrollHeight - stage.clientHeight,
        page: document.documentElement.scrollHeight - window.innerHeight,
        underTheBar: rows.filter((row) => row.bottom > document.querySelector('.tab-bar')!.getBoundingClientRect().top + 0.5).length,
      };
    });
  // What is under Home's globe decides its space: the warm-up (the World, until the Daily is begun), nothing (中国
  // before its Daily; the World with its Daily under way), or the line that names the day's places (once played).
  const STATES: Array<[string, 'world' | 'china', (page: Page) => Promise<unknown>]> = [
    ['the World, with the warm-up under its globe', 'world', async () => undefined],
    ['中国, with nothing under its globe', 'china', async () => undefined],
    ['the World, its Daily under way', 'world', beginToday],
    ['the World, its Daily played', 'world', (p) => playToday(p, 'world', FIVE)],
    ['中国, its Daily played', 'china', (p) => playToday(p, 'china', FIVE_CHINA)],
  ];
  for (const [state, scope, prepare] of STATES) {
    await page.setViewportSize(SPACE_PHONES[0]);
    await page.goto('/#/home');
    await page.evaluate(() => localStorage.removeItem('geofusion-v3'));
    await page.reload();
    await prepare(page);
    for (const phone of SPACE_PHONES) {
      const where = `${state}, at ${phone.width}×${phone.height}`;
      await page.setViewportSize(phone);
      await page.goto(scope === 'world' ? '/#/home' : '/#/home/china');
      await page.reload();
      await expect(globe(page)).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const home = await onHome();
      await page.goto(scope === 'world' ? '/#/' : '/#/china');
      await expect(page.locator('nav.mode-tiles .mode-tile').first()).toBeVisible();
      const games = await onGames();
      expect(games.banner, `${where}: the banner is as tall on both pages`).toBe(home.banner);
      // Home's space, and never more than the banner's own height: on a tall screen Home's was too much here. The
      // banner as a player who has finished a Daily has it, that is: a new player's has a line more ("Five questions.
      // One go."), and the space is no greater for it.
      const wanted = Math.min(home.space + OPTICAL, home.banner, phone.height > 640 ? 73 : 55);
      expect(Math.abs(games.space - wanted), `${where}: ${games.space.toFixed(1)} px under the Daily, for ${home.space.toFixed(1)} px over Home’s globe`).toBeLessThanOrEqual(1);
      // The card: narrower than the Daily over it by the same on both sides, its title in line with its pictures.
      expect(games.inset[0], `${where}: the card’s sides`).toBe(games.inset[1]);
      expect(games.inset[0], `${where}: narrower than the Daily`).toBeGreaterThanOrEqual(phone.width < 390 ? 2 : 10);
      expect(games.titleOverPictures, `${where}: the title starts where the pictures do`).toBe(true);
      expect(games.cardUnderTitle, `${where}: the card is right under its title`).toBeLessThanOrEqual(8);
      // Every game in view, a row no shorter than 40 px and no taller than 64, and nothing scrolls.
      expect({ scroll: games.scroll, page: games.page, underTheBar: games.underTheBar }, where).toEqual({ scroll: 0, page: 0, underTheBar: 0 });
      expect(games.shortest, `${where}: the shortest row`).toBeGreaterThanOrEqual(40);
      expect(games.tallest, `${where}: the tallest row`).toBeLessThanOrEqual(64.5);
    }
  }
});

test('“How scoring works” on a Daily’s result opens the one table: every mark from 10 to 0 beside its line, then the medals’ key, all in view on both phones without scrolling', async ({ page }) => {
  for (const phone of [
    { width: 390, height: 664 },
    { width: 375, height: 548 },
  ]) {
    const where = `at ${phone.width}×${phone.height}`;
    await page.setViewportSize(phone);
    await page.goto('/#/');
    await playToday(page, 'world', FIVE);
    // The result page is rebuilt from the answers the app keeps with a Daily, so this one is given its five.
    await page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
      const key = `world:${new Date().toISOString().slice(0, 10)}`;
      const dimensions = ['outline', 'capital', 'population', 'area', 'location'];
      const results = (store.dailies[key].scores as number[]).map((score, i) => ({ dimension: dimensions[i], rawScore: score, finalScore: score, hintUsed: false, isCorrect: score === 5000, guessLabel: 'x', answerLabel: 'y', feedback: '' }));
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, dailies: { ...store.dailies, [key]: { ...store.dailies[key], dimensions, results } } }));
    });
    await page.reload();
    await page.locator('.daily-card .daily-go').click();
    await expect(page.getByRole('heading', { name: 'Round complete: 27 out of 50. Pathfinder', exact: true }), where).toBeVisible();
    // A link that only explains: it opens a window over the result and changes nothing.
    const link = page.getByRole('button', { name: 'How scoring works' });
    await link.click();
    const sheet = page.getByRole('dialog', { name: 'How scoring works' });
    await expect(sheet, where).toContainText('Each answer scores up to 10. A Daily is out of 50.');
    const rows = sheet.locator('.scoring-table tbody tr');
    await expect(rows, where).toHaveCount(11);
    const lines = (await rows.locator('td').allInnerTexts()).map((text) => text.trim());
    expect(lines, where).toEqual([
      ...['1.1 times', 'inside it', '1.15 times', '150 km', '1.2 times', '300 km', '1.3 times', '500 km'],
      ...['1.4 times', '750 km', '1.5 times', '1,000 km', '1.75 times', '1,500 km', '2 times', '2,000 km'],
      ...['2.5 times', '2,500 km', '3 times', '3,500 km', 'more', 'further'],
    ]);
    // Each line's mark is in its medal's disc: 10 down to 0.
    await expect(rows.locator('.score-chip.mark-disc > :not(.sr-only)'), where).toHaveText(['10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0']);
    // The medals' key is here on the smallest phone too: a result has no room for it there.
    await expect(sheet.locator('.score-legend'), where).toBeVisible();
    await expect(sheet.locator('.score-legend'), where).toContainText(/Gold 8 to 10\s*Silver 5 to 7\s*Bronze 3 and 4/);
    await expect(sheet, where).toContainText('Outline and capital: 10 or 0.');
    // The Daily has no hints, so their cost isn't mentioned.
    await expect(sheet, where).not.toContainText(/hint/i);
    const fit = await sheet.evaluate((dialog) => {
      const body = dialog.querySelector('.sheet-body')!;
      const last = dialog.querySelector('.scoring-help')!.lastElementChild!.getBoundingClientRect();
      return { dialog: dialog.scrollHeight - dialog.clientHeight, body: body.scrollHeight - body.clientHeight, last: last.bottom, screen: window.innerHeight };
    });
    expect(fit.dialog, `${where}: the window doesn't scroll`).toBeLessThanOrEqual(1);
    expect(fit.body, `${where}: nor what is in it`).toBeLessThanOrEqual(1);
    expect(fit.last, `${where}: its last line is on the screen`).toBeLessThanOrEqual(fit.screen);
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toBeHidden();
    await expect(link, where).toBeFocused();
  }
});

test('Home passes the accessibility rules in both themes, and with the Daily under way the globe is a picture only', async ({ page }) => {
  await beginToday(page);
  await expect(globe(page)).toBeVisible();
  await page.waitForTimeout(1200);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), scheme).toEqual([]);
  }
  // Hidden from screen readers and passed over by the Tab key, with nothing written under it (the line that comes with
  // the day's places is hidden too: see that test), and a tap on it does nothing: no page change, no scroll. The one
  // globe that is more than a picture is the World's before its Daily is begun (e2e/warm-up.spec.ts).
  await expect(page.locator('.front-stage .hero-globe')).toHaveAttribute('aria-hidden', 'true');
  await expect(globe(page)).not.toHaveAttribute('tabindex');
  await expect(page.locator('.warm-up')).toHaveCount(0);
  await expect(line(page)).toHaveCount(0);
  const box = (await globe(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/home$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});

// Home's globe turned by hand (WM's yes of 23 Dec 2026). The rules and their settings are src/engine/globeTurn.ts
// (unit-tested); these check that a hand on the real page does what they say. The globe's box says where it faces
// (data-facing, a longitude), what it is doing (data-motion) and which of the day's places is in front (data-front).
// Presses are sent as pointer events, all of one press's moves in one go where a push is wanted, so that a slow
// machine can only make a wait longer, never change what the hand did.

/** The settings these tests go by (src/engine/globeTurn.ts; its own test holds them to these figures). */
const HAND = { slop: 8, rest: 2000, opening: 4000, runOn: (400 - 2) * 0.65 };
/** The World's globe is seen from 22° north; the 3D one from 2.469 globe radii, through a lens 50° high. */
const VIEW = { lat: 22, far: 2.469, half: Math.tan((25 * Math.PI) / 180) };
const RAD = Math.PI / 180;
/** The degrees of longitude a px of drag turns each globe in a box `size` px across: the land in the middle follows the finger. */
const perPx = {
  moving: (size: number): number => 1 / ((size / 2 / VIEW.half / (VIEW.far - 1)) * Math.cos(VIEW.lat * RAD) * RAD),
  // The drawn globe's disc is 152 of its drawing's 320 units in radius.
  drawn: (size: number): number => 1 / (((152 / 320) * size) * Math.cos(VIEW.lat * RAD) * RAD),
};
/**
 * Has the page write down each change of what the globe is doing, with the page's own time and where the globe then
 * faced: how long a slow machine takes to ask is then no part of what is measured.
 */
type Motion = { motion: string; at: number; facing: number };
const watchMotion = (page: Page): Promise<void> =>
  page.evaluate(() => {
    const box = document.querySelector('.front-stage .hero-globe-box')!;
    const seen: Array<{ motion: string; at: number; facing: number }> = [];
    (window as unknown as { globeMotions: typeof seen }).globeMotions = seen;
    let last = box.getAttribute('data-motion');
    new MutationObserver(() => {
      const motion = box.getAttribute('data-motion') ?? '';
      if (motion === last) return;
      last = motion;
      seen.push({ motion, at: performance.now(), facing: Number(box.getAttribute('data-facing')) });
    }).observe(box, { attributes: true, attributeFilter: ['data-motion'] });
  });
/** The globe's last rest that has ended: where it stood, how long it stood there, and where it was when it turned by itself again. */
const lastRest = (page: Page): Promise<{ stood: number; ms: number; went: number }> =>
  page.evaluate(() => {
    const seen = (window as unknown as { globeMotions: Motion[] }).globeMotions;
    for (let i = seen.length - 1; i > 0; i -= 1) {
      if (seen[i].motion === 'own' && seen[i - 1].motion === 'rest') return { stood: seen[i - 1].facing, ms: seen[i].at - seen[i - 1].at, went: seen[i].facing };
    }
    throw new Error(`the globe has not rested and turned on: ${JSON.stringify(seen)}`);
  });
/**
 * One press through the points, and after each of its moves the `touchmove` a phone sends with it: whether the globe
 * kept that move from the page (the page may then not scroll with it). The browser then takes the press away.
 */
const kept = (page: Page, points: Array<[number, number]>): Promise<boolean[]> =>
  page.evaluate((path) => {
    const [x0, y0] = path[0];
    const target = document.elementFromPoint(x0, y0)!;
    const send = (type: string, [x, y]: [number, number]): boolean =>
      target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 9, isPrimary: true, pointerType: 'touch', clientX: x, clientY: y, button: 0, buttons: 1 }));
    send('pointerdown', path[0]);
    const was = path.slice(1).map((point) => {
      send('pointermove', point);
      return !target.dispatchEvent(new Event('touchmove', { bubbles: true, cancelable: true }));
    });
    send('pointercancel', path[path.length - 1]);
    return was;
  }, points);
/** A drag of 50 px to the right from a point: the first 9 px are the tap's allowance and the start of the drag. */
const dragRight = (from: [number, number]): Array<[number, number]> => [from, [from[0] + 9, from[1]], [from[0] + 29, from[1]], [from[0] + 59, from[1]]];
/** Today's finished Daily (playToday) given what the app keeps of each answer, so that its result page can be opened and each place has its kind of question. */
const KINDS = ['outline', 'capital', 'population', 'area', 'location'];
const withAnswers = (page: Page, scope: 'world' | 'china') =>
  page.evaluate(
    ([of, dimensions]) => {
      const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
      const key = `${of}:${new Date().toISOString().slice(0, 10)}`;
      const results = (store.dailies[key].scores as number[]).map((score, i) => ({ dimension: dimensions[i], rawScore: score, finalScore: score, hintUsed: false, isCorrect: score === 5000, guessLabel: 'x', answerLabel: 'y', feedback: '' }));
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, dailies: { ...store.dailies, [key]: { ...store.dailies[key], dimensions, results } } }));
    },
    [scope, KINDS] as const,
  );
/** Where each of these places is, as Home has it: the point its name is written at on a map. */
const whereAre = (page: Page, ids: string[]): Promise<Array<{ lat: number; lng: number }>> =>
  page.evaluate(async (wanted) => {
    const file = (await (await fetch('/data/world-facts.json')).json()) as { units: Array<{ id: string; centroid: { lat: number; lng: number }; labelPoint?: { lat: number; lng: number } }> };
    return wanted.map((id) => {
      const unit = file.units.find((candidate) => candidate.id === id)!;
      return unit.labelPoint ?? unit.centroid;
    });
  }, ids);
/** The line's disc and words while it names a place: ["10", "great", "Outline · Croatia"]. */
const named = (page: Page): Promise<string[]> =>
  line(page).evaluate((says) => {
    const chip = says.querySelector('.score-chip');
    return [chip?.textContent ?? '', ['great', 'good', 'close', 'miss'].find((band) => chip?.classList.contains(band)) ?? '', says.querySelector('.front-name')?.textContent ?? ''];
  });

test('Home’s globe turns by hand: a sideways drag turns it with the land under the finger, a push runs on and slows to a stop, and left alone it turns by itself again (WM, 23 Dec 2026)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await beginToday(page);
  const box = globe(page);
  await expect(box.locator('.hero-globe-3d canvas')).toBeVisible({ timeout: 60_000 });
  // It turns by itself, slowly and to the west, as it always has.
  await expect(box).toHaveAttribute('data-motion', 'own');
  const first = await facing(page);
  await page.waitForTimeout(1000);
  const drift = round(first, await facing(page));
  expect(drift, 'its own turning in a second or so').toBeLessThan(-0.5);
  expect(drift).toBeGreaterThan(-8);
  // A sideways drag is the globe's; up, down and a pinch stay the page's.
  expect(await box.evaluate((el) => getComputedStyle(el).touchAction)).toBe('pan-y pinch-zoom');
  const { x, y, width, height } = (await box.boundingBox())!;
  const middle: [number, number] = [x + width / 2, y + height / 2];
  const each = perPx.moving(width);
  await watchMotion(page);
  /** Left alone for two seconds it turns by itself again, from where it stood (WM, 23 Dec 2026: two, not four). */
  const turnsOnFrom = async (stood: number, words: string): Promise<void> => {
    await expect(box, words).toHaveAttribute('data-motion', 'own', { timeout: 20_000 });
    const rest = await lastRest(page);
    expect(Math.abs(round(stood, rest.stood)), `${words}: it stood at ${rest.stood}`).toBeLessThanOrEqual(0.2);
    expect(rest.ms, `${words}: left alone for two seconds`).toBeGreaterThan(HAND.rest - 200);
    expect(rest.ms, `${words}: and not for much longer`).toBeLessThan(HAND.rest + 1500);
    expect(Math.abs(round(rest.stood, rest.went)), `${words}: from where it stood`).toBeLessThanOrEqual(0.5);
  };

  // A drag of 50 px to the right, the finger then resting on the globe for over half a second before it lifts. The
  // globe has turned by what 50 px of its middle are, and by nothing more: held, it does not turn by itself.
  let before = await hand(page, dragRight(middle), { gap: 20, hold: 600 });
  await expect(box).toHaveAttribute('data-motion', 'rest');
  const dragged = await facing(page);
  expect(Math.abs(round(before - 50 * each, dragged)), `dragged from ${before} to ${dragged}`).toBeLessThanOrEqual(0.5);
  // No push, so it stays where it was let go...
  await page.waitForTimeout(400);
  expect(await facing(page)).toBe(dragged);
  await expect(box).toHaveAttribute('data-motion', 'rest');
  // ...and left alone it turns by itself again, from there.
  await turnsOnFrom(dragged, 'after a drag');

  // A push: the same drag with the finger lifted while it is moving. The globe runs on and slows to a stop, as far
  // as the rules say the fastest push goes, however many pictures this machine draws of it; and it is from that stop
  // that its two seconds are counted.
  before = await hand(page, dragRight(middle));
  await expect(box).toHaveAttribute('data-motion', 'run');
  const stops = wrap(before - 50 * each - HAND.runOn);
  await expect(box).toHaveAttribute('data-motion', 'own', { timeout: 30_000 });
  const ran = (await lastRest(page)).stood;
  expect(Math.abs(round(stops, ran)), `pushed from ${before}, it stopped at ${ran}`).toBeLessThanOrEqual(2);
  await turnsOnFrom(ran, 'after a push');

  // A finger that lands on the turning globe stops it at once; a press that goes up or down is not a drag, and one
  // the browser takes for a scroll is not either: the globe is then as if it had not been touched.
  for (const cancel of [false, true]) {
    before = await hand(page, [middle, [middle[0] + 3, middle[1] + 20], [middle[0] + 5, middle[1] + 60]], { gap: 20, hold: 300, cancel });
    await expect(box, cancel ? 'taken by the browser' : 'up and down').toHaveAttribute('data-motion', 'own', { timeout: 2000 });
    expect(Math.abs(round(before, await facing(page)))).toBeLessThanOrEqual(3);
  }
  // With no places marked on it a tap does nothing: no place, no page, and the globe turns on.
  await hand(page, [middle]);
  await expect(box).toHaveAttribute('data-motion', 'own', { timeout: 2000 });
  await expect(box).not.toHaveAttribute('data-front');
  await expect(page).toHaveURL(/#\/home$/);
  await expect(line(page)).toHaveCount(0);
  // Safari goes on judging a press after it has begun: a drag of the globe that then drifts up or down it took for a
  // scroll of the page, and let the globe go (seen in the iOS Simulator; no other browser here does it). So once a
  // press is a drag of the globe its moves are kept from the page, wherever the finger then goes; and only then: a
  // press still within the tap's allowance, and one going up or down, are the page's to take.
  expect(await kept(page, [middle, [middle[0] + 4, middle[1] + 2], [middle[0] + 30, middle[1] + 6], [middle[0] + 60, middle[1] + 40]])).toEqual([false, true, true]);
  expect(await kept(page, [middle, [middle[0] + 2, middle[1] + 20], [middle[0] + 4, middle[1] + 60]])).toEqual([false, false]);
  // Nothing of this moved the page.
  expect(await page.evaluate(() => [window.scrollY, document.documentElement.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - window.innerWidth])).toEqual([0, 0, 0]);
});

test('once the Daily is played each of its five places comes to the front at a tap, is named under the globe as its row on the result is, and a tap on its mark opens that answer (WM, 23 Dec 2026)', async ({ page }) => {
  test.setTimeout(180_000); // fourteen turns of the globe, at a few pictures a second on a slow machine
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/#/home');
  await playToday(page, 'world', FIVE);
  await withAnswers(page, 'world');
  await page.reload();
  const box = globe(page);
  await expect(box.locator('.hero-globe-3d canvas')).toBeVisible({ timeout: 60_000 });
  const says = line(page);
  // As it opens the line says what the marks are, and no place is in front yet.
  await expect(says).toHaveText('Today’s five places, and the medals you won.');
  await expect(box).not.toHaveAttribute('data-front');
  const plain = (await says.boundingBox())!;
  const places = await whereAre(page, FIVE);
  const { x, y, width, height } = (await box.boundingBox())!;
  const middle: [number, number] = [x + width / 2, y + height / 2];
  /** Where a place's mark is on the moving globe while it faces `lng`: the camera's own arithmetic. */
  const seenAt = (place: { lat: number; lng: number }, lng: number): [number, number] => {
    const out = (lat: number, at: number): number[] => [Math.cos(lat * RAD) * Math.sin(at * RAD), Math.sin(lat * RAD), Math.cos(lat * RAD) * Math.cos(at * RAD)];
    const dot = (a: number[], b: number[]): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a: number[], b: number[]): number[] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const eye = out(VIEW.lat, lng);
    const ahead = eye.map((v) => -v);
    const right = cross(ahead, [0, 1, 0]);
    const size = Math.hypot(...right);
    const east = right.map((v) => v / size);
    const north = cross(east, ahead);
    const from = out(place.lat, place.lng).map((v, i) => v - eye[i] * VIEW.far);
    const deep = dot(from, ahead);
    return [middle[0] + ((dot(from, east) / deep / VIEW.half) * width) / 2, middle[1] - ((dot(from, north) / deep / VIEW.half) * height) / 2];
  };
  /**
   * A tap on a place's mark wherever the turning globe has it at that moment. Where it is for each tenth of a degree the
   * globe may face is worked out first, and the page looks it up as it taps: asked and then tapped, a slow machine's
   * globe had turned on and the tap missed (23 Dec 2026). `when`: taps at the first picture in which the globe is doing
   * this. Says what it was doing, and which place was in front, as the finger came down.
   */
  const tapMark = async (place: { lat: number; lng: number }, when?: string): Promise<{ motion: string | null; front: string | null }> => {
    const at: Record<string, [number, number]> = {};
    for (let tenths = -500; tenths <= 500; tenths += 1) {
      const lng = place.lng + tenths / 10;
      at[Number(wrap(lng).toFixed(1))] = seenAt(place, lng);
    }
    return page.evaluate(async ([spots, wanted]) => {
      const globe = document.querySelector('.front-stage .hero-globe-box')!;
      while (wanted && globe.getAttribute('data-motion') !== wanted) await new Promise(requestAnimationFrame);
      const was = { motion: globe.getAttribute('data-motion'), front: globe.getAttribute('data-front') };
      const [px, py] = spots[Number(globe.getAttribute('data-facing'))];
      const target = document.elementFromPoint(px, py)!;
      for (const type of ['pointerdown', 'pointerup'])
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 12, isPrimary: true, pointerType: 'touch', clientX: px, clientY: py, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
      return was;
    }, [at, when] as const);
  };
  /** The globe has come to rest facing a place, which is in front and named. */
  const arrived = async (index: number, chip: string, band: string, words: string): Promise<void> => {
    await expect(box, words).toHaveAttribute('data-front', String(index), { timeout: 15_000 });
    // Asked of the page itself at each picture it draws: the globe rests for two seconds only, and a slow machine's
    // questions could miss them.
    await page.waitForFunction(
      (lng) => {
        const globe = document.querySelector('.front-stage .hero-globe-box')!;
        const off = Number(globe.getAttribute('data-facing')) - lng;
        return globe.getAttribute('data-motion') === 'rest' && Math.abs(((((off + 180) % 360) + 360) % 360) - 180) <= 0.3;
      },
      places[index].lng,
      { timeout: 15_000 },
    );
    expect(await named(page), words).toEqual([chip, band, words]);
  };
  // A tap on the globe away from every mark (low on its disc, over the South Atlantic or the Indian Ocean) turns it
  // to the next of the five in the order asked: all five, and round to the first again, without a drag.
  const away: [number, number] = [middle[0], middle[1] + height * 0.38];
  const rows: Array<[string, string, string]> = [
    ['10', 'great', 'Outline · Croatia'],
    ['8', 'great', 'Capital · Czech Republic'],
    ['6', 'good', 'Population · Rwanda'],
    ['3', 'close', 'Area · Myanmar'],
    ['0', 'miss', 'Location · Singapore'],
  ];
  /**
   * Turns the globe by hand to face away from all five, so that none is in front for the ten seconds after. It turns by
   * itself from the start, and on a slow machine it had brought Rwanda to the front before the first tap, which then
   * went on from there (23 Dec 2026).
   */
  const turnAway = async (): Promise<void> => {
    const clear = async (): Promise<boolean> => {
      const lng = await facing(page);
      return places.every((place) => Math.abs(round(lng, place.lng)) > 40);
    };
    for (let drags = 0; drags < 12 && !(await clear()); drags += 1) await hand(page, dragRight(middle), { gap: 20, hold: 200 });
    expect(await clear(), 'no place is near the middle').toBe(true);
    await expect(box).not.toHaveAttribute('data-front');
  };
  await turnAway();
  // The page writes down every change of the place in front, from the first tap on.
  await page.evaluate(() => {
    const el = document.querySelector('.front-stage .hero-globe-box')!;
    const fronts: Array<string | null> = [];
    (window as unknown as { globeFronts: typeof fronts }).globeFronts = fronts;
    new MutationObserver(() => fronts.push(el.getAttribute('data-front'))).observe(el, { attributes: true, attributeFilter: ['data-front'] });
  });
  // The first two taps come one on the other: the second finger lands while the globe is still turning to Croatia
  // (a turn of 40° takes over a third of a second) and stays down a moment. The globe stops under it, and the line
  // goes on naming Croatia until that press is a tap, which turns the globe on to the Czech Republic.
  await page.evaluate(
    async ([px, py]) => {
      const target = document.elementFromPoint(px, py)!;
      const send = (type: string): boolean =>
        target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 11, isPrimary: true, pointerType: 'touch', clientX: px, clientY: py, button: 0, buttons: type === 'pointerup' ? 0 : 1 }));
      const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
      send('pointerdown');
      send('pointerup');
      await wait(150);
      send('pointerdown');
      await wait(150);
      send('pointerup');
    },
    away,
  );
  await arrived(1, ...rows[1]);
  for (const index of [2, 3, 4, 0]) {
    await hand(page, [away]);
    await arrived(index, ...rows[index]);
  }
  // Each tap named the place the globe was going to, from the tap itself, and nothing else on the way: neither a
  // place it passed, nor a neighbour reached a moment sooner (Croatia and the Czech Republic are two degrees apart,
  // and in the iOS Simulator the wrong one of them was named for an instant), nor the line's first words again
  // while a finger was down (in the Simulator it did, tapping quickly).
  expect(await page.evaluate(() => (window as unknown as { globeFronts: Array<string | null> }).globeFronts)).toEqual(['0', '1', '2', '3', '4', '0']);
  // The line is one line of the height it had, hidden from screen readers with the picture, and clear of the tab bar.
  const naming = (await says.boundingBox())!;
  expect([naming.y, naming.height], 'the line keeps its place and its height').toEqual([plain.y, plain.height]);
  await expect(says).toHaveAttribute('aria-hidden', 'true');
  await expectLineClear(page);
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBe(0);

  // Croatia is in front. A tap on another place's mark (Rwanda's, which is in view) turns the globe to that one.
  await tapMark(places[2]);
  await arrived(2, ...rows[2]);
  // Left alone it turns by itself again, and the place stays named while it is near the middle.
  // A tap on the mark of the place in front opens that answer's window here, over the globe: Home stays (WM, 23 Dec
  // 2026: going to the result page for it was too abrupt). The window rises, so it is not there all at once.
  expect(await tapMark(places[2], 'own')).toEqual({ motion: 'own', front: '2' });
  const answer = page.getByRole('dialog', { name: 'Population · Rwanda' });
  await expect(answer).toBeVisible();
  expect(await answer.evaluate((el) => getComputedStyle(el).animationName)).toBe('front-answer-rises');
  await expect(answer).toContainText('6 out of 10 · silver');
  await expect(page.locator('dialog[open]')).toHaveCount(1);
  await expect(page).toHaveURL(/#\/home$/);
  // Its title has the focus: it is read first, and Close is not outlined as if a keyboard had chosen it (Safari did that).
  await expect(answer.getByRole('heading', { name: 'Population · Rwanda' })).toBeFocused();
  expect(await answer.getByRole('heading', { name: 'Population · Rwanda' }).evaluate((el) => getComputedStyle(el).outlineStyle)).toBe('none');
  // The globe waits behind it, longer than it rests by itself, and turns again once the window has closed.
  await expect(box).toHaveAttribute('data-motion', 'held');
  const waiting = await facing(page);
  await page.waitForTimeout(2500);
  expect(await facing(page)).toBe(waiting);
  await expect(box).toHaveAttribute('data-motion', 'held');
  await watchMotion(page);
  await answer.getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(box).toHaveAttribute('data-motion', 'own', { timeout: 15_000 });
  expect((await lastRest(page)).stood, 'it rests where it waited, then turns on').toBe(waiting);

  // A real touch, with all a browser makes of one: the click it sends as the finger lifts would land on the window
  // that has just opened there, and close it or press what is under it. It is kept from the page. (A real touch can't
  // look up where the globe is, so each is made at one that has just come to rest. The last place turned to was Rwanda,
  // so with none in front the next is Myanmar.)
  await turnAway();
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { clicksSeen: string[] }).clicksSeen = seen;
    document.addEventListener('click', (event) => seen.push((event.target as Element).tagName), true);
  });
  await page.touchscreen.tap(...away);
  await arrived(3, ...rows[3]);
  await page.touchscreen.tap(...seenAt(places[3], await facing(page)));
  const next = page.getByRole('dialog', { name: 'Area · Myanmar' });
  await expect(next).toBeVisible();
  await page.waitForTimeout(500);
  await expect(next).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { clicksSeen: string[] }).clicksSeen)).toEqual([]);
  // A tap on the dimmed page above it closes it, as it does any window.
  await page.touchscreen.tap(195, 40);
  await expect(page.locator('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(/#\/home$/);
  // Its words are the result's own: the same row there opens the same window.
  await page.touchscreen.tap(...seenAt(places[3], await facing(page)));
  const here = await next.innerText();
  // A mistake reported from here is filed under the Daily, as one from the result is (WM, 24 Dec 2026).
  const learnAt = (await next.getByRole('link', { name: /^See .+ in Learn$/ }).getAttribute('href'))!;
  await next.getByRole('button', { name: 'Report a mistake' }).click();
  const [report] = await Promise.all([page.waitForRequest((request) => request.url().endsWith('/api/report-question')), next.getByRole('button', { name: 'Send', exact: true }).click()]);
  expect(report.postDataJSON()).toMatchObject({ mode: 'daily', scope: 'world', place: learnAt.split('/').pop() });
  await expect(next.getByText('Sent. EarthQuiz will check this question.')).toBeVisible();
  await next.getByRole('button', { name: 'Close' }).click();
  await page.locator('.daily-card .daily-go').click();
  await expect(page.getByRole('heading', { name: 'Round complete: 27 out of 50. Pathfinder', exact: true })).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.locator('.answer-row').nth(3).click();
  expect(await next.innerText()).toBe(here);
});

test('with motion reduced, or no 3D globe, the drawn globe is turned by hand too: a drag turns it, it never runs on or turns by itself, and a tap on a mark turns to it at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/#/home');
  await playToday(page, 'world', FIVE);
  await withAnswers(page, 'world');
  await page.reload();
  const box = globe(page);
  const marks = page.locator('.front-stage .hero-globe-svg .hero-place');
  await expect(marks).toHaveCount(5);
  await expect(box).toHaveAttribute('data-motion', 'still');
  await expect(line(page)).toHaveText('Today’s five places, and the medals you won.');
  const places = await whereAre(page, FIVE);
  const { x, y, width, height } = (await box.boundingBox())!;
  const middle: [number, number] = [x + width / 2, y + height / 2];
  const opened = await facing(page);
  const centreOf = async (mark: typeof marks): Promise<[number, number]> => {
    const at = (await mark.boundingBox())!;
    return [at.x + at.width / 2, at.y + at.height / 2];
  };

  // A drag of 50 px to the right, the finger lifted while it is moving: the land has followed it, and there it stays.
  await hand(page, dragRight(middle));
  await expect.poll(async () => Math.abs(round(opened - 50 * perPx.drawn(width), await facing(page)))).toBeLessThanOrEqual(0.2);
  const dragged = await facing(page);
  await page.waitForTimeout(700);
  expect(await facing(page), 'no run-on').toBe(dragged);
  await expect(box).toHaveAttribute('data-motion', 'still');
  // The drag has brought Rwanda within 15° of the middle (the globe opened facing 57° east and now faces about 39°;
  // Rwanda is at 30°): it is in front, and named. A touch is all it takes: the line does not wait to say so.
  expect(Math.abs(round(dragged, places[2].lng)), 'Rwanda, from the middle').toBeLessThan(15);
  await expect(box).toHaveAttribute('data-front', '2');
  expect(await named(page)).toEqual(['6', 'good', 'Population · Rwanda']);
  // Up and down is the page's, and a press the browser takes is no drag: the globe stays as it is.
  for (const cancel of [false, true]) {
    await hand(page, [middle, [middle[0] + 3, middle[1] + 20], [middle[0] + 5, middle[1] + 60]], { gap: 20, cancel });
    expect(await facing(page)).toBe(dragged);
  }
  await expect(box).toHaveAttribute('data-front', '2');

  // A tap on Myanmar's mark (the bronze one, the fourth asked): the globe faces Myanmar at once, its mark is the larger
  // one and drawn over the others, and the line names it as its row on the result does.
  const myanmar = page.locator('.front-stage .hero-globe-svg .hero-place.close');
  /** How many times larger than a plain mark each mark is drawn, in the order they are drawn (its group's own scale, down the picture). */
  const grown = (): Promise<number[]> => marks.evaluateAll((all) => all.map((mark) => Number(/scale\(\S+ (\S+)\)$/.exec(mark.parentElement!.getAttribute('transform')!)![1])));
  expect(await grown(), 'Rwanda’s, in front, is drawn last and larger').toEqual([1, 1, 1, 1, 1.35]);
  await hand(page, [await centreOf(myanmar)]);
  await expect(box).toHaveAttribute('data-front', '3');
  expect(Math.abs(round(places[3].lng, await facing(page)))).toBeLessThanOrEqual(0.05);
  const front = page.locator('.front-stage .hero-globe-svg .hero-place-front');
  await expect(front).toHaveCount(1);
  await expect(front).toHaveClass(/\bclose\b/);
  expect(await marks.last().evaluate((mark) => mark.classList.contains('hero-place-front')), 'drawn last, over the others').toBe(true);
  expect(await grown(), 'a third larger than the others').toEqual([1, 1, 1, 1, 1.35]);
  // In the middle of the picture a mark is a circle: Myanmar's is 1.35 times as wide as a plain mark is there (4.5% of the disc's radius).
  const plainMark = 2 * 0.045 * (152 / 320) * width;
  expect((await front.boundingBox())!.width / plainMark, 'its size on the screen').toBeGreaterThan(1.3);
  expect(await named(page)).toEqual(['3', 'close', 'Area · Myanmar']);
  await expectLineClear(page);
  // A tap away from the marks: the next in the order asked, Singapore, then round to Croatia.
  const away: [number, number] = [middle[0], middle[1] + height * 0.4];
  await hand(page, [away]);
  await expect(box).toHaveAttribute('data-front', '4');
  expect(await named(page)).toEqual(['0', 'miss', 'Location · Singapore']);
  await hand(page, [away]);
  await expect(box).toHaveAttribute('data-front', '0');
  expect(await named(page)).toEqual(['10', 'great', 'Outline · Croatia']);
  expect(Math.abs(round(places[0].lng, await facing(page)))).toBeLessThanOrEqual(0.05);
  // A tap on the mark in front opens that answer over the globe, at once (no rise, nothing dims in): and a mouse's does too.
  const [mx, my] = await centreOf(front);
  await page.mouse.click(mx, my);
  const answer = page.getByRole('dialog', { name: 'Outline · Croatia' });
  await expect(answer).toBeVisible();
  expect(await answer.evaluate((el) => [getComputedStyle(el).animationName, getComputedStyle(el, '::backdrop').animationName])).toEqual(['none', 'none']);
  await page.waitForTimeout(300);
  await expect(answer).toBeVisible();
  await expect(page).toHaveURL(/#\/home$/);
  await answer.getByRole('link', { name: 'See Croatia in Learn' }).click();
  await expect(page).toHaveURL(/#\/learn\/world\/HRV$/);
  await expect(page.locator('dialog[open]')).toHaveCount(0);
});

test('the line under the globe is one line of one height whatever it says, cut short with an ellipsis on a narrow phone, and says what the marks are before it names a place', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const box = globe(page);
  const says = line(page);
  /** The globe's box and the line under it, and whether the page scrolls. */
  const measured = () =>
    page.evaluate(() => {
      const rect = (selector: string) => {
        const { x, y, width, height } = document.querySelector(selector)!.getBoundingClientRect();
        return { x, y, width, height };
      };
      const name = document.querySelector('.front-stage .front-name');
      return {
        globe: rect('.front-stage .hero-globe-box'),
        line: rect('.front-stage .hero-caption'),
        // How much of the place's name does not fit, and whether an ellipsis stands for it.
        cut: name ? name.scrollWidth - name.clientWidth : 0,
        ellipsis: name ? getComputedStyle(name).textOverflow : '',
        scroll: document.documentElement.scrollHeight - window.innerHeight,
        wide: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
  // The longest name a place has in the game, as the third of the five: "Population · Saint Vincent and the Grenadines".
  const long = ['HRV', 'CZE', 'VCT', 'MMR', 'SGP'];
  for (const phone of [
    { width: 390, height: 664 },
    { width: 375, height: 548 },
    { width: 320, height: 548 },
  ]) {
    const where = `at ${phone.width}×${phone.height}`;
    await page.setViewportSize(phone);
    await page.goto('/#/home');
    await playToday(page, 'world', long);
    await withAnswers(page, 'world');
    await page.reload();
    // (Saint Vincent is on the far side of the drawn globe as it opens: four of the five marks are in view.)
    await expect(says, where).toHaveText('Today’s five places, and the medals you won.');
    await expect(page.locator('.front-stage .hero-place'), where).toHaveCount(4);
    await page.evaluate(() => document.fonts.ready);
    const plain = await measured();
    const { x, y, width, height } = plain.globe;
    const away: [number, number] = [x + width / 2, y + height * 0.9];
    // A short name, then the longest.
    await hand(page, [away]);
    await expect(box, where).toHaveAttribute('data-front', '0');
    expect(await named(page), where).toEqual(['10', 'great', 'Outline · Croatia']);
    const short = await measured();
    await hand(page, [away]);
    await hand(page, [away]);
    await expect(box, where).toHaveAttribute('data-front', '2');
    expect(await named(page), where).toEqual(['6', 'good', 'Population · Saint Vincent and the Grenadines']);
    const longest = await measured();
    for (const [what, now] of [['a short name', short], ['the longest name', longest]] as const) {
      expect(now.line, `${where}, ${what}: the line is where it was, and as tall`).toEqual(plain.line);
      expect(now.globe, `${where}, ${what}: the globe has not moved`).toEqual(plain.globe);
      expect([now.scroll, now.wide], `${where}, ${what}: the page does not scroll`).toEqual([0, 0]);
      expect(now.ellipsis, `${where}, ${what}`).toBe('ellipsis');
    }
    expect(short.cut, `${where}: a short name is whole`).toBe(0);
    if (phone.width === 320) expect(longest.cut, `${where}: the longest is cut short`).toBeGreaterThan(0);
    // The disc is no taller than the line it stands in.
    const disc = (await says.locator('.score-chip').boundingBox())!;
    expect(disc.height, `${where}: the disc fits the line`).toBeLessThanOrEqual(longest.line.height);
    expect(disc.y, where).toBeGreaterThanOrEqual(longest.line.y);
    expect(disc.x, `${where}: and is on the screen`).toBeGreaterThanOrEqual(longest.line.x);
    await expectLineClear(page);
  }

  // 中国's globe faces China, so one of its five places is near the middle from the start (Guangxi, 4° off). The line
  // still says what the marks are first, for about four seconds, and only then names it.
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/#/home/china');
  await playToday(page, 'china', FIVE_CHINA);
  await withAnswers(page, 'china');
  await page.reload();
  await expect(page.locator('.front-stage .hero-place')).toHaveCount(5);
  const shown = Date.now();
  await expect(says).toHaveText('Today’s five places, and the medals you won.');
  await expect(box).not.toHaveAttribute('data-front');
  await expect(box).toHaveAttribute('data-front', '4', { timeout: 15_000 });
  expect(Date.now() - shown, 'after about four seconds').toBeGreaterThan(HAND.opening - 1000);
  expect(await named(page)).toEqual(['0', 'miss', 'Location · Guangxi']);
  // A touch ends the wait at once: after a reload, a tap away from the marks names the first place straight away.
  await page.reload();
  await expect(page.locator('.front-stage .hero-place')).toHaveCount(5);
  const china = (await box.boundingBox())!;
  await hand(page, [[china.x + china.width / 2, china.y + china.height * 0.9]]);
  await expect(box).toHaveAttribute('data-front', '0', { timeout: 2000 });
  expect(await named(page)).toEqual(['10', 'great', 'Outline · Guangdong']);
});
