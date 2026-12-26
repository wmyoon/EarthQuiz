// The places' own pages and the tables of them all (src/pages/Places.tsx, Tables.tsx; search and AI visibility audit,
// 15 Dec 2026, Stage 2): that each place has its page, with the data's facts and neighbours, and that what is written by
// hand is true of the data and of what the quiz accepts. What every public page must do is in pages.test.ts.
import { inRegion } from '../../src/engine/pinpoint.ts';
import { evaluateTextQuestion } from '../../src/engine/questions.ts';
import { formatNumber } from '../../src/lib/strings.ts';
import { inText, listed, nameOf, pathOf } from '../../src/pages/data.ts';
import { ALSO, BESIDE, CAPITALS, PARTS_OF_CHINA, WHERE } from '../../src/pages/notes.ts';
import type { FactsFile } from '../../src/data/facts.ts';
import type { OutlineFile } from '../../src/data/outlines.ts';
import type { GeoScope, GeoUnitRecord } from '../../src/types.ts';
import { drawn, rowsUnder, unescape, wordsOf } from './drawn.ts';
import { TestCase, assert, assertEqual, readData, realChina, realWorld } from './harness.ts';

/** Every place's address, A to Z. Addresses are for good: people and search engines keep them. */
const WORLD = `
  afghanistan albania algeria american-samoa andorra angola antigua-and-barbuda argentina armenia aruba australia
  austria azerbaijan bahamas bahrain bangladesh barbados belarus belgium belize benin bermuda bhutan bolivia
  bosnia-and-herzegovina botswana brazil british-virgin-islands brunei bulgaria burkina-faso burundi cambodia
  cameroon canada cape-verde cayman-islands central-african-republic chad chile china colombia comoros costa-rica
  croatia cuba curacao cyprus czech-republic denmark djibouti dominica dominican-republic dr-congo east-timor
  ecuador egypt el-salvador equatorial-guinea eritrea estonia eswatini ethiopia faroe-islands fiji finland france
  french-polynesia gabon gambia georgia germany ghana greece greenland grenada guam guatemala guinea guinea-bissau
  guyana haiti honduras hungary iceland india indonesia iran iraq ireland isle-of-man israel italy ivory-coast
  jamaica japan jordan kazakhstan kenya kiribati kosovo kuwait kyrgyzstan laos latvia lebanon lesotho liberia libya
  liechtenstein lithuania luxembourg madagascar malawi malaysia maldives mali malta marshall-islands mauritania
  mauritius mexico micronesia moldova monaco mongolia montenegro morocco mozambique myanmar namibia nauru nepal
  netherlands new-caledonia new-zealand nicaragua niger nigeria north-korea north-macedonia northern-mariana-islands
  norway oman pakistan palau panama papua-new-guinea paraguay peru philippines poland portugal puerto-rico qatar
  republic-of-the-congo romania russia rwanda saint-kitts-and-nevis saint-lucia saint-martin
  saint-vincent-and-the-grenadines samoa san-marino sao-tome-and-principe saudi-arabia senegal serbia seychelles
  sierra-leone singapore sint-maarten slovakia slovenia solomon-islands somalia south-africa south-korea south-sudan
  spain sri-lanka sudan suriname sweden switzerland syria tajikistan tanzania thailand togo tonga
  trinidad-and-tobago tunisia turkey turkmenistan turks-and-caicos-islands tuvalu uganda ukraine
  united-arab-emirates united-kingdom united-states united-states-virgin-islands uruguay uzbekistan vanuatu
  venezuela vietnam yemen zambia zimbabwe
`;
const CHINA = `
  anhui beijing chongqing fujian gansu guangdong guangxi guizhou hainan hebei heilongjiang henan hong-kong hubei
  hunan inner-mongolia jiangsu jiangxi jilin liaoning macau ningxia qinghai shaanxi shandong shanghai shanxi sichuan
  tianjin tibet xinjiang yunnan zhejiang
`;
const words = (text: string): string[] => text.trim().split(/\s+/);

