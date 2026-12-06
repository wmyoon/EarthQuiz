// Learn: browse without a score. Tap a place on the globe (World) or the Albers map (China), or pick it
// from the searchable list (the keyboard and screen-reader path), to see its outline, capital, size,
// neighbours and a few sourced facts. Every place has its own link: #/learn/world/FRA.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { OutlinePreview } from '../components/OutlinePreview';
import { FactsFile, loadFacts } from '../data/facts';
import { placeFacts } from '../engine/facts';
import { unitAtPoint } from '../engine/questions';
import { isPointInsideGeometry } from '../lib/geo';
import { loadRegistry } from '../lib/registry';
import { equalsAlias, formatNumber, normalizeGuess, shortChineseName, shortEnglishName } from '../lib/strings';
import { LocationSurface } from '../surfaces/LocationSurface';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';

type LearnProps = { scope: GeoScope; place?: string; onNavigate: (route: Route) => void };

const SCOPE_TITLE: Record<GeoScope, string> = { world: 'World countries', china: 'China’s provinces' };

const matches = (unit: GeoUnitRecord, query: string): boolean => {
  const q = normalizeGuess(query);
  if (!q) return true;
  const names = [unit.name, shortEnglishName(unit.name), unit.nameLocal ?? '', ...unit.aliases, unit.capitalPrimary];
  return names.some((name) => normalizeGuess(name).includes(q)) || equalsAlias(query, names);
};

