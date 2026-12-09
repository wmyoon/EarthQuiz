// What the iOS Safari run checks on each simulator (scripts/ios-safari/run.ts). Each test gets the
// session on a fresh page of the app, with nothing stored, and returns notes for the report.
import { fitWidth } from '../../src/app/tabletFit.ts';
import { Session } from './webdriver.ts';

export type Context = { session: Session; base: string; isTablet: boolean };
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
  await session.waitFor('the Home screen', `return document.querySelector('main h1, main h2')?.textContent?.includes('Play')`);
};

export const TESTS: Test[] = [
  {
    name: 'Home fits the screen: no sideways scroll, all four tabs inside the screen',
    run: async (context) => {
      await openHome(context);
      const l = await layout(context.session);
      check(l.scrollWidth <= l.innerWidth + 1, `the page scrolls sideways (${l.scrollWidth} > ${l.innerWidth})`);
      check(l.tabBar, 'no tab bar');
      check(l.tabBar!.labels.join('|') === 'Play|Learn|Achievements|Passport', `tab labels: ${l.tabBar!.labels.join('|')}`);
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
    name: 'The tabs open Learn, Achievements and Passport',
    run: async (context) => {
      await openHome(context);
      for (const [label, hash] of [
        ['Learn', '#/learn'],
        ['Achievements', '#/results'],
        ['Passport', '#/passport'],
        ['Play', '#/'],
      ] as const) {
        await context.session.press(await context.session.findText("*[contains(@class, 'tab-bar')]//a", label));
        await context.session.waitFor(`${label} to open`, `return location.hash.startsWith(${JSON.stringify(hash)})`);
      }
    },
  },
  {
    name: 'Classic: a round starts and its first question fits the screen',
    run: async (context) => {
      const { session, base } = context;
      await session.go(`${base}/#/classic/world`);
      await session.press(await session.findText('button', 'Start Round'));
      await session.waitFor('question 1', `return /Q1\\s*\\/\\s*5/.test(document.body.innerText)`, 15_000);
      const fit = await session.run<{ scrollWidth: number; innerWidth: number }>(
        'return { scrollWidth: document.documentElement.scrollWidth, innerWidth }',
      );
      check(fit.scrollWidth <= fit.innerWidth + 1, `the question scrolls sideways (${fit.scrollWidth} > ${fit.innerWidth})`);
    },
  },
];
