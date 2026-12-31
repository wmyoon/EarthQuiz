import AxeBuilder from '@axe-core/playwright';
import type { Locator } from '@playwright/test';
import { beginAnswer } from './begin';
import { expect, Page, test } from './fixtures';
import { turnDial } from './dial';
import { lowerKeyboard, raiseKeyboard } from './keyboard';
import { openSaved, quickPickTimed } from './saved';
import { expectMainOnRight } from './layout';
import { shot } from './shot';
import { searchBox } from './pickerSearch';

const SHOTS = 'docs/screenshots/phase1-4a';
const DAILY_SHOTS = 'docs/screenshots/phase1-4b';
const PIN_SHOTS = 'docs/screenshots/phase1-4c';
const LEARN_SHOTS = 'docs/screenshots/phase1-4d';
const REVIEW_SHOTS = 'docs/screenshots/phase2-2a';
const SIL_SHOTS = 'docs/screenshots/phase2-2b';
const BIG_SHOTS = 'docs/screenshots/phase2-2c';
const CHAR_SHOTS = 'docs/screenshots/phase2-2f';
const PASSPORT_SHOTS = 'docs/screenshots/phase2-2g';
const DIMENSIONS = /^(Outline|Location|Capital|Population|Area|Chinese name)$/;

/** The phone profiles: Chromium (`phone`) and WebKit/iPhone (`phone-webkit`) run the same phone checks. */
const isPhone = (info: { project: { name: string } }): boolean => info.project.name.startsWith('phone');

const axeViolations = async (page: Page): Promise<string[]> => {
  const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  return results.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`);
};

/** Fails on any WCAG 2.2 A/AA rule violation, in the light theme and then in the dark one. */
const expectNoAxeViolations = async (page: Page, label: string): Promise<void> => {
  expect(await axeViolations(page), `axe violations on ${label}`).toEqual([]);
  // The same screen in dark mode (the app follows prefers-color-scheme; it has no theme setting of its own).
  if (await page.evaluate(() => matchMedia('(prefers-color-scheme: dark)').matches)) return; // already checked dark
  await page.emulateMedia({ colorScheme: 'dark' });
  try {
    await page.waitForTimeout(250); // let colour transitions finish
    expect.soft(await axeViolations(page), `axe violations on ${label}, dark`).toEqual([]);
  } finally {
    await page.emulateMedia({ colorScheme: 'light' });
  }
};

// Phase 4: a summary fits the smallest real phone frame (iPhone SE Safari, 375×548) without page scroll.
const expectSummaryFits = async (page: Page, label: string): Promise<void> => {
  if (!isPhone(test.info())) return;
  const before = page.viewportSize();
  // SUMMARY_SHOTS=<dir>: also save the summary at the profile's own size and at 375×548.
  const shot = (size: string) =>
    process.env.SUMMARY_SHOTS
      ? page.screenshot({ path: `${process.env.SUMMARY_SHOTS}/${test.info().project.name}-${label.replace(/ /g, '-')}-${size}.png` })
      : Promise.resolve();
  if (before) await shot(`${before.width}x${before.height}`);
  await page.setViewportSize({ width: 375, height: 548 });
  await page.waitForTimeout(300);
  const over = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  await shot('375x548');
  expect(over, `${label} scrolls by ${over}px at 375×548`).toBeLessThanOrEqual(0);
  // …and every one of its buttons is wholly in view above the tab bar, not scrolled away inside the card
  // (C5: Safari adds Share… on the Daily, which once pushed "Practise N misses" behind the tab bar).
  await expect(page.locator('.tab-bar')).toBeVisible();
  const hidden = await page.evaluate(() => {
    const bar = document.querySelector('.tab-bar')!.getBoundingClientRect().top;
    return [...document.querySelectorAll('.round-summary .quiz-card > .actions-row .button')]
      .filter((b) => {
        const r = b.getBoundingClientRect();
        return r.top < 0 || r.left < 0 || r.right > document.documentElement.clientWidth + 1 || r.bottom > bar + 1;
      })
      .map((b) => b.textContent);
  });
  expect(hidden, `${label}: buttons below the fold`).toEqual([]);
  if (before) await page.setViewportSize(before);
};
const questionHeading = (page: Page) => page.locator('.quiz-card h2').first();

type Found = { n: number; x: number; y: number; left: number; right: number; top: number } | null;
/**
 * Colours in one picture of an element: for each, the pixels with one channel (0 red, 1 green, 2 blue) at least `by`
 * above another. How many there are, where their middle is, in px from the element's, and how far in from its left, right
 * and top they begin. Null if there are none.
 */
const coloursIn = async (page: Page, selector: string, colours: [high: number, low: number, by: number][]): Promise<Found[]> => {
  const png = (await page.locator(selector).screenshot({ scale: 'css' })).toString('base64');
  return page.evaluate(
    async ({ png, colours }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const canvas = document.createElement('canvas');
      [canvas.width, canvas.height] = [image.width, image.height];
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(image, 0, 0);
      const { data: px } = ctx.getImageData(0, 0, image.width, image.height);
      return colours.map(([high, low, by]) => {
        let [n, x, y, left, right, top] = [0, 0, 0, image.width, image.width, image.height];
        for (let i = 0; i < px.length; i += 4) {
          if (px[i + high] - px[i + low] < by) continue;
          const [across, down] = [(i / 4) % image.width, Math.floor(i / 4 / image.width)];
          n += 1;
          x += across;
          y += down;
          left = Math.min(left, across);
          right = Math.min(right, image.width - 1 - across);
          top = Math.min(top, down);
        }
        return n ? { n, x: x / n - image.width / 2, y: y / n - image.height / 2, left, right, top } : null;
      });
    },
    { png, colours },
  );
};
const colourIn = async (page: Page, selector: string, high: number, low: number, by: number): Promise<Found> =>
  (await coloursIn(page, selector, [[high, low, by]]))[0];

/** A pinch, in Chromium: two fingers side by side, `gap` px apart, with x, y between them. */
type Fingers = { x: number; y: number; gap: number };
const pinch = async (page: Page, from: Fingers, to: Fingers): Promise<void> => {
  const cdp = await page.context().newCDPSession(page);
  const touch = async (type: 'touchStart' | 'touchMove' | 'touchEnd', { x, y, gap }: Fingers): Promise<void> => {
    const touchPoints = type === 'touchEnd' ? [] : [{ x: x - gap / 2, y, id: 0 }, { x: x + gap / 2, y, id: 1 }];
    await cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  };
  await touch('touchStart', from);
  for (let i = 1; i <= 10; i += 1) {
    const way = (a: number, b: number): number => a + ((b - a) * i) / 10;
    await touch('touchMove', { x: way(from.x, to.x), y: way(from.y, to.y), gap: way(from.gap, to.gap) });
    await page.waitForTimeout(30);
  }
  await touch('touchEnd', to);
  await cdp.detach();
};

/**
 * A Pinpoint round on the globe whose first question asks for this place: a round is begun and left, the place is
 * written into the round as it was saved, and the round is opened again.
 */
const pinpointOn = async (page: Page, unitId: string, name: string, level = 'easy'): Promise<void> => {
  // The globe, or the flat map where the player has chosen that.
  const map = page.locator('.globe-canvas canvas, .world-map').first();
  await page.goto(`/#/pinpoint/world/${level}/all/play`);
  await expect(map).toBeVisible({ timeout: 60_000 });
  // The saved round is changed on a page of this site that has no app in it. The app saves the round a second time
  // when the globe says it is ready, a moment after its canvas shows: changed under the running app, the round was now
  // and then saved over between the two, and came back with another place (seen on staging, 27 Dec 2026).
  await page.route('**/no-app-here', (route) => route.fulfill({ contentType: 'text/html', body: '<title>No app here</title>' }), { times: 1 });
  await page.goto('/no-app-here');
  await page.evaluate((id) => {
    const key = Object.keys(localStorage).find((k) => k.startsWith('geofusion-run:'))!;
    const run = JSON.parse(localStorage.getItem(key)!) as { questions: { unitId: string }[] };
    run.questions[0].unitId = id;
    localStorage.setItem(key, JSON.stringify(run));
    // As not yet seen (this tab's copy says), or it would be replaced on the way back.
    const mine = JSON.parse(sessionStorage.getItem('geo-fusion-round-in-progress')!) as { shown?: boolean };
    delete mine.shown;
    sessionStorage.setItem('geo-fusion-round-in-progress', JSON.stringify(mine));
  }, unitId);
  await page.goto(`/#/pinpoint/world/${level}/all/resume`);
  await expect(page.locator('.prompt')).toContainText(name);
  await expect(map).toBeVisible({ timeout: 60_000 });
};

/** Where the tip of the globe's own pin is, in px from the globe's middle. Null if there is none in view. */
const pinAt = (page: Page): Promise<{ x: number; y: number } | null> =>
  page.evaluate(() => {
    const pin = document.querySelector('.globe-canvas .globe-pin')?.getClientRects()[0];
    const frame = document.querySelector('.globe-canvas')!.getBoundingClientRect();
    return pin ? { x: pin.x - (frame.x + frame.width / 2), y: pin.y - (frame.y + frame.height / 2) } : null;
  });

type Held = { __held: Map<number, () => void>; __fall?: Animation[] };
/**
 * Holds the clock of a pin's drop, so a slow machine can't land it before a test is done with it. Its fall begins `ago`
 * ms before it is drawn, however long the machine takes over that; its animations are kept, since one that has ended is
 * no longer listed. Returns the way to land the pin.
 */
const holdDrop = async (page: Page, ago = 0): Promise<() => Promise<void>> => {
  await page.evaluate((ago) => {
    const [set, clear] = [window.setTimeout, window.clearTimeout];
    const held: Held = { __held: new Map() };
    const setTimeout = (fn: () => void, ms = 0, ...rest: unknown[]): number => {
      // Not the globe's own, of 1 ms.
      if (ms <= 5 || !document.querySelector('.globe-reticle.dropped')) return set(fn, ms, ...rest);
      const id = set(() => undefined, ms);
      held.__held.set(id, fn);
      return id;
    };
    const clearTimeout = (id?: number): void => {
      held.__held.delete(id!);
      clear(id);
    };
    Object.assign(window, held, { setTimeout, clearTimeout });
    const w = window as unknown as Held;
    new MutationObserver(() => {
      const pin = document.querySelector('.pin-fall');
      if (!pin) w.__fall = undefined;
      else if (!w.__fall) {
        w.__fall = pin.getAnimations({ subtree: true });
        for (const a of w.__fall) a.startTime = performance.now() - ago;
      }
    }).observe(document.querySelector('.globe-canvas')!, { childList: true });
  }, ago);
  return async () => {
    await page.waitForFunction(() => (window as unknown as Held).__held.size > 0);
    await page.evaluate(() => (window as unknown as Held).__held.forEach((land) => land()));
  };
};

/** Drags the globe from its middle, with a mouse or as a finger does. */
const dragGlobe = async (page: Page, x: number, y: number): Promise<void> => {
  const box = (await page.locator('.globe-canvas').boundingBox())!;
  const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(cx, cy);
  await page.mouse.down();
  await page.mouse.move(cx + x, cy + y, { steps: 10 });
  await page.mouse.up();
};

/** Chooses something in the sheet behind the map's one button (surfaces/MapOptions.tsx). */
const mapOption = async (page: Page, name: string): Promise<void> => {
  await page.getByRole('button', { name: 'Map options' }).click({ timeout: 60_000 }); // in a round it waits for the question
  const sheet = page.getByRole('dialog', { name: 'Map options' });
  await sheet.getByRole('button', { name, exact: true }).click();
  await expect(sheet).toBeHidden();
};

/** Picks a place in the answer's window (search, then tap the name), then sends it with Enter. */
const pickPlace = async (page: Page, name: string, submit = true): Promise<void> => {
  await page.locator('.name-picker-field').first().click();
  const sheet = page.getByRole('dialog');
  await (await searchBox(page)).fill(name);
  await sheet.locator('.name-picker-option').filter({ hasText: new RegExp(`^${name}`) }).first().click();
  await expect(sheet).toHaveCount(0);
  if (submit) await page.keyboard.press('Enter'); // focus is on Guess / Submit after a pick
};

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
      await page.keyboard.press('Enter'); // drop a pin at the reticle: the answer, once it lands
    } else {
      const map = page.locator('.world-map').first();
      await map.focus();
      await page.keyboard.press('ArrowRight'); // the flat map places/moves the pin with arrow keys
      await page.waitForTimeout(200);
      await page.keyboard.press('Enter');
    }
  } else if (dimension === 'Chinese name') {
    await page.keyboard.press('1');
    await page.keyboard.press('Enter');
  } else if (dimension === 'Outline' || dimension === 'Capital') {
    // Keyboard only: Enter opens the window, type, Enter picks the first match, Enter submits. (That a mouse's player can
    // type at once is in picker.spec.ts: on a phone the search has to be tapped.)
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').getByRole('searchbox').fill('a'); // matches places and cities in World and China
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.keyboard.press('Enter');
  } else {
    await turnDial(page); // an estimate: the dial, one stop up from where it stands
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
  test('loads with no third-party requests, no axe violations, and two taps reach a question', { tag: '@desktop' }, async ({ page }, info) => {
    const foreign = new Set<string>();
    page.on('request', (request) => {
      const host = new URL(request.url()).host;
      if (host && host !== 'localhost:4173') foreign.add(host);
    });
    await page.goto('/#/');
    await expect(page.getByRole('link', { name: 'EarthQuiz, Home' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Games/ })).toBeVisible();
    await expect(page.locator('.daily-card')).toBeVisible();
    await page.waitForTimeout(1500);
    await expectNoAxeViolations(page, 'home');
    await shot(page, { path: `${SHOTS}/${info.project.name}-home.png`, fullPage: true });

    await page.getByRole('button', { name: /^Play today’s challenge/ }).click(); // tap 1
    await expect(questionHeading(page)).toHaveText(DIMENSIONS); // the first question is on screen: tap 2 is the guess
    expect([...foreign]).toEqual([]);
  });

  test('China home shows the Chinese label and its own play card', async ({ page }) => {
    await page.goto('/#/china');
    await expect(page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: /^Free Practice\s*Unlimited practice for the Daily\. With hints\./ })).toBeVisible();
    await expectNoAxeViolations(page, 'china home');
  });
});

test.describe('classic', () => {
  test('a full round by keyboard only, with axe checks and screenshots', { tag: '@desktop' }, async ({ page }, info) => {
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expectNoAxeViolations(page, 'classic question');
    const seen: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      seen.push(await answerByKeyboard(page));
      if (seen.at(-1) === 'Location') await shot(page, { path: `${SHOTS}/${info.project.name}-classic-location-reveal.png`, fullPage: true, settle: 1500 });
      await next(page);
    }
    expect(new Set(seen).size).toBe(5);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50$/ })).toBeVisible();
    // Level progress on every result screen.
    await expect(page.getByRole('progressbar', { name: /Progress to level/ })).toBeVisible();
    await expect(page.locator('.xp-gain')).toContainText('XP');
    await expect(page.locator('.level-note')).toHaveText(/^\d+ for \d+ (gold|silver|bronze) answers?|^Answers that win a medal earn XP\.$/);
    await expectSummaryFits(page, 'classic summary');
    await expectNoAxeViolations(page, 'classic summary');
    await shot(page, { path: `${SHOTS}/${info.project.name}-classic-summary.png`, fullPage: true });
  });

  test('double taps on Submit and Next never skip a question', async ({ page }) => {
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    // Move to the first question with a Submit button, so it can be double-clicked directly.
    for (let i = 0; i < 5 && (await questionHeading(page).innerText()).trim() === 'Location'; i += 1) {
      await answerByKeyboard(page);
      await next(page);
    }
    const before = await page.locator('.progress-pill').getAttribute('aria-label');
    await beginAnswer(page);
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
    // Straight back in (WM, 13 Dec 2026): no window, no question asked.
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', label!);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Games offers the same round too.
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /^Free Practice.*In progress\. Question 2 of/ })).toBeVisible();
  });
});

/** Plays the five questions of whatever round is on screen, by keyboard. */
const playFive = async (page: Page): Promise<string[]> => {
  const seen: string[] = [];
  for (let i = 0; i < 5; i += 1) {
    seen.push(await answerByKeyboard(page));
    await next(page);
  }
  return seen;
};

test.describe('daily', () => {
  test('one shared puzzle, one attempt, a spoiler-free share card, and Home shows the result', async ({ page, context, browserName }, info) => {
    // Clipboard permissions are Chromium-only: WebKit rejects them, and a rejected grant breaks axe's new page.
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    // Phones show Share where the browser can share (Safari always can): give Chromium one too, so the
    // summary's buttons are checked with Share in both engines (C5: they must all fit above the tab bar).
    // It keeps what it was given, so the button can be seen to pass the result on.
    if (isPhone(info)) {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'share', { configurable: true, value: async (data: { text: string }) => void ((window as unknown as { shared: string }).shared = data.text) });
      });
    }
    await page.goto('/#/');
    await expect(page.locator('.daily-card .daily-countdown')).toHaveText(/^\d{1,2}:\d{2}:\d{2} left$/);
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(page).toHaveURL(/#\/daily\/world\/\d{4}-\d{2}-\d{2}$/);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    expect(new Set(await playFive(page)).size).toBe(5);

    // Summary with the share card: the marks out of 50, and the name of the result (a perfect day has its time there).
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50\. (Traveller|Explorer|Pathfinder|Navigator|Cartographer|Perfect in \d+:\d\d)$/ })).toBeVisible();
    const share = (await page.locator('.share-text').textContent())!.trim();
    expect(share).toMatch(/^EarthQuiz World (#\d+|preview \d+ \w+) • \d+\/50( in \d+:\d\d)?( • 🔥\d+)?\n[🟡⚪🟤⚫]{5}\nhttp:\/\/localhost:4173\/#\/daily\/world\/\d{4}-\d{2}-\d{2}$/u);
    // No answer from the round may appear in it.
    for (const answer of await page.locator('.answer-row-what').allInnerTexts()) {
      for (const word of answer.split(/[·→,]/).map((w) => w.trim()).filter((w) => w.length > 3 && !/^(Outline|Location|Capital|Population|Area)$/.test(w))) {
        expect(share.toLowerCase()).not.toContain(word.toLowerCase());
      }
    }
    // One button passes the result on, the main one: Share where the browser can share, Copy result where it can't.
    // Never both, and Free Practice is no longer offered here.
    const canShare = await page.evaluate(() => 'share' in navigator);
    if (isPhone(info)) expect(canShare).toBe(true);
    const pass = page.locator('.round-summary .button.primary:visible');
    await expect(pass).toHaveText([canShare ? 'Share' : 'Copy result']);
    await expect(page.getByRole('button', { name: canShare ? 'Copy result' : 'Share', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Play Free Practice' })).toHaveCount(0);
    if (isPhone(info)) {
      await pass.click();
      await expect.poll(() => page.evaluate(() => (window as unknown as { shared?: string }).shared)).toBe(share);
    }
    // Where the browser can't share: a tab without it has Copy result in Share's place, and it copies.
    const plain = await context.newPage();
    await plain.addInitScript(() => {
      delete (Navigator.prototype as unknown as { share?: unknown }).share;
    });
    await plain.goto(`${page.url()}/play`);
    await expect(plain.locator('.share-text')).toHaveText(share);
    await expect(plain.locator('.round-summary .button.primary:visible')).toHaveText(['Copy result']);
    await expect(plain.getByRole('button', { name: 'Share', exact: true })).toHaveCount(0);
    await plain.getByRole('button', { name: 'Copy result' }).click();
    await expect(plain.locator('.share-status')).toContainText(/Copied|copy it/);
    await plain.close();
    await expectSummaryFits(page, 'daily summary');
    await expectNoAxeViolations(page, 'daily summary');
    await shot(page, { path: `${DAILY_SHOTS}/${info.project.name}-daily-summary.png`, fullPage: true });

    // One attempt: coming back with /play shows the result, not the questions.
    await page.goto(`${page.url()}/play`);
    await expect(page.locator('.share-text')).toBeVisible();
    await expect(page.locator('.quiz-card form')).toHaveCount(0);

    // Games shows today's score and offers the result, not another go. The five marks are on the scorecard it opens,
    // and are read out here (WM, 25 Dec 2026).
    await page.goto('/#/');
    const played = page.getByRole('button', { name: /^Scorecard\. See answers and share/ });
    await expect(played).toBeVisible();
    await expect(played.locator('.daily-go')).toHaveText('Scorecard');
    await expect(played).toHaveAccessibleName(/Answers: (\d+ out of 10[^;]*; ){4}\d+ out of 10/);
    await expect(page.locator('.daily-card .score-chip')).toHaveCount(0);
    await expectNoAxeViolations(page, 'home after the daily');
    await shot(page, { path: `${DAILY_SHOTS}/${info.project.name}-home-daily-done.png`, fullPage: true });
  });

  test('leaving mid-Daily keeps it: Home offers to resume at the same question', async ({ page }, info) => {
    await page.goto('/#/');
    await shot(page, { path: `${DAILY_SHOTS}/${info.project.name}-home.png`, fullPage: true });
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    await next(page);
    const label = await page.locator('.progress-pill').getAttribute('aria-label');
    // The header's ← is the only way out: no Leave or Quit button under the question (WM, 11 Dec 2026).
    await expect(page.getByRole('button', { name: /Leave for now|Quit round/ })).toHaveCount(0);
    // It asks first, and the Daily's one go can't be quit (WM, 13 Dec 2026).
    await page.getByRole('button', { name: 'Leave this round' }).click();
    await expect(page.getByRole('dialog', { name: 'Leave this round?' }).getByRole('button')).toHaveText(['Keep playing', 'Save and leave']);
    await page.getByRole('button', { name: 'Save and leave' }).click();
    await page.getByRole('button', { name: /^Resume today’s challenge/ }).click();
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', label ?? '');
  });

  test('the China Daily is a different puzzle with its own link', async ({ page }) => {
    await page.goto('/#/china');
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(page).toHaveURL(/#\/daily\/china\//);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
  });

  test('a future or malformed date falls back to today', async ({ page }) => {
    // The link's dialog offers today's Daily (WM, 10 Dec 2026: no intro screen); the URL shows the day actually played.
    const today = new Date().toISOString().slice(0, 10);
    await page.goto('/#/daily/world/2999-01-01');
    await expect(page.getByRole('dialog', { name: 'Today’s Daily' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#/daily/world/${today}$`));
    await page.goto('/#/daily/world/not-a-date');
    await expect(page.getByRole('dialog', { name: 'Today’s Daily' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`#/daily/world/${today}$`));
  });
});

test.describe('pinpoint', () => {
  test('choose which countries from Home; a link’s region is named in the window; play five map questions, see your best, play again', async ({ page }, info) => {
    // On the flat map: five globe questions took 50 s here, drawn in software. The globe has its own tests,
    // two questions in a row included (phase 3c below).
    await page.addInitScript(() => {
      if (localStorage.length === 0)
        localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true, surfaces: { pinpoint: 'flat' } } }));
    });
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Pinpoint/ }).click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/all$/);
    // The difficulty is chosen in the window before the round (WM, 13 Dec 2026): Easy, Normal or Hard (WM, 28 Dec 2026).
    const window = page.getByRole('dialog', { name: 'Pinpoint Find countries on the map' });
    await expect(window.getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Region Whole world▾', 'Play']);
    await window.getByRole('button', { name: 'Normal', exact: true }).click();
    await expect(page).toHaveURL(/#\/pinpoint\/world\/hard\/all$/);
    await expect(window.getByRole('button', { name: 'Normal', exact: true })).toHaveAccessibleDescription('All 212 countries and territories.');
    // The region is on one row under the difficulties, which opens a list (WM, 30 Dec 2026; e2e/region.spec.ts): the
    // window has no menu, and one label.
    await expect(page.locator('.intro-setup .results-label')).toHaveText(['Difficulty']);
    await expect(page.getByRole('dialog').getByRole('combobox')).toHaveCount(0);
    await expectNoAxeViolations(page, 'pinpoint setup');
    await shot(page, { path: `${PIN_SHOTS}/${info.project.name}-pinpoint-setup.png`, fullPage: true });

    // From the Passport or a public page, one region: the window's title says so, and the count is its own; so does
    // the round's result, where the whole map's says "World" (WM, 30 Dec 2026). A link
    // from before 28 Dec 2026 to "All but the smallest", which Pinpoint no longer has, opens at Normal.
    await page.goto('/#/pinpoint/world/medium/africa');
    await expect(page.getByRole('dialog', { name: 'Pinpoint Find countries in Africa' })).toContainText('Five countries, one at a time.');
    await expect(page.getByRole('button', { name: 'Normal', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Normal', exact: true })).toHaveAccessibleDescription('All 52 countries.'); // Africa has no territory among them
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    const seen = await playFive(page);
    expect(seen).toEqual(['Location', 'Location', 'Location', 'Location', 'Location']);
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50$/ })).toBeVisible();
    await expect(page.locator('.quiz-card .eyebrow').first()).toHaveText('Pinpoint complete · Normal · Africa');
    await expect(page.getByText(/Your best at this difficulty|New best at this difficulty/)).toBeVisible();
    await expectSummaryFits(page, 'pinpoint summary');
    await expectNoAxeViolations(page, 'pinpoint summary');
    await shot(page, { path: `${PIN_SHOTS}/${info.project.name}-pinpoint-summary.png`, fullPage: true });

    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(questionHeading(page)).toHaveText('Location');
  });

  test('Hard, with no borders: the flat map is land and sea until each answer is in; its round ends like any other, and China opens at a level of its own (WM, 24 Dec 2026)', async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.length === 0)
        localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true, surfaces: { pinpoint: 'flat' } } }));
    });
    await page.goto('/#/pinpoint/world/easy/all');
    await page.getByRole('button', { name: 'Hard', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Hard', exact: true })).toHaveAccessibleDescription('No borders: the 159 joined to another.');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    /**
     * How many colours the countries and the grey land are filled and edged with, how many small places are circled, and
     * how many of those circles have a stretch in the dark line that shows on land.
     */
    const drawn = () =>
      page.evaluate(() => {
        const colours = [...document.querySelectorAll('.country-shape, .context-shape')].flatMap((shape) => [getComputedStyle(shape).fill, getComputedStyle(shape).stroke]);
        return [new Set(colours).size, document.querySelectorAll('.small-place').length, document.querySelectorAll('.small-place:has(.on-land)').length > 0];
      });
    await expect.poll(drawn, 'one land, and the circles of islands only, none of them marked on the land').toEqual([1, 36, false]);
    expect(await answerByKeyboard(page)).toBe('Location');
    // Land, its lines, the grey and the answer; Andorra, Liechtenstein, Monaco and San Marino have their circles back.
    await expect.poll(drawn, 'all of it, with the answer').toEqual([4, 40, true]);
    await next(page);
    await expect.poll(drawn, 'and gone again for the next question').toEqual([1, 36, false]);
    for (let i = 1; i < 5; i += 1) {
      await answerByKeyboard(page);
      await next(page);
    }
    await expect(page.locator('.quiz-card .eyebrow').first()).toHaveText('Pinpoint complete · Hard · World');
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
    await expect(page).toHaveURL(/#\/pinpoint\/china\/easy\/all$/);
    await page.goto('/#/pinpoint/china/borderless/all');
    await expect(page.getByRole('button', { name: 'Easy', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Pinpoint/ }).click();
    await expect(page.getByRole('button', { name: 'Hard', exact: true }), 'remembered for the World').toHaveAttribute('aria-pressed', 'true');
  });

  test('flat map: in a round the small places’ circles show on land, dark there and light on the sea; over the answer, in the colour of its edge (WM, 28 Dec 2026)', async ({ page }) => {
    await page.addInitScript(() => {
      if (localStorage.length === 0)
        localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true, surfaces: { pinpoint: 'flat' } } }));
    });
    await pinpointOn(page, 'CHE', 'Switzerland');
    /** For each circle, what its stretches lie over; and the colours those are drawn in. */
    const circles = () =>
      page.evaluate(() => {
        const kind = (path: Element): string => ['on-land', 'on-target', 'highlight'].find((name) => path.classList.contains(name)) ?? 'sea';
        const kinds = [...document.querySelectorAll('.small-place')].map((circle) => [...new Set([...circle.querySelectorAll('path')].map(kind))].sort().join());
        const stroke = (selector: string): string | null => {
          const path = document.querySelector(selector);
          return path && getComputedStyle(path).stroke;
        };
        const tally = (wanted: string): number => kinds.filter((found) => found === wanted).length;
        return {
          circles: kinds.length,
          land: tally('on-land'),
          landAndSea: tally('on-land,sea'),
          sea: tally('sea'),
          answer: kinds.filter((found) => found.includes('on-target')).length,
          strokes: [stroke('.small-place-ring.on-land'), stroke('.small-place-ring:not(.on-land, .on-target, .highlight)'), stroke('.small-place-ring.on-target')],
        };
      });
    const colourOf = (name: string): Promise<string> =>
      page.evaluate((token) => {
        const probe = document.body.appendChild(document.createElement('i'));
        probe.style.color = `var(${token})`;
        const { color } = getComputedStyle(probe);
        probe.remove();
        return color;
      }, name);
    const before = await circles();
    // Andorra's and Liechtenstein's are on land all the way round: in the light line those two could not be seen.
    expect(before.land, 'Andorra’s and Liechtenstein’s, on land all the way round').toBe(2);
    expect(before.landAndSea, 'those that touch a coast, Monaco’s and Singapore’s among them').toBeGreaterThan(4);
    expect(before.sea, 'and those far out at sea').toBeGreaterThan(10);
    expect(before.land + before.landAndSea + before.sea, 'which is all of them: nothing marks the answer').toBe(before.circles);
    expect(before.strokes).toEqual([await colourOf('--color-land-line'), await colourOf('--color-on-ocean'), null]);
    expect(await answerByKeyboard(page)).toBe('Location');
    // Switzerland is filled in the answer's colour; Liechtenstein's circle crosses it in the colour of its edge.
    await expect.poll(async () => (await circles()).answer).toBe(1);
    const after = await circles();
    expect(after.circles).toBe(before.circles);
    expect(after.strokes[2]).toBe(await colourOf('--color-target-edge'));
  });

  test('a link’s small region gives a shorter round (China Northeast: three provinces); China asks in Chinese, by short names, or in English; an old Larger only link plays', async ({ page }) => {
    await page.goto('/#/pinpoint/china/hard/northeast');
    await expect(page.getByRole('dialog', { name: 'Pinpoint Find places in the Northeast region' })).toContainText('Three places, one at a time.');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    for (let i = 0; i < 3; i += 1) {
      // China's Short names asks in Chinese (WM, 11 Dec 2026).
      const asked = page.locator('.prompt .prompt-chinese');
      await expect(asked).toHaveText(/^\p{Script=Han}+$/u);
      if (i === 0) {
        await expectNoAxeViolations(page, 'pinpoint China, Short names');
        // All three places are in the round, so there is none to ask instead: left by a refresh, it counts as
        // skipped (WM, 20 Dec 2026), still put the same way.
        const before = await asked.innerText();
        await page.reload();
        await expect(asked).toHaveText(before);
        await expect(page.locator('.away-note')).toHaveText('You were away, so this question counts as skipped.');
        await page.getByRole('button', { name: 'Next question →' }).click();
        continue;
      }
      expect(await answerByKeyboard(page)).toBe('Location');
      await next(page);
    }
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 30$/ })).toBeVisible();
    await page.goto('/#/pinpoint/china/medium/all/play');
    await expect(page.locator('.prompt-chinese')).toHaveText(/(省|市|区)$/); // the full name
    await page.goto('/#/pinpoint/china/easy/larger');
    await expect(page.getByRole('dialog', { name: 'Pinpoint Find the larger provinces' })).toContainText('Five provinces, one at a time.');
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.prompt')).toHaveText(/^Drop your pin on [A-Z]/);
    await expect(page.locator('.prompt-chinese')).toHaveCount(0);
  });
});

