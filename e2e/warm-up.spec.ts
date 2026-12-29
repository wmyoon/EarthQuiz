// The warm-up on Home's globe (approved by WM on 23 Dec 2026): before today's Daily is begun, a touch of the World's
// globe begins it. A place is asked for, the globe is turned to bring it under the ring, and Guess answers. It is not
// scored and nothing of it is kept. Left untouched for two seconds, the globe has "turn the globe" written under it by
// hand (WM, 27 Dec 2026). Its rules and settings are in src/engine/warmUp.ts (unit-tested); these check that
// the page does what they say, that everything has its room on every phone, and where the warm-up is not.
// The drawn globe, which a phone set to reduce motion keeps, does at once what the moving one does over a second or
// two, so most of this is checked on it.
import AxeBuilder from '@axe-core/playwright';
import { readFileSync } from 'node:fs';
import type { FactsFile } from '../src/data/facts';
import { nearFor } from '../src/engine/warmUp';
import { lightUnitsFromFacts } from '../src/lib/registry';
import { LIT_ALTITUDE, litAltitude } from '../src/screens/heroGlobeScene';
import type { Point } from '../src/types';
import { moveOnTo, moveOnUntil, note, noted, stopClock } from './clock';
import { expect, Page, test } from './fixtures';
import { apart, coloursAt, globe, hand, round } from './globe';

const PHONES = [[390, 664], [375, 548], [320, 568]] as const;
const warm = (page: Page) => page.locator('.warm-up');
const headline = (page: Page) => page.locator('.warm-name');
const says = (page: Page) => page.locator('.warm-line');
const guess = (page: Page) => page.locator('.warm-go');
const play = (page: Page) => page.locator('.daily-card .daily-go');
const arrow = (page: Page) => page.locator('.warm-arrow');
/** The room of the words written under the globe before the warm-up is begun, and the words themselves. */
const prompt = (page: Page) => page.locator('.turn-prompt');
const written = (page: Page) => page.locator('.turn-words');
/** The drawn globe is there, with something for the warm-up to ask: the two seconds are counted from here. */
const STILL = '.turn-prompt[data-attract="still"]';

const UNITS = lightUnitsFromFacts(JSON.parse(readFileSync('public/data/world-facts.json', 'utf8')) as FactsFile);
/** Every place by the name the app gives it, with where its name goes on a map. */
const PLACES = new Map(UNITS.map((unit) => [unit.name, unit.labelPoint ?? unit.centroid] as const));
/**
 * How many times nearer the moving globe says it is (data-near) once it has turned to a place, by its own rule
 * (engine/warmUp.ts, nearFor; heroGlobeScene.ts, litAltitude): nearly twice for a small place, and 1, no nearer at
 * all, for the largest (Russia, Canada, the United States), which it already draws as large as the rule asks.
 */
const NEARER = new Map(UNITS.map((unit) => [unit.name, LIT_ALTITUDE / litAltitude(nearFor(unit.areaKm2.value))] as const));
/** The place the headline asks for. */
const asked = async (page: Page): Promise<{ name: string; at: Point }> => {
  await expect(headline(page)).toHaveText(/^Find /);
  const name = (await headline(page).innerText()).replace(/\s+/g, ' ').trim().replace(/^Find (the )?/, '');
  const at = PLACES.get(name);
  if (!at) throw new Error(`no place is called ${name}`);
  return { name, at };
};
/** A place to be wrong with: none of these, which are the one asked for and any the globe may already face. */
const another = (...names: string[]): string => ['Brazil', 'Australia', 'Algeria'].find((name) => !names.includes(name))!;

/** Where the globe faces now, how much nearer than the whole globe it is, and what it is doing. */
const view = (page: Page): Promise<{ lng: number; lat: number; near: number; motion: string }> =>
  globe(page).evaluate((box) => ({ lng: Number(box.getAttribute('data-facing')), lat: Number(box.getAttribute('data-latitude')), near: Number(box.getAttribute('data-near')), motion: box.getAttribute('data-motion') ?? '' }));
const middleOf = async (page: Page): Promise<{ x: number; y: number; size: number }> => {
  const { x, y, width, height } = (await globe(page).boundingBox())!;
  return { x: x + width / 2, y: y + height / 2, size: width };
};
const RAD = Math.PI / 180;
/**
 * Turns the globe by hand until a place is under the ring: drags of up to 150 px, the finger resting before each lifts,
 * so that none is a push. The first px of a drag only make it one.
 */
