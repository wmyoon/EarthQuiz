// The public pages (src/pages), as the build makes them (search and AI visibility audit, 15 Dec 2026, Stage 2): what a
// search result shows, where every link goes, and that the words agree with the app and its data. Run by
// scripts/run-tests.ts. How they look and read in a browser is in e2e/pages.spec.ts.
import fs from 'node:fs';
import { parseHash, type Route } from '../../src/app/router.ts';
import { CHINA_ABBREVIATIONS } from '../../src/data/china-abbreviations.ts';
import { MIN_RATIO } from '../../src/engine/bigger.ts';
import { choiceRoundSize } from '../../src/engine/choice.ts';
import { ALL_REGIONS, OPEN_OCEAN, inRegion, regionOptions, regionsOf } from '../../src/engine/pinpoint.ts';
import { evaluateTextQuestion } from '../../src/engine/questions.ts';
import { isPointInsideGeometry } from '../../src/lib/geo.ts';
import { formatNumber } from '../../src/lib/strings.ts';
import { inWords, nameOf } from '../../src/pages/data.ts';
import type { GeoUnitRecord } from '../../src/types.ts';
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

/** The rows of the table under a heading, each as its cells' words. */
const rowsUnder = (html: string, id: string): string[][] => {
  const table = /<tbody>([\s\S]*?)<\/tbody>/.exec(html.slice(html.indexOf(`id="${id}"`)))?.[1] ?? '';
  return [...table.matchAll(/<tr>([\s\S]*?)<\/tr>/g)].map(([, row]) =>
    [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/g)].map(([, cell]) => unescape(cell.replace(/<span class="page-local"/g, ' $&').replace(/<[^>]+>/g, '')).trim()),
  );
};
/** A place's row in a quiz page's table. */
const rowOf = (unit: GeoUnitRecord): string =>
  [unit.nameLocal ? `${nameOf(unit)} ${unit.nameLocal}` : nameOf(unit), unit.capitalPrimary, formatNumber(unit.population.value), formatNumber(unit.areaKm2.value)].join(' | ');
const lines = (all: string[]): string => [...all].sort().join('\n');

const WORLD = realWorld.units;
/** The World's regions, as the games offer them. */
const REGIONS = regionOptions('world', WORLD, 'hard').filter(({ id }) => id !== ALL_REGIONS);
/** Places in the World's games that aren't countries, or that not everyone counts as one. */
const TERRITORIES = 'ABW ASM BMU CUW CYM FRO GRL GUM IMN MAF MNP NCL PRI PYF SXM TCA VGB VIR XKX'.split(' ');
/** "52 countries", "46 countries and territories": what a region's games ask about. */
const howMany = (region: string): string => {
  const places = WORLD.filter((unit) => inRegion(unit, 'world', region));
  return `${places.length} countries${places.some((unit) => TERRITORIES.includes(unit.id)) ? ' and territories' : ''}`;
};

/** Built once for the whole suite: the live site's, and a pull request's preview. */
let built: ReturnType<typeof build> | undefined;
const build = async () => {
  const asset = (url: string): string => `/assets/${url.split('/').pop()}`;
  const live = await buildPages({ asset, tags: [] });
  const preview = await buildPages({ asset, tags: stageMetaTags('preview', '0123456789abcdef') });
  return { ...live, preview: preview.files };
};
const drawn = () => (built ??= build());