test.describe('learn', () => {
  test('China: a tapped province is shown whole, big or small, with its neighbours (WM, 11 Dec 2026)', async ({ page }) => {
    const zoom = async () => {
      const [, , w] = (await page.locator('.world-map').getAttribute('viewBox'))!.split(' ').map(Number);
      return 720 / w;
    };
    await page.goto('/#/learn/china');
    const box = (await page.locator('.world-map').boundingBox())!;
    await page.mouse.click(box.x + box.width * 0.2, box.y + box.height * 0.42); // Xinjiang, and the map shrinks for its details
    await expect(page).toHaveURL(/#\/learn\/china\/CN-XJ$/);
    for (const id of ['CN-XJ', 'CN-XZ', 'CN-NM', 'CN-AH', 'CN-HK']) {
      await page.goto(`/#/learn/china/${id}`);
      await expect(async () => {
        const map = (await page.locator('.world-map').boundingBox())!;
        const shape = (await page.locator('.country-shape.highlight').boundingBox())!;
        expect(shape.x >= map.x - 1 && shape.y >= map.y - 1, `${id} cut off top or left`).toBe(true);
        expect(shape.x + shape.width <= map.x + map.width + 1 && shape.y + shape.height <= map.y + map.height + 1, `${id} cut off bottom or right`).toBe(true);
        expect(shape.width, `${id} not over-magnified`).toBeLessThan(map.width * 0.6);
      }).toPass({ timeout: 5000 });
    }
    expect(await zoom()).toBeGreaterThan(3.5); // Hong Kong: close in
  });

  test('search, choose a place, follow a neighbour; screen-reader path via the list', async ({ page }, info) => {
    test.setTimeout(180_000); // the 3D globe renders in software in headless Chromium: slow under parallel load
    await page.goto('/#/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Learn' }).click();
    await expect(page).toHaveURL(/#\/learn\/world$/);
    await page.getByRole('searchbox', { name: /Search/ }).fill('vientiane');
    await expect(page.locator('.place-option')).toHaveCount(1);
    await page.locator('.place-option', { hasText: 'Laos' }).click();
    await expect(page).toHaveURL(/#\/learn\/world\/LAO$/);
    // Tap to name (Phase 4): the heading under the map names the place and its capital.
    const heading = page.getByRole('heading', { level: 2, name: /^Laos/ });
    await expect(heading).toBeFocused();
    await expect(heading).toContainText('Vientiane');
    await expect(page.locator('.fact-lines')).toContainText('Landlocked');
    await expect(page.locator('.fact-lines .source').first()).not.toBeEmpty();
    await expectNoAxeViolations(page, 'learn');
    await shot(page, { path: `${LEARN_SHOTS}/${info.project.name}-learn-laos.png`, fullPage: true, settle: 2500 }); // after the fly-to

    await page.locator('.neighbours').getByRole('button', { name: 'Thailand' }).click();
    await expect(page).toHaveURL(/#\/learn\/world\/THA$/);
    await expect(page.getByRole('heading', { level: 2, name: /^Thailand/ })).toBeFocused();
  });

  test('China: the Albers map, the Chinese name, neighbours including the SARs', async ({ page }, info) => {
    // FIXME (Wave 2 C2, new item): in WebKit at 390×664, axe reads the place heading, its Chinese name and
    // its capital (#place-heading, .place-local, .learn-capital) against the map's dark ocean (#1d2b3a,
    // 1.09:1 and 2.32:1). On screen they sit on paper: the ocean <rect> is clipped by the SVG, but its box
    // reaches under the heading, and the .world-map-wrap box (366 px) is taller than its SVG (306 px).
    // Fix in the Learn map layout, then drop this line.
    test.fixme(info.project.name === 'phone-webkit', 'axe color-contrast: Learn China heading over the map box in WebKit');
    await page.goto('/#/learn/china/CN-GD');
    await expect(page.getByRole('heading', { level: 2, name: /Guangdong/ })).toBeVisible();
    await expect(page.locator('.place-local')).toHaveText(/广东/);
    await expect(page.locator('.world-map').first()).toBeVisible();
    await expect(page.locator('.neighbours').getByRole('button', { name: 'Hong Kong' })).toBeVisible();
    await expectNoAxeViolations(page, 'learn china');
    await shot(page, { path: `${LEARN_SHOTS}/${info.project.name}-learn-china.png`, fullPage: true });
  });
});

test.describe('review', () => {
  test('misses come back for Review days later; a finished Review keeps the streak', async ({ page }, info) => {
    test.setTimeout(240_000);
    await page.clock.install({ time: new Date('2026-12-01T09:00:00Z') });
    await page.goto('/#/review/world');
    await expect(page.getByRole('heading', { name: 'Nothing to review right now' })).toBeVisible();
    await expectNoAxeViolations(page, 'review empty');

    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playFive(page); // most of these answers are wrong, so their places are scheduled to come back soon
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50$/ })).toBeVisible();

    await page.clock.setSystemTime(new Date('2026-12-03T09:00:00Z'));
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /^Review\s*\d+ places? due/ })).toBeVisible();
    await shot(page, { path: `${REVIEW_SHOTS}/${info.project.name}-home-review.png`, fullPage: true });
    await page.getByRole('button', { name: /^Review/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click(); // its start screen first (13 Dec 2026)
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    const total = Number((await page.locator('.progress-pill').getAttribute('aria-label'))?.match(/of (\d+)/)?.[1]);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(5);
    for (let i = 0; i < total; i += 1) {
      await answerByKeyboard(page);
      await next(page);
    }
    await expect(page.locator('.quiz-card .eyebrow').first()).toContainText('Review');
    await expectSummaryFits(page, 'review summary');
    await expectNoAxeViolations(page, 'review summary');
    await shot(page, { path: `${REVIEW_SHOTS}/${info.project.name}-review-summary.png`, fullPage: true });
    await page.goto('/#/results/world/streak');
    await expect(page.locator('.streak-figures dd').first()).toContainText('1 day');
  });
});

test.describe('silhouette', () => {
  test('guess with distance, direction and proximity; give up reveals; a refresh brings a new outline; summary', async ({ page }, info) => {
    test.setTimeout(180_000);
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Silhouette/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click(); // its start screen first (13 Dec 2026)
    await expect(page.getByRole('heading', { name: /Which country is this/ })).toBeVisible();
    await expectNoAxeViolations(page, 'silhouette question');

    // Guess with nothing chosen doesn't use a guess; a made-up name isn't in the list.
    await page.waitForTimeout(400);
    await page.getByRole('button', { name: 'Guess', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.locator('#silhouette-error')).toBeEmpty();
    await expect(page.locator('.guess-table')).toHaveCount(0);
    await page.locator('.name-picker-field').first().click();
    await (await searchBox(page)).fill('Atlantis');
    await expect(page.getByRole('dialog')).toContainText('No matches');
    await expectNoAxeViolations(page, 'silhouette place picker');
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();

    // Picked but not sent: Guess names the place and is the main button, on the right. Give up asks once more first.
    await pickPlace(page, 'Brazil', false);
    await expectMainOnRight(page.getByRole('button', { name: 'Guess Brazil', exact: true }), page.getByRole('button', { name: 'Give up', exact: true }));
    await page.getByRole('button', { name: 'Give up', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Give up?', exact: true })).toBeVisible();
    await expect(page.locator('.guess-form')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Give up', exact: true })).toBeVisible({ timeout: 6000 }); // it lapses

    // Two real guesses: unless one is right, each row shows km, a direction and a proximity.
    for (const name of ['Brazil', 'Japan']) {
      if (await page.locator('.guess-form').count() === 0) break;
      await pickPlace(page, name);
    }
    await expect(page.locator('.guess-table tbody tr').first()).toBeVisible();
    await shot(page, { path: `${SIL_SHOTS}/${info.project.name}-silhouette-guesses.png`, fullPage: true });

    // Refresh mid-round (WM, 20 Dec 2026): an outline not yet named is replaced, and the guesses used stay used.
    // (One of those two may have been it: then it stays, as answered.)
    const used = await page.locator('.guess-table tbody tr').count();
    const named = (await page.locator('.guess-form').count()) === 0;
    await page.reload();
    if (named) await expect(page.locator('.guess-table tbody tr')).toHaveCount(used);
    else {
      await expect(page.locator('.away-note')).toContainText('here’s a new outline');
      await expect(page.locator('.guess-table')).toHaveCount(0);
      await expect(page.locator('.quiz-card .eyebrow').first()).toHaveText(`Guess ${used + 1} of 6`);
      await page.waitForTimeout(500); // past the double-tap guard
      await pickPlace(page, 'Brazil'); // a guess of its own, for its row in the summary to tell of
    }

    for (let i = 0; i < 5; i += 1) {
      if (await page.locator('.guess-form').count()) { await page.getByRole('button', { name: 'Give up', exact: true }).click(); await page.getByRole('button', { name: 'Give up?', exact: true }).click(); }
      if (i === 4) {
        // The last outline gets its reveal too, then "See results" (Gate 2, R5-3).
        await expect(page.locator('.feedback')).toBeVisible();
        await expect(page.locator('main [role="status"]').filter({ hasText: /It was/ }).first()).toBeAttached();
        await page.getByRole('button', { name: 'See results' }).click();
        break;
      }
      await expect(page.locator('.feedback')).toBeVisible();
      if (i === 0) await shot(page, { path: `${SIL_SHOTS}/${info.project.name}-silhouette-reveal.png`, fullPage: true });
      const next = page.getByRole('button', { name: 'Next outline →' });
      if (await next.count()) await next.click();
    }
    // In marks: ten an outline (since 23 Dec 2026; it was "/ 25,000").
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 50\. \d of 5 solved$/ })).toBeVisible();
    await expect(page.getByRole('progressbar', { name: /Progress to level/ })).toBeVisible();
    await expectSummaryFits(page, 'silhouette summary');
    // A row for each outline, as in Free Practice (WM, 16 Dec 2026); a tap says which places were guessed.
    const rows = page.locator('.answer-rows').getByRole('button');
    await expect(rows).toHaveCount(5);
    await expect(rows.first()).toHaveAccessibleName(/^\d+ out of 10, (gold|silver|bronze|no medal|miss)\. .+ · (\d guess(es)?|not solved)$/);
    await rows.first().click();
    await expect(page.getByRole('dialog').locator('dt').first()).toHaveText(/^Your guess(es)?$/);
    await expect(page.getByRole('dialog').locator('dd').last()).not.toBeEmpty();
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expectNoAxeViolations(page, 'silhouette summary');
    await shot(page, { path: `${SIL_SHOTS}/${info.project.name}-silhouette-summary.png`, fullPage: true });
  });
});

/** Size Off's results, by the name of their heading: "Round complete: 7 in a row. Your best: 9". */
const chainResults = (page: Page) => page.getByRole('heading', { name: /^Round complete: \d+ in a row/ });
/** They draw the chain: a link for each right answer, then the broken one (unless it is a new best), all inside the picture. */
const expectChainDrawn = async (page: Page): Promise<number> => {
  const length = Number(await chainResults(page).locator('.summary-score').innerText());
  // A new best ends whole: no broken link (WM, 21 Dec 2026).
  const broken = (await page.locator('.badge-record').count()) ? 0 : 1;
  await expect(page.locator('.chain-links > g')).toHaveCount(length + broken);
  await expect(page.locator('.chain-break')).toHaveCount(broken);
  // It builds up link by link, and is soon done however long it is.
  await expect.poll(() => page.locator('.chain-links').evaluate((svg) => svg.getAnimations({ subtree: true }).length), { timeout: 4_000 }).toBe(0);
  const cut = await page.locator('.chain-links').evaluate((svg) => {
    const box = svg.getBoundingClientRect();
    return [...svg.querySelectorAll('path')].filter((path) => {
      const r = path.getBoundingClientRect();
      return r.left < box.left - 0.5 || r.right > box.right + 0.5 || r.top < box.top - 0.5 || r.bottom > box.bottom + 0.5;
    }).length;
  });
  expect(cut, `chain of ${length}: links cut off`).toBe(0);
  return length;
};

test.describe('bigger or smaller', () => {
  test('the chain builds up link by link; with reduced motion it is simply there', async ({ page }) => {
    for (const reducedMotion of ['no-preference', 'reduce'] as const) {
      await page.emulateMedia({ reducedMotion });
      await page.goto('/#/bigger/china/play');
      for (;;) {
        await expect(page.locator('.pair-option')).toHaveCount(2);
        await page.waitForTimeout(450); // past the double-tap guard
        await page.keyboard.press('1');
        await expect(page.locator('.pair-value')).toHaveCount(2);
        const over = (await page.locator('.pair-window.miss').count()) > 0;
        await page.waitForTimeout(400); // and on Next
        if (over) break;
        await page.keyboard.press('Enter');
      }
      // Read in the moment the results appear.
      const moving = await page.evaluate(async () => {
        document.querySelector<HTMLElement>('.pair-answer .button.primary')!.click();
        while (!document.querySelector('.chain-links')) await new Promise(requestAnimationFrame);
        return document.querySelector('.chain-links')!.getAnimations({ subtree: true }).length;
      });
      if (reducedMotion === 'reduce') expect(moving).toBe(0);
      else expect(moving).toBeGreaterThan(1);
      await expectChainDrawn(page);
      await page.goto('about:blank');
    }
  });

  test('a chain of any length is drawn whole, and the results still fit', async ({ page }) => {
    test.setTimeout(180_000);
    const KEY = 'geofusion-bigger-chain';
    for (const length of [0, 8, 13, 30, 90]) {
      await page.goto('about:blank'); // off the last results, so a new chain starts
      await page.goto('/#/bigger/china/play');
      // The chain under way, made that long; then one wrong answer ends it (a right one: set it back, try the next pair).
      for (;;) {
        await expect(page.locator('.pair-option')).toHaveCount(2);
        await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key) !== null, KEY)).toBe(true);
        await page.evaluate(([key, chain]) => sessionStorage.setItem(key as string, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(key as string)!), chain, choice: null })), [KEY, length]);
        await page.goto('about:blank');
        await page.goto('/#/bigger/china/resume');
        await expect(page.locator('.pair-option')).toHaveCount(2);
        await page.waitForTimeout(450); // past the double-tap guard
        await page.keyboard.press('1');
        await expect(page.locator('.pair-value')).toHaveCount(2);
        const over = (await page.locator('.pair-window.miss').count()) > 0;
        await page.waitForTimeout(400); // and on Next
        await page.keyboard.press('Enter');
        if (over) break;
      }
      expect(await expectChainDrawn(page)).toBe(length);
      await expectSummaryFits(page, `chain of ${length}`);
    }
  });

  test('a pair left without an answer is dealt again on return: after a reload, and after the page was hidden over three seconds', async ({ page }) => {
    const KEY = 'geofusion-bigger-chain';
    const saved = (): Promise<{ chain: number; aId: string; bId: string; barred?: string[] }> => page.evaluate((key) => JSON.parse(sessionStorage.getItem(key)!), KEY);
    await page.goto('/#/bigger/world/play');
    await expect(page.locator('.pair-option')).toHaveCount(2);
    await expect.poll(() => page.evaluate((key) => sessionStorage.getItem(key) !== null, KEY)).toBe(true);
    // A chain of seven, its pair seen and not answered.
    await page.evaluate((key) => sessionStorage.setItem(key, JSON.stringify({ ...JSON.parse(sessionStorage.getItem(key)!), chain: 7 })), KEY);
    const first = await saved();
    await page.goto('about:blank');
    await page.goto('/#/bigger/world/resume');
    await expect(page.locator('.pair-stage .away-note')).toHaveText('You were away, so here’s a new pair.');
    await expect(page.locator('.pair-stage .away-note')).toBeInViewport({ ratio: 1 });
    await expect(page.locator('.chain-bar .sr-only')).toHaveText(/^Chain 7, /); // the chain is kept
    const second = await saved();
    expect(second.chain).toBe(7);
    expect([second.aId, second.bId]).not.toContain(first.aId);
    expect([second.aId, second.bId]).not.toContain(first.bId);
    expect(second.barred).toEqual([first.aId, first.bId]); // and its two places don't come back in this chain
    // Hidden for a moment: nothing changes. Hidden for over three seconds: another pair.
    const hide = (ms: number): Promise<void> =>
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
    await hide(1000);
    expect(await saved()).toEqual(second);
    await hide(3500);
    await expect.poll(async () => (await saved()).barred).toEqual([first.aId, first.bId, second.aId, second.bId]);
    // Once answered, the figures are showing: there is nothing left to protect.
    await page.waitForTimeout(450);
    await page.keyboard.press('1');
    await expect(page.locator('.pair-value')).toHaveCount(2);
    const answered = await saved();
    await hide(3500);
    await page.waitForTimeout(200);
    expect(await saved()).toEqual(answered);
    await expect(page.locator('.pair-answer')).toBeVisible();
    await expect(page.locator('.pair-stage .away-note')).toBeEmpty(); // the figures have its place
  });

  test('China: after a chain of 24, a province against a country, announced by a band that crosses the screen', async ({ page }) => {
    await openSaved(page, '/#/bigger/china/resume', 'geofusion-bigger-chain', { runId: 'e2e-level', v: 1, scope: 'china', chain: 23, aId: 'CN-GD', bId: 'CN-HI', metric: 'population', used: ['CN-GD', 'CN-HI'], choice: null });
    await expect(page.locator('.pair-option')).toHaveCount(2);
    await page.waitForTimeout(450);
    await page.keyboard.press('1'); // Guangdong has more people than Hainan
    await expect(page.locator('.pair-window.right .pair-said strong')).toHaveText('Correct');
    await expect(page.locator('.pair-window.right .pair-said p > span')).toHaveText(/^Guangdong has \d+× as many people as Hainan$/);
    await expect(page.locator('.chain-bar-count')).toHaveText('24');
    await expect(page.locator('.level-band')).toHaveCount(0);
    await expect(page.locator('.level-tag')).toHaveCount(0);
    // The step up is announced as its first pair is dealt, by a band that leaves by itself (WM, 21 Dec 2026): "Level
    // Up", where it said "Level 2" (WM, 28 Dec 2026).
    await page.waitForTimeout(400); // past the double-tap guard on Next
    await page.keyboard.press('Enter');
    await expect(page.locator('.level-band strong')).toHaveText('Level Up');
    await expect(page.locator('.level-band small')).toHaveText('24 in a row');
    await expect(page.locator('.quiz-card > [role="status"]')).toHaveText('Level up: now a province against a country.');
    await expect(page.locator('.level-tag')).toHaveText('Level Up'); // and it stays, beside the chain
    // No answer is taken under the band.
    await page.waitForTimeout(500);
    await page.keyboard.press('1');
    await expect(page.locator('.pair-answer')).toHaveCount(0);
    await expect(page.locator('.level-band')).toHaveCount(0);
    // One with a Chinese name beside it (the province), one without (the country).
    await expect(page.locator('.pair-name')).toHaveCount(2);
    await expect(page.locator('.pair-name .cjk')).toHaveCount(1);
  });

  test('passing the best: the window in gold, confetti that takes no taps, and gold on the chain', async ({ page }) => {
    await page.goto('/about');
    await page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem('geofusion-v3') ?? '{"version":3,"scopes":{"world":{},"china":{}}}') as { bests?: Record<string, number> };
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, savedAt: new Date().toISOString(), bests: { ...store.bests, 'bigger2:china': 4 } }));
    });
    await openSaved(page, '/#/bigger/china/resume', 'geofusion-bigger-chain', { runId: 'e2e-best', v: 1, scope: 'china', chain: 4, aId: 'CN-GD', bId: 'CN-HI', metric: 'population', used: ['CN-GD', 'CN-HI'], choice: null });
    await expect(page.locator('.chain-bar-best')).toHaveText('Best 4');
    await page.waitForTimeout(450);
    await page.keyboard.press('1');
    // The window has room for one of the two in large; the new best is in gold beside the chain, and both are read out.
    await expect(page.locator('.pair-window.record .pair-said strong')).toHaveText('Correct · Closer pairs next');
    await expect(page.locator('.quiz-card > [role="status"]')).toContainText(/New best!.*Closer pairs next/);
    await expect(page.locator('.confetti i').first()).toBeAttached();
    expect(await page.locator('.confetti').evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
    await expect(page.locator('.chain-bar-best')).toHaveText('New best');
    await expect(page.locator('.chain-bar-link.record')).toHaveCount(1);
    await page.waitForTimeout(400); // past the double-tap guard on Next
    await page.getByRole('button', { name: 'Next pair →' }).click(); // through the confetti
    await expect(page.locator('.confetti')).toHaveCount(0);
    await expect(page.locator('.pair-answer')).toHaveCount(0);
    await expect(page.locator('.chain-bar-count')).toHaveText('5');

    // A best of 0 (a first answer missed) is passed by the first right answer.
    await page.goto('/about');
    await page.evaluate(() => {
      const store = JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}') as { bests?: Record<string, number> };
      localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, savedAt: new Date().toISOString(), bests: { ...store.bests, 'bigger2:china': 0 } }));
    });
    await openSaved(page, '/#/bigger/china/resume', 'geofusion-bigger-chain', { runId: 'e2e-best-0', v: 1, scope: 'china', chain: 0, aId: 'CN-GD', bId: 'CN-HI', metric: 'population', used: ['CN-GD', 'CN-HI'], choice: null });
    await expect(page.locator('.pair-option')).toHaveCount(2);
    await page.waitForTimeout(450);
    await page.keyboard.press('1');
    await expect(page.locator('.pair-window.record .pair-said strong')).toHaveText('Correct · New best!');
    await expect(page.locator('.confetti i').first()).toBeAttached();
  });

  test('results: a new best ends on a whole link, gold past the old best; otherwise the last link is broken', async ({ page }) => {
    const play = async (best: number): Promise<void> => {
      await page.goto('/about');
      await page.evaluate((top) => {
        const store = JSON.parse(localStorage.getItem('geofusion-v3') ?? '{"version":3,"scopes":{"world":{},"china":{}}}') as { bests?: Record<string, number> };
        localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, savedAt: new Date().toISOString(), bests: { ...store.bests, 'bigger2:china': top } }));
      }, best);
      await openSaved(page, '/#/bigger/china/resume', 'geofusion-bigger-chain', { runId: `e2e-end-${best}`, v: 1, scope: 'china', chain: 6, aId: 'CN-GD', bId: 'CN-HI', metric: 'population', used: ['CN-GD', 'CN-HI'], choice: null });
      await expect(page.locator('.pair-option')).toHaveCount(2);
      await page.waitForTimeout(450);
      await page.keyboard.press('2'); // Hainan: wrong
      await expect(page.locator('.pair-window.miss .pair-said strong')).toHaveText('Incorrect');
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
      await expect(chainResults(page)).toHaveAccessibleName(best > 6 ? `Round complete: 6 in a row. Your best: ${best}` : 'Round complete: 6 in a row');
    };
    await play(4);
    await expect(page.locator('.badge-record')).toBeVisible();
    await expect(page.locator('.chain-break')).toHaveCount(0);
    await expect(page.locator('.chain-links > g')).toHaveCount(6);
    await expect(page.locator('.chain-links > g > .chain-link.record:first-child')).toHaveCount(2); // links 5 and 6
    await expect(page.locator('.confetti i').first()).toBeAttached();
    await expectChainDrawn(page);
    await play(9);
    await expect(page.locator('.badge-record')).toHaveCount(0);
    await expect(page.locator('.chain-break')).toHaveCount(1);
    await expect(page.locator('.chain-links .chain-link.record')).toHaveCount(0);
    await expect(page.locator('.confetti')).toHaveCount(0);
  });

  test('keyboard chain until the first wrong answer; values and true scale only after choosing', async ({ page }, info) => {
    test.setTimeout(180_000);
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Size Off/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click(); // its start screen first (13 Dec 2026)
    await expect(page.getByRole('heading', { name: /Which has more people\?|Which has the larger area\?/ })).toBeVisible();
    await expect(page.locator('.pair-value')).toHaveCount(0); // no figures before choosing
    // A picture says what is compared (WM, 7 Dec 2026): people or area, over each name.
    await expect(page.locator('.pair-option .metric-icon')).toHaveCount(2);
    await expectNoAxeViolations(page, 'bigger question');
    if (isPhone(info)) {
      // Phones (WM, 24 Dec 2026): the chain's length ends the question's line, and each half of the screen has its
      // outline above and its name under it (e2e/size-off.spec.ts has the rest).
      const count = (await page.locator('.chain-bar-count').boundingBox())!;
      const heading = (await page.locator('.pair-head h2').boundingBox())!;
      expect(count.x).toBeGreaterThanOrEqual(heading.x + heading.width);
      expect(count.y).toBeLessThan(heading.y + heading.height);
      const outline = (await page.locator('.pair-outline').first().boundingBox())!;
      const name = (await page.locator('.pair-name').first().boundingBox())!;
      expect(outline.y + outline.height).toBeLessThanOrEqual(name.y + 1);
    }
    await shot(page, { path: `${BIG_SHOTS}/${info.project.name}-bigger-question.png`, fullPage: true });
    // The question and the reveal share one layout: choosing moves and resizes nothing (WM, 7 Dec 2026).
    const cardBoxes = (): Promise<string> =>
      page.evaluate(() =>
        [...document.querySelectorAll('.pair-head, .chain-bar-row, .pair-outline, .pair-window')]
          .map((el) => { const r = el.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(','); })
          .join(' '),
      );
    for (let i = 0; i < 60; i += 1) {
      await page.waitForTimeout(450);
      const before = await cardBoxes();
      await page.keyboard.press('1');
      await expect(page.locator('.pair-value')).toHaveCount(2);
      expect(await cardBoxes()).toBe(before);
      if (i === 0) await shot(page, { path: `${BIG_SHOTS}/${info.project.name}-bigger-reveal.png`, fullPage: true });
      const over = (await page.locator('.pair-window.miss').count()) > 0;
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
      if (over) break;
    }
    await expect(chainResults(page)).toBeVisible();
    await expect(page.getByRole('progressbar', { name: /Progress to level/ })).toBeVisible();
    await expectSummaryFits(page, 'bigger summary');
    await expectChainDrawn(page);
    await expectNoAxeViolations(page, 'bigger summary');
    await shot(page, { path: `${BIG_SHOTS}/${info.project.name}-bigger-summary.png`, fullPage: true });
  });
});

