// Bigger or Smaller: two places, one question (more people? larger?). Choose; the reveal shows both
// figures and the two outlines at true relative scale. The chain runs until the first wrong answer.
// Before answering only the names are shown: any outline drawn beforehand (even each fitted to its own
// box, even at equal detail) let "pick the more intricate shape" beat chance with no knowledge, because
// big countries tend to have more irregular outlines (Gate 2, R7-3, R8-3).
import { BAND_GLYPH } from '../engine/scoring';
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { askFor, Carry, firstPair, isRight, metricValue, nextInChain, Pair, PAIR_POINTS, biggerPool, winner } from '../engine/bigger';
import { chainRecordXp, chainXp, LevelInfo } from '../engine/levels';
import { geometryToFittedPath, outlineSpan } from '../lib/geo';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { MetricIcon } from '../ui/MetricIcon';
import { FIGURE, PeoplePattern, PEOPLE_COLOURS } from '../ui/people';
import { awardPracticeXp, loadBest, recordBest } from '../store/progress';
import { recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { useInRound } from '../ui/AppShell';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { SheetButton } from '../ui/Sheet';
import { HelpButton, SkipStart } from '../ui/StartScreen';

const BOX = 220;
/** The reveal (WM, 9 Dec 2026): the smaller shape shrinks to true scale; population rows shrink to size. */
const REVEAL_MS = 900;
const ease = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
/** The population row: figures 1.2× the pattern's, spread across the whole box. */
const ROW_FIGURES = 16;
const ROW_SCALE = 1.2;
const ROW_STEP = BOX / ROW_FIGURES;
const ROW_Y = BOX / 2 - 10 * ROW_SCALE;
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
  const [recordBonus, setRecordBonus] = useState(0);
  const [best, setBest] = useState<{ best: number | null; isNew: boolean }>(() => ({ best: loadBest(BEST_KEY(scope)), isNew: false }));
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const patternId = `people${useId().replace(/:/g, '')}`;
  const step = useRef(0);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const shownAt = useRef(0);
  const run = useRef<Saved | null>(null);
  // A wrong pick ends the chain, and records it: nothing is left to finish.
  const chainRight = !pair || !choice || isRight(pair, choice);
  useRoundRecord(
    pair && !over && chainRight && run.current ? { roundId: run.current.runId, mode: 'bigger', scope, questions: 0, answered: chain } : null,
  );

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
    setRecordBonus(0);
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
    else if (!saved) start(); // a chain under way is never thrown away unasked: the start screen offers it
    window.history.replaceState(null, '', `#/bigger/${scope}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);

  useEffect(() => {
    if (over) headingRef.current?.focus();
    else if (choice) nextRef.current?.focus({ preventScroll: true }); // no scroll: the cards stay put on reveal
    else firstRef.current?.focus({ preventScroll: true });
  }, [pair, choice, over]);

  // Once per pair: two presses in one moment (before React re-renders) would otherwise answer twice, and a wrong
  // one record the chain twice (audit C-03, 13 Dec 2026). Each pair shown is a new object.
  const chosenFor = useRef<Pair | null>(null);
  const choose = (id: string): void => {
    if (!pair || choice || chosenFor.current === pair || performance.now() - shownAt.current < 350) return; // double-tap guard
    if (behind()) return;
    chosenFor.current = pair;
    setChoice(id);
    // A wrong answer ends the chain: marked finished, so storage drops it before runs in progress.
    if (run.current) run.current = advanceRun(run.current, { choice: id, finished: !isRight(pair, id) });
    writeSaved(run.current);
    play(isRight(pair, id) ? 'great' : 'miss');
    if (isRight(pair, id)) {
      setChain((value) => value + 1);
    } else {
      // Chain over: record XP (practice XP for each link; engine/levels.ts) and the best chain.
      writeSaved(null);
      const result = recordBest(BEST_KEY(scope), chain);
      // A new best chain earns bonus XP for every link beyond the old best (engine/levels.ts chainRecordXp).
      const bonus = result.isNew ? chainRecordXp(result.previous, chain) : 0;
      setXp(awardPracticeXp(chainXp(chain), { scope, mode: 'bigger', score: chain, note: `${chain} in a row` }, new Date(), bonus));
      setRecordBonus(bonus);
      // The chain's length out of the pairs answered (the last one wrong).
      recordRound({ roundId: run.current?.runId, mode: 'bigger', scope, score: chain, max: chain + 1, questions: chain + 1 });
      setBest({ best: result.isNew ? chain : result.previous, isNew: result.isNew && result.previous !== null && chain > 0 });
    }
  };

  const movedFrom = useRef<Pair | null>(null);
  const next = (): void => {
    if (!pair || !choice || movedFrom.current === pair) return;
    if (behind()) return;
    movedFrom.current = pair;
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

  // Keyboard: 1 / ← picks the left place, 2 / → the right; Enter goes on. One listener for the screen's life,
  // reading this render's state through a ref (audit C-07, 13 Dec 2026: it was added again on every render).
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  onKeyRef.current = (event: KeyboardEvent): void => {
    if (!pair || over || event.target instanceof HTMLInputElement) return;
    if (!choice && (event.key === '1' || event.key === 'ArrowLeft')) choose(pair.a.id);
    if (!choice && (event.key === '2' || event.key === 'ArrowRight')) choose(pair.b.id);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => onKeyRef.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // One shared scale after the answer: the two outlines at true relative size.
  const trueScale = useMemo(() => {
    if (!pair || !choice) return undefined;
    const span = Math.max(outlineSpan(pair.a.outlineGeometry ?? pair.a.geometry), outlineSpan(pair.b.outlineGeometry ?? pair.b.geometry));
    return (BOX - 24) / span;
  }, [pair, choice]);

  // Before the answer each shape fills its box; after it, both at true relative scale.
  const outline = (unit: GeoUnitRecord): string => geometryToFittedPath(unit.outlineGeometry ?? unit.geometry, BOX, BOX, 12, trueScale);

  // The reveal's progress, 0 → 1 over REVEAL_MS once answered (at once with reduced motion).
  const [reveal, setReveal] = useState(1);
  // A layout effect, so the first frame after answering is already the start of the reveal.
  useLayoutEffect(() => {
    if (!choice) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setReveal(1);
      return undefined;
    }
    let frame = 0;
    const begin = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, (now - begin) / REVEAL_MS);
      setReveal(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    setReveal(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [pair, choice]);
  const eased = ease(reveal);

  /** The shape's scale during the reveal: from filling its box (as before the answer) down to true scale. */
  const revealTransform = (unit: GeoUnitRecord): string | undefined => {
    if (!pair || !choice || eased >= 1) return undefined;
    const own = outlineSpan(unit.outlineGeometry ?? unit.geometry);
    const most = Math.max(outlineSpan(pair.a.outlineGeometry ?? pair.a.geometry), outlineSpan(pair.b.outlineGeometry ?? pair.b.geometry));
    const from = own > 0 ? most / own : 1;
    const scale = from + (1 - from) * eased;
    return Math.abs(scale - 1) < 0.001 ? undefined : `translate(${BOX / 2} ${BOX / 2}) scale(${scale.toFixed(4)}) translate(${-BOX / 2} ${-BOX / 2})`;
  };

  /** The population row's width: the whole box for the larger population, shrinking to its share for the other. */
  const rowWidth = (unit: GeoUnitRecord): number => {
    if (!pair) return BOX;
    const most = Math.max(metricValue(pair.a, 'population'), metricValue(pair.b, 'population'));
    const share = most > 0 ? metricValue(unit, 'population') / most : 1;
    return Math.max(2, BOX * (1 + (share - 1) * eased));
  };

  const format = (unit: GeoUnitRecord, metric: 'population' | 'area'): string =>
    metric === 'population' ? `${formatNumber(metricValue(unit, metric))}\u00a0people` : `${formatNumber(metricValue(unit, metric))}\u00a0km²`;

  // The rules: behind "How it works" on the start screen and the ? in the round bar.
  const rules = (
    <>
      <p>
        Two places, one question: which has more people, or which has the larger area. Each right answer is worth{' '}
        {formatNumber(PAIR_POINTS)}, and the place you picked stays on for the next pair (three pairs at most). One wrong answer
        ends the chain. Pairs get closer as the chain grows; near-ties (within 20%) are never asked. Keys: 1 or ← for the left place, 2 or → for the right.
      </p>
    </>
  );

  return (
    <main className={pair && over ? 'app-shell in-round round-summary screen-fit' : pair ? 'app-shell in-round' : 'app-shell game-intro'}>
      {pair ? (
        <RoundBar
          scope={scope}
          title="Size Off"
          help={
            over ? undefined : (
              <HelpButton title="How Size Off works" help="bigger" game="bigger">
                {rules}
              </HelpButton>
            )
          }
        >
          {/* As in every round bar: the plain stat first, then the running score (the chain). */}
          <span aria-label={`Best ${best.best ?? 'none yet'}`}>Best {best.best ?? 0}</span>
          <span className="round-score chain" aria-label={`Chain ${chain}`}>
            {chain}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Size Off · {scope === 'world' ? 'World' : 'China'}</h1>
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
            <SheetButton label="How it works" title="How Size Off works" help="bigger">
              {rules}
            </SheetButton>
            {best.best !== null ? <p className="meta">Your best: {best.best}</p> : null}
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
            <SkipStart game="bigger" />
          </>
        ) : over ? (
          <>
            <p className="eyebrow">Size Off complete · {scope === 'world' ? 'World' : 'China'}</p>
            <h2 ref={headingRef} tabIndex={-1}>
              Chain of {chain}{' '}
              {/* The serif subline under the heading, as every summary has; here, the best to beat. */}
              {!best.isNew && best.best !== null ? <span className="summary-sub">Your best: {best.best}</span> : null}
            </h2>
            {/* A record is gold (WM, 9 Dec 2026), with the bonus XP it earned; a first chain sets the record quietly. */}
            {best.isNew ? (
              <p className="badge badge-record">New best chain!{recordBonus ? ` +${formatNumber(recordBonus)} XP bonus` : ''}</p>
            ) : null}
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            {/* An XP note goes under the level row, as Name It's does. */}
            {!best.isNew && recordBonus ? <p className="meta xp-catch-up">First best chain: +{formatNumber(recordBonus)} XP bonus</p> : null}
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
              <p className="eyebrow">Pair {chain + (choice && isRight(pair, choice) ? 0 : 1)}</p>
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
                  : `${name(winner(pair))} ${because(pair)}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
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
                          {choice ? (
                            <clipPath id={`${patternId}-row-${index}`}>
                              <rect x={(BOX - rowWidth(unit)) / 2} y={0} width={rowWidth(unit)} height={BOX} />
                            </clipPath>
                          ) : null}
                        </defs>
                      ) : null}
                      <path
                        className="pair-shape"
                        d={outline(unit)}
                        transform={revealTransform(unit)}
                        style={pair.metric === 'population' && !choice ? { fill: `url(#${patternId}-${index})` } : undefined}
                      />
                      {/* After the answer, population is a row of people across the whole box, as long as its
                          share of the larger population (WM, 9 Dec 2026). */}
                      {pair.metric === 'population' && choice ? (
                        <g className="people-row" clipPath={`url(#${patternId}-row-${index})`}>
                          {Array.from({ length: ROW_FIGURES }, (_, i) => (
                            <path
                              key={i}
                              d={FIGURE}
                              transform={`translate(${(i * ROW_STEP + (ROW_STEP - 10 * ROW_SCALE) / 2).toFixed(2)} ${ROW_Y}) scale(${ROW_SCALE})`}
                              fill={PEOPLE_COLOURS[(i + index * 3) % PEOPLE_COLOURS.length]}
                            />
                          ))}
                        </g>
                      ) : null}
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
                          {right ? (
                            <span className="pair-tick" aria-label="the right answer"> ✓</span>
                          ) : picked ? (
                            <span className="pair-tick wrong" aria-label="your pick"> ✕</span>
                          ) : null}
                        </span>
                        <span className="pair-unit">{pair.metric === 'population' ? 'people' : 'km²'}</span>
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
              <section className="pair-step">
                {/* Next first, then the result, as in every game's answer dock. */}
                <button type="button" className="button primary" ref={nextRef} onClick={next}>
                  {isRight(pair, choice) ? 'Next pair →' : 'See results'}
                </button>
                <div className={`feedback ${isRight(pair, choice) ? 'right' : 'miss'}`}>
                  <div className="feedback-row">
                  {/* The chip every game's feedback has: here the chain so far. Not points, so not a score band:
                      teal, the app's "right", as the winning card's edge is (visual consistency, 12 Dec 2026). */}
                  <span className={`score-chip ${isRight(pair, choice) ? 'right' : 'miss'}`} aria-hidden="true">
                    {isRight(pair, choice) ? '✓' : BAND_GLYPH.miss} {chain}
                  </span>
                  <p>
                    <strong>{isRight(pair, choice) ? `Right: chain of ${chain}.` : `${name(winner(pair))} ${because(pair)}.`}</strong>
                  </p>
                  </div>
                </div>
              </section>
            ) : (
              <section className="pair-step pair-step-waiting" aria-hidden="true">
                <span className="button primary pair-step-ghost">Next pair →</span>
                <div className="feedback pair-step-hint">
                  <p>Choose one: you’ll see both {pair.metric === 'population' ? 'populations' : 'areas'} and their outlines at true scale.</p>
                </div>
              </section>
            )}
          </>
        )}
      </section>
    </main>
  );
};
