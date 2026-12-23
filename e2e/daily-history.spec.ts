// The Daily on Results, and Daily History (WM, 23 Dec 2026): the figures, the month's calendar, and a past Daily played
// from it, which pays practice XP, leaves the streak alone, and leads back to the calendar.
import { beginAnswer } from './begin';
import { expect, Page, test } from './fixtures';

const NOW = new Date('2026-12-23T12:00:00Z');
const KINDS = ['outline', 'capital', 'population', 'area', 'location'];
const PLACES = ['CHE', 'THA', 'SVK', 'SRB', 'MAR'];
const answer = (dimension: string, score: number) => ({
  dimension, rawScore: score, finalScore: score, hintUsed: false, isCorrect: score === 5000, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'Close',
});
const done = (day: string, scores: number[], kept = true) => ({
  scope: 'world', day, number: Math.round((Date.parse(day) - Date.parse('2026-12-01')) / 86_400_000) + 1, dimensions: KINDS, unitIds: PLACES, scores, max: 25_000, completedAt: `${day}T10:00:00.000Z`,
  ...(kept ? { results: scores.map((s, i) => answer(KINDS[i], s)) } : {}),
});

/** Three Dailies done (one whose answers are no longer kept), one begun and left at its last question, a streak of two. */
const seed = (page: Page) =>
  page.addInitScript(
    (store) => {
      if (localStorage.getItem('seeded')) return;
      localStorage.setItem('seeded', '1');
      localStorage.setItem('geofusion-v3', JSON.stringify(store));
    },
    {
      version: 3, savedAt: NOW.toISOString(), scopes: { world: {}, china: {} }, xp: 3400, xpCurve: 2, settings: { dailyHelp: 'seen' },
      dailies: {
        'world:2026-11-05': done('2026-11-05', [5000, 0, 0, 0, 0], false), // 10
        'world:2026-12-21': done('2026-12-21', [5000, 5000, 2500, 1500, 0]), // 28
        'world:2026-12-22': done('2026-12-22', [5000, 5000, 5000, 2500, 2500]), // 40
      },
      dailyProgress: {
        'world:2026-12-10': {
          scope: 'world', mode: 'daily', day: '2026-12-10', startedDay: '2026-12-22', isRetry: false, index: 4,
          questions: ['outline', 'population', 'area', 'location', 'capital'].map((dimension, i) => ({ dimension, unitId: PLACES[i] })),
          results: ['outline', 'population', 'area', 'location'].map((dimension) => answer(dimension, 5000)),
        },
      },
      streakBase: { days: 0, lastDay: null, freezes: 0 }, streakDays: ['2026-12-21', '2026-12-22'], streak: { days: 2, lastDay: '2026-12-22', freezes: 0 },
    },
  );

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(NOW);
  await seed(page);
});

const day = (page: Page, name: RegExp | string) => page.locator('.past-days').getByRole('button', { name });
const back = (page: Page) => page.locator('.site-home-arrow');