test.describe('sound', () => {
  test('an answer plays a tone, silenced here; the speaker switch turns it off, in Settings too, and stays off after a reload', async ({ page }) => {
    // e2e/fixtures.ts counts the tones the game makes (Web Audio oscillators: no audio files are ever fetched),
    // and mutes them on their way to the speakers.
    type Audio = { oscillators: number; connections: number; muted: number; gains: number[] };
    const audio = (): Promise<Audio> =>
      page.evaluate(() => {
        const a = (window as unknown as { __audio: Omit<Audio, 'gains'> & { gates: GainNode[] } }).__audio;
        return { oscillators: a.oscillators, connections: a.connections, muted: a.muted, gains: a.gates.map((g) => g.gain.value) };
      });
    const tones = async (): Promise<number> => (await audio()).oscillators;
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: /^Size Off/ })).toBeVisible();
    expect(await tones()).toBe(0); // nothing plays on load
    await page.getByRole('button', { name: /^Size Off/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click(); // its start screen first (13 Dec 2026)
    await expect(page.locator('.pair-option').first()).toBeVisible();
    await page.waitForTimeout(450);
    await page.keyboard.press('1');
    await expect(page.locator('.pair-value')).toHaveCount(2);
    await expect.poll(tones).toBeGreaterThan(0);
    // Every connection to the speakers went through a gate, and every gate is silent.
    const heard = await audio();
    expect(heard.connections).toBeGreaterThan(0);
    expect(heard.muted).toBe(heard.connections);
    expect(new Set(heard.gains)).toEqual(new Set([0]));

    const toggle = page.locator('.round-bar').getByRole('button', { name: 'Sound' });
    // Styled: a 44px target with its speaker icon showing (a lost } in shell.css once left a blank box).
    expect((await toggle.boundingBox())!.width).toBeGreaterThanOrEqual(44);
    expect((await toggle.locator('svg').boundingBox())!.width).toBeGreaterThan(10);
    await toggle.click();
    await expect(toggle).toHaveAttribute('aria-pressed', 'false');
    // Play on with sound off (the next pair, or the end of the chain): no more tones.
    const before = await tones();
    await page.getByRole('button', { name: /^(Next pair →|See results)$/ }).click();
    await page.waitForTimeout(500);
    await page.keyboard.press('1');
    await page.waitForTimeout(300);
    expect(await tones()).toBe(before);
    // The choice is kept on this device.
    await page.reload();
    await expect(page.getByRole('button', { name: 'Sound' }).first()).toHaveAttribute('aria-pressed', 'false');
    await page.goto('/#/settings/world');
    await expect(page.getByRole('switch', { name: 'Sound' })).toHaveAttribute('aria-checked', 'false');
  });
});

test.describe('characters', () => {
  test('Learn › Tables (China): large characters, and each 简称 with its pinyin and origin', async ({ page }) => {
    await page.goto('/#/learn/china/tables');
    const row = (place: string) => page.locator('.capitals-table tbody tr').filter({ has: page.getByRole('link', { name: new RegExp(`^${place}`) }) });
    await expect(row('Sichuan').locator('td').nth(1)).toHaveText(/川 \/ 蜀.*chuān \/ shǔ.*State of Shu/);
    await expect(row('Inner Mongolia').locator('td').nth(1)).toContainText('内蒙古 (蒙 on plates)');
    await expect(row('Hong Kong').locator('td').nth(1)).toContainText('港');
    await expect(row('Macau').locator('td').nth(1)).toContainText('澳');
    const size = await row('Sichuan').locator('.table-char').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
    expect(size).toBeGreaterThanOrEqual(28);
    expect(await page.locator('.stats-table-wrap').evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0);
    await expectNoAxeViolations(page, 'China tables');
    await page.goto('/#/learn/world/tables');
    await expect(page.locator('.capitals-table thead th')).toHaveCount(2);
  });

  test('China Home → Characters: Normal asks names, two misses reveal the place, finish ten; Hard asks 简称', async ({ page }, info) => {
    await page.goto('/#/china');
    await page.getByRole('button', { name: /^Characters/ }).click();
    await expect(page).toHaveURL(/#\/characters$/);
    await expectNoAxeViolations(page, 'characters intro');
    await page.getByRole('button', { name: 'Normal', exact: true }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.characters-abbr')).toHaveCount(0);
    await expect(page.locator('.characters-name')).toBeVisible();
    await expectNoAxeViolations(page, 'characters map step');
    const map = page.locator('.world-map').first();
    for (let q = 0; q < 10; q += 1) {
      const box = (await map.boundingBox())!;
      for (let t = 0; t < 2; t += 1) {
        await page.waitForTimeout(300); // past the double-click guard
        // Bottom-left corner: open sea, clear of the sticky prompt.
        await page.mouse.click(box.x + 6, box.y + box.height - 6);
      }
      await expect(page.locator('.characters-feedback')).toContainText('This is');
      if (q === 0) await shot(page, { path: `${CHAR_SHOTS}/${info.project.name}-characters-answer.png`, fullPage: true });
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.getByRole('button', { name: q < 9 ? 'Next' : 'See results' }).click();
    }
    await expect(page.getByText('Characters complete')).toBeVisible();
    // A row for each, as in every game (WM, 16 Dec 2026): the place in both languages and how it went.
    const rows = page.locator('.answer-rows').getByRole('button');
    await expect(rows).toHaveCount(10);
    // (Its mark in its disc, then the same in words for a screen reader.)
    for (const text of await rows.allInnerTexts()) expect(text.replace(/\s+/g, ' ')).toMatch(/^0 0 out of 10, miss\. .+ · \p{Script=Han}+ · not found ›$/u);
    await rows.first().click();
    const detail = page.getByRole('dialog');
    await expect(detail.locator('dt')).toHaveText(['You tapped', 'Answer', /^简称/].slice(0, await detail.locator('dt').count()));
    await expect(detail.locator('dd').first()).toHaveText('Outside China, outside China');
    await expect(detail.locator('dd [lang="zh-Hans"]').first()).toHaveText(/\p{Script=Han}/u);
    await detail.getByRole('button', { name: 'Close' }).click();
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 390, height: 664 });
    expect(await page.locator('.answer-rows').evaluate((el) => el.scrollHeight - el.clientHeight), 'no row out of sight').toBeLessThanOrEqual(1);
    await page.setViewportSize(size);
    await expectSummaryFits(page, 'characters summary');
    await expectNoAxeViolations(page, 'characters summary');
    await shot(page, { path: `${CHAR_SHOTS}/${info.project.name}-characters-summary.png`, fullPage: true });
    // The way to the other difficulty is the window, as in every game (it was a button, "Try short names").
    await expect(page.locator('.quiz-card > .actions-row').getByRole('button')).toHaveText(['Play again', 'Change difficulty', /^Study /]);
    await page.getByRole('button', { name: 'Change difficulty' }).click();
    const window = page.getByRole('dialog', { name: /^Characters / });
    await expect(window.getByRole('group', { name: 'Difficulty' }).getByRole('button', { pressed: true })).toHaveText('Normal');
    await window.getByRole('button', { name: 'Hard', exact: true }).click();
    await window.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.characters-abbr')).toHaveText(/^\p{Script=Han}$/u);
  });
});

test.describe('results', () => {
  /** A seven-day streak and its freeze, last played `ago` days ago. */
  const weekUntil = async (page: Page, ago: number): Promise<void> => {
    await page.addInitScript((last) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      const back = (n: number) => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10);
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({
          version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, xp: 450, xpCurve: 2,
          streakBase: { days: 0, lastDay: null, freezes: 0 },
          streakDays: Array.from({ length: 7 }, (_, i) => back(last + 6 - i)),
          streak: { days: 7, lastDay: back(last), freezes: 1 },
        }),
      );
    }, ago);
  };

  test('a freeze covering yesterday shows at once, the "?" explains it, and the Daily says it saved the streak', async ({ page }) => {
    // A Wednesday in the middle of a month: the nine days this is about are all on the calendar's page.
    await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
    await weekUntil(page, 2);
    await page.goto('/#/results/world/streak');
    // The streak is in the Daily's part, over the calendar (WM, 27 Dec 2026).
    const card = page.locator('section.results-daily');
    const snowed = card.locator('.past-day:has(.past-freeze)');
    await expect(card.locator('.streak-today')).toHaveText('A freeze is covering yesterday. Play today’s Daily or a Review to keep your streak.');
    await expect(card.locator('.streak-figures dd').first()).toContainText('7 days');
    await expect(card.locator('.streak-figures')).toContainText('1 of 2');
    await expect(card.locator('.streak-figures')).toContainText('1 in use');
    // Yesterday in the calendar: a snowflake, and "Covered by a freeze" in its name. The seven days before it have the band.
    await expect(snowed).toHaveCount(1);
    await expect(snowed).toHaveAccessibleName('15 December: play. Covered by a freeze');
    await expect(card.locator('.past-day.counted')).toHaveCount(7);
    await expect(card.locator('.past-day.counted').first()).toHaveAccessibleName('8 December: play. Counted for your streak');
    await card.getByRole('button', { name: 'How freezes work' }).click();
    const sheet = page.getByRole('dialog', { name: 'Freezes' });
    await expect(sheet).toContainText('Every 7 days you play in a streak earns a freeze. You can hold 2.');
    await expect(sheet).toContainText('League streaks don’t use freezes.');
    await expectNoAxeViolations(page, 'results-freezes-help');
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toBeHidden();

    await page.goto('/#/');
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await playFive(page);
    await expect(page.locator('.freeze-note')).toHaveText('A freeze saved your streak');
    await expectSummaryFits(page, 'daily summary with a freeze');
    await expectNoAxeViolations(page, 'daily summary with a freeze');

    await page.goto('/#/results/world/streak');
    await expect(card.locator('.streak-today')).toHaveText('Today counts: done.');
    await expect(card.locator('.streak-figures')).toContainText('0 of 2');
    await expect(card.locator('.streak-figures')).not.toContainText('in use');
    await expect(snowed).toHaveCount(1);
    // Today's Daily, just played: its score, and the band for the streak.
    await expect(card.locator('.past-day.counted')).toHaveCount(8);
    await expect(card.locator('.past-day.today')).toHaveAccessibleName(/^16 December, today: \d+ out of 50\. Counted for your streak\. See answers$/);
  });

  test('a streak that has ended still shows the freeze it kept', async ({ page }) => {
    await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
    await weekUntil(page, 3);
    await page.goto('/#/results/world/streak');
    const card = page.locator('section.results-daily');
    await expect(card.locator('.streak-figures dd').first()).toContainText('0 days');
    await expect(card.locator('.streak-figures')).toContainText('1 of 2');
    await expect(card.locator('.streak-figures')).not.toContainText('in use');
    // The seven days it ran still have their band; the two missed since have no snowflake.
    await expect(card.locator('.past-day.counted')).toHaveCount(7);
    await expect(card.locator('.past-freeze')).toHaveCount(0);
  });

  test('Results opens at Level or at the streak from its address; history and skills in text', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 864e5).toISOString().slice(0, 10);
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({
          version: 3,
          savedAt: new Date().toISOString(),
          scopes: { world: { dimensions: { capital: { attempts: 4, totalScore: 16_000, bestScore: 5000 } }, bestRoundScore: 18_000 }, china: {} },
          xp: 450,
          xpCurve: 2,
          streakBase: { days: 0, lastDay: null, freezes: 0 },
          streakDays: [yesterday, today],
          streak: { days: 2, lastDay: today, freezes: 0 },
          history: [
            { at: new Date(Date.now() - 864e5).toISOString(), scope: 'world', mode: 'bigger', score: 7, xp: 70, note: '7 in a row' },
            { at: new Date().toISOString(), scope: 'world', mode: 'classic', score: 18_000, max: 25_000, xp: 180 },
          ],
        }),
      );
    });
    await page.goto('/#/results/world/level');
    await expect(page.getByRole('heading', { name: 'Level', level: 2 })).toBeFocused();
    // Total XP, the last 7 and 30 days; no "to level" box and no XP rules (WM, 9 Dec 2026).
    const stats = page.locator('section[aria-labelledby="results-level"] .results-stats');
    await expect(stats).toContainText('450');
    await expect(stats.locator('dt')).toHaveText(['Total XP', 'Last 7 days', 'Last 30 days']);
    await expect(stats.locator('dd').nth(2)).toHaveText('+250');
    await expect(page.locator('main')).not.toContainText('The Daily earns the most XP');
    // How a freeze is earned is behind the "?" under the calendar, not in a line of its own (WM, 27 Dec 2026).
    await expect(page.locator('main')).not.toContainText('A 7-day streak earns a Freeze');
    await expect(page.locator('main')).not.toContainText('Best round');
    await expect(page.locator('.history-list').first()).toContainText('18,000 / 25,000');
    await expect(page.locator('.skill-list')).toContainText('80%');
    await expectNoAxeViolations(page, 'results');

    // The "?" in the corner of the Skills card explains its figures, in place of the line under the bars (WM, 18 Dec 2026).
    await expect(page.locator('main')).not.toContainText('Average score per question.');
    const help = page.getByRole('button', { name: 'How skills work' });
    await help.click();
    const sheet = page.getByRole('dialog', { name: 'Skills' });
    await expect(sheet).toContainText('One bar per kind of question answered: Outline, Location, Capital, Population, Area, Chinese name.');
    await expect(sheet).toContainText('The small number is the total number of questions answered, skipped ones included.');
    await expect(sheet).toContainText('A hint takes 20% off that question; a skipped question scores 0.');
    await expectNoAxeViolations(page, 'results-skills-help');
    await sheet.getByRole('button', { name: 'Close' }).click();
    await expect(sheet).toBeHidden();

    // The streak is in the Daily's part: that part comes to the top, with the streak's own heading focused.
    await page.goto('/#/results/world/streak');
    await expect(page.getByRole('heading', { name: 'Streak', level: 3 })).toBeFocused();
    await expect(page.locator('.jump-bar button[aria-current]')).toHaveText('Daily');
    await expect(page.locator('.streak-figures dd').first()).toContainText('2 days');
    // Today counted through another game: the band behind it, and the sign to play this map's Daily.
    await expect(page.locator('.past-day.today')).toHaveClass(/counted/);
    await expect(page.locator('.past-day.today')).toHaveAccessibleName(/, today: play\. Counted for your streak$/);

    // China has its own skills and rounds; level and streak are shared.
    await page.getByRole('button', { name: /China/ }).click();
    await expect(page).toHaveURL(/#\/results\/china$/);
    await expect(page.getByText('No rounds yet.')).toBeVisible();
  });

  test('recent rounds: a round is listed in the scale it was played in, marks since the games went over to them and points before', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      const at = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({
          version: 3,
          savedAt: new Date().toISOString(),
          scopes: { world: { roundsPlayed: 2 }, china: {} },
          xp: 900,
          xpCurve: 2,
          history: [
            // Played in points, before the marks: shown as they always were.
            { at: at(9), scope: 'world', mode: 'classic', score: 18_000, max: 25_000, xp: 180 },
            { at: at(8), scope: 'world', mode: 'choice', score: 7, max: 10, xp: 40, note: '7 of 10 right' },
            { at: at(7), scope: 'world', mode: 'flight', score: 3200, max: 5000, xp: 60 },
            // Played since: the marks their results showed.
            { at: at(6), scope: 'world', mode: 'daily', score: 15_300, max: 25_000, marks: 30, outOf: 50, xp: 310, note: 'Daily #12' },
            { at: at(5), scope: 'world', mode: 'classic', score: 12_300, max: 25_000, marks: 23, outOf: 50, xp: 120 },
            { at: at(4), scope: 'world', mode: 'choice', score: 8, max: 10, marks: 53, outOf: 100, xp: 45, note: '8 of 10 right' },
            { at: at(3), scope: 'world', mode: 'silhouette', score: 11_000, max: 25_000, marks: 22, outOf: 50, xp: 80 },
            { at: at(2), scope: 'world', mode: 'flight', score: 2900, max: 5000, marks: 58, outOf: 100, xp: 60 },
            // Size Off is a chain, as ever.
            { at: at(1), scope: 'world', mode: 'bigger', score: 7, xp: 70, note: '7 in a row' },
          ],
        }),
      );
    });
    await page.goto('/#/results/world');
    const rows = page.locator('.history-list li');
    await expect(rows).toHaveCount(9);
    // Newest first.
    expect((await rows.locator('.history-score').allInnerTexts()).map((text) => text.trim())).toEqual([
      '7 in a row', '58 out of 100', '22 out of 50', '53 out of 100', '23 out of 50', '30 out of 50', '3,200 / 5,000', '7 of 10 correct', '18,000 / 25,000',
    ]);
    // Nothing is pushed off the side of a small phone by the longer words.
    await page.setViewportSize({ width: 375, height: 548 });
    await expect(rows.first()).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), 'sideways scroll').toBeLessThanOrEqual(0);
    for (const row of await rows.all()) {
      const [mode, score, xp] = await Promise.all(['.history-mode', '.history-score', '.history-xp'].map(async (part) => (await row.locator(part).boundingBox())!));
      expect(mode.x + mode.width, 'the game, then its score').toBeLessThanOrEqual(score.x + 1);
      expect(score.x + score.width, 'the score, then its XP').toBeLessThanOrEqual(xp.x + 1);
    }
  });
});

test.describe('passport', () => {
  test('the 3D globe stays after the flat map is chosen in Pinpoint (WM, 9 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true, surfaces: { pinpoint: 'flat' } } }),
      );
    });
    await page.goto('/#/passport/world');
    await expect(page.locator('.passport-surface canvas')).toBeVisible({ timeout: 60_000 });
    await expect(page.locator('.passport-surface svg.mini-globe')).toHaveCount(0);
    // It fills its window, which is the full width (WM, 16 Dec 2026).
    const size = async (selector: string) => (await page.locator(selector).boundingBox())!;
    const surface = await size('.passport-surface');
    expect(surface.width).toBe((await size('.passport-regions')).width);
    await expect.poll(async () => Math.abs((await size('.passport-surface canvas')).width - surface.width)).toBeLessThanOrEqual(1);
    await expect.poll(async () => Math.abs((await size('.passport-surface canvas')).height - surface.height)).toBeLessThanOrEqual(1);
  });

  test('the globe zooms on the place under the mouse or between the fingers, from the whole globe to a full window (WM, 16 Dec 2026)', { tag: '@desktop-only' }, async ({ page }) => {
    test.setTimeout(300_000); // over 2 minutes where the globe is drawn 4 to 6 times a second (a busy GitHub machine)
    await page.addInitScript(() => {
      const passport = { 'world:CZE': { strong: { location: ['2026-12-01'], capital: ['2026-12-02'] }, recent: [[Date.UTC(2026, 11, 2), 5000]], stamped: '2026-12-02' } };
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, passport }));
    });
    await page.goto('/#/passport/world');
    const surface = page.locator('.passport-surface');
    await expect(surface.locator('canvas')).toBeVisible({ timeout: 60_000 });
    /** Czechia, the one place in the stamp's colour, once the globe is still. */
    const still = async (): Promise<{ n: number; x: number; y: number }> => {
      let last: { n: number; x: number; y: number } | null = null;
      await expect
        .poll(async () => {
          const before = last;
          last = await colourIn(page, '.passport-surface', 0, 1, 110);
          return Boolean(before && last && Math.hypot(last.x - before.x, last.y - before.y) < 0.2 && Math.abs(last.n - before.n) < 2);
        }, { message: 'Czechia is in sight, and still', intervals: [500], timeout: 30_000 })
        .toBe(true);
      return last!;
    };
    const apart = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.hypot(a.x - b.x, a.y - b.y);
    expect(apart(await still(), { x: 0, y: 0 }), 'it opens in the middle').toBeLessThan(4);
    const box = (await surface.boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx + 30, cy - 20, { steps: 10 });
    await page.mouse.up();
    // The globe glides on after a drag, by a tenth of what is left on each frame it draws, so the glide ends after a
    // number of frames, not of seconds: Czechia's pixels last change about 135 frames after the mouse is let go and
    // the last pixel of all about 200, at 4 frames a second as at 60 (measured, 22 Dec 2026). `still` can't tell by
    // itself. On a busy GitHub machine, drawing on its processor, its 30 s were over first (staging, 22 Dec). And two
    // readings can agree in the flicker near the end, at 60 px of Czechia where it rests at 62: the wheel, begun
    // there, stopped the glide a hair short for good, at 64 px ("it opens as small as it gets", 21 and 22 Dec).
    await page.evaluate(async (frames) => {
      for (let i = 0; i < frames; i += 1) await new Promise(requestAnimationFrame);
    }, 240);
    const whole = await still();
    expect(apart(whole, { x: 0, y: 0 }), 'turned to one side').toBeGreaterThan(20);
    const wheel = async (deltaY: number): Promise<void> => {
      await page.mouse.move(cx + whole.x, cy + whole.y);
      for (let i = 0; i < 12; i += 1) {
        await page.mouse.wheel(0, deltaY);
        await page.waitForTimeout(50);
      }
    };
    await wheel(1000);
    const out = await still();
    expect(Math.abs(out.n - whole.n), 'it opens as small as it gets').toBeLessThanOrEqual(whole.n * 0.05);
    expect(apart(out, whole)).toBeLessThan(1);
    await wheel(-1000);
    const close = await still();
    expect(close.n, 'zoomed in').toBeGreaterThan(whole.n * 50);
    // To within the test's own reading: a pixel of the whole globe is about 15 px here. Zoomed on the middle instead, Czechia is out of sight.
    expect(apart(close, whole), 'on the place under the mouse').toBeLessThan(60);
    // Inland, so there is no sea in sight: a window full of land has no dark left at its sides.
    expect((await colourIn(page, '.passport-surface', 0, 2, 15))!.n).toBeGreaterThan(box.width * box.height * 0.95);
    const at = { x: cx + close.x, y: cy + close.y };
    await pinch(page, { ...at, gap: 200 }, { ...at, gap: 100 });
    const back = await still();
    expect(back.n, 'zoomed out').toBeLessThan(close.n * 0.7);
    expect(apart(back, close), 'the place between the fingers stayed there').toBeLessThan(10);
    await pinch(page, { ...at, gap: 100 }, { x: at.x - 60, y: at.y + 40, gap: 200 });
    const moved = await still();
    expect(moved.n, 'and in again').toBeGreaterThan(back.n * 1.3);
    expect(apart(moved, { x: close.x - 60, y: close.y + 40 }), 'it went with them').toBeLessThan(10);
  });

  test('the flat map chosen in Pinpoint stays in Pinpoint; Learn keeps the globe (WM, 9 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true } }),
      );
    });
    await page.goto('/#/pinpoint/world/easy/all/play');
    await page.locator('.globe-canvas, .world-map').first().waitFor({ timeout: 60_000 });
    await mapOption(page, 'Flat map');
    await expect(page.locator('.world-map').first()).toBeVisible();
    await page.goto('/#/learn/world');
    await expect(page.locator('.globe-canvas').first()).toBeVisible({ timeout: 60_000 });
    // Back to the round left under way (a /play link no longer throws one away: it opens it too).
    await page.goto('/#/pinpoint/world/easy/all/resume');
    await expect(page.locator('.world-map').first()).toBeVisible();
    await expect(page.locator('.globe-canvas')).toHaveCount(0);
  });

  test('a Pinpoint region that can’t be played goes to one that can, and Play starts a round (audit C-09)', async ({ page }) => {
    // An unknown region gives way to the whole World, and Play starts a round there.
    await page.goto('/#/pinpoint/world/easy/atlantis');
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/all(\/play)?$/);
    await page.getByRole('dialog', { name: /^Pinpoint Find countries on the (globe|map)$/ }).getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.round-bar')).toBeVisible({ timeout: 60_000 });
    // A link that starts the round straight away does too.
    await page.goto('/#/pinpoint/world/easy/atlantis/play');
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/all(\/play)?$/);
  });

  test('where the 3D globe is off (Reduce Motion), the still globe turns with a drag (WM, 9 Dec 2026)', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.addInitScript(() => {
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true } }),
      );
    });
    await page.goto('/#/passport/world');
    const globe = page.locator('.passport-surface svg.mini-globe.draggable');
    const land = globe.locator('.hero-land');
    await expect(land).toHaveAttribute('d', /M/);
    const before = await land.getAttribute('d');
    const box = (await globe.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.mouse.move(cx - 80, cy + 20, { steps: 8 });
    await page.mouse.up();
    await expect.poll(() => land.getAttribute('d')).not.toBe(before);
    // It stays where it was left.
    const turned = await land.getAttribute('d');
    await page.mouse.move(cx + 40, cy);
    expect(await land.getAttribute('d')).toBe(turned);
  });
  test('started places are painted lighter than stamped ones, and the screen fits three phone sizes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' }); // the drawn globe, whose places can be read
    await page.addInitScript(() => {
      const place = (i: number, stamped?: string) => ({ strong: { location: ['2026-12-01'] }, recent: [[Date.UTC(2026, 11, 1) + i, 4000]], ...(stamped ? { stamped } : {}) });
      const many = ['USA', 'CAN', 'MEX', 'BIH', 'COD', 'KAZ', 'RUS', 'SAU', 'DZA', 'PNG', 'ZAF', 'GBR'];
      const passport = { 'world:FRA': place(0, '2026-12-02'), 'china:CN-XJ': place(0, '2026-12-02'), 'china:CN-XZ': place(1), ...Object.fromEntries(many.map((id, i) => [`world:${id}`, place(i + 1)])) };
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, passport }));
    });
    for (const scope of ['world', 'china']) {
      // An iPhone 13, a 13 mini and an SE, as Safari shows them.
      for (const [width, height] of [[390, 664], [375, 629], [375, 548]]) {
        const at = `${scope} at ${width}×${height}`;
        await page.setViewportSize({ width, height });
        await page.goto(`/#/passport/${scope}`);
        const painted = page.locator('.passport-surface .painted');
        await expect(painted, at).toHaveCount(scope === 'world' ? 13 : 2);
        expect(new Set(await painted.evaluateAll((all) => all.map((el) => el.getAttribute('fill')))).size, `${at}: two colours`).toBe(2);
        await expect(page.locator('.passport-head .meta'), at).toContainText(scope === 'world' ? '12 started' : '1 started');
        const fit = await page.evaluate(() => {
          const height = (selector: string): number => document.querySelector(selector)!.getBoundingClientRect().height;
          const width = (selector: string): number => document.querySelector(selector)!.getBoundingClientRect().width;
          return {
            pageScrolls: document.documentElement.scrollHeight > innerHeight,
            // The stamps as postmarks, in the stamp rule's place once there is a stamp (WM, 21 and 28 Dec 2026); where they
            // would push a region out of view, the rule stays, on one line.
            postmarks: [...document.querySelectorAll('.passport-latest .postmark')].filter((el) => el.getClientRects().length).length,
            ruleLines: Math.round(height('.passport-next-rule') / (parseFloat(getComputedStyle(document.querySelector('.passport-next-rule')!).lineHeight) || 1)),
            globe: height('.passport-surface') >= 120,
            fullWidth: width('.passport-surface') === width('.passport-regions'),
            allRows: document.querySelector('.passport-regions')!.scrollHeight <= document.querySelector('.passport-regions')!.clientHeight,
          };
        });
        // Every region in view at once (WM, 7 Dec 2026); on the shortest phone the rows scroll inside themselves.
        const roomy = width === 390 || (height === 629 && scope === 'world'); // shell.css: China has a region more, and longer names
        expect(fit, at).toEqual({ pageScrolls: false, postmarks: roomy ? 1 : 0, ruleLines: roomy ? 0 : 1, globe: true, fullWidth: true, allRows: height > 548 });
        await expect(page.locator('.passport-next'), at).toBeVisible({ visible: !roomy });
      }
    }
  });

  test('Home links to the Passport; stamps and a medal are listed in text', async ({ page }, info) => {
    test.setTimeout(180_000); // the World Passport's 3D globe renders in software in headless Chromium: slow
    await page.addInitScript(() => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      const recent = Array.from({ length: 10 }, (_, i) => [Date.UTC(2026, 11, 1) + i, 4800]);
      localStorage.setItem(
        'geofusion-v3',
        JSON.stringify({
          version: 3,
          savedAt: new Date().toISOString(),
          scopes: { world: {}, china: {} },
          passport: {
            'world:FRA': { strong: { location: ['2026-12-01'], capital: ['2026-12-02'] }, recent: recent.slice(0, 5), stamped: '2026-12-02' },
            'world:DEU': { strong: { location: ['2026-12-01'] }, recent: recent.slice(5) },
          },
        }),
      );
    });
    // Phase 4: the Passport is a tab on every screen; its count is on the Passport screen.
    await page.goto('/#/');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Passport' }).click();
    await expect(page).toHaveURL(/#\/passport\/world$/);
    await expect(page.getByRole('heading', { name: 'World Passport' })).toBeAttached();
    await expect(page.locator('.passport-head .meta')).toContainText('1 of');
    // Started places count too, and the stamp rule is on the screen (WM, 15 Dec 2026).
    await expect(page.locator('.passport-head .meta')).toContainText('1 started');
    // The stamp, as a postmark with the day it was earned (WM, 21 Dec 2026); the stamp rule is on the screen until the first one.
    await expect(page.getByRole('group', { name: 'Stamps, newest first' }).getByRole('img')).toHaveAccessibleName('France, stamped 2 Dec');
    // Every region is a row: stamps as "1/46", the last 10 answers as a medal and a share of full marks
    // (WM, 7 Dec 2026), and the whole row is read out as one sentence.
    const europe = page.getByRole('button', { name: /^Europe:/ });
    await expect(europe).toHaveAccessibleName(/^Europe:\s*1 of \d+ stamped, 1 started\.\s*Gold medal: last 10 answers average 96%\.$/);
    await expect(europe).toContainText('Gold');
    await expect(europe).toContainText('96%');
    await expect(page.getByRole('button', { name: /^Africa:/ })).toContainText('None yet');
    await expect(page.locator('.medal-key')).toContainText('Gold 90%+');
    await expect(page.locator('.medal-key')).toContainText('Bronze 60%+');
    await expectNoAxeViolations(page, 'passport world');
    await shot(page, { path: `${PASSPORT_SHOTS}/${info.project.name}-passport-world.png`, fullPage: true, settle: 800 });
    // A row opens the region: its stamps, its medal and what the next needs, and a way to play it. By
    // keyboard (a click here waits on the software-drawn globe to scroll the row into view).
    await europe.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByRole('dialog', { name: 'Europe' });
    // Every place in it, as a stamp: stamped, started, then not yet, by name (WM, 28 Dec 2026; more in stamps.spec.ts).
    const places = sheet.locator('.stamp-grid').getByRole('img');
    await expect(places).toHaveCount(46);
    await expect(places.nth(0)).toHaveAccessibleName('France, stamped 2 Dec');
    await expect(places.nth(1)).toHaveAccessibleName('Germany, started');
    await expect(places.nth(2)).toHaveAccessibleName('Albania, not stamped yet');
    await expect(sheet).toContainText('Gold medal: your last 10 answers here average 96% of full marks');
    await expectNoAxeViolations(page, 'passport region sheet');
    await sheet.getByRole('button', { name: 'Play Pinpoint: Europe' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#\/pinpoint\/world\/easy\/europe$/);
    await page.goto('/#/passport/china');
    await expect(page.getByRole('heading', { name: 'China Passport' })).toBeAttached();
    await expect(page.locator('.passport-head .meta')).toContainText('0 of 34 stamped');
    await expect(page.locator('.passport-head .meta')).not.toContainText('started');
    await expect(page.locator('.passport-next')).toHaveText('A stamp takes two correct answers: two kinds, two days.');
    await page.getByRole('button', { name: 'How it works' }).click();
    await expect(page.getByRole('dialog', { name: 'Stamps and medals' })).toContainText('two kinds of question on two different days');
    await page.getByRole('button', { name: 'Close' }).click();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expectNoAxeViolations(page, 'passport china');
  });
});

