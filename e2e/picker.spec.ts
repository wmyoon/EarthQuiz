// The window an answer is picked in (src/ui/NamePicker.tsx): a place, for an outline in Classic or Silhouette, or a city, for
// a capital. WM, 15 and 17 Dec 2026: what's asked stays in view above it, and the keyboard waits until the search is tapped.
// That the list's last match can be reached above the keyboard is in keyboard.spec.ts.
import { expect, Page, test } from './fixtures';
import { lowerKeyboard, raiseKeyboard } from './keyboard';
import { openSaved } from './saved';
import { searchBox } from './pickerSearch';

/** A Classic round at its first question: this one. */
const openQuestion = async (page: Page, dimension: 'outline' | 'capital', unitId: string): Promise<void> => {
  const rest = ['PER', 'MNG', 'CHL', 'NZL'].map((id, i) => ({ dimension: i % 2 ? 'area' : 'population', unitId: id }));
  await openSaved(page, '/#/classic/world/resume', 'geo-fusion-round-in-progress', {
    runId: `e2e-${dimension}-${unitId}`, scope: 'world', mode: 'classic', isRetry: false, index: 0, results: [], questions: [{ dimension, unitId }, ...rest],
  });
  await expect(page.locator('.outline-preview path').first()).toBeVisible();
  await page.waitForTimeout(500); // past the double-tap guard
};
/** A Silhouette round at its first outline, with these guesses made. */
const openSilhouette = async (page: Page, unitId: string, guesses: string[]): Promise<void> => {
  await openSaved(page, '/#/silhouette/world/resume', 'geofusion-silhouette-round', {
    runId: `e2e-${unitId}`, v: 1, scope: 'world', index: 0, items: [unitId, 'PER', 'MNG', 'CHL', 'NZL'].map((id, i) => ({ unitId: id, guesses: i ? [] : guesses, done: false })),
  });
  await expect(page.locator('.outline-preview path').first()).toBeVisible();
  await page.waitForTimeout(500);
};

const field = (page: Page) => page.locator('.name-picker-field');
const pickWindow = (page: Page) => page.getByRole('dialog');
const search = (page: Page) => pickWindow(page).getByRole('searchbox');
const pick = async (page: Page, name: string): Promise<void> => {
  await field(page).click();
  await (await searchBox(page)).fill(name);
  await pickWindow(page).getByRole('button', { name, exact: true }).click();
  await expect(pickWindow(page)).toHaveCount(0);
};
/** The names wholly in view in the list. */
const inList = (page: Page): Promise<string[]> =>
  pickWindow(page).getByRole('list').evaluate((list) => {
    const { top, bottom } = list.getBoundingClientRect();
    return [...list.children].filter((row) => row.getBoundingClientRect().top >= top - 1 && row.getBoundingClientRect().bottom <= bottom + 1).map((row) => row.textContent ?? '');
  });
/** How far the page could be scrolled, down and across. */
const overflow = (page: Page): Promise<number[]> =>
  page.evaluate(() => [document.documentElement.scrollHeight - window.innerHeight, document.documentElement.scrollWidth - document.documentElement.clientWidth].map((px) => Math.max(0, px)));

