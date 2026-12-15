// The places a quiz asks about, with their capitals and figures, and where the figures come from.
import type { ReactNode } from 'react';
import { formatNumber } from '../lib/strings';
import type { GeoUnitRecord } from '../types';
import { nameOf, type ScopeData } from './data';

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
                {nameOf(unit)}
                {unit.nameLocal ? (
                  <span className="page-local" lang="zh-Hans">
                    {unit.nameLocal}
                  </span>
                ) : null}
              </th>
              <td>{unit.capitalPrimary}</td>
              <td className="num">{formatNumber(unit.population.value)}</td>
              <td className="num">{formatNumber(unit.areaKm2.value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  </>
);

const OpenStreetMap = () => <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>;

/** Where the World's figures and map come from: the year most of the populations are for, and any others by name. */
export const WorldSources = ({ data, places, map = true }: { data: ScopeData; places: GeoUnitRecord[]; map?: boolean }) => {
  const years = new Map<string, string[]>();
  for (const unit of places) {
    const year = unit.population.refDate.slice(0, 4);
    years.set(year, [...(years.get(year) ?? []), nameOf(unit)]);
  }
  const [[year], ...others] = [...years].sort((a, b) => b[1].length - a[1].length);
  const corrected = places.some((unit) => data.facts.get(unit.id)?.area.source);
  return (
    <p className="page-small">
      People: World Bank, {year}
      {others.length ? ` (${others.map(([other, names]) => `${other} for ${names.join(' and ')}`).join('; ')})` : ''}. Area: World Bank
      {corrected ? ', with some figures corrected from the CIA World Factbook' : ''}.
      {map ? ' Map: Natural Earth' : ''}
      {map && places.some((unit) => unit.id === 'MCO') ? (
        <>
          ; Monaco © <OpenStreetMap />
        </>
      ) : null}
      {map ? '.' : ''} <a href="/about">About EarthQuiz</a> says more{map ? ', and how borders are drawn' : ''}.
    </p>
  );
};

export const ChinaSources = () => (
  <p className="page-small">
    People: the 2020 census, and official 2020 figures for Hong Kong, Macau and Taiwan. Area: official figures, most of them from China’s
    National Bureau of Statistics. Map: World Bank Official Boundaries; Macau © <OpenStreetMap />. <a href="/about">About EarthQuiz</a> says
    more.
  </p>
);
