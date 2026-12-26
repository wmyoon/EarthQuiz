// What the iOS Safari run checks on each simulator (scripts/ios-safari/run.ts). Each test gets the
// session on a fresh page of the app, with nothing stored, and returns notes for the report.
import { fitWidth } from '../../src/app/tabletFit.ts';
import { Session } from './webdriver.ts';

/** `server`: stops and starts the app server (the offline test: with it stopped, the site can't be reached). */
export type Context = { session: Session; base: string; isTablet: boolean; server: { stop: () => Promise<void>; start: () => Promise<void> } };
export type Test = { name: string; run: (context: Context) => Promise<string | void> };

const check = (condition: unknown, message: string): void => {
  if (!condition) throw new Error(message);
};

type Layout = {
  innerWidth: number;
  innerHeight: number;
  scrollWidth: number;
  screen: [number, number];
  landscape: boolean;
  meta: string;
  tablet: boolean;
  inset: number;
  tabBar: { bottom: number; paddingBottom: number; labels: string[]; labelBottoms: number[] } | null;
};

const layout = (session: Session) =>
  session.run<Layout>(`
    const probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;bottom:0;height:0;padding-bottom:env(safe-area-inset-bottom)';
    document.body.append(probe);
    const inset = parseFloat(getComputedStyle(probe).paddingBottom) || 0;
    probe.remove();
    const bar = document.querySelector('.tab-bar');
    return {
      innerWidth, innerHeight,
      scrollWidth: document.documentElement.scrollWidth,
      screen: [screen.width, screen.height],
      landscape: matchMedia('(orientation: landscape)').matches,
      meta: document.querySelector('meta[name="viewport"]').content,
      tablet: document.documentElement.classList.contains('tablet'),
      inset,
      tabBar: bar && {
        bottom: bar.getBoundingClientRect().bottom,
        paddingBottom: parseFloat(getComputedStyle(bar).paddingBottom),
        labels: [...bar.querySelectorAll('span')].map((s) => s.textContent),
        labelBottoms: [...bar.querySelectorAll('span')].map((s) => s.getBoundingClientRect().bottom),
      },
    };
  `);

const openHome = async ({ session, base }: Context): Promise<void> => {
  await session.go(`${base}/#/home/world`);
  // Home is the screen with the globe; its heading ("Home: World") is for screen readers only.
  await session.waitFor('the Home screen', `return document.querySelector('main.front h1')?.textContent?.includes('Home')`);
};

/** Question 1 is showing: the round bar's row of marks is named "Question 1 of 5" (World) or "of 6" (China, with
 *  its Chinese-name question). */
const QUESTION_1 = `return /^Question 1 of [56]$/.test(document.querySelector('.round-bar .progress-pill')?.getAttribute('aria-label') ?? '')`;

/** Waits until the service worker has stored the app (docs/OFFLINE-PLAN.md) and this page is served by it. */
const waitForOfflineCopy = async ({ session, base }: Context): Promise<void> => {
  check(await session.run('return "serviceWorker" in navigator'), 'this Safari has no service workers');
  await session.run('navigator.serviceWorker.ready.then(() => { window.__offlineReady = true; })');
  await session.waitFor('the offline copy to be stored', 'return window.__offlineReady === true', 60_000);
  // The first page isn't served by the worker (it waits for the next load, and never takes over a page that is
  // open): load it again. Going to "#/" alone wouldn't: the page is already at this address but for its "#".
  await session.go(`${base}/#/`);
  await session.reload();
  await session.waitFor('the worker to serve the page', 'return Boolean(navigator.serviceWorker.controller)', 15_000);
};

