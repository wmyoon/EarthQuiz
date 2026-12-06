// Learn › Tables (#/learn/{scope}/tables): the study tables, for both scopes. They used to sit on the
// China Classic intro only (Phase 3b moved them here and added World). Read-only: a labelled map, the
// capitals and the area / population rankings, each from the registry with its reference dates.
import { useEffect, useMemo, useRef, useState } from 'react';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';

type Table = 'capitals' | 'ranks' | 'map';
type SortMetric = 'area' | 'population';

const TABLES: Array<{ id: Table; label: string }> = [
  { id: 'capitals', label: 'Capitals' },
  { id: 'ranks', label: 'Area and population' },
  { id: 'map', label: 'Labelled map' },
];

const UNIT_HEADING: Record<GeoScope, string> = { world: 'Country / territory', china: 'Province / Division' };
const TITLE: Record<GeoScope, string> = { world: 'World study tables', china: 'China study tables' };

const mapLabel = (unit: GeoUnitRecord): string =>
  unit.nameLocal ? `${shortChineseName(unit.nameLocal)} ${shortEnglishName(unit.name)}` : shortEnglishName(unit.name);

const refDates = (values: string[]): string => [...new Set(values)].sort().join(', ') || 'n/a';

export const StudyTables = ({ scope, focusOnMount = false }: { scope: GeoScope; focusOnMount?: boolean }) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [table, setTable] = useState<Table>('capitals');
  const [sort, setSort] = useState<SortMetric>('area');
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

  const units = registry?.units ?? [];
  const capitals = useMemo(() => [...units].sort((a, b) => shortEnglishName(a.name).localeCompare(shortEnglishName(b.name))), [units]);
  const ranked = useMemo(
    () =>
      [...units].sort((a, b) =>
        sort === 'area'
          ? b.areaKm2.value - a.areaKm2.value || b.population.value - a.population.value
          : b.population.value - a.population.value || b.areaKm2.value - a.areaKm2.value,
      ),
    [units, sort],
  );

  return (
    <main className="app-shell learn study-tables">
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
      ) : table === 'capitals' ? (
        <section className="card stats-card" aria-labelledby="capitals-heading">
          <h2 id="capitals-heading">Capitals</h2>
          {/* Focusable, so the scrolling table can be scrolled by keyboard in every browser (Gate 2, R12-4). */}
          <div className="stats-table-wrap" tabIndex={0} role="region" aria-label="Capitals table">
            <table className="stats-table capitals-table">
              <thead>
                <tr>
                  <th scope="col">{UNIT_HEADING[scope]}</th>
                  <th scope="col">Capital</th>
                </tr>
              </thead>
              <tbody>
                {capitals.map((unit) => (
                  <tr key={unit.id}>
                    <td>
                      <strong>{shortEnglishName(unit.name)}</strong>
                      {unit.nameLocal ? <span lang="zh-Hans">{unit.nameLocal}</span> : null}
                    </td>
                    <td>
                      <strong>{unit.capitalPrimary}</strong>
                      {scope === 'china' && unit.capitalAliases.length > 0 ? <span>{unit.capitalAliases.join(', ')}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : table === 'ranks' ? (
        <section className="card stats-card" aria-labelledby="ranks-heading">
          <h2 id="ranks-heading">Area and population</h2>
          <div className="segmented" role="group" aria-label="Sort by">
            {(['area', 'population'] as SortMetric[]).map((metric) => (
              <button key={metric} type="button" className="chip-toggle" aria-pressed={sort === metric} onClick={() => setSort(metric)}>
                {metric === 'area' ? 'Largest area first' : 'Most people first'}
              </button>
            ))}
          </div>
          <div className="stats-table-wrap" tabIndex={0} role="region" aria-label="Area and population table">
            <table className="stats-table">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">{UNIT_HEADING[scope]}</th>
                  <th scope="col">Area (km²)</th>
                  <th scope="col">Population</th>
                </tr>
              </thead>
              <tbody>
                {ranked.map((unit, index) => (
                  <tr key={unit.id}>
                    <td>{index + 1}</td>
                    <td>
                      <strong>{shortEnglishName(unit.name)}</strong>
                      {unit.nameLocal ? <span lang="zh-Hans">{unit.nameLocal}</span> : null}
                    </td>
                    <td>{formatNumber(unit.areaKm2.value)}</td>
                    <td>{formatNumber(unit.population.value)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="map-help">
            Area reference dates: {refDates(units.map((u) => u.areaKm2.refDate))} · Population reference dates: {refDates(units.map((u) => u.population.refDate))}
          </p>
        </section>
      ) : (
        <section className="card stats-card" aria-labelledby="map-heading">
          <h2 id="map-heading">Labelled map</h2>
          <WorldMapPicker
            units={units}
            projection={scope === 'china' ? 'china' : 'world'}
            selectedPoint={null}
            onSelect={() => {
              // Read-only map.
            }}
            ariaLabel={scope === 'china' ? 'China province boundaries map' : 'World country boundaries map'}
            interactive={false}
            helpText="Zoom in to read the names: pinch, Ctrl+scroll or +/−; drag to pan."
            showUnitLabels
            unitLabelAccessor={mapLabel}
          />
        </section>
      )}
    </main>
  );
};
