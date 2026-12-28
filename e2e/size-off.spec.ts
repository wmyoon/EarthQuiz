// Size Off's pair (WM chose this look, "On the sea", on 24 Dec 2026): two outlines side by side on the maps' sea, their
// names in Quick Pick's window over its foot, and the answer in the same window. The chain itself, level 2 and a new best
// are in app.spec.ts; the outlines' files in outlines.spec.ts. Phone only, unless a test sets its own size.
import { expect, Page, test } from './fixtures';
import { openSaved } from './saved';

type Box = { left: number; top: number; right: number; bottom: number };

/** The iPhone sizes a pair must fit without scrolling, the smallest phone still in use, and a computer. */
const SIZES: Array<[number, number]> = [
  [390, 664],
  [375, 548],
  [320, 568],
  [1280, 800],
];
/** Long names on both sides, and China's, which stand over their Chinese ones. The first of each is the larger. */
const PAIRS = [
  ['world', 'CAF', 'BIH', 'area', 'The Central African Republic is 12× the size of Bosnia and Herzegovina'],
  ['china', 'CN-GD', 'CN-NM', 'population', 'Guangdong has 5.2× as many people as Inner Mongolia'],
] as const;

/** Opens a chain where it was left: this pair is next. */
const open = async (page: Page, scope: 'world' | 'china', aId: string, bId: string, metric: 'population' | 'area', chain = 5): Promise<void> => {
  await page.goto('about:blank');
  await openSaved(page, `/#/bigger/${scope}/resume`, 'geofusion-bigger-chain', { runId: `e2e-sea-${Math.random()}`, v: 1, scope, chain, aId, bId, metric, used: [aId, bId], choice: null });
  for (const side of [0, 1]) await expect(page.locator('.pair-option').nth(side).locator('.pair-shape').first()).toHaveAttribute('d', /^M/);
  await page.waitForTimeout(450); // past the double-tap guard
};
const boxes = (page: Page, selector: string): Promise<Box[]> =>
  page.locator(selector).evaluateAll((all) =>
    all.map((el) => {
      const { left, top, right, bottom } = el.getBoundingClientRect();
      return { left, top, right, bottom };
    }),
  );
const scrolls = (page: Page): Promise<number[]> =>
  page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth]);
const inside = (inner: Box, outer: Box): boolean => inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
/** What must stay where it is as the answer comes. */
const FIXED = '.pair-head, .chain-bar-row, .pair-outline, .pair-window';

test('the outlines stand side by side over their names, and nothing moves or scrolls when it is answered', async ({ page }) => {
  test.setTimeout(120_000);
  await page.emulateMedia({ reducedMotion: 'reduce' }); // the reveal at once
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    for (const [scope, aId, bId, metric, why] of PAIRS) {
      const at = `${aId} and ${bId} at ${width}×${height}`;
      await open(page, scope, aId, bId, metric);
      expect(await scrolls(page), `${at}: the page doesn't scroll`).toEqual([0, 0]);
      const [stage] = await boxes(page, '.pair-stage');
      const [pane] = await boxes(page, '.pair-window');
      const [one, two] = await boxes(page, '.pair-outline');
      expect(one.right, `${at}: side by side`).toBeLessThanOrEqual(two.left);
      expect([one.top, one.bottom], `${at}: at one height`).toEqual([two.top, two.bottom]);
      expect(one.bottom, `${at}: over the window`).toBeLessThan(pane.top);
      // The sea reaches the foot of the screen, and on a phone both its sides.
      expect(Math.abs(stage.bottom - height), `${at}: to the foot`).toBeLessThanOrEqual(1);
      if (width <= 480) expect([stage.left, stage.right], `${at}: to the sides`).toEqual([0, width]);
      // Each name whole inside its own half of the window.
      const parts = await boxes(page, '.pair-pick');
      const asked = await boxes(page, '.pair-pick > .pair-name');
      for (const side of [0, 1]) expect(inside(asked[side], parts[side]) && inside(parts[side], pane), `${at}: name ${side + 1} fits`).toBe(true);
      const before = await boxes(page, FIXED);

      // The outline answers as its name does: the whole half is one button.
      await page.mouse.click((one.left + one.right) / 2, one.top + 12);
      await expect(page.locator('.pair-window.right .pair-said p > span')).toHaveText(why);
      expect(await boxes(page, FIXED), `${at}: nothing moved`).toEqual(before);
      expect(await scrolls(page), `${at}: nor scrolls`).toEqual([0, 0]);
      // Name and figure under each outline and clear of the window, in which the answer and Next are whole, and apart.
      const under = [...(await boxes(page, '.pair-text > .pair-name')), ...(await boxes(page, '.pair-value'))];
      expect(under).toHaveLength(4);
      for (const box of under) expect(box.top >= one.bottom && box.bottom <= pane.top && box.left >= stage.left && box.right <= stage.right, `${at}: names and figures under the outlines`).toBe(true);
      const [[said], [next]] = [await boxes(page, '.pair-said p'), await boxes(page, '.pair-answer > .button')];
      expect(said.top, at).toBeGreaterThanOrEqual(pane.top);
      expect(said.bottom, at).toBeLessThanOrEqual(next.top);
      expect(next.bottom, at).toBeLessThan(pane.bottom);
      expect(next.bottom - next.top, `${at}: a finger's height`).toBeGreaterThanOrEqual(44);
    }
  }
});