test.describe('gate 2 fixes', () => {
  test('R3-2: keyboard zoom closes in on the pin, and the view follows it', async ({ page }) => {
    await page.goto('/#/characters/play');
    const map = page.locator('.world-map').first();
    await map.focus();
    for (let i = 0; i < 8; i += 1) await page.keyboard.press('Shift+ArrowRight');
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('+');
    for (let i = 0; i < 30; i += 1) await page.keyboard.press('ArrowDown');
    const inside = await page.evaluate(() => {
      const svg = document.querySelector('.world-map')!.getBoundingClientRect();
      const pin = document.querySelector('.world-map .guess-marker')!.getBoundingClientRect();
      const x = pin.left + pin.width / 2;
      const y = pin.top + pin.height / 2;
      return x >= svg.left && x <= svg.right && y >= svg.top && y <= svg.bottom;
    });
    expect(inside).toBe(true);
    await expect(page.locator('.world-map-wrap .sr-only[aria-live]')).toContainText(/\d+\.\d° [NS], \d+\.\d° [EW]/);
  });

  test('R7-5: the Characters prompt never covers the map on later questions', { tag: '@desktop-only' }, async ({ page }) => {
    await page.goto('/#/characters/play');
    const map = page.locator('.world-map').first();
    for (let q = 0; q < 2; q += 1) {
      const box = (await map.boundingBox())!;
      for (let t = 0; t < 2; t += 1) {
        await page.waitForTimeout(300);
        await page.mouse.click(box.x + 6, box.y + box.height - 6);
      }
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.getByRole('button', { name: 'Next' }).click();
    }
    const prompt = (await page.locator('.characters-prompt').boundingBox())!;
    const mapBox = (await map.boundingBox())!;
    expect(mapBox.y).toBeGreaterThanOrEqual(prompt.y + prompt.height - 1);
  });

  test('R9-2: a duplicated tab can’t score what the other tab revealed', { tag: '@desktop-only' }, async ({ page, context }) => {
    // Size Off: answer in tab 1; the duplicate shows that answer instead of taking its own.
    await page.goto('/#/bigger/world/play');
    await expect(page.locator('.pair-option').first()).toBeVisible();
    const session2 = await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
    const dup2 = await context.newPage();
    await dup2.addInitScript((s) => {
      if (!sessionStorage.length) for (const [k, v] of Object.entries(JSON.parse(s) as Record<string, string>)) sessionStorage.setItem(k, v);
    }, session2);
    await dup2.goto('/#/bigger/world');
    await expect(dup2.locator('.pair-option').first()).toBeVisible();
    // The duplicate came back to a pair that had no answer, so it was dealt a new one (WM, 20 Dec 2026), through the
    // shared record: tab 1's first press only brings that pair here too, and scores nothing.
    const names = (tab: Page): Promise<string[]> => tab.locator('.pair-name').allInnerTexts();
    const dealt = await names(dup2);
    expect(dealt).not.toEqual(await names(page));
    await page.waitForTimeout(400);
    await page.locator('.pair-option').first().click();
    await expect.poll(() => names(page)).toEqual(dealt);
    await expect(page.locator('.pair-value')).toHaveCount(0);
    await page.waitForTimeout(400);
    await page.locator('.pair-option').first().click();
    const firstWasRight = await page.locator('.pair-said strong').innerText();
    await dup2.waitForTimeout(400);
    await dup2.locator('.pair-option').nth(1).click(); // the other place
    // The duplicate adopted tab 1's answer: same outcome text, not its own pick.
    await expect(dup2.locator('.pair-said strong')).toHaveText(firstWasRight);
  });

  test('R12-3: Classic in a duplicated tab adopts the other tab’s answer instead of scoring its own', { tag: '@desktop-only' }, async ({ page, context }) => {
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toBeVisible();
    const session = await page.evaluate(() => JSON.stringify({ ...sessionStorage }));
    const dup = await context.newPage();
    await dup.addInitScript((s) => {
      if (!sessionStorage.length) for (const [k, v] of Object.entries(JSON.parse(s) as Record<string, string>)) sessionStorage.setItem(k, v);
    }, session);
    await dup.goto('/#/classic/world/resume');
    await expect(questionHeading(dup)).toBeVisible();
    await page.bringToFront();
    await answerByKeyboard(page);
    const said = async (p: Page) => /you said\s+([^\n]+)/i.exec(await p.locator('main').innerText())?.[1]?.trim() ?? null;
    const first = await said(page);
    expect(first).not.toBeNull();
    // Coming back to the duplicate (or trying to answer there) shows tab 1's answer, not a new one.
    await dup.bringToFront();
    await dup.waitForTimeout(600);
    const input = dup.locator('.quiz-card input:not([disabled])').first();
    if (await input.count()) {
      await input.fill('Lima');
      await input.press('Enter');
    }
    await expect.poll(() => said(dup)).toBe(first);
  });

  test('R14-1/2: the map focus ring and the pin show on the ocean in the light theme', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'light' });
    await page.goto('/#/characters/play');
    const map = page.locator('.world-map').first();
    await map.focus();
    await page.keyboard.press('ArrowRight');
    const styles = await page.evaluate(() => {
      const svg = document.querySelector('.world-map') as SVGElement;
      const pin = document.querySelector('.world-map .guess-marker') as SVGElement;
      const wrap = svg.closest('.world-map-wrap') as HTMLElement;
      return { ring: getComputedStyle(wrap).outlineStyle, halo: pin ? getComputedStyle(pin).filter : '' };
    });
    // The frame carries the focus ring; the pin has a light outer halo (paper, rgb(255, 241, 229)).
    expect(styles.ring).toBe('solid');
    expect(styles.halo).toContain('rgb(255, 241, 229)');
  });

  test('3a: old Hot & Cold and Sprint links land on Home in the same scope, with a note', async ({ page }) => {
    await page.goto('/#/hotcold/china/play');
    await expect(page).toHaveURL(/#\/china$/);
    await expect(page.getByRole('status').filter({ hasText: "Hot & Cold isn't available any more" })).toBeVisible();
    await page.goto('/#/sprint/world/europe');
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.getByText("Find them all, fast isn't available any more")).toBeVisible();
    await expect(page.getByRole('button', { name: /Hot & Cold|Choose a region/ })).toHaveCount(0);
  });

  test('R11-1: the Chinese-name card is readable in dark mode', async ({ page }) => {
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.goto('/#/china');
    await page.evaluate(() => {
      const card = document.createElement('div');
      card.className = 'local-name-card';
      card.innerHTML = '<div class="local-name-text" lang="zh-Hans">四川</div>';
      document.querySelector('main')!.appendChild(card);
    });
    await expectNoAxeViolations(page, 'chinese name card, dark');
  });

});

test.describe('gate 1 fixes', () => {
  test('F2: a started Daily can only be resumed, even from another tab', async ({ page, context }) => {
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    await next(page);
    const label = await page.locator('.progress-pill').getAttribute('aria-label');

    const second = await context.newPage();
    // WebKit hands localStorage to a new tab's process a moment late (about 1 run in 5), so a tab opened
    // at once may load before the save arrives: reload until it has.
    await expect(async () => {
      await second.goto('/#/');
      await expect(second.getByRole('button', { name: /^Resume today’s challenge/ })).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 15_000 });
    await second.goto(`/#/daily/world/${new Date().toISOString().slice(0, 10)}/play`);
    await expect(second.locator('.progress-pill')).toHaveAttribute('aria-label', label ?? '');
    await expect(second.locator('.progress-pill li').first()).toHaveClass(/done/); // the answered question stays answered
    await second.close();
  });

  test('F2 (round 2): an answer revealed in one tab is revealed in the other; it cannot be answered again there', async ({ page, context }) => {
    const today = new Date().toISOString().slice(0, 10);
    await page.goto(`/#/daily/world/${today}/play`);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    const second = await context.newPage();
    await second.goto(`/#/daily/world/${today}/play`);
    await expect(second.locator('.quiz-card h2').first()).toHaveText(DIMENSIONS);
    await expect(second.locator('.feedback')).toHaveCount(0);

    await page.bringToFront();
    await answerByKeyboard(page); // tab A submits question 1: its answer is now revealed

    await second.bringToFront();
    // Tab B follows (storage event / visibility): the same question, already answered, answer shown.
    await expect(second.locator('.feedback')).toBeVisible();
    await expect(second.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');
    await second.close();
  });

  // The Daily offers no hint since 22 Dec 2026. One taken in a tab still running an older copy of EarthQuiz is saved
  // with the attempt all the same, and this tab follows it as before.
  test('N6 (round 3): a hint taken in another tab, on an older copy, shows and costs here too', async ({ page, context }) => {
    test.setTimeout(120_000); // two 3D globes, drawn in software, on a day that opens with Location
    const today = new Date().toISOString().slice(0, 10);
    // A tab saves its attempt again once the question can be answered (its outline or the globe has arrived). Later than
    // the write below, that would put the hint back as it was (27 Dec 2026).
    const settled = (tab: Page) =>
      expect
        .poll(() => tab.evaluate(() => Boolean((JSON.parse(sessionStorage.getItem('geo-fusion-round-in-progress') ?? '{}') as { shownAt?: unknown }).shownAt)), { timeout: 45_000 })
        .toBe(true);
    await page.goto(`/#/daily/world/${today}/play`);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.locator('.hint-button')).toHaveCount(0);
    await settled(page);
    const second = await context.newPage();
    await second.goto(`/#/daily/world/${today}/play`);
    await expect(second.locator('.quiz-card h2').first()).toHaveText(DIMENSIONS);
    await settled(second);

    await page.bringToFront();
    await page.waitForTimeout(500);
    // As the older copy saves the attempt when its Hint is pressed.
    await page.evaluate((day) => {
      const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
      store.dailyProgress[`world:${day}`].hintUsed = true;
      localStorage.setItem('geofusion-v3', JSON.stringify(store));
    }, today);

    await second.bringToFront();
    await expect(second.locator('.hint[role="status"]')).toHaveText(/^Hint: /); // followed tab A
    await expect(second.locator('.hint-button')).toHaveCount(0); // and still offers none of its own
    await answerByKeyboard(second);
    await expect(second.locator('.penalty-note')).toContainText('Hint used');
    await second.close();
  });

  test('the Daily’s banner: a countdown to the second, a claret rule until played, ink once done (WM, 9 and 22 Dec 2026)', { tag: '@desktop-only' }, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-04T21:57:00Z') });
    await page.clock.pauseAt(new Date('2026-12-04T21:57:30Z')); // time stands still until runFor
    await page.goto('/#/');
    const tile = page.locator('.daily-card');
    await expect(tile.locator('.daily-countdown')).toHaveText('2:02:30 left');
    await page.clock.runFor(1000);
    await expect(tile.locator('.daily-countdown')).toHaveText('2:02:29 left');
    const border = () => tile.evaluate((el) => getComputedStyle(el).borderTopColor);
    const accent = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--color-accent)';
      document.body.append(probe);
      const colour = getComputedStyle(probe).color;
      probe.remove();
      return colour;
    });
    expect(await border()).toBe(accent);
    expect(await tile.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('3px');
    // Today's Daily done: the result, the time until the next one, and an ink rule.
    const results = ['outline', 'capital', 'area', 'population', 'location'].map((dimension) => ({
      dimension, rawScore: 3000, finalScore: 3000, hintUsed: false, isCorrect: true, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'Close',
    }));
    await page.evaluate((record) => {
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, dailies: { 'world:2026-12-04': record } }));
    }, {
      scope: 'world', day: '2026-12-04', number: 4, dimensions: ['outline', 'capital', 'area', 'population', 'location'], unitIds: ['CHE', 'THA', 'SVK', 'SRB', 'MAR'],
      scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: '2026-12-04T21:00:00.000Z', results,
    });
    await page.reload();
    await expect(tile).toHaveClass(/daily-done/);
    await expect(tile.locator('.daily-countdown')).toHaveText(/^Next Daily in 2:02:\d\d$/);
    await expect(tile.locator('.feature-title')).toHaveText(/^30 out of 50\./);
    const ink = await page.evaluate(() => getComputedStyle(document.body).color);
    expect(await border()).not.toBe(accent);
    expect(await border()).toBe(ink);
  });

  test('Round 5: a Home tab left open across 00:00 UTC rolls over to the new Daily', { tag: '@desktop-only' }, async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-04T23:58:00Z') });
    await page.goto('/#/');
    await expect(page.locator('.daily-card .feature-title')).toContainText('#4');
    await page.clock.fastForward('05:00');
    await expect(page.locator('.daily-card .feature-title')).toContainText('#5');
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(page).toHaveURL(/#\/daily\/world\/2026-12-05/);
  });

  test('N10, N15: after midnight, Home offers to finish yesterday’s started Daily, and keeps its map answer back until then', { tag: '@desktop-only' }, async ({ page }) => {
    test.setTimeout(240_000);
    await page.clock.install({ time: new Date('2026-12-01T23:57:00Z') });
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    await next(page);

    // After midnight UTC: yesterday's Daily still counts, so its answer must not be on Games.
    await page.clock.setSystemTime(new Date('2026-12-02T00:05:00Z'));
    await page.goto('/#/');
    await expect(page.locator('.daily-card')).toBeVisible();

    // Finish it: it counts.
    await page.getByRole('button', { name: 'Finish yesterday’s Daily' }).click();
    await expect(page).toHaveURL(/#\/daily\/world\/2026-12-01/);
    for (let i = 0; i < 4; i += 1) {
      await answerByKeyboard(page);
      await next(page);
    }
    await expect(page.locator('.share-text')).toContainText('🔥1');
    await page.goto('/#/');
    await expect(page.getByRole('button', { name: 'Finish yesterday’s Daily' })).toHaveCount(0);
    await page.goto('/#/results/world/streak');
    await expect(page.locator('.streak-figures dd').first()).toContainText('1 day');
  });

  // N14's rollover of an unstarted Daily screen went with that screen (WM, 10 Dec 2026): the Daily's banner moves
  // to the new Daily by itself (Gate 1, round 5).

  test('F7 (round 2): Learn China place pages fit a phone (long source links wrap)', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    await page.goto('/#/learn/china/CN-GD');
    await expect(page.getByRole('heading', { level: 2, name: /Guangdong/ })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const overflow = await page.locator('.learn-panel').evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test('an option under the last tap is not shaded on a phone; with a mouse it is (WM, 15 Dec 2026)', { tag: '@desktop' }, async ({ page }, info) => {
    test.setTimeout(150_000);
    // iOS keeps :hover where Next was tapped, so the option that appeared there looked chosen. The test's
    // mouse leaves :hover on an option in the same way.
    const expectHoverShading = async (selector: string): Promise<void> => {
      const option = page.locator(selector).nth(1);
      const look = () => option.evaluate((el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el).borderTopColor].join(' / '));
      await page.mouse.move(0, 0);
      await page.waitForTimeout(250); // let any colour transition finish
      const before = await look();
      await option.hover();
      expect(await option.evaluate((el) => el.matches(':hover')), `${selector} is under the pointer`).toBe(true);
      await page.waitForTimeout(250);
      if (isPhone(info)) expect(await look(), selector).toBe(before);
      else expect(await look(), selector).not.toBe(before);
    };

    await page.goto('/#/classic/china/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    for (let i = 0; i < 6 && (await questionHeading(page).innerText()).trim() !== 'Chinese name'; i += 1) {
      await answerByKeyboard(page);
      await next(page);
      await expect(page.locator('.feedback')).toHaveCount(0);
    }
    await expect(questionHeading(page)).toHaveText('Chinese name');
    await expectHoverShading('.option-button');
    await page.goto('/#/choice/world/all/play');
    await expectHoverShading('.choice-option');
    await page.goto('/#/bigger/world/play');
    await expectHoverShading('.pair-pick');
    await page.goto('/#/learn/world');
    await page.getByRole('button', { name: 'A–Z' }).click();
    await expectHoverShading('.place-option');
  });

  test('F10: the Home link on every mode screen is a 44 px target', async ({ page }) => {
    // A game opens as its round (WM, 13 Dec 2026), so it is the round bar's way back that is checked.
    for (const hash of ['#/classic/world/play', '#/pinpoint/world/easy/all/play']) {
      await page.goto(`/${hash}`);
      await expect(questionHeading(page)).toBeVisible();
      const box = await page.locator('.round-bar .home-link').first().boundingBox();
      expect(box?.height ?? 0, hash).toBeGreaterThanOrEqual(44);
    }
    // Phase 3b: the site bar's links and scope buttons are 44 px targets too.
    await page.goto('/#/learn/world');
    for (const target of await page.locator('.site-bar a, .site-bar .scope-option').all()) {
      const box = await target.boundingBox();
      expect(box?.height ?? 0).toBeGreaterThanOrEqual(44);
    }
  });
});

