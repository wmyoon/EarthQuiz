// The map quizzes (/world, /europe and the other regions, /china): a map to look at, the games that ask it, and the
// places to learn, with their capitals and figures. The games' rules and the regions are the app's own (engine).
import type { ReactNode } from 'react';
import { routeHash } from '../app/router';
import { CHOICE_LEVEL_LABEL, CHOICE_LEVELS, SPOT_SECONDS, choicePool, choiceRoundSize, isTimed } from '../engine/choice';
import { ALL_REGIONS, PINPOINT_ROUND, TIER_LABEL, inRegion, inTier, regionOptions, tiersFor } from '../engine/pinpoint';
import { GeoScope, GeoUnitRecord } from '../types';
import { inWords, listed, nameOf, top, type ScopeData, type SiteData } from './data';
import { RegionMap, WholeMap, type Frame } from './maps';
import { AlsoAccepted, ChinaSources, PlaceName, PlaceTable, WorldSources } from './PlaceTable';
import type { PublicPage } from './render';

type Region = {
  frame: Frame;
  /** Some of its places aren't countries, such as Greenland or Guam. */
  territories?: true;
  /** What its list leaves out, or shares with another. (The data puts three countries in no region: the open ocean.) */
  note?: string;
};
// What is said here of the data is checked by scripts/tests/pages.test.ts.
const REGIONS: Record<string, Region> = {
  africa: {
    frame: { centre: { lat: 2, lng: 18 }, reach: 4200 },
    note: 'Mauritius and Seychelles come up only when you play the whole world.',
  },
  asia: {
    frame: { centre: { lat: 32, lng: 88 }, reach: 4970 },
    note: 'Russia spans Europe and Asia, so it’s in both quizzes. The Maldives comes up only when you play the whole world.',
  },
  europe: {
    frame: { centre: { lat: 54, lng: 16 }, reach: 2230 },
    territories: true,
    note: 'Russia spans Europe and Asia, so it’s in both quizzes.',
  },
  'north-america': { frame: { centre: { lat: 44, lng: -92 }, reach: 4330 }, territories: true },
  oceania: { frame: { centre: { lat: -14, lng: 166 }, reach: 4590 }, territories: true },
  'south-america': {
    frame: { centre: { lat: -21, lng: -60 }, reach: 4010 },
    note: 'French Guiana is part of France, so it isn’t asked about on its own.',
  },
};

/** The two games that ask for places on a map, for one region or a whole scope. The main one is on the right. */
const PlayButtons = ({ scope, region }: { scope: GeoScope; region: string }) => (
  <p className="page-buttons">
    <a className="button secondary" href={`/${routeHash({ name: 'choice', scope, region })}`}>
      Play Quick Pick
    </a>
    <a className="button primary" href={`/${routeHash({ name: 'pinpoint', scope, tier: 'easy', region })}`}>
      Play Pinpoint
    </a>
  </p>
);

const HowItPlays = ({ scope, units, region, levels }: { scope: GeoScope; units: GeoUnitRecord[]; region: string; levels: ReactNode }) => (
  <>
    <p>
      <strong>Pinpoint</strong> gives you a name, and you drop a pin where you think the place is. The closer you land, the more you score.
      A round is {inWords(PINPOINT_ROUND)} places. {levels}
    </p>
    {scope === 'world' && region === ALL_REGIONS ? (
      // The whole World has three difficulties, and only two are against the clock (WM, 28 Dec 2026).
      <p>
        <strong>Quick Pick</strong> fills in one place on the map, and you pick its name from four. A round is{' '}
        {inWords(choiceRoundSize(scope, units, region))} questions. Choose{' '}
        {listed(
          CHOICE_LEVELS.map((level) => {
            const count = choicePool('world', units, level).length;
            return `${CHOICE_LEVEL_LABEL[level]} (${count} countries, ${isTimed(level) ? `${SPOT_SECONDS} seconds each` : 'untimed'})`;
          }),
          'or',
        )}
        .
      </p>
    ) : (
      <p>
        <strong>Quick Pick</strong> fills in one place on the map, and you pick its name from four. You have {SPOT_SECONDS} seconds for each, and
        a round is {inWords(choiceRoundSize(scope, units, region))} questions.
      </p>
    )}
  </>
);

