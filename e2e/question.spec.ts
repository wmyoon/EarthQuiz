// The question screen (package 3 of the Daily audit's plan; WM, 23 Dec 2026), wherever a round uses it: one row of marks
// in the round's bar, one place at the foot for the button that moves the round on, the place's facts shown with the
// answer, a map answer that fits the screen, and an answer's time that runs from when the question can be answered.
import { beginAnswer } from './begin';
import { expect, Page, test } from './fixtures';
import { raiseKeyboard, zoomPage } from './keyboard';
import { searchBox } from './pickerSearch';

const TODAY = new Date().toISOString().slice(0, 10);
const SIZES = [[390, 664], [375, 548]] as const;

const kind = (page: Page) => page.locator('.quiz-card h2').first();
const marks = (page: Page) => page.locator('.round-bar .progress-pill');
const row = (page: Page) => page.locator('.answer-dock .actions-row');
const main = (page: Page) => row(page).locator('.button.primary');
const overflow = (page: Page) => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
/** Past the guard against the second tap of a double tap (a third of a second after anything new appears). */
const settle = (page: Page) => page.waitForTimeout(500);
/** A map question's globe or flat map, once it can take a pin. */
const mapOf = async (page: Page) => {
  const map = page.locator('.globe-canvas, .world-map').first();
  await map.waitFor({ timeout: 60_000 });
  if (await page.locator('.globe-canvas').count()) await page.locator('.globe-canvas canvas').waitFor({ timeout: 60_000 });
  await expect(main(page)).toBeVisible();
  return map;
};

