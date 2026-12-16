// The accurate outlines (public/data/outlines, read by src/data/outlines.ts): Silhouette and Size Off begin without the
// maps, an island is drawn whole, and if an outline can't be had, the maps' shape is drawn as it was before.
// Offline they come from the installed copy: e2e/offline.spec.ts.
import { expect, Page, test } from './fixtures';

/** The data files asked for from now on. */
const dataAskedFor = (page: Page): string[] => {
  const files: string[] = [];
  page.on('request', (request) => {
    const file = /\/data\/(.+\.json)$/.exec(new URL(request.url()).pathname)?.[1];
    if (file) files.push(file);
  });
  return files;
};
const outlinesIn = (files: string[]): string[] => files.filter((file) => file.startsWith('outlines/')).map((file) => file.slice(9, 12));
const isMaps = (file: string): boolean => /registry/.test(file);
const BLOCKED = { own: '**/data/outlines/*.json', all: '**/data/outlines.json', maps: '**/data/country-registry*.json' };

/** Opens a game where a saved round or chain left it. The page before it has none of the app, so nothing is loaded yet. */
const openSaved = async (page: Page, hash: string, key: string, run: { runId: string; [field: string]: unknown }): Promise<void> => {
  await page.goto('/about');
  await page.evaluate(
    ([key, saved]) => {
      sessionStorage.setItem(key as string, JSON.stringify(saved));
      localStorage.setItem(`geofusion-run:${(saved as { runId: string }).runId}`, JSON.stringify(saved));
    },
    [key, run] as const,
  );
  await page.goto(hash);
};
/** A Silhouette round of these places, with guesses made at the first. */
const openSilhouette = (page: Page, unitIds: string[], guesses: string[] = []): Promise<void> =>
  openSaved(page, '/#/silhouette/world/resume', 'geofusion-silhouette-round', {
    runId: 'e2e-outlines', v: 1, scope: 'world', index: 0, items: unitIds.map((unitId, i) => ({ unitId, guesses: i ? [] : guesses, done: false })),
  });
const openSizeOff = (page: Page, aId: string, bId: string, metric: 'area' | 'population'): Promise<void> =>
  openSaved(page, '/#/bigger/world/resume', 'geofusion-bigger-chain', { runId: `e2e-${metric}`, v: 1, scope: 'world', chain: 0, aId, bId, metric, used: [aId, bId], choice: null });

const FIVE = ['CYP', 'ISL', 'VNM', 'CUB', 'NZL'];
const outline = (page: Page) => page.locator('.outline-preview svg > path');
const firstCard = (page: Page) => page.locator('.pair-option').first().locator('.pair-shape');

/** The colour and the box, on the screen, of each of a picture's paths. */
const drawn = (paths: ReturnType<typeof outline>) =>
  paths.evaluateAll((all) =>
    all.map((path) => {
      const { top, right } = path.getBoundingClientRect();
      return { fill: getComputedStyle(path).fill, top, right };
    }),
  );
const colour = (page: Page, token: string): Promise<string> =>
  page.evaluate((name) => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = `var(${name})`;
    const { color } = getComputedStyle(probe);
    probe.remove();
    return color;
  }, token);
/** Cyprus whole and in grey, and over it the part that isn't: without the north, nor the peninsula in the north-east. */
const expectWholeCyprus = async (page: Page, paths: ReturnType<typeof outline>): Promise<void> => {
  await expect(paths).toHaveCount(2);
  const [island, part] = await drawn(paths);
  expect(island.fill).toBe(await colour(page, '--color-context-land'));
  expect(part.fill).toBe(await colour(page, '--color-ink'));
  expect(part.top).toBeGreaterThan(island.top + 10);
  expect(part.right).toBeLessThan(island.right - 10);
};

