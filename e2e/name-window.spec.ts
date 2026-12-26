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

// Two fingers magnify the map (WM, 26 Dec 2026).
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
const zoomOf = async (page: Page): Promise<number> => Number(await page.locator('.spot-map').getAttribute('data-zoom'));
/** How the drawing is moved and magnified, in the drawing's units: nothing when it is whole. */
const viewOf = (page: Page): Promise<{ x: number; y: number; k: number; width: number; height: number } | null> =>
  page.locator('.spot-map svg').evaluate((svg) => {
    const [, , width, height] = svg.getAttribute('viewBox')!.split(' ').map(Number);
    const found = /translate\((\S+) (\S+)\) scale\((\S+)\)/.exec(svg.querySelector(':scope > g')!.getAttribute('transform') ?? '');
    return found ? { x: Number(found[1]), y: Number(found[2]), k: Number(found[3]), width, height } : null;
  });

test('Quick Pick’s map: two fingers magnify it about the point between them, one then moves it, it never leaves its frame, and each question opens whole (WM, 26 Dec 2026)', async ({ page }, info) => {
  test.skip(info.project.name !== 'phone', 'real touches: Chromium only');
  await ask(page, 'world', 'CAF', WORLD);
  const map = await box(page, '.spot-map');
  const whole = await box(page, '.spot-target');
  const middle = { x: (whole.left + whole.right) / 2, y: (whole.top + whole.bottom) / 2 };
  expect(await page.locator('.spot-map').evaluate((el) => getComputedStyle(el).touchAction), 'the map takes the fingers itself').toBe('none');
  expect(await zoomOf(page)).toBe(1);
  expect(await viewOf(page), 'whole: drawn as it always was').toBeNull();
  const edge = async (): Promise<number> => page.locator('.spot-target').evaluate((el) => parseFloat(getComputedStyle(el).strokeWidth));
  const edgeWhole = await edge();

  // Fingers parting to three times as far: three times the size, about the place between them.
  await fingers(page, pair(middle.x, middle.y, 60), pair(middle.x, middle.y, 180));
  expect(await zoomOf(page)).toBeCloseTo(3, 1);
  const big = await box(page, '.spot-target');
  expect((big.right - big.left) / (whole.right - whole.left), 'three times as wide').toBeCloseTo(3, 1);
  expect(Math.abs((big.left + big.right) / 2 - middle.x) + Math.abs((big.top + big.bottom) / 2 - middle.y), 'the place stayed between the fingers').toBeLessThan(2);
  expect((await edge()) * (await zoomOf(page)), 'its edge is as wide on the screen as before').toBeCloseTo(edgeWhole, 2);
  // The page itself wasn't magnified or scrolled, and the map's box is where it was.
  expect(await page.evaluate(() => visualViewport!.scale)).toBe(1);
  expect(await scrolls(page)).toEqual([0, 0]);
  expect(await box(page, '.spot-map')).toEqual(map);

  // One finger moves it, as far as the finger goes.
  await fingers(page, [{ x: middle.x, y: middle.y }], [{ x: middle.x + 50, y: middle.y + 30 }]);
  const moved = await box(page, '.spot-target');
  expect(moved.left - big.left, 'right with the finger').toBeCloseTo(50, 0);
  expect(moved.top - big.top, 'down with the finger').toBeCloseTo(30, 0);
  // Dragged far past its edge each way, the frame stays full of map.
  for (const [dx, dy] of [
    [1, 1],
    [-1, -1],
  ]) {
    for (let i = 0; i < 6; i += 1) await fingers(page, [{ x: middle.x - dx * 120, y: middle.y - dy * 80 }], [{ x: middle.x + dx * 120, y: middle.y + dy * 80 }]);
    const view = (await viewOf(page))!;
    expect(view.x, 'no gap at the left').toBeLessThanOrEqual(0);
    expect(view.y, 'no gap at the top').toBeLessThanOrEqual(0);
    expect(view.x + view.k * view.width, 'no gap at the right').toBeGreaterThanOrEqual(view.width - 0.01);
    // At the foot the map may rise as far as the window that lies over it, and no further.
    const pane = await box(page, '.spot-window');
    const footOnScreen = map.top + ((view.y + view.k * view.height) * (map.right - map.left)) / view.width;
    expect(footOnScreen, 'no gap above the window').toBeGreaterThanOrEqual(pane.top - 1);
  }

  // Fingers closing: whole again, exactly where it was drawn, and no smaller.
  await fingers(page, pair(middle.x, middle.y, 240), pair(middle.x, middle.y, 20));
  expect(await zoomOf(page)).toBe(1);
  expect(await viewOf(page)).toBeNull();
  expect(await box(page, '.spot-target')).toEqual(whole);
  // A finger on a whole map moves nothing.
  await fingers(page, [{ x: middle.x, y: middle.y }], [{ x: middle.x + 60, y: middle.y - 40 }]);
  expect(await box(page, '.spot-target')).toEqual(whole);

  // Magnified, it stays so through the answer (here the question's ten seconds run out); the next question opens whole,
  // though it asks the same place again.
  await fingers(page, pair(middle.x, middle.y, 60), pair(middle.x, middle.y, 150));
  expect(await zoomOf(page)).toBeCloseTo(2.5, 1);
  await expect(page.locator('.spot-answer')).toBeVisible({ timeout: 15_000 });
  expect(await zoomOf(page), 'still magnified, to look at the answer').toBeCloseTo(2.5, 1);
  await page.waitForTimeout(450);
  await page.locator('.spot-answer > .button').click();
  await expect(page.locator('.choice-option:not(.waiting)')).toHaveCount(4);
  expect(await zoomOf(page), 'the next question opens whole').toBe(1);
  expect(await box(page, '.spot-target')).toEqual(whole);
});

