// Learn: browse without a score. Tap a place on the globe (World) or the Albers map (China), or search
// or pick it from the A–Z list (the keyboard and screen-reader path), to see its outline, capital, size,
// neighbours and a few sourced facts. Every place has its own link: #/learn/world/FRA.
//
// Phase 4 (WM, 6 Dec 2026: phone only, no vertical scrolling): search at the top, the map fills the
// middle, and the chosen place is named in a strip under it (tap to name: this replaced the cluttered
// labelled map), with its details as three cards side by side (Overview, Neighbours, Facts) that swipe.
//
// Learn › Tables (WM, 8 Dec 2026: Tables was a tab of its own): a Map / Tables switch heads the screen,
// and #/learn/{scope}/tables shows the study tables in the space the map uses.
//
// Learn opens behind a short window that says how to use it (WM, 26 Dec 2026), as a game does, until its "Skip this
// screen next time" is ticked or Settings switches it off. Never over a place: one opened from an answer or a link
// is what was asked for, and is shown at once.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMeasure } from '../ui/measure';
import { SheetButton } from '../ui/Sheet';
import { PageIntro, skipsStart } from '../ui/StartScreen';
import { howLearn } from '../app/howToPlay';
import { Route, routeHash } from '../app/router';
import { PlaceOutline } from '../components/OutlinePreview';
import { FactsFile, loadFacts } from '../data/facts';
import { placeFacts } from '../engine/facts';
import { unitAtPoint } from '../engine/questions';
import { isPointInsideGeometry } from '../lib/geo';
import { areaText, inMeasure } from '../lib/measure';
import { loadRegistry } from '../lib/registry';
import { loadSettings, saveSettings } from '../store/progress';
import { mainlandPlaceAt, smallPlaceAt } from '../lib/smallPlaces';
import { equalsAlias, formatNumber, normalizeGuess, shortChineseName, shortEnglishName } from '../lib/strings';
import { LocationSurface } from '../surfaces/LocationSurface';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';
import { regionLabel, regionsOf } from '../engine/pinpoint';
import { StudyTables, Table, TABLES, TABLES_TITLE } from './StudyTables';

type LearnProps = { scope: GeoScope; place?: string; view?: 'tables'; onNavigate: (route: Route) => void };

const SCOPE_TITLE: Record<GeoScope, string> = { world: 'World countries', china: 'China’s provinces' };

/** The most an outline takes of the overview card: its height inside the card, and a width that leaves the facts room on a small phone. */
const OUTLINE_ROOM = { width: 132, height: 122 };

const matches = (unit: GeoUnitRecord, query: string): boolean => {
  const q = normalizeGuess(query);
  if (!q) return true;
  const names = [unit.name, shortEnglishName(unit.name), unit.nameLocal ?? '', ...unit.aliases, unit.capitalPrimary];
  return names.some((name) => normalizeGuess(name).includes(q)) || equalsAlias(query, names);
};

/**
 * True while Learn is on the screen. World / 中国 draws it anew (Root keys it by map), and the window just put away
 * must not come back for that: it is for opening Learn, not for moving about in it.
 */
let inLearn = false;

