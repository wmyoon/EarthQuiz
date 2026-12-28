// The accurate outlines (public/data/outlines, read by src/data/outlines.ts): Silhouette and Size Off begin without the
// maps, an island is drawn whole, and if an outline can't be had, the maps' shape is drawn as it was before.
// Offline they come from the installed copy: e2e/offline.spec.ts.
import { expect, Page, test } from './fixtures';
import { lowerKeyboard, raiseKeyboard } from './keyboard';
import { openSaved } from './saved';
import { searchBox } from './pickerSearch';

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

/** A Silhouette round of these places, with guesses made at the first. */
const openSilhouette = (page: Page, unitIds: string[], guesses: string[] = [], scope = 'world'): Promise<void> =>
  openSaved(page, `/#/silhouette/${scope}/resume`, 'geofusion-silhouette-round', {
    runId: 'e2e-outlines', v: 1, scope, index: 0, items: unitIds.map((unitId, i) => ({ unitId, guesses: i ? [] : guesses, done: false })),
  });
const openSizeOff = (page: Page, aId: string, bId: string, metric: 'area' | 'population'): Promise<void> =>
  openSaved(page, '/#/bigger/world/resume', 'geofusion-bigger-chain', { runId: `e2e-${metric}`, v: 1, scope: 'world', chain: 0, aId, bId, metric, used: [aId, bId], choice: null });

/** Answers the pair on screen with its second place. */
const pickSecond = async (page: Page): Promise<void> => {
  await expect(page.locator('.pair-option')).toHaveCount(2);
  await page.waitForTimeout(450); // past the double-tap guard
  await page.keyboard.press('2');
  await expect(page.locator('.pair-value')).toHaveCount(2);
};