test('the round’s bar has one mark for each question, filled in as it is answered, and nothing else to count', async ({ page }) => {
  await page.goto(`/#/daily/world/${TODAY}/play`);
  await expect(marks(page)).toHaveAttribute('aria-label', 'Question 1 of 5');
  const each = marks(page).locator('li');
  await expect(each).toHaveCount(5);
  await expect(each.first()).toHaveAttribute('aria-current', 'step');
  await expect(each.first()).toHaveAttribute('aria-label', 'Question 1');
  // No "1/5", no running total, and no line of its own for the kind of question: its name stays for a screen reader.
  await expect(page.locator('.round-stats, .round-score, .quiz-head')).toHaveCount(0);
  await expect(page.locator('.round-bar')).not.toContainText(/\d\s*\/\s*5|pts/);
  await expect(kind(page)).toHaveText(/^(Outline|Location|Capital|Population|Area)$/);
  const heading = (await kind(page).boundingBox())!;
  expect(heading.width * heading.height, 'the heading is not in sight').toBeLessThanOrEqual(1);
  // One line, at both sizes, with the title whole.
  for (const [width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    const fit = await page.locator('.round-bar').evaluate((bar) => {
      const title = bar.querySelector('.round-title')!;
      const tops = [...bar.children].map((el) => Math.round(el.getBoundingClientRect().top + el.getBoundingClientRect().height / 2));
      return { cut: title.scrollWidth - title.clientWidth, lines: Math.max(...tops) - Math.min(...tops), wide: bar.scrollWidth - bar.clientWidth };
    });
    expect(fit, `${width} × ${height}`).toEqual({ cut: 0, lines: 0, wide: 0 });
  }
  // (A phone's bar names the game only: its start and its summary say which region.)
  await expect(page.locator('.round-title')).toHaveText(/^Daily #\d+$/, { useInnerText: true });
  // Skipped: a miss, with the summary's mark for one.
  await settle(page);
  await page.getByRole('button', { name: 'Skip', exact: true }).click();
  await expect(each.first()).toHaveClass(/\bdone\b.*\bmiss\b/);
  await expect(each.first()).toHaveAttribute('aria-label', 'Question 1: 0 out of 10, miss');
  await expect(each.first()).toHaveText('0');
  await expect(marks(page)).toHaveAttribute('aria-label', 'Question 1 of 5'); // its answer is still on screen
  await settle(page);
  await main(page).click();
  await expect(marks(page)).toHaveAttribute('aria-label', 'Question 2 of 5');
  await expect(each.nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(each.first()).not.toHaveAttribute('aria-current', 'step');
});

for (const scope of ['world', 'china'] as const) {
  for (const [width, height] of SIZES) {
    test(`${scope}, ${width} × ${height}: Submit, the map’s button, Next question and See results are in one place at the foot, and no question or answer scrolls`, async ({ page }) => {
      test.setTimeout(240_000); // the 3D globe renders in software here: slow under parallel load
      await page.setViewportSize({ width, height });
      await page.goto(`/#/daily/${scope}/${TODAY}/play`);
      const spots: string[] = [];
      const note = async (what: string) => {
        expect(await overflow(page), `${what} fits the screen`).toBeLessThanOrEqual(0);
        const box = (await main(page).boundingBox())!;
        expect(box.y + box.height, `${what}: its button is on screen`).toBeLessThanOrEqual(height);
        spots.push(`${Math.round(box.y)} to ${Math.round(box.y + box.height)}, as far as ${Math.round(box.x + box.width)}`);
      };
      for (let n = 1; n <= 5; n += 1) {
        await expect(marks(page)).toHaveAttribute('aria-label', `Question ${n} of 5`);
        const what = (await kind(page).innerText()).trim();
        const map = what === 'Location' ? await mapOf(page) : null;
        const onGlobe = Boolean(map) && (await page.locator('.globe-canvas').count()) > 0;
        // Skip on the left, the main button on the right, and no other row of buttons anywhere.
        await expect(row(page).getByRole('button')).toHaveText(['Skip', onGlobe ? /^Drop pin/ : 'Submit']);
        await expect(page.locator('.globe-controls')).toHaveCount(0);
        await settle(page);
        await note(`question ${n} (${what})`);
        const before = map ? await map.boundingBox() : null;
        await beginAnswer(page);
        await settle(page);
        await main(page).click();
        const feedback = page.locator('.feedback');
        await expect(feedback).toBeVisible();
        await expect(row(page).getByRole('button')).toHaveText([n === 5 ? 'See results' : 'Next question →']);
        await note(`the answer to question ${n} (${what})`);
        // The feedback is above the button, all of it on screen; a map holds still under it.
        const [card, button] = [(await feedback.boundingBox())!, (await main(page).boundingBox())!];
        expect(card.y, 'the feedback starts on screen').toBeGreaterThanOrEqual(0);
        expect(card.y + card.height, 'and ends above the button').toBeLessThanOrEqual(button.y + 1);
        if (map) expect(await map.boundingBox(), 'the map keeps its place and size').toEqual(before);
        // What the place is, in a line or two, without the figure an estimate asked for (it is just above).
        const people = String.raw`[\d,]+ people \(\d{4}\)`;
        const size = String.raw`[\d,.]+ km²`;
        const facts = what === 'Population' ? size : what === 'Area' ? people : `${people} · ${size}`;
        await expect(feedback.locator('.feedback-facts')).toHaveText(new RegExp(`capital [^·]+ · ${facts}$`, 'i'));
        // A figure's source, and when it is of, are with the answer and not in the question (WM, 2 Jan 2027).
        if (what === 'Population' || what === 'Area') {
          await expect(page.locator('.prompt')).not.toContainText(/\d{4}/);
          await expect(feedback.locator('.feedback-source')).toHaveText(/^Source: \S.+/);
        } else await expect(feedback.locator('.feedback-source')).toHaveCount(0);
        // And that is the last line: how an answer is marked is in its window after the round (WM, 24 Dec 2026).
        await expect(feedback).not.toContainText('Full marks');
        await expect(feedback.locator('details, button, a')).toHaveCount(0);
        await settle(page);
        if (n < 5) await main(page).click();
      }
      expect([...new Set(spots)], 'the button is in one place').toHaveLength(1);
    });
  }
}

test('the bar of a game that counts its marks shows the game’s whole name, at the end of a perfect round too', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 548 });
  for (const hash of ['#/characters/play', '#/choice/world/all/play']) {
    await page.goto(`/${hash}`);
    await expect(page.locator('.round-score')).toBeVisible();
    const cut = await page.locator('.round-bar').evaluate((bar) => {
      bar.querySelector('.round-stats > span')!.textContent = '10/10';
      bar.querySelector('.round-score')!.textContent = '100';
      const title = bar.querySelector('.round-title')!;
      return title.scrollWidth - title.clientWidth;
    });
    expect(cut, hash).toBe(0);
  }
});