const UNITS: Record<GeoScope, GeoUnitRecord[]> = { world: realWorld.units, china: realChina.units };
const FACTS = new Map((['world', 'china'] as const).flatMap((scope) => (readData(`${scope}-facts.json`) as unknown as FactsFile).units.map((place) => [place.id, place])));
const PLACES = (['world', 'china'] as const).flatMap((scope) => UNITS[scope].map((unit) => ({ scope, unit, path: pathOf(unit) })));
const named = (id: string): GeoUnitRecord => {
  const place = PLACES.find(({ unit }) => unit.id === id);
  assert(place, `${id} is a place in the data`);
  return place.unit;
};
/** "1st", "22nd", "113th": worked out here, apart from the pages' own. */
const nth = (n: number): string => `${n}${/1\d$/.test(String(n)) ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] ?? 'th'}`;
const place = (unit: GeoUnitRecord, units: GeoUnitRecord[], of: 'population' | 'areaKm2'): string =>
  nth([...units].sort((a, b) => b[of].value - a[of].value).findIndex((other) => other[of].value === unit[of].value) + 1);
/** The places linked to under "What borders …?" or "What's near …?", as their addresses. */
const beside = (html: string): string[] => {
  const [section] = html.slice(html.search(/<h2>What(?: borders|’s near) /)).split('</ul>');
  return [...section.matchAll(/<a href="\/([^"]+)">/g)].map((m) => m[1]);
};

/** A page's words, and its file. */
const opened = async (path: string): Promise<{ html: string; text: string; says: (words: string) => void }> => {
  const html = (await drawn()).files.get(`${path}.html`);
  assert(html, `there is a page at /${path}`);
  const text = wordsOf(html);
  return { html, text, says: (said) => assert(text.includes(said), `/${path} should say "${said}"`) };
};