test('Results has the Daily’s part under the leagues, with a button in the row, and it opens Daily History', async ({ page }) => {
  await page.goto('/#/results/world');
  const part = page.locator('section.results-daily');
  await expect(part.getByRole('heading')).toHaveText('World · Daily');
  await expect(part.locator('.daily-average')).toHaveText(/26\s*out of 50\s*Average score/);
  await expect(part.locator('.daily-figures dl')).toHaveText(/Best\s*40\s*Played\s*3/);
  await expect(part.locator('.medal-counts li')).toHaveText([/6 gold/, /3 silver/, /1 bronze/]);
  // The bar's stretches are each medal's share of the 15 answers, the empty end the five without one.
  const widths = await part.locator('.medal-bar i').evaluateAll((all) => all.map((el) => [el.className, el.getBoundingClientRect().width] as const));
  expect(widths.map(([name]) => name)).toEqual(['great', 'good', 'close', 'miss']);
  expect(widths[0][1] / widths[3][1]).toBeCloseTo(6 / 5, 1);
  // Its button in the row, on the narrowest phone too: none is cut and the row ends with the page's own edge.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator('.jump-bar button')).toHaveText(['Leagues', 'Daily', 'Level', 'Streak', 'Skills', 'History']);
  const row = await page.locator('.jump-bar span').evaluateAll((all) => ({ cut: all.filter((el) => el.scrollWidth > el.clientWidth).length, end: Math.round(all[all.length - 1].getBoundingClientRect().right) }));
  expect(row).toEqual({ cut: 0, end: 304 });
  await part.getByRole('button', { name: 'Daily History' }).click();
  await expect(page).toHaveURL(/#\/daily-history\/world$/);
  await expect(page).toHaveTitle('Daily History: World · EarthQuiz');
  // Its title is the way back, whole on this phone, and Results' tab is the one you are on.
  const title = page.getByRole('button', { name: 'Daily History, back to Results' });
  // With room to spare: letters are a pixel or two wider on some machines (it was cut on GitHub's at 375, and not here).
  for (const width of [320, 359, 360, 374, 375, 389, 390, 402]) {
    await page.setViewportSize({ width, height: 640 });
    const spare = await title.evaluate((el) => {
      const words = document.createRange();
      words.selectNodeContents(el);
      return el.getBoundingClientRect().right - words.getBoundingClientRect().right;
    });
    expect(spare, `room after the title at ${width}`).toBeGreaterThanOrEqual(6);
  }
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Results' })).toHaveAttribute('aria-current', 'page');
  await title.click();
  await expect(page).toHaveURL(/#\/results\/world$/);
  // 中国 has none finished: no part and no button for it.
  await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
  await expect(page.locator('.jump-bar button')).toHaveText(['Leagues', 'Level', 'Streak', 'Skills', 'History']);
  await expect(page.locator('section.results-daily')).toHaveCount(0);
});

test('Daily History: the figures, and a calendar back to 1 November; a day whose answers are gone keeps its score', async ({ page }) => {
  await page.goto('/#/daily-history/world');
  await expect(page.locator('.history-average')).toHaveText(/26\s*out of 50\s*Average score/);
  await expect(page.locator('.history-figures > div')).toHaveText([/Best\s*40\s*Daily #22/, /Day streak\s*2\s*longest 2/, /Played\s*3\s*since 5 Nov/]);
  await expect(page.locator('.history-kinds li')).toHaveText([/Outline\s*10\.0/, /Capital\s*6\.7/, /Population\s*5\.0/, /Area\s*2\.7/, /Location\s*1\.7/]);
  await expect(page.locator('.history-tens strong')).toHaveText(['0', '1', '1', '0', '1', '0']);
  const past = page.locator('.past-dailies');
  await expect(past.getByRole('heading', { level: 3 })).toHaveText('December 2026');
  await expect(past.getByRole('button', { name: 'The month after' })).toBeDisabled();
  await expect(page.locator('.past-days button')).toHaveCount(23); // the 1st to today
  await expect(day(page, '22 December: 40 out of 50. See answers')).toHaveText(/40/);
  await expect(day(page, '10 December: resume')).toBeVisible();
  // The 1st of December 2026 is a Tuesday: under the second letter of the week.
  const under = await page.evaluate(() => {
    const middle = (el: Element) => Math.round(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2);
    return Math.abs(middle(document.querySelector('.past-days > li')!) - middle(document.querySelectorAll('.past-week span')[1]));
  });
  expect(under).toBeLessThanOrEqual(1);
  await past.getByRole('button', { name: 'The month before' }).click();
  await expect(past.getByRole('heading', { level: 3 })).toHaveText('November 2026');
  await expect(past.getByRole('button', { name: 'The month before' })).toBeDisabled();
  await expect(page.locator('.past-days button')).toHaveCount(29); // the 5th is a score only
  await expect(page.locator('.past-days .past-day.done')).toHaveText(/5 November: 10 out of 50/);
  // Nothing scrolls sideways, and a day is big enough for a finger.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  expect((await day(page, /^1 November/).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('a day missed asks first, over the calendar; played, it pays practice XP and no streak, and ← leads back to its month', async ({ page }) => {
  await page.goto('/#/daily-history/world');
  await day(page, '10 December: resume').click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('A past Daily you started (question 5 of 5). It doesn’t count for your streak.');
  await ask.getByRole('button', { name: 'Not now' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page).toHaveURL(/#\/daily-history\/world$/);
  await expect(day(page, '10 December: resume')).toBeFocused();

  // Resumed at its last question, and finished.
  await day(page, '10 December: resume').click();
  await ask.getByRole('button', { name: 'Resume' }).click();
  await expect(page.locator('.quiz-card h2').first()).toHaveText('Capital');
  await page.waitForTimeout(500);
  await beginAnswer(page);
  await page.getByRole('button', { name: 'Submit', exact: true }).click();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'See results' }).click();
  await expect(page.locator('main.round-summary')).toBeVisible();
  await expect(page.locator('.xp-from')).toContainText(/16 for 4 gold answers|20 for 5 gold answers/);
  await expect(page.locator('.share-text')).toContainText('#10');
  await expect(page.locator('.share-text')).not.toContainText('🔥');
  await expect(page.getByRole('button', { name: /^Post/ })).toHaveCount(0);

  await expect(back(page)).toHaveAttribute('aria-label', 'Back to Daily History');
  await back(page).click();
  await expect(page).toHaveURL(/#\/daily-history\/world$/);
  await expect(day(page, /^10 December: \d+ out of 50/)).toBeFocused();
  await expect(day(page, /^10 December/)).toBeInViewport({ ratio: 1 });
  await expect(page.locator('.history-figures > div').nth(1)).toHaveText(/Day streak\s*2/);
  await expect(page.locator('.history-figures > div').nth(2)).toHaveText(/Played\s*4/);
});

test('a day in another month is come back to there, and a round left part-way leads back too; today’s Daily from Games still leads to Games', async ({ page }) => {
  await page.goto('/#/daily-history/world');
  await page.getByRole('button', { name: 'The month before' }).click();
  await day(page, '12 November: play').click();
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText('Daily preview 12 Nov');
  await page.getByRole('dialog').getByRole('button', { name: 'Play this past Daily' }).click();
  await expect(page.locator('.quiz-card h2').first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Leave this round' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save and leave' }).click();
  await expect(page).toHaveURL(/#\/daily-history\/world$/);
  await expect(page.locator('.past-month h3')).toHaveText('November 2026');
  await expect(day(page, '12 November: resume')).toBeFocused();
  // A finished day opens its answers.
  await page.getByRole('button', { name: 'The month after' }).click();
  await day(page, /^21 December/).click();
  await expect(page.locator('main.round-summary')).toBeVisible();
  await back(page).click();
  await expect(day(page, /^21 December/)).toBeFocused();
  // From Games, a Daily's arrow is Games' as in every game.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Games' }).click();
  await page.locator('.daily-card').click();
  await expect(page.locator('.quiz-card h2').first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Leave this round' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save and leave' }).click();
  await expect(page).toHaveURL(/#\/$/);
});

test('a past Daily’s link ending in /play shows its window first', async ({ page }) => {
  await page.goto('/#/daily/world/2026-12-02/play');
  await expect(page.getByRole('dialog')).toContainText('It doesn’t count for your streak.');
  await expect(page).toHaveURL(/#\/daily\/world\/2026-12-02$/);
  await page.getByRole('dialog').getByRole('button', { name: 'Play this past Daily' }).click();
  await expect(page.locator('.quiz-card h2').first()).toBeVisible();
});

test('with no Daily finished, Daily History says what will show there, and every past day can be played', async ({ page }) => {
  await page.goto('/#/daily-history/china');
  await expect(page.locator('.history-empty')).toHaveText('Your average, your medals and your best day show here once you’ve finished a Daily.');
  await expect(page.locator('.history-head, .history-figures, .history-kinds, .history-tens')).toHaveCount(0);
  await expect(page.locator('.past-days button')).toHaveCount(23);
});
