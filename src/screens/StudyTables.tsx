// Learn › Tables (#/learn/{scope}/tables): the study tables, for both scopes (Phase 3b). Read-only:
// the capitals and the area / population figures, each from the registry with its reference dates.
//
// Phase 4 (WM, 6 Dec 2026): the column headings sort the table (tap again to reverse; aria-sort says
// which way), replacing the "Largest area first" / "Most people first" buttons. The labelled map is gone
// (too cluttered on a phone): each name links to its place on Learn's map instead. The table fills the
// screen above the tab bar and scrolls inside itself, so the page never scrolls.
import { useEffect, useMemo, useRef, useState } from 'react';
import { routeHash } from '../app/router';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';

type Table = 'capitals' | 'ranks';
export type SortKey = 'name' | 'capital' | 'area' | 'population';
export type Sort = { key: SortKey; dir: 'asc' | 'desc' };

const TABLES: Array<{ id: Table; label: string }> = [
  { id: 'capitals', label: 'Capitals' },
  { id: 'ranks', label: 'Area and population' },
];

const UNIT_HEADING: Record<GeoScope, string> = { world: 'Country / territory', china: 'Province / Division' };
const TITLE: Record<GeoScope, string> = { world: 'World study tables', china: 'China study tables' };
const DEFAULT_SORT: Record<Table, Sort> = { capitals: { key: 'name', dir: 'asc' }, ranks: { key: 'area', dir: 'desc' } };

const refDates = (values: string[]): string => [...new Set(values)].sort().join(', ') || 'n/a';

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

export const StudyTables = ({ scope, focusOnMount = false }: { scope: GeoScope; focusOnMount?: boolean }) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [table, setTable] = useState<Table>('capitals');
  const [sorts, setSorts] = useState<Record<Table, Sort>>(DEFAULT_SORT);
  const sort = sorts[table];
  const onSort = (key: SortKey): void => setSorts((all) => ({ ...all, [table]: nextSort(all[table], key) }));
  const heading = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let alive = true;
    setRegistry(null);
    loadRegistry(scope)
      .then((bundle) => alive && setRegistry(bundle))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);

  useEffect(() => {
    if (focusOnMount) heading.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  const units = useMemo(() => registry?.units ?? [], [registry]);
  const rows = useMemo(() => sortUnits(units, sort), [units, sort]);
  const placeLink = (unit: GeoUnitRecord) => (
    <a href={routeHash({ name: 'learn', scope, place: unit.id })}>
      <strong>{name(unit)}</strong>
      {unit.nameLocal ? <span lang="zh-Hans">{unit.nameLocal}</span> : null}
    </a>
  );

  return (
    <main className="app-shell learn study-tables screen-fit">
      <h1 className="page-title" ref={heading} tabIndex={-1}>
        {TITLE[scope]}
      </h1>
      <div className="segmented" role="group" aria-label="Which table">
        {TABLES.map((item) => (
          <button key={item.id} type="button" className="chip-toggle" aria-pressed={table === item.id} onClick={() => setTable(item.id)}>
            {item.label}
          </button>
        ))}
      </div>

      {failed ? (
        <p className="card" role="alert">
          The data couldn’t be loaded. Check your connection and reload.
        </p>
      ) : !registry ? (
        <p className="card" aria-live="polite">
          Loading…
        </p>
      ) : (
        <section className="stats-panel" aria-labelledby="table-heading">
          <h2 id="table-heading" className="sr-only">
            {table === 'capitals' ? 'Capitals' : 'Area and population'}
          </h2>
          {/* Focusable, so the scrolling table can be scrolled by keyboard in every browser (Gate 2, R12-4). */}
          <div className="stats-table-wrap" tabIndex={0} role="region" aria-label={table === 'capitals' ? 'Capitals table' : 'Area and population table'}>
            {table === 'capitals' ? (
              <table className="stats-table capitals-table">
                <thead>
                  <tr>
                    <SortHeading label={UNIT_HEADING[scope]} column="name" sort={sort} onSort={onSort} />
                    <SortHeading label="Capital" column="capital" sort={sort} onSort={onSort} />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((unit) => (
                    <tr key={unit.id}>
                      <td>{placeLink(unit)}</td>
                      <td>
                        <strong>{unit.capitalPrimary}</strong>
                        {scope === 'china' && unit.capitalAliases.length > 0 ? <span>{unit.capitalAliases.join(', ')}</span> : null}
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
                    <SortHeading label="Area km²" column="area" sort={sort} onSort={onSort} numeric />
                    <SortHeading label="People" column="population" sort={sort} onSort={onSort} numeric />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((unit, index) => (
                    <tr key={unit.id}>
                      <td className="num">{index + 1}</td>
                      <td>{placeLink(unit)}</td>
                      <td className="num">{formatNumber(unit.areaKm2.value)}</td>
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
      )}
    </main>
  );
};