test.describe('phase 3b: site bar', () => {
  test('Phase 4: the tab bar marks the current tab on every screen, and the scope switch keeps it', async ({ page }) => {
    await page.goto('/#/learn/world/FRA');
    const main = page.getByRole('navigation', { name: 'Main' });
    await expect(main.getByRole('link', { name: 'Learn' })).toHaveAttribute('aria-current', 'page');
    await expect(main.getByRole('link', { name: 'Games' })).not.toHaveAttribute('aria-current', 'page');
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China/ }).click();
    await expect(page).toHaveURL(/#\/learn\/china$/);
    // The tables live in Learn, behind its Map / Tables switch (WM, 8 Dec 2026); the Learn tab stays current.
    await expect(main.getByRole('link', { name: 'Tables' })).toHaveCount(0);
    const views = page.getByRole('navigation', { name: 'Learn' });
    await expect(views.getByRole('link', { name: 'Map' })).toHaveAttribute('aria-current', 'page');
    await views.getByRole('link', { name: 'Tables' }).click();
    await expect(page).toHaveURL(/#\/learn\/china\/tables$/);
    await expect(views.getByRole('link', { name: 'Tables' })).toHaveAttribute('aria-current', 'page');
    await expect(main.getByRole('link', { name: 'Learn' })).toHaveAttribute('aria-current', 'page');
    await expect(page.getByRole('heading', { name: 'China study tables' })).toBeAttached();
    await expect(page.getByRole('cell', { name: /Guangzhou/ })).toBeVisible();
    await expectNoAxeViolations(page, 'study tables');
    await page.getByRole('button', { name: /Area & population/ }).click();
    await expect(page.getByRole('columnheader', { name: 'People' })).toBeVisible();
    // Map goes back to the map.
    await views.getByRole('link', { name: 'Map' }).click();
    await expect(page).toHaveURL(/#\/learn\/china$/);
    await expect(page.getByRole('searchbox')).toBeVisible();
    // Results took the Tables tab's place.
    await main.getByRole('link', { name: 'Results' }).click();
    await expect(page).toHaveURL(/#\/results\/china$/);
    await expect(main.getByRole('link', { name: 'Results' })).toHaveAttribute('aria-current', 'page');
    await main.getByRole('link', { name: 'Passport' }).click();
    await expect(page.getByRole('heading', { name: 'China Passport' })).toBeAttached();
    await expect(main.getByRole('link', { name: 'Passport' })).toHaveAttribute('aria-current', 'page');
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /World/ }).click();
    await expect(page).toHaveURL(/#\/passport\/world$/);
    await main.getByRole('link', { name: 'Games' }).click();
    await expect(page).toHaveURL(/#\/$/);
  });

  test('the Learn tab comes back to the view and the table last shown', async ({ page }) => {
    const tabs = page.getByRole('navigation', { name: 'Main' });
    const views = page.getByRole('navigation', { name: 'Learn' });
    const ranks = page.getByRole('button', { name: 'Area & population' });
    await page.goto('/#/learn/world');
    await views.getByRole('link', { name: 'Tables' }).click();
    await ranks.click();
    await tabs.getByRole('link', { name: 'Passport' }).click();
    await tabs.getByRole('link', { name: 'Learn' }).click();
    await expect(page).toHaveURL(/#\/learn\/world\/tables$/);
    await expect(ranks).toHaveAttribute('aria-pressed', 'true');
    // After a reload too, and in the other scope.
    await page.goto('/#/passport/china');
    await page.reload();
    await tabs.getByRole('link', { name: 'Learn' }).click();
    await expect(page).toHaveURL(/#\/learn\/china\/tables$/);
    await expect(ranks).toHaveAttribute('aria-pressed', 'true');
    // Left on the map, it comes back to the map; the table chosen waits behind the switch.
    await views.getByRole('link', { name: 'Map' }).click();
    await tabs.getByRole('link', { name: 'Passport' }).click();
    await tabs.getByRole('link', { name: 'Learn' }).click();
    await expect(page).toHaveURL(/#\/learn\/china$/);
    await views.getByRole('link', { name: 'Tables' }).click();
    await expect(ranks).toHaveAttribute('aria-pressed', 'true');
  });

  test('Phase 4: tapping a column heading sorts the table, and tapping it again reverses it', async ({ page }) => {
    await page.goto('/#/learn/world/tables');
    await page.getByRole('button', { name: 'Area & population' }).click();
    const area = page.getByRole('columnheader', { name: /Area/ });
    const people = page.getByRole('columnheader', { name: 'People' });
    const firstName = page.locator('.ranks-table tbody tr').first().locator('td').nth(1);
    await expect(area).toHaveAttribute('aria-sort', 'descending');
    await expect(firstName).toHaveText('Russia');
    await people.getByRole('button').click();
    await expect(people).toHaveAttribute('aria-sort', 'descending');
    await expect(area).toHaveAttribute('aria-sort', 'none');
    await expect(firstName).toHaveText(/China|India/);
    await people.getByRole('button').click();
    await expect(people).toHaveAttribute('aria-sort', 'ascending');
    await expect(firstName).not.toHaveText(/China|India/);
    // No sort buttons left over from before (WM: the headings do it).
    await expect(page.getByRole('button', { name: /Largest area first|Most people first/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Labelled map' })).toHaveCount(0);
    // A name links to the place in Learn.
    await page.getByRole('link', { name: 'Russia' }).click();
    await expect(page).toHaveURL(/#\/learn\/world\/RUS$/);
  });

  test('the site bar steps aside during a round and comes back after it', async ({ page }) => {
    await page.goto('/#/classic/world');
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toBeVisible();
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
    await page.locator('.round-bar .home-link').first().click();
    await page.getByRole('button', { name: 'Save and leave' }).click();
    await expect(page.locator('.round-bar')).toHaveCount(0);
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  });

  test('a dot says a Daily is waiting: on the Games tab for today’s, and on World or 中国 for the other one if it was played this week (WM, 22 Dec 2026)', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-04T10:00:00Z') });
    await page.goto('/#/learn/world');
    const tabs = page.getByRole('navigation', { name: 'Main' });
    const scopes = page.getByRole('group', { name: 'World or China' });
    // Someone new: today's Daily waits, and nothing says so about 中国, which they have never played.
    await expect(tabs.getByRole('link', { name: 'Games' }).locator('.tab-dot')).toHaveAccessibleName('Today’s Daily is waiting');
    await expect(tabs.locator('.tab-dot')).toHaveCount(1);
    await expect(scopes.locator('.scope-dot')).toHaveCount(0);
    // World's played today, 中国's played yesterday and not yet today.
    const daily = (scope: string, day: string) => ({ scope, day, number: 4, dimensions: [], unitIds: [], scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: `${day}T09:00:00.000Z`, results: [] });
    await page.evaluate((dailies) => {
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, dailies }));
    }, { 'world:2026-12-04': daily('world', '2026-12-04'), 'china:2026-12-03': daily('china', '2026-12-03') });
    await page.reload();
    await expect(tabs.getByRole('link', { name: 'Learn' })).toBeVisible();
    await expect(tabs.locator('.tab-dot')).toHaveCount(0);
    await expect(scopes.getByRole('button', { name: /China/ }).locator('.scope-dot')).toHaveAccessibleName('Today’s Daily is waiting');
    await expect(scopes.locator('.scope-dot')).toHaveCount(1);
    // On 中国 it is the tab that says so; World's is played, so the switch says nothing.
    await scopes.getByRole('button', { name: /China/ }).click();
    await expect(page).toHaveURL(/#\/learn\/china$/);
    await expect(tabs.locator('.tab-dot')).toHaveCount(1);
    await expect(scopes.locator('.scope-dot')).toHaveCount(0);
    // A week without 中国, and the switch stops saying it.
    await page.clock.setSystemTime(new Date('2026-12-11T10:00:00Z'));
    await page.goto('/#/learn/world/tables');
    await expect(tabs.locator('.tab-dot')).toHaveCount(1);
    await expect(scopes.locator('.scope-dot')).toHaveCount(0);
  });

  test('the dot on Games goes the moment today’s Daily is finished: the tab bar comes back without it', async ({ page }) => {
    await page.goto('/#/');
    const tabs = page.getByRole('navigation', { name: 'Main' });
    await expect(tabs.locator('.tab-dot')).toHaveCount(1);
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    for (let q = 0; q < 5; q += 1) {
      await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', `Question ${q + 1} of 5`);
      await answerByKeyboard(page);
      await next(page);
    }
    // The bar stepped aside for the round and is back: it was never redrawn, so it has to look again.
    await expect(page.locator('.quiz-card .eyebrow').first()).toContainText(/Daily #\d+ complete/i);
    await expect(tabs).toBeVisible();
    await expect(tabs.locator('.tab-dot')).toHaveCount(0);
  });

  test('every route lights the right tab; an old #/tables link lands in Learn › Tables', { tag: '@desktop' }, async ({ page }) => {
    const main = page.getByRole('navigation', { name: 'Main' });
    const cases: Array<[string, string]> = [
      ['#/', 'Games'], ['#/china', 'Games'], ['#/classic/world', 'Games'], ['#/daily/world', 'Games'], ['#/pinpoint/world', 'Games'],
      ['#/review/world', 'Games'], ['#/silhouette/world', 'Games'], ['#/bigger/world', 'Games'], ['#/characters', 'Games'], ['#/choice/world/all', 'Games'],
      ['#/learn/world', 'Learn'], ['#/learn/world/FRA', 'Learn'], ['#/learn/china/tables', 'Learn'],
      ['#/results/world', 'Results'], ['#/results/china/level', 'Results'], ['#/passport/world', 'Passport'],
    ];
    // A game opens as its round (WM, 13 Dec 2026), and a round has its own bar and no tabs, on every screen.
    const games = /^#\/(classic|pinpoint|review|silhouette|bigger|characters|choice)/;
    for (const [hash, tab] of cases) {
      if (games.test(hash)) continue;
      await page.goto(`/${hash}`);
      await expect(main.locator('a[aria-current="page"]'), hash).toHaveText(tab);
      await expect(main.locator('a[aria-current="page"]'), hash).toHaveCount(1);
    }
    await page.goto('/#/tables');
    await expect(page).toHaveURL(/#\/learn\/world\/tables$/);
    await expect(page.getByRole('cell', { name: 'Kabul' })).toBeVisible();
  });

  test('the fourth tab reads Results with a trophy (back from Awards: WM, 11 Dec 2026), lights on #/results and fits a 375 px phone', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/results/world');
    const main = page.getByRole('navigation', { name: 'Main' });
    const tab = main.getByRole('link', { name: 'Results' });
    await expect(tab).toHaveAttribute('aria-current', 'page');
    await expect(tab).toHaveAttribute('href', '#/results/world');
    // The trophy (cup, handles, stem, foot), not the old table grid.
    await expect(tab.locator('svg path').first()).toHaveAttribute('d', /^M6\.5 3h11v6\.5a5\.5 5\.5 0 0 1-11 0Z/);
    await expect(page.getByRole('heading', { name: 'Results', level: 1 })).toBeAttached();
    await expect(page.locator('.site-title')).toHaveText('Results');
    await expect(main.getByRole('link', { name: 'Awards' })).toHaveCount(0);
    // One line, not cut off: the label fits its quarter of the bar.
    const fits = await tab.locator('span').evaluate((el) => ({
      lines: Math.round(el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight)),
      clipped: el.scrollWidth > el.clientWidth || el.getBoundingClientRect().width > el.parentElement!.getBoundingClientRect().width,
    }));
    expect(fits).toEqual({ lines: 1, clipped: false });
  });

  for (const [width, height] of [[375, 548], [390, 664], [1280, 900]]) {
    test(`the four tab icons are one size and every label sits on one line, centred under its icon, at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto('/#/results/world');
      const links = page.getByRole('navigation', { name: 'Main' }).locator('a');
      await expect(links).toHaveCount(4); // measuring doesn't wait for the app to show
      const tabs = await links.evaluateAll((links) =>
        links.map((a) => {
          const svg = a.querySelector('svg')!;
          const icon = svg.getBoundingClientRect();
          const ink = svg.getBBox();
          const label = a.querySelector('span')!;
          const text = label.getBoundingClientRect();
          return {
            name: label.textContent,
            icon: { w: icon.width, h: icon.height, top: icon.top, cx: icon.left + icon.width / 2 },
            // The drawn shape inside the viewBox: every icon fills the same 18-unit height, centred on 12.
            ink: { h: ink.height, cy: ink.y + ink.height / 2 },
            label: { top: text.top, h: text.height, cx: text.left + text.width / 2, lines: Math.round(text.height / parseFloat(getComputedStyle(label).lineHeight)) },
          };
        }),
      );
      expect(tabs.map((t) => t.name)).toEqual(['Games', 'Learn', 'Results', 'Passport']);
      const [first] = tabs;
      for (const t of tabs) {
        expect(Math.abs(t.icon.w - first.icon.w), t.name!).toBeLessThanOrEqual(1);
        expect(Math.abs(t.icon.h - first.icon.h), t.name!).toBeLessThanOrEqual(1);
        expect(Math.abs(t.icon.top - first.icon.top), t.name!).toBeLessThanOrEqual(1);
        expect(t.ink.h, t.name!).toBeCloseTo(18, 0);
        expect(t.ink.cy, t.name!).toBeCloseTo(12, 0);
        expect(Math.abs(t.label.top - first.label.top), t.name!).toBeLessThanOrEqual(1);
        expect(Math.abs(t.label.h - first.label.h), t.name!).toBeLessThanOrEqual(1);
        expect(t.label.lines, t.name!).toBe(1);
        expect(Math.abs(t.label.cx - t.icon.cx), t.name!).toBeLessThanOrEqual(1);
      }
    });
  }
});

test.describe('phase 3c: play', () => {
  test('every game is on screen without scrolling at 375x667', async ({ page }) => {
    const size = { width: 375, height: 667 };
    await page.setViewportSize(size);
    for (const hash of ['#/', '#/china']) {
      await page.goto(`/${hash}`);
      await expect(page.locator('.mode-tile').first()).toBeVisible();
      await page.waitForTimeout(500);
      const bottoms = await page.evaluate(() =>
        [...document.querySelectorAll('.mode-tiles, .featured, .tab-bar')].map((el) => el.getBoundingClientRect().bottom),
      );
      expect(Math.max(...bottoms), hash).toBeLessThanOrEqual(size.height);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      // A list (WM, 22 Dec 2026; a row that scrolled sideways from 21 Dec): every game whole, one under another, each
      // with its line, and nothing scrolls.
      const row = await page.evaluate(() => {
        const nav = document.querySelector('.mode-tiles')!;
        const box = nav.getBoundingClientRect();
        const tiles = [...nav.querySelectorAll('.mode-tile')].map((el) => el.getBoundingClientRect());
        const whole = tiles.filter((t) => t.left >= box.left - 1 && t.right <= box.right + 1 && t.top >= box.top - 1 && t.bottom <= box.bottom + 1).length;
        const lines = [...nav.querySelectorAll('.mode-tile-line')].filter((el) => el.textContent!.trim().length > 10).length;
        return { tops: new Set(tiles.map((t) => Math.round(t.top))).size, whole, lines, scrolls: nav.scrollWidth > nav.clientWidth || nav.scrollHeight > nav.clientHeight };
      });
      const count = hash === '#/' ? 6 : 7;
      expect(row, hash).toEqual({ tops: count, whole: count, lines: count, scrolls: false });
      // The tab bar is bottom-justified: each label ends within 4 px of the bar's foot.
      const gaps = await page.evaluate(() => {
        const bar = document.querySelector('.tab-bar')!.getBoundingClientRect();
        return [...document.querySelectorAll('.tab-bar a span')].map((el) => bar.bottom - el.getBoundingClientRect().bottom);
      });
      for (const gap of gaps) expect(gap, hash).toBeLessThanOrEqual(4);
    }
  });

  // Phase 4 (WM, 6 Dec 2026): phone only, no vertical scrolling. These are the sizes iPhone Safari
  // actually leaves with its toolbars showing. Long lists (tables, A–Z) scroll inside their own panels.
  test('Phase 4: no screen scrolls, and the tab bar is on every one, at 390×664 and 375×548', async ({ page }) => {
    test.setTimeout(180_000);
    const hashes = [
      '#/', '#/china', '#/classic/world', '#/classic/china', '#/daily/world', '#/pinpoint/world', '#/pinpoint/china', '#/review/world',
      '#/silhouette/world', '#/bigger/world', '#/characters', '#/choice/world/all',
      '#/learn/world', '#/learn/world/FRA', '#/learn/china/CN-GD', '#/learn/world/tables', '#/learn/china/tables',
      '#/passport/world', '#/passport/china',
    ];
    for (const hash of hashes) {
      await page.goto(`/${hash}`);
      // (A game opens as its round, behind the window: the round's own bar, no tab bar.)
      await expect(page.getByRole('navigation', { name: 'Main' }).or(page.locator('dialog.game-intro-dialog[open]')).first(), hash).toBeVisible();
      await page.waitForTimeout(700);
      for (const size of [{ width: 390, height: 664 }, { width: 375, height: 548 }]) {
        const at = `${hash} at ${size.width}×${size.height}`;
        await page.setViewportSize(size);
        await page.waitForTimeout(200); // laid out again
        // A game opens behind its "How to play" window: that is the screen, and it must fit without scrolling.
        const over = await page.evaluate(() => {
          const body = document.querySelector('dialog.game-intro-dialog[open] .glass-body');
          if (!body) return document.documentElement.scrollHeight - window.innerHeight;
          const box = body.closest('dialog')!.querySelector('.join-card')!.getBoundingClientRect();
          return Math.max(body.scrollHeight - body.clientHeight, box.bottom - window.innerHeight, -box.top);
        });
        expect(over, `${at} scrolls by ${over}px`).toBeLessThanOrEqual(0);
        // Not window.innerWidth: on a phone that grows with a page that's too wide, so nothing would ever be over.
        const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
        expect(wide, `${at} scrolls sideways`).toBeLessThanOrEqual(0);
      }
    }
  });

  for (const surface of ['globe', 'flat map'] as const) {
    test(`a long place name (two-line question) still fits a 375×548 phone: ${surface} (WM, 9 Dec 2026)`, async ({ page }, info) => {
      test.skip(!isPhone(info), 'phone layout');
      await page.setViewportSize({ width: 375, height: 548 });
      if (surface === 'flat map') {
        await page.addInitScript(() => {
          if (sessionStorage.getItem('seeded')) return;
          sessionStorage.setItem('seeded', '1');
          localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true, surfaces: { pinpoint: 'flat' } } }));
        });
      }
      await page.goto('/#/pinpoint/world/easy/all/play');
      await expect(questionHeading(page)).toHaveText('Location');
      await page.locator(surface === 'globe' ? '.globe-canvas' : '.world-map').first().waitFor();
      // CI drew such a name and the page scrolled by the second line (21 px): any long name does it.
      await page.locator('.prompt').evaluate((p) => (p.textContent = 'Drop your pin on South Georgia and the South Sandwich Islands.'));
      await expect.poll(() => page.locator('.prompt').evaluate((p) => Math.round(p.getBoundingClientRect().height))).toBeGreaterThan(30);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
      const last = (await page.getByRole('button', { name: /^(Drop pin|Submit)/ }).boundingBox())!;
      expect(last.y + last.height).toBeLessThanOrEqual(548);
    });
  }

  test('Map options: one button on the map has the rest, and the map the room (WM, 16 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000); // the 3D globe renders in software here: slow under parallel load
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/pinpoint/world/easy/all/play');
    const globe = page.locator('.globe-canvas');
    await expect(globe.locator('canvas')).toBeVisible({ timeout: 60_000 });
    const options = page.getByRole('button', { name: 'Map options' });
    // In the map's top right corner, with room for a finger. At the foot, where every question has its button, Skip
    // and Drop pin and no more; the map has all the room down to them.
    const [frame, button, main, dock] = [(await globe.boundingBox())!, (await options.boundingBox())!, (await page.locator('.drop-pin').boundingBox())!, (await page.locator('.answer-dock').boundingBox())!];
    expect(Math.abs(button.x + button.width - (frame.x + frame.width))).toBeLessThanOrEqual(1);
    expect(Math.abs(button.y - frame.y)).toBeLessThanOrEqual(1);
    expect(button.height).toBeGreaterThanOrEqual(44);
    await expect(page.locator('.answer-dock .actions-row').getByRole('button')).toHaveText(['Skip', /^Drop pin/]);
    await expect(page.locator('.globe-controls')).toHaveCount(0);
    expect(main.y + main.height, 'Drop pin is in the bar at the foot').toBeLessThanOrEqual(dock.y + dock.height);
    expect(548 - (dock.y + dock.height), 'no more than the page’s margin left over').toBeLessThanOrEqual(24);
    expect(dock.y - (frame.y + frame.height), 'the map comes down to the bar').toBeLessThanOrEqual(16);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);

    const sheet = page.getByRole('dialog', { name: 'Map options' });
    const help = sheet.getByRole('heading', { name: 'How to use the globe' });
    await options.click();
    // No tap as a way to answer: a phone has the crosshair only in a round (WM, 15 Dec 2026).
    await expect(sheet.getByRole('button')).toHaveText(['Close', 'Globe', 'Flat map']);
    await expect(sheet.getByRole('button', { name: 'Globe', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(help).toBeVisible();
    await expectNoAxeViolations(page, 'map options');
    await sheet.getByRole('button', { name: 'Flat map' }).click();
    await expect(sheet).toBeHidden();
    await expect(page.locator('.world-map')).toBeVisible();
    await expect(options).toBeFocused();
    await options.click();
    await expect(sheet.getByRole('button', { name: 'Flat map' })).toHaveAttribute('aria-pressed', 'true');
    await expect(help).toHaveCount(0);
    await sheet.getByRole('button', { name: 'Globe', exact: true }).click();
    await expect(globe.locator('canvas')).toBeVisible({ timeout: 60_000 });

    // Out of the way of the answer, and back for the next question.
    await page.locator('.drop-pin').click();
    await expect(page.locator('.feedback')).toBeVisible();
    await expect(options).toHaveCount(0);
    await next(page);
    await expect(options).toBeVisible();
    // China has one map, so nothing to choose.
    await page.goto('/#/pinpoint/china/easy/all/play');
    await expect(page.locator('.world-map')).toBeVisible();
    await expect(options).toHaveCount(0);
  });

  // The pin is where the globe opens, in Niger, south of Kazakhstan and north of Angola: standing up from its place, it
  // lost its head there (24 Dec 2026).
  for (const [unitId, name] of [['KAZ', 'Kazakhstan'], ['AGO', 'Angola']] as const) {
    test(`globe: the whole pin and the answer show in the middle of what the feedback card leaves in view: ${name}`, async ({ page }) => {
      test.setTimeout(180_000); // the 3D globe renders in software here: slow under parallel load
      await page.setViewportSize({ width: 375, height: 548 });
      await pinpointOn(page, unitId, name);
      await page.locator('.drop-pin').click();
      await expect(page.locator('.feedback')).toBeVisible();
      await expect(page.locator('.pin-fall'), 'one pin: the globe’s own').toHaveCount(0);
      // The feedback lies over the map's foot, above the bar with Next.
      const [frame, card] = [(await page.locator('.globe-canvas').boundingBox())!, (await page.locator('.feedback-slot').boundingBox())!];
      const inView = card.y - frame.y;
      expect(inView, 'the feedback is over the map').toBeLessThan(frame.height);
      // The card has both colours too: hidden, it keeps its place.
      await page.addStyleTag({ content: '.answer-dock { visibility: hidden !important; }' });
      await page.waitForTimeout(1_300); // its flight there is over
      await expect(async () => {
        const [answer, blue] = await coloursIn(page, '.globe-canvas', [[0, 1, 90], [2, 0, 80]]);
        const pin = (await page.locator('.globe-pin .pin-drawing').boundingBox())!;
        const [place, drawn, head, foot] = [answer!.y + frame.height / 2, blue!.y + frame.height / 2, pin.y - frame.y, pin.y + pin.height - frame.y];
        expect(head, 'the pin’s head is below the top').toBeGreaterThan(3);
        expect(foot, 'its tip is above the card').toBeLessThan(inView - 3);
        expect(drawn > head && drawn < foot, 'and it is drawn there').toBe(true);
        expect(place, 'the answer is below the top').toBeGreaterThan(inView * 0.1);
        expect(place, 'the answer is above the card').toBeLessThan(inView * 0.9);
        const [top, bottom] = [Math.min(head, place), Math.max(foot, place)];
        expect(Math.abs((top + bottom) / 2 - inView / 2), 'in the middle').toBeLessThan(inView * 0.15);
      }).toPass({ timeout: 60_000 }); // a picture of the globe can take ten seconds on a busy machine
    });
  }

  // Its picture stopped at a square: on a phone higher than that, the land ended in a hard line with an empty strip above.
  test('globe: on a tall phone it fills its frame, and is no bigger for it (WM, 24 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000); // the 3D globe renders in software here: slow under parallel load
    await pinpointOn(page, 'COD', 'DR Congo');
    const frame = (await page.locator('.globe-canvas').boundingBox())!;
    expect(frame.height, 'a tall frame').toBeGreaterThan(frame.width * 1.5);
    // The land is redder than anything else here (Map options and the crosshair are paler). All of the globe shows at first.
    const land = async () => (await colourIn(page, '.globe-canvas', 0, 2, 30))!;
    const { left, right } = await land();
    expect(Math.min(left, right), 'the globe is no wider than the frame').toBeGreaterThan(frame.width * 0.03);
    expect(Math.max(left, right), 'nor any smaller').toBeLessThan(frame.width * 0.08);
    // From closer, once the answer is in, there is land to the top.
    await page.locator('.drop-pin').click();
    await expect(page.locator('.feedback')).toBeVisible();
    // Hidden, the card keeps its place. With no graphics chip, as on GitHub, Chromium leaves out as much of the globe's top
    // as a solid card covers of its foot.
    await page.addStyleTag({ content: '.answer-dock { visibility: hidden !important; }' });
    await page.waitForTimeout(1_300); // its flight there is over
    await expect(async () => {
      expect((await land()).top, 'land at the top of the frame').toBeLessThan(5);
    }).toPass({ timeout: 60_000 }); // a picture of the globe can take ten seconds on a busy machine
  });

  test('globe: with Borders hidden the land is blank until the answer is in, and again for the next question, which starts from the whole globe (WM, 24 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000); // the 3D globe renders in software here: slow under parallel load
    await pinpointOn(page, 'MAR', 'Morocco', 'borderless');
    /**
     * In a part of the picture that is all land, measured from its middle: the pixels in any other colour. In the whole of
     * it: those in Western Sahara's grey, and the share that is land.
     */
    const seen = async (left: number, right: number, top: number, bottom: number): Promise<{ lines: number; grey: number; land: number }> => {
      const png = (await page.locator('.globe-canvas').screenshot({ scale: 'css' })).toString('base64');
      return page.evaluate(
        async ({ png, left, right, top, bottom }) => {
          const image = new Image();
          image.src = `data:image/png;base64,${png}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          [canvas.width, canvas.height] = [image.width, image.height];
          const ctx = canvas.getContext('2d')!;
          const rgb = (name: string): number[] => {
            ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
            ctx.fillRect(0, 0, 1, 1);
            return [...ctx.getImageData(0, 0, 1, 1).data.slice(0, 3)];
          };
          const [land, context] = [rgb('--color-land'), rgb('--color-context-land')];
          ctx.drawImage(image, 0, 0);
          const { data: px } = ctx.getImageData(0, 0, image.width, image.height);
          const off = (i: number, colour: number[]): number => Math.max(...colour.map((part, k) => Math.abs(px[i + k] - part)));
          let [lines, grey, dry] = [0, 0, 0];
          for (let i = 0; i < px.length; i += 4) {
            const [x, y] = [(i / 4) % image.width - image.width / 2, Math.floor(i / 4 / image.width) - image.height / 2];
            if (x >= left && x < right && y >= top && y < bottom && off(i, land) > 12) lines += 1;
            if (off(i, context) < 4) grey += 1;
            if (off(i, land) < 4) dry += 1;
          }
          return { lines, grey, land: (dry * 4) / px.length };
        },
        { png, left, right, top, bottom },
      );
    };
    // Right of the crosshair: Niger, Chad, Libya and Sudan.
    const blank = await seen(28, 75, -30, 45);
    expect(blank.lines, 'no line on the land').toBe(0);
    expect(blank.grey, 'nor any grey').toBeLessThan(30);
    /** Right in on what is under the crosshair: land fills most of the picture, not a fifth of it. */
    const closeIn = async (): Promise<void> => {
      await page.locator('.globe-canvas').focus();
      for (let i = 0; i < 6; i += 1) await page.keyboard.press('+');
      await expect.poll(async () => (await seen(0, 0, 0, 0)).land, { timeout: 60_000 }).toBeGreaterThan(0.5);
    };
    await closeIn();
    await page.locator('.drop-pin').click();
    await expect(page.locator('.feedback')).toBeVisible();
    // Its picture is whole only with the card hidden (see the test above).
    const hidden = await page.addStyleTag({ content: '.answer-dock { visibility: hidden !important; }' });
    await page.waitForTimeout(1_300); // its flight there is over
    await expect(async () => {
      const answered = await seen(-120, 10, -60, 60); // Mauritania, Mali, Burkina Faso and Niger
      expect(answered.lines, 'borders').toBeGreaterThan(100);
      expect(answered.grey, 'and grey').toBeGreaterThan(100);
    }).toPass({ timeout: 60_000 }); // a picture of the globe can take ten seconds on a busy machine
    await hidden.evaluate((style) => (style as HTMLElement).remove());
    await page.getByRole('button', { name: 'Next question →' }).click();
    await expect(page.locator('.globe-reticle')).toBeVisible();
    await expect(async () => {
      const again = await seen(20, 90, 30, 80); // Algeria, Mali and Niger
      expect(again.land, 'the whole globe, to steer by').toBeLessThan(0.3);
      expect(again.lines, 'no line on the land').toBe(0);
      expect(again.grey, 'nor any grey').toBeLessThan(30);
    }).toPass({ timeout: 60_000 });
    // So does the round on coming back to it, however close in it was left. Home is waited for, as a player has to: two
    // changes of address one straight after the other can reach the app as one, and the round's page, never left,
    // keeps its globe as close in as it was (seen now and then, 26 Dec 2026).
    await closeIn();
    await page.goto('/#/');
    await expect(page.locator('.globe-canvas')).toHaveCount(0);
    await page.goto('/#/pinpoint/world/borderless/all/play');
    await expect(page.locator('.globe-canvas canvas')).toBeVisible();
    await expect.poll(async () => (await seen(0, 0, 0, 0)).land, { timeout: 60_000 }).toBeLessThan(0.3);
  });

  test('globe: the small places’ circles lie over the land in a round: Liechtenstein, the answer, has its circle in the answer’s colour (WM, 28 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000); // the 3D globe renders in software here: slow under parallel load
    await pinpointOn(page, 'LIE', 'Liechtenstein');
    // Without Map options, whose letters Linux draws with red and blue edges (23 such pixels on GitHub, none on a Mac).
    await page.addStyleTag({ content: '.map-options { visibility: hidden !important; }' });
    /** The pixels of the globe that are the answer's colour: red far above green, as nothing else on it is. */
    const answerColour = (): Promise<Found> => colourIn(page, '.globe-canvas', 0, 1, 60);
    const inAnswerColour = async (): Promise<number> => (await answerColour())?.n ?? 0;
    const before = await answerColour();
    expect(before, `nothing marks the answer before it is given: ${JSON.stringify(before)}`).toBeNull();
    expect(await answerByKeyboard(page)).toBe('Location');
    // Its circle has no sea in it. Under the land, as the circles lay, there was nothing to show where the answer was:
    // the country itself is under a pixel wide from as far back as the globe stands to show the pin too.
    await page.addStyleTag({ content: '.answer-dock { visibility: hidden !important; }' });
    await expect.poll(inAnswerColour, { timeout: 60_000 }).toBeGreaterThan(20);
  });

  test('a pin falls onto the crosshair from the top of the map, faster and faster, and its tap is set for its landing (WM, 24 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000); // the 3D globe renders in software here: slow under parallel load
    await page.setViewportSize({ width: 375, height: 548 });
    type Heard = Held & { __tones: { type: string; at: number }[]; __ctx?: AudioContext };
    await page.addInitScript(() => {
      // When each tone is set to sound, on the page's clock, with no delay on its way out (a unit test has those).
      const w = window as unknown as Heard;
      w.__tones = [];
      const { start } = OscillatorNode.prototype;
      OscillatorNode.prototype.start = function (this: OscillatorNode, at = 0) {
        w.__tones.push({ type: this.type, at: performance.now() + (at - this.context.currentTime) * 1000 });
        start.call(this, at);
      };
      window.AudioContext = class extends AudioContext {
        constructor() {
          super();
          w.__ctx = this;
        }
      };
      Object.defineProperty(AudioContext.prototype, 'outputLatency', { get: () => 0 });
      AudioContext.prototype.getOutputTimestamp = () => ({ contextTime: 0, performanceTime: 0 });
    });
    await page.goto('/#/pinpoint/world/easy/all/play');
    const drop = page.locator('.drop-pin');
    await expect(drop).toBeVisible({ timeout: 60_000 });
    await page.locator('.prompt').click(); // the first touch wakes the sound
    await page.waitForFunction(() => (window as unknown as Heard).__ctx?.state === 'running');
    const AGO = 100;
    await holdDrop(page, AGO);
    await drop.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as Heard).__tones.map((t) => t.type)), { message: 'a whistle and a tap' }).toEqual(['sine', 'triangle']);
    const { tap, lands, places, middle, off } = await page.evaluate(() => {
      const { __tones: tones, __fall: animations = [] } = window as unknown as Heard;
      const fall = animations.find((a) => (a as CSSAnimation).animationName === 'pin-falls')!;
      const time = Number(fall.effect!.getComputedTiming().endTime);
      const lands = Number(fall.startTime) + time;
      const [frame, path, drawing] = ['.globe-canvas', '.pin-path', '.pin-path .pin-drawing'].map((s) => document.querySelector(s)!);
      const box = frame.getBoundingClientRect();
      // Stopped at every quarter of its own time, whatever the machine's.
      const places = [0, 0.25, 0.5, 0.75, 1].map((share) => {
        for (const a of animations) {
          a.pause();
          a.currentTime = share * time;
        }
        return { tip: path.getBoundingClientRect().bottom - box.top, top: drawing.getBoundingClientRect().top - box.top };
      });
      const globe = frame.querySelector('canvas')!.getBoundingClientRect();
      const off = Math.hypot(globe.x + globe.width / 2 - (box.x + box.width / 2), globe.y + globe.height / 2 - (box.y + box.height / 2));
      return { tap: tones[1].at, lands, places, middle: box.height / 2, off };
    });
    expect(Math.abs(tap - lands), `the tap is ${(tap - lands).toFixed(1)} ms from the landing`).toBeLessThan(AGO / 3);
    expect(places[0].top, 'all of it in view as it begins').toBeGreaterThanOrEqual(0);
    expect(places[0].tip, 'from the top').toBeLessThan(middle * 0.4);
    const steps = places.slice(1).map((place, i) => place.tip - places[i].tip);
    expect(steps, 'each quarter takes it further').toEqual([...steps].sort((a, b) => a - b));
    expect(steps[3], 'a good deal further').toBeGreaterThan(steps[0] * 3);
    expect(Math.abs(places[4].tip - middle), 'onto the crosshair').toBeLessThan(0.5);
    expect(off, 'which is over the globe’s own middle, where a pin is scored').toBeLessThan(0.1);
  });

  test('a right answer lights up and needs no pin, after a hint too (WM, 7 Dec 2026)', async ({ page }) => {
    test.setTimeout(120_000); // the 3D globe renders in software here: slow under parallel load
    await pinpointOn(page, 'NER', 'Niger'); // where the globe opens
    await page.getByRole('button', { name: /^Hint/ }).click();
    await page.locator('.drop-pin').click();
    await expect(page.locator('.feedback')).toContainText('8 out of 10 · gold');
    // The one that fell goes when the globe has drawn its own, or when none is coming.
    await expect(page.locator('.pin-fall')).toHaveCount(0);
    expect(await pinAt(page)).toBeNull();
  });

  test('globe: no tap or click is the answer: Drop pin is on a phone, Enter or Submit on a computer (WM, 15 and 16 Dec 2026)', { tag: '@desktop' }, async ({ page }, info) => {
    test.setTimeout(120_000); // the 3D globe renders in software here: slow under parallel load
    if (isPhone(info)) await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/pinpoint/world/easy/all/play');
    await page.locator('.globe-canvas, .world-map').first().waitFor({ timeout: 60_000 });
    if (!(await page.locator('.globe-canvas').count())) test.skip(true, 'no globe in this browser');
    await page.locator('.globe-canvas canvas').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500); // the opening view settles
    // Held as long as a finger's tap: the globe finds what is under it once a frame, so an instant one is missed.
    const press = async (x: number, y: number) => {
      const box = (await page.locator('.globe-canvas').boundingBox())!;
      await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
      await page.mouse.down();
      await page.waitForTimeout(100);
      await page.mouse.up();
      await page.waitForTimeout(400);
    };
    const where = async () => /Pin at .*?° [EW]/.exec((await page.locator('#globe-pin-status').textContent()) ?? '')?.[0] ?? '';
    const main = page.locator('.drop-pin');
    if (isPhone(info)) {
      // The crosshair only (Map options has no other way to offer): a tap does nothing.
      await press(0.6, 0.4);
      expect(await where()).toBe('');
    } else {
      await main.click();
      await expect(page.locator('#answer-error')).toHaveText('Tap the map to drop your pin first.');
      await press(0.5, 0.5);
      await expect.poll(where).not.toBe('');
      const first = await where();
      await press(0.6, 0.4);
      await expect.poll(where).not.toBe(first);
    }
    const pin = await where();
    await expect(page.locator('.feedback'), 'nothing is sent yet').toHaveCount(0);
    if (isPhone(info)) await main.click();
    else {
      await page.locator('.globe-canvas').focus();
      await page.keyboard.press('Enter'); // the pin as placed: no new one at the centre
    }
    await expect(page.locator('.feedback')).toBeVisible();
    expect(pin !== '').toBe(!isPhone(info));
  });

  for (const [scope, height] of [['world', 664], ['world', 548], ['china', 664], ['china', 548]] as const) {
    // A computer has one size here, so it runs once for each map.
    const tag = height === 664 ? ['@desktop'] : [];
    test(`flat map, ${scope}, ${height} px tall: a tap places the pin, another moves it, Submit sends it (WM, 15 Dec 2026)`, { tag }, async ({ page }, info) => {
      test.skip(!isPhone(info) && height === 548, 'phone layout');
      if (isPhone(info)) await page.setViewportSize({ width: height === 548 ? 375 : 390, height });
      await page.addInitScript(() => {
        if (sessionStorage.getItem('seeded')) return;
        sessionStorage.setItem('seeded', '1');
        localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { muted: true, surfaces: { pinpoint: 'flat' } } }));
      });
      const map = page.locator('.world-map').first();
      const submit = page.getByRole('button', { name: 'Submit', exact: true });
      const pin = page.locator('.world-map .guess-marker');
      const at = async (x: number, y: number) => {
        const box = (await map.boundingBox())!;
        await page.mouse.click(box.x + box.width * x, box.y + box.height * y);
      };
      await page.goto(`/#/pinpoint/${scope}/easy/all/play`);
      await map.waitFor();
      await page.waitForTimeout(500); // past the double-tap guard
      if (isPhone(info)) {
        expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight), 'the question fits').toBeLessThanOrEqual(0);
        const box = (await submit.boundingBox())!;
        expect(box.y + box.height, 'Submit is on screen').toBeLessThanOrEqual(height);
      }
      const still = (await map.boundingBox())!;
      await submit.click();
      await expect(page.locator('#answer-error')).toHaveText('Tap the map to drop your pin first.');
      // Over the button, on the map's foot: the map never changes its size for a line of text.
      expect((await map.boundingBox())!, 'the map holds still').toEqual(still);
      await at(0.5, 0.5);
      await expect(pin).toHaveCount(1);
      await expect(page.locator('#answer-error')).toHaveCount(0);
      expect((await map.boundingBox())!, 'and when the line goes').toEqual(still);
      const first = (await pin.boundingBox())!;
      await at(0.1, 0.1);
      await expect.poll(async () => (await pin.boundingBox())!.x).toBeLessThan(first.x - 50);
      await expect(page.locator('.feedback'), 'neither tap was the answer').toHaveCount(0);
      await submit.click();
      await expect(page.locator('.feedback')).toBeVisible();
      await expect(submit).toBeHidden();
      // The answer, and the pin if one is drawn, are in sight: inside the map and clear of the feedback over its foot.
      await expect(async () => {
        const out = await page.evaluate(() => {
          const frame = document.querySelector('.world-map')!.getBoundingClientRect();
          const foot = Math.min(frame.bottom, document.querySelector('.feedback-slot')!.getBoundingClientRect().top);
          return [...document.querySelectorAll('.world-map .marker')]
            .map((m) => m.getBoundingClientRect())
            .map((r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 }))
            .filter((c) => c.x < frame.left || c.x > frame.right || c.y < frame.top || c.y > foot);
        });
        expect(out).toEqual([]);
      }).toPass({ timeout: 5000 });
    });
  }

  test('the Daily’s banner says what a Daily is until a first one is finished here (WM, 22 Dec 2026)', async ({ page }) => {
    await page.clock.install({ time: new Date('2026-12-04T10:00:00Z') });
    await page.goto('/#/');
    await expect(page.locator('.daily-card .daily-says')).toHaveText('Five questions. One go.');
    // 中国's Daily has five too: its six kinds of question take turns.
    await page.goto('/#/china');
    await expect(page.locator('.daily-card .daily-says')).toHaveText('Five questions. One go.');
    // One finished, on any day and in either scope, and the line has done its work.
    await page.evaluate(() => {
      const daily = { scope: 'world', day: '2026-12-02', number: 2, dimensions: [], unitIds: [], scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: '2026-12-02T09:00:00.000Z', results: [] };
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, dailies: { 'world:2026-12-02': daily } }));
    });
    for (const hash of ['#/', '#/china']) {
      await page.goto(`/${hash}`);
      await page.reload();
      await expect(page.locator('.daily-card .feature-title')).toHaveText('Daily #4');
      await expect(page.locator('.daily-card .daily-says')).toHaveCount(0);
    }
  });

  test('each game’s line is whole on every phone: a line of two sentences breaks between them, never inside one (WM, 22 Dec 2026)', async ({ page }) => {
    for (const width of [320, 360, 375, 390]) {
      await page.setViewportSize({ width, height: 664 });
      for (const hash of ['#/', '#/china']) {
        await page.goto(`/${hash}`);
        await expect(page.locator('.mode-tile').first()).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const faults = await page.evaluate(() => {
          const out: string[] = [];
          for (const text of document.querySelectorAll<HTMLElement>('.mode-tile-text')) {
            if (text.scrollWidth > text.clientWidth + 1) out.push(`cut off: ${text.textContent}`);
          }
          for (const part of document.querySelectorAll<HTMLElement>('.mode-tile-sentence')) {
            if (part.getClientRects().length > 1) out.push(`broken: ${part.textContent}`);
          }
          return out;
        });
        expect(faults, `${hash} at ${width} px`).toEqual([]);
      }
    }
    // Free Practice's two sentences: side by side on every phone, the narrowest included, since the second became
    // "With hints." (WM, 23 Dec 2026; until then it was longer, and went under the first on the narrowest).
    const parts = page.locator('.mode-classic .mode-tile-sentence');
    const tops = () => parts.evaluateAll((all) => all.map((part) => Math.round(part.getBoundingClientRect().top)));
    await page.setViewportSize({ width: 390, height: 664 });
    await page.goto('/#/');
    await expect(parts).toHaveText(['Unlimited practice for the Daily.', 'With hints.']);
    await expect.poll(async () => new Set(await tops()).size).toBe(1);
    await page.setViewportSize({ width: 320, height: 664 });
    await expect.poll(async () => new Set(await tops()).size).toBe(1);
    // Where two sentences don't fit side by side, the second goes to a line of its own, and both stay whole. No phone
    // is that narrow for this line any more, so the line is given the room of its first sentence alone.
    await page.locator('.mode-classic .mode-tile-line').evaluate((line) => {
      const first = line.querySelector('.mode-tile-sentence')!;
      (line as HTMLElement).style.width = `${Math.ceil(first.getBoundingClientRect().width) + 2}px`;
    });
    await expect.poll(async () => new Set(await tops()).size).toBe(2);
    expect(await parts.evaluateAll((all) => all.map((part) => part.getClientRects().length))).toEqual([1, 1]);
  });

  test('the tightest fit: the smallest iPhone, 中国’s seven games, a review due and no Daily finished yet, and every row is still in view (WM, 22 Dec 2026)', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 548 });
    await page.goto('/#/china');
    await page.evaluate(() => {
      const card = { due: '2026-01-01T00:00:00.000Z', stability: 1, difficulty: 5, scheduled_days: 1, reps: 1, lapses: 1, learning_steps: 0, state: 2 };
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, srs: { 'china:CN-GD:capital': card } }));
    });
    await page.reload();
    const rows = page.locator('nav.mode-tiles .mode-tile');
    await expect(rows).toHaveCount(8);
    await expect(rows.first()).toHaveClass(/\bmode-review\b/);
    await expect(page.getByRole('button', { name: /^Review\s*1 place due/ })).toBeVisible();
    await expect(page.locator('.daily-card .daily-says')).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    const fit = await page.evaluate(() => {
      // The games are on a card, and what would scroll, were there too many, is the stage the card stands in.
      const stage = document.querySelector('.games-stage')!;
      const bar = document.querySelector('.tab-bar')!.getBoundingClientRect().top;
      const boxes = [...stage.querySelectorAll('nav.mode-tiles .mode-tile')].map((row) => row.getBoundingClientRect());
      return {
        list: stage.scrollHeight - stage.clientHeight,
        page: document.documentElement.scrollHeight - window.innerHeight,
        underTheBar: boxes.filter((box) => box.bottom > bar + 0.5).length,
        shortest: Math.floor(Math.min(...boxes.map((box) => box.height))),
      };
    });
    expect(fit).toEqual({ list: 0, page: 0, underTheBar: 0, shortest: fit.shortest });
    expect(fit.shortest).toBeGreaterThanOrEqual(40);
    // Its heading has room there too, since the level and the streak left the top of the page (WM, 24 Dec 2026).
    expect((await page.getByRole('heading', { name: 'The games' }).boundingBox())!.height).toBeGreaterThan(10);
    // An iPhone 16 (393×659 in Safari) keeps the full headline, and the eight rows still fit under it.
    await page.setViewportSize({ width: 393, height: 659 });
    const tall = await page.evaluate(() => {
      const stage = document.querySelector('.games-stage')!;
      return { list: stage.scrollHeight - stage.clientHeight, page: document.documentElement.scrollHeight - window.innerHeight, title: parseFloat(getComputedStyle(document.querySelector('.daily-card .feature-title')!).fontSize) };
    });
    expect(tall).toEqual({ list: 0, page: 0, title: 36 });
  });

  test('Quick Pick asks how hard in its own window; a round left under way comes back at its own level (WM, 23 Dec 2026)', async ({ page }) => {
    const intro = page.getByRole('dialog', { name: 'Quick Pick Name countries on the map' });
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Quick Pick/ }).click();
    await expect(page).toHaveURL(/#\/choice\/world\/all$/);
    // A new player starts at Easy: the well-known countries, with no clock. The smallest countries aren't offered at
    // any: they'd be a dot. All three are listed, each with what it asks (WM, 28 Dec 2026).
    await expect(intro.getByRole('button')).toHaveText(['Easy', 'Normal', 'Hard', 'Play']);
    await expect(intro.getByRole('button', { name: 'Easy' })).toHaveAttribute('aria-pressed', 'true');
    await expect(intro.locator('.level-asks')).toHaveText(['125 countries. Untimed.', '125 countries. 10 seconds each.', '175 countries. 10 seconds each.']);
    await intro.getByRole('button', { name: 'Hard' }).click();
    await expect(intro.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true');
    await intro.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.locator('.choice-option')).toHaveCount(4);
    await page.goto('/#/');
    await expect(page.locator('.mode-choice .mode-tile-paused')).toHaveText('Resume');
    // Its row says the difficulty the round is at, as plain words: it isn't to be changed under a round.
    await expect(page.locator('.mode-choice .mode-tile-at')).toHaveText('Difficulty: Hard');
    await expect(page.locator('.mode-choice .mode-tile-difficulty')).toHaveCount(0);
    await page.getByRole('button', { name: /^Quick Pick/ }).click();
    await expect(page.locator('.round-title')).toContainText('Quick Pick · Hard');
    // Ended, the next one starts at the level last played.
    await page.getByRole('button', { name: 'Leave this round' }).click();
    await page.getByRole('button', { name: 'Quit round' }).click();
    await expect(page.getByRole('button', { name: 'Hard, Quick Pick difficulty', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /^Quick Pick/ }).click();
    await expect(intro.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('Quick Pick keeps a best for each level: someone who played before there were any goes on at Hard, which asks what it asked then, with theirs', async ({ page }) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
      if (localStorage.length === 0)
        localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: {}, bests: { 'marks:nameit:world:all': 100 } }));
    });
    const intro = page.getByRole('dialog', { name: 'Quick Pick Name countries on the map' });
    await page.goto('/#/choice/world/all');
    await expect(intro.getByRole('button', { name: 'Hard' })).toHaveAttribute('aria-pressed', 'true');
    await intro.getByRole('button', { name: 'Normal' }).click();
    await intro.getByRole('button', { name: 'Play', exact: true }).click();
    for (let i = 0; i < 10; i += 1) {
      await page.waitForTimeout(500); // past the double-tap guard
      await page.keyboard.press(String((i % 4) + 1));
      await expect(page.locator('.spot-answer')).toBeVisible();
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
    }
    await expect(page.locator('.quiz-card .eyebrow').first()).toHaveText('Quick Pick complete · Normal · World');
    const round = Number(/(\d+) out of 100/.exec((await page.getByRole('heading', { name: /^Round complete/ }).innerText()).replace(/\s+/g, ' '))![1]);
    const bests = await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-v3')!).bests as Record<string, number>);
    expect(bests['marks:nameit:world:all'], 'the best at Hard is left alone').toBe(100);
    expect(bests['marks:nameit:world:all:easy'] ?? 0, 'and this round set its own, where Normal’s is kept').toBe(round);
    expect(bests['marks:nameit:world:all:untimed'], 'Easy has none').toBeUndefined();
    // The way to the other level: back to the window, where the one just played is chosen.
    await page.waitForTimeout(400); // the results' buttons ignore the second half of a double tap on See results
    await page.getByRole('button', { name: 'Change difficulty' }).click();
    await expect(intro.getByRole('button', { name: 'Normal' })).toHaveAttribute('aria-pressed', 'true');
  });

  test('globe: the next question starts over the right answer just shown, not over the last pin (WM, 15 Dec 2026)', async ({ page }) => {
    test.setTimeout(120_000); // the 3D globe renders in software here: slow under parallel load
    await page.goto('/#/pinpoint/world/easy/all/play');
    await page.locator('.globe-canvas, .world-map').first().waitFor({ timeout: 60_000 });
    const globe = page.locator('.globe-canvas');
    if (!(await globe.count())) test.skip(true, 'no globe in this browser');
    await globe.locator('canvas').waitFor({ timeout: 60_000 });
    await page.waitForTimeout(1500); // the opening view settles
    /** Where the centre of the globe is, as a screen reader is told after a key (zooming leaves it where it is). */
    const centre = async (): Promise<{ lat: number; lng: number }> => {
      await globe.focus();
      await page.keyboard.press('+');
      await page.waitForTimeout(1000);
      const status = page.locator('#globe-pin-status');
      await expect(status).toContainText(/Reticle at/);
      const [, lat, ns, lng, ew] = /Reticle at (\d+\.\d)° ([NS]), (\d+\.\d)° ([EW])/.exec((await status.textContent())!)!;
      return { lat: Number(lat) * (ns === 'S' ? -1 : 1), lng: Number(lng) * (ew === 'W' ? -1 : 1) };
    };
    const apart = (a: { lat: number; lng: number }, b: { lat: number; lng: number }): number =>
      Math.max(Math.abs(a.lat - b.lat), Math.abs(((((a.lng - b.lng + 180) % 360) + 360) % 360) - 180));
    // Far from anything asked about: the empty South Pacific.
    await globe.focus();
    for (let i = 0; i < 8; i += 1) await page.keyboard.press('ArrowDown');
    for (let i = 0; i < 13; i += 1) await page.keyboard.press('ArrowLeft');
    await page.waitForTimeout(600);
    const pin = await centre();
    await expect(globe).toHaveAttribute('aria-label', /Enter drops a pin at the centre and submits it\.$/);
    await page.keyboard.press('Enter'); // the answer, once the pin lands
    await expect(page.locator('.feedback')).toBeVisible();
    const answer = await page.evaluate(async () => {
      const key = Object.keys(localStorage).find((k) => k.startsWith('geofusion-run:'))!;
      const run = JSON.parse(localStorage.getItem(key)!) as { questions: { unitId: string }[] };
      const data = (await (await fetch('/data/country-registry.min.json')).json()) as { countries: { iso3: string; labelPoint: { lat: number; lng: number } }[] };
      return data.countries.find((c) => c.iso3 === run.questions[0].unitId)!.labelPoint;
    });
    expect(apart(pin, answer), 'the pin was nowhere near').toBeGreaterThan(15);
    await next(page); // before the fly-to has ended
    await expect(page.locator('.feedback')).toHaveCount(0);
    await page.waitForTimeout(1500);
    expect(apart(await centre(), answer)).toBeLessThan(3);
  });
});