const bring = async (page: Page, to: Point): Promise<void> => {
  const { x, y, size } = await middleOf(page);
  const moving = await globe(page).locator('.hero-globe-3d canvas').count();
  for (let i = 0; i < 25; i += 1) {
    const now = await view(page);
    const east = round(now.lng, to.lng);
    const north = to.lat - now.lat;
    if (Math.abs(east) < 0.35 && Math.abs(north) < 0.35) return;
    // The px of a radian in the middle of each globe's picture (e2e/home.spec.ts has where these come from).
    const each = (moving ? size / 2 / Math.tan(25 * RAD) / (2.469 - 1) : size * 0.475) * now.near * RAD;
    const within = (px: number): number => Math.max(-105, Math.min(105, px));
    const by = { x: within(-east * each * Math.cos(now.lat * RAD)), y: within(north * each) };
    const long = Math.hypot(by.x, by.y);
    const from = { x: x - by.x / 2, y: y - by.y / 2 };
    const start = { x: from.x - (by.x / long) * 9, y: from.y - (by.y / long) * 9 };
    await hand(page, [[start.x, start.y], [from.x, from.y], [from.x + by.x / 2, from.y + by.y / 2], [from.x + by.x, from.y + by.y]], { hold: 130 });
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  }
  throw new Error(`the globe did not come to ${JSON.stringify(to)}: ${JSON.stringify(await view(page))}`);
};
/** On the globe: the place under the ring, and the place asked for once it is answered. */
const GOLD = [233, 178, 0];
const CLARET = [153, 15, 61];
/** Every px between the ring's dot and the ring itself, clear of the ink of both: 4 to 6 px from the middle. */
const IN_RING: Array<[number, number]> = [];
for (let x = -6; x <= 6; x += 1) for (let y = -6; y <= 6; y += 1) if (Math.hypot(x, y) >= 4 && Math.hypot(x, y) <= 6) IN_RING.push([x, y]);
/**
 * How much of a colour is seen inside the ring: at how many of those px, and how far the nearest of them is from it.
 * All of them are read, not one on each side of the dot: where a place is narrow under the ring, or its coast or a
 * border runs by, each of four points can lie on its outline (Oman, Norway).
 */
const inRing = async (page: Page, middle: { x: number; y: number }, colour: number[]): Promise<{ points: number; nearest: number }> => {
  const off = (await coloursAt(page, IN_RING.map(([x, y]) => [middle.x + x, middle.y + y]))).map((seen) => apart(seen, colour));
  return { points: off.filter((far) => far < 40).length, nearest: Math.min(...off) };
};
/** A finger put on the globe and kept there: an answer stays while it is. `lift` takes it off. */
const press = (page: Page): Promise<void> =>
  globe(page).evaluate((box) => {
    const { left, top, width, height } = box.getBoundingClientRect();
    box.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 11, isPrimary: true, pointerType: 'touch', clientX: left + width / 2, clientY: top + height / 2, buttons: 1 }));
  });
const lift = (page: Page): Promise<void> =>
  globe(page).evaluate((box) => {
    const { left, top, width, height } = box.getBoundingClientRect();
    box.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, cancelable: true, pointerId: 11, isPrimary: true, pointerType: 'touch', clientX: left + width / 2, clientY: top + height / 2, buttons: 0 }));
  });
/** Home opened with the drawn globe, before today's Daily is begun. */
const openStill = async (page: Page): Promise<void> => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/home');
  await expect(globe(page).locator('.hero-night')).toBeVisible();
  await expect(globe(page).locator('.hero-land').first()).toBeAttached();
};
/** The first touch of the globe: a tap in its middle. */
const begin = async (page: Page): Promise<void> => {
  const { x, y } = await middleOf(page);
  await hand(page, [[x, y]]);
  await expect(warm(page)).toBeVisible();
};
/**
 * This place is asked for alone: every other is made too small to be asked about. The clock stands at a day whose
 * Daily has none of the places asked for this way (the warm-up leaves the day's five out). Before the page is opened.
 */
const askOnly = async (page: Page, id: string): Promise<void> => {
  await page.clock.setFixedTime(new Date('2026-12-23T12:00:00Z'));
  await page.unroute('**/data/world-facts.json');
  await page.route('**/data/world-facts.json', async (route) => {
    const file = JSON.parse(readFileSync('public/data/world-facts.json', 'utf8')) as FactsFile;
    for (const unit of file.units) if (unit.id !== id) unit.area.value = Math.min(unit.area.value, 299_000);
    await route.fulfill({ json: file });
  });
};
/** Nothing scrolls, up or sideways. */
const expectNoScroll = async (page: Page, words: string): Promise<void> =>
  expect(await page.evaluate(() => [document.documentElement.scrollHeight - innerHeight, document.documentElement.scrollWidth - innerWidth, scrollY]), words).toEqual([0, 0, 0]);
/** The boxes of the words inside elements, as they are drawn. */
const boxOf = (page: Page, selector: string): Promise<{ left: number; right: number; top: number; bottom: number }> =>
  page.evaluate((wanted) => {
    const element = document.querySelector(wanted)!;
    const range = document.createRange();
    range.selectNodeContents(element);
    const words = element.textContent ? range : element;
    const { left, right, top, bottom } = words.getBoundingClientRect();
    return { left, right, top, bottom };
  }, selector);