const FIVE = ['CYP', 'ISL', 'VNM', 'CUB', 'NZL'];
const outline = (page: Page) => page.locator('.outline-preview svg > path');
const waiting = (page: Page) => page.getByRole('img', { name: 'Loading…' });
const alone = (page: Page) => page.getByRole('img', { name: /^Outline of the mystery country/ });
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
const expectWholeCyprus = async (page: Page, paths: ReturnType<typeof outline>, land = '--color-ink'): Promise<void> => {
  await expect(paths).toHaveCount(2);
  const [island, part] = await drawn(paths);
  expect(island.fill).toBe(await colour(page, '--color-context-land'));
  expect(part.fill).toBe(await colour(page, land));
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
    await expect(page.locator('.outline-around')).toHaveCount(1);
    // Suriname takes up a third of the picture, which is 220 high. Without French Guiana there, it would be 14.
    const height = await outline(page).last().evaluate((path) => (path as SVGPathElement).getBBox().height);
    expect(height).toBeGreaterThan(50);
  });

  test('Cyprus is a whole island, grey where the maps have it grey; people fill all of it (WM, 16 Dec 2026)', async ({ page }) => {
    await openSilhouette(page, FIVE);
    await expectWholeCyprus(page, outline(page));
    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await expectWholeCyprus(page, firstCard(page), '--color-land');
    // The larger of the two is claret after the answer: its grey part stays grey.
    await page.goto('about:blank');
    await openSizeOff(page, 'LUX', 'CYP', 'area');
    await pickSecond(page);
    await expect(page.locator('.pair-window.right')).toBeVisible();
    await expectWholeCyprus(page, page.locator('.pair-option').nth(1).locator('.pair-shape'), '--color-target');
    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'population');
    await expect(firstCard(page)).toHaveCount(1);
    const layers = page.locator('.pair-option').first().locator('.pair-outline > path');
    expect((await drawn(layers))[1].fill).toContain('url(');
    expect(await layers.nth(1).getAttribute('d')).toBe(await layers.first().getAttribute('d'));
    await page.goto('/#/learn/world/CYP');
    await expectWholeCyprus(page, page.locator('.learn-card .outline-preview svg > path'));
  });

  test('Sint Maarten and Saint Martin are each drawn with all of their island, the other’s part in grey; people fill their own part (WM, 27 Dec 2026)', async ({ page }) => {
    /** The island in grey and over it the place's own part: the island's south for Sint Maarten, its north for Saint Martin. */
    const expectSharedIsland = async (paths: ReturnType<typeof outline>, own: 'south' | 'north', land = '--color-ink'): Promise<void> => {
      await expect(paths).toHaveCount(2);
      const [island, part] = await paths.evaluateAll((all) =>
        all.map((path) => {
          const { top, bottom } = path.getBoundingClientRect();
          return { fill: getComputedStyle(path).fill, top, bottom };
        }),
      );
      expect(island.fill).toBe(await colour(page, '--color-context-land'));
      expect(part.fill).toBe(await colour(page, land));
      const [shared, apart] = own === 'south' ? [part.bottom - island.bottom, part.top - island.top] : [part.top - island.top, island.bottom - part.bottom];
      expect(Math.abs(shared), 'its own coast is the island’s').toBeLessThan(1);
      expect(apart, 'and the other’s part is no part of it').toBeGreaterThan(10);
    };
    const learnCard = page.locator('.learn-card .outline-preview svg > path');
    await page.goto('/#/learn/world/SXM');
    await expectSharedIsland(learnCard, 'south');
    await page.goto('/#/learn/world/MAF');
    await expect(page.getByRole('heading', { name: 'Saint Martin' })).toBeVisible();
    await expectSharedIsland(learnCard, 'north');

    // Silhouette: the mystery place likewise. A guess of its neighbour outlines that neighbour's own part, not the island again.
    await page.goto('about:blank');
    await openSilhouette(page, ['SXM', 'ISL', 'VNM', 'CUB', 'NZL'], ['MAF']);
    await expectSharedIsland(page.locator('.outline-preview svg > path:not(.outline-around)'), 'south');
    await expect(page.locator('.outline-around')).toHaveCount(1);
    const [clue, island] = await outline(page).evaluateAll((all) => all.slice(0, 2).map((path) => (path as SVGPathElement).getBBox().height));
    expect(clue).toBeLessThan(island * 0.9);

    // Size Off: the same for the area, and the people fill the place's own part (Cyprus's fill its whole island).
    await page.goto('about:blank');
    await openSizeOff(page, 'SXM', 'MAF', 'area');
    await expectSharedIsland(firstCard(page), 'south', '--color-land');
    await expectSharedIsland(page.locator('.pair-option').nth(1).locator('.pair-shape'), 'north', '--color-land');
    await page.goto('about:blank');
    await openSizeOff(page, 'SXM', 'MAF', 'population');
    await expectSharedIsland(firstCard(page), 'south', '--color-land');
    const layers = page.locator('.pair-option').first().locator('.pair-outline > path');
    await expect(layers).toHaveCount(3);
    expect((await drawn(layers))[2].fill).toContain('url(');
    expect(await layers.nth(2).getAttribute('d')).toBe(await layers.nth(1).getAttribute('d'));
    expect(await layers.nth(2).getAttribute('d')).not.toBe(await layers.first().getAttribute('d'));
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
    await page.getByRole('button', { name: 'Give up?', exact: true }).click();
    await page.getByRole('button', { name: 'Next outline →' }).click();
    await expect(outline(page)).toHaveCount(1); // Cyprus as it was: the south alone
    await expect(outline(page)).toHaveAttribute('d', /^M/);

    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await expect(firstCard(page)).toHaveCount(1);
    await expect(firstCard(page)).toHaveAttribute('d', /^M/);
    await pickSecond(page);

    // With no shapes at all, Size Off is played by the names; Silhouette can't be.
    await page.route(BLOCKED.maps, (route) => route.abort());
    await page.goto('about:blank');
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await pickSecond(page);
    await expect(page.locator('.pair-window.right')).toBeVisible();
    await page.goto('about:blank');
    await openSilhouette(page, FIVE);
    await expect(page.getByRole('alert')).toHaveText('Couldn’t load the maps. Check the connection and reload.');
  });

  test('a request that gets no answer: the frame says it is loading, then the file with all of them has the outline', async ({ page }) => {
    await page.route('**/data/outlines/BOL.json', () => undefined);
    await openSilhouette(page, ['BOL', 'ISL', 'VNM', 'CUB', 'NZL'], ['PER']);
    await expect(waiting(page).getByText('Loading…')).toBeVisible();
    // Its neighbour's outline is in, but there is nothing yet to draw it beside.
    await expect(page.locator('.outline-around')).toHaveCount(0);
    await expect(page.getByRole('status').first()).not.toContainText('outline is shown');
    await expect(alone(page)).toHaveAttribute('aria-label', /with 1 unnamed neighbour in outline$/, { timeout: 10_000 });
    await expect(page.locator('.outline-around')).toHaveCount(1);
    await expect(page.locator('.outline-loading')).toHaveCount(0);
  });

  test('a connection lost in mid-game, with no offline copy: the game goes on, and so does the next', async ({ page, context }) => {
    const all = page.waitForResponse('**/data/outlines.json');
    await openSaved(page, '/#/silhouette/world/resume', 'geofusion-silhouette-round', {
      runId: 'e2e-outlines', v: 1, scope: 'world', index: 4, items: FIVE.map((unitId, i) => ({ unitId, guesses: [], done: i < 4 })),
    });
    await expect(outline(page)).toHaveAttribute('d', /^M/);
    await (await all).finished(); // a few seconds into the game
    await context.setOffline(true);
    await page.getByRole('button', { name: 'Give up' }).click();
    await page.getByRole('button', { name: 'Give up?', exact: true }).click();
    await page.getByRole('button', { name: 'See results' }).click();
    const files = dataAskedFor(page);
    await page.waitForTimeout(400); // in See results' place: a second tap there at once is dropped (double-tap.spec.ts)
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(alone(page)).toBeVisible();
    await expect(outline(page).last()).toHaveAttribute('d', /^M/);
    expect(files.filter((file) => file.startsWith('outlines') || isMaps(file))).toEqual([]);
  });

  test('with no connection and nothing on the device there is a message, and the outline comes when the connection is back', async ({ page }) => {
    for (const files of Object.values(BLOCKED)) await page.route(files, (route) => route.abort());
    await openSilhouette(page, FIVE);
    const message = page.getByRole('alert').filter({ hasText: 'Couldn’t load the maps' });
    await expect(message).toBeVisible();
    for (const files of Object.values(BLOCKED)) await page.unroute(files);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(message).toHaveCount(0);
    await expectWholeCyprus(page, outline(page));
  });

  test('Learn’s card gives an outline only the room its shape needs: Chile’s is narrow, Indonesia’s is low (WM, 16 Dec 2026)', async ({ page }) => {
    const room = async (id: string): Promise<{ width: number; height: number; spare: number; card: number }> => {
      await page.goto(`/#/learn/world/${id}`);
      await expect(page.locator('.learn-card svg').first()).toHaveAttribute('aria-label', /^Outline of/);
      return page.locator('.learn-card').first().evaluate((card) => {
        const frame = card.querySelector('svg')!.getBoundingClientRect();
        const shape = card.querySelector('path')!.getBoundingClientRect();
        return {
          width: frame.width,
          height: frame.height,
          spare: Math.max(frame.width - shape.width, frame.height - shape.height),
          card: card.getBoundingClientRect().width,
        };
      });
    };
    const chile = await room('CHL');
    await page.goto('about:blank');
    const indonesia = await room('IDN');
    expect(chile.height).toBeGreaterThan(110);
    expect(chile.width).toBeLessThan(40);
    expect(indonesia.width).toBeGreaterThan(110);
    expect(indonesia.height).toBeLessThan(60);
    for (const { spare } of [chile, indonesia]) expect(spare).toBeLessThan(5);
    expect(chile.card).toBeLessThan(indonesia.card - 80); // so more of the neighbours shows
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

  test('Size Off: an outline that comes after the answer is compared then, and until it does the other stays as it was', async ({ page }) => {
    let answer = (): void => undefined;
    const held = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/data/outlines/RUS.json', async (route) => {
      await held;
      await route.continue();
    });
    await openSizeOff(page, 'LBN', 'RUS', 'area');
    await expect(firstCard(page)).toHaveAttribute('d', /^M/);
    const height = (): Promise<number> => firstCard(page).evaluate((path) => path.getBoundingClientRect().height);
    const before = await height();
    await pickSecond(page);
    await page.waitForTimeout(1000); // the reveal takes 0.9 s
    expect(Math.abs((await height()) - before)).toBeLessThan(3);
    await expect(page.locator('.pair-option').nth(1).getByText('Loading…')).toBeVisible();
    answer();
    await expect(page.locator('.pair-option').nth(1).locator('.pair-shape')).toHaveAttribute('d', /^M/);
    await expect.poll(height).toBeLessThan(before / 5); // Lebanon beside Russia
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

  test('China: Beijing has its accurate outline, and Hebei, once guessed, has the same line round it', async ({ page }) => {
    await openSilhouette(page, ['CN-BJ', 'CN-GD', 'CN-HB'], ['CN-HE'], 'china');
    await expect(outline(page)).toHaveCount(2);
    const [hebei, beijing] = await outline(page).evaluateAll((all) =>
      all.map((path) => (path.getAttribute('d') ?? '').split(/[MLZ]/).map((point) => point.trim()).filter(Boolean)),
    );
    expect(beijing.length).toBeGreaterThan(300); // the map's has 80
    const line = new Set(hebei);
    expect(beijing.filter((point) => line.has(point)).length).toBeGreaterThan(beijing.length * 0.6); // the rest is Tianjin's
  });

  test('Size Off: the next pair’s outlines are in before Next is pressed', async ({ page }) => {
    const files = dataAskedFor(page);
    await openSizeOff(page, 'CYP', 'LBN', 'area');
    await expect(firstCard(page).first()).toHaveAttribute('d', /^M/);
    await pickSecond(page);
    await expect.poll(() => outlinesIn(files).length).toBeGreaterThan(2);
    await page.waitForTimeout(400); // past the double-tap guard on Next
    const before = outlinesIn(files);
    await page.getByRole('button', { name: 'Next pair →' }).click();
    await expect(page.locator('.pair-value')).toHaveCount(0);
    const { aId, bId } = await page.evaluate(() => JSON.parse(sessionStorage.getItem('geofusion-bigger-chain')!) as { aId: string; bId: string });
    expect(before).toEqual(expect.arrayContaining([aId, bId]));
    for (const shape of await page.locator('.pair-option').all()) await expect(shape.locator('.pair-shape').first()).toHaveAttribute('d', /^M/);
  });
});