test('Pinpoint and Free Practice have the same bar and the same place for the button', async ({ page }) => {
  test.setTimeout(180_000);
  await page.setViewportSize({ width: 375, height: 548 });
  const spots: string[] = [];
  for (const [hash, title] of [['#/pinpoint/world/easy/all/play', 'Pinpoint'], ['#/classic/world/play', 'Free Practice']] as const) {
    await page.goto(`/${hash}`);
    await expect(page.locator('.round-title')).toContainText(title);
    // The game's name is whole. "Free Practice" is too long for one line beside the marks: it stands on two, in a bar no taller.
    expect(await page.locator('.round-title').evaluate((el) => el.scrollWidth - el.clientWidth), `${title}: not cut short`).toBe(0);
    await expect(marks(page).locator('li').first()).toHaveAttribute('aria-current', 'step');
    for (let n = 1; n <= 2; n += 1) {
      await expect(marks(page)).toHaveAttribute('aria-label', new RegExp(`^Question ${n} of \\d+$`));
      if ((await kind(page).innerText()).trim() === 'Location') await mapOf(page);
      await settle(page);
      expect(await overflow(page), `${title}, question ${n}`).toBeLessThanOrEqual(0);
      for (const press of ['Skip', 'Next question →']) {
        const box = (await main(page).boundingBox())!;
        spots.push(`${Math.round(box.y)} to ${Math.round(box.y + box.height)}`);
        await page.getByRole('button', { name: press, exact: true }).click();
        await settle(page);
        expect(await overflow(page), `${title}, after ${press}`).toBeLessThanOrEqual(0);
      }
    }
  }
  expect([...new Set(spots)], 'the button is in one place').toHaveLength(1);
});

test('Free Practice’s name is whole in a round’s bar on a phone, beside five marks or 中国’s six', async ({ page }) => {
  for (const [width, height] of [[390, 664], [375, 548]]) {
    await page.setViewportSize({ width, height });
    const bars: number[] = [];
    for (const hash of ['#/pinpoint/world/easy/all/play', '#/classic/world/play', '#/classic/china/play']) {
      await page.goto(`/${hash}`);
      await expect(marks(page).locator('li').first()).toHaveAttribute('aria-current', 'step');
      const bar = await page.locator('.round-bar').evaluate((el) => {
        const title = el.querySelector('.round-title')!;
        const words = document.createRange();
        words.selectNodeContents(title);
        const [name, box, whole] = [words.getBoundingClientRect(), title.getBoundingClientRect(), el.getBoundingClientRect()];
        return {
          said: (title as HTMLElement).innerText.replace(/\s+/g, ' ').trim(),
          cut: title.scrollWidth - title.clientWidth,
          // No word runs past the title's own box, and both lines of the name are inside the bar.
          past: Math.max(0, Math.ceil(name.right - box.right)),
          inside: name.top >= whole.top && name.bottom <= whole.bottom,
          lines: Math.round(name.height / parseFloat(getComputedStyle(title).lineHeight)),
          wide: el.scrollWidth - el.clientWidth,
          height: Math.round(whole.height),
        };
      });
      bars.push(bar.height);
      if (hash.includes('classic')) expect(bar, `${hash} at ${width} × ${height}`).toMatchObject({ said: 'Free Practice', cut: 0, past: 0, inside: true, lines: 2, wide: 0 });
    }
    // Two lines of the name make the bar no taller than Pinpoint's one.
    expect([...new Set(bars)], `the bar's height at ${width} × ${height}`).toHaveLength(1);
  }
});

test('practising a Daily’s misses is titled Practice, in full', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 548 });
  await page.goto(`/#/daily/world/${TODAY}/play`);
  for (let n = 1; n <= 5; n += 1) {
    await expect(marks(page)).toHaveAttribute('aria-label', `Question ${n} of 5`);
    if ((await kind(page).innerText()).trim() === 'Location') await mapOf(page);
    await settle(page);
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await settle(page);
    await main(page).click();
  }
  await page.getByRole('button', { name: /^Practi[sc]e/ }).first().click();
  const title = page.locator('.round-title');
  await expect(title).toHaveText('Practice', { useInnerText: true });
  expect(await title.evaluate((el) => el.scrollWidth - el.clientWidth), 'not cut short').toBe(0);
  await expect(marks(page)).toHaveAttribute('aria-label', 'Question 1 of 5');
});