const meet = (a: { left: number; right: number; top: number; bottom: number }, b: typeof a): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

test('Home before the Daily is begun: nothing but the Daily and the globe at first; the globe touched, a place to find is under it, and the globe has not moved (WM, 23 Dec 2026)', async ({ page }) => {
  for (const [width, height] of PHONES) {
    const at = `${width}×${height}`;
    await page.setViewportSize({ width, height });
    await openStill(page);
    await page.reload();
    await expect(globe(page).locator('.hero-night')).toBeVisible();
    // Its room is kept, empty: not seen, not read out, not reached by the Tab key.
    await expect(warm(page), at).toBeHidden();
    await expect(page.getByRole('button', { name: 'Guess' })).toHaveCount(0);
    await expect(page.locator('.hero-aim')).toHaveCSS('opacity', '0');
    await expectNoScroll(page, at);
    const before = await globe(page).boundingBox();

    await begin(page);
    await expect(page.locator('.warm-kind'), at).toHaveText('Warm-up · not scored');
    await expect(headline(page), at).toHaveText(/^Find /);
    await expect(says(page), at).toHaveText('Turn the globe to bring it under the ring.');
    await expect(page.locator('.hero-aim'), at).toHaveCSS('opacity', '1');
    expect(await globe(page).boundingBox(), `${at}: the globe stays where it was, as it was`).toEqual(before);
    await expectNoScroll(page, `${at}, begun`);

    // The page has one claret button, the Daily's. Guess is its twin in outline: the same size, shape and words' size.
    const look = (button: ReturnType<typeof guess>) =>
      button.evaluate((el) => {
        const { width: w, height: h, right } = el.getBoundingClientRect();
        const { backgroundColor, borderRadius, fontSize, fontWeight, fontFamily } = getComputedStyle(el);
        return { back: backgroundColor, same: [w, h, right, borderRadius, fontSize, fontWeight, fontFamily].join(' ') };
      });
    await bring(page, PLACES.get('Brazil')!);
    await expect(guess(page), at).toHaveAttribute('aria-disabled', 'false');
    const [theirs, ours] = [await look(play(page)), await look(guess(page))];
    expect(ours.same, `${at}: Guess against Play`).toBe(theirs.same);
    expect(theirs.back, at).toBe('rgb(153, 15, 61)');
    expect(ours.back, at).toBe('rgba(0, 0, 0, 0)');

    // Nothing runs into anything: the label is under the globe, the headline clear of its button and of the line, and
    // the line clear of the tab bar.
    const [kind, name, line, button, bar] = await Promise.all(['.warm-kind', '.warm-name > span:last-child', '.warm-line > span:last-child', '.warm-go', 'nav.tab-bar'].map((selector) => boxOf(page, selector)));
    const box = (await globe(page).boundingBox())!;
    expect(kind.top, `${at}: the label is under the globe`).toBeGreaterThanOrEqual(box.y + box.height - 1);
    expect(name.right, `${at}: the headline and the button`).toBeLessThanOrEqual(button.left);
    expect(line.top - name.bottom, `${at}: between the headline and the line`).toBeGreaterThanOrEqual(4);
    expect(bar.top - line.bottom, `${at}: between the line and the tab bar`).toBeGreaterThanOrEqual(4);
  }
});

