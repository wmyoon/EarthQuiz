// A question seen and left unanswered is replaced when the player comes back (WM, 20 Dec 2026): after a reload or
// Save and leave, or after the page was hidden for three seconds or more. So leaving can't be used to look it up.
// Answered ones stay, and the Daily is left alone. What replaces it is in scripts/tests/redeal.test.ts.
import { expect, Page, test } from './fixtures';
import { searchBox } from './pickerSearch';
import { quickPickTimed } from './saved';

const NEW_QUESTION = 'You were away, so here’s a new question.';

/** The page put out of sight for this long, as by another app or a locked screen, and brought back. */
const hide = (page: Page, ms: number): Promise<void> =>
  page.evaluate((gone) => {
    const now = Date.now;
    const set = (state: string): void => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
      document.dispatchEvent(new Event('visibilitychange'));
    };
    set('hidden');
    Date.now = () => now() + gone;
    set('visible');
    Date.now = now;
  }, ms);

const stored = <T,>(page: Page, key: string): Promise<T> => page.evaluate((k) => JSON.parse(sessionStorage.getItem(k) ?? 'null'), key) as Promise<T>;

type Round = { questions: { unitId: string; dimension: string }[]; index: number; results: unknown[]; dropped?: string[] };
const round = (page: Page): Promise<Round> => stored(page, 'geo-fusion-round-in-progress');

/** A Review round needs cards that have come due: twelve capitals for a round of ten, so there are two to spare. */
const dueCards = async (page: Page): Promise<void> => {
  await page.goto('/about');
  await page.evaluate(() => {
    const card = (day: number) => ({ due: `2026-01-0${day}T00:00:00.000Z`, stability: 1, difficulty: 5, scheduled_days: 1, reps: 1, lapses: 0, learning_steps: 0, state: 2 });
    const srs = Object.fromEntries(['FRA', 'DEU', 'PER', 'MNG', 'CHL', 'NZL', 'KEN', 'BRA', 'IND', 'EGY', 'CAN', 'NOR'].map((id, i) => [`world:${id}:capital`, card((i % 9) + 1)]));
    localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true }, srs }));
  });
};

for (const [game, path, size, before] of [
  ['Free Practice', '/#/classic/world/play', 5, undefined],
  ['Pinpoint', '/#/pinpoint/world/easy/all/play', 5, undefined],
  ['Review', '/#/review/world/play', 10, dueCards],
] as const) {
  test(`${game}: a question left unanswered is replaced after three seconds away or a reload; an answered one is not`, async ({ page }) => {
    test.setTimeout(120_000); // Pinpoint's globe renders in software here
    await before?.(page);
    await page.goto(path);
    await expect(page.locator('.quiz-card h2').first()).toBeVisible();
    await expect.poll(async () => (await round(page))?.questions.length).toBe(size);
    const first = await round(page);
    const note = page.locator('.away-note');
    await expect(note).toBeEmpty();

    // A moment away changes nothing.
    await hide(page, 1000);
    await expect(note).toBeEmpty();
    expect((await round(page)).questions).toEqual(first.questions);

    // Over three seconds: another place in its stead, asked the same way. The rest of the round stands.
    await hide(page, 3500);
    await expect(note).toHaveText(NEW_QUESTION);
    await expect.poll(async () => (await round(page)).dropped).toEqual([first.questions[0].unitId]);
    const second = await round(page);
    expect(second.index).toBe(0);
    expect(second.questions[0].dimension).toBe(first.questions[0].dimension);
    expect(second.questions[0].unitId).not.toBe(first.questions[0].unitId);
    expect(second.questions.slice(1)).toEqual(first.questions.slice(1));

    // A reload too, and neither of the two comes back.
    await page.reload();
    await expect(note).toHaveText(NEW_QUESTION);
    await expect.poll(async () => (await round(page)).dropped).toEqual([first.questions[0].unitId, second.questions[0].unitId]);
    const third = await round(page);
    expect([first.questions[0].unitId, second.questions[0].unitId]).not.toContain(third.questions[0].unitId);

    // Answered (skipped), it stays as it is, with its score.
    await page.waitForTimeout(500); // past the double-tap guard
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await expect(page.locator('.feedback')).toBeVisible();
    await expect(note).toBeEmpty();
    const answered = await round(page);
    await hide(page, 3500);
    await page.reload();
    await expect(page.locator('.feedback')).toBeVisible();
    await expect(note).toBeEmpty();
    expect(await round(page)).toEqual(answered);
  });
}

test('Daily: the question waits, however long the player is away', async ({ page }) => {
  await page.goto('/#/');
  await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
  await expect(page.locator('.quiz-card h2').first()).toBeVisible();
  await expect.poll(async () => (await round(page))?.questions.length).toBe(5);
  const first = await round(page);
  await hide(page, 60_000);
  await page.reload();
  await expect(page.locator('.quiz-card h2').first()).toBeVisible();
  await hide(page, 60_000);
  await expect(page.locator('.away-note')).toBeEmpty();
  expect((await round(page)).questions).toEqual(first.questions);
});

type Outlines = { items: { unitId: string; guesses: string[]; lost?: number }[]; index: number };

