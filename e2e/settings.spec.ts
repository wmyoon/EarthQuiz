// Settings (WM's usability plan, item 10, 16 Dec 2026): the gear that opens it, that each choice holds and takes
// effect, what Reset clears, and the row of buttons that reaches each part of Results. The name, the backup and
// leaving have theirs in beta.spec.ts; sound, in app.spec.ts.
import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from './fixtures';
import { dialTo } from './dial';

const TODAY = new Date().toISOString().slice(0, 10);

/** The store before the app reads it. The shared fixture adds a tester who has joined. */
const seed = (page: Page, store: Record<string, unknown>): Promise<void> =>
  page.addInitScript((extra) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, ...extra }));
  }, store);

/** A little play: a level, a Capital average for World, and a Classic round yesterday. */
const PLAYED = {
  xp: 450,
  xpCurve: 2,
  scopes: { world: { roundsPlayed: 1, dimensions: { capital: { attempts: 4, totalScore: 16_000, bestScore: 5000 } }, bestRoundScore: 18_000 }, china: {} },
  history: [{ at: new Date(Date.now() - 864e5).toISOString(), scope: 'world', mode: 'classic', score: 18_000, max: 25_000, xp: 180 }],
};

const option = (page: Page, setting: string, name: string) => page.getByRole('group', { name: setting }).getByRole('button', { name, exact: true });
const tab = (page: Page, name: string) => page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name });

const expectNoAxeViolations = async (page: Page, what: string): Promise<void> => {
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForTimeout(250); // let colour transitions finish
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(' | ')}`), `${what}, ${colorScheme}`).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });
};

test('the gear on every tab opens Settings, and its title goes back to where it was opened', async ({ page }) => {
  const gear = page.locator('.site-bar').getByRole('link', { name: 'Settings' });
  for (const [hash, from, scope] of [
    ['#/', 'Games', 'world'],
    ['#/learn/china', 'Learn', 'china'],
    ['#/results/world', 'Results', 'world'],
    ['#/passport/china', 'Passport', 'china'],
  ]) {
    await page.goto(`/${hash}`);
    // Styled: a 44px target with its icon showing.
    const box = (await gear.boundingBox())!;
    expect(Math.min(box.width, box.height), hash).toBeGreaterThanOrEqual(44);
    expect((await gear.locator('svg').boundingBox())!.width, hash).toBeGreaterThan(10);
    await gear.click();
    expect(new URL(page.url()).hash).toBe(`#/settings/${scope}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeFocused();
    await expect(page.locator('nav.tab-bar a[aria-current="page"]')).toHaveCount(0); // it's under none of the tabs
    await expect(page.getByRole('group', { name: 'World or China' })).toHaveCount(0); // nothing here depends on the map
    await page.getByRole('button', { name: `Settings, back to ${from}` }).click();
    await expect.poll(() => new URL(page.url()).hash).toBe(hash);
    await expect(gear).toBeVisible();
  }
});

test('each choice holds after a reload, and How to play comes back for the games that skip it', async ({ page }) => {
  await seed(page, { ...PLAYED, settings: { skipStart: { classic: true, choice: true } } });
  for (const size of [{ width: 390, height: 664 }, { width: 375, height: 548 }, { width: 320, height: 568 }]) {
    await page.setViewportSize(size);
    await page.goto('/#/settings/world');
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), `${size.width} wide: scrolls sideways`).toBeLessThanOrEqual(0);
  }
  await expect(option(page, 'Sound', 'On')).toHaveAttribute('aria-pressed', 'true');
  await expect(option(page, 'Measurements', 'Metric')).toHaveAttribute('aria-pressed', 'true');
  await expectNoAxeViolations(page, 'Settings');

  await option(page, 'Sound', 'Off').click();
  await option(page, 'Measurements', 'Imperial').click();
  await expect(page.getByText('Show instructions, before a game')).toBeVisible();
  await expect(page.getByText('Skipped for Free Practice and Name It')).toBeVisible();
  await page.getByRole('button', { name: 'Show again' }).click();
  await expect(page.getByText('No games skip them.')).toBeFocused(); // the button has gone
  await page.reload();
  await expect(option(page, 'Sound', 'Off')).toHaveAttribute('aria-pressed', 'true');
  await expect(option(page, 'Measurements', 'Imperial')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('No games skip them.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show again' })).toHaveCount(0);
  await tab(page, 'Games').click();
  await page.getByRole('button', { name: /^Free Practice/ }).click();
  await expect(page.getByRole('dialog', { name: 'Practise the Daily' })).toBeVisible();
});

