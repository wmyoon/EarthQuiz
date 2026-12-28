// The Daily on Results (WM, 23 and 27 Dec 2026): its figures, the streak, and the calendar of every Daily. A day shows
// its score (a perfect one its time) and whether it counted for the streak; a past Daily played from it pays practice XP, leaves the streak
// alone, and leads back to its day. (Until 27 Dec 2026 the calendar was a page of its own, Daily History.)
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
/** The days with the streak's band behind them. */
const banded = (page: Page) =>
  page.locator('.past-days .past-day').evaluateAll((all) => all.filter((el) => parseFloat(getComputedStyle(el, '::after').height) > 20).map((el) => (el as HTMLElement).dataset.day));
const back = (page: Page) => page.locator('.site-home-arrow');

test('Results has the Daily’s part under the leagues, with its button in the row; 中国 has it too, with nothing finished', async ({ page }) => {
  await page.goto('/#/results/world');
  const part = page.locator('section.results-daily');
  await expect(part.getByRole('heading', { level: 2 })).toHaveText('World · Daily');
  await expect(part.locator('.daily-average')).toHaveText(/26\s*out of 50\s*Average score/);
  await expect(part.locator('.daily-figures dl')).toHaveText(/Best\s*40\s*Played\s*3/);
  await expect(part.locator('.medal-counts li')).toHaveText([/6 gold/, /3 silver/, /1 bronze/]);
  // The bar's stretches are each medal's share of the 15 answers, the empty end the five without one.
  const widths = await part.locator('.medal-bar i').evaluateAll((all) => all.map((el) => [el.className, el.getBoundingClientRect().width] as const));
  expect(widths.map(([name]) => name)).toEqual(['great', 'good', 'close', 'miss']);
  expect(widths[0][1] / widths[3][1]).toBeCloseTo(6 / 5, 1);
  // Daily History is gone: no button for it, and no part or button for the streak, which is in this part.
  await expect(page.getByRole('button', { name: 'Daily History' })).toHaveCount(0);
  await expect(page.locator('section[aria-labelledby="results-streak"]')).toHaveCount(0);
  // The row on the narrowest phone: no button is cut and it ends with the page's own edge.
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(page.locator('.jump-bar button')).toHaveText(['Leagues', 'Daily', 'Level', 'Skills', 'Stamps', 'History']);
  const row = await page.locator('.jump-bar span').evaluateAll((all) => ({ cut: all.filter((el) => el.scrollWidth > el.clientWidth).length, end: Math.round(all[all.length - 1].getBoundingClientRect().right) }));
  expect(row).toEqual({ cut: 0, end: 304 });
  // Nothing scrolls sideways there, and the seven days of a week fit the card.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  const week = await part.locator('.past-days').evaluate((list) => ({ list: list.getBoundingClientRect().right, last: list.children[6].getBoundingClientRect().right }));
  expect(week.last).toBeLessThanOrEqual(week.list + 0.5);
  // 中国 has none finished: the same part, saying what will show, with the streak (one for both maps) and every day to play.
  await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
  await expect(page.locator('.jump-bar button')).toHaveText(['Leagues', 'Daily', 'Level', 'Skills', 'Stamps', 'History']);
  await expect(part.getByRole('heading', { level: 2 })).toHaveText('China · Daily');
  await expect(part.locator('.daily-none')).toHaveText('Your average, your medals and your best day show here once you’ve finished a Daily.');
  await expect(part.locator('.daily-figures, .medal-bar, .medal-counts')).toHaveCount(0);
  await expect(part.locator('.streak-figures dd').first()).toHaveText(/2 days/);
  await expect(part.locator('.past-days button')).toHaveCount(24);
  await expect(part.locator('.past-days strong')).toHaveCount(0);
});