test.describe('fallback', () => {
  test('@fallback with WebGL off, the location question uses the flat map with the same flow', async ({ page }, info) => {
    test.skip(info.project.name !== 'no-webgl', 'runs on the no-WebGL profile');
    await page.goto('/#/classic/world/play');
    for (let i = 0; i < 5; i += 1) {
      await expect(questionHeading(page)).toHaveText(DIMENSIONS);
      if ((await questionHeading(page).innerText()).trim() === 'Location') {
        await expect(page.locator('.world-map').first()).toBeVisible();
        await expect(page.locator('.surface-note')).toContainText('can’t draw the 3D globe');
        await expect(page.getByRole('button', { name: 'Map options' }), 'nothing to choose').toHaveCount(0);
        await answerByKeyboard(page);
        await shot(page, { path: `${SHOTS}/no-webgl-classic-location.png`, fullPage: true });
        return;
      }
      await answerByKeyboard(page);
      await next(page);
    }
    throw new Error('no location question in the round');
  });
});

test.describe('phase 3d: round frame', () => {
  // WM #1/#3: on a phone, the question, the answer and Submit / Next fit one screen, with no scrolling, down or
  // sideways (F7). 390×664 and 375×548 are what iPhone Safari leaves once its toolbars show (WM, 6 Dec 2026: Next
  // was often below the fold on a real iPhone); a taller screen has more room for the same layout. China's round
  // also asks for a Chinese name.
  for (const [scope, questions, size] of [
    ['world', 5, { width: 390, height: 664 }],
    ['china', 6, { width: 375, height: 548 }],
  ] as const) {
    test(`Submit and Next are on screen at ${size.width}×${size.height}, and nothing scrolls sideways: ${scope}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(size);
      await page.goto(`/#/classic/${scope}/play`);
      const onScreen = async (name: RegExp, label: string) => {
        const box = await page.getByRole('button', { name }).first().boundingBox();
        expect(box, label).not.toBeNull();
        expect(box!.y, label).toBeGreaterThanOrEqual(0);
        expect(box!.y + box!.height, label).toBeLessThanOrEqual(size.height + 1);
      };
      const sideways = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      for (let i = 0; i < questions; i += 1) {
        await expect(questionHeading(page)).toHaveText(DIMENSIONS);
        const dimension = (await questionHeading(page).innerText()).trim();
        await page.evaluate(() => window.scrollTo(0, 0));
        if (dimension !== 'Location') await onScreen(/^Submit$/, `${dimension}: Submit`);
        await answerByKeyboard(page);
        await expect(page.locator('.feedback')).toBeVisible();
        await onScreen(/Next|See results|Finish/i, `${dimension}: Next`);
        expect(await sideways(), `${dimension} scrolls sideways`).toBeLessThanOrEqual(0);
        await next(page);
      }
      await expect(page.getByRole('heading', { name: new RegExp(`^Round complete: \\d+ out of ${questions * 10}$`) })).toBeVisible();
      expect(await sideways(), 'the summary scrolls sideways').toBeLessThanOrEqual(0);
    });
  }
});