test('Safari on iOS 18, which starts a button’s parts at its top, draws the outlines as large', async ({ page }) => {
  await open(page, 'world', 'CAF', 'BIH', 'area');
  const outlines = await boxes(page, '.pair-outline');
  // Its built-in rule, which the browsers these tests run in no longer have; as weak as a built-in one.
  await page.addStyleTag({ content: ':where(button) { align-items: flex-start; }' });
  expect(await boxes(page, '.pair-outline')).toEqual(outlines);
});

test('the answer: the larger place in the maps’ claret, both to one scale, its people in a full row; ticked, and a wrong pick crossed', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const shape = (side: number) => page.locator('.pair-option').nth(side).locator('.pair-shape').first();
  const height = (side: number): Promise<number> => shape(side).evaluate((path) => path.getBoundingClientRect().height);
  await open(page, 'world', 'TCD', 'ITA', 'population');
  await expect(page.locator('.pair-value')).toHaveCount(0); // no figures before choosing
  const [chad, italy] = [await height(0), await height(1)];
  await page.keyboard.press('1');
  await expect(page.locator('.pair-window.miss .pair-said strong')).toHaveText('Incorrect');
  await expect(page.locator('.quiz-card > [role="status"]')).toHaveText(/^Incorrect\. The chain ends at 5\. Italy has more people\. Chad [\d,]+\speople, Italy [\d,]+\speople\.$/);
  await expect(page.locator('.pair-option').nth(0)).toHaveAccessibleName(/^Chad [\d,]+ people your pick$/);
  await expect(page.locator('.pair-option').nth(1)).toHaveAccessibleName(/^Italy [\d,]+ people the correct answer$/);
  // Chad filled its half and still does; Italy, the smaller in area, is drawn to Chad's scale.
  expect(Math.abs((await height(0)) - chad)).toBeLessThan(1);
  expect(await height(1)).toBeLessThan(italy * 0.95);
  const token = (name: string): Promise<string> =>
    page.evaluate((colour) => {
      const probe = document.body.appendChild(document.createElement('i'));
      probe.style.color = `var(${colour})`;
      const { color } = getComputedStyle(probe);
      probe.remove();
      return color;
    }, name);
  const fill = (side: number): Promise<string> => shape(side).evaluate((path) => getComputedStyle(path).fill);
  expect(await fill(1)).toBe(await token('--color-target'));
  expect(await fill(0)).not.toBe(await token('--color-target'));
  // A small island is all edge: in neither theme may that be the sea's own colour, as the maps' edge is in the dark.
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme });
    for (const side of [0, 1]) expect(await shape(side).evaluate((path) => getComputedStyle(path).stroke), `in the ${colorScheme}`).not.toBe(await token('--color-ocean'));
  }
  // The rows of people, by the width that shows: the larger population's is the whole width, the other's its share.
  const rows = await page.locator('.pair-outline clipPath rect').evaluateAll((all) => all.map((rect) => Number(rect.getAttribute('width'))));
  const [box] = await boxes(page, '.pair-outline');
  expect(rows[1]).toBeCloseTo(box.right - box.left, 0);
  expect(rows[0] / rows[1]).toBeGreaterThan(0.3); // 20 million beside 59
  expect(rows[0] / rows[1]).toBeLessThan(0.4);
});

