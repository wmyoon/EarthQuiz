// Home: pick a scope, see the globe, and be guessing within two taps (Play → first question).
// Loads only the light files (globe shapes, facts); the detailed map loads when a round starts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { loadFacts } from '../data/facts';
import { buildDailyQuestions, dailyNumber, msUntilNextDaily, utcDay } from '../engine/daily';
import { BAND_GLYPH, BAND_LABEL, HINT_COST, ROUND_MAX, scoreBand } from '../engine/scoring';
import { stampedIds } from '../engine/passport';
import { dailyLabel } from '../engine/share';
import { lightUnitsFromFacts } from '../lib/registry';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { loadCards, loadDaily, loadDailyProgress, loadDayStreak, loadFreezes, loadLevel, loadPassport, loadProgress, pendingYesterdayDaily } from '../store/progress';
import { duePlaceCount, nextDue, REVIEW_SIZE } from '../engine/srs';
import { LevelProgress } from '../ui/LevelProgress';
import { readSavedRound } from '../store/round';
import { GeoScope } from '../types';
import { HeroGlobe, HeroRing } from './HeroGlobe';

const SCOPES: Array<{ scope: GeoScope; label: string; local?: string }> = [
  { scope: 'world', label: 'World' },
  { scope: 'china', label: 'China', local: '中国' },
];

const CENTRE: Record<GeoScope, [number, number]> = { world: [15, 22], china: [104, 33] };

const QUESTION_COUNT: Record<GeoScope, number> = { world: 5, china: 6 };

const Logo = () => (
  <svg className="logo" viewBox="0 0 32 32" aria-hidden="true" focusable="false">
    <circle cx="16" cy="16" r="14" className="logo-ocean" />
    <circle cx="16" cy="16" r="8" className="logo-ring" />
    <circle cx="16" cy="16" r="2.5" className="logo-dot" />
  </svg>
);

type HomeProps = { scope: GeoScope; onNavigate: (route: Route) => void; focusOnMount?: boolean };