test('Quick Pick’s map on a computer: a trackpad’s pinch (the wheel with Ctrl) magnifies it under the pointer, a held mouse moves it, and the plain wheel leaves it alone', { tag: '@desktop' }, async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'a mouse and a trackpad');
  await ask(page, 'china', 'CN-NM', CHINA);
  const whole = await box(page, '.spot-target');
  const centre = { x: (whole.left + whole.right) / 2, y: (whole.top + whole.bottom) / 2 };
  // A mouse is at a whole pixel: the place's middle is up to half a pixel from it, and moves away from it as it grows.
  const at = { x: Math.round(centre.x), y: Math.round(centre.y) };
  await page.mouse.move(at.x, at.y);
  await page.mouse.wheel(0, -120);
  expect(await zoomOf(page), 'the plain wheel is the page’s').toBe(1);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -100);
  await page.keyboard.up('Control');
  await expect.poll(() => zoomOf(page)).toBeCloseTo(Math.E, 1);
  const big = await box(page, '.spot-target');
  const k = await zoomOf(page);
  expect((big.right - big.left) / (whole.right - whole.left), 'as much wider as it says').toBeCloseTo(k, 1);
  expect(
    Math.abs((big.left + big.right) / 2 - (at.x + (centre.x - at.x) * k)) + Math.abs((big.top + big.bottom) / 2 - (at.y + (centre.y - at.y) * k)),
    'about the pointer: what was under it still is',
  ).toBeLessThan(1);
  expect(await page.evaluate(() => visualViewport!.scale), 'the page is not magnified').toBe(1);
  await page.mouse.down();
  await page.mouse.move(at.x - 40, at.y - 25, { steps: 5 });
  await page.mouse.up();
  const moved = await box(page, '.spot-target');
  expect(moved.left - big.left).toBeCloseTo(-40, 0);
  expect(moved.top - big.top).toBeCloseTo(-25, 0);
  // The mouse moving with no button held moves nothing.
  await page.mouse.move(at.x + 80, at.y + 60, { steps: 3 });
  expect(await box(page, '.spot-target')).toEqual(moved);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, 400);
  await page.keyboard.up('Control');
  await expect.poll(() => zoomOf(page)).toBe(1);
  expect(await box(page, '.spot-target')).toEqual(whole);
});
