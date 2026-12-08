// Bigger or Smaller: two places, one question (more people? larger?). Choose; the reveal shows both
// figures and the two outlines at true relative scale. The chain runs until the first wrong answer.
// Before answering only the names are shown: any outline drawn beforehand (even each fitted to its own
// box, even at equal detail) let "pick the more intricate shape" beat chance with no knowledge, because
// big countries tend to have more irregular outlines (Gate 2, R7-3, R8-3).
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { askFor, Carry, firstPair, isRight, metricValue, nextInChain, Pair, PAIR_POINTS, biggerPool, winner } from '../engine/bigger';
import type { LevelInfo } from '../engine/levels';
import { geometryToFittedPath, outlineSpan } from '../lib/geo';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { MetricIcon } from '../ui/MetricIcon';
import { PeoplePattern } from '../ui/people';
import { awardXp, loadBest, recordBest } from '../store/progress';
import { recordRound } from '../beta/records';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { useInRound } from '../ui/AppShell';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { SheetButton } from '../ui/Sheet';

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
  /** The place carried over from the last pair, and how many pairs in a row it has now been on. */
  carriedId?: string;
  stay?: number;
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

// Phase 3f: a separate best-chain record, since the rules changed (the old one stays in storage).
const BEST_KEY = (scope: GeoScope): string => `bigger2:${scope}`;

// Always the bigger one (WM, 7 Dec 2026); old saved chains that asked for "less" still read right.
const question = (pair: Pair): string =>
  pair.metric === 'population'
    ? pair.ask === 'less'
      ? 'Which has fewer people?'
      : 'Which has more people?'
    : pair.ask === 'less'
      ? 'Which is smaller?'
      : 'Which has the larger area?';
/** Why the right answer is right: "has more people", "is smaller"… */
const because = (pair: Pair): string =>
  pair.metric === 'population' ? (pair.ask === 'less' ? 'has fewer people' : 'has more people') : pair.ask === 'less' ? 'is smaller' : 'has the larger area';

