// The kit, held on the screens themselves (WM, 22 Dec 2026): on each main screen, in the light and the dark theme,
// every corner is square, 6 px, 10 px or a full round; every button is one of the kit's kinds and square (in a glass
// window it has the window's corner); side by side, the main button is on the right; and all text is in one of the app's type families.
// scripts/tests/ui.test.ts holds the stylesheets to the same kit; this holds what a player is shown.
import { expect, Page, test } from './fixtures';

const SCREENS: Array<[name: string, path: string, ready: (page: Page) => Promise<unknown>]> = [
  ['Games', '/#/', (page) => page.getByRole('navigation', { name: 'Games' }).waitFor()],
  ['Games, China', '/#/china', (page) => page.getByRole('navigation', { name: 'Games' }).waitFor()],
  ['Home', '/#/home', (page) => page.locator('.front-stage .hero-globe-box').waitFor()],
  ['Learn', '/#/learn/world', (page) => page.getByRole('heading', { level: 1 }).first().waitFor()],
  ['Results', '/#/results/world', (page) => page.getByRole('heading', { level: 1 }).first().waitFor()],
  ['Daily History', '/#/daily-history/world', (page) => page.getByRole('heading', { level: 1 }).first().waitFor()],
  ['Passport', '/#/passport/world', (page) => page.getByRole('heading', { level: 1 }).first().waitFor()],
  ['Settings', '/#/settings/world', (page) => page.getByRole('heading', { level: 1 }).first().waitFor()],
  ['Leagues', '/#/boards/world', (page) => page.getByRole('heading', { level: 1 }).first().waitFor()],
  ['The data policy', '/#/beta', (page) => page.getByRole('heading', { level: 1 }).first().waitFor()],
  ['Free Practice, how to play', '/#/classic/world', (page) => page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true }).waitFor()],
  ['Free Practice, a question', '/#/classic/world/play', (page) => page.locator('.quiz-card h2').first().waitFor()],
  ['Pinpoint, its start', '/#/pinpoint/world/easy/all', (page) => page.getByRole('dialog').getByRole('button', { name: 'Play', exact: true }).waitFor()],
  ['Quick Pick, its start', '/#/choice/world/all', (page) => page.getByRole('button', { name: 'Play', exact: true }).waitFor()],
  ['Quick Pick, a question', '/#/choice/world/all/play', (page) => expect(page.locator('.choice-option')).toHaveCount(4)],
  ['Size Off, its start', '/#/bigger/world', (page) => page.getByRole('button', { name: 'Play', exact: true }).waitFor()],
  ['Silhouette, its start', '/#/silhouette/world', (page) => page.getByRole('button', { name: 'Play', exact: true }).waitFor()],
  ['Capital Flight, its start', '/#/flight/world', (page) => page.getByRole('button', { name: 'Play', exact: true }).waitFor()],
  ['Characters, its start', '/#/characters', (page) => page.getByRole('button', { name: 'Play', exact: true }).waitFor()],
];

/** Everything on the page that breaks the kit, in words. Runs in the page. */
const faults = (): string[] => {
  const out: string[] = [];
  const FAMILIES = ['Source Serif 4 Variable', 'Source Sans 3 Variable', 'PingFang SC', 'ui-monospace'];
  const KINDS = ['primary', 'secondary', 'danger'];
  const seen = (el: Element): DOMRect | null => {
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return null;
    const style = getComputedStyle(el);
    return style.visibility === 'hidden' || style.display === 'none' || Number(style.opacity) === 0 ? null : r;
  };
  const name = (el: Element): string => {
    const cls = typeof el.className === 'string' && el.className ? `.${el.className.trim().split(/\s+/).join('.')}` : '';
    return `${el.tagName.toLowerCase()}${cls} "${(el.textContent ?? '').trim().slice(0, 24)}"`;
  };
  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue;
    const r = seen(el);
    if (!r) continue;
    const style = getComputedStyle(el);
    const round = Math.min(r.width, r.height) / 2;
    for (const corner of [style.borderTopLeftRadius, style.borderTopRightRadius, style.borderBottomRightRadius, style.borderBottomLeftRadius]) {
      const first = corner.split(' ')[0];
      const px = first.endsWith('%') ? (parseFloat(first) >= 50 ? Infinity : NaN) : parseFloat(first);
      if (px === 0 || px === 6 || px === 10 || px >= round - 0.5) continue;
      out.push(`${name(el)} has a corner of ${corner}`);
      break;
    }
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) {
      const family = style.fontFamily.split(',')[0].trim().replace(/["']/g, '');
      if (!FAMILIES.includes(family)) out.push(`${name(el)} is set in ${family}`);
    }
    if (el.classList.contains('button')) {
      if (!KINDS.some((kind) => el.classList.contains(kind))) out.push(`${name(el)} is a button of no kind`);
      // One corner for every button, on a page or in a window: 6 px (WM chose it from three, 24 Dec 2026).
      if (parseFloat(style.borderTopLeftRadius) !== 6) out.push(`${name(el)} is a button with a corner of ${style.borderTopLeftRadius}, not 6px`);
    }
    // And for every other boxed button, field and stepper that stands alone.
    if (el.matches('.hint-button, .mini-button, .name-picker-field, .map-zoom, .dial-step, .past-turn, .past-day, .daily-go, input[type=text], select') && parseFloat(style.borderTopLeftRadius) !== 6) {
      out.push(`${name(el)} has a corner of ${style.borderTopLeftRadius}, not 6px`);
    }
  }
  // Side by side, the main button is the one on the right.
  for (const main of document.querySelectorAll('.button.primary')) {
    const m = seen(main);
    if (!m || !main.parentElement) continue;
    for (const other of main.parentElement.querySelectorAll(':scope > .button')) {
      const o = other === main ? null : seen(other);
      if (o && Math.abs(o.top - m.top) < 2 && o.left > m.left) out.push(`${name(main)} is the main button, left of ${name(other)}`);
    }
  }
  return out;
};

for (const scheme of ['light', 'dark'] as const) {
  test(`the kit holds on every main screen, ${scheme}`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.emulateMedia({ colorScheme: scheme });
    const found: string[] = [];
    for (const [name, path, ready] of SCREENS) {
      await page.goto(path);
      await ready(page);
      await page.evaluate(() => document.fonts.ready);
      for (const fault of await page.evaluate(faults)) found.push(`${name}: ${fault}`);
    }
    expect(found.join('\n'), 'nothing outside the kit').toBe('');
  });
}