export const Learn = ({ scope, place, view, onNavigate }: LearnProps) => {
  const tables = view === 'tables';
  const measure = useMeasure();
  // The window that says how to use Learn: decided once, as Learn opens. Not over a place (opened from an answer or a
  // link), not when switched off, and not for the other map's Learn opened from this one.
  const [intro, setIntro] = useState(() => !inLearn && !place && !skipsStart('learn'));
  useEffect(() => {
    inLearn = true;
    return () => {
      inLearn = false;
    };
  }, []);
  // The table last chosen, and which side of the switch was last up: the Learn tab comes back to them.
  const [table, setTable] = useState<Table>(() => loadSettings().learnTable ?? 'capitals');
  const chooseTable = (next: Table): void => {
    setTable(next);
    saveSettings({ learnTable: next });
  };
  // Every capital marked, or only the chosen place's (WM, 21 Dec 2026). Kept, like the table.
  const [allCapitals, setAllCapitals] = useState(() => loadSettings().learnCapitals ?? false);
  const switchCapitals = (): void => {
    setAllCapitals(!allCapitals);
    saveSettings({ learnCapitals: !allCapitals });
  };
  useEffect(() => {
    const shown = tables ? 'tables' : 'map';
    // The map is where Learn starts: nothing is written for someone who has only ever seen it.
    if ((loadSettings().learnView ?? 'map') !== shown) saveSettings({ learnView: shown });
  }, [tables]);
  // The Map side of the switch goes back to the place last shown.
  const [lastPlace, setLastPlace] = useState(place);
  if (place && place !== lastPlace) setLastPlace(place);
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [facts, setFacts] = useState<FactsFile | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [pickNote, setPickNote] = useState('');
  const detailHeading = useRef<HTMLHeadingElement | null>(null);
  const focusDetail = useRef(false);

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
  // The capitals on the map: the chosen place's last (drawn on top) and named; the others only with the switch on.
  const capitals = useMemo(() => {
    const placed = (facts?.units ?? []).filter((f) => f.capitalPoint);
    const chosen = placed.find((f) => f.id === selected?.id);
    const others = allCapitals ? placed.filter((f) => f !== chosen).map((f) => ({ id: f.id, point: f.capitalPoint! })) : [];
    return chosen && selected ? [...others, { id: chosen.id, point: chosen.capitalPoint!, name: selected.capitalPrimary }] : others;
  }, [facts, selected, allCapitals]);
  const nameOf = (id: string): string => shortEnglishName(byId.get(id)?.name ?? id);
  const select = (id: string, fromList: boolean): void => {
    focusDetail.current = fromList;
    onNavigate({ name: 'learn', scope, place: id });
  };

  useEffect(() => {
    if (selected && focusDetail.current) {
      focusDetail.current = false;
      detailHeading.current?.focus();
    }
    // A new place starts on its Overview card.
    cardsRef.current?.scrollTo({ left: 0 });
  }, [selected]);

  // The map gets exactly the height left between the search row and the place panel.
  const slotRef = useRef<HTMLDivElement | null>(null);
  const cardsRef = useRef<HTMLDivElement | null>(null);
  const [mapHeight, setMapHeight] = useState<number | undefined>(undefined);
  useLayoutEffect(() => {
    const slot = slotRef.current;
    if (!slot) return undefined;
    const measure = (): void => {
      const drawing = slot.querySelector<HTMLElement>('.globe-canvas, .world-map, .globe-placeholder');
      const surface = slot.firstElementChild as HTMLElement | null;
      if (!drawing || !surface) return;
      // getBoundingClientRect, not offsetHeight: the flat map is an <svg>, which has no offsetHeight (it
      // came out NaN, so the flat map never got the height and stayed a short 2:1 strip).
      const chrome = surface.getBoundingClientRect().height - drawing.getBoundingClientRect().height;
      const next = Math.max(140, Math.floor(slot.clientHeight - chrome));
      setMapHeight((prev) => (prev === next ? prev : next));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(slot);
    const mo = new MutationObserver(measure);
    mo.observe(slot, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      mo.disconnect();
    };
  }, [registry, tables]);

  const listed = useMemo(() => (registry ? registry.units.filter((unit) => matches(unit, query)) : []), [registry, query]);
  const placeFact = selected && facts ? facts.units.find((f) => f.id === selected.id) ?? null : null;
  // The capital is already in the panel above; the other lines add something.
  const lines = placeFact && facts ? placeFacts(placeFact, facts, nameOf).filter((line) => !line.text.startsWith('Capital:')) : [];
  const neighbours = (placeFact?.neighbours ?? []).filter((n) => !n.id.startsWith('ctx:') && byId.has(n.id));

  const placeList = (close: () => void) => (
    <ul className="place-list">
      {listed.map((unit) => (
        <li key={unit.id}>
          <button
            type="button"
            className={unit.id === selected?.id ? 'place-option active' : 'place-option'}
            aria-current={unit.id === selected?.id ? 'true' : undefined}
            onClick={() => {
              close();
              setQuery('');
              select(unit.id, true);
            }}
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
  );

  // One row for both views, so switching never moves what is under it: Map / Tables, then the search
  // (Map) or the choice of table (Tables).
  const bar = (
    <div className="learn-bar">
      <nav className="seg learn-views" aria-label="Learn">
        <a href={routeHash({ name: 'learn', scope, place: lastPlace })} aria-current={tables ? undefined : 'page'}>
          Map
        </a>
        <a href={routeHash({ name: 'learn', scope, view: 'tables' })} aria-current={tables ? 'page' : undefined}>
          Tables
        </a>
      </nav>
      {!registry ? null : tables ? (
        <div className="seg learn-table-choice" role="group" aria-label="Which table">
          {TABLES.map((item) => (
            <button key={item.id} type="button" aria-pressed={table === item.id} onClick={() => chooseTable(item.id)}>
              {item.label}
            </button>
          ))}
        </div>
      ) : (
        <div className="learn-search">
          <label className="learn-search-field">
            <span className="sr-only">Search {SCOPE_TITLE[scope].toLowerCase()} by name or capital</span>
            <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search" />
          </label>
          <SheetButton label="A–Z" title={`All ${registry.units.length}, A–Z`} className="button secondary learn-az">
            {(close) => placeList(close)}
          </SheetButton>
          <SheetButton label="ⓘ" title="About the data" help="learn" className="button secondary learn-about">
            <p>
              Boundaries: Natural Earth (World) and World Bank Official Boundaries (China). Monaco © OpenStreetMap contributors
              (ODbL), via geoBoundaries. The outlines of Beijing, Tianjin, Shanghai, Hong Kong and Macau ©
              OpenStreetMap contributors (ODbL). Countries’ outlines © OpenStreetMap contributors, U.S. Department of State, FieldMaps (ODbL). Figures: World Bank, CIA World
              Factbook corrections, and national statistics offices. Your level, skills and passport stamps never leave your
              device.
            </p>
            <p>{registry.dataNote}</p>
          </SheetButton>
        </div>
      )}
      {query && !tables && registry ? (
        <div className="learn-results" role="region" aria-label="Search results">
          <p className="meta" aria-live="polite">
            {listed.length} of {registry.units.length}
          </p>
          {placeList(() => undefined)}
        </div>
      ) : null}
    </div>
  );

  return (
    <main className={tables ? 'app-shell learn study-tables screen-fit' : 'app-shell learn screen-fit'}>
      {intro ? <PageIntro how={howLearn(scope)} skip="learn" button="Start" onClose={() => setIntro(false)} /> : null}
      <h1 className="page-title">{tables ? TABLES_TITLE[scope] : SCOPE_TITLE[scope]}</h1>
      {bar}

      {failed ? (
        <section className="card" role="alert">
          <p>Couldn’t load the maps. Check the connection and reload.</p>
        </section>
      ) : !registry ? (
        <section className="card learn-loading" aria-live="polite">
          <p>Loading {(tables ? TABLES_TITLE[scope] : SCOPE_TITLE[scope]).toLowerCase()}…</p>
        </section>
      ) : tables ? (
        <StudyTables scope={scope} units={registry.units} table={table} />
      ) : (
        <>
          <div className="learn-map" ref={slotRef}>
            <LocationSurface
              game="learn"
              scope={scope}
              units={registry.units}
              contextGeometries={registry.contextLand?.map((land) => land.geometry)}
              guess={null}
              onGuess={(point, fingerKm) => {
                const exact = unitAtPoint(point, registry.units);
                const land = !exact && registry.contextLand?.some((item) => isPointInsideGeometry(point, item.geometry));
                // First the circle of a small place with larger ones all round it, which a fingertip can't hit and
                // has no sea to tap beside (Andorra, Liechtenstein). Then the land; then, in the sea, the circle
                // around a small place (micro islands are too small to tap on their own: lib/smallPlaces.ts).
                const unit = mainlandPlaceAt(point, registry.units, fingerKm) ?? exact ?? (land ? null : smallPlaceAt(point, registry.units));
                if (unit) {
                  setPickNote('');
                  select(unit.id, false);
                } else {
                  // Context land (disputed or non-quizzable) is never named or described (neutrality).
                  setPickNote(land ? 'That area isn’t part of this quiz.' : 'That’s open water: try a little closer to land.');
                }
              }}
              reveal={reveal}
              capitals={capitals}
              browse
              maxHeight={mapHeight}
              ariaLabel={`Map of ${SCOPE_TITLE[scope]}. Choose a place to learn about it.`}
              helpText="Tap a place to name it. Pinch or +/− to zoom; drag to pan."
            />
            {/* Over the map's top left (Map options has its top right). After the map: the height is measured from the first child. */}
            <button type="button" className="learn-capitals" aria-pressed={allCapitals} onClick={switchCapitals}>
              <span className="learn-capitals-face">
                <span className="learn-capitals-dot" aria-hidden="true" />
                Capitals
              </span>
            </button>
          </div>

          <section className="learn-panel" aria-labelledby={selected ? 'place-heading' : undefined}>
            <p className="pick-note" role="status">
              {pickNote}
            </p>
            {selected ? (
              <>
                {/* Tap to name: the place and its capital, right under the map. */}
                <h2 id="place-heading" className="learn-name" ref={detailHeading} tabIndex={-1}>
                  {shortEnglishName(selected.name)}
                  {selected.nameLocal ? (
                    <span lang="zh-Hans" className="cjk place-local">
                      {' '}
                      {shortChineseName(selected.nameLocal)}
                    </span>
                  ) : null}
                  <span className="learn-capital"> · {selected.capitalPrimary}</span>
                </h2>
                <div className="learn-cards" ref={cardsRef} role="group" aria-label={`About ${shortEnglishName(selected.name)}: swipe for more`}>
                  <section className="learn-card" aria-label="Overview" tabIndex={0}>
                    <PlaceOutline scope={scope} unit={selected} label={`Outline of ${shortEnglishName(selected.name)}`} within={OUTLINE_ROOM} />
                    <dl className="place-facts">
                      <div>
                        <dt>Population</dt>
                        <dd>
                          {formatNumber(selected.population.value)} <small>({selected.population.refDate.slice(0, 4)})</small>
                        </dd>
                      </div>
                      <div>
                        <dt>Area</dt>
                        <dd>{areaText(selected.areaKm2.value, measure)}</dd>
                      </div>
                      <div>
                        <dt>Region</dt>
                        <dd>
                          {scope === 'china'
                            ? `${selected.regionHint} region`
                            : [selected.regionHint, ...regionsOf(selected, 'world').slice(1).map((id) => regionLabel(id, 'world'))].join(' and ')}
                        </dd>
                      </div>
                    </dl>
                  </section>
                  {neighbours.length ? (
                    <section className="learn-card neighbours" aria-labelledby="neighbours-heading" tabIndex={0}>
                      <h3 id="neighbours-heading">Neighbours</h3>
                      <ul>
                        {neighbours.map((n) => (
                          <li key={n.id}>
                            <button type="button" className="mini-button" onClick={() => select(n.id, true)}>
                              {nameOf(n.id)}
                            </button>
                            {n.kind !== 'land' && n.via ? <small> (by the {n.via})</small> : null}
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                  {lines.length ? (
                    <section className="learn-card" aria-labelledby="facts-heading" tabIndex={0}>
                      <h3 id="facts-heading">Facts</h3>
                      <ul className="fact-lines">
                        {lines.map((line) => (
                          <li key={line.text}>
                            {inMeasure(line.text, measure)} <small className="source">Source: {line.source}</small>
                          </li>
                        ))}
                      </ul>
                    </section>
                  ) : null}
                </div>
              </>
            ) : (
              <p className="place-empty">Tap a place on the map to name it, or search.</p>
            )}
          </section>
        </>
      )}
    </main>
  );
};