type Props = { scope: GeoScope; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Bigger = ({ scope, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [pair, setPair] = useState<Pair | null>(null);
  const [chain, setChain] = useState(0);
  const [used, setUsed] = useState<string[]>([]);
  const [choice, setChoice] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [carry, setCarry] = useState<Carry>(null);
  useInRound(Boolean(pair) && !over);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [best, setBest] = useState<{ best: number | null; isNew: boolean }>(() => ({ best: loadBest(BEST_KEY(scope)), isNew: false }));
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const patternId = `people${useId().replace(/:/g, '')}`;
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

  const showPair = (next: Pair, chainNow: number, usedNow: string[], fresh = false, carried: Carry = null): void => {
    setPair(next);
    setChoice(null);
    setCarry(carried);
    shownAt.current = performance.now();
    const change = { scope, chain: chainNow, aId: next.a.id, bId: next.b.id, metric: next.metric, used: usedNow, choice: null, carriedId: carried?.id, stay: carried?.stay };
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
    const shown: Pair = { a, b, metric: saved.metric, ask: askFor(saved.chain) };
    run.current = saved;
    setPair(shown);
    setCarry(saved.carriedId ? { id: saved.carriedId, stay: saved.stay ?? 1 } : null);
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
    const first = firstPair(pool, seed + step.current * 7919);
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
    else if (choice) nextRef.current?.focus({ preventScroll: true }); // no scroll: the cards stay put on reveal
    else firstRef.current?.focus({ preventScroll: true });
  }, [pair, choice, over]);

  const choose = (id: string): void => {
    if (!pair || choice || performance.now() - shownAt.current < 350) return; // double-tap guard
    if (behind()) return;
    setChoice(id);
    // A wrong answer ends the chain: marked finished, so storage drops it before runs in progress.
    if (run.current) run.current = advanceRun(run.current, { choice: id, finished: !isRight(pair, id) });
    writeSaved(run.current);
    play(isRight(pair, id) ? 'great' : 'miss');
    if (isRight(pair, id)) {
      setChain((value) => value + 1);
    } else {
      // Chain over: record XP (practice XP when the chain scored; engine/levels.ts) and the best chain.
      writeSaved(null);
      setXp(awardXp(chain * PAIR_POINTS, { scope, mode: 'bigger', score: chain, note: `${chain} in a row` }));
      // The chain's length out of the pairs answered (the last one wrong).
      recordRound({ mode: 'bigger', scope, score: chain, max: chain + 1, questions: chain + 1 });
      const result = recordBest(BEST_KEY(scope), chain);
      setBest({ best: result.isNew ? chain : result.previous, isNew: result.isNew && result.previous !== null && chain > 0 });
    }
  };

  const next = (): void => {
    if (!pair || !choice) return;
    if (behind()) return;
    if (!isRight(pair, choice)) {
      setOver(true);
      play('round');
      return;
    }
    step.current += 1;
    // The place you picked stays on, for at most three pairs in a row; then a fresh pair, without it.
    const picked = winner(pair);
    const { pair: following, carry: carried } = nextInChain(pool, seed + step.current * 7919, pair, carry, chain, new Set(used));
    // Usually one newcomer; two when the pair started afresh (R6-1).
    const usedNow = [...used, ...[following.a.id, following.b.id].filter((id) => id !== picked.id && !used.includes(id))];
    setUsed(usedNow);
    showPair(following, chain, usedNow, false, carried);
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

  // Before the answer each shape fills its box; after it, both at true relative scale.
  const outline = (unit: GeoUnitRecord): string => geometryToFittedPath(unit.outlineGeometry ?? unit.geometry, BOX, BOX, 12, trueScale);

  const format = (unit: GeoUnitRecord, metric: 'population' | 'area'): string =>
    metric === 'population' ? `${formatNumber(metricValue(unit, metric))} people` : `${formatNumber(metricValue(unit, metric))} km²`;

  return (
    <main className={pair && over ? 'app-shell in-round round-summary screen-fit' : pair ? 'app-shell in-round' : 'app-shell game-intro'}>
      {pair ? (
        <RoundBar scope={scope} title="Bigger or Smaller">
          <span aria-label={`Chain ${chain}`}>Chain {chain}</span>
          <span className="round-score" aria-label={`Best ${best.best ?? 'none yet'}`}>
            Best {best.best ?? '–'}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Bigger or Smaller · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      <section className="card quiz-card bigger">
        {failed ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !pair ? (
          <>
            <h2>How long a chain can you build?</h2>
            <p>
              Which has more people, or the larger area? Each right answer is worth {formatNumber(PAIR_POINTS)}; one wrong answer ends the chain.
            </p>
            <SheetButton label="How it works" title="How Bigger or Smaller works">
              <p>
                Two places, one question: which has more people, or which has the larger area. Each right answer is worth{' '}
                {formatNumber(PAIR_POINTS)}, and the place you picked stays on for the next pair (three pairs at most). One wrong answer
                ends the chain. Pairs get closer as the chain grows; near-ties (within 20%) are never asked. Keys: 1 or ← for the left place, 2 or → for the right.
              </p>
            </SheetButton>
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
                Study {name(winner(pair))}
              </button>
            </div>
          </>
        ) : (
          <>
            {/* One line: the pair number beside the question, to leave the height to the outlines. */}
            <div className="pair-head">
              <p className="eyebrow">Pair {chain + 1}</p>
              <h2 className={`pair-question ${pair.metric}`}>
                <MetricIcon metric={pair.metric} />
                {question(pair)}
              </h2>
            </div>
            {/* Always mounted, so the result is announced reliably when it appears. */}
            <p className="sr-only" role="status">
              {choice
                ? isRight(pair, choice)
                  ? `Right: chain of ${chain}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                  : `Not this time: ${name(winner(pair))} ${because(pair)}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                : ''}
            </p>
            <div className="pair" role="group" aria-label={question(pair)}>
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
                    {/* Before choosing, each shape fills its box (not to scale); the answer redraws both at true
                        relative scale. Population questions fill the shape with people (WM, 7 Dec 2026). */}
                    <svg
                      viewBox={`0 0 ${BOX} ${BOX}`}
                      aria-hidden="true"
                      focusable="false"
                      className={`pair-outline ${pair.metric}${choice ? ' to-scale' : ''}`}
                    >
                      {pair.metric === 'population' ? (
                        <defs>
                          <PeoplePattern id={`${patternId}-${index}`} offset={index * 3} />
                        </defs>
                      ) : null}
                      <path d={outline(unit)} style={pair.metric === 'population' ? { fill: `url(#${patternId}-${index})` } : undefined} />
                    </svg>
                    <span className="pair-text">
                    <span className="pair-name">
                      {name(unit)}
                      {unit.nameLocal ? (
                        <span lang="zh-Hans" className="cjk">
                          {' '}
                          {shortChineseName(unit.nameLocal)}
                        </span>
                      ) : null}
                    </span>
                    {/* The figure's line is there before choosing too (an icon and a ?), so the reveal moves nothing. */}
                    {choice ? (
                      <span className="pair-value">
                        <span className="pair-figure">
                          <MetricIcon metric={pair.metric} />
                          {formatNumber(metricValue(unit, pair.metric))}
                        </span>
                        <span className="pair-unit">
                          {pair.metric === 'population' ? 'people' : 'km²'} {right ? <span className="pair-tick" aria-label="the right answer">✓</span> : null}
                        </span>
                      </span>
                    ) : (
                      <span className="pair-value-unknown">
                        <span className="pair-figure">
                          <MetricIcon metric={pair.metric} />?
                        </span>
                        <span className="pair-unit">{pair.metric === 'population' ? 'people' : 'km²'}</span>
                      </span>
                    )}
                    </span>
                  </button>
                );
              })}
            </div>
            {/* The result has its place before choosing too (a hint, and room for Next), so the cards keep
                their size and position when it appears (WM, 7 Dec 2026). */}
            {choice ? (
              <section className={`feedback pair-step ${isRight(pair, choice) ? 'great' : 'miss'}`}>
                <p>
                  <strong>{isRight(pair, choice) ? `Right: chain of ${chain}.` : `Not this time: ${name(winner(pair))} ${because(pair)}.`}</strong>
                </p>
                <button type="button" className="button primary" ref={nextRef} onClick={next}>
                  {isRight(pair, choice) ? 'Next pair →' : 'See the result'}
                </button>
              </section>
            ) : (
              <section className="pair-step pair-step-waiting" aria-hidden="true">
                <p>Choose one: you'll see both {pair.metric === 'population' ? 'populations' : 'areas'} and their outlines at true scale.</p>
                <span className="button primary pair-step-ghost">Next pair →</span>
              </section>
            )}
          </>
        )}
      </section>
    </main>
  );
};
