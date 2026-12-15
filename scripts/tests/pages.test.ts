// The public pages (src/pages), as the build makes them (search and AI visibility audit, 15 Dec 2026, Stage 2): what a
// search result shows, where every link goes, and that the words agree with the app and its data. Run by
// scripts/run-tests.ts. How they look and read in a browser is in e2e/pages.spec.ts.
import fs from 'node:fs';
import { parseHash, type Route } from '../../src/app/router.ts';
import { buildPages } from '../pages.ts';
import { stageMetaTags } from '../stage.ts';
import { TestCase, assert, assertEqual, realChina, realWorld } from './harness.ts';

const SITE = 'https://earthquiz.org/';
const read = (file: string): string => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

const unescape = (text: string): string =>
  text.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
/** The words of a page, as read: no head, tags or comments, single spaces. */
const wordsOf = (html: string): string =>
  unescape(html.slice(html.indexOf('<body>')).replace(/<!--[\s\S]*?-->/g, '').replace(/<\/?(?:strong|span|small|em)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
/** The one tag that matches, and one of its attributes. */
const attr = (html: string, tag: RegExp, name: string): string => {
  const [found, ...more] = html.match(new RegExp(tag, 'g')) ?? [];
  assert(found && !more.length, `there should be one tag like ${tag}`);
  return unescape(new RegExp(`\\b${name}="([^"]*)"`).exec(found)?.[1] ?? '');
};

/** Built once for the whole suite: the live site's, and a pull request's preview. */
let built: ReturnType<typeof build> | undefined;
const build = async () => {
  const asset = (url: string): string => `/assets/${url.split('/').pop()}`;
  const live = await buildPages({ asset, tags: [] });
  const preview = await buildPages({ asset, tags: stageMetaTags('preview', '0123456789abcdef') });
  return { ...live, preview: preview.files };
};
const pages = () => (built ??= build());

export const pagesTests: TestCase[] = [
  {
    name: 'Public pages: each has its own title, description and address, the same in the link preview and the structured data',
    run: async () => {
      const { files, render } = await pages();
      const seen = new Set<string>();
      for (const page of render.PAGES) {
        const html = files.get(`${page.path}.html`) ?? '';
        const url = `${SITE}${page.path}`;
        assert(html.startsWith('<!doctype html>\n<html lang="en">'), `${page.path}: a whole page, in English`);
        assertEqual(unescape(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? ''), page.title, `${page.path}: title`);
        assert(page.title.includes('EarthQuiz') && page.title.length <= 60, `${page.path}: the title names EarthQuiz and fits a search result (60 characters), not ${page.title.length}`);
        assertEqual(attr(html, /<meta name="description"[^>]*>/, 'content'), page.description, `${page.path}: description`);
        assert(page.description.length >= 100 && page.description.length <= 160, `${page.path}: the description should be 100 to 160 characters, not ${page.description.length}`);
        assertEqual(attr(html, /<link rel="canonical"[^>]*>/, 'href'), url, `${page.path}: canonical`);
        assertEqual(attr(html, /<meta property="og:url"[^>]*>/, 'content'), url, `${page.path}: og:url`);
        assertEqual(attr(html, /<meta property="og:title"[^>]*>/, 'content'), page.title, `${page.path}: og:title`);
        assertEqual(attr(html, /<meta property="og:description"[^>]*>/, 'content'), page.description, `${page.path}: og:description`);
        const [site, data] = (JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}') as { '@graph': Array<Record<string, unknown>> })['@graph'];
        assertEqual(`${site.name} ${site.url}`, `EarthQuiz ${SITE}`, `${page.path}: the structured data names the site`);
        assertEqual(`${data['@type']} ${data.url} ${data.name} ${data.description}`, `${page.type} ${url} ${page.title} ${page.description}`, `${page.path}: structured data`);
        assertEqual((html.match(/<h1\b/g) ?? []).length, 1, `${page.path}: main headings`);
        for (const line of [page.path, page.title, page.description]) {
          assert(!seen.has(line), `two pages share "${line}"`);
          seen.add(line);
        }
      }
    },
  },
  {
    name: 'Public pages: they run no scripts, and say noindex on staging and previews only',
    run: async () => {
      const { files, preview, render } = await pages();
      for (const { path } of render.PAGES) {
        const html = files.get(`${path}.html`) ?? '';
        assertEqual((html.match(/<script\b/g) ?? []).length, 1, `${path}: the structured data is the only script tag`);
        assert(!/\son[a-z]+="/.test(html), `${path}: no script in an attribute`);
        assert(!/noindex|geofusion-commit/.test(html), `${path}: the live page can be listed`);
        assertEqual(attr(preview.get(`${path}.html`) ?? '', /<meta name="robots"[^>]*>/, 'content'), 'noindex', `${path}: a preview's page can't`);
      }
    },
  },
  {
    name: 'Public pages: every link goes to a public page, a place on the same page, a real screen of the app, or another site by https',
    run: async () => {
      const { files, render } = await pages();
      const addresses = new Set(render.PAGES.map(({ path }) => `/${path}`));
      for (const { path } of render.PAGES) {
        const html = files.get(`${path}.html`) ?? '';
        const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
        const links = [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => unescape(m[1]));
        assert(links.length >= 5, `${path}: found ${links.length} links`);
        for (const link of links) {
          const ok = link.startsWith('#')
            ? ids.has(link.slice(1))
            : link.startsWith('/#/')
              ? parseHash(link.slice(1)).name !== 'home' // an address the router doesn't know opens Home
              : link === '/' || addresses.has(link) || (link.startsWith('https://') && !link.startsWith(SITE));
          assert(ok, `${path}: ${link} goes nowhere`);
        }
        // Every page can be reached from every other.
        for (const address of addresses) assert(links.includes(address), `${path}: no link to ${address}`);
      }
    },
  },
  {
    name: 'Public pages: About opens with the home page’s own words, and its figures are the data’s',
    run: async () => {
      const { files } = await pages();
      const about = wordsOf(files.get('about.html') ?? '');
      const says = (text: string): void => assert(about.includes(text), `About should say "${text}"`);
      const home = /<h1>EarthQuiz<\/h1>\s*<p>([\s\S]*?)<\/p>/.exec(read('index.html'))?.[1].replace(/\s+/g, ' ').trim() ?? '';
      assert(home.startsWith('EarthQuiz is the daily geography quiz at earthquiz.org.'), 'the home page’s first paragraph');
      says(home);
      says(`World covers ${realWorld.units.length} countries and territories, and China ${realChina.units.length} places.`);

      // Populations: one year for almost every country, the exceptions named; China's all from the 2020 census's year.
      const years = new Map<string, string[]>();
      for (const unit of realWorld.units) {
        const year = unit.population.refDate.slice(0, 4);
        years.set(year, [...(years.get(year) ?? []), unit.name]);
      }
      const [[year], ...others] = [...years].sort((a, b) => b[1].length - a[1].length);
      assertEqual(others.length, 1, `years of the World populations besides ${year}`);
      says(`Population: World Bank , ${year} (${others[0][0]} for ${[...others[0][1]].sort().join(' and ')})`);
      assert(realChina.units.every((unit) => unit.population.refDate.startsWith('2020')), 'every China population is from 2020');
      says('Population: the 2020 census, and official 2020 figures for Hong Kong, Macau and Taiwan');
    },
  },
  {
    name: 'Public pages: How to play has every game, under its own name, with its steps and a button that opens it',
    run: async () => {
      const { files } = await pages();
      const html = files.get('how-to-play.html') ?? '';
      const sections = [...html.matchAll(/<section id="([^"]+)"[\s\S]*?<\/section>/g)].map((m) => m[0]);
      const games = sections.map((section) => parseHash(attr(section, /<a class="button primary"[^>]*>/, 'href').slice(1)).name);
      const every: Array<Route['name']> = ['daily', 'classic', 'pinpoint', 'choice', 'bigger', 'silhouette', 'characters', 'review'];
      assertEqual(games.join(), every.join(), 'the games, in order');
      for (const section of sections) {
        const name = /<h2[^>]*>([^<]+)<\/h2>/.exec(section)?.[1] ?? '';
        assert(wordsOf(`<body>${section}`).endsWith(`Play ${name.replace(/^The /, 'the ')}`), `${name}: ends with its Play button`);
        assert((section.match(/<li><h3>/g) ?? []).length >= 2, `${name}: its steps, one heading down from its name`);
        assert(html.includes(`>${name}</a>`), `${name}: a link to it at the top`);
      }
    },
  },
  {
    name: 'Public pages: the site map lists Home and each page once; the home page’s own words and llms.txt link to each',
    run: async () => {
      const { files, render } = await pages();
      const listed = [...(files.get('sitemap.xml') ?? '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      assertEqual(listed.join(' '), [SITE, ...render.PAGES.map(({ path }) => `${SITE}${path}`)].join(' '), 'sitemap.xml');
      assertEqual([...files.keys()].join(), [...render.PAGES.map(({ path }) => `${path}.html`), 'sitemap.xml'].join(), 'the files made');
      assert(!fs.existsSync(new URL('../../public/sitemap.xml', import.meta.url)), 'the site map is made by the build, not kept in public/');
      const paths = render.PAGES.map(({ path }) => path).join();
      const home = [...read('index.html').matchAll(/<a href="\/([^"]*)">/g)].map((m) => m[1]);
      assertEqual(home.join(), paths, 'the pages index.html links to');
      const llms = [...read('public/llms.txt').matchAll(/\]\(https:\/\/earthquiz\.org\/([^)#]+)\)/g)].map((m) => m[1]);
      assertEqual(llms.join(), paths, 'the pages llms.txt links to');
    },
  },
];