test('Silhouette: an outline left unsolved is replaced, and the guesses used on it stay used', async ({ page }) => {
  const key = 'geofusion-silhouette-round';
  await page.goto('/#/silhouette/world/play');
  await expect(page.getByRole('heading', { name: /Which country is this/ })).toBeVisible();
  const first = await stored<Outlines>(page, key);
  const [name, id] = first.items[0].unitId === 'JPN' ? ['Brazil', 'BRA'] : ['Japan', 'JPN'];
  await page.waitForTimeout(500); // past the double-tap guard
  await page.locator('.name-picker-field').first().click();
  await (await searchBox(page)).fill(name);
  await page.getByRole('dialog').locator('.name-picker-option').filter({ hasText: name }).first().click();
  await page.keyboard.press('Enter');
  await expect(page.locator('.guess-table tbody tr')).toHaveCount(1);
  expect((await stored<Outlines>(page, key)).items[0].guesses).toEqual([id]);

  await hide(page, 3500);
  const note = page.locator('.away-note');
  await expect(note).toHaveText('You were away, so here’s a new outline. You have 5 guesses left.');
  await expect(page.locator('.guess-table')).toHaveCount(0);
  await expect(page.locator('.quiz-card .eyebrow').first()).toHaveText('Guess 2 of 6');
  const second = await stored<Outlines>(page, key);
  expect(second.items[0]).toMatchObject({ guesses: [], lost: 1 });
  expect(second.items[0].unitId).not.toBe(first.items[0].unitId);
  expect(second.items.slice(1)).toEqual(first.items.slice(1));

  await page.reload();
  await expect(note).toContainText('here’s a new outline');
  await expect.poll(async () => (await stored<Outlines>(page, key)).items[0].unitId).not.toBe(second.items[0].unitId);
  await expect(page.locator('.quiz-card .eyebrow').first()).toHaveText('Guess 2 of 6');

  // Given up, its outline has been named: nothing is left to protect.
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: 'Give up', exact: true }).click();
  await page.getByRole('button', { name: 'Give up?', exact: true }).click();
  await expect(page.locator('.feedback')).toBeVisible();
  const done = await stored<Outlines>(page, key);
  await hide(page, 3500);
  await expect(note).toBeEmpty();
  expect(await stored(page, key)).toEqual(done);
});

type Places = { items: { unitId: string; misses: unknown[]; lost?: number }[]; index: number };

test('Characters: a question left unanswered is replaced, and a try used on it stays used', async ({ page }) => {
  const key = 'geofusion-characters-round';
  await page.goto('/#/characters/play');
  await expect(page.locator('.characters-name, .characters-abbr').first()).toBeVisible();
  const first = await stored<Places>(page, key);
  const map = page.locator('.world-map').first();
  const box = (await map.boundingBox())!;
  await page.waitForTimeout(400); // past the double-click guard
  await page.mouse.click(box.x + 6, box.y + box.height - 6); // open sea: a miss
  await expect(page.locator('.characters-feedback')).toContainText('One more try.');

  await hide(page, 3500);
  await expect(page.locator('.characters-feedback')).toHaveText('You were away, so here’s a new question. One more try.');
  const second = await stored<Places>(page, key);
  expect(second.items[0]).toMatchObject({ misses: [], lost: 1 });
  expect(second.items[0].unitId).not.toBe(first.items[0].unitId);
  expect(second.items.slice(1)).toEqual(first.items.slice(1));

  await page.reload();
  await expect(page.locator('.characters-feedback')).toContainText('here’s a new question');
  await expect.poll(async () => (await stored<Places>(page, key)).items[0].unitId).not.toBe(second.items[0].unitId);

  // One try was left: a miss ends it.
  await page.waitForTimeout(400);
  const again = (await map.boundingBox())!;
  await page.mouse.click(again.x + 6, again.y + again.height - 6);
  await expect(page.locator('.characters-feedback')).toContainText('This is');
});

test('Quick Pick: a question left while its clock ran counts as out of time', async ({ page }) => {
  const key = 'geofusion-choice-round';
  await quickPickTimed(page);
  await page.goto('/#/choice/world/all/play');
  const running = page.locator('.choice-option:not(.waiting)');
  await expect(running).toHaveCount(4, { timeout: 15_000 }); // after "Ready"
  await hide(page, 3500);
  const feedback = page.locator('.spot-said');
  await expect(feedback).toContainText('You were away: time’s up.');
  await expect(feedback.locator('.score-chip.miss')).toHaveText('00 out of 10, miss.'); // the 0 in its disc, then the same in words for a screen reader

  // The next one the same way, after a reload.
  await page.waitForTimeout(400); // past the double-tap guard on Next
  await page.getByRole('button', { name: 'Next question →' }).click();
  await expect(running).toHaveCount(4);
  await expect.poll(async () => (await stored<{ index: number }>(page, key))?.index).toBe(1);
  await page.reload();
  await expect(feedback).toContainText('You were away: time’s up.');
  expect((await stored<{ picks: string[] }>(page, key)).picks).toEqual(['(time)', '(time)']);
});

test('Quick Pick at Easy has no clock to run out: the question is still there after the page was out of sight; a reload counts as a miss', async ({ page }) => {
  const key = 'geofusion-choice-round';
  await page.goto('/#/choice/world/all/play');
  const running = page.locator('.choice-option:not(.waiting)');
  await expect(running).toHaveCount(4, { timeout: 15_000 });
  expect((await stored<{ level?: string }>(page, key)).level).toBe('untimed');
  await hide(page, 3500);
  await expect(running).toHaveCount(4);
  await expect(page.locator('.spot-answer')).toHaveCount(0);
  expect((await stored<{ picks: string[] }>(page, key)).picks).toEqual([]);
  // Left for good, by a reload: the question was seen, so it counts, as the window says.
  await page.reload();
  const feedback = page.locator('.spot-said');
  await expect(feedback).toContainText('You left: it counts as a miss.');
  await expect(feedback.locator('.score-chip.miss')).toHaveText('00 out of 10, miss.');
  expect((await stored<{ picks: string[] }>(page, key)).picks).toEqual(['(time)']);
});
