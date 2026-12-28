// A page for each place the games ask about (/world/france, /china/guangdong): where it is, its capital and figures, and
// what is next to it. The figures and neighbours are the app's own (Learn's cards); notes.ts has what's written by hand.
import type { ReactNode } from 'react';
import { routeHash } from '../app/router';
import { ordinal } from '../beta/league';
import { sizeComparison } from '../engine/facts';
import { ALL_REGIONS, OPEN_OCEAN, TIERS, TIER_LABEL, inRegion, inTier, regionLabel, regionsOf } from '../engine/pinpoint';
import { formatNumber, shortChineseName } from '../lib/strings';
import type { GeoUnitRecord } from '../types';
import { capitalised, inText, isPlural, listed, nameOf, pathOf, rankOf, type ScopeData, type SiteData } from './data';
import { Outline, PlaceMap, WholeMap } from './maps';
import { ALSO, BESIDE, CAPITALS, PARTS_OF_CHINA, WHERE } from './notes';
import { shortNames, withChinese } from './OtherQuizzes';
import { ChinaSources, PlaceName, WorldSources } from './PlaceTable';
import type { PublicPage } from './render';

const HAN = /^\p{Script=Han}+$/u;
const Chinese = ({ children }: { children: string }) => <span lang="zh-Hans">{children}</span>;

/** "a province in the south of China", "a province in central China". */
const kindIn = (unit: GeoUnitRecord, type = ''): string => {
  const part = Object.keys(PARTS_OF_CHINA).find((name) => PARTS_OF_CHINA[name].includes(unit.id));
  if (unit.id === 'CN-BJ') return 'China’s capital, and one of its four cities that rank as provinces';
  if (type === 'municipality') return `one of China’s four cities that rank as provinces, in the ${part}`;
  if (type === 'sar') return 'a special administrative region on China’s south coast';
  if (!part) throw new Error(`src/pages/Places.tsx doesn't say which part of China ${unit.name} is in`);
  return `${type === 'autonomous_region' ? 'an autonomous region' : 'a province'} in ${part === 'centre' ? 'central China' : `the ${part} of China`}`;
};

/** The corners of a place's shape, as points on a ball. Kept, as every island is measured against every place. */
const corners = new WeakMap<GeoUnitRecord, number[][]>();
const onBall = ({ shapes }: ScopeData, unit: GeoUnitRecord): number[][] => {
  const { type, coordinates } = shapes.units.get(unit.id) ?? unit.geometry;
  const points =
    corners.get(unit) ??
    (coordinates.flat(type === 'Polygon' ? 1 : 2) as number[][]).map((corner) => {
      const [lng, lat] = corner.map((degrees) => (degrees * Math.PI) / 180);
      return [Math.cos(lat) * Math.cos(lng), Math.cos(lat) * Math.sin(lng), Math.sin(lat)];
    });
  corners.set(unit, points);
  return points;
};

/** How far apart two shapes are where they're closest, as an angle. (Plain loops: this runs a few hundred million times.) */
const apart = (one: number[][], other: number[][]): number => {
  let closest = -1; // the angle's cosine
  for (let i = 0; i < one.length; i += 1) {
    const [x, y, z] = one[i];
    for (let j = 0; j < other.length; j += 1) {
      const corner = other[j];
      const cosine = x * corner[0] + y * corner[1] + z * corner[2];
      if (cosine > closest) closest = cosine;
    }
  }
  return Math.acos(Math.min(1, closest));
};

/** The three places nearest to an island, coast to coast, and any other that's about as near as the third. A to Z. */
export const nearest = (data: ScopeData, unit: GeoUnitRecord): GeoUnitRecord[] => {
  const all = data.units.filter((other) => other !== unit).map((other) => ({ other, far: apart(onBall(data, unit), onBall(data, other)) }));
  const third = all.map(({ far }) => far).sort((a, b) => a - b)[2];
  return all.filter(({ far }) => far <= third * 1.05).map(({ other }) => other);
};

const Links = ({ units }: { units: GeoUnitRecord[] }) => (
  <ul className="page-jumps">
    {units.map((unit) => (
      <li key={unit.id}>
        <PlaceName unit={unit} />
      </li>
    ))}
  </ul>
);

