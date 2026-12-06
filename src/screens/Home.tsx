// Play (#/ and #/china), Phase 3c. One phone screen, no scrolling to reach anything (WM #1, #3):
//   the globe, which picks a region (WM #2) · Today's Daily (WM #7) · a grid of mode tiles.
// The globe is a shortcut: the region buttons under it do the same, for keyboards and screen readers.
// A chosen region narrows the modes that can be narrowed (Pinpoint, Spot it); the rest play the whole scope.
// Loads only the light files (globe shapes, facts); the detailed map loads when a round starts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { FactsFile, loadFacts } from '../data/facts';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { buildDailyQuestions, dailyNumber, msUntilNextDaily, utcDay } from '../engine/daily';
import { ALL_REGIONS, regionLabel, regionOf } from '../engine/pinpoint';
import { BAND_GLYPH, BAND_LABEL, scoreBand } from '../engine/scoring';
import { stampedIds } from '../engine/passport';
import { dailyLabel } from '../engine/share';
import { duePlaceCount, REVIEW_SIZE } from '../engine/srs';
import { isPointInsideGeometry } from '../lib/geo';
import { lightUnitsFromFacts } from '../lib/registry';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { loadCards, loadDaily, loadDailyProgress, loadDayStreak, loadFreezes, loadLevel, loadPassport, pendingYesterdayDaily } from '../store/progress';
import { readSavedRound } from '../store/round';
import { GeoScope, Point } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { HeroGlobe, heroShapes, HeroRing } from './HeroGlobe';

const CENTRE: Record<GeoScope, [number, number]> = { world: [15, 22], china: [104, 33] };
const QUESTION_COUNT: Record<GeoScope, number> = { world: 5, china: 6 };
/** Not offered as a region to play from the globe: scattered islands with no shape to point at. */
const NOT_A_CHIP = new Set(['seven-seas-open-ocean']);
const REGION_KEY = (scope: GeoScope): string => `geofusion-play-region:${scope}`;

type HomeProps = { scope: GeoScope; onNavigate: (route: Route) => void; focusOnMount?: boolean; retired?: string };

/** Mean position of a set of points (longitudes averaged on the circle, so Oceania isn't pulled to 0°). */
const middleOf = (points: Point[]): [number, number] => {
  let x = 0;
  let y = 0;
  let lat = 0;
  for (const p of points) {
    x += Math.cos((p.lng * Math.PI) / 180);
    y += Math.sin((p.lng * Math.PI) / 180);
    lat += p.lat;
  }
  return [(Math.atan2(y, x) * 180) / Math.PI, lat / Math.max(1, points.length)];
};

const readRegion = (scope: GeoScope): string => {
  try {
    return sessionStorage.getItem(REGION_KEY(scope)) ?? ALL_REGIONS;
  } catch {
    return ALL_REGIONS;
  }
};

let chinaShapes: Promise<GlobeShapes> | null = null;

