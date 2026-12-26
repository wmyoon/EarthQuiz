// Every place in one table: the world's capitals A to Z (/world/capitals), and who has the most people or the most land
// (/world/population, /china/area and so on). The quizzes' pages and the places' own lead here.
import { routeHash } from '../app/router';
import { inRegion } from '../engine/pinpoint';
import { formatNumber } from '../lib/strings';
import { capitalised, inText, nameOf, top, type ScopeData, type SiteData } from './data';
import { AlsoAccepted, Capital, ChinaSources, PlaceName, Ranking, WorldSources } from './PlaceTable';
import type { PublicPage } from './render';

const capitals = (data: ScopeData, world: PublicPage, regions: PublicPage[]): PublicPage => {
  const { units } = data;
  const [first, last] = [units[0], units[units.length - 1]];
  return {
    path: 'world/capitals',
    type: 'WebPage',
    title: 'Capitals of the world, A to Z · EarthQuiz',
    description: `The capitals of ${units.length} countries and territories, A to Z, from ${first.capitalPrimary} in ${nameOf(first)} to ${last.capitalPrimary} in ${nameOf(last)}. Learn them, then take a free quiz.`,
    name: 'Capitals of the world',
    within: [world],
    heading: 'Capitals of the world',
    body: (
      <>
        <p className="page-lead">The capitals of the {units.length} countries and territories that EarthQuiz asks about, A to Z.</p>
        <p>The Daily and Free Practice each ask you to type one from memory, along with a place’s outline, population and more.</p>
        <p>Capital Flight gives you a capital, and you pick which of four others is furthest from it.</p>
        <p className="page-buttons">
          <a className="button secondary" href={`/${routeHash({ name: 'flight', scope: 'world' })}`}>
            Play Capital Flight
          </a>
          <a className="button primary" href={`/${routeHash({ name: 'classic', scope: 'world' })}`}>
            Play Free Practice
          </a>
        </p>
        <h2 id="all">All {units.length}, A to Z</h2>
        <AlsoAccepted places={units} />
        <div className="page-table" role="region" aria-labelledby="all" tabIndex={0}>
          <table>
            <thead>
              <tr>
                <th scope="col">Country or territory</th>
                <th scope="col">Capital</th>
              </tr>
            </thead>
            <tbody>
              {units.map((unit) => (
                <tr key={unit.id}>
                  <th scope="row">
                    <PlaceName unit={unit} />
                  </th>
                  <td>
                    <Capital unit={unit} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <h2>One region at a time</h2>
        <p>Each has its own list of capitals, and a map quiz.</p>
        <ul className="page-jumps">
          {regions.map((page) => (
            <li key={page.path}>
              <a href={`/${page.path}`}>{page.name}</a>
            </li>
          ))}
        </ul>
      </>
    ),
  };
};

/** Who has the most people, or the most land. */
const ranking = (data: ScopeData, of: 'population' | 'areaKm2', parent: PublicPage): PublicPage => {
  const { scope, units } = data;
  const [world, people] = [scope === 'world', of === 'population'];
  const places = top(units, of, units.length);
  const [first, last] = [places[0], places[places.length - 1]];
  const figure = (unit: typeof first): string => `${formatNumber(unit[of].value)}${people ? '' : ' km²'}`;
  const what = world ? 'countries and territories' : 'places';
  const by = `by ${people ? 'population' : 'area'}`;
  const ends = people
    ? `${capitalised(inText(first))} has the most people, ${figure(first)}, and ${inText(last)} the fewest, ${figure(last)}.`
    : `${capitalised(inText(first))} is the largest, at ${figure(first)}, and ${inText(last)} the smallest, at ${figure(last)}.`;
  const name = `${world ? 'Countries' : 'China’s provinces'} ${by}`;
  const order = people ? 'most people first' : 'largest first';
  const shown = [people ? ('people' as const) : ('area' as const)];
  return {
    path: `${scope}/${people ? 'population' : 'area'}`,
    type: 'WebPage',
    title: `${name}${people ? `, ${first.population.refDate.slice(0, 4)}` : ', largest to smallest'} · EarthQuiz`,
    description: `${units.length} ${world ? what : 'places in China'} in order of ${people ? 'population' : 'area'}. ${ends}`,
    name,
    within: [parent],
    heading: world ? `Countries and territories ${by}` : name,
    body: (
      <>
        <p className="page-lead">
          The {units.length} {what} that EarthQuiz{world ? ' asks' : '’s China games ask'} about, {order}. {ends}
        </p>
        <p>Size Off shows you two of them, and you pick the one with more people, or the larger area.</p>
        <p className="page-buttons">
          <a className="button primary" href={`/${routeHash({ name: 'bigger', scope })}`}>
            Play Size Off
          </a>
        </p>
        <Ranking id="all" heading={`All ${units.length}, ${order}`} first={world ? 'Country or territory' : 'Place'} of={of} places={places} all={units} />
        {world && !people ? <p>France’s area counts its overseas regions, as its shape on the map does.</p> : null}
        <p>
          The same places are listed <a href={`/${scope}/${people ? 'area' : 'population'}`}>by {people ? 'area' : 'population'}</a> too.
        </p>
        {world ? <WorldSources data={data} places={units} shown={shown} /> : <ChinaSources shown={shown} />}
      </>
    ),
  };
};

/** `pages` are the ones they belong to. */
export const tables = ({ world, china }: SiteData, pages: PublicPage[]): PublicPage[] => {
  const page = (path: string): PublicPage => pages.find((other) => other.path === path)!;
  const regions = pages.filter(({ path }) => world.units.some((unit) => inRegion(unit, 'world', path)));
  return [
    capitals(world, page('world'), regions),
    ...(['population', 'areaKm2'] as const).map((of) => ranking(world, of, page('world'))),
    ...(['population', 'areaKm2'] as const).map((of) => ranking(china, of, page('china'))),
  ];
};
