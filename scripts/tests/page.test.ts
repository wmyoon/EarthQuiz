// The page as search engines and AI crawlers read it (search and AI visibility audit, 15 Dec 2026): index.html's
// title, description, structured data and own words; public/robots.txt and llms.txt; and the title each screen gives
// the browser tab (src/app/pageTitle.ts). Run by scripts/run-tests.ts. The public pages and the site map are in
// pages.test.ts.
import fs from 'node:fs';
import { GAME_NAMES, type GameMode } from '../../src/api/contract.ts';
import { pageTitle, screenTitle, SITE_TITLE } from '../../src/app/pageTitle.ts';
import { parseHash } from '../../src/app/router.ts';
import { DAILY_ROUNDS } from '../../src/engine/daily.ts';
import { boardWords } from '../../src/beta/text.ts';
import { TestCase, assert, assertEqual } from './harness.ts';

const SITE = 'https://earthquiz.org/';

const read = (file: string): string => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const html = read('index.html');

/** An attribute of the page's one tag that matches, e.g. attr('meta name="description"', 'content'). */
const attr = (tag: string, name: string): string => {
  const found = [...html.matchAll(new RegExp(`<${tag}[^>]*>`, 'g'))];
  assertEqual(found.length, 1, `index.html should have one <${tag}>`);
  const value = new RegExp(`\\b${name}="([^"]*)"`).exec(found[0][0])?.[1];
  assert(value !== undefined, `<${tag}> has no ${name}`);
  return value;
};

/** The text of a piece of HTML: no comments or tags, single spaces. */
const textOf = (markup: string): string =>
  markup
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

type Node = Record<string, unknown>;

