// Bigger or Smaller: two places, one question (more people? larger?). Choose; the reveal shows both
// figures and the two outlines at true relative scale. The chain runs until the first wrong answer.
// Before answering only the names are shown: any outline drawn beforehand (even each fitted to its own
// box, even at equal detail) let "pick the more intricate shape" beat chance with no knowledge, because
// big countries tend to have more irregular outlines (Gate 2, R7-3, R8-3).
import { CSSProperties, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { askFor, Carry, firstPair, freshPair, isProvince, isRight, levelUpFor, metricValue, nextInChain, Pair, biggerPool, rivalPool, startsStage, winner } from '../engine/bigger';
import { chainRecordXp, chainXp, LevelInfo } from '../engine/levels';
import { geometryToFittedPath, outlineSpan } from '../lib/geo';
import { prefetchOutlines, shapeOf, useOutlines, usePlaces } from '../app/useOutlines';
import { loadFacts } from '../data/facts';
import { keepOutlines } from '../data/outlines';
import { lightUnitsFromFacts } from '../lib/registry';
import { areaFigure, areaUnit } from '../lib/measure';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { ChainBar } from '../ui/ChainBar';
import { ChainLinks } from '../ui/ChainLinks';
import { useMeasure } from '../ui/measure';
import { MetricIcon } from '../ui/MetricIcon';
import { FIGURE, PeoplePattern, PEOPLE_COLOURS } from '../ui/people';
import { awardPracticeXp, loadBest, recordBest } from '../store/progress';
import { recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { GeoScope, GeoUnitRecord, RegionGeometry } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { useInRound } from '../ui/AppShell';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { howSizeOff } from '../app/howToPlay';
import { GameIntro, HelpButton, skipsStart } from '../ui/StartScreen';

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
/** A pair seen and not answered is dealt again once the page has been hidden this long (WM, 20 Dec 2026). */
const AWAY_MS = 3000;
/** The confetti for a new best: each piece's place across the card, its colour, its delay and its turn. */
const CONFETTI = Array.from({ length: 70 }, (_, i) => ({
  left: `${((i * 61.8) % 100).toFixed(1)}%`,
  colour: ['var(--color-medal-gold)', 'var(--color-correct)', 'var(--color-accent)', 'var(--color-link)', '#ea8a4c'][(i * 7) % 5],
  delay: `${(i * 137) % 800}ms`,
  time: `${1300 + ((i * 211) % 700)}ms`,
  turn: `${((i * 97) % 900) - 450}deg`,
  drift: `${((i * 29) % 90) - 45}px`,
  wide: i % 3 === 0,
}));

/** Confetti for a new best, over the card. It takes no taps, and with reduced motion there is none. */
const Confetti = () => (
  <div className="confetti" aria-hidden="true">
    {CONFETTI.map((piece, i) => (
      <i
        key={i}
        className={piece.wide ? 'wide' : undefined}
        style={{ left: piece.left, background: piece.colour, animationDelay: piece.delay, animationDuration: piece.time, '--turn': piece.turn, '--drift': piece.drift } as CSSProperties}
      />
    ))}
  </div>
);

/** How long level 2's band takes to cross the screen; answers wait for it (its animation in styles.css). */
const BAND_MS = 2200;

const LEAVE_NOTE = 'Save and leave keeps your chain: Size Off will say Resume on the Games page, and a new pair will be waiting. Quit round throws this chain away.';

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
  /** The places of pairs left unanswered: they don't come back in this chain. */
  barred?: string[];
  /** China: the chain at which level 2 (a province against a country) began. */
  levelUp?: number;
  /** The pair was dealt to a player here. One that was, and has no answer, is dealt again after an absence. */
  shown?: boolean;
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

/** Names that read with "the" in a sentence. */
const THE = /^(United|Democratic|Republic|Central African|Dominican|Czech Republic|Netherlands|Philippines|Bahamas|Gambia|Maldives|Comoros|Solomon|Marshall)/;
const the = (name: string): string => (THE.test(name) ? `the ${name}` : name);
const times = (ratio: number): string => (ratio >= 10 ? formatNumber(Math.round(ratio)) : ratio.toFixed(ratio < 1.1 ? 2 : 1));
/** How far apart the two are, as the banner says it: "India has 3.1× as many people as Japan". */
const gap = (pair: Pair): string => {
  const [big, small] = metricValue(pair.a, pair.metric) > metricValue(pair.b, pair.metric) ? [pair.a, pair.b] : [pair.b, pair.a];
  const ratio = `${times(metricValue(big, pair.metric) / Math.max(1, metricValue(small, pair.metric)))}×`;
  const first = the(shortEnglishName(big.name));
  const said = pair.metric === 'population' ? `has ${ratio} as many people as` : `is ${ratio} the size of`;
  return `${first[0].toUpperCase()}${first.slice(1)} ${said} ${the(shortEnglishName(small.name))}`;
};

/** The reveal's progress, 0 → 1 (eased) over REVEAL_MS once `on`, for each pair; at once with reduced motion. */
const useReveal = (on: boolean, pair: Pair | null): number => {
  const [progress, setProgress] = useState(1);
  // A layout effect, so the first frame after answering is already the start of the reveal.
  useLayoutEffect(() => {
    if (!on) return undefined;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      setProgress(1);
      return undefined;
    }
    let frame = 0;
    const begin = performance.now();
    const tick = (now: number): void => {
      const t = Math.min(1, (now - begin) / REVEAL_MS);
      setProgress(t);
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    setProgress(0);
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [on, pair]);
  return ease(progress);
};

type Props = { scope: GeoScope; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Bigger = ({ scope, autoStart, onNavigate }: Props) => {
  // The window that says how to play, over a round drawn behind it: until Play, nothing has begun.
  const [intro, setIntro] = useState(false);
  /** The first start has been tried: no round after that is one ended elsewhere, and Play starts another. */
  const [opened, setOpened] = useState(false);
  const introUp = useRef(false);
  introUp.current = intro;
  // Left by some other way with the window still up (the browser's Back): nothing is kept.
  useEffect(() => () => {
    if (introUp.current) writeSaved(null);
  }, []);
  const [pair, setPair] = useState<Pair | null>(null);
  // A country's outline is a file of its own; a province's is in China's map (so: null). Level 2 has one of each.
  const countryIds = (pair ? [pair.a, pair.b] : []).filter((unit) => !isProvince(unit)).map((unit) => unit.id);
  const accurate = useOutlines('world', countryIds);
  const outlines = useMemo(() => {
    let country = 0;
    return (pair ? [pair.a, pair.b] : []).map((unit) => (isProvince(unit) ? null : accurate[country++]));
  }, [pair, accurate]);
  const { registry, failed } = usePlaces(scope, outlines.includes(null));
  // China's level 2 sets a province against a country: the World's names and figures. Undefined while on their way;
  // null if they can't be had (then the chain goes on with provinces).
  const [world, setWorld] = useState<GeoUnitRecord[] | null | undefined>(scope === 'china' ? undefined : null);
  useEffect(() => {
    if (scope !== 'china') return undefined;
    let alive = true;
    loadFacts('world')
      .then((file) => alive && setWorld(lightUnitsFromFacts(file)))
      .catch(() => alive && setWorld(null));
    const stop = keepOutlines();
    return () => {
      alive = false;
      stop();
    };
  }, [scope]);
  const rivals = useMemo(() => (world ? rivalPool(world) : undefined), [world]);
  const [levelUp, setLevelUp] = useState<number | undefined>(undefined);
  const [barred, setBarred] = useState<string[]>([]);
  /** A new pair is here because the last one was left unanswered. */
  const [away, setAway] = useState(false);
  /**
   * What the answer just given reached, said in the banner and under Next without stopping the game (WM, 21 Dec
   * 2026): a new stage, or a new best, which also gets gold and confetti.
   */
  const [mark, setMark] = useState<{ tags: string[]; note?: string; record: boolean } | null>(null);
  /** Level 2 has just begun, at this chain: its band is crossing the screen (WM, 21 Dec 2026). It leaves by itself. */
  const [band, setBand] = useState<number | null>(null);
  useEffect(() => {
    if (band === null) return undefined;
    // A timer, not the animation's end: with reduced motion the band stands still, for as long.
    const timer = setTimeout(() => setBand(null), BAND_MS);
    return () => clearTimeout(timer);
  }, [band]);
  const [chain, setChain] = useState(0);
  const [used, setUsed] = useState<string[]>([]);
  const [choice, setChoice] = useState<string | null>(null);
  const [over, setOver] = useState(false);
  const [carry, setCarry] = useState<Carry>(null);
  useInRound(Boolean(pair) && !over);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [recordBonus, setRecordBonus] = useState(0);
  const [best, setBest] = useState<{ best: number | null; isNew: boolean }>(() => ({ best: loadBest(BEST_KEY(scope)), isNew: false }));
  /** The best before this chain: what its row is drawn against, to the end (a new best is recorded when the chain ends). */
  const [bestBefore, setBestBefore] = useState<number | null>(() => loadBest(BEST_KEY(scope)));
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
    pair && !over && !intro && chainRight && run.current ? { roundId: run.current.runId, mode: 'bigger', scope, questions: 0, answered: chain } : null,
  );

  const pool = useMemo(() => (registry ? biggerPool(scope, registry.units) : []), [registry, scope]);
  const byId = useMemo(() => new Map([...(world ?? []), ...(registry?.units ?? [])].map((u) => [u.id, u])), [registry, world]);
  const name = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);

  const showPair = (next: Pair, chainNow: number, usedNow: string[], fresh = false, carried: Carry = null, more: { levelUp?: number; barred?: string[] } = {}): void => {
    setPair(next);
    setChoice(null);
    setCarry(carried);
    setLevelUp(more.levelUp);
    setBarred(more.barred ?? []);
    setAway(false);
    setMark(null);
    setBand(null);
    shownAt.current = performance.now();
    const change = { scope, chain: chainNow, aId: next.a.id, bId: next.b.id, metric: next.metric, used: usedNow, choice: null, carriedId: carried?.id, stay: carried?.stay, barred: more.barred ?? [], levelUp: more.levelUp, shown: true };
    if (fresh || !run.current) {
      run.current = { runId: newRunId(), v: 0, ...change };
      publishRun(run.current);
    } else {
      run.current = advanceRun(run.current, change);
    }
    writeSaved(run.current);
  };

  /**
   * A pair seen and not answered doesn't survive an absence (WM, 20 Dec 2026): the chain is kept, and another pair
   * is dealt at the same stage, without the two places of the one dropped. It goes through the shared record, so
   * another tab with this chain gets the new pair too.
   */
  const swap = (from: Saved, note: boolean): void => {
    const barredNow = [...new Set([...(from.barred ?? []), from.aId, from.bId])];
    step.current += 1;
    const level = levelUpFor(scope, from.chain, rivals, from.levelUp);
    const fresh = freshPair(pool, seed + step.current * 7919, from.chain, new Set(from.used), { rivals, levelUp: level, barred: new Set(barredNow) });
    const usedNow = [...from.used, ...[fresh.a.id, fresh.b.id].filter((id) => !from.used.includes(id))];
    run.current = from;
    setChain(from.chain);
    setUsed(usedNow);
    setOver(false);
    showPair(fresh, from.chain, usedNow, false, null, { levelUp: level, barred: barredNow });
    setAway(note);
  };

  /** Shows a run's state as saved (resume, or another tab moved on); scores nothing. `returning`: the player is back to it. */
  const applySaved = (saved: Saved, returning = false): boolean => {
    const a = byId.get(saved.aId);
    const b = byId.get(saved.bId);
    if (!saved.choice && ((returning && saved.shown) || !a || !b)) {
      swap(saved, true);
      return true;
    }
    if (!a || !b) return false;
    const shown: Pair = { a, b, metric: saved.metric, ask: askFor(saved.chain) };
    run.current = saved;
    setPair(shown);
    setCarry(saved.carriedId ? { id: saved.carriedId, stay: saved.stay ?? 1 } : null);
    setUsed(saved.used);
    setLevelUp(saved.levelUp);
    setBarred(saved.barred ?? []);
    setAway(false);
    setMark(null);
    setBand(null);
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
    setBestBefore(loadBest(BEST_KEY(scope)));
    const first = firstPair(pool, seed + step.current * 7919);
    const usedNow = [first.a.id, first.b.id];
    setUsed(usedNow);
    showPair(first, 0, usedNow, true);
  };

  const resume = (saved: Saved): void => {
    const newest = latestRun(saved);
    // A run pushed out of storage can't be resumed (R10-2, R11-4).
    if (newest.gone || !applySaved(newest, true)) start();
  };

  const saved = useMemo(() => (registry ? readSaved(scope) : null), [registry, scope]);
  // Opened from Play: a chain left under way carries on; otherwise a new one starts at once, behind the window
  // that says how to play (unless that's skipped, or a link asked to start straight away).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current) return;
    // A chain in level 2 has a country in its pair: the World's places first.
    if (saved?.levelUp !== undefined && world === undefined) return;
    autoStarted.current = true;
    setOpened(true);
    if (saved) resume(saved);
    else {
      start();
      setIntro(!autoStart && !skipsStart('bigger'));
    }
    window.history.replaceState(null, '', `#/bigger/${scope}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart, world]);
  const playFromIntro = (): void => {
    shownAt.current = performance.now() - 350; // the first tap after Play counts
    setIntro(false);
  };
  /** The window put away without Play, or Quit round: nothing is kept. */
  const leaveIntro = (): void => {
    writeSaved(null);
    onNavigate({ name: 'home', scope });
  };

  useEffect(() => {
    if (over) headingRef.current?.focus();
    else if (choice) nextRef.current?.focus({ preventScroll: true }); // no scroll: the cards stay put on reveal
    else firstRef.current?.focus({ preventScroll: true });
  }, [pair, choice, over, intro]);

  // Once per pair: two presses in one moment (before React re-renders) would otherwise answer twice, and a wrong
  // one record the chain twice (audit C-03, 13 Dec 2026). Each pair shown is a new object.
  const chosenFor = useRef<Pair | null>(null);
  const choose = (id: string): void => {
    // Not under level 2's band: the cards are partly hidden while it crosses.
    if (!pair || choice || band !== null || chosenFor.current === pair || performance.now() - shownAt.current < 350) return; // double-tap guard
    if (behind()) return;
    chosenFor.current = pair;
    setChoice(id);
    // A wrong answer ends the chain: marked finished, so storage drops it before runs in progress.
    if (run.current) run.current = advanceRun(run.current, { choice: id, finished: !isRight(pair, id) });
    writeSaved(run.current);
    if (isRight(pair, id)) {
      const made = chain + 1;
      setChain(made);
      // What it reached: the level-up, a new stage, passing the best.
      const level = levelUpFor(scope, made, rivals, levelUp);
      const up = level !== undefined && levelUp === undefined;
      // A best of 0 (a first answer missed) is a best like any other: the results count passing it, so this does.
      const record = bestBefore !== null && made === bestBefore + 1;
      const closer = !up && startsStage(made, level);
      // The level-up isn't said here: its band is, as the next pair is dealt.
      const tags = [...(record ? ['New best!'] : []), ...(closer ? ['Closer pairs next'] : [])];
      const note = closer ? 'Pairs get closer from here.' : undefined;
      setMark(tags.length ? { tags, note, record } : null);
      play(tags.length ? 'round' : 'great');
    } else {
      play('miss');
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

  /** After a right answer, the pair to come: the place you picked stays on, for at most three pairs in a row; then a fresh pair, without it. */
  const following = (now: Pair): { pair: Pair; carry: Carry; levelUp?: number } => {
    const level = levelUpFor(scope, chain, rivals, levelUp);
    return { ...nextInChain(pool, seed + (step.current + 1) * 7919, now, carry, chain, new Set(used), { rivals, levelUp: level, barred: new Set(barred) }), levelUp: level };
  };
  // Its outlines are loaded while the answer is on screen, so that they aren't waited for.
  useEffect(() => {
    if (!pair || !choice || !isRight(pair, choice)) return;
    const { pair: ahead } = following(pair);
    prefetchOutlines('world', [ahead.a, ahead.b].filter((unit) => !isProvince(unit)).map((unit) => unit.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once for each answer
  }, [pair, choice]);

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
    const picked = winner(pair);
    const { pair: ahead, carry: carried, levelUp: level } = following(pair);
    step.current += 1;
    // Usually one newcomer; two when the pair started afresh (R6-1).
    const usedNow = [...used, ...[ahead.a.id, ahead.b.id].filter((id) => id !== picked.id && !used.includes(id))];
    setUsed(usedNow);
    showPair(ahead, chain, usedNow, false, carried, { levelUp: level, barred });
    if (level !== undefined && levelUp === undefined) {
      setBand(level);
      play('round');
    }
  };

  // Back after the page was hidden a while (another app, another tab, the screen locked): a pair still waiting for
  // its answer is dealt again. One that has its answer has nothing left to look up.
  const onBackRef = useRef<() => void>(() => undefined);
  onBackRef.current = (): void => {
    if (!pair || over || !run.current) return;
    behind(); // another tab's newer state first
    const now = run.current;
    if (now && now.shown && !now.choice) swap(now, !intro);
  };
  useEffect(() => {
    let hiddenAt: number | null = null;
    const onChange = (): void => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else {
        const since = hiddenAt;
        hiddenAt = null;
        if (since !== null && Date.now() - since >= AWAY_MS) onBackRef.current();
      }
    };
    document.addEventListener('visibilitychange', onChange);
    return () => document.removeEventListener('visibilitychange', onChange);
  }, []);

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

  /** Both outlines, each with its size; undefined until it comes. */
  const shapes = useMemo(
    () =>
      (pair ? [pair.a, pair.b] : []).map((unit, i) => {
        const shape = shapeOf(byId.get(unit.id) ?? unit, outlines[i]);
        return shape && { ...shape, span: outlineSpan(shape.geometry) };
      }),
    [pair, outlines, byId],
  );
  /** The larger of the two sizes: after the answer it sets one scale for both. */
  const largest = Math.max(...shapes.map((shape) => shape?.span ?? 0));
  /** Answered, and both are here to compare. One that comes later is revealed then. */
  const toScale = Boolean(choice) && shapes.every(Boolean);
  // Before the answer each shape fills its box; after it, both are at true relative size.
  const paths = useMemo(() => {
    const scale = toScale ? (BOX - 24) / largest : undefined;
    return shapes.map((shape) => {
      if (!shape) return undefined;
      const draw = (part?: RegionGeometry): string => geometryToFittedPath(shape.geometry, BOX, BOX, 12, scale, part);
      return { whole: draw(), counted: shape.counted && draw(shape.counted) };
    });
  }, [shapes, largest, toScale]);

  const rowReveal = useReveal(Boolean(choice), pair);
  const shapeReveal = useReveal(toScale, pair);

  /** The shape's scale during the reveal: from filling its box (as before the answer) down to true scale. */
  const revealTransform = (index: number): string | undefined => {
    if (!toScale || shapeReveal >= 1) return undefined;
    const own = shapes[index]?.span ?? 0;
    const from = own > 0 ? largest / own : 1;
    const scale = from + (1 - from) * shapeReveal;
    return Math.abs(scale - 1) < 0.001 ? undefined : `translate(${BOX / 2} ${BOX / 2}) scale(${scale.toFixed(4)}) translate(${-BOX / 2} ${-BOX / 2})`;
  };

  /** The population row's width: the whole box for the larger population, shrinking to its share for the other. */
  const rowWidth = (unit: GeoUnitRecord): number => {
    if (!pair) return BOX;
    const most = Math.max(metricValue(pair.a, 'population'), metricValue(pair.b, 'population'));
    const share = most > 0 ? metricValue(unit, 'population') / most : 1;
    return Math.max(2, BOX * (1 + (share - 1) * rowReveal));
  };

  const measure = useMeasure();
  const figure = (unit: GeoUnitRecord, metric: 'population' | 'area'): string =>
    metric === 'population' ? formatNumber(metricValue(unit, metric)) : areaFigure(metricValue(unit, metric), measure);
  const unitName = (metric: 'population' | 'area'): string => (metric === 'population' ? 'people' : areaUnit(measure));
  const format = (unit: GeoUnitRecord, metric: 'population' | 'area'): string => `${figure(unit, metric)}\u00a0${unitName(metric)}`;

  return (
    <main className={pair && over ? 'app-shell in-round round-summary screen-fit' : pair ? 'app-shell in-round' : 'app-shell game-intro'}>
      {pair ? (
        <RoundBar
          scope={scope}
          title="Size Off"
          leave={over ? undefined : { onQuit: leaveIntro, note: LEAVE_NOTE }}
          help={over ? undefined : <HelpButton how={howSizeOff()} help="bigger" skip="bigger" />}
        />
      ) : (
        <h1 className="page-title">Size Off · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      {intro ? <GameIntro how={howSizeOff()} skip="bigger" onPlay={playFromIntro} onLeave={leaveIntro} /> : null}

      <section className="card quiz-card bigger">
        {/* Falls on passing the best, and again over the results that record it. */}
        {over ? best.isNew ? <Confetti key="end" /> : null : mark?.record && choice ? <Confetti key="play" /> : null}
        {/* Seen, not read out: the status line below says it. */}
        {band !== null ? (
          <div className="level-band" aria-hidden="true">
            <small>{band} in a row</small>
            <strong>Level 2</strong>
            <span>Now a province against a country</span>
          </div>
        ) : null}
        {/* Without the maps and an outline, a pair is played by its names. */}
        {failed && !registry ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !pair ? (
          opened ? (
            <div className="actions">
              <button type="button" className="button primary" onClick={() => start()}>
                Play
              </button>
            </div>
          ) : (
            <p aria-live="polite">Loading…</p>
          )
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
            <ChainLinks length={chain} best={bestBefore} levelUp={levelUp} broken={!best.isNew} />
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
            {/* The chain, drawn: this run, and how far the best is (WM, 20 Dec 2026). */}
            <ChainBar chain={chain} best={bestBefore} levelUp={levelUp} />
            {/* One line: the pair number beside the question, to leave the height to the outlines. Once answered, the
                result takes the question's place, where the eye already is, and the cards don't move. */}
            {choice ? (
              <div className={`pair-head pair-banner ${isRight(pair, choice) ? (mark?.record ? 'right record' : 'right') : 'miss'}`}>
                <strong>{isRight(pair, choice) ? ['✓ Correct', ...(mark?.tags ?? [])].join(' · ') : '✕ Incorrect'}</strong>
                <span>{gap(pair)}</span>
              </div>
            ) : (
              <div className="pair-head">
                <p className="eyebrow">
                  {levelUp !== undefined ? <span className="level-tag">Level 2 </span> : null}Pair {chain + 1}
                </p>
                <h2 className={`pair-question ${pair.metric}`}>
                  <MetricIcon metric={pair.metric} />
                  {question(pair)}
                </h2>
              </div>
            )}
            {/* Always mounted, so the result is announced reliably when it appears. */}
            <p className="sr-only" role="status">
              {choice
                ? isRight(pair, choice)
                  ? `Correct. Chain ${chain}. ${mark ? `${mark.tags.join('. ')}. ` : ''}${gap(pair)}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                  : `Incorrect. The chain ends at ${chain}. ${name(winner(pair))} ${because(pair)}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                : band !== null
                  ? 'Level 2: now a province against a country.'
                  : away
                    ? 'You were away, so here’s a new pair.'
                    : ''}
            </p>
            <div className="pair" role="group" aria-label={question(pair)}>
              {[pair.a, pair.b].map((unit, index) => {
                const right = choice ? winner(pair).id === unit.id : false;
                const picked = choice === unit.id;
                // Area: the part of an island that isn't grey on the maps, over the whole of it in grey (Cyprus, whose figures are
                // for the whole island). People fill all of it.
                const partly = pair.metric === 'area' ? paths[index]?.counted : undefined;
                // On its way, unless neither it nor the maps can be had. After a population answer the people have its place.
                const coming = !paths[index] && !((failed || isProvince(pair.a) !== isProvince(pair.b)) && outlines[index] === null) && !(choice && pair.metric === 'population');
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
                        className={partly ? 'pair-shape partly' : 'pair-shape'}
                        d={paths[index]?.whole}
                        transform={revealTransform(index)}
                        style={pair.metric === 'population' && !choice ? { fill: `url(#${patternId}-${index})` } : undefined}
                      />
                      {partly ? <path className="pair-shape" d={partly} transform={revealTransform(index)} /> : null}
                      {coming ? (
                        <text className="outline-loading" x={BOX / 2} y={BOX / 2}>
                          Loading…
                        </text>
                      ) : null}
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
                          {figure(unit, pair.metric)}
                          {right ? (
                            <span className="pair-tick" aria-label="the right answer"> ✓</span>
                          ) : picked ? (
                            <span className="pair-tick wrong" aria-label="your pick"> ✕</span>
                          ) : null}
                        </span>
                        <span className="pair-unit">{unitName(pair.metric)}</span>
                      </span>
                    ) : (
                      <span className="pair-value-unknown">
                        <span className="pair-figure">
                          <MetricIcon metric={pair.metric} />?
                        </span>
                        <span className="pair-unit">{unitName(pair.metric)}</span>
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
                {/* The result is in the banner at the top; here, only the way on. */}
                <button type="button" className="button primary" ref={nextRef} onClick={next}>
                  {isRight(pair, choice) ? 'Next pair →' : 'See results'}
                </button>
                {mark?.note ? <p className="pair-note">{mark.note}</p> : null}
              </section>
            ) : (
              <section className="pair-step pair-step-waiting" aria-hidden="true">
                <span className="button primary pair-step-ghost">Next pair →</span>
                <div className="feedback pair-step-hint">
                  <p>{away ? 'You were away, so here’s a new pair.' : `Choose one: you’ll see both ${pair.metric === 'population' ? 'populations' : 'areas'} and their outlines at true scale.`}</p>
                </div>
              </section>
            )}
          </>
        )}
      </section>
    </main>
  );
};