export const Home = ({ scope, onNavigate, focusOnMount = false, retired }: HomeProps) => {
  // Bumped when another tab changes progress or this tab becomes visible, so Play never goes stale (N11).
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const bump = (): void => setTick((value) => value + 1);
    const onStorage = (event: StorageEvent): void => {
      if (event.key === null || event.key.startsWith('geofusion')) bump();
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') bump();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', bump);
    window.addEventListener('pageshow', bump);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', bump);
      window.removeEventListener('pageshow', bump);
    };
  }, []);
  // Roll over to the new Daily at 00:00 UTC even if nothing else happens (Gate 1, round 5).
  useEffect(() => {
    const id = window.setTimeout(() => setTick((value) => value + 1), msUntilNextDaily() + 1000);
    return () => window.clearTimeout(id);
  }, [tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const saved = useMemo(() => readSavedRound(), [tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const today = useMemo(() => utcDay(), [tick]);
  const dailyNo = dailyNumber(today);
  const dailyDone = useMemo(() => loadDaily(scope, today), [scope, today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const inScope = saved && saved.scope === scope && saved.index < saved.questions.length ? saved : null;
  const resumable = inScope && (inScope.mode ?? 'classic') === 'classic' ? inScope : null;
  // A started Daily is kept in localStorage, so it shows as in progress in every tab (Gate 1, F2).
  const dailyInProgress = useMemo(() => (dailyDone ? null : loadDailyProgress(scope, today)), [dailyDone, scope, today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const streak = useMemo(() => loadDayStreak(today), [today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const freezes = useMemo(() => loadFreezes(today), [today, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  const level = useMemo(() => loadLevel(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const due = useMemo(() => duePlaceCount(loadCards(), scope), [scope, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const yesterdayPending = useMemo(() => pendingYesterdayDaily(scope, today) ?? pendingYesterdayDaily(null, today), [scope, today, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stamps = useMemo(() => stampedIds(loadPassport(), scope).size, [scope, tick]);
  const [facts, setFacts] = useState<FactsFile | null>(null);
  const [ring, setRing] = useState<HeroRing | null>(null);
  const [region, setRegion] = useState<string>(() => readRegion(scope));
  const [pickNote, setPickNote] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let alive = true;
    // Not cleared first: a refresh (tick) must never take the region buttons away under a finger.
    loadFacts(scope)
      .then((file) => {
        if (!alive) return;
        setFacts(file);
        // Ring yesterday's location answer, but only once the player has finished yesterday's Daily in this
        // scope. Never today's, and never one that can still be played: a Daily started before midnight
        // still counts after it, and past Dailies still earn XP (Gate 1, N10).
        const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
        const location = loadDaily(scope, yesterday)
          ? buildDailyQuestions(scope, lightUnitsFromFacts(file), yesterday).find((q) => q.dimension === 'location')
          : undefined;
        setRing(location ? { point: location.unit.labelPoint, label: shortEnglishName(location.unit.name) } : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [scope, today, tick]);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  // Regions come from the data (Pinpoint's groups): nothing added or renamed.
  const regions = useMemo(() => {
    if (!facts) return [];
    const members = new Map<string, { ids: Set<string>; points: Point[] }>();
    for (const unit of lightUnitsFromFacts(facts)) {
      const id = regionOf(unit, scope);
      if (NOT_A_CHIP.has(id)) continue;
      const entry = members.get(id) ?? { ids: new Set<string>(), points: [] };
      entry.ids.add(unit.id);
      entry.points.push(unit.labelPoint);
      members.set(id, entry);
    }
    return [...members.entries()]
      .map(([id, entry]) => ({ id, label: regionLabel(id, scope), ids: entry.ids, centre: middleOf(entry.points) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [facts, scope]);
  const chosen = regions.find((r) => r.id === region) ?? null;

  const choose = (id: string): void => {
    setRegion(id);
    setPickNote('');
    try {
      sessionStorage.setItem(REGION_KEY(scope), id);
    } catch {
      // Not kept across reloads; nothing else depends on it.
    }
  };

  /** A tap on the globe: the region of the place under it (China: tested against China's own shapes). */
  const pick = async (point: Point): Promise<void> => {
    let id: string | undefined;
    if (scope === 'world') {
      const shapes = await heroShapes();
      for (const [unitId, geometry] of shapes.units) {
        if (isPointInsideGeometry(point, geometry)) {
          id = unitId;
          break;
        }
      }
    } else {
      const shapes = await (chinaShapes ??= loadGlobe('china'));
      for (const [unitId, geometry] of shapes.units) {
        if (isPointInsideGeometry(point, geometry)) {
          id = unitId;
          break;
        }
      }
    }
    const found = id ? regions.find((r) => r.ids.has(id!)) : undefined;
    if (found) choose(found.id === region ? ALL_REGIONS : found.id);
    else setPickNote(scope === 'world' ? 'Tap a country, or choose a region below.' : 'Tap inside China, or choose a region below.');
  };

  // World: the chosen region is painted on the globe. China: no province lines are drawn on the world
  // globe (two boundary sources must never be mixed), so a ring marks the region's middle instead.
  const highlight = useMemo(() => (scope === 'world' && chosen ? chosen.ids : new Set<string>()), [scope, chosen]);
  const marker: HeroRing | null = scope === 'china' && chosen ? { point: { lng: chosen.centre[0], lat: chosen.centre[1] }, label: chosen.label } : ring;
  const centre = chosen ? chosen.centre : CENTRE[scope];
  const pinpointRegion = chosen ? chosen.id : ALL_REGIONS;
  const count = QUESTION_COUNT[scope];
  const place = scope === 'world' ? 'country' : 'province';
  const playDaily = (): void => {
    // The day when tapped, not when Play was drawn (a tab left open past 00:00 UTC).
    const now = utcDay();
    if (now !== today) {
      setTick((value) => value + 1);
      return;
    }
    onNavigate({ name: 'daily', scope, day: now, start: dailyInProgress ? 'resume' : 'new' });
  };

  type Tile = { id: string; title: string; detail: string; go: () => void };
  const tiles: Tile[] = [
    {
      id: 'classic',
      title: 'Classic',
      detail: resumable ? `In progress: question ${Math.min(resumable.index + 1, resumable.questions.length)} of ${resumable.questions.length}` : `${count} questions, one of each kind`,
      go: () => onNavigate(resumable ? { name: 'classic', scope } : { name: 'classic', scope, start: 'new' }),
    },
    {
      id: 'pinpoint',
      title: 'Pinpoint',
      detail: chosen ? `Find places in ${chosen.label}` : `Find ${place === 'country' ? 'countries' : 'provinces'} on the map`,
      go: () => onNavigate({ name: 'pinpoint', scope, tier: 'easy', region: pinpointRegion }),
    },
    {
      id: 'choice',
      title: 'Spot it',
      detail: chosen && scope === 'world' ? `Pick from four in ${chosen.label}` : 'Which place is it? Pick from four',
      go: () => onNavigate({ name: 'choice', scope, region: pinpointRegion, start: 'new' }),
    },
    { id: 'silhouette', title: 'Silhouette', detail: 'Name the shape in six guesses', go: () => onNavigate({ name: 'silhouette', scope, start: 'new' }) },
    { id: 'bigger', title: 'Bigger or Smaller', detail: 'Keep the chain going', go: () => onNavigate({ name: 'bigger', scope, start: 'new' }) },
    ...(scope === 'china'
      ? [{ id: 'characters', title: 'Characters', detail: 'Read 简称, find the place', go: () => onNavigate({ name: 'characters', scope: 'china', start: 'new' }) }]
      : []),
    ...(due
      ? [{ id: 'review', title: 'Review', detail: `${Math.min(due, REVIEW_SIZE)} ${due === 1 ? 'place' : 'places'} due`, go: () => onNavigate({ name: 'review', scope, start: 'new' }) }]
      : []),
  ];

  return (
    <main className="app-shell home play">
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Play: {scope === 'world' ? 'World' : 'China'}
      </h1>
      {retired ? (
        <p className="notice" role="status">
          {retired} isn't available any more. Pick another game below.
        </p>
      ) : null}

      <section className="play-stage" aria-label="Choose a region">
        <HeroGlobe centre={centre} ring={marker} highlight={highlight} chosen={Boolean(chosen)} onPick={(point) => void pick(point)} />
        <div className="region-chips" role="group" aria-label={scope === 'world' ? 'Region' : 'Region of China'}>
          <button type="button" className="chip-toggle" aria-pressed={!chosen} onClick={() => choose(ALL_REGIONS)}>
            {scope === 'world' ? 'Whole world' : 'All of China'}
          </button>
          {regions.map((r) => (
            <button key={r.id} type="button" className="chip-toggle" aria-pressed={chosen?.id === r.id} onClick={() => choose(r.id)}>
              {r.label}
            </button>
          ))}
        </div>
        {/* Always rendered (space reserved), so text arriving later never shifts the page. */}
        <p className="hero-caption" role="status">
          {pickNote ||
            (chosen ? (
              `${chosen.label}: ${scope === 'world' ? 'Pinpoint and Spot it play' : 'Pinpoint plays'} this region.`
            ) : ring ? (
              <>
                <span aria-hidden="true">◎</span> Yesterday’s map answer: {ring.label}
              </>
            ) : null)}
        </p>
      </section>

      {yesterdayPending?.day ? (
        <section className="play-card daily-strip yesterday-card" aria-labelledby="yesterday-heading">
          <div>
            <h2 id="yesterday-heading">Finish yesterday’s {yesterdayPending.scope === scope ? '' : yesterdayPending.scope === 'world' ? 'World ' : 'China '}Daily</h2>
            <p className="meta">Started before midnight UTC: it still counts for your streak.</p>
          </div>
          <button
            type="button"
            className="button primary"
            onClick={() => onNavigate({ name: 'daily', scope: yesterdayPending.scope, day: yesterdayPending.day!, start: 'resume' })}
          >
            Finish yesterday’s Daily
          </button>
        </section>
      ) : null}

      <section className="play-card daily-strip daily-card" aria-labelledby="daily-heading">
        <div>
          <p className="eyebrow">
            Daily · {scope === 'world' ? 'World' : 'China'} {dailyLabel(dailyNo, today)}
          </p>
          {dailyDone ? (
            <>
              <h2 id="daily-heading">
                {formatNumber(dailyDone.scores.reduce((sum, v) => sum + v, 0))} <small>/ {formatNumber(dailyDone.max)}</small>
              </h2>
              <p className="daily-squares" role="img" aria-label={`Rounds: ${dailyDone.scores.map((v) => BAND_LABEL[scoreBand(v)]).join(', ')}`}>
                {dailyDone.scores.map((v, i) => (
                  <span key={i} className={`score-chip ${scoreBand(v)}`} aria-hidden="true">
                    {BAND_GLYPH[scoreBand(v)]}
                  </span>
                ))}
              </p>
            </>
          ) : (
            <>
              <h2 id="daily-heading">{dailyInProgress ? 'Pick up today’s challenge' : 'Five rounds, one attempt'}</h2>
              {dailyInProgress ? (
                <p className="meta">
                  Question {Math.min(dailyInProgress.index + 1, dailyInProgress.questions.length)} of {dailyInProgress.questions.length}
                </p>
              ) : null}
            </>
          )}
        </div>
        {dailyDone ? (
          <button type="button" className="button primary" onClick={() => onNavigate({ name: 'daily', scope, day: today })}>
            See result and share
          </button>
        ) : (
          <button type="button" className="button primary" onClick={playDaily}>
            {dailyInProgress ? 'Resume today’s challenge' : 'Play today’s challenge'}
          </button>
        )}
      </section>

      <nav className="mode-tiles" aria-label="Games">
        {tiles.map((tile) => (
          <button key={tile.id} type="button" className={`mode-tile mode-${tile.id}`} onClick={tile.go}>
            <span className="mode-tile-title">{tile.title}</span>
            <span className="mode-tile-detail">
              {tile.detail}
            </span>
          </button>
        ))}
      </nav>

      <section className="progress-row" aria-label="Your progress">
        <div className="level-cell">
          <LevelProgress info={level} compact />
        </div>
        {streak > 0 ? (
          <p
            className="streak-chip"
            aria-label={`${streak}-day streak${freezes ? `, ${freezes} streak ${freezes === 1 ? 'freeze' : 'freezes'} saved` : ''}`}
            title="Play the Daily each day. Every 7 days earns a freeze (up to 2) that covers a missed day."
          >
            <span aria-hidden="true">🔥</span> {streak}
            {freezes ? (
              <span className="freezes" aria-hidden="true">
                {' '}
                ❄{freezes}
              </span>
            ) : null}
          </p>
        ) : null}
        <a className="passport-chip" href={`#/passport/${scope}`}>
          Passport {stamps}
          {facts ? <small> / {facts.units.length}</small> : null}
        </a>
      </section>

      <footer className="home-footer">
        <p>
          Boundaries: Natural Earth (World) and World Bank Official Boundaries (China). Monaco © OpenStreetMap contributors
          (ODbL), via geoBoundaries. Figures: World Bank, CIA World Factbook corrections, and national statistics offices.
          Your progress stays on this device.
        </p>
      </footer>
    </main>
  );
};
