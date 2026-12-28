// Visual-consistency screenshots: every game but Capital Flight at its intro, question, answer and summary, for a
// side-by-side review. Not a check: runs only with SHOTS=1.
//   SHOTS=1 SHOT_DIR=docs/screenshots/consistency npx playwright test e2e/consistency.spec.ts --project=phone-webkit
import { expect, Page, test } from './fixtures';
import { turnDial } from './dial';
import { searchBox } from './pickerSearch';

const DIR = process.env.SHOT_DIR ?? 'docs/screenshots/consistency';

test.skip(!process.env.SHOTS, 'screenshots only on request (SHOTS=1)');

const shot = async (page: Page, game: string, step: string): Promise<void> => {
  await page.mouse.move(0, 0); // no hover state left over from the last click
  await page.waitForTimeout(900); // let the globe and transitions settle
  // Lazy tile pictures: wait until every image has loaded, so a missing tile is a real fault.
  await page.evaluate(() => Promise.all([...document.images].map((img) => (img.complete ? null : img.decode().catch(() => null)))));
  // The script drives the keyboard, which turns on focus rings a phone user never sees after a tap.
  const focused = await page.evaluateHandle(() => document.activeElement);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.screenshot({ path: `${DIR}/${game}-${step}.png` });
  await page.evaluate((el) => (el as HTMLElement | null)?.focus({ preventScroll: true }), focused);
};

const heading = (page: Page) => page.locator('.quiz-card h2').first();

/** Answers the current Free Practice/Daily/Review/Pinpoint question (wrong, more often than not). */
const answer = async (page: Page): Promise<void> => {
  await page.waitForTimeout(500);
  const dimension = (await heading(page).innerText()).trim();
  if (dimension === 'Location') {
    const globe = page.locator('.globe-canvas');
    await page.locator('.globe-canvas, .world-map').first().waitFor();
    if (await globe.count()) {
      await globe.focus();
      await page.keyboard.press('Enter'); // the answer, once the pin lands
    } else {
      await page.locator('.world-map').first().focus();
      await page.keyboard.press('ArrowRight');
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
    }
  } else if (dimension === 'Chinese name') {
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
  } else if (dimension === 'Outline' || dimension === 'Capital') {
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('searchbox').fill('a');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('Enter');
  } else {
    await turnDial(page); // an estimate: the dial, one stop up from where it stands
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.feedback')).toBeVisible();
};

const next = async (page: Page): Promise<void> => {
  await page.waitForTimeout(600);
  await page.keyboard.press('Enter');
};

/** Five questions; the first question and its answer are photographed. */
const playFive = async (page: Page, game: string): Promise<void> => {
  for (let i = 0; i < 5; i += 1) {
    if (i === 0) await shot(page, game, '2-question');
    await answer(page);
    if (i === 0) await shot(page, game, '3-answer');
    await next(page);
  }
};

test.describe.configure({ mode: 'serial' });

test('home', async ({ page }) => {
  await page.goto('/#/');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await shot(page, '0-home', 'world');
  await page.goto('/#/china');
  await expect(page.getByRole('navigation', { name: 'Games' })).toBeVisible();
  await shot(page, '0-home', 'china');
});

test('classic', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/#/classic/world');
  await page.waitForTimeout(500);
  await shot(page, '1-classic', '1-intro');
  await page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(heading(page)).toBeVisible();
  await playFive(page, '1-classic');
  await expect(page.getByRole('heading', { name: /out of 50/ })).toBeVisible();
  await shot(page, '1-classic', '4-summary');
});

test('daily', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/#/daily/world');
  await page.waitForTimeout(500);
  await shot(page, '2-daily', '1-intro');
  await page.goto('/#/daily/world/play');
  await expect(heading(page)).toBeVisible();
  await playFive(page, '2-daily');
  await expect(page.getByRole('heading', { name: /out of 50/ })).toBeVisible();
  await shot(page, '2-daily', '4-summary');
});

test('pinpoint', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/#/pinpoint/world/easy/all');
  await expect(page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await shot(page, '3-pinpoint', '1-intro');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await playFive(page, '3-pinpoint');
  await expect(page.getByRole('heading', { name: /out of 50/ })).toBeVisible();
  await shot(page, '3-pinpoint', '4-summary');
});

test('name it', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/#/choice/world/all');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await shot(page, '4-nameit', '1-intro');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  for (let i = 0; i < 10; i += 1) {
    await expect(page.locator('.choice-option')).toHaveCount(4);
    if (i === 0) await shot(page, '4-nameit', '2-question');
    await page.waitForTimeout(400);
    await page.keyboard.press(String((i % 4) + 1));
    await expect(page.locator('.spot-answer')).toBeVisible();
    if (i === 0) await shot(page, '4-nameit', '3-answer');
    await page.waitForTimeout(400); // past the double-tap guard on Next
    await page.keyboard.press('Enter');
  }
  await expect(page.getByRole('heading', { name: /out of 100\. \d+ of 10 correct$/ })).toBeVisible();
  await shot(page, '4-nameit', '4-summary');
});

