// Bigger or Smaller: two places, one question (more people? larger?). Choose; the reveal shows both
// figures and the two outlines at true relative scale. The chain runs until the first wrong answer.
// Before answering only the names are shown: any outline drawn beforehand (even each fitted to its own
// box, even at equal detail) let "pick the more intricate shape" beat chance with no knowledge, because
// big countries tend to have more irregular outlines (Gate 2, R7-3, R8-3).
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { isRight, metricValue, nextPair, Pair, PAIR_POINTS, biggerPool, winner } from '../engine/bigger';
import type { LevelInfo } from '../engine/levels';
import { geometryToFittedPath, outlineSpan } from '../lib/geo';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { awardXp, loadBest, recordBest } from '../store/progress';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { useInRound } from '../ui/AppShell';

const BOX = 220;
const SAVE_KEY = 'geofusion-bigger-chain';

/** The current pair (and its answer once given), shared with other tabs through sharedRun (R9-2). */
type Saved = Versioned & {
  scope: GeoScope;
  /** Chain length before this pair. */
  chain: number;
  aId: string;
  bId: string;
  metric: 'population' | 'area';
  used: string[];
  choice?: string | null;
};

const readSaved = (scope: GeoScope): Saved | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
    if (!saved || saved.scope !== scope || typeof saved.runId !== 'string') return null;
    const newest = latestRun(saved);
    return newest.gone ? null : newest;
  } catch {
    return null;
  }
};
const writeSaved = (saved: Saved | null): void => {
  try {
    if (saved) sessionStorage.setItem(SAVE_KEY, JSON.stringify(saved));
    else sessionStorage.removeItem(SAVE_KEY);
  } catch {
    // resume just isn't offered
  }
};

const QUESTION: Record<'population' | 'area', string> = { population: 'Which has more people?', area: 'Which is larger?' };

