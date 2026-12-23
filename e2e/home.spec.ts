// Home (#/home and #/home/china), the screen with the globe (WM, 22 Dec 2026): what the site opens on for a new
// player, and what the logo and the site's name open for everyone.
// The games are on the Games page (#/), which every way back from a game opens, and the Games tab from anywhere
// else. On the Games page itself the Games tab opens Home (WM, 23 Dec 2026), so the first tab goes between the two.
// Home's globe is lit as the Earth is at that moment: day where the sun is up, night where it is down. Once today's
// Daily is played, the day's five places are marked on it, each in the colour of its answer's medal (WM, 23 Dec 2026).
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';

const logo = (page: Page) => page.getByRole('link', { name: 'EarthQuiz, Home' });
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Main' });
const globe = (page: Page) => page.locator('.front-stage .hero-globe-box');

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
  await expect(page.locator('.mode-tile, .region-chip, .progress-row')).toHaveCount(0);
  // No tab is lit, and the dot that says a Daily is waiting stays on Games.
  await expect(tabs(page).locator('[aria-current]')).toHaveCount(0);
  await expect(tabs(page).locator('.tab-dot')).toHaveCount(1);
  await expect(logo(page)).toHaveAttribute('aria-current', 'page');

  // The Games tab opens the games; from there the name beside the logo opens Home too.
  await tabs(page).getByRole('link', { name: /^Games/ }).click();
  await expect(page).toHaveURL(/#\/$/);
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  const name = page.locator('.site-bar .site-name');
  await expect(name).toHaveText('EarthQuiz');
  // Tall enough for a finger, and a keyboard meets the link once (the logo), not twice.
  expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await expect(name).toHaveAttribute('tabindex', '-1');
  await name.click();
  await expect(page).toHaveURL(/#\/home$/);
  await expect(globe(page)).toBeVisible();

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

/** The colours of points of the page ([x, y] in CSS px), read from a picture of it: [red, green, blue] for each. */
const coloursAt = async (page: Page, points: Array<[number, number]>): Promise<number[][]> => {
  const png = (await page.screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(
    async ([picture, at]) => {
      const bytes = Uint8Array.from(atob(picture as string), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = new OffscreenCanvas(image.width, image.height);
      const context = canvas.getContext('2d')!;
      context.drawImage(image, 0, 0);
      return (at as Array<[number, number]>).map(([x, y]) => [...context.getImageData(Math.round(x), Math.round(y), 1, 1).data.slice(0, 3)]);
    },
    [png, points] as const,
  );
};
const apart = (a: number[], b: number[]): number => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);

test('Home’s globe has its rim and nothing written under it, moving or still, and the globe fills its rim', async ({ page }) => {
  await page.goto('/#/home');
  const box = globe(page);
  await expect(box).toHaveClass(/hero-globe-lit/);
  // The moving globe, where the phone can draw it: no drawn night (it lights itself), no glow, the rim round it.
  await expect(box.locator('canvas')).toBeVisible({ timeout: 60_000 });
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
    await expect(box.locator(motion === 'reduce' ? 'svg' : 'canvas'), motion).toBeVisible({ timeout: 60_000 });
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
  // The colours are the ones the banner's five discs have for the same five answers.
  const squares = await page.locator('.daily-card .daily-squares .score-chip').evaluateAll((chips) => chips.map((chip) => getComputedStyle(chip).backgroundColor));
  expect(squares).toHaveLength(5);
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
  await expect(page.locator('.daily-card .daily-go')).toHaveText('Answers');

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
    await expect(page.locator('.daily-card .daily-go')).toHaveText('Answers');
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
  await expect(box.locator('canvas')).toBeVisible({ timeout: 60_000 });
  expect(await counted(), 'before the Daily: no marks').toEqual({ gold: 0, silver: 0, bronze: 0 });

  await playToday(page, 'world', near);
  await page.reload();
  await expect(box.locator('canvas')).toBeVisible({ timeout: 60_000 });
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
        await expect(page.locator('.daily-card .daily-go')).toHaveText('Answers');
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
        expect(out.size, `${at}: the globe’s size`).toBeGreaterThanOrEqual(Math.min(width - 32, 280));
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

test('Home once the Daily is played: the score, and Answers opens the day’s result; Settings comes back to Home', async ({ page }) => {
  await page.goto('/#/home');
  await playToday(page, 'world');
  await page.reload();
  const banner = page.locator('.daily-card');
  await expect(banner.locator('.daily-result strong')).toHaveText('27');
  await expect(banner.locator('.daily-result .daily-out-of')).toHaveText('out of 50');
  await expect(banner.locator('.daily-go')).toHaveText('Answers');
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

test('once the Daily is played its five marks stand over Answers, exactly as wide as it, and the result beside them stops short of both: “27 out of 50”, or a perfect day’s “Perfect in 1:42” (WM, 23 Dec 2026)', async ({ page }) => {
  const read = () =>
    page.evaluate(() => {
      const rect = (el: Element) => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return { x, y, width, height, right: x + width, bottom: y + height };
      };
      const one = (selector: string) => rect(document.querySelector(selector)!);
      return {
        marks: [...document.querySelectorAll('.daily-card .daily-squares .score-chip')].map(rect),
        go: one('.daily-card .daily-go'),
        words: one('.daily-card .daily-countdown'),
        // Where the result's words end: "out of 50", or a perfect day's line.
        result: one('.daily-card .daily-out-of, .daily-card .daily-perfect'),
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
    await expect(page.locator('.daily-card .daily-go')).toHaveText('Answers');
    await expect(page.locator('.daily-card .daily-result')).toContainText(perfect ? 'Perfect in 1:42' : '27 out of 50');
    await page.evaluate(() => document.fonts.ready);
    for (const phone of PHONES) {
      const where = `${hash} at ${phone.width}×${phone.height}${perfect ? ', a perfect day' : ''}`;
      await page.setViewportSize(phone);
      await expect.poll(async () => (await read()).go.height, where).toBe(phone.height > 640 ? 44 : 30);
      const at = await read();
      expect(at.marks, where).toHaveLength(5);
      // "Answers" in a button no wider than "Play" is: a wider one would spread the marks into the small line.
      expect(at.go.width, `${where}: the button's width`).toBe(phone.height > 640 ? 108 : 84);
      expect(Math.abs(at.marks[0].x - at.go.x), `${where}: the first mark starts where the button does`).toBeLessThanOrEqual(0.5);
      expect(Math.abs(at.marks[4].right - at.go.right), `${where}: the last one ends where it does`).toBeLessThanOrEqual(0.5);
      for (const mark of at.marks) {
        expect(Math.abs(mark.width - mark.height), `${where}: each mark is a square`).toBeLessThanOrEqual(0.5);
        expect(Math.abs(mark.width - at.marks[0].width), `${where}: all of one size`).toBeLessThanOrEqual(0.5);
        expect(mark.bottom, `${where}: over the button, not on it`).toBeLessThan(at.go.y);
      }
      expect(at.words.right, `${where}: clear of the small line's words`).toBeLessThan(at.marks[0].x);
      // The result's words end clear of the button and the marks over it, with a gap to spare.
      expect(at.go.x - at.result.right, `${where}: the result stops short of the button`).toBeGreaterThanOrEqual(12);
      expect(at.scroll, `${where}: the page still doesn't scroll`).toBe(0);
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

test('Home passes the accessibility rules in both themes, and the globe is a picture only', async ({ page }) => {
  await page.goto('/#/home');
  await expect(globe(page)).toBeVisible();
  await page.waitForTimeout(1200);
  for (const scheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme: scheme });
    const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), scheme).toEqual([]);
  }
  // Hidden from screen readers, with nothing written under it before the Daily is played (the line that comes with
  // the day's places is hidden too: see that test), and a tap on it does nothing: no page change, no scroll.
  await expect(page.locator('.front-stage .hero-globe')).toHaveAttribute('aria-hidden', 'true');
  await expect(line(page)).toHaveCount(0);
  const box = (await globe(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await expect(page).toHaveURL(/#\/home$/);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
});
