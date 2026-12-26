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

// Two fingers closing draw the World's map back, to show more of the world round the place (WM, 26 Dec 2026).
type Touch = { x: number; y: number };
/** Real touches, for Chromium: every finger lands, moves in ten steps and lifts. */
const fingers = async (page: Page, from: Touch[], to: Touch[]): Promise<void> => {
  const cdp = await page.context().newCDPSession(page);
  const at = (part: number) => from.map((f, id) => ({ x: f.x + (to[id].x - f.x) * part, y: f.y + (to[id].y - f.y) * part, id }));
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= 10; i += 1) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / 10) });
    await page.waitForTimeout(20);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
};
/** Two fingers side by side, `gap` px apart, about a point. */
const pair = (x: number, y: number, gap: number): Touch[] => [
  { x: x - gap / 2, y },
  { x: x + gap / 2, y },
];
/** The map's size, as a share of how it opens. */
const sizeOf = async (page: Page): Promise<number> => Number(await page.locator('.spot-map').getAttribute('data-zoom'));
/** How much land is drawn: the length of its path. */
const landDrawn = (page: Page): Promise<number> => page.locator('.spot-map .hero-land').evaluate((el) => el.getAttribute('d')!.length);
const middleOf = (b: Box): Touch => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
/** The middle of the part of the map in view, above the window: where the place is drawn, and what the map shrinks towards. */
const placeOf = async (page: Page): Promise<Touch> => {
  const [map, pane] = [await box(page, '.spot-map'), await box(page, '.spot-window')];
  const stage = await box(page, '.spot-stage');
  const covered = Math.min((map.bottom - map.top) / 2, Math.round(stage.bottom - pane.top));
  return { x: (map.left + map.right) / 2, y: map.top + (map.bottom - map.top - covered) / 2 };
};
const expectSameBox = (now: Box, then: Box, words: string): void => {
  for (const side of ['left', 'top', 'right', 'bottom'] as const) expect(Math.abs(now[side] - then[side]), `${words}: ${side}`).toBeLessThan(0.5);
};
/** What a place's box shrank towards, from where it was and where it is at `size`. */
const shrankTowards = (was: Box, now: Box, size: number): Touch => {
  const [a, b] = [middleOf(was), middleOf(now)];
  return { x: (b.x - size * a.x) / (1 - size), y: (b.y - size * a.y) / (1 - size) };
};

test('Quick Pick’s World map: two fingers closing draw it back about its place, to a third at most; it is never larger than it opens; one finger moves nothing; each question opens as before (WM, 26 Dec 2026)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'real touches: Chromium only');
  await ask(page, 'world', 'CAF', WORLD);
  const map = await box(page, '.spot-map');
  const opens = await box(page, '.spot-target');
  const place = await placeOf(page);
  expect(await page.locator('.spot-map').evaluate((el) => getComputedStyle(el).touchAction), 'the map takes two fingers itself').toBe('none');
  expect(await sizeOf(page)).toBe(1);
  const lineOf = (of: string): Promise<number> => page.locator(`.spot-map ${of}`).evaluate((el) => parseFloat(getComputedStyle(el).strokeWidth));
  const [edgeOpens, bordersOpen] = [await lineOf('.spot-target'), await lineOf('.hero-land')];
  const landOpens = await landDrawn(page);

  // Fingers parting on a map as it opens: it can't be made larger.
  await fingers(page, pair(place.x, place.y, 60), pair(place.x, place.y, 220));
  expect(await sizeOf(page), 'never larger than it opens').toBe(1);
  expectSameBox(await box(page, '.spot-target'), opens, 'fingers parted');

  // Fingers closing to half as far apart: half the size, shrunk towards the place, which stays where it is.
  await fingers(page, pair(place.x, place.y, 240), pair(place.x, place.y, 120));
  expect(await sizeOf(page)).toBeCloseTo(0.5, 1);
  const half = await box(page, '.spot-target');
  const size = await sizeOf(page);
  expect((half.right - half.left) / (opens.right - opens.left), 'half as wide').toBeCloseTo(size, 1);
  const towards = shrankTowards(opens, half, size);
  expect(Math.abs(towards.x - place.x) + Math.abs(towards.y - place.y), 'it shrank towards the middle of the part in view').toBeLessThan(3);
  // The borders are as wide on the screen as before; the place's own edge has shrunk with the place, so that a ragged
  // coast isn't all edge.
  expect((await lineOf('.hero-land')) * size, 'the borders keep their width on the screen').toBeCloseTo(bordersOpen, 2);
  expect(await lineOf('.spot-target'), 'the place’s edge shrinks with it').toBe(edgeOpens);
  // The land round the frame it opened on is drawn now.
  expect(await landDrawn(page), 'more land is drawn').toBeGreaterThan(landOpens * 1.5);
  // The page itself wasn't shrunk or scrolled, and the map's box is where it was.
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  expect(await scrolls(page)).toEqual([0, 0]);
  expect(await box(page, '.spot-map')).toEqual(map);

  // One finger moves nothing.
  await fingers(page, [place], [{ x: place.x + 60, y: place.y - 40 }]);
  expectSameBox(await box(page, '.spot-target'), half, 'one finger');

  // Fingers closing as far as they go, twice: a third at most, and no further.
  await fingers(page, pair(place.x, place.y, 300), pair(place.x, place.y, 30));
  const least = await sizeOf(page);
  expect(least, 'no smaller than a third').toBeGreaterThanOrEqual(0.33);
  expect(least).toBeLessThan(0.5);
  await fingers(page, pair(place.x, place.y, 300), pair(place.x, place.y, 30));
  expect(await sizeOf(page), 'and no further').toBe(least);
  const far = await box(page, '.spot-target');
  const from = shrankTowards(opens, far, least);
  expect(Math.abs(from.x - place.x) + Math.abs(from.y - place.y), 'still about its place').toBeLessThan(3);

  // Fingers parting: as it opens again, where it was, and no larger.
  await fingers(page, pair(place.x, place.y, 30), pair(place.x, place.y, 320));
  expect(await sizeOf(page)).toBe(1);
  expectSameBox(await box(page, '.spot-target'), opens, 'drawn back out');

  // Drawn back, it stays so through the answer (here the question's ten seconds run out); the next question opens as
  // it always did, though it asks the same place again.
  await fingers(page, pair(place.x, place.y, 200), pair(place.x, place.y, 120));
  expect(await sizeOf(page)).toBeCloseTo(0.6, 1);
  await expect(page.locator('.spot-answer')).toBeVisible({ timeout: 15_000 });
  expect(await sizeOf(page), 'still drawn back, to look at the answer').toBeCloseTo(0.6, 1);
  await page.waitForTimeout(450);
  await page.locator('.spot-answer > .button').click();
  await expect(page.locator('.choice-option:not(.waiting)')).toHaveCount(4);
  expect(await sizeOf(page), 'the next question opens as before').toBe(1);
  expectSameBox(await box(page, '.spot-target'), opens, 'the next question');
});