test('Imperial: Learn, its tables and the games are in miles, and an area typed in square miles is sent in km²', async ({ page }) => {
  test.setTimeout(120_000);
  const main = page.locator('main').first();
  const inMiles = async (what: string): Promise<void> => expect(main, what).not.toContainText(/\bkm/);
  await page.goto('/#/settings/world');
  await option(page, 'Measurements', 'Imperial').click();

  await page.goto('/#/learn/world/LAO');
  await expect(main).toContainText(/Area\s*91,429\ssq\smi/);
  await inMiles('Learn');
  await page.goto('/#/learn/world/tables');
  await page.getByRole('button', { name: 'Area & population' }).click();
  await expect(page.getByRole('columnheader', { name: /Area sq\smi/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Monaco/ }).getByRole('cell', { name: '0.8', exact: true })).toBeVisible();

  await page.goto('/#/pinpoint/world/medium/all');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'All but the smallest', exact: true })).toHaveAccessibleDescription(/^175 countries, each over 386\ssq\smi\.$/);

  // The Daily's Area question. Today's, and as a tester, so the answer is kept as it will be posted.
  await page.goto(`/#/daily/world/${TODAY}/play`);
  const question = page.locator('.quiz-card h2').first();
  let at = 0;
  for (; (await question.innerText()).trim() !== 'Area'; at += 1) {
    expect(at, 'an Area question in every World Daily').toBeLessThan(4);
    await page.waitForTimeout(500); // the double-tap guard
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Next question →' }).click();
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', `Question ${at + 2} of 5`);
  }
  await expect(page.locator('.prompt')).toHaveText(/^Estimate .+’?'s area in sq\smi \(\d{4}\)\.$/);
  // (The Daily offers no hint since 22 Dec 2026; a hint's own miles are checked in scripts/tests/measure.test.ts.)
  // The dial reads square miles, from a tenth of one (Monaco is 0.8).
  await expect(page.getByRole('slider', { name: /^Area in sq\smi$/ })).toBeVisible();
  await dialTo(page, 250);
  await expect(page.locator('.dial-readout')).toHaveText(/^250\s*sq\smi/);
  await page.waitForTimeout(500);
  await page.keyboard.press('Enter');
  const feedback = page.locator('.feedback');
  await expect(feedback).toContainText(/You said\s*250\ssq\smi/);
  await expect(feedback).toContainText(/Answer\s*[\d,.]+\ssq\smi/);
  await inMiles('the answer');
  const sent = await page.evaluate(
    ([day, index]) => JSON.parse(localStorage.getItem('geofusion-v3')!).dailyProgress[`world:${day}`].answers[index].input as unknown,
    [TODAY, at] as const,
  );
  expect(sent).toEqual({ text: '647.497027584', number: 647.497027584 });
});