/** How many places each of Pinpoint's World difficulties asks about: "Easy (125 countries), Normal (212) or Hard (159, each joined to another, with no borders)". */
const worldLevels = (places: GeoUnitRecord[]): string => {
  const levels = tiersFor('world', places, ALL_REGIONS).map((tier) => {
    const count = places.filter((unit) => inTier(unit, 'world', tier)).length;
    let about = inWords(count);
    // Oceania: too few well-known ones for a whole round.
    if (tier === 'easy') about += ` countries${count < PINPOINT_ROUND ? `, so a round is ${about}` : ''}`;
    if (tier === 'borderless') about += ', each joined to another, with no borders';
    return `${TIER_LABEL.world[tier]} (${about})`;
  });
  return `Choose ${listed(levels, 'or')}.`;
};

const names = (units: GeoUnitRecord[]): string => units.map(nameOf).join(', ');

const InFigures = ({ data, places, where }: { data: ScopeData; places: GeoUnitRecord[]; where: string }) => {
  // France's area counts its overseas regions, as its shape on the map does. Without them it would be behind Ukraine.
  const largest = top(places, 'areaKm2', 3).map((unit) => (unit.id === 'FRA' ? 'France (with its overseas regions)' : nameOf(unit)));
  const landlocked = places.filter((unit) => data.facts.get(unit.id)?.landlocked);
  return (
    <>
      <h2>{where} in figures</h2>
      <ul>
        <li>
          <strong>Largest:</strong> {largest.join(', ')}
        </li>
        <li>
          <strong>Most people:</strong> {names(top(places, 'population', 3))}
        </li>
        {landlocked.length ? (
          <li>
            <strong>Landlocked:</strong> {landlocked.length} of the {places.length}
            {landlocked.length <= 20 ? ` (${names(landlocked)})` : ''}
          </li>
        ) : null}
      </ul>
    </>
  );
};

const regionQuiz = (data: ScopeData, region: string, label: string): PublicPage => {
  const places = data.units.filter((unit) => inRegion(unit, 'world', region));
  if (!REGIONS[region]) throw new Error(`src/pages/MapQuizzes.tsx has no map for ${label}`);
  const { frame, territories, note } = REGIONS[region];
  const what = territories ? 'countries and territories' : 'countries';
  return {
    path: region,
    type: 'WebPage',
    group: 'Quizzes',
    title: `${label} map quiz: find the countries · EarthQuiz`,
    description: `A free quiz: find ${places.length} ${what} in ${label} on the map, or name the one filled in. With their capitals, populations and areas.`,
    name: label,
    heading: `${label} map quiz`,
    body: (
      <>
        <p className="page-lead">
          EarthQuiz asks about {places.length} {what} in {label}. Find each one on the map, or name the one that’s filled in.
        </p>
        <RegionMap data={data} places={places} frame={frame} label={`Map of ${label}: the ${places.length} places in the quiz are filled in, and none is named`} />
        <PlayButtons scope="world" region={region} />
        <h2>Two ways to play</h2>
        <HowItPlays scope="world" units={data.units} region={region} levels={worldLevels(places)} />
        <InFigures data={data} places={places} where={label} />
        <PlaceTable
          id="places"
          heading={`${territories ? 'Countries, territories and capitals' : 'Countries and capitals'} in ${label}`}
          first={territories ? 'Country or territory' : 'Country'}
          places={places}
        >
          <p>
            These are the {places.length} places in the quiz. {note}
          </p>
          <AlsoAccepted places={places} />
        </PlaceTable>
        <WorldSources data={data} places={places} />
      </>
    ),
  };
};