export const TESTS: Test[] = [
  {
    name: 'Home fits the screen: no sideways scroll, all four tabs inside the screen',
    run: async (context) => {
      await openHome(context);
      const l = await layout(context.session);
      check(l.scrollWidth <= l.innerWidth + 1, `the page scrolls sideways (${l.scrollWidth} > ${l.innerWidth})`);
      check(l.tabBar, 'no tab bar');
      check(l.tabBar!.labels.join('|') === 'Games|Learn|Results|Passport', `tab labels: ${l.tabBar!.labels.join('|')}`);
      check(l.tabBar!.bottom <= l.innerHeight + 1, `tab bar runs off the screen (${l.tabBar!.bottom} > ${l.innerHeight})`);
      return `${l.innerWidth}×${l.innerHeight} CSS px, home-indicator inset ${l.inset}`;
    },
  },
  {
    name: 'Tablets draw the column larger (tabletFit); phones keep the device width',
    run: async (context) => {
      await openHome(context);
      const l = await layout(context.session);
      const [short, long] = [Math.min(...l.screen), Math.max(...l.screen)];
      if (!context.isTablet) {
        check(!l.tablet, 'a phone is treated as a tablet');
        check(l.meta.includes('width=device-width'), `a phone's viewport changed: ${l.meta}`);
        return 'device width kept';
      }
      const width = l.landscape ? fitWidth(long, short) : fitWidth(short, long);
      check(l.tablet, 'the tablet class is missing');
      check(l.meta === (width ? `width=${width}, viewport-fit=cover` : l.meta), `viewport ${l.meta}, expected width=${width}`);
      check(!width || Math.abs(l.innerWidth - width) <= 1, `laid out ${l.innerWidth} wide, expected ${width}`);
      // The whole home-indicator inset stays under the tab bar, so the labels clear the indicator line.
      check(Math.abs(l.tabBar!.paddingBottom - l.inset) <= 1, `tab bar foot ${l.tabBar!.paddingBottom}, inset ${l.inset}`);
      return `laid out ${l.innerWidth} wide (scale ${(short / l.innerWidth).toFixed(2)})`;
    },
  },
  {
    name: 'The tabs open Learn, Results, Passport and Games',
    run: async (context) => {
      await openHome(context);
      for (const [label, hash] of [
        ['Learn', '#/learn'],
        ['Results', '#/results'],
        ['Passport', '#/passport'],
        ['Games', '#/'],
      ] as const) {
        await context.session.press(await context.session.findText("*[contains(@class, 'tab-bar')]//a", label));
        // The Games page is "#/" and nothing more (every address starts with it); the others may go on to a place or a view.
        const there = hash === '#/' ? `location.hash === '#/'` : `location.hash.startsWith(${JSON.stringify(hash)})`;
        await context.session.waitFor(
          `${label} to open`,
          `return ${there} && document.querySelector('.tab-bar a[aria-current="page"] span')?.textContent === ${JSON.stringify(label)}`,
        );
        // Learn opens behind a window that says how to use it (WM, 26 Dec 2026): Start puts it away, and Learn stays.
        if (label === 'Learn') {
          await context.session.press(await context.session.findText('button', 'Start', 20_000));
          await context.session.waitFor('Learn’s window to go', `return !document.querySelector('dialog[open]') && location.hash.startsWith('#/learn')`);
        }
      }
    },
  },
  {
    name: 'Free Practice: a round starts and its first question fits the screen',
    run: async (context) => {
      const { session, base } = context;
      await session.go(`${base}/#/classic/world`);
      await session.press(await session.findText('button', 'Play'));
      await session.waitFor('question 1', QUESTION_1, 15_000);
      const fit = await session.run<{ scrollWidth: number; innerWidth: number }>(
        'return { scrollWidth: document.documentElement.scrollWidth, innerWidth }',
      );
      check(fit.scrollWidth <= fit.innerWidth + 1, `the question scrolls sideways (${fit.scrollWidth} > ${fit.innerWidth})`);
    },
  },
  {
    // Last: it leaves the worker registered for this session. Stopping the app server makes the site unreachable,
    // as with Airplane Mode (a simulator's network can't be switched off from the command line).
    name: 'Offline: after one visit, EarthQuiz opens and a China round starts with the site unreachable',
    run: async (context) => {
      const { session, base, server } = context;
      await waitForOfflineCopy(context);
      await server.stop();
      try {
        check(!(await fetch(base).then(() => true, () => false)), 'the app server is still answering');
        await session.go(`${base}/#/classic/china`);
        await session.press(await session.findText('button', 'Play', 20_000));
        await session.waitFor('question 1, offline', QUESTION_1, 20_000);
        await session.go(`${base}/#/learn/world`);
        await session.waitFor('Learn, offline', `return Boolean(document.querySelector('input[type="search"]'))`, 20_000);
        const failed = await session.run<boolean>(`return /didn.t load|offline/i.test(document.querySelector('main h1')?.textContent ?? '')`);
        check(!failed, 'a screen said it couldn’t load');
      } finally {
        await server.start();
      }
      return 'served by the stored copy';
    },
  },
];
