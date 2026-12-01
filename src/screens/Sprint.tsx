// Sprint: the map of a region; find each named place as fast as you can. Click to answer (or move the pin
// with the arrow keys and press Enter). A wrong place adds 5 seconds. Fastest time per region is kept.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { describePosition } from '../surfaces/describe';
import { clickedPlace, resolveClick } from '../engine/questions';
import { formatTime, MISS_PENALTY_MS, sprintFrame, sprintOrder, sprintPool, sprintRegions, sprintTime } from '../engine/sprint';
import type { LevelInfo } from '../engine/levels';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { awardXp, loadBest, recordBestTime } from '../store/progress';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord, Point } from '../types';
import { LevelProgress } from '../ui/LevelProgress';

type Props = { scope: GeoScope; region: string; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

/** Set when the region select changes the route, so the new screen puts focus back on it (Gate 2, R4-2). */
let refocusRegionSelect = false;

type Run = { order: string[]; index: number; found: string[]; misses: number; startedAt: number; finishedMs: number | null };

export const Sprint = ({ scope, region, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [run, setRun] = useState<Run | null>(null);
  const [now, setNow] = useState(() => performance.now());
  const [note, setNote] = useState('');
  const [pin, setPin] = useState<Point | null>(null);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const bestKey = `sprint:${scope}:${region}`;
  const [best, setBest] = useState<{ best: number | null; isNew: boolean }>(() => ({ best: loadBest(bestKey), isNew: false }));
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const targetRef = useRef<HTMLParagraphElement | null>(null);
  const startRef = useRef<HTMLButtonElement | null>(null);
  const regionRef = useRef<HTMLSelectElement | null>(null);
  const lastAnswer = useRef(0);

  useEffect(() => {
    let alive = true;
    loadRegistry(scope)
      .then((bundle) => alive && setRegistry(bundle))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);

  const regions = useMemo(() => (registry ? sprintRegions(scope, registry.units) : []), [registry, scope]);
  const pool = useMemo(() => (registry ? sprintPool(scope, registry.units, region) : []), [registry, scope, region]);
  const byId = useMemo(() => new Map(pool.map((u) => [u.id, u])), [pool]);
  const frame = useMemo(() => (region === 'all' ? undefined : sprintFrame(pool)), [pool, region]);
  // Everything else on the map is background land (other places and context land), never an answer.
  const background = useMemo(
    () =>
      registry
        ? [...registry.units.filter((u) => !byId.has(u.id)).map((u) => u.geometry), ...(registry.contextLand ?? []).map((c) => c.geometry)]
        : [],
    [registry, byId],
  );
  const label = (u: GeoUnitRecord): string => shortEnglishName(u.name);

  const start = (): void => {
    if (pool.length < 5) return;
    setRun({ order: sprintOrder(pool, Date.now() % 2_147_483_647), index: 0, found: [], misses: 0, startedAt: performance.now(), finishedMs: null });
    setNote('');
    setPin(null);
    setXp(null);
  };

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current || autoStart !== 'new') return;
    autoStarted.current = true;
    start();
    window.history.replaceState(null, '', `#/sprint/${scope}/${region}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);

  // The clock (visual only; screen readers hear each answer instead).
  useEffect(() => {
    if (!run || run.finishedMs !== null) return undefined;
    const id = window.setInterval(() => setNow(performance.now()), 100);
    return () => window.clearInterval(id);
  }, [run]);

  useEffect(() => {
    if (run?.finishedMs !== null && run) headingRef.current?.focus();
  }, [run?.finishedMs]);
  // Starting moves focus (and the view) to the "Find" bar, which is read out with the first target.
  const startedAt = run?.startedAt;
  useEffect(() => {
    if (startedAt !== undefined) {
      targetRef.current?.focus({ preventScroll: true });
      targetRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [startedAt]);

  const target = run && run.finishedMs === null ? byId.get(run.order[run.index]) ?? null : null;

  const answer = (point: Point | null): void => {
    if (!run || !target || !point || !registry) return;
    if (performance.now() - lastAnswer.current < 250) return; // double-click guard
    lastAnswer.current = performance.now();
    // Exact land first (any quiz place, then context land); the coast tolerance only for sea clicks,
    // among this sprint's places (Gate 2, R6-2, R7-1/2).
    const contextGeoms = (registry.contextLand ?? []).map((c) => c.geometry);
    const click = resolveClick(point, registry.units, contextGeoms, pool);
    const hit = clickedPlace(click);
    if (hit?.id === target.id) {
      const found = [...run.found, target.id];
      const index = run.index + 1;
      if (index >= run.order.length) {
        const total = sprintTime(performance.now() - run.startedAt, run.misses);
        setRun({ ...run, found, index, finishedMs: total });
        // XP for places found less misses: each miss names what was clicked, so finding by elimination
        // shouldn't pay like knowing (Gate 2, R8-4).
        setXp(awardXp(Math.max(0, found.length - run.misses) * 1000));
        const result = recordBestTime(bestKey, total);
        setBest({ best: result.isNew ? total : result.previous, isNew: result.isNew && result.previous !== null });
        setNote(`${label(target)}. All ${found.length} found in ${formatTime(total)}.`);
      } else {
        setRun({ ...run, found, index });
        setNote(`${label(target)}: found. Next: ${label(byId.get(run.order[index])!)}.`);
      }
      setPin(null);
      return;
    }
    // A miss: +5 s. Name a quiz place that was clicked; never name context land.
    setRun({ ...run, misses: run.misses + 1 });
    setNote(
      `${hit ? `That’s ${label(hit)}.` : click.kind === 'context' ? 'That area isn’t part of this quiz.' : 'That’s the sea.'} +${MISS_PENALTY_MS / 1000} s. Find ${label(target)}.`,
    );
  };

  const elapsed = run ? (run.finishedMs ?? sprintTime(now - run.startedAt, run.misses)) : 0;
  const regionLabel = regions.find((r) => r.id === region)?.label ?? region;
  // An unknown region in the URL (typo, old link) falls back to the whole scope.
  useEffect(() => {
    if (regions.length && !regions.some((r) => r.id === region)) onNavigate({ name: 'sprint', scope, region: 'all' });
  }, [regions, region, scope, onNavigate]);

  return (
    <main className="app-shell">
      <header className="hero card hero-compact">
        <div>
          <p className="eyebrow">
            <a className="home-link" href={scope === 'world' ? '#/' : '#/china'}>
              ← Geofusion
            </a>{' '}
            · Sprint
          </p>
          <h1>{regionLabel}</h1>
        </div>
        {run ? (
          <dl className="hero-stats hero-stats-round">
            <div>
              <dt>Found</dt>
              <dd>
                {run.found.length} / {run.order.length}
              </dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd className="sprint-clock-head">{formatTime(elapsed)}</dd>
            </div>
          </dl>
        ) : null}
      </header>

      <section className="card quiz-card sprint">
        {failed ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !run ? (
          <>
            <p className="eyebrow">Sprint · {scope === 'world' ? 'World' : 'China'}</p>
            <h2>Find every place, fast</h2>
            <p>
              Each place in the region is named in turn: click it on the map (or move the pin with the arrow keys and press
              Enter). A wrong place adds {MISS_PENALTY_MS / 1000} seconds. Your time is the clock plus penalties.
              {scope === 'world' ? ' Micro-states are left out (they can’t be clicked fairly at this scale), and so are places across the date line from the rest of their region, such as Samoa in Oceania.' : ' Macau is left out: it can’t be clicked fairly at this scale.'}
            </p>
            <label className="setup-group">
              <span className="setup-label">Region</span>
              <select
                ref={(el) => {
                  regionRef.current = el;
                  if (el && refocusRegionSelect) {
                    refocusRegionSelect = false;
                    el.focus();
                  }
                }}
                value={region}
                onChange={(event) => {
                  refocusRegionSelect = true;
                  onNavigate({ name: 'sprint', scope, region: event.target.value });
                }}
              >
                {regions.map((r) => (
                  <option key={r.id} value={r.id} disabled={!r.playable}>
                    {r.label} ({r.count}
                    {r.playable ? '' : ', too few'})
                  </option>
                ))}
              </select>
            </label>
            {best.best !== null ? <p className="meta">Your best here: {formatTime(best.best)}</p> : null}
            <div className="actions-row">
              <button type="button" className="button primary" ref={startRef} onClick={start} disabled={pool.length < 5}>
                Start the clock
              </button>
            </div>
          </>
        ) : run.finishedMs !== null ? (
          <>
            <p className="eyebrow">Sprint complete · {regionLabel}</p>
            <h2 ref={headingRef} tabIndex={-1}>
              {formatTime(run.finishedMs)}
            </h2>
            <p>
              {run.found.length} places, {run.misses} {run.misses === 1 ? 'miss' : 'misses'} (+{formatNumber((run.misses * MISS_PENALTY_MS) / 1000)} s).
            </p>
            {best.isNew ? <p className="badge">New best time!</p> : best.best !== null ? <p className="meta">Your best here: {formatTime(best.best)}</p> : null}
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            <div className="actions-row">
              <button type="button" className="button primary" onClick={start}>
                Go again
              </button>
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope })}>
                Study in Learn
              </button>
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'home', scope })}>
                Home
              </button>
            </div>
          </>
        ) : target ? (
          <>
            {/* Sticky, so the target and the clock stay in view while the map scrolls. */}
            <p className="sprint-target" ref={targetRef} tabIndex={-1}>
              Find: <strong>{label(target)}</strong>
              {target.nameLocal ? (
                <span lang="zh-Hans" className="cjk">
                  {' '}
                  {shortChineseName(target.nameLocal)}
                </span>
              ) : null}
              <span className="sprint-clock" aria-hidden="true">
                {formatTime(elapsed)}
              </span>
            </p>
            <p className="sr-only" role="status">
              {note}
            </p>
            <WorldMapPicker
              units={pool}
              projection={scope}
              contextGeometries={background}
              frameGeometries={frame}
              fitWhole
              selectedPoint={pin}
              onSelect={(point, via) => {
                if (via === 'keyboard') setPin(point);
                else answer(point);
              }}
              foundIds={new Set(run.found)}
              ariaLabel={`Map of ${regionLabel}. Click the named place, or move the pin with the arrow keys and press Enter.`}
              helpText="Click the named place. Zoom with +/−, pinch or Ctrl+scroll."
              onSubmitRequest={() => answer(pin)}
              pinDescription={pin ? `Pin at ${describePosition(pin, pool, background)}. Press Enter to answer.` : undefined}
            />
            <p className="sprint-note" aria-hidden="true">
              {note}
            </p>
            <button
              type="button"
              className="text-button"
              onClick={() => {
                setRun(null);
                // Back to the setup with focus on Start, not lost on <body> (Gate 2, R3-6).
                window.requestAnimationFrame(() => startRef.current?.focus());
              }}
            >
              Stop
            </button>
          </>
        ) : null}
      </section>
    </main>
  );
};
