// The public pages (src/pages), as the build makes them (search and AI visibility audit, 15 Dec 2026, Stage 2): what a
// search result shows, where every link goes, and that the words agree with the app and its data. Run by
// scripts/run-tests.ts. The places' own pages and the tables are in places.test.ts; how they all look and read in a
// browser is in e2e/pages.spec.ts.
import fs from 'node:fs';
import { parseHash, type Route } from '../../src/app/router.ts';
import { CHINA_ABBREVIATIONS } from '../../src/data/china-abbreviations.ts';
import { populationFloor, STAGES } from '../../src/engine/bigger.ts';
import { choiceRoundSize } from '../../src/engine/choice.ts';
import { ALL_REGIONS, OPEN_OCEAN, inRegion, inTier, regionOptions, regionsOf } from '../../src/engine/pinpoint.ts';
import { isPointInsideGeometry } from '../../src/lib/geo.ts';
import { formatNumber } from '../../src/lib/strings.ts';
import { inWords, nameOf } from '../../src/pages/data.ts';
import { IMPROVE_HEADING, IMPROVE_ID } from '../../src/pages/Improve.tsx';
import { ALSO } from '../../src/pages/notes.ts';
import type { GeoUnitRecord } from '../../src/types.ts';
import { PREVIEWED, attr, drawn, rowsUnder, unescape, wordsOf } from './drawn.ts';
import { TestCase, assert, assertEqual, realChina, realWorld } from './harness.ts';

const SITE = 'https://earthquiz.org/';
const read = (file: string): string => fs.readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');