test.describe('accurate outlines', () => {
  test('Silhouette begins without the maps: a small file for each outline, then for each neighbour of the first', async ({ page }) => {
    const files = dataAskedFor(page);
    await openSilhouette(page, ['BOL', 'ISL', 'VNM', 'CUB', 'NZL']);
    await expect(outline(page)).toHaveAttribute('d', /^M/);
    await expect.poll(() => outlinesIn(files).sort()).toEqual(['ARG', 'BOL', 'BRA', 'CHL', 'CUB', 'ISL', 'NZL', 'PER', 'PRY', 'VNM']);
    expect(files.filter(isMaps)).toEqual([]);
  });

  test('a neighbour that only touches far from home is drawn there: France beside Suriname, by French Guiana', async ({ page }) => {
    await openSilhouette(page, ['SUR', 'ISL', 'VNM', 'CUB', 'NZL'], ['FRA']);
    const clue = page.locator('.outline-around');
    await expect(clue).toHaveCount(1);
    // In the picture, which is 280 by 220, and not all beyond its edge.
    const inside = await clue.evaluate((path) => [...path.getAttribute('d')!.matchAll(/([\d.-]+) ([\d.-]+)/g)].filter(([, x, y]) => +x > 0 && +x < 280 && +y > 0 && +y < 220).length);
    expect(inside).toBeGreaterThan(20);
  });

  test('Cyprus is a whole island, grey where the maps have it grey; people fill all of it (WM, 16 Dec 2026)', async ({ page }) => {
    await openSilhouette(page, FIVE);
    await expectWholeCyprus(page, outline(page));
    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await expectWholeCyprus(page, firstCard(page));
    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'population');
    await expect(firstCard(page)).toHaveCount(1);
    expect((await drawn(firstCard(page)))[0].fill).toContain('url(');
    await page.goto('/#/learn/world/CYP');
    await expectWholeCyprus(page, page.locator('.learn-card .outline-preview svg > path'));
  });

  test('if a place’s file can’t be had, the file with all of them has its outline; failing that, the maps', async ({ page }) => {
    const files = dataAskedFor(page);
    await page.route(BLOCKED.own, (route) => route.abort());
    await openSilhouette(page, FIVE);
    await expectWholeCyprus(page, outline(page));
    expect(files).toContain('outlines.json');
    expect(files.filter(isMaps)).toEqual([]);

    await page.route(BLOCKED.all, (route) => route.abort());
    await page.goto('about:blank');
    await openSilhouette(page, ['BOL', 'CYP', 'VNM', 'CUB', 'NZL'], ['PER']);
    await expect(outline(page).last()).toHaveAttribute('d', /^M/);
    expect(files.filter(isMaps)).toHaveLength(1);
    await expect(page.locator('.outline-around')).toHaveCount(1); // and its neighbours, with their clue
    await page.getByRole('button', { name: 'Give up' }).click();
    await page.getByRole('button', { name: 'Next outline →' }).click();
    await expect(outline(page)).toHaveCount(1); // Cyprus as it was: the south alone
    await expect(outline(page)).toHaveAttribute('d', /^M/);

    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await expect(firstCard(page)).toHaveCount(1);
    await expect(firstCard(page)).toHaveAttribute('d', /^M/);
    await page.waitForTimeout(450); // past the double-tap guard
    await page.keyboard.press('2');
    await expect(page.locator('.pair-value')).toHaveCount(2);

    // With no shapes at all, Size Off is played by the names; Silhouette can't be.
    await page.route(BLOCKED.maps, (route) => route.abort());
    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await page.waitForTimeout(450); // past the double-tap guard
    await page.keyboard.press('2');
    await expect(page.locator('.feedback.right')).toBeVisible();
    await page.goto('about:blank');
    await openSilhouette(page, FIVE);
    await expect(page.getByRole('alert')).toHaveText('Couldn’t load the maps. Check the connection and reload.');
  });

  test('where the maps are in already, an outline that is slow to come gives way to their shape', async ({ page }) => {
    let answer = (): void => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/data/outlines/CYP.json', async (route) => {
      await held;
      await route.continue();
    });
    await page.goto('/#/learn/world/CYP');
    const card = page.locator('.learn-card .outline-preview svg > path');
    await expect(card).toHaveAttribute('d', ''); // its frame, still empty
    await expect(card).toHaveAttribute('d', /^M/); // three seconds on
    await expect(card).toHaveCount(1);
    answer();
    await expectWholeCyprus(page, card);
  });

  test('a quiz round has its four outlines from the start, and China none', async ({ page }) => {
    const files = dataAskedFor(page);
    await page.goto('/#/classic/world/play');
    await expect(page.locator('.round-bar')).toBeVisible();
    await expect.poll(() => new Set(outlinesIn(files)).size).toBe(4);
    await page.goto('about:blank');
    files.length = 0;
    await page.goto('/#/silhouette/china/play');
    await expect(outline(page)).toHaveAttribute('d', /^M/);
    await page.goto('/#/bigger/china/play');
    await expect(firstCard(page)).toHaveAttribute('d', /^M/);
    expect(files.filter((file) => file.startsWith('outlines'))).toEqual([]);
  });

  test('Size Off: the next pair’s outlines are in before Next is pressed', async ({ page }) => {
    const files = dataAskedFor(page);
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await expect(firstCard(page).first()).toHaveAttribute('d', /^M/);
    await page.waitForTimeout(450); // past the double-tap guard
    await page.keyboard.press('2');
    await expect(page.locator('.feedback.right')).toBeVisible();
    await expect.poll(() => outlinesIn(files).length).toBeGreaterThan(2);
    await page.waitForTimeout(300);
    const before = outlinesIn(files);
    await page.getByRole('button', { name: 'Next pair →' }).click();
    await expect(page.locator('.pair-value')).toHaveCount(0);
    const { aId, bId } = await page.evaluate(() => JSON.parse(sessionStorage.getItem('geofusion-bigger-chain')!) as { aId: string; bId: string });
    expect(before).toEqual(expect.arrayContaining([aId, bId]));
    for (const shape of await page.locator('.pair-option').all()) await expect(shape.locator('.pair-shape').first()).toHaveAttribute('d', /^M/);
  });
});
