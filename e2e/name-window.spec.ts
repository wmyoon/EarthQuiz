// Quick Pick's window (WM chose this layout on 23 Dec 2026): the four names over the map's foot, then the answer and Next in
// the same window, and Capital Flight's four capitals in the same panel. Phone only, unless a test sets its own size.
import { expect, Page, test } from './fixtures';

type Box = { left: number; top: number; right: number; bottom: number };

/** The longest names there are, and China's, which stand over their Chinese ones. */
const WORLD = ['COD', 'CAF', 'BIH', 'ARE'];
const CHINA = ['CN-HL', 'CN-NM', 'CN-GX', 'CN-XJ'];
/** The iPhone sizes a question must fit without scrolling, the smallest phone still in use, and a computer. */
const SIZES: Array<[number, number]> = [
  [390, 664],
  [375, 548],
  [320, 568],
  [1280, 800],
];

/** Opens a round whose second question is this one: its first was left, so it is out of time. */
const ask = async (page: Page, scope: 'world' | 'china', unitId: string, options: string[]): Promise<void> => {
  await page.goto('/#/');
  await expect(page.locator('.site-bar')).toBeVisible();
  await page.evaluate(
    ([scope, unitId, options]) => {
      const first = { unitId: options[0], options };
      const round = [first, ...Array.from({ length: 9 }, () => ({ unitId, options }))];
      sessionStorage.setItem('geofusion-choice-round', JSON.stringify({ scope, region: 'all', level: 'medium', roundId: `test-${Math.random()}`, round, index: 0, picks: [''], times: [] }));
      location.hash = `#/choice/${scope}/all`;
    },
    [scope, unitId, options] as const,
  );
  await expect(page.locator('.spot-said')).toContainText('You were away: time’s up.');
  await page.waitForTimeout(450); // past the double-tap guard
  await page.locator('.spot-answer > .button').click();
  await expect(page.locator('.choice-option:not(.waiting)')).toHaveCount(4);
  await page.waitForTimeout(450);
};
const box = (page: Page, selector: string): Promise<Box> =>
  page
    .locator(selector)
    .first()
    .evaluate((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return { left, top, right, bottom };
    });
const scrolls = (page: Page): Promise<number[]> =>
  page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]);
/** Every name whole inside its own part of the panel, on at most two lines. */
const expectNamesFit = async (page: Page, at: string): Promise<void> => {
  const names = await page.locator('.choice-option').evaluateAll((buttons) =>
    buttons.map((button) => {
      const text = button.querySelector(':scope > span:last-child')!;
      const [part, name] = [button.getBoundingClientRect(), text.getBoundingClientRect()];
      const key = button.querySelector('.choice-key')?.getBoundingClientRect();
      return {
        name: text.textContent,
        inside: name.left >= part.left && name.right <= part.right && name.top >= part.top && name.bottom <= part.bottom,
        clear: !key?.width || name.left >= key.right,
        lines: Math.round(name.height / parseFloat(getComputedStyle(button).lineHeight)),
        size: getComputedStyle(button).fontSize,
      };
    }),
  );
  for (const { name, inside, clear, lines } of names) expect({ name, inside, clear, two: lines <= 2 }, at).toEqual({ name, inside: true, clear: true, two: true });
  expect(new Set(names.map((n) => n.size)).size, `${at}: one size for all four`).toBe(1);
};