type Props = { scope: GeoScope; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Bigger = ({ scope, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [pair, setPair] = useState<Pair | null>(null);
  const [chain, setChain] = useState(0);
  const [used, setUsed] = useState<string[]>([]);
  const [choice, setChoice] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  useInRound(Boolean(pair) && !over);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [best, setBest] = useState<{ best: number | null; isNew: boolean }>(() => ({ best: loadBest(`bigger:${scope}`), isNew: false }));
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const step = useRef(0);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const shownAt = useRef(0);
  const run = useRef<Saved | null>(null);

  useEffect(() => {
    let alive = true;
    loadRegistry(scope)
      .then((bundle) => alive && setRegistry(bundle))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);

  const pool = useMemo(() => (registry ? biggerPool(scope, registry.units) : []), [registry, scope]);
  const byId = useMemo(() => new Map((registry?.units ?? []).map((u) => [u.id, u])), [registry]);
  const name = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);

  const showPair = (next: Pair, chainNow: number, usedNow: string[], fresh = false): void => {
    setPair(next);
    setChoice(null);
    shownAt.current = performance.now();
    const change = { scope, chain: chainNow, aId: next.a.id, bId: next.b.id, metric: next.metric, used: usedNow, choice: null };
    if (fresh || !run.current) {
      run.current = { runId: newRunId(), v: 0, ...change };
      publishRun(run.current);
    } else {
      run.current = advanceRun(run.current, change);
    }
    writeSaved(run.current);
  };

  /** Shows a run's state as saved (resume, or another tab moved on); scores nothing. */
  const applySaved = (saved: Saved): boolean => {
    const a = byId.get(saved.aId);
    const b = byId.get(saved.bId);
    if (!a || !b) return false;
    const shown: Pair = { a, b, metric: saved.metric };
    run.current = saved;
    setPair(shown);
    setUsed(saved.used);
    setOver(false);
    setChoice(saved.choice ?? null);
    setChain(saved.chain + (saved.choice && isRight(shown, saved.choice) ? 1 : 0));
    shownAt.current = performance.now();
    writeSaved(saved.choice && !isRight(shown, saved.choice) ? null : saved);
    return true;
  };

  /** True (and the newer state shown) if another tab has moved this run on. */
  const behind = (): boolean => {
    if (!run.current) return false;
    const newest = latestRun(run.current);
    if (newest === run.current) return false;
    if (newest.gone) {
      // The run can't be continued here any more: back to the start screen, nothing scored.
      run.current = null;
      writeSaved(null);
      setPair(null);
      setChoice(null);
      return true;
    }
    return applySaved(newest);
  };

  const start = (): void => {
    if (!pool.length) return;
    step.current += 1;
    setChain(0);
    setOver(false);
    setXp(null);
    const first = nextPair(pool, seed + step.current * 7919);
    const usedNow = [first.a.id, first.b.id];
    setUsed(usedNow);
    showPair(first, 0, usedNow, true);
  };

  const resume = (saved: Saved): void => {
    const newest = latestRun(saved);
    // A run pushed out of storage can't be resumed (R10-2, R11-4).
    if (newest.gone || !applySaved(newest)) start();
  };

  const saved = useMemo(() => (registry ? readSaved(scope) : null), [registry, scope]);
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current || !autoStart) return;
    autoStarted.current = true;
    if (autoStart === 'resume' && saved) resume(saved);
    else start();
    window.history.replaceState(null, '', `#/bigger/${scope}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);

  useEffect(() => {
    if (over) headingRef.current?.focus();
    else if (choice) nextRef.current?.focus();
    else firstRef.current?.focus({ preventScroll: true });
  }, [pair, choice, over]);

  const choose = (id: string): void => {
    if (!pair || choice || performance.now() - shownAt.current < 350) return; // double-tap guard
    if (behind()) return;
    setChoice(id);
    // A wrong answer ends the chain: marked finished, so storage drops it before runs in progress.
    if (run.current) run.current = advanceRun(run.current, { choice: id, finished: !isRight(pair, id) });
    writeSaved(run.current);
    if (isRight(pair, id)) {
      setChain((value) => value + 1);
    } else {
      // Chain over: record XP (1,000 a right answer → 10 XP) and the best chain.
      writeSaved(null);
      setXp(awardXp(chain * PAIR_POINTS));
      const result = recordBest(`bigger:${scope}`, chain);
      setBest({ best: result.isNew ? chain : result.previous, isNew: result.isNew && result.previous !== null && chain > 0 });
    }
  };

  const next = (): void => {
    if (!pair || !choice) return;
    if (behind()) return;
    if (!isRight(pair, choice)) {
      setOver(true);
      return;
    }
    step.current += 1;
    const carried = winner(pair);
    const following = nextPair(pool, seed + step.current * 7919, carried, new Set(used));
    // Usually one newcomer; two when the pair started afresh (R6-1).
    const usedNow = [...used, ...[following.a.id, following.b.id].filter((id) => id !== carried.id && !used.includes(id))];
    setUsed(usedNow);
    showPair(following, chain, usedNow);
  };

  // Keyboard: 1 / ← picks the left place, 2 / → the right; Enter goes on.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (!pair || over || event.target instanceof HTMLInputElement) return;
      if (!choice && (event.key === '1' || event.key === 'ArrowLeft')) choose(pair.a.id);
      if (!choice && (event.key === '2' || event.key === 'ArrowRight')) choose(pair.b.id);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // One shared scale after the answer: the two outlines at true relative size.
  const trueScale = useMemo(() => {
    if (!pair || !choice) return undefined;
    const span = Math.max(outlineSpan(pair.a.outlineGeometry ?? pair.a.geometry), outlineSpan(pair.b.outlineGeometry ?? pair.b.geometry));
    return (BOX - 24) / span;
  }, [pair, choice]);

  // Only after the answer: the full shapes at true relative scale.
  const outline = (unit: GeoUnitRecord): string => geometryToFittedPath(unit.outlineGeometry ?? unit.geometry, BOX, BOX, 12, trueScale);

  const format = (unit: GeoUnitRecord, metric: 'population' | 'area'): string =>
    metric === 'population' ? `${formatNumber(metricValue(unit, metric))} people` : `${formatNumber(metricValue(unit, metric))} km²`;

  return (
    <main className="app-shell">
      <header className="hero card hero-compact">
        <div>
          <p className="eyebrow">
            <a className="home-link" href={scope === 'world' ? '#/' : '#/china'}>
              ← Geofusion
            </a>{' '}
            · Bigger or Smaller
          </p>
          <h1>{scope === 'world' ? 'World countries' : 'China’s provinces'}</h1>
        </div>
        {pair && !over ? (
          <dl className="hero-stats hero-stats-round">
            <div>
              <dt>Chain</dt>
              <dd>{chain}</dd>
            </div>
            <div>
              <dt>Best</dt>
              <dd>{best.best ?? '–'}</dd>
            </div>
          </dl>
        ) : null}
      </header>

      <section className="card quiz-card bigger">
        {failed ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !pair ? (
          <>
            <p className="eyebrow">Bigger or Smaller · {scope === 'world' ? 'World' : 'China'}</p>
            <h2>How long a chain can you build?</h2>
            <p>
              Two places, one question: which has more people, or which is larger? Each right answer is worth{' '}
              {formatNumber(PAIR_POINTS)} and the winner usually stays on for the next pair. One wrong answer ends the chain. Near-ties
              (within 5%) are never asked. Keys: 1 or ← for the left place, 2 or → for the right.
            </p>
            {best.best !== null ? <p className="meta">Your best chain: {best.best}</p> : null}
            <div className="actions-row">
              {saved ? (
                <button type="button" className="button primary" onClick={() => resume(saved)}>
                  Resume (chain of {saved.chain})
                </button>
              ) : null}
              <button type="button" className={saved ? 'button secondary' : 'button primary'} onClick={start}>
                {saved ? 'Start a new chain' : 'Play'}
              </button>
            </div>
          </>
        ) : over ? (
          <>
            <p className="eyebrow">Chain over · {scope === 'world' ? 'World' : 'China'}</p>
            <h2 ref={headingRef} tabIndex={-1}>
              Chain of {chain}
            </h2>
            {best.isNew ? <p className="badge">New best chain!</p> : best.best !== null ? <p className="meta">Your best chain: {best.best}</p> : null}
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            <div className="actions-row">
              <button type="button" className="button primary" onClick={start}>
                Play again
              </button>
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope, place: winner(pair).id })}>
                Study in Learn
              </button>
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'home', scope })}>
                Home
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="eyebrow">Pair {chain + 1}</p>
            <h2>{QUESTION[pair.metric]}</h2>
            {/* Always mounted, so the result is announced reliably when it appears. */}
            <p className="sr-only" role="status">
              {choice
                ? isRight(pair, choice)
                  ? `Right: chain of ${chain}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                  : `Not this time: ${name(winner(pair))} is ${pair.metric === 'population' ? 'more populous' : 'larger'}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                : ''}
            </p>
            <div className="pair" role="group" aria-label={QUESTION[pair.metric]}>
              {[pair.a, pair.b].map((unit, index) => {
                const right = choice ? winner(pair).id === unit.id : false;
                const picked = choice === unit.id;
                return (
                  <button
                    key={unit.id}
                    type="button"
                    ref={index === 0 ? firstRef : undefined}
                    className={`pair-option${choice ? (right ? ' right' : ' wrong') : ''}${picked ? ' picked' : ''}`}
                    onClick={() => choose(unit.id)}
                    aria-disabled={Boolean(choice)}
                    aria-keyshortcuts={index === 0 ? '1 ArrowLeft' : '2 ArrowRight'}
                  >
                    <svg viewBox={`0 0 ${BOX} ${BOX}`} aria-hidden="true" focusable="false" className="pair-outline">
                      {choice ? (
                        <path d={outline(unit)} />
                      ) : (
                        <text x={BOX / 2} y={BOX / 2} className="pair-unknown" textAnchor="middle" dominantBaseline="central">
                          ?
                        </text>
                      )}
                    </svg>
                    <span className="pair-name">
                      {name(unit)}
                      {unit.nameLocal ? (
                        <span lang="zh-Hans" className="cjk">
                          {' '}
                          {shortChineseName(unit.nameLocal)}
                        </span>
                      ) : null}
                    </span>
                    {choice ? (
                      <span className="pair-value">
                        {format(unit, pair.metric)} {right ? <span aria-label={pair.metric === 'population' ? 'the more populous' : 'the larger'}>▲</span> : null}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
            {choice ? (
              <section className={`feedback ${isRight(pair, choice) ? 'great' : 'miss'}`}>
                <p>
                  <strong>{isRight(pair, choice) ? `Right: chain of ${chain}.` : `Not this time: ${name(winner(pair))} is ${pair.metric === 'population' ? 'more populous' : 'larger'}.`}</strong>{' '}
                  Their outlines, at true relative scale.
                </p>
                <button type="button" className="button primary" ref={nextRef} onClick={next}>
                  {isRight(pair, choice) ? 'Next pair →' : 'See the result'}
                </button>
              </section>
            ) : null}
          </>
        )}
      </section>
    </main>
  );
};