test.describe('phase 3e: other modes in the round frame', () => {
  test('Silhouette on a small phone: one-line bar, guess chips, and the guess box on screen', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/#/silhouette/world');
    await page.getByRole('button', { name: /^(Play|Start a new round)$/ }).click();
    await expect(page.locator('.round-bar')).toBeVisible();
    expect((await page.locator('.round-bar').boundingBox())?.height ?? 99).toBeLessThanOrEqual(48);
    await page.waitForTimeout(400);
    await pickPlace(page, 'Iceland');
    await expect(page.locator('.clue-slot.filled').first()).toBeVisible();
    // The table stays for screen readers.
    await expect(page.getByRole('table', { name: 'Your guesses so far' })).toHaveCount(1);
    await page.evaluate(() => window.scrollTo(0, 0));
    const button = page.getByRole('button', { name: /^(Guess|Next outline →)$/ });
    const box = await button.boundingBox();
    expect(box && box.y + box.height).toBeLessThanOrEqual(667);
    await expectNoAxeViolations(page, 'silhouette phone round');
  });

  test('Silhouette: the outline keeps its size from the question to the answer, on a short phone too', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    const height = (): Promise<number> => page.locator('.quiz-card.silhouette > .outline-preview svg').evaluate((svg) => Math.round(svg.getBoundingClientRect().height));
    await page.goto('/#/silhouette/world/play');
    for (const tall of [548, 664]) {
      await page.setViewportSize({ width: 375, height: tall });
      await expect(page.locator('.guess-form')).toBeVisible();
      // While the screen loads it is 0 px high, and can be again for a moment: the height once it stays.
      let asked = 0;
      await expect(async () => {
        const first = await height();
        await page.waitForTimeout(300);
        asked = await height();
        expect(asked).toBeGreaterThan(100);
        expect(asked).toBe(first);
      }).toPass();
      await page.getByRole('button', { name: 'Give up', exact: true }).click();
      await page.getByRole('button', { name: 'Give up?', exact: true }).click();
      await expect(page.locator('.silhouette-reveal')).toBeVisible();
      expect(await height(), `${tall} px high`).toBe(asked);
      await page.getByRole('button', { name: 'Next outline →' }).click();
    }
  });

  test('Learn on a phone: the A–Z list opens in a sheet, and a choice closes it', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    await page.goto('/#/learn/world');
    await expect(page.locator('.place-option')).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);
    await page.getByRole('button', { name: 'A–Z' }).click();
    const sheet = page.getByRole('dialog', { name: /A–Z/ });
    await expect(sheet.locator('.place-option').first()).toBeVisible();
    await sheet.getByRole('button', { name: 'Japan' }).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(/#\/learn\/world\/JPN$/);
    await expect(page.getByRole('heading', { level: 2, name: /Japan/ })).toBeVisible();
  });

  test('Learn with the crosshair: "Choose" fits its button, all of it in view under the map (WM, 9 Dec 2026)', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    await page.goto('/#/learn/world');
    await mapOption(page, 'The crosshair');
    const choose = page.getByRole('button', { name: 'Choose the place' });
    await expect(choose).toBeVisible({ timeout: 60_000 }); // waits for the globe
    const fit = await page.evaluate(() => {
      const button = document.querySelector('.globe-controls .drop-pin') as HTMLElement;
      const box = button.getBoundingClientRect();
      const text = [...button.childNodes].filter((n) => n.nodeType === 3 || (n as HTMLElement).className !== 'phone-sr-only');
      const range = document.createRange();
      const widths = text.map((n) => {
        range.selectNodeContents(n);
        return range.getBoundingClientRect();
      });
      const map = document.querySelector('.learn-map')!.getBoundingClientRect(); // it clips what runs past its edge
      return {
        textInside: widths.every((w) => w.left >= box.left - 0.5 && w.right <= box.right + 0.5),
        inView: box.left >= map.left - 0.5 && box.right <= map.right + 0.5 && box.bottom <= map.bottom + 0.5,
      };
    });
    expect(fit).toEqual({ textInside: true, inView: true });
  });

  test('the logo in the top bar is 40 px (WM, 9 Dec 2026)', async ({ page }) => {
    await page.goto('/#/results/world');
    const box = await page.locator('.site-bar .logo').boundingBox();
    expect(Math.round(box!.width)).toBe(40);
    expect(Math.round(box!.height)).toBe(40);
    // It must not squeeze the screen's name: the longest one shows whole.
    const clipped = await page.locator('.site-title').evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(clipped).toBe(false);
  });
});

test.describe('phase 3e′: Silhouette neighbour clues', () => {
  test('a place picked while a stylesheet is still loading, then Enter: it is guessed (Safari lost the focus, 15 Dec 2026)', async ({ page }) => {
    await page.route('**/still-loading.css', () => undefined); // never answered, as on a slow connection
    await page.goto('/#/silhouette/world/play');
    await expect(page.locator('.guess-form')).toBeVisible();
    await page.evaluate(() => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = '/still-loading.css';
      document.head.append(link);
    });
    await pickPlace(page, 'Iceland', false);
    await expect(page.locator('.guess-form button[type="submit"]')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.locator('.guess-table tbody tr, .feedback').first()).toBeVisible();
  });

  test('only a wrong guess that borders the answer is outlined; any other guess adds nothing (WM, 9 Dec 2026)', async ({ page }) => {
    // A fixed round: South Africa first. Guessing South Korea once showed Zimbabwe's outline.
    await page.goto('/#/');
    await page.evaluate(() => {
      const run = { runId: 'e2e-sil', v: 1, scope: 'world', index: 0, items: ['ZAF', 'FRA', 'BRA', 'IND', 'EGY'].map((unitId) => ({ unitId, guesses: [], done: false })) };
      sessionStorage.setItem('geofusion-silhouette-round', JSON.stringify(run));
      localStorage.setItem('geofusion-run:e2e-sil', JSON.stringify(run));
    });
    await page.goto('/#/silhouette/world/resume');
    await expect(page.locator('.guess-form')).toBeVisible();
    await expect(page.locator('.outline-around')).toHaveCount(0);
    await pickPlace(page, 'South Korea');
    await expect(page.locator('.guess-table tbody tr')).toHaveCount(1);
    // Read out: which way the mystery place lies, seen from the guess (WM, 13 Dec 2026).
    await expect(page.locator('main [role="status"]').filter({ hasText: 'South Korea' })).toContainText(/The mystery place is [\d,]+ km to the [a-z-]+ of South Korea, \d+% proximity/);
    await expect(page.locator('.outline-around')).toHaveCount(0);
    await pickPlace(page, 'Zimbabwe');
    await expect(page.locator('.guess-table tbody tr')).toHaveCount(2);
    await expect(page.locator('.outline-around')).toHaveCount(1);
    await expect(page.locator('[role="status"]').filter({ hasText: 'Zimbabwe' })).toContainText('It borders the mystery place');
    // The closed picker keeps nothing, its copy of the outline included, without waiting to be told it has closed:
    // Chromium tells it only with the next frame, and this test was sometimes quicker, finding two outlines below
    // (21 Dec 2026). The message is held back for the rest of the test, so the picker can't count on it.
    await page.evaluate(() => window.addEventListener('close', (event) => event.stopImmediatePropagation(), true));
    await pickPlace(page, 'Iceland');
    await expect(page.locator('.guess-table tbody tr')).toHaveCount(3);
    await expect(page.locator('.pick-window .sheet-body')).toHaveCount(0);
    await expect(page.locator('.outline-around')).toHaveCount(1);
    // Outlines only: no name, title or id anywhere on them.
    const named = await page.locator('.outline-preview svg').evaluate((svg) => svg.querySelectorAll('title, text, [id], .outline-around[aria-label]').length);
    expect(named).toBe(0);
    // No hint lines (WM, 8 Dec 2026): nothing says which way a neighbour is, its size or a shared border.
    // (The status line for screen readers names the guess's own direction: left out here.)
    const text = await page.locator('main').evaluate((main) => {
      const copy = main.cloneNode(true) as HTMLElement;
      copy.querySelectorAll('[role="status"]').forEach((el) => el.remove());
      return copy.textContent ?? '';
    });
    expect(text).not.toMatch(/to the (north|south|east|west)|all around|times the size|the same size|the size|shares a border|no shared border/i);
    await expect(page.locator('.neighbour-clues')).toHaveCount(0);
    // The arrows' key says which way they point: from the guess towards the mystery place.
    await expect(page.locator('.guess-key')).toHaveText('Arrows point from your guess towards the mystery place, as on a world map.');
    await expectNoAxeViolations(page, 'silhouette clues');
  });
});

test.describe('phase 3f: Bigger or Smaller E3', () => {
  test('after a right answer it still asks for the bigger one (WM, 7 Dec 2026)', async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto('/#/bigger/world/play');
    for (let attempt = 0; attempt < 12; attempt += 1) {
      await expect(page.getByRole('heading', { name: /^Which (has more people|has the larger area)\?$/ })).toBeVisible();
      const first = (await page.locator('.pair-name').first().innerText()).trim();
      await page.waitForTimeout(450);
      await page.keyboard.press('1');
      await expect(page.locator('.pair-value')).toHaveCount(2);
      const right = (await page.locator('.pair-window.right').count()) > 0;
      await page.waitForTimeout(500);
      await page.keyboard.press('Enter');
      if (right) {
        await expect(page.getByRole('heading', { name: /^Which (has more people|has the larger area)\?$/ })).toBeVisible();
        // The picked place stays on unless no fair opponent fits the band (a giant like Canada): then a
        // fresh pair, by design. The stay rule itself is covered by the unit simulation.
        expect(await page.locator('.pair-name').filter({ hasText: first }).count()).toBeLessThanOrEqual(1);
        await expect(page.locator('.chain-bar .sr-only')).toHaveText(/^Chain 1, /);
        return;
      }
      await page.getByRole('button', { name: 'Play again' }).click();
    }
    throw new Error('no right answer in 12 tries');
  });
});

const SPOT_SHOTS = 'docs/screenshots/phase3g';

test.describe('phase 3g: Quick Pick', () => {
  test('from Play: a highlighted place, four names, keys 1–4; no name on the map; summary without stamps', { tag: '@desktop' }, async ({ page }, info) => {
    test.setTimeout(120_000);
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Quick Pick/ }).click();
    await page.getByRole('button', { name: 'Play', exact: true }).click(); // its start screen first (13 Dec 2026)
    await expect(page).toHaveURL(/#\/choice\/world\/all$/);
    for (let i = 0; i < 10; i += 1) {
      await expect(page.locator('.choice-option')).toHaveCount(4);
      // The map names nothing: no text or title inside it, and its description has no option's name.
      const map = page.locator('.spot-map svg');
      expect(await map.evaluate((svg) => svg.querySelectorAll('text, title').length)).toBe(0);
      const description = (await map.getAttribute('aria-label')) ?? '';
      for (const option of await page.locator('.choice-option').allInnerTexts()) {
        const name = option.replace(/^\d\s*/, '').trim();
        expect(description.includes(name), `map description names ${name}`).toBe(false);
      }
      if (i === 0) {
        await expectNoAxeViolations(page, 'name it question');
        await shot(page, { path: `${SPOT_SHOTS}/${info.project.name}-spot-question.png`, fullPage: true });
      }
      await page.waitForTimeout(400);
      await page.keyboard.press(String((i % 4) + 1));
      await expect(page.locator('.spot-answer')).toBeVisible();
      if (i === 0) await expectNoAxeViolations(page, 'name it answered');
      if (i === 0) await shot(page, { path: `${SPOT_SHOTS}/${info.project.name}-spot-answer.png`, fullPage: true });
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
    }
    // In marks: ten a question, so a round in World is out of 100 (since 23 Dec 2026; it was "/ 50,000").
    await expect(page.getByRole('heading', { name: /^Round complete: \d+ out of 100\. \d+ of 10 correct$/ })).toBeVisible();
    await expect(page.locator('.passport-new')).toHaveCount(0);
    await expectSummaryFits(page, 'name it summary');
    await expectNoAxeViolations(page, 'name it summary');
    await shot(page, { path: `${SPOT_SHOTS}/${info.project.name}-spot-summary.png`, fullPage: true });
  });
});

test.describe('Quick Pick countdown', () => {
  test('10 seconds a question: the bar runs down, running out is a miss, and nothing moves', async ({ page }) => {
    await quickPickTimed(page);
    await page.clock.install();
    await page.goto('/#/choice/world/all/play');
    await expect(page.locator('.spot-timer-track')).toBeVisible();
    const boxes = () =>
      page.evaluate(() =>
        ['.spot-timer-track', '.spot-map', '.spot-window'].flatMap((s) => {
          const b = document.querySelector(s)!.getBoundingClientRect();
          return [b.top, b.height];
        }),
      );
    // Measured once the layout has settled (fonts and the map drawn): measured too early, the map's height
    // could still change by a pixel or two as it loaded, and the check failed now and then on CI.
    await page.evaluate(() => document.fonts.ready);
    let before = await boxes();
    await expect
      .poll(async () => {
        const now = await boxes();
        const same = now.every((v, i) => Math.abs(v - before[i]) < 0.5);
        before = now;
        return same;
      }, { intervals: [250] })
      .toBe(true);
    // Within 2 px: the map fills the space left, which sub-pixel layout rounds either way. WebKit and Chromium
    // phones sometimes gave 1.6 px (unseeable) and the check failed now and then (WM, 10 Dec 2026; was 1 px).
    const unmoved = async () => (await boxes()).forEach((v, i) => expect(Math.abs(v - before[i]), `box value ${i}`).toBeLessThanOrEqual(2));
    // Teal with time to spare, gold from half, claret for the last quarter (WM, 23 Dec 2026).
    const bar = page.locator('.spot-timer-fill');
    await expect(bar).toHaveAttribute('data-left', 'plenty');
    await page.clock.runFor(5_000);
    await expect(bar).toHaveAttribute('data-left', 'low');
    await expect(page.locator('.spot-timer-seconds')).toHaveText('5 s');
    await expect(page.locator('.spot-timer-seconds')).toHaveAccessibleName('5 seconds left');
    await page.clock.runFor(6_000);
    await expect(bar).toHaveAttribute('data-left', 'last');
    // The place's name, and under it what happened; the names are gone from the window.
    await expect(page.locator('.spot-said p')).toHaveText(/^\S.*Time’s up\.$/);
    await expect(page.locator('.choice-option')).toHaveCount(0);
    await expect(page.getByRole('status').filter({ hasText: 'It was' })).toHaveText(/^Time’s up\. It was .+\.$/);
    // (The 0 in its disc, then the same in words for a screen reader.)
    await expect(page.locator('.spot-said .score-chip.miss')).toHaveText('00 out of 10, miss.');
    await expect(page.locator('.spot-timer-seconds')).toHaveText('0 s');
    await unmoved();
    // A late key does nothing more; Next goes on, with a full 10 seconds.
    await page.keyboard.press('1');
    await expect(page.locator('.spot-said')).toContainText('Time’s up.');
    await page.getByRole('button', { name: 'Next question →' }).click();
    await expect(page.locator('.spot-timer-seconds')).toHaveText('10 s');
    await unmoved();
  });
});

test.describe('one press, one count (audit C-03, 13 Dec 2026)', () => {
  test('two clicks on See results in one moment record the Quick Pick round once', async ({ page }) => {
    await quickPickTimed(page);
    await page.clock.install();
    await page.goto('/#/choice/world/all/play');
    await expect(page.locator('.spot-timer-track')).toBeVisible();
    const history = () => page.evaluate(() => (JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}').history ?? []).length);
    const before = await history();
    // Let each question run out, then go on, to the last.
    for (;;) {
      await page.clock.runFor(11_000);
      await expect(page.locator('.spot-said')).toContainText('Time’s up');
      const last = page.getByRole('button', { name: 'See results' });
      if (await last.count()) break;
      await page.getByRole('button', { name: 'Next question →' }).click();
    }
    // Both clicks before React can re-render.
    await page.evaluate(() => {
      const button = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('See results'))!;
      button.click();
      button.click();
      // A double tap's second half, on whatever the results put under the finger, does nothing either.
      const seen = new MutationObserver(() => {
        const again = [...document.querySelectorAll('button')].find((b) => b.textContent?.includes('Play again'));
        if (!again) return;
        seen.disconnect();
        again.click();
        document.documentElement.dataset.pressed = 'yes';
      });
      seen.observe(document.body, { childList: true, subtree: true });
    });
    await expect(page.locator('html')).toHaveAttribute('data-pressed', 'yes');
    await expect(page.getByText(/^Quick Pick complete/)).toBeVisible();
    expect(await history()).toBe(before + 1);
    // Meant this time.
    await page.clock.runFor(400);
    await page.getByRole('button', { name: 'Play again' }).click();
    await expect(page.locator('.choice-option')).toHaveCount(4);
  });
});

test.describe('a light tap on a Quick Pick button (WM, 15 Dec 2026)', () => {
  type Point = { x: number; y: number };
  /** A real touch, for Chromium: the finger lands at one point, slides to another and lifts. */
  const slide = async (page: Page, from: Point, to: Point): Promise<void> => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
    for (const part of [0.25, 0.5, 0.75, 1]) {
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part }],
      });
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  };
  const middle = async (page: Page, selector: string): Promise<Point> => {
    const box = (await page.locator(selector).first().boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const NEXT = '.spot-answer > .button';
  const ANSWER = '.spot-answer';

  test('a finger that slides a little still answers, and moves on, once; sliding off a name or scrolling doesn’t answer', async ({ page }, info) => {
    test.skip(info.project.name !== 'phone', 'real touches: Chromium only');
    await quickPickTimed(page); // as it was when this was written: a correct answer says how long it took
    await page.goto('/#/choice/world/all/play');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    await page.waitForTimeout(400); // presses in a question's first moments don't count
    let at = await middle(page, '.choice-option');
    await slide(page, at, { x: at.x, y: at.y - 90 }); // up, onto the map
    await page.waitForTimeout(200);
    await expect(page.locator(ANSWER)).toHaveCount(0);
    await slide(page, at, { x: at.x + 22, y: at.y + 12 });
    await expect(page.locator('.spot-said p')).toHaveText(/(in \d+\.\d\ss|You said .+\.)$/);

    await page.waitForTimeout(400); // Next has just come up under the finger: a double tap doesn't press it
    at = await middle(page, NEXT);
    await slide(page, at, { x: at.x + 22, y: at.y + 12 });
    await expect(page.locator('.round-bar')).toContainText('2/10');
    await page.waitForTimeout(400);
    await expect(page.locator('.round-bar')).toContainText('2/10');
    await expect(page.locator(ANSWER)).toHaveCount(0);

    // Too short a screen for the whole question: dragging a name scrolls it.
    await page.setViewportSize({ width: 320, height: 420 });
    at = await middle(page, '.choice-option');
    await slide(page, at, { x: at.x, y: at.y - 90 });
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
    await expect(page.locator(ANSWER)).toHaveCount(0);
  });

  // What an iPhone goes by: it can't be given real touches here. Tried in the iOS Simulator, 15 Dec 2026.
  test('a touch on its buttons is never a scroll where a question fits the screen, and never waits for a second tap', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    const touch = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).touchAction);
    await page.goto('/#/choice/world/all/play');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    expect(await touch('.choice-option')).toBe('pinch-zoom');
    expect(await touch('.round-bar button')).toBe('manipulation');
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 420 });
    expect(await touch('.choice-option')).toBe('manipulation');
    await page.setViewportSize(size);
    await page.waitForTimeout(400);
    await page.locator('.choice-option').first().click();
    expect(await touch(NEXT)).toBe('pinch-zoom');
    await page.setViewportSize({ width: 320, height: 420 });
    expect(await touch(NEXT)).toBe('manipulation');
  });
});

// A page pulled down springs back after the finger lifts, and Safari drops a tap on it while it moves. No engine here
// springs, so this checks the setting an iPhone goes by. Tried in the iOS Simulator, 15 Dec 2026.
test.describe('the page pulled down by mistake (WM, 15 Dec 2026)', () => {
  test('it holds still in every game’s round, but not over the keyboard or outside a round', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    const held = (what: string) =>
      expect.poll(() => page.evaluate(() => getComputedStyle(document.documentElement).overscrollBehaviorY), { message: what });
    for (const [hash, title] of [
      ['#/choice/world/all/play', 'Quick Pick'],
      ['#/bigger/world/play', 'Size Off'],
      ['#/silhouette/world/play', 'Silhouette'],
      ['#/characters/play', 'Characters'],
      ['#/pinpoint/world/easy/all/play', 'Pinpoint'],
      [`#/daily/world/${new Date().toISOString().slice(0, 10)}/play`, 'Daily'],
      ['#/classic/world/play', 'Free Practice'],
    ] as const) {
      await page.goto(`/${hash}`);
      await expect(page.locator('.round-title')).toContainText(title);
      await held(title).toBe('none');
    }
    // Over the keyboard, which is only up for something typed: Silhouette's search for a name.
    await page.goto('/#/silhouette/world/play');
    await page.locator('.name-picker-field').click();
    await (await searchBox(page)).click();
    await raiseKeyboard(page, 336, 18);
    await held('keyboard up').toBe('auto');
    await lowerKeyboard(page);
    await held('keyboard down').toBe('none');
    for (const hash of ['#/', '#/results/world']) {
      await page.goto(`/${hash}`);
      await expect(page.locator('.site-bar')).toBeVisible();
      await held(hash).toBe('auto');
    }
  });
});

test.describe('gate 3 fixes', () => {
  test('Characters: Next is in the same place on every question, whatever the question’s height (WM, 21 Dec 2026)', async ({ page }) => {
    await page.goto('/#/characters/play');
    const map = page.locator('.world-map').first();
    const next = page.locator('.answer-dock:not(.top) .button.primary');
    const tops: number[] = [];
    for (let q = 0; q < 4; q += 1) {
      await expect(map).toBeVisible();
      const box = (await map.boundingBox())!;
      for (let t = 0; t < 2; t += 1) {
        await page.waitForTimeout(400);
        await page.mouse.click(box.x + 6, box.y + box.height - 6);
      }
      await expect(next).toBeVisible();
      const button = (await next.boundingBox())!;
      tops.push(Math.round(button.y));
      // Next lies at the map's foot, over the map itself.
      const below = box.y + box.height - (button.y + button.height);
      expect(below).toBeGreaterThanOrEqual(0);
      expect(below).toBeLessThan(16);
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await next.click();
    }
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThanOrEqual(1);
  });

  test('Characters: the answer lies over the map, clear of Next: at the top for a place in the south', async ({ page }) => {
    const map = page.locator('.world-map').first();
    const box = async (where: Locator) => (await where.boundingBox())!;
    const height = () => page.evaluate(() => document.documentElement.scrollHeight);
    for (const [unitId, name, south] of [['CN-HN', '湖南省', true], ['CN-HL', '黑龙江省', false]] as const) {
      const items = [unitId, 'CN-SD'].map((id) => ({ unitId: id, misses: [], found: false }));
      await openSaved(page, '/#/characters/resume', 'geofusion-characters-round', { runId: `e2e-${unitId}`, v: 1, level: 'easy', items, index: 0 });
      await expect(page.locator('.characters-name')).toHaveText(name);
      const asked = { map: await box(map), height: await height() };
      for (let t = 0; t < 2; t += 1) {
        await page.waitForTimeout(400); // past the double-click guard
        await page.mouse.click(asked.map.x + 6, asked.map.y + asked.map.height / 2);
      }
      const next = await box(page.locator('.answer-dock:not(.top) .button.primary'));
      const card = await box(page.locator('.characters-step'));
      const now = await box(map);
      if (south) expect(card.y + card.height).toBeLessThan(now.y + now.height / 2);
      else expect(card.y + card.height).toBeLessThanOrEqual(next.y);
      expect(card.y).toBeGreaterThanOrEqual(now.y - 1);
      expect(next.y + next.height).toBeLessThanOrEqual(now.y + now.height);
      // Nothing moved, and the page is no longer than it was.
      expect(Math.abs(now.y - asked.map.y)).toBeLessThanOrEqual(1);
      expect(await height()).toBeLessThanOrEqual(asked.height);
    }
  });

  test('Characters: the tap that answers low on the map doesn’t press the Next that comes up under it', async ({ page }) => {
    const items = ['CN-HL', 'CN-SD'].map((id) => ({ unitId: id, misses: [], found: false }));
    await openSaved(page, '/#/characters/resume', 'geofusion-characters-round', { runId: 'e2e-low', v: 1, level: 'easy', items, index: 0 });
    await expect(page.locator('.characters-name')).toHaveText('黑龙江省');
    const map = (await page.locator('.world-map').first().boundingBox())!;
    // Twice in the sea at the map's foot, where Next will be.
    for (let t = 0; t < 2; t += 1) {
      await page.waitForTimeout(400); // past the double-click guard
      await page.touchscreen.tap(map.x + map.width / 2, map.y + map.height - 30);
    }
    const next = page.getByRole('button', { name: /^Next question/ });
    await expect(next).toBeVisible();
    await page.waitForTimeout(400);
    await expect(page.locator('.characters-name')).toHaveText('黑龙江省');
    await expect(page.locator('.characters-step')).toContainText('This is Heilongjiang.');
    // Pressed itself, it goes on.
    const button = (await next.boundingBox())!;
    await page.touchscreen.tap(button.x + button.width / 2, button.y + button.height / 2);
    await expect(page.locator('.characters-name')).toHaveText('山东省');
  });

  test('R1-5: at 375×667 Quick Pick and Silhouette fit without scrolling; the Characters map stays put after a miss', async ({ page }, info) => {
    test.skip(!isPhone(info), 'phone layout');
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 667 });
    const fits = async (): Promise<void> => {
      expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(1);
    };
    await page.goto('/#/choice/world/all/play');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    await fits();
    await page.goto('/#/silhouette/world/play');
    await expect(page.locator('.name-picker-field')).toBeVisible();
    await fits();
    await page.goto('/#/characters/play');
    const map = page.locator('.world-map').first();
    await expect(map).toBeVisible();
    const before = (await map.boundingBox())!;
    await page.waitForTimeout(400);
    await page.mouse.click(before.x + 6, before.y + before.height - 6);
    await expect(page.locator('.characters-feedback')).not.toBeEmpty();
    const after = (await map.boundingBox())!;
    expect(Math.abs(after.y - before.y)).toBeLessThanOrEqual(1);
  });

  test('China’s map in Quick Pick: the chosen province’s edge is fine (WM, 11 Dec 2026)', async ({ page }, info) => {
    await page.goto('/#/choice/china/all/play');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    expect(await page.locator('.spot-target').evaluate((el) => getComputedStyle(el).strokeWidth)).toBe('0.6px');
    if (info.project.name === 'phone') await shot(page.locator('.spot-map'), { path: `${SPOT_SHOTS}/phone-spot-china-edge.png` });
  });

  test('China’s four names in Quick Pick are in Chinese alone, each on one line at 28 px on every phone; the World’s are as they were (WM, 26 Dec 2026)', async ({ page }) => {
    const names = page.getByRole('group', { name: 'Four names: pick one' }).getByRole('button');
    // The window says so before the clock starts; the World's doesn't.
    await page.goto('/#/choice/china');
    await expect(page.getByRole('dialog', { name: 'Quick Pick Name provinces on the map' })).toContainText('Pick its name, in Chinese, from four choices');
    await page.goto('/#/choice/world');
    await expect(page.getByRole('dialog', { name: 'Quick Pick Name countries on the map' })).toContainText('Pick its name from four choices');
    for (const [width, height] of [[390, 664], [375, 548], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.goto('/#/');
      await page.evaluate(() => sessionStorage.clear());
      await page.goto('/#/choice/china/all/play');
      await expect(names).toHaveCount(4);
      await expect(page.locator('.choice-option.waiting')).toHaveCount(0);
      // The characters that stood under the English name, without it: two or three, marked as Chinese.
      for (const said of await names.allInnerTexts()) expect(said.trim(), `at ${width} px`).toMatch(/^\p{Script=Han}{2,3}$/u);
      await expect(names.locator('[lang="zh-Hans"]')).toHaveCount(4);
      const fit = await names.evaluateAll((buttons) =>
        buttons.map((button) => {
          const text = button.querySelector('.cjk')!;
          const range = document.createRange();
          range.selectNodeContents(text);
          const [ink, box] = [range.getBoundingClientRect(), button.getBoundingClientRect()];
          return {
            size: parseFloat(getComputedStyle(text).fontSize),
            lines: range.getClientRects().length,
            cut: button.scrollWidth > button.clientWidth || button.scrollHeight > button.clientHeight + 1,
            room: Math.round(Math.min(ink.left - box.left, box.right - ink.right)),
          };
        }),
      );
      for (const name of fit) {
        expect(name.lines, `one line at ${width} px`).toBe(1);
        expect(name.cut, `whole at ${width} px`).toBe(false);
        // WM's size: larger than the 17 px they were under the English name; at 45 px they looked comically large.
        expect(name.size, `the size at ${width} px`).toBe(28);
        expect(name.room, `clear of the edges at ${width} px`).toBeGreaterThanOrEqual(12);
      }
    }
    // Once answered, the place is named in English with its characters, as before.
    await page.waitForTimeout(450);
    await page.keyboard.press('1');
    await expect(page.locator('.spot-said strong')).toHaveText(/^[A-Z][A-Za-z ]+\s*\p{Script=Han}{2,3}$/u);
    // The World's names have no Chinese.
    await page.goto('/#/');
    await page.evaluate(() => sessionStorage.clear());
    await page.goto('/#/choice/world/all/play');
    await expect(names).toHaveCount(4);
    await expect(page.locator('.choice-option.waiting')).toHaveCount(0);
    await expect(page.locator('.choice-option.chinese-alone')).toHaveCount(0);
    for (const said of await names.allInnerTexts()) expect(said).not.toMatch(/\p{Script=Han}/u);
  });

  test('R3-1: a Quick Pick pick counts the moment it is made, so leaving the round can’t undo it', async ({ page }) => {
    await page.goto('/#/choice/world/all/play');
    await expect(page.locator('.choice-option')).toHaveCount(4);
    await page.waitForTimeout(450);
    await page.keyboard.press('1');
    await expect(page.locator('.spot-answer')).toBeVisible();
    const ledger = await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-spot-ledger-v1') ?? '{}'));
    expect([1, -0.5]).toContain(ledger.world?.balance);
    // Leave without finishing: the pick stays counted.
    await page.getByRole('button', { name: 'Leave this round' }).click();
    await page.getByRole('button', { name: 'Save and leave' }).click();
    await expect(page).toHaveURL(/#\/$/);
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('geofusion-spot-ledger-v1') ?? '{}'));
    expect(after.world?.balance).toBe(ledger.world?.balance);
  });

  test('R1-2, R4-1: a Quick Pick region round, from a link, says its region and has no choice to make; the map text names none', async ({ page }) => {
    await page.goto('/#/choice/world/europe');
    await expect(page.getByRole('dialog', { name: 'Quick Pick Name countries in Europe' })).toContainText('Ten countries a round, against the clock.');
    await expect(page.locator('.intro-setup')).toHaveCount(0);
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    // (Which places come up is unit-tested.) The map's text never names a region (R4-1).
    await expect(page.locator('.spot-map svg')).toHaveAttribute('aria-label', /^Map with one place filled in, centred near /);
    expect(await page.locator('.spot-map svg').getAttribute('aria-label')).not.toContain('Europe');
  });
});

