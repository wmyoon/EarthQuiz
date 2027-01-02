// The tables of places, with their capitals and figures, and where the figures come from.
import type { ReactNode } from 'react';
import { formatNumber } from '../lib/strings';
import type { GeoUnitRecord } from '../types';
import { inText, listed, nameOf, pathOf, rankOf, type ScopeData } from './data';
import { ALSO } from './notes';

/** A place's name, as a link to its own page where it has one. */
export const PlaceName = ({ unit, inSentence }: { unit: GeoUnitRecord; inSentence?: boolean }) => {
  const [path, name] = [pathOf(unit), inSentence ? inText(unit) : nameOf(unit)];
  return path ? <a href={`/${path}`}>{name}</a> : <>{name}</>;
};

/** A place's capital, and any other that the quiz takes. The longest only fits a phone's column if it can break. */
export const Capital = ({ unit }: { unit: GeoUnitRecord }) => (
  <>
    {unit.capitalPrimary}
    {ALSO[unit.id] ? <span className="page-local">or {listed(ALSO[unit.id], 'or').replace('Jayawardenepura', 'Jaya\u00adwardene\u00adpura')}</span> : null}
  </>
);

/** The line above a table that has any of those. */
export const AlsoAccepted = ({ places }: { places: GeoUnitRecord[] }) =>
  places.some(({ id }) => ALSO[id]) ? (
    <p>
      Where more than one capital is given, EarthQuiz accepts any of them.
      {places.some(({ id }) => id === 'ISR') ? ' The status of Jerusalem is contested.' : ''}
    </p>
  ) : null;

/** A heading and the table under it, which takes its name from the heading. */
export const PlaceTable = ({ id, heading, first, places, children }: { id: string; heading: string; first: string; places: GeoUnitRecord[]; children?: ReactNode }) => (
  <>
    <h2 id={id}>{heading}</h2>
    {children}
    {/* Focusable, so that a screen too narrow for the table can scroll it by keyboard. */}
    <div className="page-table" role="region" aria-labelledby={id} tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col">{first}</th>
            <th scope="col">Capital</th>
            <th scope="col" className="num">
              People
            </th>
            <th scope="col" className="num">
              Area, km²
            </th>
          </tr>
        </thead>
        <tbody>
          {places.map((unit) => (
            <tr key={unit.id}>
              <th scope="row">
                <PlaceName unit={unit} />
                {unit.nameLocal ? (
                  <span className="page-local" lang="zh-Hans">
                    {unit.nameLocal}
                  </span>
                ) : null}
              </th>
              <td>
                <Capital unit={unit} />
              </td>
              <td className="num">{formatNumber(unit.population.value)}</td>
              <td className="num">{formatNumber(unit.areaKm2.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </>
);

/** The places with the most people, or the most land, first. `all` are the ones they're ranked among. */
export const Ranking = ({ id, heading, first, of, places, all }: { id: string; heading: string; first: string; of: 'population' | 'areaKm2'; places: GeoUnitRecord[]; all: GeoUnitRecord[] }) => (
  <>
    <h2 id={id}>{heading}</h2>
    <div className="page-table" role="region" aria-labelledby={id} tabIndex={0}>
      <table>
        <thead>
          <tr>
            <th scope="col" className="num">
              #
            </th>
            <th scope="col">{first}</th>
            <th scope="col" className="num">
              {of === 'population' ? 'People' : 'Area, km²'}
            </th>
          </tr>
        </thead>
        <tbody>
          {places.map((unit) => (
            <tr key={unit.id}>
              <td className="num">{rankOf(unit, all, of)}</td>
              <th scope="row">
                <PlaceName unit={unit} />
              </th>
              <td className="num">{formatNumber(unit[of].value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </>
);

const OpenStreetMap = () => <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>;

/** Where the World's accurate outlines come from (public/data/outlines/LICENSE.txt). */
export const OutlineSources = () => (
  <>
    © <OpenStreetMap />, U.S. Department of State, FieldMaps
  </>
);

/** And of China's. */
export const ChinaOutlineSources = () => (
  <>
    World Bank Official Boundaries for China, with Beijing, Tianjin, Shanghai, Hong Kong and Macau © <OpenStreetMap />
  </>
);

/** What a page shows of them, for its line of sources. */
type Shown = 'people' | 'area' | 'map' | 'outline';
const EVERYTHING: Shown[] = ['people', 'area', 'map'];

/** Where the World's figures and map come from: the year most of the populations are for, and any others by name. */
export const WorldSources = ({ data, places, shown = EVERYTHING }: { data: ScopeData; places: GeoUnitRecord[]; shown?: Shown[] }) => {
  const years = new Map<string, string[]>();
  for (const unit of places) {
    const year = unit.population.refDate.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), nameOf(unit)]);
  }
  const [[year], ...others] = [...years].sort((a, b) => b[1].length - a[1].length);
  const corrected = places.filter((unit) => data.facts.get(unit.id)?.area.source).length;
  const areas = corrected === places.length ? 'CIA World Factbook' : `World Bank${corrected ? ', with some figures corrected from the CIA World Factbook' : ''}`;
  const map = shown.includes('map');
  return (
    <p className="page-small">
      {shown.includes('people') ? `People: World Bank, ${year}${others.length ? ` (${others.map(([other, names]) => `${other} for ${names.join(' and ')}`).join('; ')})` : ''}. ` : ''}
      {shown.includes('area') ? `Area: ${areas}. ` : ''}
      {map ? 'Map: Natural Earth' : ''}
      {map && places.some((unit) => unit.id === 'MCO') ? (
        <>
          ; Monaco © <OpenStreetMap />
        </>
      ) : null}
      {map ? '. ' : ''}
      {shown.includes('outline') ? (
        <>
          Outline: <OutlineSources />.{' '}
        </>
      ) : null}
      <a href="/about">About EarthQuiz</a> says more{map ? ', and how borders are drawn' : ''}.
    </p>
  );
};

/** The places of China whose outlines are OpenStreetMap's (scripts/add-china-outlines.mjs, add-macau-outline.mjs). */
const CITIES = ['CN-BJ', 'CN-TJ', 'CN-SH', 'CN-HK', 'CN-MO'];

/** The same for China's, or for one place of it. */
export const ChinaSources = ({ unit, shown = EVERYTHING }: { unit?: GeoUnitRecord; shown?: Shown[] }) => {
  const apart = unit && /^CN-(HK|MO)$/.test(unit.id);
  const people = !unit ? 'official figures for the end of 2025; the mainland’s are rounded to the nearest 10,000' : apart ? 'the official figure for the end of 2025' : 'China’s National Bureau of Statistics, for the end of 2025';
  const area = !unit ? 'official figures, most of them from China’s National Bureau of Statistics' : apart ? 'the official figure' : 'China’s National Bureau of Statistics';
  return (
    <p className="page-small">
      {shown.includes('people') ? `People: ${people}. ` : ''}
      {shown.includes('area') ? `Area: ${area}. ` : ''}
      {shown.includes('map') ? (
        <>
          Map: World Bank Official Boundaries
          .{' '}
          {unit && CITIES.includes(unit.id) ? (
            <>
              Outline: © <OpenStreetMap />.{' '}
            </>
          ) : null}
        </>
      ) : null}
      <a href="/about">About EarthQuiz</a> says more.
    </p>
  );
};
