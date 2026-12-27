// Learn › Tables (#/learn/{scope}/tables): the study tables, for both scopes (Phase 3b). Read-only:
// the capitals (in China with the short names, data/china-abbreviations.ts) and the area / population figures, from
// the registry, with their reference dates.
// Shown inside Learn, under its Map / Tables switch (WM, 8 Dec 2026: Tables was a tab of its own).
//
// Phase 4 (WM, 6 Dec 2026): the column headings sort the table (tap again to reverse; aria-sort says
// which way), replacing the "Largest area first" / "Most people first" buttons. The labelled map is gone
// (too cluttered on a phone): each name links to its place on Learn's map instead. The table fills the
// screen above the tab bar and scrolls inside itself, so the page never scrolls.
import { useMemo, useState } from 'react';
import { routeHash } from '../app/router';
import { CHINA_ABBREVIATIONS } from '../data/china-abbreviations';
import { areaFigure, areaUnit } from '../lib/measure';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { GeoScope, GeoUnitRecord } from '../types';
import { useMeasure } from '../ui/measure';

export type Table = 'capitals' | 'ranks';
export type SortKey = 'name' | 'capital' | 'area' | 'population';
export type Sort = { key: SortKey; dir: 'asc' | 'desc' };

export const TABLES: Array<{ id: Table; label: string; name: string }> = [
  { id: 'capitals', label: 'Capitals', name: 'Capitals' },
  // Shorter on screen, so the choice fits beside Learn's Map / Tables switch.
  { id: 'ranks', label: 'Area & population', name: 'Area and population' },
];

const UNIT_HEADING: Record<GeoScope, string> = { world: 'Country / territory', china: 'Province / Division' };
export const TABLES_TITLE: Record<GeoScope, string> = { world: 'World study tables', china: 'China study tables' };
const DEFAULT_SORT: Record<Table, Sort> = { capitals: { key: 'name', dir: 'asc' }, ranks: { key: 'area', dir: 'desc' } };

const refDates = (values: string[]): string => [...new Set(values)].sort().join(', ') || 'n/a';

/** China: the one-character short names, large, with how to say them and where they come from (WM, 11 Dec 2026). */
const ShortNames = ({ id }: { id: string }) => {
  const abbr = CHINA_ABBREVIATIONS[id];
  if (!abbr) return <>–</>;
  return (
    <>
      <strong lang="zh-Hans" className="table-char">
        {abbr.names.map((n) => n.char).join(' / ')}
      </strong>
      <span>{abbr.names.map((n) => n.pinyin).join(' / ')}</span>
      {abbr.origin ? <span>{abbr.origin}</span> : null}
      {abbr.longForm ? (
        <span>
          <span lang="zh-Hans">{abbr.longForm}</span> ({abbr.names[0].char} on plates)
        </span>
      ) : null}
    </>
  );
};

const CJK = /\p{Script=Han}/u;

const name = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);

/** Sorted copy. Ties fall back to the name, so the order is stable whatever the source order. */
export const sortUnits = (units: GeoUnitRecord[], { key, dir }: Sort): GeoUnitRecord[] => {
  const sign = dir === 'asc' ? 1 : -1;
  const by = (a: GeoUnitRecord, b: GeoUnitRecord): number => {
    if (key === 'area') return a.areaKm2.value - b.areaKm2.value;
    if (key === 'population') return a.population.value - b.population.value;
    if (key === 'capital') return a.capitalPrimary.localeCompare(b.capitalPrimary);
    return name(a).localeCompare(name(b));
  };
  return [...units].sort((a, b) => sign * by(a, b) || name(a).localeCompare(name(b)));
};

/** Tapping the sorted column reverses it; another column starts A–Z for words, largest first for numbers. */
export const nextSort = (current: Sort, key: SortKey): Sort =>
  current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'area' || key === 'population' ? 'desc' : 'asc' };