export const Home = ({ scope, onNavigate, focusOnMount = false }: HomeProps) => {
  // Bumped when another tab changes progress or this tab becomes visible, so Home never goes stale (N11).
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
  const progress = useMemo(() => loadProgress(scope), [scope, tick]); // eslint-disable-line react-hooks/exhaustive-deps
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
  const [unitCount, setUnitCount] = useState<number | null>(null);
  const [ring, setRing] = useState<HeroRing | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const review = useMemo(() => {
    const cards = loadCards();
    return { due: duePlaceCount(cards, scope), next: nextDue(cards, scope), any: Object.keys(cards).some((k) => k.startsWith(`${scope}:`)) };
  }, [scope, tick]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const yesterdayPending = useMemo(() => pendingYesterdayDaily(scope, today) ?? pendingYesterdayDaily(null, today), [scope, today, tick]);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let alive = true;
    setUnitCount(null);
    loadFacts(scope)
      .then((facts) => {
        if (!alive) return;
        setUnitCount(facts.units.length);
        // Ring yesterday's location answer, but only once the player has finished yesterday's Daily in this
        // scope. Never today's, and never one that can still be played: a Daily started before midnight
        // still counts after it, and past Dailies still earn XP (Gate 1, N10).
        const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
        const location = loadDaily(scope, yesterday)
          ? buildDailyQuestions(scope, lightUnitsFromFacts(facts), yesterday).find((q) => q.dimension === 'location')
          : undefined;
        setRing(location ? { point: location.unit.labelPoint, label: shortEnglishName(location.unit.name) } : null);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [scope, tick]);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  // Re-read with the rest of Home's state (tick), so a round in another tab shows up.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const stamps = useMemo(() => stampedIds(loadPassport(), scope).size, [scope, tick, progress]);
  const attempts = Object.values(progress.dimensions).reduce((sum, d) => sum + d.attempts, 0);
  const total = Object.values(progress.dimensions).reduce((sum, d) => sum + d.totalScore, 0);
  const average = attempts ? total / attempts : null;
  const count = QUESTION_COUNT[scope];
  const unitWord = scope === 'world' ? 'country' : 'province';

  return (
    <main className="app-shell home">
      <header className="home-top">
        <h1 className="wordmark" ref={headingRef} tabIndex={-1}>
          <Logo />
          Geofusion
        </h1>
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
      </header>

      <div className="scope-switch" role="group" aria-label="What to play">
        {SCOPES.map((item) => (
          <button
            key={item.scope}
            type="button"
            className={item.scope === scope ? 'scope-option active' : 'scope-option'}
            aria-pressed={item.scope === scope}
            onClick={() => onNavigate({ name: 'home', scope: item.scope })}
          >
            {item.label}
            {item.local ? (
              <span lang="zh-Hans" className="cjk">
                {' '}
                {item.local}
              </span>
            ) : null}
          </button>
        ))}
      </div>

      <HeroGlobe centre={CENTRE[scope]} ring={ring} />
      {/* Always rendered (space reserved), so the caption arriving with the facts file never shifts the page. */}
      <p className="hero-caption">
        {ring ? (
          <>
            <span aria-hidden="true">◎</span> Yesterday’s map answer: {ring.label}
          </>
        ) : null}
      </p>

      {yesterdayPending?.day ? (
        <section className="card play-card yesterday-card" aria-labelledby="yesterday-heading">
          <p className="eyebrow">Still counts for your streak</p>
          <h2 id="yesterday-heading">
            Finish yesterday’s {yesterdayPending.scope === scope ? '' : yesterdayPending.scope === 'world' ? 'World ' : 'China '}Daily
          </h2>
          <p className="meta">
            You started it before midnight UTC: question {Math.min(yesterdayPending.index + 1, yesterdayPending.questions.length)} of{' '}
            {yesterdayPending.questions.length}. Finish it today and it keeps your streak going.
          </p>
          <div className="play-actions">
            <button
              type="button"
              className="button primary"
              onClick={() => onNavigate({ name: 'daily', scope: yesterdayPending.scope, day: yesterdayPending.day!, start: 'resume' })}
            >
              Finish yesterday’s Daily
            </button>
          </div>
        </section>
      ) : null}

      <section className="card play-card daily-card" aria-labelledby="daily-heading">
        <p className="eyebrow">
          Daily challenge · {scope === 'world' ? 'World' : 'China'} {dailyLabel(dailyNo, today)}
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
            <p className="meta">Done for today. A new puzzle in {Math.max(0, Math.floor(msUntilNextDaily() / 3_600_000))} h (00:00 UTC).</p>
            <div className="play-actions">
              <button type="button" className="button primary" onClick={() => onNavigate({ name: 'daily', scope, day: today })}>
                See result and share
              </button>
            </div>
          </>
        ) : (
          <>
            <h2 id="daily-heading">{dailyInProgress ? 'Pick up today’s challenge' : 'Five rounds, one attempt'}</h2>
            <p className="meta">
              {dailyInProgress
                ? `Question ${Math.min(dailyInProgress.index + 1, dailyInProgress.questions.length)} of ${dailyInProgress.questions.length}`
                : 'The same five questions for everyone today. Untimed, about four minutes.'}
            </p>
            <div className="play-actions">
              <button
                type="button"
                className="button primary"
                onClick={() => {
                  // The day when tapped, not when Home was drawn (a tab left open past 00:00 UTC).
                  const now = utcDay();
                  if (now !== today) {
                    setTick((value) => value + 1);
                    return;
                  }
                  onNavigate({ name: 'daily', scope, day: now, start: dailyInProgress ? 'resume' : 'new' });
                }}
              >
                {dailyInProgress ? 'Resume today’s challenge' : 'Play today’s challenge'}
              </button>
            </div>
            <p className="rules-line">
              Scoring: up to {formatNumber(ROUND_MAX)} a question. Exact names score full marks; map pins score by distance
              from the border; estimates score full marks within ×1.1. A hint costs {formatNumber(HINT_COST)}.
            </p>
          </>
        )}
      </section>

      <section className="card play-card" aria-labelledby="play-heading">
        {resumable ? (
          <>
            <p className="eyebrow">Round in progress</p>
            <h2 id="play-heading">Pick up where you left off</h2>
            <p className="meta">
              Question {Math.min(resumable.index + 1, resumable.questions.length)} of {resumable.questions.length}
            </p>
            <div className="play-actions">
              <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope, start: 'resume' })}>
                Resume round
              </button>
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
                Start a new round
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="eyebrow">Classic · {scope === 'world' ? 'World' : 'China'}</p>
            <h2 id="play-heading">{count} questions, one of each kind</h2>
            <p className="meta">
              {scope === 'world'
                ? 'Name the outline, find it on the map, name the capital, estimate population and area.'
                : 'Outline, map, capital, population, area and Chinese name.'}{' '}
              Untimed; each question is about a different {unitWord}.
            </p>
            <div className="play-actions">
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
                Play Classic
              </button>
              {scope === 'china' ? (
                <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope })}>
                  Study the provinces
                </button>
              ) : null}
            </div>
          </>
        )}
        <p className="rules-line">
          Scoring: up to {formatNumber(ROUND_MAX)} a question. Exact names score full marks; map pins score by distance from
          the border; estimates score full marks within ×1.1. A hint costs {formatNumber(HINT_COST)}.
        </p>
        <details className="scoring">
          <summary>How scoring works</summary>
          <p>
            Up to {formatNumber(ROUND_MAX)} points a question, {formatNumber(ROUND_MAX * count)} a round. Exact names score full
            marks; close spellings get partial credit, but another {unitWord}’s name scores nothing. Map pins score full marks
            anywhere inside the border, then less the further away they land. Estimates score full marks within ×1.1 and fall
            smoothly to zero at ×4, the same for too high and too low. A hint costs {formatNumber(HINT_COST)}.
          </p>
        </details>
      </section>

      {review.any ? (
        <section className="card play-card" aria-labelledby="review-heading">
          <p className="eyebrow">Review · spaced repetition</p>
          <h2 id="review-heading">
            {review.due ? `${Math.min(review.due, REVIEW_SIZE)} ${review.due === 1 ? 'place' : 'places'} to review` : 'All caught up'}
          </h2>
          <p className="meta">
            {review.due
              ? 'The places you’re closest to forgetting. A finished Review also keeps your streak going.'
              : review.next
                ? `Next review due ${review.next.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`
                : ''}
          </p>
          {review.due ? (
            <div className="play-actions">
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'review', scope, start: 'new' })}>
                Review now
              </button>
            </div>
          ) : null}
        </section>
      ) : null}

      {scope === 'china' ? (
        <section className="card play-card" aria-labelledby="characters-heading">
          <p className="eyebrow">Characters · 简称</p>
          <h2 id="characters-heading">Read the characters, find the place</h2>
          <p className="meta">Find each division on the map from its Chinese name, or from its one-character short name (简称) alone.</p>
          <p className="meta scoring">Scoring: 5,000 on the first try, 2,500 on the second.</p>
          <div className="play-actions">
            <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'characters', scope: 'china', start: 'new' })}>
              Play Characters
            </button>
          </div>
        </section>
      ) : null}

      <section className="card play-card" aria-labelledby="sprint-heading">
        <p className="eyebrow">Sprint · timed</p>
        <h2 id="sprint-heading">Find them all, fast</h2>
        <p className="meta">Click every {unitWord} in a region against the clock.</p>
        <p className="meta scoring">Scoring: your time, plus 5 seconds a miss. Your best time is kept for each region.</p>
        <div className="play-actions">
          <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'sprint', scope, region: scope === 'world' ? 'europe' : 'east' })}>
            Choose a region
          </button>
        </div>
      </section>

      <section className="card play-card" aria-labelledby="hotcold-heading">
        <p className="eyebrow">Hot &amp; Cold · {scope === 'world' ? 'on the globe' : 'on the map'}</p>
        <h2 id="hotcold-heading">Find the mystery {unitWord}</h2>
        <p className="meta">Every guess is painted from cold to hot by how close it is. Unlimited guesses.</p>
        <p className="meta scoring">Scoring: 5,000 for a first-guess find, 150 less for each extra guess, never below 500.</p>
        <div className="play-actions">
          <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'hotcold', scope, start: 'new' })}>
            Play Hot &amp; Cold
          </button>
        </div>
      </section>

      <section className="card play-card" aria-labelledby="bigger-heading">
        <p className="eyebrow">Bigger or Smaller · quick play</p>
        <h2 id="bigger-heading">Which is bigger?</h2>
        <p className="meta">Two places: more people, or more area? Keep the chain going as long as you can.</p>
        <p className="meta scoring">Scoring: 1,000 for each right answer in a row; one wrong answer ends the chain.</p>
        <div className="play-actions">
          <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'bigger', scope, start: 'new' })}>
            Play Bigger or Smaller
          </button>
        </div>
      </section>

      <section className="card play-card" aria-labelledby="silhouette-heading">
        <p className="eyebrow">Silhouette · six guesses</p>
        <h2 id="silhouette-heading">Name the shape</h2>
        <p className="meta">Five mystery outlines. Wrong guesses show the distance, direction and how close you are.</p>
        <p className="meta scoring">Scoring: 5,000 for a first-guess answer, 800 less for each extra guess; six guesses each.</p>
        <div className="play-actions">
          <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'silhouette', scope, start: 'new' })}>
            Play Silhouette
          </button>
        </div>
      </section>

      <section className="card play-card" aria-labelledby="pinpoint-heading">
        <p className="eyebrow">Pinpoint · {scope === 'world' ? 'on the globe' : 'on the map'}</p>
        <h2 id="pinpoint-heading">Find five places</h2>
        <p className="meta">Drop a pin on each named {unitWord}; the closer, the more points. Pick a difficulty and a region.</p>
        <div className="play-actions">
          <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'pinpoint', scope, tier: 'easy', region: 'all' })}>
            Choose and play
          </button>
        </div>
      </section>

      <section className="card play-card" aria-labelledby="learn-heading">
        <p className="eyebrow">Learn · no score</p>
        <h2 id="learn-heading">Explore the {scope === 'world' ? 'globe' : 'map'}</h2>
        <p className="meta">Tap any {unitWord} to see its outline, capital, size and neighbours.</p>
        <div className="play-actions">
          <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope })}>
            Start exploring
          </button>
        </div>
      </section>

      <section className="progress-strip" aria-label="Your progress">
        <div className="level-cell">
          <span className="label">Level</span>
          <LevelProgress info={level} compact />
        </div>
        <div>
          <span className="label">Average</span>
          <strong>{average === null ? '–' : formatNumber(Math.round(average))}</strong>
        </div>
        <div>
          <span className="label">
            <a href={`#/passport/${scope}`}>Passport</a>
          </span>
          <strong>
            {stamps}
            {unitCount ? <small> / {unitCount}</small> : null}
          </strong>
        </div>
        <div>
          <span className="label">Day streak</span>
          <strong>{streak}</strong>
        </div>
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