test('left untouched for two seconds, the globe has “turn the globe” written under it, and not before: in the room kept under it, on every phone; the first touch sends it away for good, and the globe has not moved (WM, 27 Dec 2026)', async ({ page }) => {
  // The page's clock stands still but when it is moved on from here (e2e/clock.ts): two seconds are two seconds on any machine.
  await stopClock(page);
  await note(page, 'still', STILL);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [width, height] of PHONES) {
    const at = `${width}×${height}`;
    await page.setViewportSize({ width, height });
    await page.goto('/#/home');
    await page.reload();
    await moveOnUntil(page, 'still');
    await expect(globe(page).locator('.hero-night')).toBeVisible();
    await expect(globe(page), at).toHaveAttribute('data-motion', 'still');
    const before = await globe(page).boundingBox();
    // Its place is there, and takes no room; nothing is in it yet.
    await expect(prompt(page), at).toHaveCount(1);
    await expect(written(page), at).toHaveCount(0);
    await moveOnTo(page, 'still', 1900);
    await expect(written(page), `${at}, after 1.9 seconds`).toHaveCount(0);
    await moveOnTo(page, 'still', 2100);
    await expect(written(page), `${at}, after 2.1 seconds`).toBeVisible();
    await expect(page.locator('.turn-arrow-line'), at).toBeVisible();
    await expect(warm(page), at).toBeHidden();
    expect(await globe(page).boundingBox(), `${at}: the globe stays where it was, as it was`).toEqual(before);
    await expectNoScroll(page, at);

    // Under the globe and over the tab bar, in the room kept for the warm-up's words: the arrow in the middle, no
    // wider than the globe, its head at its right end (the way the globe turns), and the words under it.
    const [words, line, head, bar, room] = await Promise.all(['.turn-words', '.turn-arrow-line', '.turn-arrow-head', 'nav.tab-bar', '.warm-up'].map((selector) => boxOf(page, selector)));
    const box = (await globe(page).boundingBox())!;
    const middle = box.x + box.width / 2;
    expect(line.top, `${at}: the arrow is under the globe`).toBeGreaterThanOrEqual(box.y + box.height);
    expect(words.top - line.bottom, `${at}: the words are under the arrow`).toBeGreaterThanOrEqual(8);
    expect(room.bottom - words.bottom, `${at}: the words are in the room kept under the globe`).toBeGreaterThanOrEqual(0);
    expect(bar.top - words.bottom, `${at}: between the words and the tab bar`).toBeGreaterThanOrEqual(8);
    expect(Math.abs((line.left + line.right) / 2 - middle), `${at}: the arrow is under the middle of the globe`).toBeLessThanOrEqual(1);
    expect(Math.abs((words.left + words.right) / 2 - middle), `${at}: so are the words`).toBeLessThanOrEqual(3);
    expect(line.left >= box.x && head.right <= box.x + box.width, `${at}: the arrow is no wider than the globe`).toBe(true);
    expect(head.right - line.right, `${at}: the head is at the arrow’s right end`).toBeLessThanOrEqual(3);
    expect(head.left, `${at}: the head is at the arrow’s right end`).toBeGreaterThan(middle);
    expect(words.left >= 0 && words.right <= width, `${at}: the words are on the screen`).toBe(true);
    // The words are the ones drawn: an outline, with nothing for a screen reader, which has the globe's own label.
    await expect(prompt(page), at).toHaveAttribute('aria-hidden', 'true');
    await expect(prompt(page), at).toHaveCSS('pointer-events', 'none');
    await expect(prompt(page), at).toHaveCSS('height', '0px');
    await expect(globe(page), at).toHaveAttribute('aria-label', /^Globe\. Turn it with the arrow keys/);
    // With reduced motion they are simply there.
    await expect(written(page), at).toHaveCSS('animation-name', 'none');
    await expect(written(page), at).toHaveCSS('clip-path', 'none');
    await expect(page.locator('.turn-arrow-line'), at).toHaveCSS('stroke-dashoffset', '0px');

    // The first touch: the warm-up's words are in that room now, and these are gone, however long the globe is left.
    await begin(page);
    await expect(prompt(page), at).toBeHidden();
    await expect(headline(page), at).toHaveText(/^Find /);
    expect(await globe(page).boundingBox(), `${at}: the globe stays where it was, as it was`).toEqual(before);
    await page.clock.runFor(10_000);
    await expect(prompt(page), `${at}, ten seconds later`).toBeHidden();
    await expect(headline(page), at).toHaveText(/^Find /);
  }
});