export const pagesTests: TestCase[] = [
  {
    name: 'Public pages: each has its own title, description and address, the same in the link preview and the structured data',
    run: async () => {
      const { files, pages } = await drawn();
      const seen = new Set<string>();
      for (const page of pages) {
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
      const { files, preview, pages } = await drawn();
      for (const { path } of pages) {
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
      const { files, pages } = await drawn();
      const addresses = new Set(pages.map(({ path }) => `/${path}`));
      for (const { path } of pages) {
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
      const { files } = await drawn();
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
      const { files } = await drawn();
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
      const { files, pages } = await drawn();
      const listed = [...(files.get('sitemap.xml') ?? '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      assertEqual(listed.join(' '), [SITE, ...pages.map(({ path }) => `${SITE}${path}`)].join(' '), 'sitemap.xml');
      assertEqual([...files.keys()].join(), [...pages.map(({ path }) => `${path}.html`), 'sitemap.xml'].join(), 'the files made');
      assert(!fs.existsSync(new URL('../../public/sitemap.xml', import.meta.url)), 'the site map is made by the build, not kept in public/');
      const paths = pages.map(({ path }) => path).join();
      const home = [...read('index.html').matchAll(/<a href="\/([^"]*)">/g)].map((m) => m[1]);
      assertEqual(home.join(), paths, 'the pages index.html links to');
      const llms = [...read('public/llms.txt').matchAll(/\]\(https:\/\/earthquiz\.org\/([^)#]+)\)/g)].map((m) => m[1]);
      assertEqual(llms.join(), paths, 'the pages llms.txt links to');
    },
  },
  {
    name: 'Public pages: each region has a page, with the places its games ask about and the data’s capitals and figures',
    run: async () => {
      const { files } = await drawn();
      for (const { id, label } of REGIONS) {
        const html = files.get(`${id}.html`) ?? '';
        const words = wordsOf(html);
        const says = (text: string): void => assert(words.includes(text), `${label} should say "${text}"`);
        assertEqual(lines(rowsUnder(html, 'places').map((row) => row.join(' | '))), lines(WORLD.filter((unit) => inRegion(unit, 'world', id)).map(rowOf)), `${label}: its table`);
        says(`EarthQuiz asks about ${howMany(id)} in ${label}.`);

        // Its buttons open that region's games, at a level that has enough places to play.
        const easy = regionOptions('world', WORLD, 'easy').find((region) => region.id === id);
        assert(easy?.playable, `${label}: Easy can be played`);
        says(`Easy asks about ${inWords(easy.count)} well-known countries`);
        says(`a round is ${inWords(choiceRoundSize('world', WORLD, id))} questions.`);
        for (const game of [`/#/choice/world/${id}`, `/#/pinpoint/world/easy/${id}`]) assert(html.includes(`href="${game}"`), `${label}: a button to ${game}`);
      }
      assertEqual(lines(rowsUnder(files.get('china.html') ?? '', 'places').map((row) => row.join(' | '))), lines(realChina.units.map(rowOf)), 'China: its table');
    },
  },
  {
    name: 'Public pages: what the quiz pages and llms.txt say by hand is true of the data',
    run: async () => {
      const { files } = await drawn();
      const words = (path: string): string => wordsOf(files.get(`${path}.html`) ?? '');
      const named = (name: string): GeoUnitRecord => {
        const unit = WORLD.find((place) => nameOf(place) === name);
        assert(unit, `"${name}" is a place in the data`);
        return unit;
      };

      // A capital's second right answers: the quiz takes each of them.
      const also = REGIONS.flatMap(({ id }) => /it also accepts ([^.]*)\./.exec(words(id))?.[1].replace(/, as the status of Jerusalem is contested/, '').split(/, (?:and )?/) ?? []);
      assertEqual(also.length, 10, 'countries with a second right answer');
      for (const phrase of also) {
        const [capitals, country] = phrase.replace(/ for the /, ' for ').replace(/^and /, '').split(' for ');
        for (const capital of capitals.split(' or ')) {
          assert(evaluateTextQuestion('capital', named(country), capital, false, WORLD)?.isCorrect, `the quiz takes ${capital} for ${country}`);
          assert(capital !== named(country).capitalPrimary, `${country}: ${capital} is a second answer, not the one in the table`);
        }
      }

      // What's outside the regions, in two of them, or part of another country.
      const which = (units: GeoUnitRecord[]): string => units.map(nameOf).sort().join(', ');
      assertEqual(which(WORLD.filter((unit) => regionsOf(unit, 'world').join() === OPEN_OCEAN)), 'Maldives, Mauritius, Seychelles', 'in no region');
      assertEqual(which(WORLD.filter((unit) => regionsOf(unit, 'world').length > 1)), 'Russia', 'in two regions');
      const france = named('France');
      assert(isPointInsideGeometry({ lat: 4, lng: -53 }, france.geometry), 'French Guiana is part of France’s shape');
      assert(france.areaKm2.value > named('Ukraine').areaKm2.value, 'France’s area counts its overseas regions');

      // Which is bigger?
      const pairs = [...words('which-is-bigger').matchAll(/(\w+) (is larger|has more people) than (\w+)\./g)];
      assertEqual(pairs.length, 6, 'the pairs on Which is bigger?');
      for (const [line, more, how, less] of pairs) {
        const of = how === 'is larger' ? 'areaKm2' : 'population';
        assert(named(more)[of].value > named(less)[of].value, line);
      }
      assert(MIN_RATIO >= 1.2, 'one is always at least a fifth bigger');

      const llms = read('public/llms.txt');
      const says = (text: string): void => assert(llms.includes(text), `llms.txt should say "${text}"`);
      says(`(${SITE}world): ${WORLD.length} countries and territories,`);
      says(`(${SITE}china): ${realChina.units.length} places,`);
      for (const { id } of REGIONS) says(`(${SITE}${id}): ${howMany(id)},`);
    },
  },
  {
    name: 'Public pages: every one-character short name is listed with how to say it, and the outlines don’t give themselves away',
    run: async () => {
      const { files } = await drawn();
      const rows = rowsUnder(files.get('china-characters.html') ?? '', 'names');
      const names = realChina.units.flatMap((unit) => CHINA_ABBREVIATIONS[unit.id].names.map(({ char, pinyin }) => `${char} ${pinyin} | ${nameOf(unit)} ${unit.nameLocal}`));
      assertEqual(lines(rows.map(([name, place]) => `${name} | ${place}`)), lines(names), 'the short names');

      const outlines = files.get('country-outlines.html') ?? '';
      const [question, answers] = [outlines.slice(outlines.indexOf('<main>'), outlines.indexOf('<details>')), /<details>([\s\S]*?)<\/details>/.exec(outlines)?.[1] ?? ''];
      const shown = [...answers.matchAll(/<li>([^<]+)<\/li>/g)].map((m) => m[1]);
      assertEqual((question.match(/<svg\b/g) ?? []).length, shown.length, 'an answer for each outline');
      for (const name of shown) assert(!question.includes(name), `${name} is named beside its outline`);
    },
  },
];