// Each outline turned by a random amount (WM, 24 Dec 2026). That every place's fills its frame is in the unit tests
// (scripts/tests/silhouette.test.ts), which do the sums the stylesheet does: here, that the browser shows the same.
// (Hard to a player since 28 Dec 2026, and North-at-the-top is Normal; `rotated` and `upright` in what is saved.)
test.describe('Silhouette, Rotated', () => {
  const RUN = 'e2e-rotated';
  type Item = { unitId: string; guesses: string[]; done: boolean };
  const fresh = (unitIds: string[], guesses: string[] = []): Item[] => unitIds.map((unitId, i) => ({ unitId, guesses: i ? [] : guesses, done: false }));
  /** A round at its last outline, the four before it named at the first guess: 40 marks. */
  const atItsLast = (): Item[] => FIVE.map((unitId, i) => ({ unitId, guesses: i < 4 ? [unitId] : [], done: i < 4 }));
  /** Opens a round of these. With no level, it is one saved before there were two. */
  const open = (page: Page, items: Item[], level?: 'rotated'): Promise<void> =>
    openSaved(page, '/#/silhouette/world/resume', 'geofusion-silhouette-round', { runId: RUN, v: 1, scope: 'world', ...(level ? { level } : {}), index: items.findIndex((item) => !item.done), items });
  const saved = (page: Page): Promise<{ runId: string; level?: string; items: Item[] }> =>
    page.evaluate(() => JSON.parse(sessionStorage.getItem('geofusion-silhouette-round')!) as { runId: string; level?: string; items: Item[] });
  const intro = (page: Page) => page.getByRole('dialog', { name: /^Silhouette Name (countries|provinces) by outline$/ });
  const level = (page: Page, name: string) => intro(page).getByRole('button', { name, exact: true });
  const giveUp = async (page: Page): Promise<void> => {
    await page.getByRole('button', { name: 'Give up', exact: true }).click();
    await page.getByRole('button', { name: 'Give up?', exact: true }).click();
  };
  const seeResults = async (page: Page): Promise<void> => {
    await giveUp(page);
    await page.getByRole('button', { name: 'See results' }).click();
    await expect(page.locator('.answer-rows').getByRole('button')).toHaveCount(5);
  };
  /**
   * How a picture's parts lie on the screen: degrees clockwise, for each path (the mystery shape is the last), and the
   * box of the shape's own points in the picture's units. (A turned path's getBoundingClientRect isn't a tight box.)
   */
  const lying = (page: Page, picture = '.outline-preview.steady') =>
    page.locator(`${picture} svg > path`).evaluateAll((paths) => {
      const [turns, boxes] = [[] as number[], [] as { left: number; right: number; top: number; bottom: number }[]];
      for (const path of paths) {
        const { transform, transformOrigin } = getComputedStyle(path);
        const [x, y] = transformOrigin.split(' ').map(parseFloat);
        const matrix = new DOMMatrix().translate(x, y).multiply(new DOMMatrix(transform)).translate(-x, -y);
        const points = [...path.getAttribute('d')!.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => new DOMPoint(+m[1], +m[2]).matrixTransform(matrix));
        const [xs, ys] = [points.map((point) => point.x), points.map((point) => point.y)];
        const [least, most] = [(all: number[]) => all.reduce((a, b) => Math.min(a, b)), (all: number[]) => all.reduce((a, b) => Math.max(a, b))];
        turns.push(Math.round((Math.atan2(matrix.b, matrix.a) * 180) / Math.PI));
        boxes.push({ left: least(xs), right: most(xs), top: least(ys), bottom: most(ys) });
      }
      return { turns, box: boxes.at(-1)! };
    });
  /** How far the outline on screen is turned: every part of its picture alike. */
  const turnOf = async (page: Page, picture?: string): Promise<number> => {
    const { turns } = await lying(page, picture);
    expect(new Set(turns).size, `all parts turned alike: ${turns.join(', ')}`).toBe(1);
    return turns[0];
  };
  /** In the middle of the 280 × 220 picture, and up to its margin of 18 on two sides. */
  const expectToFill = ({ left, right, top, bottom }: { left: number; right: number; top: number; bottom: number }): void => {
    expect(Math.min(left, top)).toBeGreaterThan(17.5);
    expect(Math.min(left, top)).toBeLessThan(18.5);
    expect(Math.abs(left + right - 280)).toBeLessThan(1);
    expect(Math.abs(top + bottom - 220)).toBeLessThan(1);
  };

  test('chosen in the window, which deals five other outlines, each turned; the next game starts there, and 中国 keeps its own', async ({ page }) => {
    await page.goto('/#/silhouette/world');
    await expect(level(page, 'Normal')).toHaveAttribute('aria-pressed', 'true');
    await expect(outline(page).last()).toHaveAttribute('d', /^M/);
    expect(await turnOf(page)).toBe(0);
    const before = await saved(page);
    await level(page, 'Hard').click();
    await expect(level(page, 'Hard')).toHaveAttribute('aria-pressed', 'true');
    const after = await saved(page);
    // The outline behind the window has been seen the right way up.
    const seen = before.items.map((item) => item.unitId);
    expect(after.items.filter((item) => seen.includes(item.unitId))).toEqual([]);
    await expect(outline(page).last()).toHaveAttribute('d', /^M/);
    const turn = await turnOf(page);
    expect(Math.abs(turn)).toBeGreaterThanOrEqual(45);
    await intro(page).getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.round-title')).toContainText('Silhouette · Hard');
    expect((await saved(page)).runId, 'Play begins the round behind the window').toBe(after.runId);
    expect(await turnOf(page)).toBe(turn);

    await page.getByRole('button', { name: 'Leave this round' }).click();
    await page.getByRole('button', { name: 'Quit round' }).click();
    // Each map has its own (WM, 28 Dec 2026): 中国's is where a new player starts, and the World's is as it was left.
    await page.goto('/#/silhouette/china');
    await expect(level(page, 'Normal')).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/#/');
    await page.goto('/#/silhouette/world');
    await expect(level(page, 'Hard')).toHaveAttribute('aria-pressed', 'true');
  });

  test('an outline fills its frame as it lies, its neighbours and the copy by the search turn with it, and the answer turns them upright', async ({ page }) => {
    // Chile is long and thin: turned, it is drawn afresh to the frame's width.
    await open(page, fresh(['CHL', 'ISL', 'VNM', 'CUB', 'NZL']), 'rotated');
    await expect(outline(page)).toHaveAttribute('d', /^M/);
    const chile = await turnOf(page);
    expect(Math.abs(chile)).toBeGreaterThanOrEqual(45);
    expectToFill((await lying(page)).box);
    // The round opened again, as in another tab: it lies as it did.
    await page.goto('about:blank');
    await open(page, fresh(['CHL', 'ISL', 'VNM', 'CUB', 'NZL']), 'rotated');
    await expect(outline(page)).toHaveAttribute('d', /^M/);
    expect(await turnOf(page)).toBe(chile);

    await page.goto('about:blank');
    await open(page, fresh(['FRA', 'ISL', 'VNM', 'CUB', 'NZL'], ['ESP']), 'rotated');
    const picture = (words: string) => page.getByRole('img', { name: `Outline of the mystery country${words}, filled, with 1 unnamed neighbour in outline`, exact: true });
    await expect(picture(', rotated')).toBeVisible();
    const turn = await turnOf(page);
    expect(Math.abs(turn)).toBeGreaterThanOrEqual(45);
    expect(turn, 'each place has a turn of its own').not.toBe(chile);
    // Its arrow is as on a world map all the same, and the line under it says so.
    await expect(page.locator('.clue-slot.filled .arrow')).toHaveText('↗');
    await expect(page.locator('.clue-key')).toHaveText('Arrows point from your guess towards the mystery place, as on a world map, however the outline is rotated.');

    await page.locator('.name-picker-field').click();
    const search = await searchBox(page);
    await search.click();
    await raiseKeyboard(page, 336, 18);
    expect(await turnOf(page, '.pick-recap .outline-preview')).toBe(turn);
    expectToFill((await lying(page, '.pick-recap .outline-preview')).box);
    await search.fill('France');
    await page.keyboard.press('Enter');
    await lowerKeyboard(page);
    await page.getByRole('button', { name: 'Guess France', exact: true }).click();
    await expect(picture('')).toBeVisible();
    await expect.poll(() => turnOf(page)).toBe(0);
    // The next one is there as it lies from the first: it doesn't swing into place from upright.
    await page.getByRole('button', { name: 'Next outline →' }).click();
    await expect(outline(page)).toHaveAttribute('d', /^M/);
    const next = await turnOf(page);
    expect(Math.abs(next)).toBeGreaterThanOrEqual(45);
    await page.waitForTimeout(800); // longer than any turn takes
    expect(await turnOf(page)).toBe(next);
  });

  test('a best for each level, and the way from one to the other; a round saved before there were two is upright', async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.length === 0)
        localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: {}, bests: { 'marks:silhouette:world': 30 } }));
    });
    const bests = () => page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).bests as Record<string, number>);
    const eyebrow = page.locator('.quiz-card .eyebrow').first();
    await open(page, atItsLast(), 'rotated');
    await seeResults(page);
    await expect(eyebrow).toHaveText('Silhouette complete · Hard · World');
    await expect(page.locator('.quiz-card')).toContainText('Your best at this difficulty: 40');
    expect(await bests()).toEqual({ 'marks:silhouette:world': 30, 'marks:silhouette:world:rotated': 40 });
    await expect(page.locator('.quiz-card > .actions-row').getByRole('button')).toHaveText(['Play again', 'Change difficulty', /^Study /]);

    await page.getByRole('button', { name: 'Change difficulty' }).click();
    await expect(level(page, 'Hard')).toHaveAttribute('aria-pressed', 'true');
    await level(page, 'Normal').click();
    await intro(page).getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.round-title')).toContainText('Silhouette · Normal');
    await expect(outline(page).last()).toHaveAttribute('d', /^M/);
    expect(await turnOf(page)).toBe(0);

    await page.goto('about:blank');
    await open(page, atItsLast());
    await expect(outline(page).last()).toHaveAttribute('d', /^M/);
    expect(await turnOf(page)).toBe(0);
    await seeResults(page);
    await expect(eyebrow).toHaveText('Silhouette complete · Normal · World');
    expect(await bests()).toEqual({ 'marks:silhouette:world': 40, 'marks:silhouette:world:rotated': 40 });
  });
});
