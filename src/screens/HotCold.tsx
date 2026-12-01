// Hot & Cold: one mystery place, unlimited guesses. Each guess is painted cold → hot by its border distance
// to the target, on the 3D globe (World) or the Albers map (China); a list gives the same in words and km.
// Nothing about the target is drawn until it is found or the player gives up.
import { FormEvent, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { borderDistanceKm, hotColdScore, warmth, warmthColour, warmthWord } from '../engine/hotcold';
import type { LevelInfo } from '../engine/levels';
import { buildRoundQuestions } from '../engine/picker';
import { inTier } from '../engine/pinpoint';
import { findPlace } from '../engine/silhouette';
import { unitSrsWeight } from '../engine/srs';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import { loadCards, loadSettings, recordScoredRound } from '../store/progress';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { NewStamps } from '../ui/NewStamps';
import { AlbersPainted } from './AlbersPainted';
import { MiniGlobe } from './MiniGlobe';

const HotColdGlobe3D = lazy(() => import('./HotColdGlobe3D'));
const SAVE_KEY = 'geofusion-hotcold-round';
/** Shared with other tabs through sharedRun (R9-2). */
type Saved = Versioned & { scope: GeoScope; targetId: string; guesses: string[]; done: boolean; gaveUp: boolean };

const readSaved = (scope: GeoScope): Saved | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
    if (!saved || saved.scope !== scope || typeof saved.runId !== 'string') return null;
    // Another tab may have moved this run on (or finished it): resume from the newest state.
    const newest = latestRun(saved);
    return newest.done || newest.gone ? null : newest;
  } catch {
    return null;
  }
};
const writeSaved = (saved: Saved | null): void => {
  try {
    if (saved && !saved.done) sessionStorage.setItem(SAVE_KEY, JSON.stringify(saved));
    else sessionStorage.removeItem(SAVE_KEY);
  } catch {
    // resume just isn't offered
  }
};

const shapesCache: Partial<Record<GeoScope, Promise<GlobeShapes>>> = {};
const SIZE = 340;