/** What borders a place, or what is near it. Land the games don't ask about is never named (data/graph.ts). */
const NextTo = ({ data, unit }: { data: ScopeData; unit: GeoUnitRecord }) => {
  const { neighbours } = data.facts.get(unit.id)!;
  const [the, them, their] = [inText(unit), isPlural(unit) ? 'them' : 'it', isPlural(unit) ? 'their' : 'its'];
  const land = data.units.filter((other) => neighbours.some((n) => n.kind === 'land' && n.id === other.id));
  const china = data.scope === 'china';
  return (
    <>
      <h2>{land.length ? `What borders ${the}?` : `What’s near ${the}?`}</h2>
      {land.length ? null : (
        <p>
          {capitalised(their)} nearest places in {china ? 'China' : 'EarthQuiz'}:
        </p>
      )}
      {land.length && china ? <p>{capitalised(their)} neighbours in China:</p> : null}
      <Links units={land.length ? land : nearest(data, unit)} />
      {neighbours
        .filter((n) => n.kind !== 'land')
        .map((link) => (
          <p key={link.id}>
            The {link.via} links {them} to <PlaceName unit={data.units.find((other) => other.id === link.id)!} inSentence />.
          </p>
        ))}
      {BESIDE[unit.id] ? <p>{BESIDE[unit.id]}</p> : null}
      {land.length && neighbours.some((n) => n.id.startsWith('ctx:')) ? <p>Only places that EarthQuiz asks about are listed.</p> : null}
    </>
  );
};

const InFigures = ({ data, unit }: { data: ScopeData; unit: GeoUnitRecord }) => {
  const { units, factsFile } = data;
  const fact = data.facts.get(unit.id)!;
  const china = data.scope === 'china';
  /** "23rd of the 212", which leads to the whole list. */
  const rank = (of: 'population' | 'areaKm2', places = ''): ReactNode => (
    <a href={`/${data.scope}/${of === 'population' ? 'population' : 'area'}`}>
      {ordinal(rankOf(unit, units, of))} of the {units.length}
      {places}
    </a>
  );
  const compared = sizeComparison(fact, factsFile)?.text.split(' km², ')[1].replace(/\.$/, '');
  const lines: Array<[label: string, words: ReactNode]> = [];

  if (china) {
    const names = shortNames(unit);
    lines.push([
      names.length > 1 ? 'Short names' : 'Short name',
      names.map(({ char, pinyin, origin }, index) => (
        <span key={char}>
          {index ? '; ' : ''}
          <Chinese>{char}</Chinese> ({pinyin}){origin === '–' ? '' : <>: {withChinese(origin.replace(/^From/, 'from').replace(/^Ancient/, 'ancient'))}</>}
        </span>
      )),
    ]);
  }
  const also = ALSO[unit.id] ?? [];
  // Beijing, Hong Kong and the like are cities: their capital is themselves.
  if (!china || unit.capitalPrimary !== nameOf(unit)) lines.push([also.length ? 'Capital in the quiz' : 'Capital', listed([unit.capitalPrimary, ...also], 'or')]);
  lines.push([
    'People',
    <>
      {formatNumber(unit.population.value)} in {unit.population.refDate.slice(0, 4)} ({rank('population', ` places in EarthQuiz${china ? '’s China games' : ''}`)})
    </>,
  ]);
  lines.push([
    'Area',
    <>
      {formatNumber(unit.areaKm2.value)} km² ({rank('areaKm2')}){compared ? `, ${compared}` : ''}
    </>,
  ]);
  if (fact.enclaveOf) lines.push(['Landlocked', `${capitalised(inText(units.find((other) => other.id === fact.enclaveOf)!))} surrounds it`]);
  else if (fact.landlocked) lines.push(['Landlocked', 'no coast on the open sea']);
  if (!china) {
    // By each difficulty's name: "asked at Normal or Hard" (WM, 28 Dec 2026).
    const levels = TIERS.world.filter((option) => inTier(unit, 'world', option)).map((option) => TIER_LABEL.world[option]);
    const onlyWorld = regionsOf(unit, 'world').includes(OPEN_OCEAN) ? ' when you play the whole world' : '';
    lines.push(['In Pinpoint', levels.length === TIERS.world.length ? 'asked at every difficulty' : `asked at ${listed(levels, 'or')}${onlyWorld}`]);
  }
  return (
    <>
      <h2>{capitalised(inText(unit))} in figures</h2>
      <ul>
        {lines.map(([label, words]) => (
          <li key={label}>
            <strong>{label}:</strong> {words}
          </li>
        ))}
      </ul>
    </>
  );
};