// Nothing in a round raises the iPhone keyboard now but the search for a name.
// The fields outside a round have their own tests (keyboard.spec.ts), and so does that search (picker.spec.ts).
// An estimate's dial has its own tests: e2e/dial.spec.ts.

test.describe('the globe at full zoom', () => {
  const zoomRightIn = async (page: Page): Promise<void> => {
    await page.goto('/#/pinpoint/world/easy/all/play');
    await expect(page.locator('.drop-pin')).toBeVisible({ timeout: 60_000 });
    await page.waitForTimeout(1_000);
    await page.locator('.globe-canvas').focus();
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('+'); // over the Sahara
      await page.waitForTimeout(250);
    }
  };

  test('Drop pin is the answer once the pin lands; moving the globe before then calls it off (WM, 16 Dec 2026)', async ({ page }) => {
    test.setTimeout(180_000);
    await zoomRightIn(page);
    const drop = page.locator('.drop-pin');
    const reticle = page.locator('.globe-reticle');
    const falling = page.locator('.pin-fall');
    const land = await holdDrop(page);
    // A finger that aims slowly selects nothing. Only Safari on an iPhone takes it for a long press, so its rule is checked.
    expect(await page.locator('.globe-canvas canvas').evaluate((c) => getComputedStyle(c).getPropertyValue('-webkit-user-select'))).toBe('none');
    // Moved while the pin is on its way down: no answer, no mark left, and Drop pin again.
    await drop.click();
    await expect(reticle).toHaveClass(/dropped/);
    await expect(falling).toHaveCount(1);
    await expect(drop).toHaveText(/^Drop pin/); // no Submit
    await dragGlobe(page, 60, 50);
    await expect(reticle).not.toHaveClass(/dropped/);
    await expect(falling, 'no mark').toHaveCount(0);
    expect(await pinAt(page), 'nor one on the globe').toBeNull();
    await expect(page.locator('.feedback')).toHaveCount(0);
    // So is pressing another button.
    await drop.click();
    await expect(reticle).toHaveClass(/dropped/);
    await page.getByRole('button', { name: /^Hint/ }).click();
    await expect(reticle).not.toHaveClass(/dropped/);
    await expect(page.locator('.feedback')).toHaveCount(0);
    // Left alone, it lands and is scored.
    await drop.click();
    await expect(reticle).toHaveClass(/dropped/);
    await land();
    await expect(page.locator('.feedback')).toBeVisible();
    await expect(drop).toBeHidden();
  });

  test('a drop called off stays off, and one left alone is scored in its own time', async ({ page }) => {
    test.setTimeout(180_000);
    await zoomRightIn(page);
    const drop = page.locator('.drop-pin');
    await drop.click();
    await page.keyboard.press('ArrowRight'); // focus is on the button: not a move of the globe
    await expect(page.locator('.feedback')).toBeVisible({ timeout: 10_000 });
    await next(page);
    await expect(page.locator('.feedback')).toHaveCount(0);
    await page.waitForTimeout(1_200);
    await page.locator('.globe-canvas').focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(1_500);
    await expect(page.locator('.feedback')).toHaveCount(0);
  });

  test('a pin shows, keeps pace with a drag, and stays put in a pinch', { tag: '@desktop-only' }, async ({ page }) => {
    test.setTimeout(180_000);
    await zoomRightIn(page);
    expect(await pinAt(page)).toBeNull();
    const near = async (x: number, y: number, what: string, within = 8): Promise<void> => {
      await expect.poll(async () => { const at = await pinAt(page); return at ? Math.hypot(at.x - x, at.y - y) : 999; }, { message: what, timeout: 10_000 }).toBeLessThan(within);
    };
    const box = (await page.locator('.globe-canvas').boundingBox())!;
    const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
    await page.mouse.move(cx, cy);
    await page.mouse.down();
    await page.waitForTimeout(100);
    await page.mouse.up();
    await near(0, 0, 'the pin is where it was put', 2);
    // And it shows, all of it: the blue of its head and body, above the place (at full zoom the land once hid it). Without
    // Map options, whose letters Linux draws with blue edges.
    await page.addStyleTag({ content: '.map-options { visibility: hidden; }' });
    const blue = (await colourIn(page, '.globe-canvas', 2, 0, 80))!;
    expect(Math.hypot(blue.x, blue.y + 24), `its blue is at ${blue.x.toFixed(0)}, ${blue.y.toFixed(0)}`).toBeLessThan(5);
    await page.addStyleTag({ content: '.map-options { visibility: visible !important; }' });
    await mapOption(page, 'The crosshair'); // a phone's way to steer
    const aside = { x: cx + 60, y: cy + 50 };
    await pinch(page, { ...aside, gap: 180 }, { ...aside, gap: 60 }); // out, and in again, to one side of the crosshair
    await pinch(page, { ...aside, gap: 60 }, { ...aside, gap: 200 });
    await near(0, 0, 'the place under the crosshair stayed there');
    await dragGlobe(page, 70, 60);
    await near(70, 60, 'the pin went as far as the finger');
  });
});

// Not knowing an answer takes one tap, not an invented answer (WM, 15 Dec 2026).
test.describe('Skip', () => {
  const skip = (page: Page) => page.getByRole('button', { name: 'Skip', exact: true });

  for (const [scope, kinds] of [['world', 5], ['china', 6]] as const) {
    test(`${scope}: every kind of question can be skipped: no points, the right answer shown, and nothing said`, async ({ page }, info) => {
      test.setTimeout(240_000); // the 3D globe renders in software here: slow under parallel load
      await page.goto(`/#/classic/${scope}/play`);
      for (let i = 0; i < kinds; i += 1) {
        await expect(questionHeading(page)).toHaveText(DIMENSIONS);
        await expect(skip(page)).toBeVisible({ timeout: 60_000 }); // the globe has its own, once it has loaded
        // Left of the main button, at a third of the row.
        const main = page.getByRole('button', { name: /^(Submit|Drop pin)/ });
        await expectMainOnRight(main, skip(page));
        const [mainBox, skipBox] = [(await main.boundingBox())!, (await skip(page).boundingBox())!];
        expect(mainBox.width / skipBox.width, 'two thirds and a third').toBeGreaterThan(1.5);
        await page.waitForTimeout(500); // past the double-tap guard
        const kind = await beginAnswer(page);
        // An estimate is set on the dial: a keyboard an iPhone still reports as up mustn't cover Skip.
        const typed = isPhone(info) && /^(Population|Area)$/.test(kind);
        if (typed) await raiseKeyboard(page, 336, 18);
        await skip(page).click();
        if (typed) await lowerKeyboard(page);
        const feedback = page.locator('.feedback');
        await expect(feedback, kind).toContainText('Skipped.');
        await expect(feedback.locator('.feedback-mark'), kind).toHaveText('0 out of 10 · miss');
        await expect(feedback.locator('dt'), `${kind}: no "You said"`).toHaveText(['Answer']);
        await expect(feedback.locator('dd'), kind).not.toBeEmpty();
        // What was begun isn't shown as the answer given.
        await expect(page.locator('.option-button.wrong, .option-button.selected, .world-map .guess-marker'), kind).toHaveCount(0);
        await expect(page.locator('.name-picker-field'), `${kind}: no field once it’s answered`).toHaveCount(0);
        await expect(skip(page), kind).toBeHidden();
        await next(page);
      }
      await expect(page.getByRole('heading', { name: `Round complete: 0 out of ${kinds * 10}`, exact: true })).toBeVisible();
      const rows = page.locator('.answer-rows').getByRole('button');
      await expect(rows).toHaveCount(kinds);
      await rows.first().click();
      const detail = page.getByRole('dialog');
      await expect(detail).toContainText('Skipped.');
      await expect(detail.locator('dt'), 'no "You said"').toHaveText(['Answer']);
      await expect(detail.locator('dd')).not.toBeEmpty();
    });
  }

  test('a double tap on Skip still shows the answer; one on Next never skips the question it brings', async ({ page }) => {
    await page.goto('/#/classic/china/play'); // its map is flat: no globe to wait for
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    const [SKIP, NEXT] = ['.skip', '.answer-dock .button.primary:not([type="submit"])'];
    /** Two presses as quick as a double tap: the second the moment its button is there, wherever on the screen. */
    const pressBoth = async (first: string, second: string): Promise<void> => {
      const gap = await page.evaluate(async ([a, b]) => {
        const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => getComputedStyle(el).visibility === 'visible');
        const from = performance.now();
        shown(a)!.click();
        while (!shown(b)) await new Promise(requestAnimationFrame);
        shown(b)!.click();
        return performance.now() - from;
      }, [first, second]);
      expect(gap, 'as quick as a double tap').toBeLessThan(350);
      await page.waitForTimeout(600);
    };
    const number = async () => Number((await page.locator('.progress-pill').getAttribute('aria-label'))?.match(/Question (\d+)/)?.[1]);
    await page.waitForTimeout(500); // past the double-tap guard
    await pressBoth(SKIP, NEXT);
    expect(await number()).toBe(1);
    await expect(page.locator('.feedback')).toContainText('Skipped.');
    await pressBoth(NEXT, SKIP);
    expect(await number()).toBe(2);
    await expect(page.locator('.feedback')).toHaveCount(0);
    await skip(page).click(); // meant this time
    await expect(page.locator('.feedback')).toContainText('Skipped.');
  });
});

// Every answer shows at once, and a tap opens what was said and the answer (WM, 15 Dec 2026).
test.describe('a round’s answers as rows', () => {
  test('Quick Pick: ten rows, all on screen on an iPhone; on the smallest the list scrolls, the buttons staying put', async ({ page }) => {
    test.setTimeout(120_000);
    // Against the clock, so each row has its time. Far behind on XP, so the summary has the line about it: its fullest.
    await quickPickTimed(page);
    await page.addInitScript(() => localStorage.setItem('geofusion-spot-ledger-v1', JSON.stringify({ world: { balance: 0, best: 20, pending: 0 } })));
    await page.goto('/#/choice/world/all/play');
    for (let i = 0; i < 10; i += 1) {
      await expect(page.locator('.choice-option')).toHaveCount(4);
      await page.waitForTimeout(700); // past "Ready" and the double-tap guard
      await page.keyboard.press(String((i % 4) + 1));
      await expect(page.locator('.spot-answer')).toBeVisible();
      await page.waitForTimeout(400); // past the double-tap guard on Next
      await page.keyboard.press('Enter');
    }
    const rows = page.locator('.answer-rows').getByRole('button');
    await expect(rows).toHaveCount(10);
    // (Its mark in its disc, the same in words for a screen reader, then the place and how it went.)
    for (const name of await rows.allInnerTexts()) expect(name.replace(/\s+/g, ' ')).toMatch(/^(\d+) \1 out of 10, (gold|silver|bronze|no medal|miss)\. .+ · (not .+|\d\.\d s) ›$/);
    expect(await axeViolations(page)).toEqual([]);
    const size = page.viewportSize()!;
    const hidden = () => page.locator('.answer-rows').evaluate((el) => el.scrollHeight - el.clientHeight);
    await page.setViewportSize({ width: 390, height: 664 });
    await expect(page.locator('.xp-catch-up')).toBeVisible();
    expect(await hidden(), 'no row out of sight').toBeLessThanOrEqual(1);
    // Three buttons, as in Characters: Play again across the width, the other two under it.
    await expect(page.locator('.quiz-card > .actions-row').getByRole('button')).toHaveText(['Play again', 'Change difficulty', /^Study /]);
    // Which place the last one names is luck: with the longest names there are, it's no taller and every row still shows.
    const study = page.getByRole('button', { name: /^Study / });
    const named = await study.textContent();
    for (const name of ['Study Republic of the Congo', 'Study Democratic Republic of the Congo', 'Study Saint Vincent and the Grenadines']) {
      await study.evaluate((el, text) => (el.textContent = text), name);
      expect((await study.boundingBox())!.height, name).toBeLessThan(45);
      expect(await hidden(), `no row out of sight: ${name}`).toBeLessThanOrEqual(1);
    }
    await study.evaluate((el, text) => (el.textContent = text), named);
    await page.setViewportSize({ width: 375, height: 548 });
    expect(await hidden(), 'the list scrolls').toBeGreaterThan(1);
    await rows.last().scrollIntoViewIfNeeded();
    await expect(rows.last()).toBeInViewport({ ratio: 0.9 });
    await page.setViewportSize(size);
    await expectSummaryFits(page, 'name it summary');
    await rows.first().click();
    const detail = page.getByRole('dialog');
    await expect(detail.locator('dt').last()).toHaveText('Answer');
    await expect(detail).toContainText(/Correct in|Wrong\./);
    await expect(detail.getByRole('link', { name: /^See .+ in Learn$/ })).toBeVisible();
  });

  test('a row opens its detail, with a way to Learn; a long round scrolls inside the list, the buttons staying put', async ({ page }) => {
    test.setTimeout(180_000);
    await page.goto('/#/classic/china/play'); // its map is flat: no globe to wait for
    const kinds: string[] = [];
    for (let i = 0; i < 6; i += 1) {
      await expect(questionHeading(page)).toHaveText(DIMENSIONS);
      kinds.push((await questionHeading(page).innerText()).trim());
      await answerByKeyboard(page);
      await next(page);
    }
    const rows = page.locator('.answer-rows').getByRole('button');
    await expect(rows).toHaveCount(6);
    for (const [i, kind] of kinds.entries()) await expect(rows.nth(i)).toHaveAccessibleName(new RegExp(`^\\d+ out of 10, (gold|silver|bronze|no medal|miss)\\. ${kind} · .+$`));
    expect(await axeViolations(page)).toEqual([]);

    const capital = rows.nth(kinds.indexOf('Capital'));
    await capital.press('Enter');
    const detail = page.getByRole('dialog', { name: /^Capital · / });
    await expect(detail.locator('.feedback-mark')).toHaveText('0 out of 10 · miss'); // Xiamen, below, is no province’s capital
    await expect(detail.locator('dt')).toHaveText(['You said', 'Answer']);
    await expect(detail.locator('dd').first()).toHaveText('Xiamen'); // the first city found for an A: it was Amoy
    await expect(detail.locator('dd').last()).not.toBeEmpty();
    expect(await axeViolations(page)).toEqual([]);
    await detail.getByRole('button', { name: 'Close' }).click();
    await expect(detail).toHaveCount(0);
    await expect(capital).toBeFocused();

    // Ten answers, as in a full Review, on the smallest iPhone.
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 375, height: 548 });
    const long = await page.locator('.answer-rows').evaluate((list) => {
      for (let i = 0; i < 4; i += 1) list.append(list.children[i].cloneNode(true));
      const card = list.closest('.quiz-card')!;
      const out = { list: list.scrollHeight - list.clientHeight, card: card.scrollHeight - card.clientHeight, shown: list.clientHeight };
      while (list.children.length > 6) list.lastElementChild!.remove();
      return out;
    });
    expect(long.list, 'the list scrolls').toBeGreaterThan(0);
    expect(long.card, 'the page part doesn’t').toBeLessThanOrEqual(1);
    expect(long.shown).toBeGreaterThanOrEqual(84);
    await page.setViewportSize(size);

    await capital.click();
    await detail.getByRole('link', { name: /^See .+ in Learn$/ }).click();
    await expect(page).toHaveURL(/#\/learn\/china\/.+/);
  });
});

// The Daily's full-screen intro is gone (WM, 10 Dec 2026, option D): a link opens Games with a small
// dialog, a refresh mid-Daily goes back to the question, World / 中国 never shows an intro, and the tile
// says "Resume · Q2 of 5" (and "New" until it is started).
test.describe('daily links', () => {
  const todayIso = () => new Date().toISOString().slice(0, 10);
  const dialog = (page: Page) => page.getByRole('dialog', { name: /Daily/ });

  test('a link opens Home with a dialog: Not now (or Escape) closes it, Play now starts, and it comes back next time', async ({ page }, info) => {
    await page.goto(`/#/daily/world/${todayIso()}`);
    await expect(dialog(page)).toBeVisible();
    await expect(dialog(page).getByRole('heading')).toHaveText('Today’s Daily');
    await expect(dialog(page)).toContainText('Five questions, the same for everyone today. You get one go.');
    // Games is behind it: the tiles a new player can see.
    await expect(page.locator('.daily-card')).toBeAttached();
    await expectNoAxeViolations(page, 'daily link dialog');
    await shot(page, { path: `docs/screenshots/${info.project.name}-daily-link-dialog.png` });
    await dialog(page).getByRole('button', { name: 'Not now' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#\/$/);
    // Not stopped from coming back: the same link shows it again.
    await page.goto(`/#/daily/world/${todayIso()}`);
    await expect(dialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog(page)).toHaveCount(0);
    await expect(page).toHaveURL(/#\/$/); // closed and left, or the next goto is to the page it is already on
    await page.goto(`/#/daily/world/${todayIso()}`);
    await dialog(page).getByRole('button', { name: 'Play now' }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
  });

  test('partway through: the tile says Resume, a refresh goes back to the question, a link in a new tab asks', async ({ page, context }) => {
    test.setTimeout(120_000);
    await page.goto('/#/');
    await page.locator('.daily-card').click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    await next(page);
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    // A refresh in this tab: straight back to question 2, no dialog.
    await page.reload();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await expect(page.locator('.progress-pill .dot.current')).toHaveCount(1);
    await expect(dialog(page)).toHaveCount(0);
    // Games: the Daily's banner says so plainly.
    await page.goto('/#/');
    await expect(page.locator('.daily-card .daily-resume')).toHaveText('Resume · Q2 of 5');
    await expect(page.locator('.daily-card')).toHaveClass(/daily-in-progress/);
    // The link opened in another tab: a reminder, with Resume and Later.
    const other = await context.newPage();
    await other.goto(`/#/daily/world/${todayIso()}`);
    await expect(dialog(other)).toContainText('You’re partway through today’s Daily: question 2 of 5.');
    await dialog(other).getByRole('button', { name: 'Resume' }).click();
    await expect(questionHeading(other)).toHaveText(DIMENSIONS);
  });

  test('World / 中国 on a finished Daily: the other region’s Home when it isn’t played there, never an intro', async ({ page }) => {
    const day = todayIso();
    const results = ['outline', 'capital', 'area', 'population', 'location'].map((dimension) => ({
      dimension, rawScore: 3000, finalScore: 3000, hintUsed: false, isCorrect: true, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'Close',
    }));
    await page.addInitScript(([d, r]) => {
      if (sessionStorage.getItem('seeded')) return;
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, dailies: { [`world:${d}`]: {
        scope: 'world', day: d, number: 9, dimensions: ['outline', 'capital', 'area', 'population', 'location'], unitIds: ['CHE', 'THA', 'SVK', 'SRB', 'MAR'],
        scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: new Date().toISOString(), results: r } } }));
    }, [day, results] as const);
    await page.goto(`/#/daily/world/${day}`);
    await expect(page.locator('main.round-summary')).toBeVisible(); // the summary
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /China|中国/ }).click();
    await expect(page).toHaveURL(/#\/china$/);
    await expect(dialog(page)).toHaveCount(0);
    await expect(page.locator('.daily-card')).toBeVisible();
    // And back from China's Games: the World's, its Daily's banner showing the score.
    await page.getByRole('group', { name: 'World or China' }).getByRole('button', { name: /World/ }).click();
    await expect(page).toHaveURL(/#\/$/);
    await expect(page.locator('.daily-card.daily-done')).toContainText('30 out of 50');
  });

  test('a past Daily’s link: Play this past Daily, or Go to today’s (Home)', async ({ page }) => {
    await page.goto('/#/daily/world/2026-12-02');
    await expect(dialog(page).getByRole('heading')).toHaveText(/^Daily #2 · 2 Dec$/);
    await expect(dialog(page)).toContainText('It doesn’t count for your streak.');
    await dialog(page).getByRole('button', { name: 'Go to today’s' }).click();
    await expect(page).toHaveURL(/#\/$/);
    await page.goto('/#/daily/world/2026-12-02');
    await dialog(page).getByRole('button', { name: 'Play this past Daily' }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
  });

  test('"New" on the Daily tile: every visit until the Daily is started, and again the next day', async ({ page, context }) => {
    const tag = (p: Page) => p.locator('.daily-card .daily-new');
    const noon = new Date();
    noon.setUTCHours(12, 0, 0, 0);
    await page.clock.setFixedTime(noon);
    await page.goto('/#/');
    await expect(tag(page)).toContainText('New');
    const later = await context.newPage(); // another visit the same day
    await later.clock.setFixedTime(noon);
    await later.goto('/#/');
    await expect(tag(later)).toContainText('New');
    await later.close();
    // Started: gone, with Resume in its place.
    await page.locator('.daily-card').click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    // The app moves to the Daily's dated link as it starts: let that land before leaving.
    await expect(page).toHaveURL(/#\/daily\/world\/\d{4}-\d{2}-\d{2}/);
    // Back to Games in the page, as a player would (a fresh load from here can race the dated link in WebKit).
    await page.evaluate(() => {
      window.location.hash = '#/';
    });
    await expect(page.locator('.daily-card .daily-resume')).toBeVisible();
    await expect(tag(page)).toHaveCount(0);
    // Each map has its own Daily.
    await page.goto('/#/china');
    await expect(tag(page)).toContainText('New');
    // The next day: back.
    const tomorrow = await context.newPage();
    await tomorrow.clock.setFixedTime(noon.getTime() + 24 * 60 * 60 * 1000);
    await tomorrow.goto('/#/');
    await expect(tag(tomorrow)).toContainText('New');
  });
});

// U2 (14 Dec 2026): a saved round naming a place a data update has since renamed. A note says so; the
// Daily starts again (WM), a finished Daily shows its score without the questions (WM), other rounds are dropped.
test.describe('a place changed by a data update (U2)', () => {
  /** What a data update renaming the first question's place does to everything saved. */
  const renameFirstPlace = (page: Page) =>
    page.evaluate(() => {
      type Saved = { questions: { unitId: string }[] };
      const store = JSON.parse(localStorage.getItem('geofusion-v3') ?? '{}') as {
        dailyProgress?: Record<string, Saved>;
        dailies?: Record<string, { unitIds: string[] }>;
      };
      for (const round of Object.values(store.dailyProgress ?? {})) round.questions[0].unitId = 'NOT-A-PLACE';
      for (const record of Object.values(store.dailies ?? {})) record.unitIds[0] = 'NOT-A-PLACE';
      localStorage.setItem('geofusion-v3', JSON.stringify(store));
      const rename = (storage: Storage, key: string): void => {
        const round = JSON.parse(storage.getItem(key) ?? 'null') as Saved | null;
        if (!round?.questions) return;
        round.questions[0].unitId = 'NOT-A-PLACE';
        storage.setItem(key, JSON.stringify(round));
      };
      rename(sessionStorage, 'geo-fusion-round-in-progress');
      for (const key of Object.keys(localStorage)) if (key.startsWith('geofusion-run:')) rename(localStorage, key);
    });

  test('a started Daily starts again from the first question, with a note', { tag: '@desktop-only' }, async ({ page }) => {
    await page.goto('/#/');
    await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    await next(page);
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 2 of 5');
    await page.goto('/#/');
    await renameFirstPlace(page);
    await page.reload();
    await page.getByRole('button', { name: /^Resume today’s challenge/ }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Today’s Daily has started again' })).toBeVisible();
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');
    await answerByKeyboard(page);
    await next(page);
    await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 2 of 5');
    await expect(page.getByText('Today’s Daily has started again')).toHaveCount(0);
  });

  test('a finished Daily shows its score and a note, without the questions', { tag: '@desktop-only' }, async ({ page }) => {
    await page.goto('/#/');
    await page.evaluate(([day, dimensions]) => {
      const results = dimensions.map((dimension) => ({ dimension, rawScore: 3000, finalScore: 3000, hintUsed: false, isCorrect: true, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'Close' }));
      const record = { scope: 'world', day, number: 9, dimensions, unitIds: ['CHE', 'THA', 'SVK', 'SRB', 'MAR'], scores: [3000, 3000, 3000, 3000, 3000], max: 25000, completedAt: new Date().toISOString(), results };
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, dailies: { [`world:${day}`]: record } }));
    }, [new Date().toISOString().slice(0, 10), ['outline', 'capital', 'area', 'population', 'location']] as const);
    const daily = `/#/daily/world/${new Date().toISOString().slice(0, 10)}`;
    // As saved, its questions show; with a place renamed, only the score does.
    await page.goto(daily);
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Round complete: 30 out of 50\. Navigator$/ })).toBeVisible();
    await expect(page.locator('.result-list, .answer-rows')).toHaveCount(1); // .answer-rows from PR #193 on
    await renameFirstPlace(page);
    await page.reload();
    await expect(page.getByRole('heading', { name: /^Round complete: 30 out of 50\. Navigator$/ })).toBeVisible();
    await expect(page.getByRole('status').filter({ hasText: 'This Daily’s questions can’t be shown' })).toBeVisible();
    await expect(page.locator('.answer-rows')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Practise/ })).toHaveCount(0);
    await expect(page.locator('.share-text')).toBeVisible();
  });

  test('a Classic round left part-way is dropped, with a note and Play', { tag: '@desktop-only' }, async ({ page }) => {
    await page.goto('/#/classic/world/play');
    await expect(questionHeading(page)).toHaveText(DIMENSIONS);
    await answerByKeyboard(page);
    await next(page);
    await renameFirstPlace(page);
    await page.reload();
    await expect(page.getByRole('status').filter({ hasText: 'Your round couldn’t carry on' })).toBeVisible();
    await page.getByRole('button', { name: 'Play', exact: true }).click();
    await expect(page.getByText('Your round couldn’t carry on')).toHaveCount(0);
  });
});