test('the streak and the calendar: a day shows its score and whether it counted; back to 1 November; a day whose answers are gone keeps its score', async ({ page }) => {
  await page.goto('/#/results/world');
  const part = page.locator('section.results-daily');
  // The streak's three figures, and whether today counts.
  await expect(part.locator('.streak-figures .results-stats > div')).toHaveText([/Streak\s*2 days\s*longest 2/, /Freezes\s*0 of 2/, /Next freeze\s*In 5 days/]);
  await expect(part.locator('.streak-today')).toHaveText('Play today’s Daily or a Review to keep it going.');
  const calendar = part.locator('.daily-calendar');
  await expect(calendar.getByRole('heading', { level: 3 })).toHaveText('December 2026');
  await expect(calendar.getByRole('button', { name: 'The month after' })).toBeDisabled();
  // Whole weeks from Monday: 30 November opens the first, and the days after today aren't drawn.
  await expect(page.locator('.past-days > li')).toHaveCount(28);
  await expect(page.locator('.past-days button')).toHaveCount(24);
  await expect(page.locator('.past-days button').first()).toHaveAccessibleName('30 November: play');
  await expect(day(page, '22 December: 40 out of 50. Counted for your streak. See answers')).toHaveText('2240');
  await expect(day(page, '21 December: 28 out of 50. Counted for your streak. See answers')).toBeVisible();
  await expect(day(page, '10 December: resume')).toBeVisible();
  await expect(day(page, '23 December, today: play')).toHaveClass(/today/);
  // The band behind the days that counted, and behind no other.
  expect(await banded(page)).toEqual(['2026-12-21', '2026-12-22']);
  // What the marks mean, the "?" about freezes, and how the days are used.
  await expect(calendar.locator('.calendar-key')).toHaveText(/counted for your streak\s*freeze\s*50 out of 50, with your time/);
  await expect(calendar.locator('.calendar-note')).toHaveText('Press a day you played to see its answers. Play any day you missed, for practice XP. It doesn’t count for your streak.');
  await calendar.getByRole('button', { name: 'How freezes work' }).click();
  await expect(page.getByRole('dialog', { name: 'Freezes' })).toContainText('Days end at 00:00 UTC.');
  await page.getByRole('dialog', { name: 'Freezes' }).getByRole('button', { name: 'Close' }).click();
  // The 1st of December 2026 is a Tuesday: under the second letter of the week.
  const under = await page.evaluate(() => {
    const middle = (el: Element) => Math.round(el.getBoundingClientRect().left + el.getBoundingClientRect().width / 2);
    return Math.abs(middle(document.querySelector('.past-days [data-day="2026-12-01"]')!) - middle(document.querySelectorAll('.past-week span')[1]));
  });
  expect(under).toBeLessThanOrEqual(1);
  await calendar.getByRole('button', { name: 'The month before' }).click();
  await expect(calendar.getByRole('heading', { level: 3 })).toHaveText('November 2026');
  await expect(calendar.getByRole('button', { name: 'The month before' })).toBeDisabled();
  // From the week of 1 November, the first Daily, to the week 30 November is in; the 5th is a score only.
  await expect(page.locator('.past-days button')).toHaveCount(35);
  await expect(page.locator('.past-days button').first()).toHaveAccessibleName('1 November: play');
  await expect(page.locator('.past-days li.past-day')).toHaveText(/5\s*10\s*5 November: 10 out of 50/);
  // Nothing scrolls sideways, and a day is big enough for a finger.
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  expect((await day(page, /^1 November/).boundingBox())!.height).toBeGreaterThanOrEqual(44);
});