const placePage = (data: ScopeData, unit: GeoUnitRecord, within: NonNullable<PublicPage['within']>, path: string): PublicPage => {
  const china = data.scope === 'china';
  const fact = data.facts.get(unit.id)!;
  const [the, name] = [inText(unit), nameOf(unit)];
  const [is, its] = isPlural(unit) ? ['are', 'their'] : ['is', 'its'];
  const region = china ? ALL_REGIONS : regionsOf(unit, 'world').find((id) => id !== OPEN_OCEAN) ?? ALL_REGIONS;
  const tier = TIERS[data.scope].find((option) => inTier(unit, data.scope, option))!;
  const local = unit.nameLocal ?? '';
  const own = unit.capitalPrimary === name; // a city, or a country with its capital's name
  const capitalLocal = fact.capitalAliases.find((alias) => HAN.test(alias));
  const heading = `Where ${is} ${the}?`;
  const asked = `Where ${is} ${the}${china ? ` (${shortChineseName(local)})` : ''}?`;
  const title = `${asked} Map and ${china && own ? 'short name' : 'capital'} · EarthQuiz`;
  const bordered = fact.neighbours.some((n) => n.kind === 'land' && !n.id.startsWith('ctx:'));
  const has = [
    ...(china && own ? [] : [`capital${CAPITALS[unit.id] ? '' : ` (${unit.capitalPrimary})`}`]),
    ...(china ? [`short name (${shortNames(unit)[0].char})`] : []),
    'population',
    'area',
    bordered ? 'neighbours' : 'nearest places',
  ];
  /** The page that lists it, with the others of its region or of China. Three islands are in no region. */
  const list = china ? within[0] : within[1];
  return {
    path,
    type: 'WebPage',
    title: title.length <= 60 ? title : `${asked} · EarthQuiz`,
    description: `${capitalised(the)}${china ? ` (${local})` : ''} on the map, with ${its} ${listed(has)}, and quizzes to practise finding ${isPlural(unit) ? 'them' : 'it'}.`,
    name,
    within,
    heading,
    body: (
      <>
        {china ? (
          <p className="page-lead">
            {name} (<Chinese>{local}</Chinese>) is {kindIn(unit, fact.type)}.
            {own ? null : (
              <>
                {' '}
                Its capital is {unit.capitalPrimary}
                {capitalLocal ? (
                  <>
                    {' '}
                    (<Chinese>{capitalLocal}</Chinese>)
                  </>
                ) : null}
                .
              </>
            )}
          </p>
        ) : (
          <p className="page-lead">
            {capitalised(the)} {is} {WHERE[unit.id] ?? `in ${listed(regionsOf(unit, 'world').map((id) => regionLabel(id, 'world')))}`}.{' '}
            {CAPITALS[unit.id] ?? (own ? 'Its capital has the same name.' : `${capitalised(its)} capital is ${unit.capitalPrimary}.`.replace(/\.\.$/, '.'))}
          </p>
        )}
        {china ? (
          <WholeMap data={data} here={unit} label={`Map of China with ${name} filled in`} />
        ) : (
          <PlaceMap data={data} unit={unit} label={`Map with ${the} filled in, and the land around ${isPlural(unit) ? 'them' : 'it'}`} />
        )}
        <p className="page-buttons">
          <a className="button secondary" href={`/${routeHash({ name: 'learn', scope: data.scope, place: unit.id })}`}>
            Open the map
          </a>
          <a className="button primary" href={`/${routeHash({ name: 'pinpoint', scope: data.scope, tier, region })}`}>
            Play Pinpoint
          </a>
        </p>
        <InFigures data={data} unit={unit} />
        <NextTo data={data} unit={unit} />
        <h2>{capitalised(its)} outline</h2>
        <p className="page-shape">
          <Outline data={data} unit={unit} label={`Outline of ${the}`} />
        </p>
        <h2>More</h2>
        <ul>
          {unit.id === 'CHN' ? (
            <li>
              <a href="/china">China’s provinces</a>: a map quiz of their own
            </li>
          ) : null}
          {list ? (
            <li>
              <a href={`/${list.path}`}>{list.name}</a>: a map quiz, and all {data.units.filter((other) => inRegion(other, data.scope, region)).length} places with their capitals
            </li>
          ) : null}
          {china ? (
            <li>
              <a href="/china-characters">Chinese characters</a>: every short name, and where it comes from
            </li>
          ) : (
            <li>
              <a href="/world/capitals">Capitals of the world</a>, A to Z
            </li>
          )}
          <li>
            <a href="/country-outlines">Country outlines</a>: six to name
          </li>
        </ul>
        {china ? <ChinaSources unit={unit} /> : <WorldSources data={data} places={[unit]} shown={['people', 'area', 'map', 'outline']} />}
      </>
    ),
  };
};

/** A page for each place that has an address, in the order of the lists. `pages` are the ones they belong to. */
export const placePages = ({ world, china }: SiteData, pages: PublicPage[]): PublicPage[] => {
  const page = (path: string): PublicPage[] => pages.filter((other) => other.path === path);
  return [world, china].flatMap((data) =>
    data.units.flatMap((unit) => {
      const path = pathOf(unit);
      if (!path) return [];
      const region = data.scope === 'world' ? page(regionsOf(unit, 'world')[0]) : [];
      return placePage(data, unit, [...page(data.scope), ...region], path);
    }),
  );
};
