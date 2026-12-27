// Size Off (first called Bigger or Smaller): two places, one question (more people? larger?). Choose; the reveal shows
// both figures and the two outlines at true relative scale (components/PairStage.tsx). The chain runs until the first
// wrong answer.
import { CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { askFor, Carry, firstPair, freshPair, isProvince, isRight, levelUpFor, metricValue, nextInChain, Pair, biggerPool, rivalPool, startsStage, winner } from '../engine/bigger';
import { chainRecordXp, chainXp, LevelInfo } from '../engine/levels';
import { prefetchOutlines, shapeOf, useOutlines, usePlaces } from '../app/useOutlines';
import { SummaryHead } from '../app/SummaryHead';
import { LastPair, PairStage } from '../components/PairStage';
import { loadFacts } from '../data/facts';
import { keepOutlines } from '../data/outlines';
import { lightUnitsFromFacts } from '../lib/registry';
import { areaFigure, areaUnit } from '../lib/measure';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { ChainBar } from '../ui/ChainBar';
import { ChainLinks } from '../ui/ChainLinks';
import { useMeasure } from '../ui/measure';
import { awardPracticeXp, loadBest, recordBest } from '../store/progress';
import { ROUND_MAX } from '../engine/scoring';
import { answerCount, holdAnswer } from '../beta/answers';
import { recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { GeoScope, GeoUnitRecord } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { useInRound } from '../ui/AppShell';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { howSizeOff } from '../app/howToPlay';
import { GameIntro, HelpButton, skipsStart } from '../ui/StartScreen';

const SAVE_KEY = 'geofusion-bigger-chain';
/** A pair seen and not answered is dealt again once the page has been hidden this long (WM, 20 Dec 2026). */
const AWAY_MS = 3000;
/** A second tap this soon is part of the first, a double tap: it doesn't count for what has just appeared under it. */
const DOUBLE_TAP_MS = 350;
/** The confetti for a new best, in the fireworks' colours: each piece's place across the card, its colour, its delay and its turn. */
const CONFETTI = Array.from({ length: 70 }, (_, i) => ({
  left: `${((i * 61.8) % 100).toFixed(1)}%`,
  colour: `var(--spark-${((i * 7) % 4) + 1})`,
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
/** How far apart the two are, in words: "India has 3.1× as many people as Japan". */
const gap = (pair: Pair): string => {
  const [big, small] = metricValue(pair.a, pair.metric) > metricValue(pair.b, pair.metric) ? [pair.a, pair.b] : [pair.b, pair.a];
  const ratio = `${times(metricValue(big, pair.metric) / Math.max(1, metricValue(small, pair.metric)))}×`;
  const first = the(shortEnglishName(big.name));
  const said = pair.metric === 'population' ? `has ${ratio} as many people as` : `is ${ratio} the size of`;
  return `${first[0].toUpperCase()}${first.slice(1)} ${said} ${the(shortEnglishName(small.name))}`;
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
   * What the answer just given reached, said without stopping the game (WM, 21 Dec 2026): a new best, which also gets
   * gold and confetti, or a new stage. With both, the last is the one the window has room to say: the new best is
   * already in gold beside the chain.
   */
  const [mark, setMark] = useState<{ tags: string[]; record: boolean } | null>(null);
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
  const step = useRef(0);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const shownAt = useRef(0);
  const answeredAt = useRef(-Infinity);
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
  // Opened from Games: a chain left under way carries on; otherwise a new one starts at once, behind the window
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
    shownAt.current = performance.now() - DOUBLE_TAP_MS; // the first tap after Play counts
    setIntro(false);
  };
  /** The window put away without Play, or Quit round: nothing is kept. */
  const leaveIntro = (): void => {
    writeSaved(null);
    onNavigate({ name: 'home', scope });
  };

  useEffect(() => {
    if (over) headingRef.current?.focus();
    else if (choice) nextRef.current?.focus({ preventScroll: true });
    else firstRef.current?.focus({ preventScroll: true });
  }, [pair, choice, over, intro]);

  // Once per pair: two presses in one moment (before React re-renders) would otherwise answer twice, and a wrong
  // one record the chain twice (audit C-03, 13 Dec 2026). Each pair shown is a new object.
  const chosenFor = useRef<Pair | null>(null);
  const choose = (id: string): void => {
    // Not under level 2's band: the pair is partly hidden while it crosses.
    if (!pair || choice || band !== null || chosenFor.current === pair || performance.now() - shownAt.current < DOUBLE_TAP_MS) return;
    if (behind()) return;
    chosenFor.current = pair;
    answeredAt.current = performance.now();
    // Beta: what the answer adds to the totals for the place that was the answer: right or not, how long it took, and
    // on a wrong answer the place picked instead (beta/answers.ts). Kept under no player.
    holdAnswer(run.current?.runId, chain, answerCount(winner(pair).id, pair.metric, isRight(pair, id) ? ROUND_MAX : 0, { ms: answeredAt.current - shownAt.current, picked: [id] }));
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
      setMark(tags.length ? { tags, record } : null);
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
    // Next comes up where the names were: a double tap on one mustn't skip the answer.
    if (!pair || !choice || movedFrom.current === pair || performance.now() - answeredAt.current < DOUBLE_TAP_MS) return;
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

  /**
   * Both outlines: undefined until they come. Null if one can't be had, nor the maps that would have its shape (they
   * aren't loaded for a province's rival, a country).
   */
  const shapes = useMemo(
    () =>
      (pair ? [pair.a, pair.b] : []).map(
        (unit, i) => shapeOf(byId.get(unit.id) ?? unit, outlines[i]) ?? (outlines[i] === null && pair && (failed || isProvince(pair.a) !== isProvince(pair.b)) ? null : undefined),
      ),
    [pair, outlines, byId, failed],
  );

  const measure = useMeasure();
  const figure = (unit: GeoUnitRecord, metric: 'population' | 'area'): string =>
    metric === 'population' ? formatNumber(metricValue(unit, metric)) : areaFigure(metricValue(unit, metric), measure);
  const unitName = (metric: 'population' | 'area'): string => (metric === 'population' ? 'people' : areaUnit(measure));
  const format = (unit: GeoUnitRecord, metric: 'population' | 'area'): string => `${figure(unit, metric)}\u00a0${unitName(metric)}`;
  /** What the pair is drawn from, in the round and on the results. */
  const drawn = pair ? { pair, shapes, choice, figure: (unit: GeoUnitRecord) => figure(unit, pair.metric), unitName: unitName(pair.metric) } : null;
  const right = Boolean(pair && choice && isRight(pair, choice));

  return (
    <main className={pair && over ? 'app-shell in-round round-summary screen-fit' : pair ? 'app-shell in-round' : 'app-shell game-intro'}>
      {pair ? (
        <RoundBar
          scope={scope}
          title="Size Off"
          leave={over ? undefined : { onQuit: leaveIntro, note: LEAVE_NOTE }}
          help={over ? undefined : <HelpButton how={howSizeOff(scope)} help="bigger" skip="bigger" />}
        />
      ) : (
        <h1 className="page-title">Size Off · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      {intro ? <GameIntro how={howSizeOff(scope)} skip="bigger" onPlay={playFromIntro} onLeave={leaveIntro} /> : null}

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
        ) : !pair || !drawn ? (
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
            <SummaryHead headingRef={headingRef} marks={chain} of="in a row" end={!best.isNew && best.best ? `Your best: ${best.best}` : null} />
            {/* A record is gold (WM, 9 Dec 2026), with the bonus XP it earned; a first chain sets the record quietly. */}
            {best.isNew ? (
              <p className="badge badge-record">New best chain!{recordBonus ? ` +${formatNumber(recordBonus)} XP bonus` : ''}</p>
            ) : null}
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            {/* An XP note goes under the level row, as Quick Pick's does. */}
            {!best.isNew && recordBonus ? <p className="meta xp-catch-up">First best chain: +{formatNumber(recordBonus)} XP bonus</p> : null}
            <ChainLinks length={chain} best={bestBefore} levelUp={levelUp} broken={!best.isNew} />
            <LastPair {...drawn} caption={gap(pair)} />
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
            {/* The question, with the chain's length at the end of its line; under both the chain, drawn, and the best. */}
            <div className="pair-head">
              <h2>{question(pair)}</h2>
              <ChainBar chain={chain} best={bestBefore} levelUp={levelUp} />
            </div>
            {/* Always mounted, so the result is announced reliably when it appears. */}
            <p className="sr-only" role="status">
              {choice
                ? right
                  ? `Correct. Chain ${chain}. ${mark ? `${mark.tags.join('. ')}. ` : ''}${gap(pair)}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                  : `Incorrect. The chain ends at ${chain}. ${name(winner(pair))} ${because(pair)}. ${name(pair.a)} ${format(pair.a, pair.metric)}, ${name(pair.b)} ${format(pair.b, pair.metric)}.`
                : band !== null
                  ? 'Level 2: now a province against a country.'
                  : ''}
            </p>
            <PairStage
              {...drawn}
              question={question(pair)}
              note={away ? 'You were away, so here’s a new pair.' : null}
              said={
                choice
                  ? {
                      right,
                      record: Boolean(mark?.record),
                      title: right ? ['Correct', ...(mark?.tags.slice(-1) ?? [])].join(' · ') : 'Incorrect',
                      why: gap(pair),
                      next: right ? 'Next pair →' : 'See results',
                    }
                  : null
              }
              firstRef={firstRef}
              nextRef={nextRef}
              onChoose={choose}
              onNext={next}
            />
          </>
        )}
      </section>
    </main>
  );
};