test('a perfect day is a circle with its time in place of 50; the streak’s band is closed where it starts and ends, and a freeze joins two', async ({ page }) => {
  const PERFECT = [5000, 5000, 5000, 5000, 5000];
  /** A perfect Daily whose answers took this long in all; null for one from before times were kept. */
  const perfect = (date: string, seconds: number | null) => ({
    ...done(date, PERFECT),
    ...(seconds === null ? {} : { answers: KINDS.map((dimension) => ({ dimension, input: {}, hintUsed: false, seconds: seconds / 5 })) }),
  });
  await page.addInitScript(
    (dailies) => {
      const kept = JSON.parse(localStorage.getItem('geofusion-v3')!);
      if (kept.dailies['world:2026-12-14']) return;
      Object.assign(kept.dailies, dailies);
      // A freeze in hand on the 10th, spent on the 11th.
      const streakBase = { days: 3, lastDay: '2026-12-09', freezes: 1 };
      const streakDays = ['10', '12', '13', '14', '15', '21', '22'].map((d) => `2026-12-${d}`);
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...kept, streakBase, streakDays }));
    },
    {
      'world:2026-12-12': perfect('2026-12-12', 102),
      'world:2026-12-13': perfect('2026-12-13', 725),
      'world:2026-12-14': perfect('2026-12-14', null),
      'world:2026-12-15': perfect('2026-12-15', 3723),
      'world:2026-12-17': perfect('2026-12-17', 6300),
    },
  );
  await page.goto('/#/results/world');
  const circle = (name: RegExp) => day(page, name).locator('.past-perfect');
  await expect(circle(/^12 December: 50 out of 50, time 1:42\. Counted for your streak\. See answers$/)).toHaveText('1:42');
  await expect(circle(/^13 December: 50 out of 50, time 12:05\./)).toHaveText('12:05');
  // No time kept: the circle alone. Past an hour: minutes still; from 100 minutes the circle alone, and the time said.
  await expect(circle(/^14 December: 50 out of 50\. Counted/)).toHaveText('');
  await expect(circle(/^15 December: 50 out of 50, time 1:02:03\./)).toHaveText('62:03');
  await expect(circle(/^17 December: 50 out of 50, time 1:45:00\. See answers$/)).toHaveText('');
  await expect(page.locator('.past-perfect')).toHaveCount(5);
  await expect(page.locator('.past-days')).not.toContainText('50');
  // Each time fits its circle, and each circle its day, on the narrowest phone too.
  const fits = () =>
    page.locator('.past-perfect').evaluateAll((all) =>
      all.filter((el) => {
        const [disc, cell] = [el.getBoundingClientRect(), el.closest('li')!.getBoundingClientRect()];
        return el.scrollWidth > el.clientWidth || Math.abs(disc.width - disc.height) > 0.5 || disc.left < cell.left - 0.5 || disc.right > cell.right + 0.5;
      }).length,
    );
  expect(await fits()).toBe(0);
  // The band: round where it starts and where it ends, open at a week's edge where the streak runs on (the 13th, a
  // Sunday, into the 14th).
  expect(await banded(page)).toEqual(['10', '12', '13', '14', '15', '21', '22'].map((d) => `2026-12-${d}`));
  const ends = await page.locator('.past-day.counted').evaluateAll((all) =>
    all.map((el) => {
      const band = getComputedStyle(el, '::after');
      return `${(el as HTMLElement).dataset.day!.slice(8)}${band.borderTopLeftRadius === '0px' ? '' : ' starts'}${band.borderTopRightRadius === '0px' ? '' : ' ends'}`;
    }),
  );
  expect(ends).toEqual(['10 starts ends', '12 starts', '13', '14', '15 ends', '21 starts', '22 ends']);
  // The freeze: its snowflake, and a thin line between the two bands.
  const froze = day(page, '11 December: play. Covered by a freeze');
  await expect(froze.locator('.past-freeze')).toBeVisible();
  expect(await froze.evaluate((el) => getComputedStyle(el, '::after').height)).toBe('2px');
  await page.setViewportSize({ width: 320, height: 568 });
  expect(await fits()).toBe(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBe(0);
  // Its answers open from it, as from any other day.
  await day(page, /^12 December/).press('Enter');
  await expect(page.locator('main.round-summary')).toBeVisible();
  // Come back to by keyboard, the ring round it is whole: it stands over the next day's band.
  await back(page).press('Enter');
  await expect(day(page, /^12 December/)).toBeFocused();
  const over = await day(page, /^12 December/).evaluate((el) => Number(getComputedStyle(el).zIndex) > (Number(getComputedStyle(document.querySelector('[data-day="2026-12-13"]')!).zIndex) || 0));
  expect(over).toBe(true);
});