/** A place's row in a quiz page's table. */
const rowOf = (unit: GeoUnitRecord): string =>
  [unit.nameLocal ? `${nameOf(unit)} ${unit.nameLocal}` : nameOf(unit), [unit.capitalPrimary, ...(ALSO[unit.id] ?? [])].join(' or '), formatNumber(unit.population.value), formatNumber(unit.areaKm2.value)].join(' | ');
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
      }
      for (const path of PREVIEWED) {
        assertEqual(attr(preview.get(`${path}.html`) ?? '', /<meta name="robots"[^>]*>/, 'content'), 'noindex', `${path}: a preview's page can't`);
      }
    },
  },
  {
    name: 'Public pages: every link goes to a public page, a place on it or on the same page, a real screen of the app, a text file of the site, or another site by https',
    run: async () => {
      const { files, pages } = await drawn();
      const addresses = new Set(pages.map(({ path }) => `/${path}`));
      const main = pages.filter(({ group }) => group).map(({ path }) => `/${path}`);
      /** A licence, say: a file in public/, which opens as it is. */
      const isTextFile = (link: string): boolean => link.endsWith('.txt') && fs.existsSync(new URL(`../../public${link}`, import.meta.url));
      /** A place on another public page (/how-to-play#capital-flight): the page has to have it. */
      const isPlaceOnPage = (link: string): boolean => {
        const [address, id] = link.split('#');
        return Boolean(id) && addresses.has(address) && (files.get(`${address.slice(1)}.html`) ?? '').includes(` id="${id}"`);
      };
      const linksOf = (path: string): string[] => [...(files.get(`${path}.html`) ?? '').matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map((m) => unescape(m[1]));
      for (const { path, group, within } of pages) {
        const html = files.get(`${path}.html`) ?? '';
        const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map((m) => m[1]));
        const links = linksOf(path);
        assert(links.length >= 5, `${path}: found ${links.length} links`);
        for (const link of links) {
          const ok = link.startsWith('#')
            ? ids.has(link.slice(1))
            : link.startsWith('/#/')
              ? parseHash(link.slice(1)).name !== 'home' // an address the router doesn't know opens Games
              : link === '/' || addresses.has(link) || isPlaceOnPage(link) || isTextFile(link) || (link.startsWith('https://') && !link.startsWith(SITE));
          assert(ok, `${path}: ${link} goes nowhere`);
        }
        // The main pages can be reached from every page, and a place or a table from the page it's within.
        for (const address of main) assert(links.includes(address), `${path}: no link to ${address}`);
        const above = within?.[within.length - 1].path;
        assert(group ? !above : above, `${path}: should be at the foot of every page, or within another`);
        if (above) assert(linksOf(above).includes(`/${path}`), `${above}: no link to ${path}`);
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

      // Populations: one year for almost every country, the exceptions named; China's all for the end of 2025.
      const years = new Map<string, string[]>();
      for (const unit of realWorld.units) {
        const year = unit.population.refDate.slice(0, 4);
        years.set(year, [...(years.get(year) ?? []), unit.name]);
      }
      const [[year], ...others] = [...years].sort((a, b) => b[1].length - a[1].length);
      assertEqual(others.length, 1, `years of the World populations besides ${year}`);
      says(`Population: World Bank , ${year} (${others[0][0]} for ${[...others[0][1]].sort().join(' and ')})`);
      assert(realChina.units.every((unit) => unit.population.refDate.startsWith('2025')), 'every China population is from 2025');
      says('Population: National Bureau of Statistics (NBS), China Statistical Yearbook 2026, rounded to the nearest 10,000; Hong Kong Census and Statistics Department; Macau Statistics and Census Service (DSEC); Ministry of the Interior, Taiwan. All are for the end of 2025');
    },
  },
  {
    name: 'Public pages: How to play has every game, under its own name, with its steps and a button that opens it',
    run: async () => {
      const { files } = await drawn();
      const html = files.get('how-to-play.html') ?? '';
      // (The last section is How to improve, which is not a game: it has a test of its own.)
      const sections = [...html.matchAll(/<section id="([^"]+)"[\s\S]*?<\/section>/g)].filter((m) => m[1] !== IMPROVE_ID).map((m) => m[0]);
      const games = sections.map((section) => parseHash(attr(section, /<a class="button primary"[^>]*>/, 'href').slice(1)).name);
      // As on the Games page (WM, 26 Dec 2026), Silhouette last; then Review, which is there only when places are due.
      const every: Array<Route['name']> = ['daily', 'classic', 'pinpoint', 'bigger', 'choice', 'flight', 'characters', 'silhouette', 'review'];
      assertEqual(games.join(), every.join(), 'the games, in order');
      for (const section of sections) {
        const name = /<h2[^>]*>([^<]+)<\/h2>/.exec(section)?.[1] ?? '';
        assert(wordsOf(`<body>${section}`).endsWith(`Play ${name.replace(/^The /, 'the ')}`), `${name}: ends with its Play button`);
        assert((section.match(/<li><h3>/g) ?? []).length >= 2, `${name}: its steps, one heading down from its name`);
        assert(html.includes(`>${name}</a>`), `${name}: a link to it at the top`);
        // (Not the Daily: its questions are the same for everyone, and stay.)
        assert(games[sections.indexOf(section)] === 'daily' || section.includes('If you leave during a round, the '), `${name}: what leaving means`);
      }
    },
  },
  {
    name: 'Public pages: How to play says Quick Pick’s clock is Normal’s and Hard’s, and that Capital Flight’s globe is hidden, with nothing on what it costs (WM, 28 Dec 2026)',
    run: async () => {
      const { files } = await drawn();
      const html = files.get('how-to-play.html') ?? '';
      // The windows in the app are drawn from the same steps (src/app/howToPlay.tsx).
      const said = (id: string): string => wordsOf(`<body>${new RegExp(`<section id="${id}"[\\s\\S]*?</section>`).exec(html)?.[0] ?? ''}`);
      assertEqual(
        said('name-it'),
        'Quick Pick Name countries on the map. Ten countries a round. One country is filled in on the map Pick its name from four choices Normal and Hard are against the clock 10 seconds a question. The clock starts when you press Play. If you leave during a round, the question you were on counts as a miss. Play Quick Pick',
        'Quick Pick, the whole World: WM’s words',
      );
      const flight = said('capital-flight');
      assert(flight.includes('Pick the one furthest away Distances are as the crow flies, over the globe. The globe is hidden until you ask for it If you leave'), 'Capital Flight: the new step, a heading alone, after the two there were');
      assert(flight.includes('A round is played at one difficulty: Easy, Normal or Hard. China has Easy and Normal.'), 'Capital Flight: its difficulties, on each map');
      // What a game scores is said with a result, never here: the globe's cost is in "How scoring works".
      for (const id of ['name-it', 'capital-flight']) assert(!/\bmarks?\b|scores?\b|costs?\b|−/i.test(said(id)), `${id}: nothing on scoring`);
      assert(!/\blevels?\b/i.test(wordsOf(html).replace(/XP level|level up/gi, '')), 'a game has a difficulty; a level is the player’s own');
    },
  },
  {
    name: 'Public pages: How to improve is on About and at the foot of How to play, in the same words, with no figures or marks, and leads into Learn',
    run: async () => {
      const { files } = await drawn();
      const html = files.get('how-to-play.html') ?? '';
      const all = [...html.matchAll(/<section id="([^"]+)"[\s\S]*?<\/section>/g)];
      assertEqual(all.at(-1)?.[1], IMPROVE_ID, 'the last section of How to play');
      const section = all.at(-1)![0];
      assertEqual(/<h2[^>]*>([^<]+)<\/h2>/.exec(section)?.[1], IMPROVE_HEADING, 'its heading');
      assert(html.includes(`<a href="#${IMPROVE_ID}">${IMPROVE_HEADING}</a>`), 'a link to it at the top, after the games’');
      assertEqual(attr(section, /<a class="button primary"[^>]*>/, 'href'), '/#/learn/world', 'its button opens Learn');
      const words = wordsOf(`<body>${section}`);
      assert(words.startsWith(`${IMPROVE_HEADING} How do I get better?`) && words.endsWith('Open Learn'), 'from its first question to its button');
      const text = words.slice(IMPROVE_HEADING.length, -'Open Learn'.length).trim();
      assertEqual((section.match(/<h3>/g) ?? []).length, 6, 'its questions');
      // About has the same words, between two of its own headings: the app's About shows them too (screens/About.tsx).
      const about = wordsOf(files.get('about.html') ?? '');
      assert(about.includes(`${IMPROVE_HEADING} ${text} Where the facts come from`), 'About has the same words, before where the facts come from');
      // WM, 26 Dec 2026: the more you struggle, the more often; no days, no marks. What a game scores is said with a result.
      assert(text.includes('The more you struggle with a place, the more often it appears in Review.'), 'how often a place comes back');
      assert(!/\d|\bmarks?\b|medal|gold|points|score/i.test(text), 'no figures and nothing about scoring');
    },
  },
  {
    name: 'Public pages: the site map lists Home and each page once; the home page’s own words and llms.txt link to all but the places’',
    run: async () => {
      const { files, pages } = await drawn();
      const listed = [...(files.get('sitemap.xml') ?? '').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      assertEqual(listed.join(' '), [SITE, ...pages.map(({ path }) => `${SITE}${path}`)].join(' '), 'sitemap.xml');
      assertEqual([...files.keys()].join(), [...pages.map(({ path }) => `${path}.html`), 'sitemap.xml'].join(), 'the files made');
      assert(!fs.existsSync(new URL('../../public/sitemap.xml', import.meta.url)), 'the site map is made by the build, not kept in public/');
      const paths = lines(pages.map(({ path }) => path).filter((path) => !path.includes('/') || /\/(capitals|population|area)$/.test(path)));
      const home = [...read('index.html').matchAll(/<a href="\/([^"]*)">/g)].map((m) => m[1]);
      assertEqual(lines(home), paths, 'the pages index.html links to');
      const llms = read('public/llms.txt');
      assertEqual(lines([...llms.matchAll(/\]\(https:\/\/earthquiz\.org\/([^)#]+)\)/g)].map((m) => m[1])), paths, 'the pages llms.txt links to');
      const named = [...llms.matchAll(/https:\/\/earthquiz\.org\/((?:world|china)\/[a-z-]+)(?= and|\.)/g)].map((m) => m[1]);
      assertEqual(named.join(), 'world/france,china/guangdong', 'the places’ pages llms.txt gives as examples');
      for (const path of named) assert(files.has(`${path}.html`), `llms.txt: there is no ${path}`);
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
        // Pinpoint's difficulties by their names, with what each asks there (WM's sentence of 28 Dec 2026).
        const first = `Choose Easy (${inWords(easy.count)} countries${easy.count < 5 ? `, so a round is ${inWords(easy.count)}` : ''})`;
        const places = WORLD.filter((unit) => inRegion(unit, 'world', id));
        const joined = places.filter((unit) => inTier(unit, 'world', 'borderless')).length;
        // Oceania has only one, Papua New Guinea: too few for a round.
        says(id === 'oceania' ? `${first} or Normal (${places.length}).` : `${first}, Normal (${places.length}) or Hard (${joined}, each joined to another, with no borders).`);
        assert(!/Well-known|All but the smallest|Borders hidden/.test(words), `${label}: no difficulty under an old name`);
        says(`a round is ${inWords(choiceRoundSize('world', WORLD, id))} questions.`);
        for (const game of [`/#/choice/world/${id}`, `/#/pinpoint/world/easy/${id}`]) assert(html.includes(`href="${game}"`), `${label}: a button to ${game}`);
      }
      // The whole World: Pinpoint's three, as WM wrote them, and Quick Pick's, of which only two are against the clock.
      const world = wordsOf(files.get('world.html') ?? '');
      assert(world.includes('Choose Easy (125 countries), Normal (212) or Hard (159, each joined to another, with no borders).'), 'World: Pinpoint’s difficulties');
      assert(
        world.includes('A round is 10 questions. Choose Easy (125 countries, untimed), Normal (125 countries, 10 seconds each) or Hard (175 countries, 10 seconds each).'),
        'World: Quick Pick’s difficulties',
      );
      assert(!/Well-known|All but the smallest|Borders hidden/.test(world), 'World: no difficulty under an old name');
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

      // A capital's second right answers are in the tables, each with the line that says so.
      for (const { id, label } of REGIONS) {
        const second = WORLD.some((unit) => inRegion(unit, 'world', id) && ALSO[unit.id]);
        assertEqual(words(id).includes('Where more than one capital is given, EarthQuiz accepts any of them.'), second, `${label}: says what a second capital is`);
      }
      assert(words('asia').includes('The status of Jerusalem is contested.'), 'Asia says the status of Jerusalem is contested');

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
      assert(STAGES[0].area.min > STAGES[4].area.min && populationFloor(named('France'), named('Ukraine')) >= 1.15, 'pairs get closer; populations too close to call are never asked');

      const llms = read('public/llms.txt');
      const says = (text: string): void => assert(llms.includes(text), `llms.txt should say "${text}"`);
      says(`(${SITE}world): ${WORLD.length} countries and territories,`);
      says(`(${SITE}china): ${realChina.units.length} places,`);
      says(`(${SITE}world/capitals): ${WORLD.length} countries and territories,`);
      says(`(${SITE}china/population): ${realChina.units.length} places,`);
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