export const Learn = ({ scope, place, onNavigate }: LearnProps) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [facts, setFacts] = useState<FactsFile | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [pickNote, setPickNote] = useState('');
  const [browseAll, setBrowseAll] = useState(false);
  const detailHeading = useRef<HTMLHeadingElement | null>(null);
  const focusDetail = useRef(false);
  const showDetail = useRef(false);

  useEffect(() => {
    let alive = true;
    Promise.all([loadRegistry(scope), loadFacts(scope)])
      .then(([bundle, file]) => {
        if (!alive) return;
        setRegistry(bundle);
        setFacts(file);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);

  const byId = useMemo(() => new Map((registry?.units ?? []).map((unit) => [unit.id, unit])), [registry]);
  const selected = place ? byId.get(place) ?? null : null;
  // Stable object: a new one each render would restart the globe's fly-to on every render.
  const reveal = useMemo(() => (selected ? { target: selected, targetPoint: selected.labelPoint, score: 0 } : null), [selected]);
  const nameOf = (id: string): string => shortEnglishName(byId.get(id)?.name ?? id);
  const select = (id: string, fromList: boolean): void => {
    focusDetail.current = fromList;
    showDetail.current = !fromList;
    onNavigate({ name: 'learn', scope, place: id });
  };

  useEffect(() => {
    if (selected && focusDetail.current) {
      focusDetail.current = false;
      detailHeading.current?.focus();
    } else if (selected && showDetail.current) {
      // A map tap on a phone: the details are below the map, so bring them up (Phase 3e: "a tap looked
      // like it did nothing").
      showDetail.current = false;
      const box = detailHeading.current?.getBoundingClientRect();
      if (box && box.top > window.innerHeight * 0.7) {
        const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        detailHeading.current?.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
      }
    }
  }, [selected]);

  const listed = useMemo(() => (registry ? registry.units.filter((unit) => matches(unit, query)) : []), [registry, query]);
  const placeFact = selected && facts ? facts.units.find((f) => f.id === selected.id) ?? null : null;
  // The capital is already in the panel above; the other lines add something.
  const lines = placeFact && facts ? placeFacts(placeFact, facts, nameOf).filter((line) => !line.text.startsWith('Capital:')) : [];
  const neighbours = (placeFact?.neighbours ?? []).filter((n) => !n.id.startsWith('ctx:') && byId.has(n.id));

  return (
    <main className="app-shell learn">
      <header className="page-head">
        <h1 className="page-title">{SCOPE_TITLE[scope]}</h1>
        <p className="meta">No score here: tap any place, or search the list, to see its outline, capital, size and neighbours.</p>
      </header>

      {failed ? (
        <section className="card" role="alert">
          <p>Couldn’t load the maps. Check the connection and reload.</p>
        </section>
      ) : !registry ? (
        <section className="card" aria-live="polite">
          <p>Loading {SCOPE_TITLE[scope].toLowerCase()}…</p>
        </section>
      ) : (
        <section className="layout-grid learn-grid">
          <article className="card quiz-card">
            <LocationSurface
              scope={scope}
              units={registry.units}
              contextGeometries={registry.contextLand?.map((land) => land.geometry)}
              guess={null}
              onGuess={(point) => {
                const unit = unitAtPoint(point, registry.units);
                if (unit) {
                  setPickNote('');
                  select(unit.id, false);
                } else {
                  const land = registry.contextLand?.some((item) => isPointInsideGeometry(point, item.geometry));
                  // Context land (disputed or non-quizzable) is never named or described (neutrality).
                  setPickNote(land ? 'That area isn’t part of this quiz.' : 'That’s open water: try a little closer to land.');
                }
              }}
              reveal={reveal}
              browse
              ariaLabel={`Map of ${SCOPE_TITLE[scope]}. Choose a place to learn about it.`}
              helpText="Tap a place to learn about it. Pinch, Ctrl+scroll or +/− to zoom; drag to pan."
            />

            <p className="pick-note" role="status">
              {pickNote}
            </p>

            {selected ? (
              <section className="place-detail" aria-labelledby="place-heading">
                <h2 id="place-heading" ref={detailHeading} tabIndex={-1}>
                  {shortEnglishName(selected.name)}
                  {selected.nameLocal ? (
                    <span lang="zh-Hans" className="cjk place-local">
                      {' '}
                      {shortChineseName(selected.nameLocal)}
                    </span>
                  ) : null}
                </h2>
                <div className="place-body">
                  <OutlinePreview geometry={selected.outlineGeometry ?? selected.geometry} label={`Outline of ${shortEnglishName(selected.name)}`} compact />
                  <dl className="place-facts">
                    <div>
                      <dt>Capital</dt>
                      <dd>{selected.capitalPrimary}</dd>
                    </div>
                    <div>
                      <dt>Population</dt>
                      <dd>
                        {formatNumber(selected.population.value)} <small>({selected.population.refDate.slice(0, 4)})</small>
                      </dd>
                    </div>
                    <div>
                      <dt>Area</dt>
                      <dd>{formatNumber(selected.areaKm2.value)} km²</dd>
                    </div>
                    <div>
                      <dt>Region</dt>
                      <dd>{scope === 'china' ? `${selected.regionHint} region` : selected.regionHint}</dd>
                    </div>
                  </dl>
                </div>
                {neighbours.length ? (
                  <div className="neighbours">
                    <h3>Neighbours</h3>
                    <ul>
                      {neighbours.map((n) => (
                        <li key={n.id}>
                          <button type="button" className="text-button" onClick={() => select(n.id, true)}>
                            {nameOf(n.id)}
                          </button>
                          {n.kind !== 'land' && n.via ? <small> (by the {n.via})</small> : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {lines.length ? (
                  <ul className="fact-lines">
                    {lines.map((line) => (
                      <li key={line.text}>
                        {line.text} <small className="source">Source: {line.source}</small>
                      </li>
                    ))}
                  </ul>
                ) : null}
              </section>
            ) : (
              <p className="place-empty">Choose a place on the map or in the list.</p>
            )}
          </article>

          <aside className={`card side-card learn-list${query ? ' has-query' : ''}${browseAll ? ' show-all' : ''}`} aria-label={`All ${SCOPE_TITLE[scope].toLowerCase()}`}>
            <label className="setup-group">
              <span className="setup-label">Search</span>
              <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Name or capital" />
            </label>
            <p className="meta" aria-live="polite">
              {listed.length} of {registry.units.length}
            </p>
            {/* Phones: the A–Z list stays folded until you search or ask for it (it was 13 screens long). */}
            {!query ? (
              <button type="button" className="text-button learn-browse" aria-expanded={browseAll} onClick={() => setBrowseAll((v) => !v)}>
                {browseAll ? 'Hide the A–Z list' : `Browse all ${registry.units.length}, A–Z`}
              </button>
            ) : null}
            <ul className="place-list">
              {listed.map((unit) => (
                <li key={unit.id}>
                  <button
                    type="button"
                    className={unit.id === selected?.id ? 'place-option active' : 'place-option'}
                    aria-current={unit.id === selected?.id ? 'true' : undefined}
                    onClick={() => select(unit.id, true)}
                  >
                    {shortEnglishName(unit.name)}
                    {unit.nameLocal ? (
                      <span lang="zh-Hans" className="cjk">
                        {' '}
                        {shortChineseName(unit.nameLocal)}
                      </span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </aside>
        </section>
      )}
    </main>
  );
};
