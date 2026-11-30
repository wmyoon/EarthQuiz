import AxeBuilder from '@axe-core/playwright';
import { expect, Page, test } from '@playwright/test';

const SHOTS = 'docs/screenshots/phase1-4a';
const DIMENSIONS = /^(Outline|Location|Capital|Population|Area|Chinese Name)$/;

/** Fails on any WCAG 2.2 A/AA rule violation. */
const expectNoAxeViolations = async (page: Page, label: string): Promise<void> => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  const summary = results.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes[0]?.target.join(' ')}`);
  expect(summary, `axe violations on ${label}`).toEqual([]);
};

const questionHeading = (page: Page) => page.locator('.quiz-card h2').first();

/** Answers the current question by keyboard only (or a click on touch profiles for the map). */
const answerByKeyboard = async (page: Page): Promise<string> => {
  // The app ignores input for 350 ms after a question appears (so the second tap of a double tap
  // can't land on the new question). Act at human speed.
  await page.waitForTimeout(500);
  const dimension = (await questionHeading(page).innerText()).trim();
  if (dimension === 'Location') {
    await page.locator('.globe-canvas, .world-map').first().waitFor();
    const globe = page.locator('.globe-canvas');
    if (await globe.count()) {
      await globe.focus();
      await page.keyboard.press('Enter'); // drop a pin at the reticle
      await page.waitForTimeout(300);
      await page.keyboard.press('Enter'); // submit
    } else {
      const map = page.locator('.world-map').first();
      await map.focus();
      await page.keyboard.press('ArrowRight'); // the flat map places/moves the pin with arrow keys
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
    }
  } else if (dimension === 'Chinese Name') {
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
  } else {
    await page.keyboard.type(dimension === 'Population' || dimension === 'Area' ? '2m' : 'Paris');
    await page.keyboard.press('Enter');
  }
  await expect(page.locator('.feedback')).toBeVisible();
  return dimension;
};

const next = async (page: Page): Promise<void> => {
  await page.waitForTimeout(600); // the double-tap guard ignores Next within 450 ms of Submit
  await page.keyboard.press('Enter'); // focus is on Next after submitting
};

test.describe('home', () => {
  test('loads with no third-party requests, no axe violations, and two taps reach a question', async ({ page }, info) => {
    const foreign = new Set<string>();
    page.on('request', (request) => {
      const host = new URL(request.url()).host;
      if (host && host !== 'localhost:4173') foreign.add(host);
    });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Geofusion' })).toBeVisible();
    await expect(page.locator('.play-card')).toBeVisible();
    await page.waitForTimeout(1500);
    await expectNoAxeViolations(page, 'home');
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-home.png`, fullPage: true });

    await page.getByRole('button', { name: 'Play' }).click(); // tap 1
    await expect(questionHeading(page)).toHaveText(DIMENSIONS); // the first question is on screen: tap 2 is the guess
    expect([...foreign]).toEqual([]);
  });

  test('China home shows the Chinese label and its own play card', async ({ page }) => {
    await page.goto('/#/china');
    await expect(page.getByRole('button', { name: /China/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('heading', { name: '6 questions, one of each kind' })).toBeVisible();
    await expectNoAxeViolations(page, 'china home');
  });
});

test.describe('classic', () => {
  test('a full round by keyboard only, with axe checks and screenshots', async ({ page }, info) => {
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expectNoAxeViolations(page, 'classic question');
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      seen.push(await answerByKeyboard(page));
      if (seen.at(-1) === 'Location') {
        await page.waitForTimeout(1500); // let the reveal settle for the screenshot
        await page.screenshot({ path: `${SHOTS}/${info.project.name}-classic-location-reveal.png`, fullPage: true });
      }
      await next(page);
    }
    expect(new Set(seen).size).toBe(5);
    await expect(page.getByRole('heading', { name: /\/ 25,000/ })).toBeVisible();
    await expectNoAxeViolations(page, 'classic summary');
    await page.screenshot({ path: `${SHOTS}/${info.project.name}-classic-summary.png`, fullPage: true });
  });

  test('double taps on Submit and Next never skip a question', async ({ page }) => {
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    // Move to the first typed question so Submit can be double-clicked directly.
    for (let i = 0; i < 5 && (await questionHeading(page).innerText()).trim() === 'Location'; i += 1) {
      await answerByKeyboard(page);
      await next(page);
    }
    const before = await page.locator('.progress-pill').getAttribute('aria-label');
    const dimension = (await questionHeading(page).innerText()).trim();
    await page.locator('.quiz-card input').first().fill(dimension === 'Population' || dimension === 'Area' ? '2m' : 'Paris');
    await page.waitForTimeout(500); // past the 350 ms new-question guard, so the first click counts
    await page.getByRole('button', { name: 'Submit' }).dblclick();
    await expect(page.locator('.feedback')).toBeVisible();
    expect(await page.locator('.progress-pill').getAttribute('aria-label')).toBe(before);
    await page.waitForTimeout(600);
    await page.getByRole('button', { name: /Next|See results|Finish/ }).dblclick();
    const after = await page.locator('.progress-pill').getAttribute('aria-label');
    const index = (label: string | null) => Number(label?.match(/Question (\d+)/)?.[1]);
    expect(index(after)).toBe(index(before) + 1);
    await expect(page.locator('.feedback')).toHaveCount(0);
  });

  test('refresh mid-round offers resume at the same question', async ({ page }) => {
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    await next(page);
    const label = await page.locator('.progress-pill').getAttribute('aria-label');
    await page.reload();
    await page.getByRole('button', { name: /Resume round/ }).click();
    expect(await page.locator('.progress-pill').getAttribute('aria-label')).toBe(label);
    // Home offers the same round too.
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Pick up where you left off' })).toBeVisible();
  });
});

test.describe('fallback', () => {
  test('@fallback with WebGL off, the location question uses the flat map with the same flow', async ({ page }, info) => {
    test.skip(info.project.name !== 'no-webgl', 'runs on the no-WebGL profile');
    await page.goto('/');
    await expect(page.locator('.hero-globe-svg')).toBeVisible(); // static globe instead of the 3D one
    await page.goto('/#/classic/world/play');
    for (let i = 0; i < 5; i += 1) {
      await expect(questionHeading(page)).toHaveText(DIMENSIONS);
      if ((await questionHeading(page).innerText()).trim() === 'Location') {
        await expect(page.locator('.world-map').first()).toBeVisible();
        await expect(page.locator('.surface-note')).toContainText('can’t draw the 3D globe');
        await answerByKeyboard(page);
        await page.screenshot({ path: `${SHOTS}/no-webgl-classic-location.png`, fullPage: true });
        return;
      }
      await answerByKeyboard(page);
      await next(page);
    }
    throw new Error('no location question in the round');
  });
});
