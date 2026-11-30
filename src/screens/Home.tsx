// Home: pick a scope, see the globe, and be guessing within two taps (Play → first question).
// Loads only the light files (globe shapes, facts); the detailed map loads when a round starts.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { loadFacts } from '../data/facts';
import { HINT_COST, ROUND_MAX, STRONG_SCORE } from '../engine/scoring';
import { formatNumber } from '../lib/strings';
import { currentStreak, loadProgress } from '../store/progress';
import { readSavedRound } from '../store/round';
import { GeoScope } from '../types';
import { HeroGlobe } from './HeroGlobe';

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
  const progress = useMemo(() => loadProgress(scope), [scope]);
  const saved = useMemo(() => readSavedRound(), []);
  const resumable = saved && saved.scope === scope && saved.index < saved.questions.length ? saved : null;
  const streak = currentStreak(progress);
  const [unitCount, setUnitCount] = useState<number | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => {
    let alive = true;
    setUnitCount(null);
    loadFacts(scope)
      .then((facts) => alive && setUnitCount(facts.units.length))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [scope]);

  useEffect(() => {
    if (focusOnMount) headingRef.current?.focus({ preventScroll: true });
  }, [focusOnMount]);

  const mastered = Object.entries(progress.units).filter(([key, unit]) => key.startsWith(`${scope}:`) && unit.lastScore >= STRONG_SCORE).length;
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
          <p className="streak-chip" aria-label={`${streak}-day streak`}>
            <span aria-hidden="true">🔥</span> {streak}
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

      <HeroGlobe centre={CENTRE[scope]} />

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
              <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope, start: 'new' })}>
                Play
              </button>
              {scope === 'china' ? (
                <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'classic', scope })}>
                  Study the provinces
                </button>
              ) : null}
            </div>
          </>
        )}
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

      <section className="progress-strip" aria-label="Your progress">
        <div>
          <span className="label">Rounds</span>
          <strong>{formatNumber(progress.roundsPlayed)}</strong>
        </div>
        <div>
          <span className="label">Average</span>
          <strong>{average === null ? '–' : formatNumber(Math.round(average))}</strong>
        </div>
        <div>
          <span className="label">Known well</span>
          <strong>
            {mastered}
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