test('size off', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/#/bigger/world');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await shot(page, '5-sizeoff', '1-intro');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.pair-option')).toHaveCount(2);
  await shot(page, '5-sizeoff', '2-question');
  for (let i = 0; i < 60; i += 1) {
    await page.waitForTimeout(450);
    await page.keyboard.press('1');
    await expect(page.locator('.pair-value')).toHaveCount(2);
    if (i === 0) await shot(page, '5-sizeoff', '3-answer');
    const over = (await page.locator('.pair-window.miss').count()) > 0;
    await page.waitForTimeout(400); // past the double-tap guard on Next
    await page.keyboard.press('Enter');
    if (over) break;
  }
  await expect(page.getByRole('heading', { name: /^Round complete: \d+ in a row/ })).toBeVisible();
  await shot(page, '5-sizeoff', '4-summary');
});

const pickPlace = async (page: Page, name: string): Promise<void> => {
  await page.locator('.name-picker-field').first().click();
  const sheet = page.getByRole('dialog');
  await (await searchBox(page)).fill(name);
  await sheet.locator('.name-picker-option').filter({ hasText: new RegExp(`^${name}`) }).first().click();
  await expect(sheet).toHaveCount(0);
  await page.keyboard.press('Enter');
};

test('silhouette', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/#/silhouette/world');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeVisible();
  await shot(page, '6-silhouette', '1-intro');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.name-picker-field')).toBeVisible();
  await shot(page, '6-silhouette', '2-question');
  for (const name of ['Brazil', 'Japan']) {
    if ((await page.locator('.guess-form').count()) === 0) break;
    await page.waitForTimeout(400);
    await pickPlace(page, name);
  }
  await shot(page, '6-silhouette', '2b-guesses');
  for (let i = 0; i < 5; i += 1) {
    if (await page.locator('.guess-form').count()) {
      await page.getByRole('button', { name: 'Give up', exact: true }).click();
      await page.getByRole('button', { name: 'Give up?', exact: true }).click(); // it asks once more
    }
    await expect(page.locator('.feedback')).toBeVisible();
    if (i === 0) await shot(page, '6-silhouette', '3-answer');
    if (i === 4) {
      await page.getByRole('button', { name: 'See results' }).click();
      break;
    }
    const nextOutline = page.getByRole('button', { name: 'Next outline →' });
    if (await nextOutline.count()) await nextOutline.click();
  }
  await expect(page.getByRole('heading', { name: /out of 50\. \d of 5 solved$/ })).toBeVisible();
  await shot(page, '6-silhouette', '4-summary');
});

test('characters', async ({ page }) => {
  test.setTimeout(180_000);
  await page.goto('/#/characters');
  await page.waitForTimeout(500);
  await shot(page, '7-characters', '1-intro');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(page.locator('.characters-name')).toBeVisible();
  await shot(page, '7-characters', '2-question');
  const map = page.locator('.world-map').first();
  for (let q = 0; q < 10; q += 1) {
    const box = (await map.boundingBox())!;
    for (let t = 0; t < 2; t += 1) {
      await page.waitForTimeout(300);
      await page.mouse.click(box.x + 6, box.y + box.height - 6);
    }
    await expect(page.locator('.characters-feedback')).toContainText('This is');
    if (q === 0) await shot(page, '7-characters', '3-answer');
    await page.waitForTimeout(400); // past the double-tap guard on Next
    await page.getByRole('button', { name: q < 9 ? 'Next' : 'See results' }).click();
  }
  await expect(page.getByText('Characters complete')).toBeVisible();
  await shot(page, '7-characters', '4-summary');
});

test('review', async ({ page }) => {
  test.setTimeout(240_000);
  await page.clock.install({ time: new Date('2026-12-01T09:00:00Z') });
  await page.goto('/#/review/world');
  await page.waitForTimeout(500);
  await shot(page, '8-review', '0-empty');
  await page.goto('/#/classic/world/play');
  await expect(heading(page)).toBeVisible();
  for (let i = 0; i < 5; i += 1) {
    await answer(page);
    await next(page);
  }
  await page.clock.setSystemTime(new Date('2026-12-03T09:00:00Z'));
  await page.goto('/#/review/world');
  await page.waitForTimeout(500);
  await shot(page, '8-review', '1-intro');
  await page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true }).click();
  await expect(heading(page)).toBeVisible();
  const total = Number((await page.locator('.progress-pill').getAttribute('aria-label'))?.match(/of (\d+)/)?.[1]);
  for (let i = 0; i < total; i += 1) {
    if (i === 0) await shot(page, '8-review', '2-question');
    await answer(page);
    if (i === 0) await shot(page, '8-review', '3-answer');
    await next(page);
  }
  await expect(page.locator('.quiz-card .eyebrow').first()).toContainText('Review');
  await shot(page, '8-review', '4-summary');
});

test('help in a round', async ({ page }) => {
  await page.goto('/#/classic/world/play');
  await expect(heading(page)).toBeVisible();
  await page.getByRole('button', { name: 'How to play' }).click();
  await shot(page, '1-classic', '2b-help');
});

test('a tile with a round under way', async ({ page }) => {
  await page.goto('/#/choice/world/all/play');
  await expect(page.locator('.choice-option')).toHaveCount(4);
  await shot(page, '4-nameit', '2c-help-button');
  await page.locator('.round-bar .home-link').click();
  await shot(page, '4-nameit', '2d-leave');
  await page.getByRole('button', { name: 'Save and leave' }).click();
  await expect(page.locator('.mode-tile-paused')).toHaveCount(1);
  await shot(page, '0-home', 'paused');
});