export const placesTests: TestCase[] = [
  {
    name: 'Place pages: each place the games ask about has one, at the address it has always had, except Taiwan',
    run: async () => {
      const { pages } = await drawn();
      const all = [...words(WORLD).map((name) => `world/${name}`), ...words(CHINA).map((name) => `china/${name}`)];
      const drawnPlaces = pages.map(({ path }) => path).filter((path) => path.includes('/') && !/\/(capitals|population|area)$/.test(path));
      assertEqual(drawnPlaces.join('\n'), all.join('\n'), 'if a name has changed, send its old address to the new one in public/_redirects, then change it here');
      assertEqual(PLACES.filter(({ path }) => !path).map(({ unit }) => unit.id).join(), 'CN-TW', 'places with no page');
    },
  },
  {
    name: 'Place pages: each gives the data’s capital and figures, where they rank, and the levels that ask about it',
    run: async () => {
      for (const { scope, unit, path } of PLACES) {
        if (!path) continue;
        const { text, says } = await opened(path);
        const units = UNITS[scope];
        const all = `the ${units.length} places in EarthQuiz${scope === 'china' ? '’s China games' : ''}`;
        says(`People: ${formatNumber(unit.population.value)} in ${unit.population.refDate.slice(0, 4)} ( ${place(unit, units, 'population')} of ${all} )`);
        says(`Area: ${formatNumber(unit.areaKm2.value)} km² ( ${place(unit, units, 'areaKm2')} of the ${units.length} )`);
        const own = unit.capitalPrimary === nameOf(unit);
        if (scope === 'world' || !own) says(`Capital${ALSO[unit.id] ? ' in the quiz' : ''}: ${listed([unit.capitalPrimary, ...(ALSO[unit.id] ?? [])], 'or')}`);
        if (CAPITALS[unit.id]) says(CAPITALS[unit.id]);
        else if (!own) says(`apital is ${unit.capitalPrimary}`);
        const bad = /undefined|NaN|null|\.\.|\( ?\)/.exec(text);
        assert(!bad, `/${path}: "${text.slice(Math.max(0, (bad?.index ?? 0) - 40), (bad?.index ?? 0) + 40)}"`);
      }
      (await opened('world/united-states')).says('Its capital is Washington D.C. Open the map');
      (await opened('world/monaco')).says('In Pinpoint: asked when you choose All or Borders hidden');
      (await opened('world/mauritius')).says('In Pinpoint: asked when you choose All but the smallest or All and play the whole world');
      (await opened('world/cuba')).says('In Pinpoint: asked when you choose Well-known, All but the smallest or All');
      (await opened('world/singapore')).says('In Pinpoint: asked when you choose All or Borders hidden');
      (await opened('world/france')).says('In Pinpoint: asked at every level');
      (await opened('world/lesotho')).says('Landlocked: South Africa surrounds it');
      (await opened('china/guangdong')).says('Guangdong (广东省) is a province in the south of China. Its capital is Guangzhou (广州).');
    },
  },
  {
    // An atoll's islets are smaller than a pixel: before, the Maldives' page had one speck.
    name: 'Place pages: the outline has every island of the place, however small, and Cyprus’s the part that counts over the whole',
    run: async () => {
      const outlines = readData('outlines.json') as unknown as Record<string, OutlineFile>;
      for (const { scope, unit, path } of PLACES) {
        if (scope !== 'world' || !path) continue;
        const svg = /<svg class="page-outline"[\s\S]*?<\/svg>/.exec((await opened(path)).html)?.[0] ?? '';
        const rings = [...svg.matchAll(/ d="([^"]*)"/g)].map(([, d]) => d.split('M').length - 1);
        const { polygons, counted } = outlines[unit.id];
        assertEqual(rings.join(), [polygons, counted].flatMap((shape) => (shape ? [shape.flat().length] : [])).join(), `/${path}: its islands`);
      }
    },
  },
  {
    name: 'Place pages: the neighbours are the data’s, each a link that the other page gives back; an island has its nearest places',
    run: async () => {
      const pathFor = new Map(PLACES.map(({ unit, path }) => [unit.id, path]));
      const near = new Map<string, string[]>();
      for (const { unit, path } of PLACES) {
        if (!path) continue;
        const { html, says } = await opened(path);
        const links = beside(html);
        const { neighbours } = FACTS.get(unit.id)!;
        const land = neighbours.filter((other) => other.kind === 'land' && pathFor.has(other.id)).map((other) => pathFor.get(other.id)!);
        if (land.length) {
          says(`What borders ${inText(unit)}?`);
          assertEqual([...links].sort().join(), land.sort().join(), `/${path}: its neighbours`);
          for (const other of land) assert(beside((await opened(other)).html).includes(path), `/${other} doesn't give /${path} back`);
        } else {
          says(`What’s near ${inText(unit)}?`);
          assert(links.length >= 3 && links.length <= 5 && !links.includes(path), `/${path}: near it are ${links.join(', ')}`);
          near.set(path, links.map((link) => link.split('/')[1]));
        }
        for (const { via, kind } of neighbours) if (kind !== 'land') says(`The ${via} links it to`);
      }
      const isNear = (path: string, names: string): void => assertEqual(near.get(path)?.join(' '), names, `what's near ${path}`);
      isNear('world/kiribati', 'marshall-islands nauru tuvalu');
      isNear('world/singapore', 'indonesia malaysia thailand');
      isNear('world/new-zealand', 'australia new-caledonia tonga vanuatu');
      isNear('china/hainan', 'guangdong guangxi macau');
    },
  },
  {
    name: 'Place pages: what’s written by hand is about real places, and agrees with the data and the quiz',
    run: async () => {
      for (const id of [...Object.keys(WHERE), ...Object.keys(CAPITALS), ...Object.keys(BESIDE), ...Object.keys(ALSO)]) named(id);
      // Second capitals: the quiz takes each, and the page names them all in a sentence of its own.
      assertEqual(Object.keys(CAPITALS).filter((id) => id !== 'NRU').sort().join(), Object.keys(ALSO).sort().join(), 'places with a second capital, and those with a sentence about it');
      for (const [id, capitals] of Object.entries(ALSO)) {
        const unit = named(id);
        for (const capital of capitals) {
          assert(evaluateTextQuestion('capital', unit, capital, false, UNITS.world)?.isCorrect, `the quiz takes ${capital} for ${nameOf(unit)}`);
          assert(capital !== unit.capitalPrimary && CAPITALS[id].includes(capital), `${nameOf(unit)}: its sentence names ${capital}`);
        }
        assert(CAPITALS[id].includes(unit.capitalPrimary), `${nameOf(unit)}: its sentence names ${unit.capitalPrimary}`);
      }
      // Places outside Europe whose neighbour, or nearest place, is an island or a land of a European country.
      for (const { unit, path } of PLACES) {
        if (!path || inRegion(unit, 'world', 'europe') || path.startsWith('china/')) continue;
        const links = beside((await opened(path)).html);
        for (const [link, country] of [['world/france', 'France'], ['world/netherlands', 'the Netherlands']]) {
          if (links.includes(link)) assert(BESIDE[unit.id]?.includes(`part of ${country}`), `/${path} lists ${country}: it should say which part`);
        }
      }
      // Every part of the mainland, once.
      const mainland = UNITS.china.map(({ id }) => id).filter((id) => !/^CN-(HK|MO|TW)$/.test(id));
      assertEqual(Object.values(PARTS_OF_CHINA).flat().sort().join(), mainland.sort().join(), 'the parts of China');
      // Names that take "the", by the words they're made of.
      for (const { unit } of PLACES) {
        if (/Islands|Republic|Kingdom|States$|Emirates/.test(nameOf(unit))) assert(inText(unit).startsWith('the '), `"${inText(unit)}" needs its "the"`);
      }
    },
  },
  {
    name: 'Tables of places: every place, in order, two with the same figure sharing a rank, and each a link to its page',
    run: async () => {
      const linkedFrom = (html: string): string => [...html.slice(html.indexOf('<tbody>'), html.indexOf('</tbody>')).matchAll(/<a href="\/([^"]+)">/g)].map((m) => m[1]).sort().join('\n');
      for (const scope of ['world', 'china'] as const) {
        const units = UNITS[scope];
        const every = PLACES.filter((each) => each.scope === scope && each.path).map(({ path }) => path).sort().join('\n');
        for (const of of ['population', 'areaKm2'] as const) {
          const path = `${scope}/${of === 'population' ? 'population' : 'area'}`;
          const { html, says } = await opened(path);
          const rows = rowsUnder(html, 'all');
          assertEqual([...rows].map((row) => row.join(' | ')).sort().join('\n'), units.map((unit) => `${parseInt(place(unit, units, of), 10)} | ${nameOf(unit)} | ${formatNumber(unit[of].value)}`).sort().join('\n'), `/${path}: its rows`);
          const figures = rows.map(([, , figure]) => Number(figure.replace(/,/g, '')));
          assert(figures.every((figure, index) => !index || figure <= figures[index - 1]), `/${path}: the largest first`);
          assertEqual(linkedFrom(html), every, `/${path}: its links`);
          says(`${formatNumber(figures[0])}`);
        }
      }
      const { html } = await opened('world/capitals');
      assertEqual(
        rowsUnder(html, 'all').map((row) => row.join(' | ')).sort().join('\n'),
        UNITS.world.map((unit) => `${nameOf(unit)} | ${listed([unit.capitalPrimary, ...(ALSO[unit.id] ?? [])], 'or').replace(/^([^,]+), /, '$1 or ')}`).sort().join('\n'),
        'the capitals',
      );
      assertEqual(linkedFrom(html), PLACES.filter((each) => each.scope === 'world').map(({ path }) => path).sort().join('\n'), 'the capitals’ links');
    },
  },
  {
    name: 'Place pages: each says what it’s part of, the same to a search engine as to a reader, and opens its own place and region in the app',
    run: async () => {
      const { pages } = await drawn();
      const names = new Map(pages.map(({ path, name }) => [path, name]));
      for (const { path, name, within } of pages.filter((page) => page.within)) {
        const { html } = await opened(path);
        const [, crumbs] = /<nav class="page-within"[^>]*>([\s\S]*?)<\/nav>/.exec(html) ?? [];
        const shown = [...(crumbs ?? '').matchAll(/<a href="\/([^"]+)">([^<]+)<\/a>/g)].map((m) => `${m[1]} ${unescape(m[2])}`);
        assertEqual(shown.join(), within!.map((page) => `${page.path} ${names.get(page.path)}`).join(), `/${path}: the pages it's within`);
        const data = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)?.[1] ?? '{}') as { '@graph': Array<{ breadcrumb?: { itemListElement: Array<{ position: number; name: string; item: string }> } }> };
        const listedThere = data['@graph'][1].breadcrumb?.itemListElement.map(({ position, name: called, item }) => `${position} ${item} ${called}`);
        assertEqual(listedThere?.join(), [...within!, { path, name }].map((page, index) => `${index + 1} https://earthquiz.org/${page.path} ${page.name}`).join(), `/${path}: its breadcrumb`);
      }
      for (const { scope, unit, path } of PLACES) {
        if (!path) continue;
        const buttons = [...(await opened(path)).html.matchAll(/<a class="button (?:secondary|primary)" href="(\/#[^"]+)">/g)].map((m) => m[1]);
        const [, region] = pages.find((page) => page.path === path)!.within!.map((page) => page.path);
        assertEqual(buttons[0], `/#/learn/${scope}/${unit.id}`, `/${path}: Open the map`);
        assert(new RegExp(`^/#/pinpoint/${scope}/(easy|medium|hard)/${region ?? 'all'}$`).test(buttons[1]), `/${path}: Play Pinpoint opens ${buttons[1]}`);
        assert(!region || inRegion(unit, 'world', region), `/${path}: it's in ${region}`);
      }
    },
  },
];
