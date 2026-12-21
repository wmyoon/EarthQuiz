// Play (#/ and #/china), Phase 3c. One phone screen, no scrolling to reach anything (WM #1, #3):
//   the globe, which picks a region (WM #2) · Today's Daily (WM #7) · a grid of mode tiles.
// The globe is a shortcut: the region buttons under it do the same, for keyboards and screen readers.
// A chosen region narrows the modes that can be narrowed (Pinpoint, Name It); the rest play the whole scope.
// Loads only the light files (globe shapes, facts); the detailed map loads when a round starts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route, routeHash } from '../app/router';
import { FactsFile, loadFacts } from '../data/facts';
import { loadGlobe } from '../data/globe';
import { buildDailyQuestions, dailyNumber, formatCountdown, msUntilNextDaily, utcDay } from '../engine/daily';
import { ALL_REGIONS, regionLabel, regionsOf, OPEN_OCEAN } from '../engine/pinpoint';
import { BAND_GLYPH, BAND_LABEL, scoreBand } from '../engine/scoring';
import { dailyLabel } from '../engine/share';
import { duePlaceCount, REVIEW_SIZE } from '../engine/srs';
import { isPointInsideGeometry } from '../lib/geo';
import { lightUnitsFromFacts } from '../lib/registry';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { loadBest, loadCards, loadDaily, loadDailyProgress, loadDayStreak, loadFreezes, loadLevel, loadSettings, loadXp, pendingYesterdayDaily } from '../store/progress';
import { hasSavedRun } from '../store/savedRuns';
import { readSavedRound } from '../store/round';
import { GeoScope, Point } from '../types';
import { Icon } from '../ui/Icon';
import { LevelProgress } from '../ui/LevelProgress';
import { HeroGlobe, heroShapes, HeroRing } from './HeroGlobe';
import { DailyLinkDialog } from './DailyLinkDialog';
import { UpdateNotice } from './UpdateNotice';
import tileBigger from '../assets/tiles/bigger-192.webp';
import tileCharacters from '../assets/tiles/characters-192.webp';
import tileClassic from '../assets/tiles/classic-192.webp';
import tileClassicChina from '../assets/tiles/classic-china-192.webp';
import tileDaily from '../assets/tiles/daily-192.webp';
import tileFlight from '../assets/tiles/flight-192.webp';
import tileNameIt from '../assets/tiles/name-it-192.webp';
import tilePinpoint from '../assets/tiles/pinpoint-192.webp';
import tileReview from '../assets/tiles/review-192.webp';
import tileSilhouette from '../assets/tiles/silhouette-192.webp';

const CENTRE: Record<GeoScope, [number, number]> = { world: [15, 22], china: [104, 33] };
const QUESTION_COUNT: Record<GeoScope, number> = { world: 5, china: 6 };
/** Not offered as a region to play from the globe: scattered islands with no shape to point at. */
const NOT_A_CHIP = new Set([OPEN_OCEAN]);
/** A region's name on a game tile, short enough for one about 55 px wide; the tile's own text has it in full. */
const TAG: Record<string, string> = { 'north-america': 'N. America', 'south-america': 'S. America', 'hk-macau-taiwan': 'HK·MO·TW' };
const regionTag = (id: string, label: string): string => TAG[id] ?? label.replace(/ region$/, '');
const REGION_KEY = (scope: GeoScope): string => `geofusion-play-region:${scope}`;

type HomeProps = {
  scope: GeoScope;
  onNavigate: (route: Route) => void;
  focusOnMount?: boolean;
  retired?: string;
  /** Opened from a link to this Daily (a day): a small dialog over Home offers it (WM, 10 Dec 2026). */
  dailyLink?: string;
};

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

/**
 * Time left to play today's Daily, to the second (WM, 9 Dec 2026: in place of the tile's description). Ticks
 * on its own, so Home doesn't re-render every second. Shown, not read out each second: screen readers get
 * a fixed line instead.
 */
const DailyCountdown = () => {
  const [left, setLeft] = useState(() => msUntilNextDaily());
  useEffect(() => {
    const id = window.setInterval(() => setLeft(msUntilNextDaily()), 1000);
    return () => window.clearInterval(id);
  }, []);
  return (
    <>
      <span className="daily-countdown" aria-hidden="true">
        {formatCountdown(left)} left
      </span>
      <span className="sr-only">Ends at midnight UTC</span>
    </>
  );
};

