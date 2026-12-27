// Learn's map (WM, 27 Dec 2026): a capital's name reads in dark mode, and Liechtenstein can be chosen by a fingertip.
//
// The name was written in the page's ink, which turns light in dark mode, over a light line on light land. And
// Liechtenstein is a few pixels wide with larger countries all round it: a tap that missed it opened Switzerland, and
// on the globe its circle lay under the land, so there was nothing to aim at either.
import { expect, Page, test } from './fixtures';

type Surface = 'globe' | 'flat';

/** Learn opens with every capital dotted, on the globe or the flat map. */
const openLearn = async (page: Page, surface: Surface): Promise<void> => {
  await page.addInitScript((flat) => {
    if (sessionStorage.getItem('seeded')) return;
    sessionStorage.setItem('seeded', '1');
    const settings = { muted: true, learnCapitals: true, surfaces: flat ? { learn: 'flat' } : {} };
    localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings }));
  }, surface === 'flat');
};

/** WCAG's contrast of two colours as the browser reports them (rgb or rgba). */
const contrast = (a: string, b: string): number => {
  const lum = (colour: string): number => {
    const [r, g, bl] = (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map((n) => Number(n) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

/** Bern to Vaduz, by their coordinates. No other capital is as near to either. */
const BERN_TO_VADUZ_KM = 159;

/**
 * Where the chosen place's capital is on screen, and the nearest other capital's, once they have stopped moving (the
 * globe flies to a chosen place): [chosen, nearest].
 */
const capitals = async (page: Page, surface: Surface): Promise<[{ x: number; y: number }, { x: number; y: number }]> => {
  const read = (): Promise<Array<{ x: number; y: number; chosen: boolean }>> =>
    page.evaluate((flat) => {
      // The globe takes a capital on its far side off the page: that one has no place on screen.
      const dots = [...document.querySelectorAll(flat ? '.capital-dot circle' : '.globe-capital')].filter((dot) => dot.getClientRects().length);
      return dots.map((dot) => {
        const box = dot.getBoundingClientRect();
        const chosen = Boolean(dot.closest('.chosen'));
        return { x: box.x + box.width / 2, y: box.y + box.height / 2, chosen };
      });
    }, surface === 'flat');
  let pair: [{ x: number; y: number }, { x: number; y: number }] | null = null;
  await expect(async () => {
    const before = await read();
    await page.waitForTimeout(700);
    const after = await read();
    const chosen = after.find((dot) => dot.chosen);
    expect(chosen, 'the chosen capital is on the map').toBeTruthy();
    const was = before.find((dot) => dot.chosen);
    expect(was && Math.hypot(was.x - chosen!.x, was.y - chosen!.y), 'and it has stopped moving').toBeLessThan(0.5);
    const others = after.filter((dot) => !dot.chosen).sort((p, q) => Math.hypot(p.x - chosen!.x, p.y - chosen!.y) - Math.hypot(q.x - chosen!.x, q.y - chosen!.y));
    expect(others.length, 'with the others').toBeGreaterThan(30);
    pair = [chosen!, others[0]];
  }).toPass({ timeout: 60_000 });
  return pair!;
};

/** A press on the map this many km from one point towards another, the two being BERN_TO_VADUZ_KM apart. */
const pressTowards = async (page: Page, surface: Surface, from: { x: number; y: number }, to: { x: number; y: number }, km: number): Promise<void> => {
  const share = km / BERN_TO_VADUZ_KM;
  const [x, y] = [from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share];
  if (surface === 'flat') {
    await page.touchscreen.tap(x, y);
    return;
  }
  // Held as long as a finger's tap: the globe finds what is under it once a frame, so an instant one is missed.
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
};

/** The flat map opens on a place from further out than the globe does: closer, so that a fingertip is no wider than there. */
const closeIn = async (page: Page, surface: Surface): Promise<void> => {
  if (surface !== 'flat') return;
  for (let i = 0; i < 3; i += 1) await page.getByRole('button', { name: 'Zoom in' }).click();
};

for (const surface of ['globe', 'flat'] as const) {
  test.describe(`learn, on the ${surface === 'globe' ? 'globe' : 'flat map'}`, () => {
    test.beforeEach(async ({ page }) => {
      test.setTimeout(180_000); // the 3D globe renders in software in headless Chromium
      await openLearn(page, surface);
    });

    test('in dark mode the chosen capital’s name is dark, on the light land and on the light line round it', async ({ page }) => {
      await page.emulateMedia({ colorScheme: 'dark' });
      await page.goto('/#/learn/world/AUT');
      const name = page.locator(surface === 'flat' ? '.capital-dot.chosen text' : '.globe-capital.chosen .globe-capital-name');
      await expect(name).toHaveText('Vienna', { timeout: 60_000 });
      const colours = await name.evaluate((el, flat) => {
        const probe = document.createElement('span');
        document.body.append(probe);
        const token = (value: string): string => {
          probe.style.color = `var(${value})`;
          return getComputedStyle(probe).color;
        };
        const style = getComputedStyle(el);
        const found = { ink: flat ? style.fill : style.color, land: token('--color-land'), rim: token('--color-pin-halo-light'), page: token('--color-ink') };
        probe.remove();
        return found;
      }, surface === 'flat');
      expect(contrast(colours.page, colours.land), 'this is dark mode: the page’s own ink is light, as the land is').toBeLessThan(2);
      expect(contrast(colours.ink, colours.land), `the name ${colours.ink} on the land ${colours.land}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(colours.ink, colours.rim), `the name ${colours.ink} on its rim ${colours.rim}`).toBeGreaterThanOrEqual(4.5);
    });

    test('a tap on Switzerland beside Liechtenstein chooses Liechtenstein; one well clear of its circle chooses Switzerland', async ({ page }) => {
      const heading = page.getByRole('heading', { level: 2 });
      await page.goto('/#/learn/world/CHE');
      await expect(heading).toHaveText(/^Switzerland/, { timeout: 60_000 });

      // 25 km from Vaduz towards Bern: across the Rhine, on Swiss land inside Liechtenstein's circle.
      await closeIn(page, surface);
      let [bern, vaduz] = await capitals(page, surface);
      await pressTowards(page, surface, vaduz, bern, 25);
      await expect(heading).toHaveText(/^Liechtenstein/);

      // 100 km towards Bern: the middle of Switzerland.
      await closeIn(page, surface);
      [vaduz, bern] = await capitals(page, surface);
      await pressTowards(page, surface, vaduz, bern, 100);
      await expect(heading).toHaveText(/^Switzerland/);

      // 55 km: outside the circle (40 km), within a fingertip of it at this zoom.
      await closeIn(page, surface);
      [bern, vaduz] = await capitals(page, surface);
      await pressTowards(page, surface, vaduz, bern, 55);
      await expect(heading).toHaveText(/^Liechtenstein/);
    });
  });
}