test.describe('picking an answer on a phone', () => {
  test.skip(({ isMobile }) => !isMobile, 'phone layout');

  for (const { width, height, ios, left } of [{ width: 390, height: 664, ios: 18, left: 328 }, { width: 375, height: 548, ios: 17, left: 212 }] as const) {
    for (const { kind, open, asked, name, send, empty, roomy } of [
      { kind: 'Outline', open: (page: Page) => openQuestion(page, 'outline', 'KEN'), asked: ['.prompt'], name: 'Kenya', send: 'Submit', empty: 'Tap to choose', roomy: false },
      { kind: 'Capital', open: (page: Page) => openQuestion(page, 'capital', 'AUS'), asked: ['.prompt'], name: 'Canberra', send: 'Submit', empty: 'Tap to choose', roomy: false },
      // Silhouette's window stands over its six boxes, the guesses made among them (WM, 25 Dec 2026): the outline is what is asked.
      { kind: 'Silhouette', open: (page: Page) => openSilhouette(page, 'HUN', ['ESP', 'CAF', 'AUT']), asked: [], name: 'Hungary', send: 'Guess Hungary', empty: 'Tap to guess', roomy: true },
    ]) {
      test(`${kind} at ${width}×${height}: what’s asked stays in view, with and without the keyboard, and nothing scrolls`, async ({ page }) => {
        await page.setViewportSize({ width, height });
        await open(page);
        await field(page).tap();
        // It opens on the list: the search, focused, would raise the keyboard. Silhouette's is a word until it's tapped.
        if (roomy) await expect(search(page)).toHaveCount(0);
        else await expect(search(page)).toBeVisible();
        if (!roomy) await expect(search(page)).not.toBeFocused();
        const frame = (await pickWindow(page).boundingBox())!;
        expect(frame.y + frame.height, 'the window’s foot').toBeLessThanOrEqual(height);
        for (const selector of [...asked, '.quiz-card > .outline-preview']) {
          for (const item of await page.locator(selector).all()) {
            const box = (await item.boundingBox())!;
            expect(box.y, `${selector}, top`).toBeGreaterThanOrEqual(0);
            expect(box.y + box.height, `${selector}, foot, and the window’s top`).toBeLessThanOrEqual(frame.y + 0.5);
          }
        }
        expect((await page.locator('.quiz-card > .outline-preview').boundingBox())!.height, 'a picture worth looking at').toBeGreaterThan(100);
        expect((await inList(page)).length, 'names in view').toBeGreaterThanOrEqual(3);
        expect(await overflow(page), 'the window open').toEqual([0, 0]);

        // A tap on the round puts it away, with nothing picked.
        await page.touchscreen.tap(width / 2, frame.y / 2);
        await expect(pickWindow(page)).toHaveCount(0);
        await expect(field(page)).toContainText(empty);

        // The keyboard: the window is all there is above it, with the outline, or "Capital of Australia", by the search.
        await field(page).tap();
        if (roomy) await pickWindow(page).getByRole('button', { name: 'Search', exact: true }).tap();
        else await search(page).tap();
        if (roomy) await expect(search(page)).toBeFocused();
        await raiseKeyboard(page, height - left, ios);
        await search(page).fill(name.slice(0, 3));
        for (const item of [pickWindow(page), pickWindow(page).locator('.pick-recap'), search(page), pickWindow(page).getByRole('button', { name, exact: true })]) {
          await expect(item).toBeVisible();
          const box = (await item.boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(0);
          expect(box.y + box.height).toBeLessThanOrEqual(left);
        }
        await pickWindow(page).getByRole('button', { name, exact: true }).tap();
        await expect(pickWindow(page)).toHaveCount(0);
        await lowerKeyboard(page);
        await expect(field(page)).toContainText(name);
        await expect(field(page)).toBeInViewport({ ratio: 1 });
        await page.getByRole('button', { name: send, exact: true }).tap();
        await expect(page.locator('.feedback')).toBeVisible();
        // (Silhouette's answer, with guesses above it, has always been a little longer than the smallest phone.)
        expect(await overflow(page), 'answered').toEqual([0, 0]);
      });
    }
  }

  test('a letter goes to its names; the list scrolled by hand marks the letter it’s at', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await openQuestion(page, 'capital', 'AUS');
    await field(page).tap();
    const letters = pickWindow(page).getByRole('group', { name: 'Jump to a letter' });
    const marked = letters.locator('[aria-current]');
    await expect(marked).toHaveText('A');
    // One row, under the names (WM, 24 Dec 2026). The row reads the finger, so a tap is aimed at the letter's place.
    const row = (await letters.boundingBox())!;
    const list = (await pickWindow(page).getByRole('list').boundingBox())!;
    expect(row.y).toBeGreaterThanOrEqual(list.y + list.height - 1);
    const tap = (letter: string) => letters.tap({ position: { x: ((letter.charCodeAt(0) - 65 + 0.5) / 26) * row.width, y: row.height / 2 } });
    await tap('S');
    await expect(marked).toHaveText('S');
    await expect.poll(async () => (await inList(page))[0]).toMatch(/^S/);
    // The last names can't come up to the top of the list.
    await tap('Z');
    await expect(marked).toHaveText('Z');
    await expect.poll(async () => (await inList(page)).at(-1)).toMatch(/^Z/);
    // The list scrolls to a letter, and is seen to: it is part of the way there before it is there (WM, 24 Dec 2026).
    // The letter marked is the one asked for all the way, not those passed.
    const way = await pickWindow(page).evaluate(async (dialog) => {
      const list = dialog.querySelector('ul')!;
      const seen: { top: number; at: string }[] = [];
      [...dialog.querySelectorAll<HTMLButtonElement>('.letter-row button')].find((el) => el.textContent === 'B')!.click();
      for (let i = 0; i < 90; i += 1) {
        await new Promise((done) => requestAnimationFrame(done));
        seen.push({ top: list.scrollTop, at: dialog.querySelector('.letter-row [aria-current]')!.textContent ?? '' });
      }
      return seen;
    });
    const tops = way.map((frame) => frame.top);
    expect(tops.filter((top) => top < tops[0] - 1 && top > tops.at(-1)! + 1).length, 'frames on the way').toBeGreaterThan(2);
    expect([...new Set(way.map((frame) => frame.at))]).toEqual(['B']);
    await expect.poll(async () => (await inList(page))[0]).toMatch(/^B/);
    // A hand on the list has it back: it marks where it has been scrolled to.
    await pickWindow(page).getByRole('list').hover();
    await page.mouse.wheel(0, -100_000);
    await expect(marked).toHaveText('A');
  });

  // WM, 25 Dec 2026: the list of names stands over the six boxes while a name is chosen, one name to a line, and the
  // outline never moves. (From 24 Dec the round made way for a larger outline instead, and the names were two across.)
  test('Silhouette: the next box is the field; the list stands over the six boxes, one name to a line, and the outline never moves', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    // One guess made, a neighbour: its outline is drawn beside the one asked for, so the drawing has something to lose.
    await openSilhouette(page, 'HUN', ['AUT']);
    const outline = page.locator('.quiz-card > .outline-preview');
    /** Where each line of the drawing is on the screen. */
    const drawing = (): Promise<number[][]> =>
      outline.locator('svg path').evaluateAll((paths) => paths.map((path) => { const box = path.getBoundingClientRect(); return [box.x, box.y, box.width, box.height].map((px) => Math.round(px * 10) / 10); }));
    const before = (await outline.boundingBox())!;
    const drawn = await drawing();
    expect(drawn.length, 'the outline and its neighbour').toBeGreaterThan(1);
    // The field is the second box, beside the guess made, and a finger high; a box after it opens the list too.
    await expect(page.locator('.clue-slot.next')).toContainText('Tap to guess');
    const next = (await page.locator('.clue-slot.next').boundingBox())!;
    const made = (await page.locator('.clue-slot.filled').boundingBox())!;
    expect(next.y).toBe(made.y);
    expect(next.height).toBeGreaterThanOrEqual(44);
    await page.locator('.clue-key').tap(); // the line about the arrows lies over those boxes after one guess
    await expect(pickWindow(page)).toBeVisible();
    // Nothing in the round moves: the top bar and the question stay, and the outline is where it was, as it was drawn.
    await expect(page.locator('.round-bar')).toBeVisible();
    await expect(page.locator('.silhouette-head')).toBeVisible();
    expect(await outline.boundingBox(), 'the outline’s frame while choosing').toEqual(before);
    expect(await drawing(), 'the drawing while choosing').toEqual(drawn);
    // The window stands over all six boxes and the buttons under them, and stops short of the outline.
    const frame = (await pickWindow(page).boundingBox())!;
    const boxes = (await page.locator('.clue-grid').boundingBox())!;
    const buttons = (await page.locator('.quiz-card > .answer-dock').boundingBox())!;
    expect(frame.y, 'its top: above the boxes').toBeLessThanOrEqual(boxes.y);
    expect(frame.y, 'and under the outline').toBeGreaterThanOrEqual(before.y + before.height);
    expect(frame.x).toBeLessThanOrEqual(boxes.x);
    expect(frame.x + frame.width).toBeGreaterThanOrEqual(boxes.x + boxes.width);
    expect(frame.y + frame.height, 'its foot: under the buttons').toBeGreaterThanOrEqual(buttons.y + buttons.height);
    expect(frame.y + frame.height).toBeLessThanOrEqual(664);
    // One name to a line, as wide as the list.
    const names = await pickWindow(page).locator('.name-picker-option').evaluateAll((all) => all.slice(0, 2).map((el) => { const box = el.getBoundingClientRect(); return { top: Math.round(box.top), left: Math.round(box.left), width: Math.round(box.width) }; }));
    expect(names[1].top).toBeGreaterThanOrEqual(names[0].top + 44);
    expect(names[1].left).toBe(names[0].left);
    expect(names[0].width).toBeGreaterThan(frame.width - 30);
    expect((await inList(page)).length, 'names in view').toBeGreaterThanOrEqual(3);
    expect(await overflow(page)).toEqual([0, 0]);
    await pickWindow(page).getByRole('button', { name: 'Hungary', exact: true }).evaluate((el) => (el as HTMLElement).click());
    await expect(page.locator('.clue-slot.next')).toContainText('Hungary');
    expect(await outline.boundingBox(), 'with a name picked').toEqual(before);
    expect(await drawing(), 'the drawing with a name picked').toEqual(drawn);
    await page.getByRole('button', { name: 'Guess Hungary', exact: true }).tap();
    await expect(page.locator('.feedback')).toBeVisible();
    expect((await outline.boundingBox())!.height, 'at the answer').toBe(before.height);
  });

  test('Silhouette: a finger slid along the one row of letters takes the list to each, and shows the letter above it', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 664 });
    await openSilhouette(page, 'HUN', []);
    await field(page).tap();
    const letters = pickWindow(page).getByRole('group', { name: 'Jump to a letter' });
    await expect(letters.locator('button:disabled')).toHaveText(['W', 'X']); // no place starts with either: greyed
    const row = (await letters.boundingBox())!;
    const tops = await letters.locator('button').evaluateAll((all) => new Set(all.map((el) => Math.round(el.getBoundingClientRect().top))).size);
    expect(tops, 'one row').toBe(1);
    // Under the names, so the hand doesn't cover them.
    const list = (await pickWindow(page).getByRole('list').boundingBox())!;
    expect(row.y).toBeGreaterThanOrEqual(list.y + list.height - 1);
    const marked = letters.locator('[aria-current]');
    const at = (letter: string): number => row.x + ((letter.charCodeAt(0) - 65 + 0.5) / 26) * row.width;
    await page.mouse.move(at('C'), row.y + row.height / 2);
    await page.mouse.down();
    await expect(marked).toHaveText(/^C/);
    await expect(letters.locator('.letter-bubble')).toHaveText('C');
    await page.mouse.move(at('M'), row.y + row.height / 2, { steps: 5 });
    await expect(marked).toHaveText(/^M/);
    await expect.poll(async () => (await inList(page))[0]).toMatch(/^M/);
    // A letter with no names gives the one before it; a finger that strays off the row is still followed.
    await page.mouse.move(at('X'), row.y - 60, { steps: 5 });
    await expect(marked).toHaveText(/^V/);
    await page.mouse.up();
    await expect(letters.locator('.letter-bubble')).toHaveCount(0);
  });

  test('a capital: a famous city is there to pick, and wrong; where a second city is right, it’s the one shown', async ({ page }) => {
    await openQuestion(page, 'capital', 'AUS');
    await pick(page, 'Sydney');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.locator('.feedback')).toContainText('Not the capital.');
    await expect(page.locator('.feedback dd')).toHaveText(['Sydney', 'Canberra']);
    await openQuestion(page, 'capital', 'ZAF');
    await pick(page, 'Cape Town');
    await page.getByRole('button', { name: 'Submit' }).click();
    await expect(page.locator('.feedback .feedback-mark')).toHaveText('10 out of 10 · gold');
    await expect(page.locator('.feedback')).toContainText('✓ Cape Town');
  });
});