test('Reset your skills: one map’s average scores go; level and history stay (WM, 16 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.goto('/#/settings/world');
  const reset = page.getByRole('button', { name: /^Reset your skills:/ });
  await expect(reset).toHaveText(['Reset your skills: World']); // no rounds in China, so nothing to reset there
  await reset.click();
  const ask = page.getByRole('alertdialog', { name: 'Reset your World skills?' });
  const [keep, go] = [ask.getByRole('button', { name: 'Keep them' }), ask.getByRole('button', { name: 'Reset World skills' })];
  await expect(keep).toBeFocused();
  const [left, right] = [(await keep.boundingBox())!, (await go.boundingBox())!];
  expect(right.x, 'the main button is on the right').toBeGreaterThanOrEqual(left.x + left.width);
  expect(Math.abs(right.y - left.y), 'side by side').toBeLessThan(2);
  await keep.click();
  await expect(ask).toHaveCount(0);
  await reset.click();
  await go.click();
  await expect(page.getByText('World skills reset.')).toBeFocused();
  await expect(reset).toHaveCount(0);

  await tab(page, 'Results').click();
  await expect(page.locator('.results-stats').first()).toContainText('450');
  await expect(page.locator('.history-list').first()).toContainText('18,000 / 25,000');
  await expect(page.locator('.skill-list li')).toHaveCount(0);
});

/** Until the page is still: a tap on one of Results' buttons scrolls it. */
const atRest = (page: Page): Promise<void> =>
  page.evaluate(async () => {
    for (let still = 0, y = -1; still < 15; y = window.scrollY) {
      await new Promise(requestAnimationFrame);
      still = window.scrollY === y ? still + 1 : 0;
    }
  });

test('Results: a button for each part puts it just under them, with the focus on it', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const bar = page.getByRole('navigation', { name: 'Parts of this page' });
  const buttons = bar.getByRole('button');
  await expect(buttons).toHaveText(['Leagues', 'Level', 'Streak', 'Skills', 'History']);
  const boxes = await buttons.evaluateAll((all) => all.map((button) => button.getBoundingClientRect()).map(({ top, left, right, height }) => ({ top, left, right, height })));
  expect(new Set(boxes.map(({ top }) => Math.round(top))).size, 'one row').toBe(1);
  expect(boxes[0].left).toBeGreaterThanOrEqual(0);
  expect(boxes[4].right).toBeLessThanOrEqual(375);
  expect(Math.min(...boxes.map(({ height }) => height)), 'a finger’s size').toBeGreaterThanOrEqual(44);
  await expectNoAxeViolations(page, 'Results');

  for (const [button, title] of [
    ['Level', 'Level'],
    ['History', 'World · recent rounds'],
    ['Streak', 'Streak'],
    ['Skills', 'World · skills'],
    ['Leagues', 'Leagues'],
  ]) {
    await bar.getByRole('button', { name: button }).click();
    await atRest(page);
    const heading = page.getByRole('heading', { level: 2, name: title });
    await expect(heading).toBeFocused();
    await expect(bar.locator('[aria-current="true"]')).toHaveText([button]);
    await expect(heading).toBeInViewport({ ratio: 1 });
    const [under, top] = [(await bar.boundingBox())!, (await heading.boundingBox())!];
    expect(top.y, `${button}: not under the bar`).toBeGreaterThanOrEqual(under.y + under.height);
  }
  // Leagues is at the very top.
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // Scrolled by hand, the part being read is the one filled in.
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expect(bar.locator('[aria-current="true"]')).toHaveText(['History']);
  await expect(bar).toBeInViewport({ ratio: 1 });
});