test('China’s Quick Pick map shows the whole country already: it can’t be drawn back, and two fingers on it are the page’s, as before', async ({ page }) => {
  await ask(page, 'china', 'CN-NM', CHINA);
  await expect(page.locator('.spot-map')).not.toHaveClass(/pinches/);
  expect(await page.locator('.spot-map').evaluate((el) => getComputedStyle(el).touchAction)).toBe('auto');
  expect(await sizeOf(page)).toBe(1);
  await ask(page, 'world', 'CAF', WORLD);
  await expect(page.locator('.spot-map')).toHaveClass(/pinches/);
});

test('Quick Pick’s World map on a computer: a trackpad’s pinch (the wheel with Ctrl) draws it back about its place and out again; the plain wheel and the mouse leave it alone', { tag: '@desktop' }, async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'a mouse and a trackpad');
  await ask(page, 'world', 'CAF', WORLD);
  const opens = await box(page, '.spot-target');
  const place = await placeOf(page);
  await page.mouse.move(place.x + 80, place.y - 30);
  await page.mouse.wheel(0, 120);
  expect(await sizeOf(page), 'the plain wheel is the page’s').toBe(1);
  // Fingers parting on the trackpad: no larger than it opens.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -200);
  await page.keyboard.up('Control');
  await page.waitForTimeout(100);
  expect(await sizeOf(page)).toBe(1);
  // Fingers closing a little: smaller, about its place, wherever the pointer is.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 20);
  await page.keyboard.up('Control');
  await expect.poll(() => sizeOf(page)).toBeLessThan(1);
  const size = await sizeOf(page);
  const small = await box(page, '.spot-target');
  expect((small.right - small.left) / (opens.right - opens.left), 'as much narrower as it says').toBeCloseTo(size, 1);
  const towards = shrankTowards(opens, small, size);
  expect(Math.abs(towards.x - place.x) + Math.abs(towards.y - place.y), 'about its place, not the pointer').toBeLessThan(4);
  expect(await page.evaluate(() => visualViewport!.scale), 'the page is not shrunk').toBe(1);
  // A held mouse moves nothing.
  await page.mouse.down();
  await page.mouse.move(place.x - 40, place.y + 25, { steps: 5 });
  await page.mouse.up();
  expectSameBox(await box(page, '.spot-target'), small, 'a held mouse');
  // As far as it goes: a third at most, and no further.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 2000);
  await page.keyboard.up('Control');
  await expect.poll(() => sizeOf(page)).toBeLessThanOrEqual(size);
  const least = await sizeOf(page);
  expect(least).toBeGreaterThanOrEqual(0.33);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 2000);
  await page.keyboard.up('Control');
  await page.waitForTimeout(100);
  expect(await sizeOf(page)).toBe(least);
  // And out again.
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -2000);
  await page.keyboard.up('Control');
  await expect.poll(() => sizeOf(page)).toBe(1);
  expectSameBox(await box(page, '.spot-target'), opens, 'drawn back out');
});
