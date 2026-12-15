// The quizzes that aren't about one map: the short names of China's provinces (/china-characters), outlines
// (/country-outlines), and which of two countries is bigger (/which-is-bigger).
import { Fragment, type ReactNode } from 'react';
import { routeHash } from '../app/router';
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { formatNumber, shortChineseName } from '../lib/strings';
import type { GeoUnitRecord } from '../types';
import { nameOf, top, type SiteData } from './data';
import { Outline } from './maps';
import { WorldSources } from './PlaceTable';
import type { PublicPage } from './render';

/** Text with any Chinese in it marked as Chinese, so that it's drawn and read out as such. */
const withChinese = (text: string): ReactNode =>
  text.split(/(\p{Script=Han}+)/u).map((part, index) =>
    index % 2 ? (
      <span key={index} lang="zh-Hans">
        {part}
      </span>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );

/** A place's short names and where each comes from, as the app's tables have them. */
const shortNames = (unit: GeoUnitRecord): Array<{ char: string; pinyin: string; origin: string }> => {
  const { names, origin = '' } = CHINA_ABBREVIATIONS[unit.id];
  const origins = names.length > 1 ? origin.split(' / ') : [origin];
  return names.map(({ char, pinyin }, index) => {
    const from = origins[index] ?? '';
    const name = shortChineseName(unit.nameLocal ?? '');
    const fromName = /^(from )?name$/.test(from) || (!from && name.includes(char));
    return { char, pinyin, origin: fromName ? `From its name, ${name}` : from ? from[0].toUpperCase() + from.slice(1) : '–' };
  });
};

const characters = ({ china }: SiteData): PublicPage => ({
  path: 'china-characters',
  type: 'WebPage',
  group: 'Quizzes',
  title: 'Chinese province characters (简称) quiz · EarthQuiz',
  description:
    'Learn the one-character short names (简称) of China’s provinces, such as 粤 for Guangdong: how to say them and where they come from. Then find them on the map.',
  name: 'Chinese characters',
  heading: 'Chinese province characters quiz',
  body: (
    <>
      <p className="page-lead">
        China’s provinces each have a one-character short name, called <span lang="zh-Hans">简称</span> (jiǎnchēng). You see them on number
        plates, and in the names of railways and motorways.
      </p>
      <p>
        In the game, you read a name and find the place on the map, in two tries. Easy gives the full name (
        <span lang="zh-Hans">广东省</span>), and Advanced the short one alone (<span lang="zh-Hans">粤</span>).
      </p>
      <p className="page-buttons">
        <a className="button primary" href={`/${routeHash({ name: 'characters', scope: 'china' })}`}>
          Play Characters
        </a>
      </p>
      <h2 id="names">All the short names</h2>
      <p>Some places have two.</p>
      <div className="page-table" role="region" aria-labelledby="names" tabIndex={0}>
        <table>
          <thead>
            <tr>
              <th scope="col">Short name</th>
              <th scope="col">Place</th>
              <th scope="col">Where it comes from</th>
            </tr>
          </thead>
          <tbody>
            {china.units.flatMap((unit) =>
              shortNames(unit).map(({ char, pinyin, origin }) => (
                <tr key={`${unit.id}${char}`}>
                  <th scope="row" className="page-char">
                    <span lang="zh-Hans">{char}</span> {pinyin}
                  </th>
                  <td>
                    {nameOf(unit)}
                    <span className="page-local" lang="zh-Hans">
                      {unit.nameLocal}
                    </span>
                  </td>
                  <td>{withChinese(origin)}</td>
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
      <p>
        <a href="/china">China</a> has the places’ capitals and figures, and the other games that ask about them.
      </p>
    </>
  ),
});

/** The outlines to try on the page: each easy to tell apart, none of them a plain box. */
const TO_GUESS = ['ISL', 'VNM', 'HRV', 'CUB', 'JPN', 'NZL'];

const outlines = ({ world }: SiteData): PublicPage => {
  const shown = TO_GUESS.map((id) => world.units.find((unit) => unit.id === id)!);
  return {
    path: 'country-outlines',
    type: 'WebPage',
    group: 'Quizzes',
    title: 'Country outline quiz: name it by its shape · EarthQuiz',
    description:
      'Can you name a country from its outline alone? A free quiz with five outlines a round and six guesses for each, for the whole world or China’s provinces.',
    name: 'Country outlines',
    heading: 'Country outline quiz',
    body: (
      <>
        <p className="page-lead">Can you name a country from its shape alone? Try these six.</p>
        <ul className="page-outlines">
          {shown.map((unit, index) => (
            <li key={unit.id}>
              <span aria-hidden="true">{index + 1}</span>
              <Outline unit={unit} label={`Outline ${index + 1}`} />
            </li>
          ))}
        </ul>
        <details>
          <summary className="button secondary">Answers</summary>
          <ol>
            {shown.map((unit) => (
              <li key={unit.id}>{nameOf(unit)}</li>
            ))}
          </ol>
        </details>
        <h2>The game: Silhouette</h2>
        <p>
          A round is five outlines, with six guesses for each. A wrong guess tells you how far away the mystery place is, and an arrow points
          the way. Guess a neighbour, and its outline is drawn next to the mystery one.
        </p>
        <p>Outlines are all drawn to fill the same space, so size is no clue: a small island can look as big as Russia.</p>
        <p className="page-buttons">
          <a className="button secondary" href={`/${routeHash({ name: 'silhouette', scope: 'china' })}`}>
            Play China
          </a>
          <a className="button primary" href={`/${routeHash({ name: 'silhouette', scope: 'world' })}`}>
            Play the world
          </a>
        </p>
        <p className="page-small">
          Outlines: Natural Earth for the world; World Bank Official Boundaries for China. <a href="/about">About EarthQuiz</a> says how borders
          are drawn.
        </p>
      </>
    ),
  };
};

/** Pairs where the bigger one may surprise: [the bigger, the smaller]. A test checks each against the data. */
export const SURPRISES: { areaKm2: Array<[string, string]>; population: Array<[string, string]> } = {
  areaKm2: [
    ['IND', 'GRL'],
    ['MDG', 'DEU'],
    ['JPN', 'ITA'],
  ],
  population: [
    ['BGD', 'RUS'],
    ['VNM', 'DEU'],
    ['UGA', 'CAN'],
  ],
};

const Ranking = ({ id, heading, column, places, value }: { id: string; heading: string; column: string; places: GeoUnitRecord[]; value: (unit: GeoUnitRecord) => string }) => (
  <>
    <h2 id={id}>{heading}</h2>
    <div className="page-table" role="region" aria-labelledby={id} tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col" className="num">
              #
            </th>
            <th scope="col">Country</th>
            <th scope="col" className="num">
              {column}
            </th>
          </tr>
        </thead>
        <tbody>
          {places.map((unit, index) => (
            <tr key={unit.id}>
              <td className="num">{index + 1}</td>
              <th scope="row">{nameOf(unit)}</th>
              <td className="num">{value(unit)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </>
);

const bigger = ({ world }: SiteData): PublicPage => {
  const name = (id: string): string => nameOf(world.units.find((unit) => unit.id === id)!);
  const [land, people] = [top(world.units, 'areaKm2', 10), top(world.units, 'population', 10)];
  return {
    path: 'which-is-bigger',
    type: 'WebPage',
    group: 'Quizzes',
    title: 'Which country is bigger? A quiz · EarthQuiz',
    description:
      'Two countries, one question: which has more people, or the larger area? A free quiz, with the ten largest countries and the ten with the most people.',
    name: 'Which is bigger?',
    heading: 'Which country is bigger?',
    body: (
      <>
        <p className="page-lead">
          Two places, one question: which has more people, or the larger area? Size Off keeps asking until you get one wrong.
        </p>
        <p className="page-buttons">
          <a className="button secondary" href={`/${routeHash({ name: 'bigger', scope: 'china' })}`}>
            Play China
          </a>
          <a className="button primary" href={`/${routeHash({ name: 'bigger', scope: 'world' })}`}>
            Play the world
          </a>
        </p>
        <h2>Bigger than you’d think</h2>
        <ul>
          {SURPRISES.areaKm2.map(([more, less]) => (
            <li key={more}>
              {name(more)} is larger than {name(less)}.
            </li>
          ))}
          {SURPRISES.population.map(([more, less]) => (
            <li key={more}>
              {name(more)} has more people than {name(less)}.
            </li>
          ))}
        </ul>
        <p>The game never asks about two places that are nearly the same size: one is always at least a fifth bigger.</p>
        <Ranking id="area" heading="The ten largest countries" column="Area, km²" places={land} value={(unit) => formatNumber(unit.areaKm2.value)} />
        <Ranking id="people" heading="The ten with the most people" column="People" places={people} value={(unit) => formatNumber(unit.population.value)} />
        <WorldSources data={world} places={[...new Set([...land, ...people])]} map={false} />
      </>
    ),
  };
};

export const otherQuizzes = (data: SiteData): PublicPage[] => [characters(data), outlines(data), bigger(data)];