test('Results: a button scrolls the page to its part, so it’s seen to be one long page (WM, 17 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  await expect(page.locator('.jump-bar button')).toHaveCount(5);
  await atRest(page);
  /** Presses a button. Until the page is still: each place it was seen at, and each button seen filled in. */
  const ride = (button: string): Promise<{ places: number[]; filled: string[] }> =>
    page.evaluate(async (name) => {
      const places = [window.scrollY];
      const filled = new Set<string>();
      [...document.querySelectorAll<HTMLElement>('.jump-bar button')].find((b) => b.textContent === name)!.click();
      for (let still = 0; still < 15; ) {
        await new Promise(requestAnimationFrame);
        still = window.scrollY === places[places.length - 1] ? still + 1 : 0;
        if (!still) places.push(window.scrollY);
        filled.add(document.querySelector('.jump-bar [aria-current]')!.textContent!);
      }
      return { places, filled: [...filled] };
    }, button);
  for (const [button, way] of [['History', 1], ['Level', -1], ['Skills', 1], ['Leagues', -1]] as const) {
    const { places, filled } = await ride(button);
    expect(places.length, `${button}: seen on its way (${places.join(', ')})`).toBeGreaterThan(4);
    expect(places.slice(1).every((y, n) => (y - places[n]) * way > 0), `${button}: straight there (${places.join(', ')})`).toBe(true);
    expect(filled, `${button}: the parts it passes aren’t filled in`).toEqual([button]);
  }
  // Asked for less motion, it's there at once.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect((await ride('History')).places).toHaveLength(2);
});

test('Results: while the page scrolls itself, taps still count, and a finger on it stops it', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const current = page.locator('.jump-bar [aria-current="true"]');
  await expect(current).toHaveText(['Leagues']);
  await atRest(page);
  /** Presses a button and, once the page moves, touches something else. No click follows: an iPhone drops it when the page has moved. */
  const touchOnTheWay = (button: string, other: string): Promise<void> =>
    page.evaluate(
      async ([name, selector]) => {
        const from = window.scrollY;
        [...document.querySelectorAll<HTMLElement>('.jump-bar button')].find((b) => b.textContent === name)!.click();
        while (window.scrollY === from) await new Promise(requestAnimationFrame);
        const target = document.querySelector(selector)!;
        const { x, y, width, height } = target.getBoundingClientRect();
        const finger = { clientX: x + width / 2, clientY: y + height / 2 };
        target.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', ...finger }));
        await new Promise(requestAnimationFrame);
        target.dispatchEvent(Object.assign(new Event('touchend', { bubbles: true, cancelable: true }), { changedTouches: [finger] }));
      },
      [button, other],
    );
  const y = () => page.evaluate(() => window.scrollY);

  // The same button twice: still there.
  await touchOnTheWay('History', '.jump-bar button:last-child');
  await atRest(page);
  await expect(current).toHaveText(['History']);
  await expect(page.getByRole('heading', { level: 2, name: 'World · recent rounds' })).toBeInViewport({ ratio: 1 });
  // Another one: there instead.
  await touchOnTheWay('Leagues', '.jump-bar button:nth-child(2)');
  await atRest(page);
  await expect(current).toHaveText(['Level']);
  await expect(page.getByRole('heading', { level: 2, name: 'Level', exact: true })).toBeFocused();
  // The other map: its page opens at the part asked for.
  await touchOnTheWay('Skills', '.scope-option:not(.active)');
  await expect(page).toHaveURL(/#\/results\/china$/);
  await expect(current).toHaveText(['Skills']);
  await expect(page.getByRole('heading', { level: 2, name: 'China · skills' })).toBeInViewport({ ratio: 1 });
  // The page itself: it stops there, and the part it stopped at is filled in.
  await touchOnTheWay('Leagues', 'main');
  const stopped = await y();
  expect(stopped).toBeGreaterThan(0);
  await atRest(page);
  expect(await y()).toBe(stopped);
  await expect(current).not.toHaveText(['Leagues']);
  // A tab.
  await touchOnTheWay('Leagues', '.tab-bar a');
  await expect(page).toHaveURL(/#\/china$/);
});

test('Results: the top bar stays in view however far the page is scrolled, with the buttons right under it (WM, 17 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const top = page.locator('.site-bar');
  const bar = page.getByRole('navigation', { name: 'Parts of this page' });
  await expect(bar.getByRole('button')).toHaveCount(5);
  // Not sticky: an iPhone then leaves both rows out for a frame at each jump, which no browser here shows.
  await expect(top).toHaveCSS('position', 'fixed');
  const end = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(end, 'a page that scrolls').toBeGreaterThan(400);
  for (const y of [0, 8, 120, end / 2, end]) {
    await page.evaluate((to) => window.scrollTo(0, to), y);
    await expect(top, `at ${y}`).toBeInViewport({ ratio: 1 });
    await expect(bar, `at ${y}`).toBeInViewport({ ratio: 1 });
    const [above, under] = [(await top.locator('.scope-switch').boundingBox())!, (await bar.boundingBox())!];
    expect(under.y - (above.y + above.height), `at ${y}: one above the other`).toBeGreaterThanOrEqual(0);
    // Nothing lies over either: a tap would land (checked, not tapped).
    for (const name of ['Settings', 'EarthQuiz, Home']) await top.getByRole('link', { name }).click({ trial: true });
    await top.getByRole('button', { name: /China/ }).click({ trial: true });
    await bar.getByRole('button', { name: 'Skills' }).click({ trial: true });
  }
  // The other way: with the Tab key, nothing that has the focus is left behind the two bars.
  for (const name of ['Join a league', 'Start a league']) {
    const button = page.getByRole('button', { name });
    const y = await button.evaluate((el) => el.getBoundingClientRect().top + window.scrollY - 30);
    await page.evaluate((to) => window.scrollTo(0, to), y);
    await button.focus();
    await expect.poll(async () => (await button.boundingBox())!.y - (await bar.boundingBox())!.y, name).toBeGreaterThanOrEqual(44);
  }
});