const worldQuiz = (data: ScopeData, regions: PublicPage[]): PublicPage => {
  const { units } = data;
  const [maldives, mauritius, seychelles] = ['MDV', 'MUS', 'SYC'].map((id) => <PlaceName key={id} unit={units.find((unit) => unit.id === id)!} inSentence />);
  return {
    path: 'world',
    type: 'WebPage',
    group: 'Quizzes',
    title: 'Countries of the world quiz: map games · EarthQuiz',
    description: `Free quizzes on ${units.length} countries and territories: find them on the map or name the one filled in, for the whole world or one region at a time.`,
    name: 'World',
    heading: 'Countries of the world quiz',
    body: (
      <>
        <p className="page-lead">
          EarthQuiz asks about {units.length} countries and territories. Play the whole world at once, or one region at a time.
        </p>
        <WholeMap data={data} label="Map of the world, with borders and no names" />
        <PlayButtons scope="world" region={ALL_REGIONS} />
        <h2>On the map</h2>
        <HowItPlays scope="world" units={units} region={ALL_REGIONS} levels={worldLevels(units)} />
        <h2>One region at a time</h2>
        <p>Each has its own map quiz, and a list of its places with their capitals.</p>
        <ul>
          {regions.map((page) => (
            <li key={page.path}>
              <a href={`/${page.path}`}>{page.name}</a>: {units.filter((unit) => inRegion(unit, 'world', page.path)).length} places
            </li>
          ))}
        </ul>
        <p>
          Three countries aren’t in a region, and come up only when you play the whole world: {maldives}, {mauritius} and {seychelles}.
        </p>
        <InFigures data={data} places={units} where="The world" />
        <h2>Lists to study</h2>
        <ul>
          <li>
            <a href="/world/capitals">Capitals of the world</a>, A to Z
          </li>
          <li>
            <a href="/world/population">Countries by population</a>, most people first
          </li>
          <li>
            <a href="/world/area">Countries by area</a>, largest first
          </li>
        </ul>
        <h2>More quizzes</h2>
        <ul>
          <li>
            <a href="/country-outlines">Country outlines</a>: name the country from its shape alone
          </li>
          <li>
            <a href="/which-is-bigger">Which is bigger?</a> Two countries: which has more people, or the larger area?
          </li>
          <li>
            <a href="/china">China’s provinces</a>: the same games, and one for Chinese names
          </li>
        </ul>
        <p>
          <a href="/how-to-play">How to play</a> explains every game, and the Daily: five new questions every day.
        </p>
        <WorldSources data={data} places={units} />
      </>
    ),
  };
};

const chinaQuiz = (data: ScopeData): PublicPage => {
  const { units } = data;
  return {
    path: 'china',
    type: 'WebPage',
    group: 'Quizzes',
    title: 'China provinces quiz: map, outlines and names · EarthQuiz',
    description: `A free quiz on China’s provinces: find ${units.length} places on the map, name them from their outlines, or read their Chinese names. With their capitals.`,
    name: 'China',
    heading: 'China provinces quiz',
    body: (
      <>
        <p className="page-lead">
          EarthQuiz’s China games ask about {units.length} places. Find them on the map, name them from their outlines, or read their Chinese
          names.
        </p>
        <WholeMap data={data} label="Map of China, with provincial borders and no names" />
        <PlayButtons scope="china" region={ALL_REGIONS} />
        <h2>On the map</h2>
        <HowItPlays
          scope="china"
          units={units}
          region={ALL_REGIONS}
          levels={
            <>
              Choose how each place is named: in English (Jilin), in Chinese (<span lang="zh-Hans">吉林省</span>), or in Chinese by its full
              name or its one-character short name (<span lang="zh-Hans">吉</span>).
            </>
          }
        />
        <h2>More quizzes</h2>
        <ul>
          <li>
            <a href="/china-characters">Chinese characters</a>: read a Chinese name, then find the place. The page lists every short name
          </li>
          <li>
            <a href="/country-outlines">Outlines</a>: name a province from its shape alone
          </li>
          <li>
            <a href="/which-is-bigger">Which is bigger?</a> Two provinces: which has more people, or the larger area?
          </li>
          <li>
            <a href="/how-to-play#capital-flight">Capital Flight</a>: which of four provincial capitals is furthest from the one you’re given?
          </li>
        </ul>
        <p>
          <a href="/how-to-play">How to play</a> explains every game, and the Daily: China has its own, with five new questions every day.
        </p>
        <InFigures data={data} places={units} where="China" />
        <PlaceTable id="places" heading="Places and capitals" first="Place" places={units}>
          <p>
            The same places are listed <a href="/china/population">by population</a> and <a href="/china/area">by area</a> too.
          </p>
        </PlaceTable>
        <ChinaSources />
      </>
    ),
  };
};

/** The world, then each region the app offers, in its order, then China. */
export const mapQuizzes = ({ world, china }: SiteData): PublicPage[] => {
  const regions = regionOptions('world', world.units, 'hard')
    .filter(({ id }) => id !== ALL_REGIONS)
    .map(({ id, label }) => regionQuiz(world, id, label));
  return [worldQuiz(world, regions), ...regions, chinaQuiz(china)];
};