const SortHeading = ({ label, column, sort, onSort, numeric = false }: { label: string; column: SortKey; sort: Sort; onSort: (key: SortKey) => void; numeric?: boolean }) => {
  const active = sort.key === column;
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={numeric ? 'num' : undefined}>
      <button type="button" className="sort-heading" onClick={() => onSort(column)}>
        {label}
        <span className="sort-mark" aria-hidden="true">
          {active ? (sort.dir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
};

/** The chosen table, sortable by its headings; it fills the space it is given and scrolls inside itself. */
export const StudyTables = ({ scope, units, table }: { scope: GeoScope; units: GeoUnitRecord[]; table: Table }) => {
  const measure = useMeasure();
  const [sorts, setSorts] = useState<Record<Table, Sort>>(DEFAULT_SORT);
  const sort = sorts[table];
  const onSort = (key: SortKey): void => setSorts((all) => ({ ...all, [table]: nextSort(all[table], key) }));
  const rows = useMemo(() => sortUnits(units, sort), [units, sort]);
  const placeLink = (unit: GeoUnitRecord) => (
    <a href={routeHash({ name: 'learn', scope, place: unit.id })}>
      <strong>{name(unit)}</strong>
      {unit.nameLocal ? (
        <span lang="zh-Hans" className="table-name">
          {unit.nameLocal}
        </span>
      ) : null}
    </a>
  );
  const tableName = TABLES.find((t) => t.id === table)!.name;

  return (
    <section className="stats-panel" aria-labelledby="table-heading">
      <h2 id="table-heading" className="sr-only">
        {tableName}
      </h2>
      {/* Focusable, so the scrolling table can be scrolled by keyboard in every browser (Gate 2, R12-4). */}
      <div className="stats-table-wrap" tabIndex={0} role="region" aria-label={`${tableName} table`}>
        {table === 'capitals' ? (
          <table className={scope === 'china' ? 'stats-table capitals-table with-short-names' : 'stats-table capitals-table'}>
            <thead>
              <tr>
                <SortHeading label={UNIT_HEADING[scope]} column="name" sort={sort} onSort={onSort} />
                {scope === 'china' ? (
                  <th scope="col" lang="zh-Hans">
                    简称
                  </th>
                ) : null}
                <SortHeading label="Capital" column="capital" sort={sort} onSort={onSort} />
              </tr>
            </thead>
            <tbody>
              {rows.map((unit) => (
                <tr key={unit.id}>
                  <td>{placeLink(unit)}</td>
                  {scope === 'china' ? (
                    <td>
                      <ShortNames id={unit.id} />
                    </td>
                  ) : null}
                  <td>
                    <strong>{unit.capitalPrimary}</strong>
                    {scope === 'china'
                      ? unit.capitalAliases.map((alias) =>
                          CJK.test(alias) ? (
                            <span key={alias} lang="zh-Hans" className="table-name">
                              {alias}
                            </span>
                          ) : (
                            <span key={alias}>{alias}</span>
                          ),
                        )
                      : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <table className="stats-table ranks-table">
            <thead>
              <tr>
                <th scope="col" className="num">
                  #
                </th>
                <SortHeading label={scope === 'china' ? 'Province' : 'Country'} column="name" sort={sort} onSort={onSort} />
                <SortHeading label={`Area ${areaUnit(measure)}`} column="area" sort={sort} onSort={onSort} numeric />
                <SortHeading label="People" column="population" sort={sort} onSort={onSort} numeric />
              </tr>
            </thead>
            <tbody>
              {rows.map((unit, index) => (
                <tr key={unit.id}>
                  <td className="num">{index + 1}</td>
                  <td>{placeLink(unit)}</td>
                  <td className="num">{areaFigure(unit.areaKm2.value, measure)}</td>
                  <td className="num">{formatNumber(unit.population.value)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {table === 'ranks' ? (
        <p className="stats-note">
          Area: {refDates(units.map((u) => u.areaKm2.refDate))}. People: {refDates(units.map((u) => u.population.refDate))}.
        </p>
      ) : null}
    </section>
  );
};