test('the place asked about is never covered, every name fits, and nothing moves or scrolls when it is answered', async ({ page }) => {
  test.setTimeout(120_000);
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const [scope, unitId, options] of [
      ['world', 'CAF', WORLD],
      ['china', 'CN-NM', CHINA],
    ] as const) {
      const at = `${scope} at ${width}×${height}`;
      await ask(page, scope, unitId, [...options]);
      expect(await scrolls(page), `${at}: the page doesn't scroll`).toEqual([0, 0]);
      await expectNamesFit(page, at);
      const [map, pane, place] = [await box(page, '.spot-map'), await box(page, '.spot-window'), await box(page, '.spot-target')];
      expect(place.top, `${at}: the place is on the map`).toBeGreaterThanOrEqual(map.top);
      expect(place.bottom, `${at}: and above the window`).toBeLessThanOrEqual(pane.top);
      // The map reaches the foot of the screen, and on a phone both its sides.
      expect(Math.abs(map.bottom - height), `${at}: to the foot`).toBeLessThanOrEqual(1);
      if (width <= 480) expect([map.left, map.right], `${at}: to the sides`).toEqual([0, width]);
      // World: in the middle of what is in view, as near as its own shape allows.
      if (scope === 'world') expect(Math.abs((place.top + place.bottom) / 2 - (map.top + pane.top) / 2), `${at}: in the middle`).toBeLessThan((pane.top - map.top) * 0.1);

      await page.keyboard.press('1');
      await expect(page.locator('.spot-said p')).toHaveText(scope === 'world' ? /^Central African Republic\s*You said DR Congo\.$/ : /^Inner Mongolia 内蒙古\s*You said Heilongjiang\.$/);
      expect([await box(page, '.spot-map'), await box(page, '.spot-window'), await box(page, '.spot-target')], `${at}: nothing moved`).toEqual([map, pane, place]);
      expect(await scrolls(page), `${at}: nor scrolls`).toEqual([0, 0]);
      // The answer and Next are whole inside the window, and apart.
      const [said, next] = [await box(page, '.spot-said p'), await box(page, '.spot-answer > .button')];
      expect(said.top, at).toBeGreaterThanOrEqual(pane.top);
      expect(said.bottom, at).toBeLessThanOrEqual(next.top);
      expect(next.bottom, at).toBeLessThan(pane.bottom);
      expect(next.bottom - next.top, `${at}: a finger's height`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('a right pick: its mark, its name and the time it took, with a tick', async ({ page }) => {
  await ask(page, 'world', 'CAF', WORLD);
  await page.keyboard.press('2');
  await expect(page.locator('.spot-said p')).toHaveText(/^Central African Republic\s*in \d\.\d\ss$/);
  await expect(page.locator('.spot-said .score-chip')).toHaveText(/^(\d+)\1 out of 10, (gold|silver|bronze)\.$/);
  await expect(page.locator('.spot-tick')).toHaveText('✓');
  await expect(page.getByRole('status').filter({ hasText: 'Right:' })).toHaveText(/^Right: Central African Republic, \d+ out of 10\.$/);
});

test('a double tap on a name doesn’t press Next, which comes up under it, nor one on Next pick a name', async ({ page }) => {
  await ask(page, 'world', 'CAF', WORLD);
  // The name at the lower left lies where Next will be.
  const name = await box(page, '.choice-option:nth-child(3)');
  const [x, y] = [(name.left + name.right) / 2, (name.top + name.bottom) / 2];
  await page.mouse.dblclick(x, y);
  await page.waitForTimeout(450);
  const next = await box(page, '.spot-answer > .button');
  expect(next.top < y && y < next.bottom, 'the second tap was on Next').toBe(true);
  await expect(page.locator('.round-bar')).toContainText('2/10');
  await expect(page.locator('.spot-said')).toContainText('You said Bosnia and Herzegovina.');
  await page.mouse.dblclick(x, y);
  await expect(page.locator('.round-bar')).toContainText('3/10');
  await page.waitForTimeout(450);
  await expect(page.locator('.spot-answer')).toHaveCount(0);
  await expect(page.locator('.choice-option')).toHaveCount(4);
});

test('Capital Flight’s four capitals are in the same panel, under the globe, on a screen that doesn’t scroll', async ({ page }) => {
  for (const [width, height] of SIZES) {
    const at = `${width}×${height}`;
    await page.setViewportSize({ width, height });
    await page.goto('/#/');
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/flight/world/play');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    await expect(page.locator('.flight-globe canvas, .flight-globe svg').first()).toBeVisible();
    expect(await scrolls(page), at).toEqual([0, 0]);
    await expectNamesFit(page, at);
    const [globe, panel] = [await box(page, '.flight-globe'), await box(page, '.choice-options')];
    expect(globe.bottom, `${at}: the globe is above them`).toBeLessThanOrEqual(panel.top);
    // Two by two, one panel, no gaps.
    const [one, two, three] = await Promise.all([1, 2, 3].map((n) => box(page, `.choice-option:nth-child(${n})`)));
    expect(Math.abs(one.right - two.left) + Math.abs(one.bottom - three.top), at).toBeLessThan(1);
  }
});

// A button at the map's top right shows the place from further off, and the map as it opened again (WM, 26 Dec 2026).
type Point = { x: number; y: number };
const zoom = (page: Page) => page.locator('.spot-map .spot-zoom');
/** The map in sight: the one as it opened, or the one from further off. The other is kept, out of sight. */
const SHOWN = '.spot-map svg > g:not([visibility="hidden"])';
/** How much land the map in sight draws: the length of its path. */
const landShown = (page: Page): Promise<number> => page.locator(`${SHOWN} > .hero-land`).evaluate((el) => el.getAttribute('d')!.length);
const placeShown = (page: Page): Promise<Box> => box(page, `${SHOWN} > .spot-target`);
const middleOf = (b: Box): Point => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
/** The middle of the part of the map in view, above the window: where the place is drawn. */
const placeOf = async (page: Page): Promise<Point> => {
  const [map, pane] = [await box(page, '.spot-map'), await box(page, '.spot-window')];
  const stage = await box(page, '.spot-stage');
  const covered = Math.min((map.bottom - map.top) / 2, Math.round(stage.bottom - pane.top));
  return { x: (map.left + map.right) / 2, y: map.top + (map.bottom - map.top - covered) / 2 };
};
const expectSameBox = (now: Box, then: Box, words: string): void => {
  for (const side of ['left', 'top', 'right', 'bottom'] as const) expect(Math.abs(now[side] - then[side]), `${words}: ${side}`).toBeLessThan(0.5);
};
const apart = (a: Box, b: Box): boolean => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;

test('Quick Pick’s World map has a button at its top right: a press shows the place from further off, where it was, with more of the world round it; the next shows the map as it opened; a name can be picked either way, and each question opens as before (WM, 26 Dec 2026)', async ({ page }) => {
  await ask(page, 'world', 'CAF', WORLD);
  const map = await box(page, '.spot-map');
  const opens = await placeShown(page);
  const place = await placeOf(page);
  const landOpens = await landShown(page);

  // The button: named for what it does, a full tap's size, at the map's top right, clear of the place and the names.
  await expect(zoom(page)).toHaveAccessibleName('Zoom out');
  await expect(zoom(page)).toHaveText('−');
  const button = await box(page, '.spot-zoom');
  expect(button.right - button.left, 'a full tap wide').toBeGreaterThanOrEqual(44);
  expect(button.bottom - button.top, 'and tall').toBeGreaterThanOrEqual(44);
  expect([map.right - button.right, button.top - map.top], 'at the map’s top right').toEqual([8, 8]);
  expect(apart(button, opens), 'clear of the place').toBe(true);
  expect(apart(button, await box(page, '.spot-window')), 'clear of the names').toBe(true);

  // A press: the place from further off, smaller about the point it stands on, and more of the world round it.
  await zoom(page).click();
  await expect(zoom(page)).toHaveAccessibleName('Zoom in');
  await expect(zoom(page)).toHaveText('+');
  const far = await placeShown(page);
  const size = (far.right - far.left) / (opens.right - opens.left);
  expect(size, 'a third of the size at least').toBeGreaterThan(0.32);
  expect(size, 'and smaller by a fifth or more').toBeLessThan(0.81);
  expect((far.bottom - far.top) / (opens.bottom - opens.top), 'as much shorter as narrower').toBeCloseTo(size, 1);
  const [was, now] = [middleOf(opens), middleOf(far)];
  const towards = { x: (now.x - size * was.x) / (1 - size), y: (now.y - size * was.y) / (1 - size) };
  expect(Math.abs(towards.x - place.x) + Math.abs(towards.y - place.y), 'about the middle of the part in view').toBeLessThan(3);
  expect(await landShown(page), 'more land in sight').toBeGreaterThan(landOpens * 1.5);
  // One map in sight, not two; nothing else moved, and the page was neither scrolled nor made larger.
  await expect(page.locator(SHOWN)).toHaveCount(1);
  expect(await box(page, '.spot-map')).toEqual(map);
  expect(await box(page, '.spot-zoom'), 'the button stays where it is').toEqual(button);
  expect(await scrolls(page)).toEqual([0, 0]);
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);

  // The next press: the map as it opened, to the pixel.
  await zoom(page).click();
  await expect(zoom(page)).toHaveAccessibleName('Zoom out');
  expectSameBox(await placeShown(page), opens, 'as it opened');
  expect(await landShown(page)).toBe(landOpens);
  await expect(page.locator(SHOWN)).toHaveCount(1);

  // From further off again, a name is picked: the map stays so under the answer, to look at where the place was.
  await zoom(page).click();
  await expect(zoom(page)).toHaveAccessibleName('Zoom in');
  await page.locator('.choice-option').nth(1).click();
  await expect(page.locator('.spot-answer')).toBeVisible();
  await expect(zoom(page)).toHaveAccessibleName('Zoom in');
  expectSameBox(await placeShown(page), far, 'under the answer');
  // The next question opens as it always did, though it asks the same place again.
  await page.waitForTimeout(450);
  await page.locator('.spot-answer > .button').click();
  await expect(page.locator('.choice-option:not(.waiting)')).toHaveCount(4);
  await expect(zoom(page)).toHaveAccessibleName('Zoom out');
  expectSameBox(await placeShown(page), opens, 'the next question');
});

test('the map’s button is at its top right, a full tap’s size and clear of the names, on every size of screen', async ({ page }) => {
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await ask(page, 'world', 'CAF', WORLD);
    const at = `${width}×${height}`;
    const [map, button] = [await box(page, '.spot-map'), await box(page, '.spot-zoom')];
    expect([button.right - button.left >= 44, button.bottom - button.top >= 44], at).toEqual([true, true]);
    expect([map.right - button.right, button.top - map.top], at).toEqual([8, 8]);
    expect(apart(button, await box(page, '.spot-window')), `${at}: clear of the names`).toBe(true);
    expect(apart(button, await placeShown(page)), `${at}: clear of the place`).toBe(true);
    await zoom(page).click();
    await expect(zoom(page), at).toHaveAccessibleName('Zoom in');
    expect(await box(page, '.spot-zoom'), at).toEqual(button);
    expect(await scrolls(page), at).toEqual([0, 0]);
  }
});

test('China’s Quick Pick map shows the whole country already, and Russia’s opens as wide as a map can be: neither has the button', async ({ page }) => {
  await ask(page, 'china', 'CN-NM', CHINA);
  await expect(page.locator('.spot-map')).toBeVisible();
  await expect(zoom(page)).toHaveCount(0);
  await ask(page, 'world', 'RUS', ['COD', 'RUS', 'BIH', 'ARE']);
  await expect(page.locator('.spot-map')).toBeVisible();
  await expect(zoom(page)).toHaveCount(0);
  await ask(page, 'world', 'CAF', WORLD);
  await expect(zoom(page)).toHaveCount(1);
});

test('the map’s button on a computer: Enter and Space on it show the place from further off and the map as it opened, and the keys 1 to 4 still pick a name', { tag: '@desktop' }, async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'a keyboard');
  await ask(page, 'world', 'CAF', WORLD);
  const opens = await placeShown(page);
  await zoom(page).focus();
  await page.keyboard.press('Enter');
  await expect(zoom(page)).toHaveAccessibleName('Zoom in');
  expect((await placeShown(page)).right - (await placeShown(page)).left).toBeLessThan((opens.right - opens.left) * 0.81);
  await page.keyboard.press('Space');
  await expect(zoom(page)).toHaveAccessibleName('Zoom out');
  expectSameBox(await placeShown(page), opens, 'as it opened');
  await page.keyboard.press('Enter');
  await expect(zoom(page)).toHaveAccessibleName('Zoom in');
  // With the button still in focus, 2 picks the second name, and the map stays as it is.
  await page.keyboard.press('2');
  await expect(page.locator('.spot-answer')).toBeVisible();
  await expect(zoom(page)).toHaveAccessibleName('Zoom in');
});