test('Results: World / 中国 switched from any part opens the other map at the same part (WM, 17 Dec 2026)', async ({ page }) => {
  await seed(page, PLAYED);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto('/#/results/world');
  const bar = page.getByRole('navigation', { name: 'Parts of this page' });
  const current = bar.locator('[aria-current="true"]');
  const map = page.getByRole('group', { name: 'World or China' });
  for (const [part, china, world] of [
    ['Skills', 'China · skills', 'World · skills'],
    ['History', 'China · recent rounds', 'World · recent rounds'],
  ]) {
    await bar.getByRole('button', { name: part }).click();
    for (const [button, title] of [['China', china], ['World', world]]) {
      await map.getByRole('button', { name: button }).click();
      const heading = page.getByRole('heading', { level: 2, name: title });
      await expect(heading).toBeFocused();
      await expect(current, title).toHaveText([part]);
      await expect(heading).toBeInViewport({ ratio: 1 });
      const [under, at] = [(await bar.boundingBox())!, (await heading.boundingBox())!];
      expect(at.y, `${title}: not under the bars`).toBeGreaterThanOrEqual(under.y + under.height);
      // An iPhone reports for a moment where the page was before, then where it is: the part stays the one filled in.
      await page.evaluate(async () => {
        const y = window.scrollY;
        for (const to of [y - 300, y]) {
          window.scrollTo(0, to);
          await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        }
      });
      await expect(current, title).toHaveText([part]);
    }
  }
  // Any other way in starts at the top: switched from there, the Results tab from a part opened on Play, or by way of Play.
  const atTop = async (what: string): Promise<void> => {
    await expect(page.getByRole('heading', { level: 1, name: 'Results' }), what).toBeFocused();
    await expect(current, what).toHaveText(['Leagues']);
    expect(await page.evaluate(() => window.scrollY), what).toBe(0);
  };
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(current).toHaveText(['Leagues']);
  await map.getByRole('button', { name: 'China' }).click();
  await expect(page).toHaveURL(/#\/results\/china$/);
  await atTop('switched at the top');
  await page.goto('/#/results/world/level');
  await expect(current).toHaveText(['Level']);
  await tab(page, 'Results').click();
  await atTop('the Results tab');
  await bar.getByRole('button', { name: 'Skills' }).click();
  await tab(page, 'Games').click();
  await map.getByRole('button', { name: 'China' }).click();
  await tab(page, 'Results').click();
  await atTop('by way of Play');
});