type Props = { scope: GeoScope; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const HotCold = ({ scope, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  // Never wider than a phone screen less the page, card and panel padding (Gate 2, R1-4, R4-4).
  const size = typeof window === 'undefined' ? SIZE : Math.max(220, Math.min(SIZE, window.innerWidth - 112));
  const [shapes, setShapes] = useState<GlobeShapes | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState<Saved | null>(null);
  const [savedForResume] = useState<Saved | null>(() => readSaved(scope));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [announce, setAnnounce] = useState('');
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo; newStamps?: string[] } | null>(null);
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const plays = useRef(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const use3d = useMemo(
    () => scope === 'world' && !prefersReducedMotion() && hasWebGL() && !isLowPower() && loadSettings().surface !== 'flat',
    [scope],
  );

  useEffect(() => {
    let alive = true;
    Promise.all([loadRegistry(scope), (shapesCache[scope] ??= loadGlobe(scope))])
      .then(([bundle, s]) => {
        if (!alive) return;
        setRegistry(bundle);
        setShapes(s);
      })
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);

  const byId = useMemo(() => new Map((registry?.units ?? []).map((u) => [u.id, u])), [registry]);
  const label = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);
  const target = round ? byId.get(round.targetId) ?? null : null;

  // Distances, computed once per guess (coarse shapes; clues, not scores).
  const rows = useMemo(() => {
    if (!round || !shapes) return [];
    const targetShape = shapes.units.get(round.targetId);
    return round.guesses
      .map((id, order) => {
        const unit = byId.get(id);
        const shape = shapes.units.get(id);
        if (!unit || !shape || !targetShape) return null;
        const km = id === round.targetId ? 0 : borderDistanceKm(shape, targetShape);
        const w = id === round.targetId ? 1 : warmth(scope, km);
        return { id, unit, km, w, order, found: id === round.targetId };
      })
      .filter((r): r is NonNullable<typeof r> => r !== null);
  }, [round, shapes, byId, scope]);
  const sorted = useMemo(() => [...rows].sort((a, b) => Number(b.found) - Number(a.found) || a.km - b.km), [rows]);
  const fills = useMemo(() => new Map(rows.filter((r) => !r.found).map((r) => [r.id, warmthColour(r.w)])), [rows]);
  const lastGuess = rows.length ? rows[rows.length - 1] : null;
  const solved = rows.some((r) => r.found);
  const done = Boolean(round?.done);
  const score = round ? hotColdScore(round.guesses.length, solved) : 0;

  const start = (): void => {
    if (!registry) return;
    plays.current += 1;
    const cards = loadCards();
    const pool = registry.units.filter((u) => scope === 'china' || inTier(u, scope, 'medium'));
    const [question] = buildRoundQuestions(scope, pool, ['location'], seed + plays.current * 7919 + 67, new Set(round ? [round.targetId] : []), {}, (id) =>
      unitSrsWeight(cards, scope, id),
    );
    const next: Saved = { runId: newRunId(), v: 0, scope, targetId: question.unit.id, guesses: [], done: false, gaveUp: false };
    publishRun(next);
    setRound(next);
    setXp(null);
    setText('');
    setError('');
    setAnnounce('');
    writeSaved(next);
  };

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || !shapes || autoStarted.current || !autoStart) return;
    autoStarted.current = true;
    if (autoStart === 'resume' && savedForResume) setRound(((r) => (r.gone ? null : r))(latestRun(savedForResume)));
    else start();
    window.history.replaceState(null, '', `#/hotcold/${scope}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, shapes, autoStart]);

  useEffect(() => {
    if (done) headingRef.current?.focus();
    else inputRef.current?.focus({ preventScroll: true });
  }, [done, round?.targetId]);

  const finish = (next: Saved, found: boolean): void => {
    const used = next.guesses.length;
    const points = hotColdScore(used, found);
    setXp(
      recordScoredRound(scope, [{ dimension: 'location', unit: { id: next.targetId } }], [
        {
          dimension: 'location',
          rawScore: points,
          finalScore: points,
          hintUsed: false,
          isCorrect: found && used === 1 /* only a first-guess find is "knew it" (Gate 2, R2-5) */,
          guessLabel: `${used} ${used === 1 ? 'guess' : 'guesses'}`,
          answerLabel: byId.get(next.targetId)?.name ?? next.targetId,
          feedback: '',
        },
      ]),
    );
  };

  /** True (and the newer state shown) if another tab has moved this run on: nothing is scored here. */
  const behind = (): boolean => {
    if (!round) return false;
    const newest = latestRun(round);
    if (newest === round) return false;
    if (newest.gone) {
      setRound(null);
      writeSaved(null);
      setError('This game can’t be continued here any more. Start a new one.');
      return true;
    }
    setRound(newest);
    writeSaved(newest);
    setAnnounce(newest.done ? 'This round was finished in another tab.' : 'Updated from another tab.');
    return true;
  };

  const guess = (event: FormEvent): void => {
    event.preventDefault();
    if (!round || done || !registry || !shapes) return;
    if (behind()) return;
    const place = findPlace(text, registry.units);
    if (!place) {
      setError(text.trim() ? `“${text.trim()}” isn’t one of the places in this quiz.` : 'Type a name first.');
      return;
    }
    if (round.guesses.includes(place.id)) {
      setError(`You already guessed ${label(place)}.`);
      return;
    }
    setError('');
    setText('');
    const found = place.id === round.targetId;
    const next = advanceRun(round, { guesses: [...round.guesses, place.id], done: found });
    setRound(next);
    writeSaved(next);
    if (found) {
      setAnnounce(`${label(place)}: found it in ${next.guesses.length} ${next.guesses.length === 1 ? 'guess' : 'guesses'}.`);
      finish(next, true);
    } else {
      const km = borderDistanceKm(shapes.units.get(place.id)!, shapes.units.get(round.targetId)!);
      setAnnounce(`${label(place)}: ${warmthWord(warmth(scope, km))}, ${formatNumber(Math.round(km))} km away.`);
    }
  };

  const giveUp = (): void => {
    if (!round || done) return;
    if (behind()) return;
    const next = advanceRun(round, { done: true, gaveUp: true });
    setRound(next);
    writeSaved(null);
    finish(next, false);
  };

  const focus = done && target ? target.labelPoint : lastGuess ? lastGuess.unit.labelPoint : null;
  const names = useMemo(() => (registry ? registry.units.map((u) => label(u)).sort((a, b) => a.localeCompare(b)) : []), [registry]);

  return (
    <main className="app-shell">
      <header className="hero card hero-compact">
        <div>
          <p className="eyebrow">
            <a className="home-link" href={scope === 'world' ? '#/' : '#/china'}>
              ← Geofusion
            </a>{' '}
            · Hot &amp; Cold
          </p>
          <h1>{scope === 'world' ? 'World countries' : 'China’s provinces'}</h1>
        </div>
        {round ? (
          <dl className="hero-stats hero-stats-round">
            <div>
              <dt>Guesses</dt>
              <dd>{round.guesses.length}</dd>
            </div>
            <div>
              <dt>Worth</dt>
              <dd>{formatNumber(done ? score : hotColdScore(round.guesses.length + 1, true))}</dd>
            </div>
          </dl>
        ) : null}
      </header>

      <section className="card quiz-card hotcold">
        {failed ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry || !shapes ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          <>
            <p className="eyebrow">Hot &amp; Cold · {scope === 'world' ? 'World' : 'China'}</p>
            <h2>Find the mystery {scope === 'world' ? 'country' : 'province'}</h2>
            <p>
              Guess any place: it’s painted from cold (far) to hot (near) by its distance to the mystery one, and the list
              shows the distance in km. Neighbours are “touching”. {formatNumber(5000)} for a first-guess find,{' '}
              {formatNumber(150)} less for each extra guess, never below {formatNumber(500)}.
            </p>
            <div className="actions-row">
              {savedForResume ? (
                <button type="button" className="button primary" onClick={() => setRound(((r) => (r.gone ? null : r))(latestRun(savedForResume)))}>
                  Resume ({savedForResume.guesses.length} guesses so far)
                </button>
              ) : null}
              <button type="button" className={savedForResume ? 'button secondary' : 'button primary'} onClick={start}>
                {savedForResume ? 'Start a new one' : 'Play'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="hotcold-surface">
              {scope === 'world' ? (
                use3d && focus !== undefined ? (
                  <Suspense fallback={<MiniGlobe scope="world" centre={focus ?? { lat: 20, lng: 10 }} size={size} fills={fills} targetId={done ? round.targetId : undefined} />}>
                    <HotColdGlobe3D shapes={shapes} fills={fills} focus={focus} targetId={done ? round.targetId : undefined} size={size} />
                  </Suspense>
                ) : (
                  <MiniGlobe scope="world" centre={focus ?? { lat: 20, lng: 10 }} size={size} fills={fills} targetId={done ? round.targetId : undefined} />
                )
              ) : (
                <AlbersPainted fills={fills} targetId={done ? round.targetId : undefined} />
              )}
              <p className="legend" aria-hidden="true">
                <span className="legend-swatch" style={{ background: warmthColour(0) }} /> cold
                <span className="legend-swatch" style={{ background: warmthColour(0.5) }} /> warm
                <span className="legend-swatch" style={{ background: warmthColour(1) }} /> hot
              </p>
            </div>

            <p className="sr-only" role="status">
              {announce}
            </p>

            {done ? (
              <section className={`feedback ${solved ? 'great' : 'miss'}`}>
                <h2 ref={headingRef} tabIndex={-1}>
                  {solved ? `Found: ${target ? label(target) : ''}` : `It was ${target ? label(target) : ''}`}
                </h2>
                <p>
                  {solved
                    ? `${round.guesses.length} ${round.guesses.length === 1 ? 'guess' : 'guesses'}: ${formatNumber(score)} points.`
                    : 'No points this time.'}
                </p>
                {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
                {xp?.newStamps?.length && registry ? (
                  <NewStamps scope={scope} names={xp.newStamps.map((id) => shortEnglishName(registry.units.find((u) => u.id === id)?.name ?? id))} />
                ) : null}
                <div className="actions-row">
                  <button type="button" className="button primary" onClick={start}>
                    Play again
                  </button>
                  <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope, place: round.targetId })}>
                    Study in Learn
                  </button>
                  <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'home', scope })}>
                    Home
                  </button>
                </div>
              </section>
            ) : (
              <form className="guess-form" onSubmit={guess} noValidate>
                <label htmlFor="hotcold-guess" className="field">
                  <span>Your guess</span>
                  <input
                    id="hotcold-guess"
                    ref={inputRef}
                    type="text"
                    list="hotcold-names"
                    autoComplete="off"
                    value={text}
                    onChange={(event) => {
                      setText(event.target.value);
                      setError('');
                    }}
                    aria-describedby="hotcold-error"
                  />
                </label>
                <datalist id="hotcold-names">
                  {names.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                <p id="hotcold-error" className="error-text" role="alert">
                  {error}
                </p>
                <div className="actions-row">
                  <button type="submit" className="button primary">
                    Guess
                  </button>
                  <button type="button" className="text-button" onClick={giveUp}>
                    Give up
                  </button>
                </div>
              </form>
            )}

            {sorted.length ? (
              <table className="guess-table">
                <caption className="sr-only">Your guesses, nearest first</caption>
                <thead>
                  <tr>
                    <th scope="col">Guess</th>
                    <th scope="col">Distance</th>
                    <th scope="col">Warmth</th>
                  </tr>
                </thead>
                <tbody>
                  {sorted.map((r) => (
                    <tr key={r.id} className={r.found ? 'correct' : ''}>
                      <td>{label(r.unit)}</td>
                      <td>{r.found ? '–' : `${formatNumber(Math.round(r.km))} km`}</td>
                      <td>
                        <span className="legend-swatch" style={{ background: r.found ? 'var(--color-target)' : warmthColour(r.w) }} aria-hidden="true" />{' '}
                        {r.found ? 'found' : warmthWord(r.w)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
};