test('a globe touched within the two seconds never has the words written under it', async ({ page }) => {
  await stopClock(page);
  await note(page, 'still', STILL);
  await page.setViewportSize({ width: 390, height: 664 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/#/home');
  await moveOnUntil(page, 'still');
  await expect(globe(page).locator('.hero-night')).toBeVisible();
  await moveOnTo(page, 'still', 1900);
  await begin(page);
  await page.clock.runFor(10_000);
  await expect(written(page)).toHaveCount(0);
  await expect(prompt(page)).toBeHidden();
  await expect(headline(page)).toHaveText(/^Find /);
});

test('the warm-up asks, answers and asks again: gold for the place under the ring, claret for the one asked for, and an arrow to Play after the first correct answer, to Games after the next, none after a wrong one', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openStill(page);
  const kept = await page.evaluate(() => JSON.stringify(localStorage));
  const sent: string[] = [];
  page.on('request', (request) => {
    if (/\/api\//.test(request.url())) sent.push(request.url());
  });
  await begin(page);
  const middle = await middleOf(page);

  // Correct.
  const first = await asked(page);
  await bring(page, first.at);
  const lit = await inRing(page, middle, GOLD);
  expect(lit.points, `${first.name} is lit under the ring (${JSON.stringify(lit)})`).toBeGreaterThan(0);
  await guess(page).click();
  await press(page); // a finger on the globe keeps the answer, for as long as this takes
  await expect(headline(page)).toHaveText(first.name);
  await expect(says(page)).toHaveText('Correct');
  await expect(says(page)).toHaveCSS('font-weight', '700');
  await expect(guess(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(arrow(page)).toHaveAttribute('data-to', 'play');
  await expect(page.locator('.hero-aim')).toHaveCSS('opacity', '0');
  const answer = await view(page);
  expect(Math.abs(round(answer.lng, first.at.lng)) + Math.abs(answer.lat - first.at.lat), 'the globe has turned to it').toBeLessThan(0.3);
  expect(apart((await coloursAt(page, [[middle.x, middle.y]]))[0], CLARET), 'it is in claret').toBeLessThan(40);
  // With motion reduced there are no fireworks.
  await expect(page.locator('.warm-sky')).not.toHaveAttribute('data-lit');
  // It stays while the finger does; lifted, the next question comes by itself.
  await page.waitForTimeout(2600);
  await expect(headline(page)).toHaveText(first.name);
  await lift(page);
  const second = await asked(page);
  expect(second.name).not.toBe(first.name);
  await expect(says(page), 'the last answer’s place, still in its colour').toHaveText(first.name);
  await expect(guess(page), 'until the globe is turned there is nothing to guess with').toHaveAttribute('aria-disabled', 'true');
  await guess(page).click({ force: true });
  await expect(headline(page)).toHaveText(new RegExp(`${second.name}$`));

  // Wrong.
  const wrong = another(second.name, first.name);
  await bring(page, PLACES.get(wrong)!);
  await expect(says(page), 'a hand on the globe clears the last answer').toHaveText('');
  await expect(arrow(page), 'and its arrow').toHaveCount(0);
  await guess(page).click();
  await press(page);
  await expect(headline(page)).toHaveText(second.name);
  await expect(says(page)).toHaveText(`Your guess: ${wrong}`);
  await expect(arrow(page)).toHaveCount(0);
  await lift(page);

  // Correct again: now the arrow is to Games. Left alone, the next question comes by itself here too.
  await page.waitForFunction((name) => !document.querySelector('.warm-name')!.textContent!.endsWith(name), second.name);
  const third = await asked(page);
  await bring(page, third.at);
  await guess(page).click();
  await press(page);
  await expect(says(page)).toHaveText('Correct');
  await expect(arrow(page)).toHaveAttribute('data-to', 'games');
  await lift(page);
  await asked(page);

  // Not one of these answers is kept or sent, and the Daily is as it was.
  expect(await page.evaluate(() => JSON.stringify(localStorage))).toBe(kept);
  expect(sent).toEqual([]);
  await expect(play(page)).toHaveText('Play');
});

test('a place that is small on the globe is lit under the ring like any other: Oman, Norway and the Republic of the Congo, each asked for alone', async ({ page }) => {
  // Under the ring each of these is a few px across, with a coast or a border on every side of the ring's dot: a look
  // at one point on each side found no gold on Oman or Norway at any time of day (28 Dec 2026).
  await page.setViewportSize({ width: 390, height: 664 });
  for (const [id, name] of [['OMN', 'Oman'], ['NOR', 'Norway'], ['COG', 'Republic of the Congo']]) {
    await askOnly(page, id);
    await openStill(page);
    await page.reload();
    await expect(globe(page).locator('.hero-night')).toBeVisible();
    await begin(page);
    const place = await asked(page);
    expect(place.name).toBe(name);
    await bring(page, place.at);
    const lit = await inRing(page, await middleOf(page), GOLD);
    expect(lit.points, `${name} is lit under the ring (${JSON.stringify(lit)})`).toBeGreaterThan(0);
    // And it is the place that Guess answers with.
    await guess(page).click();
    await press(page);
    await expect(says(page), name).toHaveText('Correct');
  }
});

test('the arrows are drawn where they point, on every phone, and over no words and no button', async ({ page }) => {
  for (const [width, height] of PHONES) {
    const at = `${width}×${height}`;
    await page.setViewportSize({ width, height });
    await openStill(page);
    await page.reload();
    await expect(globe(page).locator('.hero-night')).toBeVisible();
    await begin(page);
    for (const to of ['play', 'games'] as const) {
      await bring(page, (await asked(page)).at);
      await guess(page).click();
      await press(page);
      await expect(arrow(page), at).toHaveAttribute('data-to', to);
      const head = await boxOf(page, '.warm-arrow-head');
      const target = await boxOf(page, to === 'play' ? '.daily-card .daily-go' : '.tab-bar a svg');
      const button = (await (to === 'play' ? play(page) : page.locator('.tab-bar a svg').first()).boundingBox())!;
      // Its tip is at what it points to: within a few px of the button's edge, or of the tab's sign.
      const near = 10;
      expect(head.right > button.x - near && head.left < button.x + button.width + near && head.bottom > button.y - near && head.top < button.y + button.height + near, `${at}: the arrow’s head is at ${to} (${JSON.stringify({ head, button, target })})`).toBe(true);
      const words = page.locator('.warm-arrow-words');
      // On the narrowest phone the banner's own words leave no room for "now try the Daily": the arrow is alone.
      await expect(words, `${at}, ${to}`).toHaveCount(width === 320 && to === 'play' ? 0 : 1);
      if (await words.count()) {
        const { x, y, width: w, height: h } = (await words.boundingBox())!;
        const box = { left: x, right: x + w, top: y, bottom: y + h };
        for (const other of ['.daily-says', '.warm-name > span:last-child', '.warm-line > span:last-child']) expect(meet(box, await boxOf(page, other)), `${at}: the words to ${to} and ${other}`).toBe(false);
        for (const other of [play(page), guess(page)]) {
          const o = (await other.boundingBox())!;
          expect(meet(box, { left: o.x, right: o.x + o.width, top: o.y, bottom: o.y + o.height }), `${at}: the words to ${to} and a button`).toBe(false);
        }
        expect(box.left >= 0 && box.right <= width, `${at}: the words to ${to} are on the screen`).toBe(true);
      }
      await expectNoScroll(page, `${at}, ${to}`);
      // What it is drawn over can still be pressed.
      await expect(arrow(page)).toHaveCSS('pointer-events', 'none');
      await lift(page);
      await expect(headline(page)).toHaveText(/^Find /);
    }
  }
});

test('the longest name the warm-up asks for has its room beside Guess on every phone, asked and answered', async ({ page }) => {
  await askOnly(page, 'CAF');
  for (const [width, height] of PHONES) {
    const at = `${width}×${height}`;
    await page.setViewportSize({ width, height });
    await openStill(page);
    await page.reload();
    await expect(globe(page).locator('.hero-night')).toBeVisible();
    await begin(page);
    const fits = async (words: string): Promise<void> => {
      await expect(headline(page), at).toHaveText(words);
      const out = await headline(page).evaluate((box) => {
        const text = box.lastElementChild as HTMLElement;
        return { wide: text.scrollWidth - text.clientWidth, tall: Math.max(0, text.offsetHeight - box.clientHeight), size: parseFloat(getComputedStyle(box).fontSize) };
      });
      expect({ ...out, size: 0 }, `${at}: ${words}`).toEqual({ wide: 0, tall: 0, size: 0 });
      expect(out.size, `${at}: ${words}`).toBeGreaterThanOrEqual(17);
    };
    await fits('Find the Central African Republic');
    await bring(page, PLACES.get('Brazil')!);
    await guess(page).click();
    await press(page);
    await fits('Central African Republic');
    await expectNoScroll(page, at);
    await lift(page);
  }
});

test('a tap brings the place under it to the ring, so nothing needs a drag', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openStill(page);
  await begin(page);
  const opened = await view(page);
  // The tap that begins it only begins it. The next, a third of the way to the rim on the right, turns to what it is on.
  const { x, y, size } = await middleOf(page);
  await hand(page, [[x + size * 0.16, y]]);
  await expect.poll(async () => round(opened.lng, (await view(page)).lng)).toBeGreaterThan(15);
  expect(round(opened.lng, (await view(page)).lng)).toBeLessThan(30);
  // Guess is still what answers.
  await expect(headline(page)).toHaveText(/^Find /);
});

test('the warm-up is played with a keyboard: the arrow keys turn the globe, Enter guesses', { tag: '@desktop' }, async ({ page }) => {
  await openStill(page);
  await expect(globe(page)).toHaveRole('application');
  await expect(globe(page)).toHaveAccessibleName(/^Globe\. Turn it with the arrow keys/);
  // Reached with the Tab key, straight after the Daily.
  await play(page).evaluate((el) => (el.closest('button') as HTMLButtonElement).focus());
  await page.keyboard.press('Tab');
  await expect(globe(page)).toBeFocused();
  await expect(globe(page)).toHaveCSS('outline-style', 'solid');
  const before = await view(page);
  await page.keyboard.press('ArrowRight');
  await expect(warm(page)).toBeVisible();
  await expect.poll(async () => round(before.lng, (await view(page)).lng)).toBeCloseTo(6, 0);
  // To within half a step of Brazil, which is far wider than a step, by the keys alone.
  const to = PLACES.get('Brazil')!;
  const now = await view(page);
  /** Presses an arrow key for each whole step of `degrees`. Returns how far that many steps turn the globe. */
  const keys = async (degrees: number, more: string, less: string): Promise<number> => {
    const steps = Math.round(Math.abs(degrees) / 6);
    for (let i = 0; i < steps; i += 1) await page.keyboard.press(degrees > 0 ? more : less);
    return (degrees > 0 ? steps : -steps) * 6;
  };
  const east = await keys(round(now.lng, to.lng), 'ArrowRight', 'ArrowLeft');
  const north = await keys(to.lat - now.lat, 'ArrowUp', 'ArrowDown');
  // The keys come faster than the globe is drawn, a dozen in one picture's time: every one is counted, and the globe
  // turns by all of them in its next picture. Enter guesses the place under the ring as it is drawn, so, as a player
  // looks before guessing, the globe is waited for: pressed before that picture, Enter guesses the place still there.
  // (How far it is from where the keys bring it, not how far it has turned: the globe opens on the day's light, and for some
  // minutes each morning Brazil is half way round it, where a turn of 180 reads as -180.)
  await expect.poll(async () => round(now.lng + east, (await view(page)).lng), 'every key to the side has turned the globe').toBeCloseTo(0, 0);
  await expect.poll(async () => (await view(page)).lat - now.lat, 'and every key up or down').toBeCloseTo(north, 0);
  await expect(guess(page)).toHaveAttribute('aria-disabled', 'false');
  const { name } = await asked(page);
  await page.keyboard.press('Enter');
  await expect(says(page)).toHaveText(name === 'Brazil' ? 'Correct' : 'Your guess: Brazil');
  await expect(globe(page), 'the keyboard keeps its place').toBeFocused();
  await expect(headline(page)).toHaveText(/^Find /, { timeout: 10_000 });
});

test('the moving globe turns by itself for two seconds before “turn the globe” is written under it; the words are written, then the arrow drawn the way the globe turns; a hand on the globe sends them away', async ({ page }) => {
  // The page writes down when its globe is first known to turn by itself and when the words come, by its own clock.
  await note(page, 'turning', '.turn-prompt[data-attract="turning"]');
  await note(page, 'written', '.turn-words');
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/#/home');
  await expect(globe(page).locator('.hero-globe-3d canvas')).toBeVisible({ timeout: 60_000 });
  await expect(written(page)).toBeVisible({ timeout: 60_000 });
  // Two seconds of turning, however long the drawn globe before it had been there (less the grain of the page's clock).
  expect((await noted(page, 'written'))! - (await noted(page, 'turning'))!, 'from the first turn to the words').toBeGreaterThanOrEqual(1999);

  // Written from the left, and the arrow drawn after them: both are whole in the end.
  await expect(written(page)).toHaveCSS('animation-name', 'warm-write');
  await expect(page.locator('.turn-arrow-line')).toHaveCSS('animation-name', 'warm-draw');
  // Done once nothing of it is still moving: the nudges are over too.
  await expect.poll(() => prompt(page).evaluate((el) => el.getAnimations({ subtree: true }).every((one) => one.playState === 'finished')), { timeout: 60_000 }).toBe(true);
  await expect(written(page)).toHaveCSS('clip-path', /^inset\(-6px (-6px|calc\(0% - 6px\)) -6px 0px\)$/);
  for (const part of ['.turn-arrow-line', '.turn-arrow-head']) await expect(page.locator(part)).toHaveCSS('stroke-dashoffset', '0px');
  // The arrow's head is at its right end, and the globe's own turning takes the land that way: it faces further west.
  const [line, head] = await Promise.all(['.turn-arrow-line', '.turn-arrow-head'].map((selector) => boxOf(page, selector)));
  expect(head.left, 'the head is at the right').toBeGreaterThan((line.left + line.right) / 2);
  const from = (await view(page)).lng;
  await expect.poll(async () => round(from, (await view(page)).lng), { timeout: 60_000 }).toBeLessThan(-0.5);
  expect((await view(page)).motion).toBe('own');

  // A hand on the globe: the warm-up begins, and the words give it their room.
  const before = await globe(page).boundingBox();
  await begin(page);
  await expect(prompt(page)).toBeHidden();
  await expect(headline(page)).toHaveText(/^Find /);
  expect(await globe(page).boundingBox()).toEqual(before);
});

test('the moving globe’s warm-up: fireworks for a correct answer, the globe comes as near as the place asked needs and goes back, and left alone it turns on with the chosen place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.goto('/#/home');
  await expect(globe(page).locator('.hero-globe-3d canvas')).toBeVisible({ timeout: 60_000 });
  await expect(globe(page)).toHaveAttribute('data-motion', 'own');
  await begin(page);
  /** Has the page write down what it shows, so that a slow machine misses nothing that has come and gone. */
  await page.evaluate(() => {
    const seen = { lit: 0, near: 1, arrows: [] as string[], lines: [] as string[] };
    (window as unknown as { warmSeen: typeof seen }).warmSeen = seen;
    const box = document.querySelector('.front-stage .hero-globe-box')!;
    new MutationObserver(() => {
      if (document.querySelector('.warm-sky[data-lit]')) seen.lit += 1;
      seen.near = Math.max(seen.near, Number(box.getAttribute('data-near')));
      const to = document.querySelector('.warm-arrow')?.getAttribute('data-to') ?? 'none';
      if (seen.arrows[seen.arrows.length - 1] !== to) seen.arrows.push(to);
      const line = document.querySelector('.warm-line')?.textContent ?? '';
      if (seen.lines[seen.lines.length - 1] !== line) seen.lines.push(line);
    }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['data-lit', 'data-near', 'data-to'] });
  });
  const seen = () => page.evaluate(() => (window as unknown as { warmSeen: { lit: number; near: number; arrows: string[]; lines: string[] } }).warmSeen);

  const first = await asked(page);
  await bring(page, first.at);
  await guess(page).click();
  await page.waitForFunction((name) => /^Find /.test(document.querySelector('.warm-name')!.textContent!) && !document.querySelector('.warm-name')!.textContent!.endsWith(name), first.name, { timeout: 20_000 });
  const correct = await seen();
  expect(correct.lit, 'fireworks').toBeGreaterThan(0);
  // As near as its rule says for the place asked, whichever that is: no nearer for the largest.
  expect(correct.near, `how near the globe came for ${first.name}`).toBeCloseTo(NEARER.get(first.name)!, 1);
  expect(correct.arrows).toContain('play');
  expect(correct.lines).toContain('Correct');
  // Back to the whole globe for the next question, and the fireworks over.
  await expect.poll(async () => (await view(page)).near, { timeout: 15_000 }).toBeLessThan(1.02);
  await expect(page.locator('.warm-sky')).not.toHaveAttribute('data-lit', { timeout: 15_000 });

  // A wrong answer: no fireworks, no arrow. The globe is first left alone for its two seconds: it turns on, the place
  // it was left on still chosen, and it is that place Guess answers with.
  const second = await asked(page);
  const wrong = another(second.name, first.name);
  await bring(page, PLACES.get(wrong)!);
  await page.evaluate(() => Object.assign((window as unknown as { warmSeen: object }).warmSeen, { lit: 0, arrows: [], lines: [] }));
  await expect(globe(page)).toHaveAttribute('data-motion', 'own', { timeout: 20_000 });
  await expect(page.locator('.hero-aim')).toHaveCSS('opacity', '0');
  await expect.poll(async () => Math.abs(round(PLACES.get(wrong)!.lng, (await view(page)).lng)), { timeout: 20_000 }).toBeGreaterThan(2);
  await guess(page).click();
  await expect.poll(async () => (await seen()).lines).toContain(`Your guess: ${wrong}`);
  await expect(headline(page)).toHaveText(/^Find /, { timeout: 20_000 });
  const missed = await seen();
  expect(missed.lit, 'no fireworks').toBe(0);
  expect(missed.arrows.filter((to) => to !== 'none'), 'no arrow').toEqual([]);
  expect(await page.evaluate(() => [scrollY, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0]);
});

test('there is no warm-up in 中国, with the Daily under way or once it is played: a touch only turns the globe', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const plain = async (words: string): Promise<void> => {
    await expect(globe(page).locator('.hero-night'), words).toBeVisible();
    await expect(page.locator('.front-stage .hero-globe'), words).toHaveAttribute('aria-hidden', 'true');
    const { x, y } = await middleOf(page);
    await hand(page, [[x, y]]);
    await page.waitForTimeout(400);
    await expect(warm(page), words).toHaveCount(0);
    // Nor is there anywhere for "turn the globe" to be written: turning this globe begins nothing.
    await expect(prompt(page), words).toHaveCount(0);
    await expect(page.locator('.hero-aim'), words).toHaveCount(0);
    expect(await globe(page).evaluate((el) => getComputedStyle(el).touchAction), words).toBe('pan-y pinch-zoom');
  };
  await page.goto('/#/home/china');
  await plain('中国');
  // From the World's warm-up to 中国 and back: it is not there, and then has not been begun.
  await page.goto('/#/home');
  await expect(globe(page).locator('.hero-land').first()).toBeAttached();
  await begin(page);
  await page.getByRole('button', { name: /China/ }).click();
  await plain('中国, from the warm-up');
  await page.getByRole('button', { name: 'World', exact: true }).click();
  await expect(warm(page)).toBeHidden();
  await expect(warm(page)).toHaveCount(1);
  await expect(prompt(page)).toHaveCount(1);

  await page.getByRole('button', { name: /^Play today’s challenge/ }).click();
  await expect(page.locator('.progress-pill')).toHaveAttribute('aria-label', 'Question 1 of 5');
  await page.goto('/#/home');
  await expect(play(page)).toHaveText('Resume');
  await plain('under way');

  await page.evaluate(() => {
    const day = new Date().toISOString().slice(0, 10);
    const daily = { scope: 'world', day, number: 22, dimensions: [], unitIds: [], scores: [5000, 4200, 3100, 1700, 0], max: 25000, completedAt: new Date().toISOString(), results: [] };
    const store = JSON.parse(localStorage.getItem('geofusion-v3')!);
    localStorage.setItem('geofusion-v3', JSON.stringify({ ...store, dailies: { [`world:${day}`]: daily } }));
  });
  await page.reload();
  await expect(play(page)).toHaveText('Scorecard');
  await plain('played');
});

test('the warm-up passes the accessibility rules in both themes: not begun, asking and answered', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await openStill(page);
  const check = async (words: string): Promise<void> => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme });
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).slice(0, 3).join(' | ')}`), `${words}, ${scheme}`).toEqual([]);
    }
  };
  await check('not begun');
  await expect(written(page)).toBeVisible();
  await check('not begun, with “turn the globe” written under the globe');
  await begin(page);
  await bring(page, PLACES.get('Brazil')!);
  await check('asking');
  await guess(page).click();
  await press(page);
  await check('answered');
  await lift(page);
});