export const pageTests: TestCase[] = [
  {
    name: 'Page: one title and one description, the same in the link preview and the structured data; nothing says noindex',
    run: () => {
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1];
      assertEqual(title, SITE_TITLE, 'index.html title');
      assert(SITE_TITLE.startsWith('EarthQuiz') && SITE_TITLE.length <= 60, 'the title starts with the name and fits a search result (60 characters)');
      const description = attr('meta\\s+name="description"', 'content');
      assert(description.length >= 100 && description.length <= 160, `the description should be 100 to 160 characters, not ${description.length}`);
      assertEqual(attr('meta property="og:title"', 'content'), SITE_TITLE, 'og:title');
      assertEqual(attr('meta\\s+property="og:description"', 'content'), description, 'og:description');
      assertEqual(attr('link rel="canonical"', 'href'), SITE, 'canonical');
      assertEqual(attr('meta property="og:url"', 'content'), SITE, 'og:url');
      // The live page: scripts/stage.ts adds noindex to staging and preview builds only.
      assert(!/name="robots"/.test(html), 'index.html itself must not carry a robots tag');

      const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
      assertEqual(blocks.length, 1, 'structured data blocks');
      const data = JSON.parse(blocks[0][1]) as { '@context': string; '@graph': Node[] };
      assertEqual(data['@context'], 'https://schema.org', '@context');
      const [site, app] = ['WebSite', 'WebApplication'].map((type) => data['@graph'].find((node) => node['@type'] === type));
      assert(site && app, 'the structured data names a WebSite and a WebApplication');
      // Google takes the site's name for its results from the WebSite's.
      assertEqual(site.name, 'EarthQuiz', 'WebSite name');
      assertEqual(site.url, SITE, 'WebSite url');
      assertEqual(app.name, 'EarthQuiz', 'WebApplication name');
      assertEqual(app.url, SITE, 'WebApplication url');
      assertEqual(app.description, description, 'WebApplication description');
      assertEqual(app.image, attr('meta property="og:image"', 'content'), 'WebApplication image');
    },
  },
  {
    name: 'Page: its own words are inside #root, where the app replaces them, with the welcome window’s four lines word for word',
    run: () => {
      const start = html.indexOf('<div id="root">');
      const end = html.indexOf('<div class="turn-upright"');
      assert(start > 0 && end > start, 'index.html has #root, then the turn-upright screen');
      const root = html.slice(start + '<div id="root">'.length, end);
      // #root closes after its contents and before the turn-upright screen: everything in between is the app's to replace.
      assertEqual((root.match(/<\/div>/g) ?? []).length, (root.match(/<div\b/g) ?? []).length + 1, 'the divs inside #root are balanced');
      assert(root.includes('<div class="site-about">'), 'the words are in .site-about (hidden until needed by src/ui/shell.css)');
      // No <main>: until the app starts, the tests' and the app's own `main` must find nothing.
      assert(!/<main\b/.test(root), 'no <main> in the page’s own words');

      const words = textOf(root);
      assert(words.startsWith('EarthQuiz EarthQuiz is the daily geography quiz at earthquiz.org.'), `the words start with the name and what it is: ${words.slice(0, 80)}`);
      // The welcome's overview (WM, 10 and 11 Dec 2026), as written in Welcome.tsx: three lines there, and Compete in beta/text.ts.
      const welcome = read('src/screens/Welcome.tsx');
      const features = [...welcome.matchAll(/\[\s*(["'])[^"']+\1,\s*(["'])([^"']+)\2,\s*(["'])([^"']+)\4,?\s*\]/g)].map((m) => [m[3], m[5]]);
      assertEqual(features.map(([name]) => name).join(', '), 'Play, The Daily, Explore', 'the welcome lines found in Welcome.tsx');
      for (const [name, text] of [...features, ['Compete', boardWords(false).compete]]) {
        assert(words.includes(`${name}: ${text}`), `the page should say "${name}: ${text}"`);
      }
      // Every game the top bar can name is described.
      for (const hash of ['#/classic/world', '#/pinpoint/world', '#/choice/world', '#/bigger/world', '#/silhouette/world', '#/characters', '#/review/world', '#/learn/world']) {
        const name = screenTitle(parseHash(hash));
        assert(words.includes(name), `the page should mention ${name}`);
      }
    },
  },
  {
    name: 'Page: robots.txt lets every crawler in, allows search and AI answers, says nothing about training, and names the site map',
    run: () => {
      const rules = read('public/robots.txt')
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'));
      assertEqual(rules.join(' | '), `User-Agent: * | Content-Signal: search=yes, ai-input=yes | Allow: / | Sitemap: ${SITE}sitemap.xml`, 'robots.txt rules');
    },
  },
  {
    name: 'Page: llms.txt follows the format, and every address in it is the site’s and opens a real screen',
    run: () => {
      const text = read('public/llms.txt');
      const lines = text.split('\n');
      assertEqual(lines[0], '# EarthQuiz', 'llms.txt starts with the name as its one main heading');
      assertEqual(lines.filter((line) => line.startsWith('# ')).length, 1, 'main headings');
      assert(lines[2].startsWith('> EarthQuiz is the daily geography quiz at https://earthquiz.org'), 'then one line saying what it is');
      const links = [...text.matchAll(/https?:\/\/[^\s)]+/g)].map((m) => m[0].replace(/[.,:;]+$/, ''));
      assert(links.length >= 10, `expected the screens' addresses, found ${links.length}`);
      for (const link of links) {
        assert(link === SITE.slice(0, -1) || link.startsWith(SITE), `${link} isn't on the site`);
        const hash = link.slice(SITE.length);
        // An address the router doesn't know opens Home: only Home's own addresses may do that. (The addresses with
        // no # are the public pages': pages.test.ts.)
        if (hash.startsWith('#') && hash !== '#/china') assert(parseHash(hash).name !== 'home', `${link} would open Home`);
      }
    },
  },
  {
    name: 'The Daily’s banner says how many questions a Daily has, the same in World and 中国: the word is held to the rule',
    run: () => {
      // 中国 has six kinds of question and a Daily of five (engine/daily.ts); the banner once said six for it (22 Dec 2026).
      const words: Record<number, string> = { 3: 'Three', 4: 'Four', 5: 'Five', 6: 'Six', 7: 'Seven' };
      const banner = read('src/screens/DailyBanner.tsx');
      assert(banner.includes(`export const DAILY_SAYS = '${words[DAILY_ROUNDS]} questions. One go.';`), `the banner should say ${words[DAILY_ROUNDS]} questions`);
      assert(!/questions\. One go\./.test(banner.replace(/export const DAILY_SAYS = '[^']*';/, '')), 'and say it in one place only');
    },
  },
  {
    name: 'Titles: every screen names the browser tab; Home (World), which the site opens on, keeps the site’s own title',
    run: () => {
      const titles: Record<string, string> = {
        '#/': 'Games: World · EarthQuiz',
        '#/china': 'Games: China · EarthQuiz',
        '#/home': SITE_TITLE,
        '#/home/china': 'Home: China · EarthQuiz',
        '#/classic/world': 'Free Practice: World · EarthQuiz',
        '#/daily/world': 'Daily: World · EarthQuiz',
        '#/pinpoint/china': 'Pinpoint: China · EarthQuiz',
        '#/choice/world/europe': 'Quick Pick: World · EarthQuiz',
        '#/bigger/world': 'Size Off: World · EarthQuiz',
        '#/silhouette/china': 'Silhouette: China · EarthQuiz',
        '#/characters': 'Characters: China · EarthQuiz',
        '#/review/world': 'Review: World · EarthQuiz',
        '#/learn/world': 'Learn: World · EarthQuiz',
        '#/learn/china/tables': 'Tables: China · EarthQuiz',
        '#/passport/world': 'Passport: World · EarthQuiz',
        '#/results/china/streak': 'Results: China · EarthQuiz',
        '#/settings/china': 'Settings · EarthQuiz',
        '#/about/china': 'About EarthQuiz · EarthQuiz',
        '#/beta': 'Data policy · EarthQuiz',
        '#/boards/world': `${boardWords().title} · EarthQuiz`,
        '#/league/world/K7QX2M': 'League · EarthQuiz',
        '#/join/K7QX2M': 'Invitation · EarthQuiz',
      };
      for (const [hash, title] of Object.entries(titles)) assertEqual(pageTitle(parseHash(hash)), title, hash);
      // A place's page says World or China until its name is known, then the name.
      assertEqual(pageTitle(parseHash('#/learn/world/FRA')), 'Learn: World · EarthQuiz', 'a place, before its name is known');
      assertEqual(pageTitle(parseHash('#/learn/world/FRA'), 'France'), 'Learn: France · EarthQuiz', 'a place');
      // A retired game's link opens Home, with Home's title.
      assertEqual(pageTitle(parseHash('#/hotcold/china')), 'Games: China · EarthQuiz', 'a retired link');
    },
  },
  {
    name: 'Titles: each game is called the same on its own screen as in the list its rounds are recorded by, which the reports site reads',
    run: () => {
      // A screen is named by its address. Quick Pick's is #/choice, and its rounds say `nameit`: the reports site once
      // went by the address, and found none of them.
      const screens: Record<GameMode, string> = {
        classic: '#/classic/world', daily: '#/daily/world', pinpoint: '#/pinpoint/world', review: '#/review/world', nameit: '#/choice/world',
        silhouette: '#/silhouette/world', bigger: '#/bigger/world', flight: '#/flight/world', characters: '#/characters',
      };
      for (const [mode, hash] of Object.entries(screens)) {
        const route = parseHash(hash);
        assert(route.name !== 'home', `${hash} should be a game’s own screen`);
        assertEqual(screenTitle(route), GAME_NAMES[mode as GameMode], mode);
      }
    },
  },
];