test('a day missed asks first, over the calendar; played, it pays practice XP and no streak, and ← leads back to its day on Results', async ({ page }) => {
  await page.goto('/#/results/world');
  await day(page, '10 December: resume').click();
  const ask = page.getByRole('dialog');
  await expect(ask).toContainText('A past Daily you started (question 5 of 5). It doesn’t count for your streak.');
  await ask.getByRole('button', { name: 'Not now' }).click();
  await expect(ask).toHaveCount(0);
  await expect(page).toHaveURL(/#\/results\/world$/);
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

  await expect(back(page)).toHaveAttribute('aria-label', 'Back to Results');
  await back(page).click();
  await expect(page).toHaveURL(/#\/results\/world$/);
  // Its day has the focus, whole in view over the bar at the foot, and the Daily's button is the row's current one.
  await expect(day(page, /^10 December: \d+ out of 50\. See answers/)).toBeFocused();
  await expect(day(page, /^10 December/)).toBeInViewport({ ratio: 1 });
  const clear = await day(page, /^10 December/).evaluate((el) => document.querySelector('.tab-bar')!.getBoundingClientRect().top - el.getBoundingClientRect().bottom);
  expect(clear).toBeGreaterThanOrEqual(0);
  await expect(page.locator('.jump-bar button[aria-current]')).toHaveText('Daily');
  // Played late, it doesn't count: no band behind it, and the streak is as it was.
  await expect(day(page, /^10 December/)).not.toHaveClass(/counted/);
  await expect(page.locator('.streak-figures dd').first()).toHaveText(/2 days/);
  await expect(page.locator('.daily-figures dl')).toHaveText(/Played\s*4/);
});

test('a day in another month is come back to there, and a round left part-way leads back too; today’s Daily from Games still leads to Games', async ({ page }) => {
  await page.goto('/#/results/world');
  await page.getByRole('button', { name: 'The month before' }).click();
  await day(page, '12 November: play').click();
  await expect(page.getByRole('dialog').getByRole('heading')).toHaveText('Daily preview 12 Nov');
  await page.getByRole('dialog').getByRole('button', { name: 'Play this past Daily' }).click();
  await expect(page.locator('.quiz-card h2').first()).toBeVisible();
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Leave this round' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Save and leave' }).click();
  await expect(page).toHaveURL(/#\/results\/world$/);
  await expect(page.locator('.past-month h3')).toHaveText('November 2026');
  await expect(day(page, '12 November: resume')).toBeFocused();
  await expect(day(page, '12 November: resume')).toBeInViewport({ ratio: 1 });
  // A finished day opens its answers.
  await page.getByRole('button', { name: 'The month after' }).click();
  await day(page, /^21 December/).click();
  await expect(page.locator('main.round-summary')).toBeVisible();
  await back(page).click();
  await expect(day(page, /^21 December/)).toBeFocused();
  // Results opened again from its tab is at its top, on this month: the day is come back to once.
  await page.getByRole('button', { name: 'The month before' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Games' }).click();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Results' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Results' })).toBeFocused();
  await expect(page.locator('.past-month h3')).toHaveText('December 2026');
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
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

test('an old link to Daily History opens Results at the Daily, and one to the streak opens there too', async ({ page }) => {
  await page.goto('/#/daily-history/world');
  await expect(page).toHaveURL(/#\/results\/world\/daily$/);
  await expect(page).toHaveTitle('Results: World · EarthQuiz');
  await expect(page.getByRole('heading', { level: 2, name: 'World · Daily' })).toBeFocused();
  await expect(page.locator('.jump-bar button[aria-current]')).toHaveText('Daily');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Results' })).toHaveAttribute('aria-current', 'page');
  // The part is at the top of the page, under the row of buttons.
  const gap = await page.evaluate(() => document.querySelector('section.results-daily')!.getBoundingClientRect().top - document.querySelector('.jump-bar')!.getBoundingClientRect().bottom);
  expect(gap).toBeGreaterThanOrEqual(0);
  expect(gap).toBeLessThan(24);
  await page.goto('/#/daily-history/china');
  await expect(page).toHaveURL(/#\/results\/china\/daily$/);
  await expect(page.getByRole('heading', { level: 2, name: 'China · Daily' })).toBeFocused();
  // The streak, once a part of its own: the Daily's part, with the streak's heading the one focused.
  await page.goto('/#/results/world/streak');
  await expect(page.getByRole('heading', { level: 3, name: 'Streak' })).toBeFocused();
  await expect(page.locator('.jump-bar button[aria-current]')).toHaveText('Daily');
  await expect(page.locator('.streak-figures')).toBeInViewport({ ratio: 1 });
});

test('at 00:00 UTC the calendar gains the new day, and yesterday is no longer today', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-12-23T23:59:50Z') });
  await page.goto('/#/results/world');
  await expect(day(page, '23 December, today: play')).toBeVisible();
  await expect(page.locator('.past-days button')).toHaveCount(24);
  await page.clock.fastForward(15_000);
  await expect(day(page, '24 December, today: play')).toHaveClass(/today/);
  await expect(day(page, '23 December: play')).not.toHaveClass(/today/);
  await expect(page.locator('.past-days button')).toHaveCount(25);
});