test('picking with a keyboard alone: type at once, Enter picks, Enter sends, and never before something is picked', { tag: '@desktop-only' }, async ({ page }) => {
  await openQuestion(page, 'capital', 'AUS');
  await expect(field(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(search(page)).toBeFocused();
  for (const typed of ['', 'Atlantis']) {
    await page.keyboard.type(typed);
    await page.keyboard.press('Enter');
    await expect(pickWindow(page)).toBeVisible();
  }
  await expect(pickWindow(page)).toContainText('No matches');
  await expect(page.locator('#answer-error, .feedback')).toHaveCount(0);
  await search(page).fill('');
  await page.keyboard.type('canb');
  await page.keyboard.press('Enter');
  await expect(pickWindow(page)).toHaveCount(0);
  await expect(field(page)).toContainText('Canberra');
  await page.keyboard.press('Enter');
  await expect(page.locator('.feedback .feedback-mark')).toHaveText('10 out of 10 · gold');
});

// The World's fairer clues (WM, 21 Dec 2026): the distance is rounded, and a neighbour found is worth 500 when
// every guess is used. China's clues and scores are as they were. (An outline's chip has its mark in its disc, then
// the same in words for a screen reader: 500 is 1 mark, and no medal.)
test.describe('Silhouette’s clues, World and China', () => {
  test('World: distances to the nearest 100 km; unsolved after six with a neighbour found scores 1 mark', async ({ page }) => {
    await openSilhouette(page, 'FRA', ['JPN', 'EGY', 'POL', 'ESP', 'DEU']);
    const slots = page.locator('.clue-slot.filled');
    await expect(slots).toHaveCount(5);
    await expect(slots.nth(0)).toContainText('9,800 km');
    await expect(slots.nth(2)).toContainText('1,300 km');
    await expect(slots.nth(3)).toContainText('borders');
    await pick(page, 'Italy');
    await page.getByRole('button', { name: 'Guess Italy', exact: true }).tap();
    await expect(page.locator('.silhouette-head .eyebrow')).toHaveText('Not solved');
    await expect(page.locator('.silhouette-reveal .score-chip.miss')).toHaveText('11 out of 10, no medal.');
    await expect(page.locator('.silhouette-reveal')).toContainText('for finding a neighbour');
    // The round's score so far, in marks ("1 mark" on the bar).
    await expect(page.locator('.round-score')).toHaveText('1');
    await expect(page.locator('.round-score')).toHaveAttribute('aria-label', '1 out of 50 so far');
  });

  test('World: giving up scores nothing, neighbour or not', async ({ page }) => {
    await openSilhouette(page, 'FRA', ['ESP']);
    await page.getByRole('button', { name: 'Give up', exact: true }).tap();
    await page.getByRole('button', { name: 'Give up?', exact: true }).tap();
    await expect(page.locator('.silhouette-reveal .score-chip.miss')).toHaveText('00 out of 10, miss.');
    await expect(page.locator('.silhouette-reveal .reveal-note')).toHaveCount(0);
  });

  test('China: exact distances, and no score for a neighbour found', async ({ page }) => {
    await openSaved(page, '/#/silhouette/china/resume', 'geofusion-silhouette-round', {
      runId: 'e2e-CN-NX', v: 1, scope: 'china', index: 0,
      items: ['CN-NX', 'CN-HI', 'CN-BJ', 'CN-SC', 'CN-GD'].map((id, i) => ({ unitId: id, guesses: i ? [] : ['CN-HI', 'CN-XZ', 'CN-YN', 'CN-GS', 'CN-FJ'], done: false })),
    });
    const slots = page.locator('.clue-slot.filled');
    await expect(slots).toHaveCount(5);
    await expect(slots.nth(0)).toContainText('2,027 km');
    await expect(slots.nth(3)).toContainText('borders');
    await pick(page, 'Jilin');
    await page.getByRole('button', { name: 'Guess Jilin', exact: true }).tap();
    await expect(page.locator('.silhouette-reveal .score-chip.miss')).toHaveText('00 out of 10, miss.');
    await expect(page.locator('.silhouette-reveal .reveal-note')).toHaveCount(0);
  });
});