test('an answer’s time runs from when its outline is drawn, not from the question appearing', async ({ page }) => {
  test.setTimeout(120_000);
  const saved = () =>
    page.evaluate((day) => JSON.parse(localStorage.getItem('geofusion-v3')!).dailyProgress?.[`world:${day}`] as { index: number; shownAt?: number; answers?: Array<{ seconds: number } | null> } | undefined, TODAY);
  await page.goto(`/#/daily/world/${TODAY}/play`);
  // To the question that asks for a name from an outline: every World Daily has one.
  let at = 0;
  for (; (await kind(page).innerText()).trim() !== 'Outline'; at += 1) {
    expect(at, 'an Outline question in every World Daily').toBeLessThan(4);
    if ((await kind(page).innerText()).trim() === 'Location') await mapOf(page);
    await settle(page);
    await page.getByRole('button', { name: 'Skip', exact: true }).click();
    await settle(page);
    await main(page).click();
    await expect(marks(page)).toHaveAttribute('aria-label', `Question ${at + 2} of 5`);
  }
  await expect.poll(async () => (await saved())?.shownAt).toBeGreaterThan(0);
  // The same question on a slow connection: come back to it as not yet timed, with its outline held up.
  await page.evaluate((day) => {
    const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
    delete store.dailyProgress[`world:${day}`].shownAt;
    localStorage.setItem('geofusion-v3', JSON.stringify(store));
    sessionStorage.removeItem('geo-fusion-round-in-progress');
  }, TODAY);
  // What the page itself sees, every 20 ms: when the question was there without its outline, when the outline was
  // drawn, and whether a time was ever kept for it before then.
  await page.addInitScript((day) => {
    const seen = { appeared: 0, drawn: 0, early: false };
    (window as unknown as { __outline: typeof seen }).__outline = seen;
    window.setInterval(() => {
      const svg = document.querySelector('.quiz-card > .outline-preview svg');
      if (!svg || seen.drawn) return;
      if (svg.getAttribute('aria-label') !== 'Loading…') {
        if (seen.appeared) seen.drawn = Date.now();
        return;
      }
      seen.appeared ||= Date.now();
      const kept = JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').dailyProgress?.[`world:${day}`] as { shownAt?: number } | undefined;
      if (kept?.shownAt !== undefined) seen.early = true;
    }, 20);
  }, TODAY);
  const seen = () => page.evaluate(() => (window as unknown as { __outline: { appeared: number; drawn: number; early: boolean } }).__outline);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/data/outlines/*.json', async (route) => {
    await held;
    await route.continue().catch(() => undefined);
  });
  await page.reload();
  await expect(kind(page)).toHaveText('Outline');
  await expect(marks(page)).toHaveAttribute('aria-label', `Question ${at + 1} of 5`);
  await expect(page.locator('.quiz-card > .outline-preview svg')).toHaveAttribute('aria-label', 'Loading…');
  // On screen, but nothing to name yet. (Left long enough, the map's own shape is drawn in its place: that counts too.)
  await page.waitForTimeout(1000);
  release();
  await expect.poll(async () => (await seen()).drawn).toBeGreaterThan(0);
  const { appeared, drawn, early } = await seen();
  expect(drawn - appeared, 'the outline came a second or more after the question').toBeGreaterThanOrEqual(900);
  await expect.poll(async () => (await saved())!.shownAt ?? 0, 'its time starts when the outline is drawn').toBeGreaterThan(0);
  expect(await saved()).toMatchObject({ index: at });
  expect(early, 'no time was running before the outline').toBe(false);
  expect(Math.abs((await saved())!.shownAt! - drawn), 'and starts as it is drawn').toBeLessThan(500);
  await beginAnswer(page);
  await settle(page);
  await main(page).click();
  await expect(page.locator('.feedback')).toBeVisible();
  const answered = await page.evaluate(() => Date.now());
  const seconds = (await saved())!.answers![at]!.seconds;
  expect(seconds, 'counted from the outline').toBeLessThanOrEqual((answered - drawn) / 1000 + 0.5);
  expect((answered - appeared) / 1000 - seconds, 'the wait for it is not counted').toBeGreaterThan(0.4);
});

// WM's iPhone, 25 Dec 2026: Pinpoint's Skip and Drop pin lay across the middle of the globe. The bar still rose with the
// keyboard, from when answers were typed in it, and the page had kept a keyboard's measure after the keyboard had gone.
test.describe('the bar of buttons stays at the foot of the screen (WM, 25 Dec 2026)', () => {
  const SCREEN = { width: 393, height: 793 }; // that iPhone, as the Home Screen app
  const spot = (page: Page) =>
    page.locator('.answer-dock').evaluate((el) => {
      const box = el.getBoundingClientRect();
      return [Math.round(box.top), Math.round(box.bottom)];
    });
  /** What the page takes the keyboard to be: up or not, and how much of the foot it covers. */
  const keyboard = (page: Page) =>
    page.evaluate(() => [document.documentElement.dataset.keyboard ?? '', document.documentElement.style.getPropertyValue('--kb-inset')]);
  const shown = (page: Page) => page.evaluate(() => document.documentElement.style.getPropertyValue('--vv-height'));

  test('whether the page is zoomed with two fingers, or a keyboard is up for something typed elsewhere', async ({ page }, info) => {
    test.skip(!info.project.name.startsWith('phone'), 'phone layout');
    await page.setViewportSize(SCREEN);
    await page.goto('/#/pinpoint/world/borderless/all/play');
    await mapOf(page);
    await settle(page);
    const foot = await spot(page);
    expect(SCREEN.height - foot[1], 'at the foot').toBeLessThanOrEqual(24);

    // Zoomed: less of the page is on show, as under a keyboard, but nothing covers its foot.
    await zoomPage(page, 1.6);
    await expect.poll(() => shown(page), 'the page has heard of the zoom').toBe('496px');
    expect(await keyboard(page), 'a zoom is no keyboard').toEqual(['', '0px']);
    expect(await spot(page), 'zoomed').toEqual(foot);
    await zoomPage(page, 1);
    await expect.poll(() => shown(page)).toBe('793px');

    // A keyboard, up for a field of the page's: nothing is typed in the bar, so it has no reason to move.
    await page.evaluate(() => {
      const field = document.createElement('input');
      field.style.cssText = 'position: fixed; top: 0; left: 0; opacity: 0';
      document.body.append(field);
      field.focus();
    });
    await raiseKeyboard(page, 336, 18);
    expect(await keyboard(page), 'the keyboard is up').toEqual(['up', '336px']);
    expect(await spot(page), 'under a keyboard').toEqual(foot);
    // A button has the focus next and the phone says nothing more: there is no keyboard for a button.
    await page.getByRole('button', { name: 'Skip', exact: true }).focus();
    await expect.poll(() => keyboard(page), 'nothing is being typed in').toEqual(['', '0px']);
    expect(await spot(page)).toEqual(foot);
  });

  test('after a keyboard that the phone never said had gone: once the name is picked, nothing is laid out for one', async ({ page }, info) => {
    test.skip(!info.project.name.startsWith('phone'), 'phone layout');
    await page.setViewportSize(SCREEN);
    await page.goto('/#/silhouette/world/play');
    await expect(page.locator('.name-picker-field')).toBeVisible();
    await settle(page);
    const foot = await spot(page);
    await page.locator('.name-picker-field').click();
    const search = await searchBox(page);
    await search.click();
    await raiseKeyboard(page, 336, 18);
    await expect.poll(() => keyboard(page), 'the keyboard is up for the search').toEqual(['up', '336px']);
    await search.fill('France');
    await page.keyboard.press('Enter');
    // The window has closed. The part of the page on show is still as the keyboard left it: nothing has said otherwise.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await shown(page)).toBe('457px');
    await expect.poll(() => keyboard(page), 'nothing is being typed in').toEqual(['', '0px']);
    await expect(page.getByRole('button', { name: 'Guess France', exact: true })).toBeVisible();
    expect(await spot(page), 'the bar is where it was').toEqual(foot);
  });
});