export const Home = ({ scope, onNavigate, focusOnMount = false, retired, dailyLink }: HomeProps) => {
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
  const totalXp = useMemo(() => loadXp(), [tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const due = useMemo(() => duePlaceCount(loadCards(), scope), [scope, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const yesterdayPending = useMemo(() => pendingYesterdayDaily(scope, today) ?? pendingYesterdayDaily(null, today), [scope, today, tick]);
  const [facts, setFacts] = useState<FactsFile | null>(null);
  const [ring, setRing] = useState<HeroRing | null>(null);
  const [region, setRegion] = useState<string>(() => readRegion(scope));
  const [pickNote, setPickNote] = useState('');
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let alive = true;
    // Not cleared first: a refresh (tick) must never take the region buttons away under a finger.
    // A refresh (tick) asks again only if the download failed: loadFacts keeps the file (audit P-04).
    loadFacts(scope)
      .then((file) => alive && setFacts(file))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [scope, tick]);

  // Ring yesterday's location answer, but only once the player has finished yesterday's Daily in this scope.
  // Never today's, and never one that can still be played: a Daily started before midnight still counts after
  // it, and past Dailies still earn XP (Gate 1, N10). Worked out again on a refresh, not downloaded again.
  useEffect(() => {
    if (!facts || facts.scope !== scope) return;
    const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
    const location = loadDaily(scope, yesterday)
      ? buildDailyQuestions(scope, lightUnitsFromFacts(facts), yesterday).find((q) => q.dimension === 'location')
      : undefined;
    setRing(location ? { point: location.unit.labelPoint, label: shortEnglishName(location.unit.name) } : null);
  }, [facts, scope, today, tick]);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  // Regions come from the data (Pinpoint's groups): nothing added or renamed.
  const regions = useMemo(() => {
    if (!facts) return [];
    const members = new Map<string, { ids: Set<string>; points: Point[] }>();
    for (const unit of lightUnitsFromFacts(facts)) {
      // Russia is in both Europe and Asia.
      for (const id of regionsOf(unit, scope)) {
        if (NOT_A_CHIP.has(id)) continue;
        const entry = members.get(id) ?? { ids: new Set<string>(), points: [] };
        entry.ids.add(unit.id);
        entry.points.push(unit.labelPoint);
        members.set(id, entry);
      }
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
      const shapes = await loadGlobe('china');
      for (const [unitId, geometry] of shapes.units) {
        if (isPointInsideGeometry(point, geometry)) {
          id = unitId;
          break;
        }
      }
    }
    const found = id ? regions.find((r) => r.ids.has(id!)) : undefined;
    if (found) choose(found.id === region ? ALL_REGIONS : found.id);
    else setPickNote(scope === 'world' ? 'No region there. Tap a continent, or pick one below.' : 'No region there. Tap inside China, or pick one below.');
  };

  // World: the chosen region is painted on the globe. China: no province lines are drawn on the world
  // globe (two boundary sources must never be mixed), so a ring marks the region's middle instead.
  const highlight = useMemo(() => (scope === 'world' && chosen ? chosen.ids : new Set<string>()), [scope, chosen]);
  const marker: HeroRing | null = scope === 'china' && chosen ? { point: { lng: chosen.centre[0], lat: chosen.centre[1] }, label: chosen.label } : ring;
  const centre = chosen ? chosen.centre : CENTRE[scope];
  const pinpointRegion = chosen ? chosen.id : ALL_REGIONS;
  const count = QUESTION_COUNT[scope];
  const place = scope === 'world' ? 'country' : 'province';
  // "New" on the Daily tile every day, until that day's Daily is started or done (WM, 11 Dec 2026).
  const showNew = !dailyDone && !dailyInProgress;
  const closeDailyLink = (): void => window.location.replace(scope === 'world' ? '#/' : `#/${scope}`);
  const playDaily = (): void => {
    // The day when tapped, not when Play was drawn (a tab left open past 00:00 UTC).
    const now = utcDay();
    if (now !== today) {
      setTick((value) => value + 1);
      return;
    }
    onNavigate({ name: 'daily', scope, day: now, start: dailyInProgress ? 'resume' : 'new' });
  };

  const classicDetail = resumable
    ? `Question ${Math.min(resumable.index + 1, resumable.questions.length)} of ${resumable.questions.length}`
    : // The no-break space keeps the second number with its words when the tile takes two lines.
      `${count} ${place === 'country' ? 'countries' : 'provinces'}, ${count}\u00a0question types`;
  // Every game opens at its start screen, unless its "Skip this screen next time" is ticked (WM, 13 Dec 2026).
  // A screen with a round under way shows itself anyway, to offer it.
  const playClassic = (): void => onNavigate(resumable ? { name: 'classic', scope } : { name: 'classic', scope });

  // The other games: one row of picture tiles that scrolls sideways (WM, 21 Dec 2026). The detail is read out, not shown.
  // Order (WM, 21 Dec 2026): Review when due, Pinpoint, Name It, Size Off, Capital Flight, Characters (China), and
  // Silhouette at the far right.
  type Tile = { id: string; title: string; detail: string; image: string; badge?: string; region?: string; tag?: string; isNew?: boolean; go: () => void };
  // A round left under way shows on its tile (WM, 13 Dec 2026); the tap opens the start screen, which offers it.
  const underWay = useMemo(
    () =>
      new Set<string>([
        ...(inScope && inScope.mode === 'pinpoint' ? ['pinpoint'] : []),
        ...(inScope && inScope.mode === 'review' ? ['review'] : []),
        ...(['choice', 'bigger', 'silhouette', 'flight', 'characters'] as const).filter((game) => hasSavedRun(game, scope)),
      ]),
    [inScope, scope, tick], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // Capital Flight is marked New until a game of it is finished here, as the Daily is until it's played (WM, 21 Dec 2026).
  const flightNew = useMemo(() => loadBest(`flight:${scope}`) === null, [scope, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // The games a chosen region changes carry its name (WM, 15 Dec 2026). China's Name It always plays all of China.
  const tag = chosen ? regionTag(chosen.id, chosen.label) : undefined;
  const games: Tile[] = [
    // Classic is a tile like the others, first in the row and tagged as practice for the Daily, whose questions it
    // shares (WM, 21 Dec 2026; it had a row of its own, and before that shared one with the Daily).
    // As many cards as questions in its picture: China's has a sixth, 中 (WM, 16 Dec 2026).
    {
      id: 'classic',
      title: 'Classic',
      detail: resumable ? classicDetail : `Practice for the Daily. ${classicDetail}`,
      image: scope === 'china' ? tileClassicChina : tileClassic,
      tag: 'Daily practice',
      go: playClassic,
    },
    {
      id: 'pinpoint',
      title: 'Pinpoint',
      detail: chosen ? `Find places in ${chosen.label}` : `Find ${place === 'country' ? 'countries' : 'provinces'} on the map`,
      image: tilePinpoint,
      region: tag,
      go: () => onNavigate({ name: 'pinpoint', scope, tier: loadSettings().pinTier?.[scope] ?? 'easy', region: pinpointRegion }),
    },
    {
      id: 'choice',
      title: 'Name It',
      detail: chosen && scope === 'world' ? `Pick from four in ${chosen.label}` : 'Which place is it? Pick from four',
      image: tileNameIt,
      region: scope === 'world' ? tag : undefined,
      go: () => onNavigate({ name: 'choice', scope, region: pinpointRegion }),
    },
    { id: 'bigger', title: 'Size Off', detail: 'Keep the chain going', image: tileBigger, go: () => onNavigate({ name: 'bigger', scope }) },
    { id: 'flight', title: 'Capital Flight', detail: 'Which capital is furthest away?', image: tileFlight, isNew: flightNew, go: () => onNavigate({ name: 'flight', scope }) },
    ...(scope === 'china'
      ? [{ id: 'characters', title: 'Characters', detail: 'Read Chinese, find the place', image: tileCharacters, go: () => onNavigate({ name: 'characters', scope: 'china' }) }]
      : []),
    { id: 'silhouette', title: 'Silhouette', detail: 'Name the shape in six guesses', image: tileSilhouette, go: () => onNavigate({ name: 'silhouette', scope }) },
    ...(due
      ? [
          {
            id: 'review',
            title: 'Review',
            detail: `${Math.min(due, REVIEW_SIZE)} ${due === 1 ? 'place' : 'places'} due`,
            image: tileReview,
            badge: String(Math.min(due, REVIEW_SIZE)),
            go: () => onNavigate({ name: 'review', scope }),
          },
        ]
      : []),
  ];
  // Review, there only when places are due, comes first: the row scrolls sideways, and last it began out of sight
  // (WM, 21 Dec 2026).
  // A round under way says Resume in place of New: it can only be the first one.
  const tiles = [...games.filter((tile) => tile.id === 'review'), ...games.filter((tile) => tile.id !== 'review')].map((tile) =>
    underWay.has(tile.id) || (tile.id === 'classic' && resumable)
      ? { ...tile, detail: `In progress. ${tile.detail}`, paused: true, isNew: false }
      : tile.isNew
        ? { ...tile, detail: `New. ${tile.detail}`, paused: false }
        : { ...tile, paused: false },
  );

  return (
    <main className="app-shell home play screen-fit">
      <h1 className="sr-only" ref={headingRef} tabIndex={-1}>
        Play: {scope === 'world' ? 'World' : 'China'}
      </h1>
      <section className="progress-row" aria-label="Your progress">
        {/* Just under the top bar (WM, 8 Dec 2026). Both open Achievements (WM, 7 Dec 2026): the level bar at Level, the streak chip at Streak. */}
        <a
          className="level-cell progress-link"
          href={routeHash({ name: 'results', scope, focus: 'level' })}
          aria-label={`Level ${level.level}, ${formatNumber(totalXp)} XP in all, ${formatNumber(level.into)} of ${formatNumber(level.needed)} XP to level ${level.level + 1}. See your results`}
        >
          <LevelProgress info={level} compact totalXp={totalXp} />
        </a>
        {streak > 0 ? (
          <a
            className="streak-chip streak-link"
            href={routeHash({ name: 'results', scope, focus: 'streak' })}
            aria-label={`${streak}-day streak${freezes ? `, ${freezes} streak ${freezes === 1 ? 'freeze' : 'freezes'} saved` : ''}. See your streak`}
          >
            <Icon name="flame" /> {streak}
            {freezes ? (
              <span className="freezes" aria-hidden="true">
                {' '}
                <Icon name="snowflake" />
                {freezes}
              </span>
            ) : null}
          </a>
        ) : null}
      </section>
      {retired ? (
        <p className="notice" role="status">
          {retired} isn't available any more. Pick another game below.
        </p>
      ) : null}

      <button
        type="button"
        // The day's one event, so it leads the screen: a band across the top, above the globe (WM, 21 Dec 2026; it shared a
        // row with Classic from 7 Dec). Red border until today's Daily is done, then black (WM, 9 Dec 2026).
        className={`feature-tile daily-card daily-band${dailyDone ? ' daily-done' : dailyInProgress ? ' daily-in-progress' : ''}`}
        onClick={dailyDone ? () => onNavigate({ name: 'daily', scope, day: today }) : playDaily}
      >
        <img src={tileDaily} alt="" width={44} height={44} />
        <span className="feature-text">
          <span className="sr-only">{dailyDone ? 'See result and share: ' : dailyInProgress ? 'Resume today’s challenge: ' : 'Play today’s challenge: '}</span>
          {showNew ? (
            <span className="daily-new">
              <span className="sr-only">(</span>New<span className="sr-only">)</span>
            </span>
          ) : null}
          <span className="feature-title eyebrow">
            Daily {dailyLabel(dailyNo, today)}
          </span>
          {dailyDone ? (
            <span className="feature-detail daily-result">
              <strong>{formatNumber(dailyDone.scores.reduce((sum, v) => sum + v, 0))}</strong>
              <span className="sr-only"> of {formatNumber(dailyDone.max)}. Rounds: {dailyDone.scores.map((v) => BAND_LABEL[scoreBand(v)]).join(', ')}</span>
              <span className="daily-squares" aria-hidden="true">
                {dailyDone.scores.map((v, i) => (
                  <span key={i} className={`score-chip ${scoreBand(v)}`}>
                    {BAND_GLYPH[scoreBand(v)]}
                  </span>
                ))}
              </span>
            </span>
          ) : (
            <span className="feature-detail">
              {/* Unfinished: say so plainly, in place of the clock (WM, 10 Dec 2026). */}
              {dailyInProgress ? (
                <strong className="daily-resume">
                  Resume · Q{Math.min(dailyInProgress.index + 1, dailyInProgress.questions.length)} of {dailyInProgress.questions.length}
                </strong>
              ) : (
                <DailyCountdown />
              )}
            </span>
          )}
        </span>
        {/* What a tap does, drawn as the screen's main button; the whole band is the button, and its name already says it. */}
        <span className={dailyDone ? 'daily-go daily-go-done' : 'daily-go'} aria-hidden="true">
          {dailyDone ? 'Result' : dailyInProgress ? 'Resume' : 'Play'}
        </span>
      </button>

      <section className="play-stage" aria-label="Choose a region">
        <UpdateNotice />
        <HeroGlobe centre={centre} ring={marker} highlight={highlight} chosen={Boolean(chosen)} onPick={(point) => void pick(point)} />
        {/* Straight under the globe, and never empty (WM, 15 Dec 2026): it says the globe can be tapped. Its line is
            kept while the regions load, so text arriving later never shifts the page. The hint is for eyes only:
            the globe is hidden from screen readers, which have the region buttons. */}
        <p className="hero-caption" role="status">
          {pickNote ||
            (chosen ? (
              `${chosen.label}: ${scope === 'world' ? 'Pinpoint and Name It play' : 'Pinpoint plays'} this region.`
            ) : ring ? (
              <>
                Yesterday’s map answer: {ring.label}
              </>
            ) : regions.length ? (
              <span aria-hidden="true">{scope === 'world' ? 'Tap a continent, or pick a region below.' : 'Tap a part of China, or pick a region below.'}</span>
            ) : null)}
        </p>
        <div className="region-chips" role="group" aria-label={scope === 'world' ? 'Region' : 'Region of China'}>
          {/* Tile-shaped chips (WM, 8 Dec 2026): a small face inside a 40 px tall target. */}
          <button type="button" className="region-chip" aria-pressed={!chosen} onClick={() => choose(ALL_REGIONS)}>
            <span className="region-chip-face">{scope === 'world' ? 'Whole world' : 'All of China'}</span>
          </button>
          {regions.map((r) => (
            <button key={r.id} type="button" className="region-chip" aria-pressed={chosen?.id === r.id} onClick={() => choose(r.id)}>
              <span className="region-chip-face">{r.label}</span>
            </button>
          ))}
        </div>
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

      <nav className="mode-tiles" aria-label="Games" data-count={tiles.length}>
        {tiles.map((tile) => (
          <button key={tile.id} type="button" className={`mode-tile mode-${tile.id}`} onClick={tile.go}>
            <span className="mode-tile-art">
              <img src={tile.image} alt="" width={64} height={64} />
              {tile.region ? (
                <span className="mode-tile-badge mode-tile-region" aria-hidden="true">
                  {tile.region}
                </span>
              ) : tile.tag ? (
                <span className="mode-tile-badge mode-tile-tag" aria-hidden="true">
                  {tile.tag}
                </span>
              ) : null}
              {tile.paused ? (
                <span className="mode-tile-badge mode-tile-paused" aria-hidden="true">
                  Resume
                </span>
              ) : tile.isNew ? (
                <span className="mode-tile-badge mode-tile-new" aria-hidden="true">
                  New
                </span>
              ) : tile.badge ? (
                <span className="mode-tile-badge" aria-hidden="true">
                  {tile.badge}
                </span>
              ) : null}
            </span>
            <span className="mode-tile-title">{tile.title}</span>
            <span className="sr-only">{tile.detail}</span>
          </button>
        ))}
      </nav>

      {dailyLink ? <DailyLinkDialog scope={scope} day={dailyLink} onClose={closeDailyLink} onNavigate={onNavigate} /> : null}
    </main>
  );
};