test('the outlines’ edge keeps its width while they shrink, and not by vector-effect, after which Safari leaves specks on the sea', async ({ page }) => {
  await open(page, 'world', 'CAF', 'BIH', 'area');
  // Bosnia and Herzegovina, in every frame from before the answer until it has shrunk to its true size.
  const reveal = page.evaluate(async () => {
    const seen: { zoom: number; edge: number; effect: string }[] = [];
    for (const end = performance.now() + 15000; performance.now() < end; ) {
      await new Promise(requestAnimationFrame);
      const path = document.querySelectorAll<SVGPathElement>('.pair-option .pair-shape')[1];
      const zoom = path.transform.baseVal.consolidate()?.matrix.a ?? 1;
      if (seen.length > 0 || zoom > 1) seen.push({ zoom, edge: zoom * parseFloat(getComputedStyle(path).strokeWidth), effect: getComputedStyle(path).vectorEffect });
      if (seen.length > 0 && zoom === 1) break;
    }
    return seen;
  });
  await page.keyboard.press('1');
  const seen = await reveal;
  expect(seen[0]?.zoom, 'it starts at the size it had').toBeGreaterThan(2);
  expect(seen.at(-1)?.zoom).toBe(1);
  for (const { zoom, edge, effect } of seen) {
    expect(edge, `the edge at ${zoom} times the final size`).toBeCloseTo(1, 2);
    expect(effect).toBe('none');
  }
});

test('a double tap on a name doesn’t press Next, which comes up under it, nor one on Next pick a name', async ({ page }) => {
  await open(page, 'china', 'CN-GD', 'CN-HI', 'population');
  // The foot of the name's half lies where Next will be.
  const [name] = await boxes(page, '.pair-pick');
  const [x, y] = [(name.left + name.right) / 2, name.bottom - 30];
  await page.mouse.dblclick(x, y);
  await page.waitForTimeout(450);
  const [next] = await boxes(page, '.pair-answer > .button');
  expect(next.top < y && y < next.bottom, 'the second tap was on Next').toBe(true);
  await expect(page.locator('.pair-window.right')).toBeVisible();
  await expect(page.locator('.chain-bar-count')).toHaveText('6');
  await page.mouse.dblclick(x, y);
  await expect(page.locator('.pair-answer')).toHaveCount(0);
  await page.waitForTimeout(450);
  await expect(page.locator('.pair-answer')).toHaveCount(0);
  await expect(page.locator('.pair-value')).toHaveCount(0);
  await expect(page.locator('.chain-bar-count')).toHaveText('6');
});

// What an iPhone goes by, as for Quick Pick (app.spec.ts): it can't be given real touches here.
test('a touch on a pair is never a scroll where it fits the screen, and never waits for a second tap', async ({ page }) => {
  await open(page, 'china', 'CN-GD', 'CN-HI', 'population');
  const size = page.viewportSize()!;
  const touch = (selector: string): Promise<string> => page.locator(selector).first().evaluate((el) => getComputedStyle(el).touchAction);
  const NEXT = '.pair-answer > .button';
  expect(await touch('.pair-option')).toBe('pinch-zoom');
  await page.setViewportSize({ width: 320, height: 420 });
  expect(await touch('.pair-option')).toBe('manipulation');
  expect((await scrolls(page))[0], 'too short a screen: the pair scrolls').toBeGreaterThan(0);
  await page.setViewportSize(size);
  await page.keyboard.press('1');
  expect(await touch(NEXT)).toBe('pinch-zoom');
  await page.setViewportSize({ width: 320, height: 420 });
  expect(await touch(NEXT)).toBe('manipulation');
});

test('results: the chain’s length, then the pair that ended it, where the chain leaves it room', async ({ page }) => {
  const end = async (chain: number): Promise<void> => {
    await open(page, 'world', 'CAF', 'BIH', 'area', chain);
    await page.keyboard.press('2');
    await page.waitForTimeout(400); // past the double-tap guard on Next
    await page.getByRole('button', { name: 'See results' }).click();
    await expect(page.locator('.summary-head')).toHaveText(new RegExp(`^${chain} in a row`));
    expect(await scrolls(page)).toEqual([0, 0]);
  };
  const [caption, sea] = [page.locator('.last-pair > figcaption'), page.locator('.last-pair-sea')];
  await page.setViewportSize({ width: 390, height: 664 });
  await end(5);
  await expect(caption).toHaveText('The Central African Republic is 12× the size of Bosnia and Herzegovina');
  await expect(caption).toBeVisible();
  await expect(sea).toHaveText(/^Central African Republic622,980 km² ✓the correct answerBosnia and Herzegovina51,210 km² ✕your pick$/);
  const [[pair], [again]] = [await boxes(page, '.last-pair-sea'), await boxes(page, '.actions-row .button')];
  expect(pair.bottom).toBeLessThanOrEqual(again.top);
  // A small iPhone has no room for the sentence too, and a long chain leaves none for the pair.
  await page.setViewportSize({ width: 375, height: 548 });
  await end(5);
  await expect(sea).toBeVisible();
  await expect(caption).toBeHidden();
  await end(40);
  await expect(sea).toBeHidden();
  await expect(caption).toBeHidden();
});
