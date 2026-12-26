// Silhouette: five mystery outlines per round, up to six guesses each. Wrong guesses show distance, an
// arrow from the guess towards the mystery place, and proximity. A wrong guess that shares a land border with
// the mystery place is also outlined beside it (unnamed); any other guess adds no outline. The reveal shows the place on a small globe.
// Two levels: outlines with north at the top, or each turned by a random amount (OutlineLevel in engine/silhouette.ts).
import { ScoreChip } from '../ui/ScoreChip';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { AnswerRows } from '../app/AnswerRows';
import { GameScoringHelp } from '../app/ScoringHelp';
import { SummaryHead, SummaryMedals } from '../app/SummaryHead';
import { silhouetteScoring } from '../engine/gameScoring';
import { Route } from '../app/router';
import { placeToStudy } from '../engine/study';
import { OutlinePreview } from '../components/OutlinePreview';
import { buildRoundQuestions } from '../engine/picker';
import { MARK_MAX, markOf, marksBestKey, marksOf, ROUND_MAX, scoreBand } from '../engine/scoring';
import { guessCount, OutlineItem, replaceOutline } from '../engine/redeal';
import { useBackAfterAway } from '../app/useBackAfterAway';
import { AwayNote } from '../ui/AwayNote';
import {
  borderGraph,
  borderingIds,
  buildSilhouetteRound,
  evaluateSilhouetteGuess,
  FairRound,
  findPlace,
  GuessFeedback,
  heldBackOutlines,
  MAX_GUESSES,
  NEAR_MISS_SCORE,
  guessedNeighbours,
  landNeighbours,
  NeighbourClue,
  OUTLINE_LEVEL_LABEL,
  OUTLINE_LEVEL_LINE,
  OUTLINE_LEVELS,
  OutlineLevel,
  outlineTurn,
  silhouetteScore,
} from '../engine/silhouette';
import { answerFieldLabel } from '../app/roundHelpers';
import { FactsFile, loadFacts } from '../data/facts';
import { unitSrsWeight } from '../engine/srs';
import { answersXpNote, type LevelInfo } from '../engine/levels';
import { hasShape, prefetchOutlines, shapeOf, useOutlines, usePlaces } from '../app/useOutlines';
import { areaFigure, areaUnit, distanceText, roughDistanceText } from '../lib/measure';
import { shortChineseName, shortEnglishName } from '../lib/strings';
import { loadCards, loadSettings, recordScoredRound, recordBest, saveSettings } from '../store/progress';
import { answerCount, holdAnswer } from '../beta/answers';
import { medalsWon, recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { GeoScope, GeoUnitRecord, QuestionResult } from '../types';
import { LevelChoice } from '../ui/LevelChoice';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { NewStamps } from '../ui/NewStamps';
import { MiniGlobe } from './MiniGlobe';
import { useInRound } from '../ui/AppShell';
import { LEAVE_NOTE } from '../ui/LeaveRound';
import { Best, BestLine } from '../ui/BestLine';
import { useMeasure } from '../ui/measure';
import { RoundBar } from '../ui/RoundBar';
import { NamePicker, PickerOption } from '../ui/NamePicker';
import { play } from '../ui/sound';
import { howSilhouette } from '../app/howToPlay';
import { GameIntro, HelpButton, skipsStart } from '../ui/StartScreen';

/** The middle of the smallest circle that holds all of China. */
const CHINA_MIDDLE = { lng: 104, lat: 40 };

const ROUND = 5;
const SAVE_KEY = 'geofusion-silhouette-round';

type Item = OutlineItem;
/** Shared with other tabs through sharedRun (R9-2). `level`: absent from rounds saved before there were two, which
 * are upright. `shown`: its outline has been on screen (rounds saved before the rule below lack it). `dropped`:
 * outlines replaced after being left unanswered. */
type Saved = Versioned & { scope: GeoScope; level?: OutlineLevel; items: Item[]; index: number; shown?: boolean; dropped?: string[] };
const levelOf = (round: Saved): OutlineLevel => (round.level === 'rotated' ? 'rotated' : 'upright');
/** A best for each level. The upright one goes on where it was before there were two. */
const bestKey = (round: Saved): string => marksBestKey(`silhouette:${round.scope}${levelOf(round) === 'rotated' ? ':rotated' : ''}`);

const readSaved = (scope: GeoScope): Saved | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
    if (!saved || saved.scope !== scope || !Array.isArray(saved.items) || typeof saved.runId !== 'string') return null;
    // Another tab may have moved this run on (or finished it): resume from the newest state.
    const newest = latestRun(saved);
    return newest.gone || newest.items.every((i) => i.done) ? null : newest;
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

const unitWord = (scope: GeoScope): string => (scope === 'world' ? 'country' : 'province-level division');

/** How long "Give up?" waits for its second tap. */
const GIVE_UP_MS = 3000;

type Props = { scope: GeoScope; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Silhouette = ({ scope, autoStart, onNavigate }: Props) => {
  const measure = useMeasure();
  const [best, setBest] = useState<Best>({ best: null, isNew: false });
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
  const [round, setRound] = useState<Saved | null>(null);
  const [savedForResume, setSavedForResume] = useState<Saved | null>(() => readSaved(scope));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  /** Give up was tapped once: it asks "Give up?" for a moment, and a second tap ends the outline. */
  const [sure, setSure] = useState(false);
  useEffect(() => {
    if (!sure) return undefined;
    const timer = window.setTimeout(() => setSure(false), GIVE_UP_MS);
    return () => window.clearTimeout(timer);
  }, [sure]);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo; newStamps?: string[] } | null>(null);
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const roundCount = useRef(0);
  const inputRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const guessRef = useRef<HTMLButtonElement | null>(null);
  /** The six boxes: the list of names stands over them, and the buttons under them, while a name is chosen. */
  const slots = useRef<HTMLOListElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  /** The outline put in front of the player in place of one left unanswered. */
  const [away, setAway] = useState<string | null>(null);

  const item = round ? round.items[round.index] : null;
  const [outline] = useOutlines(scope, item ? [item.unitId] : []);
  const { registry, failed } = usePlaces(scope, outline === null);
  // The round's outlines at once, then the neighbours' of the one on screen, so that none of them is waited for.
  useEffect(() => prefetchOutlines(scope, round?.items.map((it) => it.unitId) ?? []), [scope, round]);
  useEffect(() => prefetchOutlines(scope, outline?.near ?? []), [scope, outline]);

  // Undefined until it has come; null if it couldn't be had.
  const [facts, setFacts] = useState<FactsFile | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    // The neighbour clues need the border graph; without it the round still plays, with no clue outlines.
    loadFacts(scope)
      .then((file) => alive && setFacts(file))
      .catch(() => alive && setFacts(null));
    return () => {
      alive = false;
    };
  }, [scope]);

  const byId = useMemo(() => new Map((registry?.units ?? []).map((unit) => [unit.id, unit])), [registry]);
  const label = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);

  // The fairer rules are the World's only (WM, 21 Dec 2026): China's provinces are too few and too close together
  // for them (a round with no two neighbours would skew which provinces come up).
  const fairRules = scope === 'world';
  /** A clue's distance: rounded for the World, so that one wrong guess doesn't name the answer; exact for China. */
  const clueDistance = (km: number): string => (fairRules ? roughDistanceText(km, measure) : distanceText(km, measure));
  // Which places border which, for a round with no two that do.
  const borders = useMemo(() => (fairRules && registry && facts ? borderGraph(registry.units, facts) : null), [fairRules, registry, facts]);
  /** The rules for a round drawn now: none without the border graph, and the round is drawn as it used to be. */
  const fairFor = (cards: ReturnType<typeof loadCards>): FairRound | undefined =>
    borders ? { borders, heldBack: heldBackOutlines(scope, Object.keys(cards)) } : undefined;

  const start = (level: OutlineLevel): void => {
    if (!registry) return;
    const cards = loadCards();
    roundCount.current += 1;
    const roundSeed = seed + roundCount.current * 7919 + 53;
    const avoid = new Set(round?.items.map((i) => i.unitId) ?? []);
    const repetition = (unitId: string): number | null => unitSrsWeight(cards, scope, unitId);
    const fair = fairFor(cards);
    const places = fair
      ? buildSilhouetteRound(scope, registry.units, ROUND, roundSeed, avoid, repetition, fair)
      : buildRoundQuestions(scope, registry.units, Array.from({ length: ROUND }, () => 'outline' as const), roundSeed, avoid, {}, repetition).map((q) => q.unit);
    const next: Saved = { runId: newRunId(), v: 0, scope, level, items: places.map((unit) => ({ unitId: unit.id, guesses: [], done: false })), index: 0, shown: true };
    publishRun(next);
    setRound(next);
    setAway(null);
    setXp(null);
    setShowSummary(false);
    setSavedForResume(null);
    writeSaved(next);
  };

  /** The level last played, where the game starts again. */
  const lastLevel = (): OutlineLevel => loadSettings().outlineLevel ?? 'upright';

  // Opened from Play: a round left under way carries on; otherwise a new one is drawn at once, behind the window
  // that says how to play and asks the level (unless that's skipped, or a link asked to start straight away).
  const autoStarted = useRef(false);
  useEffect(() => {
    // The facts too (or word that they can't be had): a fair round is drawn from their borders.
    if (!registry || (scope === 'world' && facts === undefined) || autoStarted.current) return;
    autoStarted.current = true;
    setOpened(true);
    const saved = savedForResume ? latestRun(savedForResume) : null;
    if (saved && !saved.gone) {
      comeBack(saved);
      setSavedForResume(null);
    } else {
      start(lastLevel());
      setIntro(!autoStart && !skipsStart('silhouette'));
    }
    window.history.replaceState(null, '', `#/silhouette/${scope}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, facts, autoStart]);
  /**
   * The player is back to a saved or running round: an outline still waiting for its answer is replaced, and the
   * guesses used on it stay used (WM, 20 Dec 2026). The change goes through the shared record, so another tab
   * with this round gets the new outline too. `note`: say why it changed.
   */
  const comeBack = (from: Saved, note = true): void => {
    if (!registry || !from.items[from.index] || from.items[from.index].done || !from.shown) {
      // It is on screen from here on.
      const seen = { ...from, shown: true };
      setRound(seen);
      writeSaved(seen);
      return;
    }
    const cards = loadCards();
    const change = replaceOutline(
      scope,
      registry.units,
      from.items,
      from.index,
      from.dropped ?? [],
      Date.now() % 2_147_483_647,
      (unitId) => unitSrsWeight(cards, scope, unitId),
      fairFor(cards),
    );
    const next = advanceRun(from, change);
    setRound(next);
    writeSaved(next);
    setText('');
    setError('');
    setAway(note ? next.items[next.index].unitId : null);
  };
  /** The round's level; with none on screen, the next one's. */
  const level = round ? levelOf(round) : lastLevel();
  const playFromIntro = (): void => {
    saveSettings({ outlineLevel: level }); // it starts at this level next time
    setIntro(false);
  };
  /** The window put away without Play, or Quit round: nothing is kept. */
  const leaveIntro = (): void => {
    writeSaved(null);
    onNavigate({ name: 'home', scope });
  };

  const target = item ? byId.get(item.unitId) ?? null : null;
  const shape = target ? shapeOf(target, outline) : undefined;
  // For each outline of the round, the places that border it: a guess of one says so, and counts for a near miss.
  // From the same list the screen outlines its neighbours from (its accurate outline's, once that has come).
  const roundKey = round?.items.map((it) => it.unitId).join() ?? '';
  const roundIds = useMemo(() => (roundKey ? roundKey.split(',') : []), [roundKey]);
  const roundOutlines = useOutlines(scope, roundIds);
  const bordering = useMemo(() => {
    const units = registry?.units ?? [];
    return new Map(
      roundIds.flatMap((id, i) => {
        const unit = byId.get(id);
        const links = facts?.units.find((u) => u.id === id)?.neighbours ?? [];
        return unit ? [[id, borderingIds(unit, units, links, roundOutlines[i]?.near)] as const] : [];
      }),
    );
  }, [roundIds, roundOutlines, registry, byId, facts]);
  const feedback: GuessFeedback[] = useMemo(
    () =>
      item && target
        ? item.guesses.map((id) => byId.get(id)).filter((u): u is GeoUnitRecord => Boolean(u)).map((g) => evaluateSilhouetteGuess(scope, target, g, bordering.get(target.id)))
        : [],
    [item, target, byId, scope, bordering],
  );
  const solved = feedback.some((f) => f.correct);
  // Phase 3e′: a wrong guess that borders the mystery place is outlined beside it (unnamed); nothing else is.
  const neighbours = useMemo<NeighbourClue[]>(() => {
    if (!target || !registry) return [];
    // An accurate outline comes with its neighbours.
    if (outline) return outline.near.flatMap((id) => byId.get(id) ?? []).map((unit) => ({ unit, relation: 'border' }));
    if (!facts || !hasShape(target)) return [];
    const links = facts.units.find((u) => u.id === target.id)?.neighbours ?? [];
    return landNeighbours(target, links, registry.units);
  }, [target, outline, registry, byId, facts]);
  const guessed = useMemo(() => guessedNeighbours(neighbours, item?.guesses ?? []), [neighbours, item]);
  const guessedOutlines = useOutlines(scope, guessed.map((c) => c.unit.id));
  // A neighbour is drawn whole, not as its outline frame (mainland France): the part that is near is what
  // made it a neighbour (French Guiana beside Suriname), and the frame clips the rest (WM, 7 Dec 2026).
  const drawn = Boolean(shape);
  const clues = useMemo(
    () =>
      (drawn ? guessed : []).flatMap((clue, i) => {
        // China's outlines aren't frames: where a province has one, its edges fit the cities' (scripts/build-china-outlines.py).
        const { geometry, outlineGeometry } = clue.unit;
        const beside = outline ? guessedOutlines[i]?.beside : scope === 'china' ? (outlineGeometry ?? geometry) : geometry;
        return beside ? [{ ...clue, beside }] : [];
      }),
    [drawn, guessed, guessedOutlines, outline, scope],
  );
  const clueShapes = useMemo(() => clues.map((c) => c.beside), [clues]);
  const finishedItem = Boolean(item?.done);
  /** How far the outline on screen is turned, until it is answered. */
  const turn = round && item && level === 'rotated' ? outlineTurn(round.runId, item.unitId) : 0;
  const arrowsKey = `Arrows point from your guess towards the mystery place, as on a world map${turn ? ', however the outline is rotated' : ''}.`;
  const showKey = !finishedItem && feedback.length === 1 && !feedback[0].correct && !(item?.lost ?? 0);
  // The summary waits for "See results", so the last outline gets its reveal too (Gate 2, R5-3).
  const [showSummary, setShowSummary] = useState(false);
  const roundDone = Boolean(round && round.items.every((i) => i.done)) && showSummary;
  useInRound(Boolean(round) && !roundDone);
  const answered = round ? round.items.filter((i) => i.done).length : 0;
  useRoundRecord(round && !intro && answered < round.items.length ? { roundId: round.runId, mode: 'silhouette', scope, questions: round.items.length, answered, setup: levelOf(round) } : null);
  // Beta: when the outline on screen appeared, and what its answer adds to the totals for its place once it has one:
  // how many guesses, how long, and the wrong places guessed (beta/answers.ts). Kept under no player.
  const itemShownAt = useRef(0);
  const runId = round?.runId;
  const itemIndex = round?.index;
  const itemPlace = item?.unitId; // an outline left unanswered is replaced by another, timed afresh
  useEffect(() => {
    itemShownAt.current = performance.now();
  }, [runId, itemIndex, itemPlace, intro]);
  const countItem = (saved: Saved, gaveUp: boolean): void => {
    const it = saved.items[saved.index];
    holdAnswer(saved.runId, saved.index, answerCount(it.unitId, 'outline', itemScore(it), { ms: performance.now() - itemShownAt.current, level: levelOf(saved), skip: gaveUp, picked: it.guesses }));
  };

  const itemScore = (it: Item): number => {
    const t = byId.get(it.unitId);
    const solvedAt = t ? it.guesses.indexOf(t.id) : -1;
    if (solvedAt >= 0) return silhouetteScore((it.lost ?? 0) + solvedAt + 1, true);
    // Not solved: 500 if every guess was used and one of them bordered the answer (World); giving up scores 0.
    return silhouetteScore(guessCount(it), false, borderedOne(it));
  };
  /** A guess at this outline bordered its answer, where that counts (World). */
  const borderedOne = (it: Item): boolean => {
    const near = fairRules ? bordering.get(it.unitId) : undefined;
    return Boolean(near && it.guesses.some((id) => near.has(id)));
  };
  /** Left unsolved after every guess, with a neighbour found: it scores NEAR_MISS_SCORE. */
  const nearMiss = (it: Item): boolean => !it.guesses.includes(it.unitId) && itemScore(it) === NEAR_MISS_SCORE;

  // Focus: the input on a new outline, Next once it is decided, the heading on the summary.
  useEffect(() => {
    if (roundDone) headingRef.current?.focus();
    else if (finishedItem) nextRef.current?.focus();
    else inputRef.current?.focus({ preventScroll: true });
  }, [round?.index, finishedItem, roundDone, intro]);

  /** Applies a change as the run's next version, shared with other tabs. */
  const update = (change: Pick<Saved, 'items' | 'index'>): Saved => {
    const next = advanceRun(round!, { ...change, finished: change.items.every((i) => i.done) });
    setRound(next);
    writeSaved(next.items.every((i) => i.done) ? null : next);
    return next;
  };

  /** True (and the newer state shown) if another tab has moved this run on: nothing is scored here. */
  const behind = (): boolean => {
    if (!round) return false;
    const newest = latestRun(round);
    if (newest === round) return false;
    if (newest.gone) {
      setRound(null);
      writeSaved(null);
      return true;
    }
    setRound(newest);
    writeSaved(newest.items.every((i) => i.done) ? null : newest);
    if (newest.items.every((i) => i.done)) setShowSummary(true);
    return true;
  };

  // Back after the page was hidden a while: the same for the round on screen (with no note behind the window
  // that says how to play, as the round hasn't begun).
  useBackAfterAway(() => {
    if (!round || roundDone) return;
    const newest = latestRun(round);
    if (newest.gone || newest.items[newest.index].done) {
      behind();
      return;
    }
    comeBack(newest, !intro);
  });

  const guess = (event: FormEvent): void => {
    event.preventDefault();
    if (!round || !item || !target || finishedItem || !registry) return;
    // Nothing picked yet: Guess opens the list, as the field does.
    if (!text.trim()) {
      inputRef.current?.click();
      return;
    }
    if (behind()) return;
    setSure(false);
    const place = findPlace(text, registry.units);
    if (!place) {
      setError(`“${text.trim()}” isn’t one of the places in this quiz. Pick one from the list.`);
      return;
    }
    if (item.guesses.includes(place.id)) {
      setError(`You already guessed ${label(place)}.`);
      return;
    }
    setError('');
    setText('');
    const guesses = [...item.guesses, place.id];
    const done = place.id === target.id || (item.lost ?? 0) + guesses.length >= MAX_GUESSES;
    const items = round.items.map((it, i) => (i === round.index ? { ...it, guesses, done } : it));
    // Solved: the score's band. A wrong guess: the miss sound (the clue map shows where it was).
    if (place.id === target.id) play(scoreBand(silhouetteScore((item.lost ?? 0) + guesses.length, true)));
    else play('miss');
    const next = update({ items, index: round.index });
    if (done) countItem(next, false);
    if (items.every((i) => i.done)) finishRound(next);
  };

  const giveUp = (): void => {
    if (!round || !item || finishedItem) return;
    if (!sure) {
      setSure(true);
      return;
    }
    setSure(false);
    if (behind()) return;
    const items = round.items.map((it, i) => (i === round.index ? { ...it, done: true } : it));
    const next = update({ items, index: round.index });
    countItem(next, true);
    if (items.every((i) => i.done)) finishRound(next);
  };

  const nextItem = (): void => {
    if (!round || round.index >= round.items.length - 1) return;
    if (behind()) return;
    update({ items: round.items, index: round.index + 1 });
  };

  const finishRound = (finished: Saved): void => {
    const questions = finished.items.map((it) => ({ dimension: 'outline' as const, unit: { id: it.unitId } }));
    const results: QuestionResult[] = finished.items.map((it) => {
      const score = itemScore(it);
      const t = byId.get(it.unitId);
      return {
        dimension: 'outline',
        rawScore: score,
        finalScore: score,
        hintUsed: false,
        // "Knew it" only for a first-guess solve: later solves were helped by the distance clues.
        isCorrect: Boolean(t) && it.guesses[0] === t!.id,
        guessLabel: `${guessCount(it)} ${guessCount(it) === 1 ? 'guess' : 'guesses'}`,
        answerLabel: t ? label(t) : it.unitId,
        feedback: '',
      };
    });
    const points = results.reduce((sum, r) => sum + r.finalScore, 0);
    const marks = marksOf(results.map((r) => r.finalScore));
    setXp(recordScoredRound(scope, questions, results, undefined, { scope, mode: 'silhouette', score: points, max: results.length * ROUND_MAX, marks, outOf: results.length * MARK_MAX }));
    // The best in marks, afresh beside the old one in points, which is never converted.
    const result = recordBest(bestKey(finished), marks);
    setBest({ best: result.isNew ? marks : result.previous, isNew: result.isNew && result.previous !== null });
    recordRound({
      roundId: finished.runId, mode: 'silhouette', scope, score: points, max: results.length * ROUND_MAX, questions: results.length,
      setup: levelOf(finished),
      medals: medalsWon(results.map((r) => r.finalScore)),
      skips: finished.items.filter((it) => !it.guesses.includes(it.unitId) && guessCount(it) < MAX_GUESSES).length, // Give up
    });
  };

  /** The round in marks so far, and the most it can reach: ten an outline. */
  const total = round ? round.items.reduce((sum, it) => sum + (it.done ? markOf(itemScore(it)) : 0), 0) : 0;
  const most = round ? round.items.length * MARK_MAX : 0;
  const options = useMemo<PickerOption[]>(
    () =>
      registry
        ? [...registry.units]
            .map((u) => ({ label: label(u), keys: [u.name, ...(u.nameLocal ? [u.nameLocal] : []), ...u.aliases] }))
            .sort((a, b) => a.label.localeCompare(b.label))
        : [],
    [registry],
  );
  const used = useMemo(() => new Set((item?.guesses ?? []).map((id) => (byId.get(id) ? label(byId.get(id)!) : id))), [item, byId]);

  return (
    <main className={roundDone ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar
          scope={scope}
          title={<>Silhouette <span className="round-scope">· {OUTLINE_LEVEL_LABEL[level]}</span></>}
          leave={roundDone ? undefined : { onQuit: leaveIntro, note: LEAVE_NOTE }}
          help={roundDone ? undefined : <HelpButton how={howSilhouette(scope)} help="silhouette" skip="silhouette" />}
        >
          {roundDone ? (
            <span>Done</span>
          ) : (
            <span>
              {round.index + 1}/{round.items.length}
            </span>
          )}
          <span className="round-score marks" data-one={total === 1 || undefined} aria-label={`${total} out of ${most} so far`}>
            {total}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Silhouette · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      {intro ? (
        <GameIntro
          how={howSilhouette(scope)}
          skip="silhouette"
          setup={
            <LevelChoice
              label="Outlines"
              value={level}
              options={OUTLINE_LEVELS.map((option) => [option, OUTLINE_LEVEL_LABEL[option]])}
              says={OUTLINE_LEVEL_LINE[level]}
              // Five other outlines: the one behind the window has been seen as the other level shows it.
              onChange={(next) => next !== level && start(next)}
            />
          }
          onPlay={playFromIntro}
          onLeave={leaveIntro}
        />
      ) : null}

      <section className="card quiz-card silhouette">
        {failed && (!registry || outline === null) ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          opened ? (
            <div className="actions">
              <button type="button" className="button primary" onClick={() => start(level)}>
                Play
              </button>
            </div>
          ) : (
            <p aria-live="polite">Loading…</p>
          )
        ) : roundDone ? (
          <>
            <p className="eyebrow">
              Silhouette complete · {OUTLINE_LEVEL_LABEL[level]} · {scope === 'world' ? 'World' : 'China'}
            </p>
            <SummaryHead headingRef={headingRef} marks={total} most={most} end={`${round.items.filter((it) => it.guesses.includes(it.unitId)).length} of ${round.items.length} solved`} />
            <SummaryMedals medals={round.items.map((it) => scoreBand(itemScore(it)))}>
              <GameScoringHelp lines={silhouetteScoring(scope)} />
            </SummaryMedals>
            <BestLine best={best} setup />
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} note={answersXpNote(round.items.map(itemScore), xp.gained)} levelledUp={xp.after.level > xp.before.level} /> : null}
                {xp?.newStamps?.length && registry ? (
                  <NewStamps scope={scope} names={xp.newStamps.map((id) => shortEnglishName(registry.units.find((u) => u.id === id)?.name ?? id))} />
                ) : null}
            <AnswerRows
              scope={scope}
              game="silhouette"
              rows={round.items.map((it) => {
                const t = byId.get(it.unitId);
                const place = t ? label(t) : it.unitId;
                const guesses = it.guesses.map((id) => byId.get(id)).filter((u): u is GeoUnitRecord => Boolean(u)).map(label);
                const spent = guessCount(it);
                const count = `${spent} ${spent === 1 ? 'guess' : 'guesses'}`;
                const solvedIt = it.guesses.includes(it.unitId);
                return {
                  key: it.unitId,
                  lead: place,
                  rest: solvedIt ? count : spent ? 'not solved' : 'no guess',
                  score: itemScore(it),
                  headline: solvedIt ? `Solved in ${count}.` : 'Not solved.',
                  facts: [
                    ...(guesses.length ? [[guesses.length === 1 ? 'Your guess' : 'Your guesses', guesses.join(', ')] as [string, string]] : []),
                    ['Answer', place],
                  ],
                  place: t ? { id: t.id, name: place } : undefined,
                  asking: 'outline' as const,
                };
              })}
            />
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => start(level)}>
                Play again
              </button>
              {/* Back to the window, whether or not its box says to skip it: the way to the other level, as in Quick Pick. */}
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  start(level);
                  setIntro(true);
                }}
              >
                Change setup
              </button>
              {(() => {
                const id = placeToStudy(round.items, (it) => it.unitId, itemScore);
                const unit = id ? byId.get(id) : undefined;
                return unit ? (
                  <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope, place: unit.id })}>
                    Study {label(unit)}
                  </button>
                ) : null;
              })()}
            </div>
          </>
        ) : target && item ? (
          <>
            {/* The guess count is a tag beside the question, as Size Off's pair number is (visual consistency). */}
            {/* Once it's decided the heading is the answer: the outline keeps its place and gets its name. */}
            {/* A heading of its own for the question and for the answer (the key): Safari kept the answer's column, as wide as
                its name, for the next question, which was then squeezed into it and cut off (iPhone, 24 Dec 2026). */}
            <div key={finishedItem ? 'answer' : `question:${item.unitId}`} className={finishedItem ? 'pair-head silhouette-head answered' : 'pair-head silhouette-head'}>
              <p className="eyebrow">
                {finishedItem
                  ? solved
                    ? `Solved in ${guessCount(item)} ${guessCount(item) === 1 ? 'guess' : 'guesses'}`
                    : 'Not solved'
                  : `Guess ${Math.max(1, Math.min(guessCount(item) + 1, MAX_GUESSES))} of ${MAX_GUESSES}`}
              </p>
              {finishedItem ? (
                <h2 className="silhouette-answer" data-long={label(target).length > 16 || undefined}>
                  {label(target)}
                  {target.nameLocal ? (
                    <span lang="zh-Hans" className="cjk">
                      {' '}
                      {shortChineseName(target.nameLocal)}
                    </span>
                  ) : null}
                </h2>
              ) : (
                <h2 data-long={scope === 'china' || undefined}>Which {unitWord(scope)} is this?</h2>
              )}
            </div>
            <AwayNote>
              {away === item.unitId && !finishedItem && !item.guesses.length
                ? `You were away, so here’s a new outline.${item.lost ? ` You have ${MAX_GUESSES - item.lost} ${MAX_GUESSES - item.lost === 1 ? 'guess' : 'guesses'} left.` : ''}`
                : null}
            </AwayNote>
            <OutlinePreview
              key={`${round.runId}:${item.unitId}`} // its own picture, so it never turns into place from the one before
              geometry={shape?.geometry}
              counted={shape?.counted}
              around={clueShapes}
              steady
              solved={finishedItem && solved}
              turn={turn}
              righted={finishedItem}
              label={`Outline of the mystery ${unitWord(scope)}${turn && !finishedItem ? ', rotated' : ''}${clues.length ? `, filled, with ${clues.length} unnamed ${clues.length === 1 ? 'neighbour' : 'neighbours'} in outline` : ''}`}
            />

            {/* Always mounted, so each clue (or the result) is announced as it changes. */}
            <p className="sr-only" role="status">
              {(() => {
                const last = feedback[feedback.length - 1];
                if (!last) return finishedItem ? `It was ${label(target)}.` : '';
                if (last.correct) return `${label(last.unit)}: correct. Solved in ${guessCount(item)} ${guessCount(item) === 1 ? 'guess' : 'guesses'}, ${markOf(itemScore(item))} out of ${MARK_MAX}.`;
                const clue = `The mystery place is ${clueDistance(last.distanceKm)} to the ${last.direction} of ${label(last.unit)}, ${last.proximity}% proximity.`;
                return finishedItem
                  ? `${clue} It was ${label(target)}.${nearMiss(item) ? ` ${markOf(NEAR_MISS_SCORE)} out of ${MARK_MAX} for finding a neighbour.` : ''}`
                  : `${clue}${(last.borders || clues.some((c) => c.unit.id === last.unit.id)) ? ' It borders the mystery place: its outline is shown beside it.' : ''} Guess ${guessCount(item) + 1} of ${MAX_GUESSES}.`;
              })()}
            </p>
            {/* Phones: six slots from the start, two across, so the guesses left are on show and nothing below the outline
                ever moves. The table (still read by screen readers) on wider screens. */}
            <ol className="clue-grid" ref={slots}>
              {Array.from({ length: MAX_GUESSES }, (_, i) => {
                const spent = item.lost ?? 0;
                const f = feedback[i - spent];
                if (!f) {
                  // The next box is where the guess goes (WM, 24 Dec 2026): it is the field, and opens the list. A tap
                  // on a box after it does the same, as they look as if they would. The list stands over all six
                  // while it is open, and the outline above them keeps its place and its size (WM, 25 Dec 2026).
                  if (!finishedItem && i === spent + feedback.length) {
                    return (
                      <li key={i} className={text ? 'clue-slot next chosen' : 'clue-slot next'}>
                        <span className="clue-number" aria-hidden="true">
                          {i + 1}
                        </span>
                        <NamePicker
                          key={item.unitId}
                          fieldLabel={answerFieldLabel('outline', scope)}
                          title={`Which ${unitWord(scope)} is it?`}
                          // Shown by the search when the keyboard is up: the question, so it is named as the round's outline is.
                          recap={<OutlinePreview geometry={shape?.geometry} counted={shape?.counted} turn={turn} label={`Outline of the mystery ${unitWord(scope)}${turn ? ', rotated' : ''}`} compact />}
                          options={options}
                          value={text}
                          used={used}
                          buttonRef={inputRef}
                          roomy
                          over={slots}
                          emptyLabel="Tap to guess"
                          submit={guessRef}
                          describedBy="silhouette-error"
                          invalid={Boolean(error)}
                          onPick={(name) => {
                            setText(name);
                            setError('');
                          }}
                        />
                      </li>
                    );
                  }
                  return (
                    <li key={i} aria-hidden="true" className={i < spent ? 'clue-slot lost' : 'clue-slot'} onClick={i < spent || finishedItem ? undefined : () => inputRef.current?.click()}>
                      <span className="clue-number">{i + 1}</span>
                    </li>
                  );
                }
                const borders = f.borders || clues.some((c) => c.unit.id === f.unit.id);
                return (
                  <li key={i} aria-hidden="true" className={f.correct ? 'clue-slot filled correct' : 'clue-slot filled'}>
                    <strong className="clue-name">{label(f.unit)}</strong>
                    {f.correct ? (
                      <span className="clue-mark">Correct ✓</span>
                    ) : (
                      <>
                        {borders ? (
                          <span className="clue-distance borders">
                            <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
                              <path d="M2.5 1.5 8 1l3 3.5-1.5 5L4 11 1 7z" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinejoin="round" />
                            </svg>
                            borders
                          </span>
                        ) : (
                          <span className="clue-distance">{clueDistance(f.distanceKm)}</span>
                        )}
                        <span className="arrow">{f.arrow}</span>
                      </>
                    )}
                  </li>
                );
              })}
              {/* Only while there is one wrong guess: what the arrows mean, over the slots not yet reached. */}
              {showKey ? (
                // It lies over the boxes after the next one, so it opens the list as they do.
                <li key="key" aria-hidden="true" className="clue-key" onClick={finishedItem ? undefined : () => inputRef.current?.click()}>
                  {arrowsKey}
                </li>
              ) : null}
            </ol>
            {feedback.length ? (
              <div className="guess-table-box">
              <table className="guess-table">
                <caption className="sr-only">Your guesses so far</caption>
                <thead>
                  <tr>
                    <th scope="col">Guess</th>
                    <th scope="col">Distance</th>
                    <th scope="col">Direction</th>
                    <th scope="col">Proximity</th>
                  </tr>
                </thead>
                <tbody>
                  {feedback.map((f) => (
                    <tr key={f.unit.id} className={f.correct ? 'correct' : ''}>
                      <td>{label(f.unit)}</td>
                      <td>{f.correct ? '–' : f.borders ? 'borders' : clueDistance(f.distanceKm)}</td>
                      <td>
                        <span aria-hidden="true" className="arrow">
                          {f.arrow}
                        </span>{' '}
                        <span className="direction">{f.correct ? 'found' : f.direction}</span>
                      </td>
                      <td>
                        <span className="proximity" style={{ ['--p' as string]: `${f.proximity}%` }}>
                          {f.proximity}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            ) : null}
            {/* Wider screens, where the table is on show: under it, as before. Phones have it among the slots. */}
            {feedback.some((f) => !f.correct) ? (
              <p className="meta guess-key" aria-hidden="true">
                {arrowsKey}
              </p>
            ) : null}

            <div className="answer-dock">
            {finishedItem ? (
              <>
                {/* Next first, then the feedback card, as in every game's answer dock. */}
                <div className="actions-row">
                  {round.index < round.items.length - 1 ? (
                    <button type="button" className="button primary" ref={nextRef} onClick={nextItem}>
                      Next outline →
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="button primary"
                      ref={nextRef}
                      onClick={() => {
                        setShowSummary(true);
                        play('round');
                        if (xp?.newStamps?.length) play('stamp', 0.65);
                      }}
                    >
                      See results
                    </button>
                  )}
                </div>
                {/* One slim row: the place on a small globe, the score, a fact. Its name is the heading now. */}
                <section className={`feedback silhouette-reveal ${scoreBand(itemScore(item))}`}>
                  {/* China: the whole country, in the middle and twice as big, with the place marked (WM, 11 Dec 2026). */}
                  <MiniGlobe
                    scope={scope}
                    targetId={target.id}
                    centre={scope === 'china' ? CHINA_MIDDLE : target.labelPoint}
                    zoom={scope === 'china' ? 2 : 1}
                  />
                  <div className="silhouette-reveal-text">
                    <div className="silhouette-reveal-score">
                      <ScoreChip score={itemScore(item)} />
                      {/* Why an outline not solved still scores (World): said beside the score, in words. */}
                      {nearMiss(item) ? <span className="reveal-note">for finding a neighbour</span> : null}
                    </div>
                    <p className="reveal-fact">
                      Capital <strong>{target.capitalPrimary}</strong> · <strong>{areaFigure(target.areaKm2.value, measure)}</strong>{'\u00a0'}{areaUnit(measure)}
                    </p>
                  </div>
                </section>
              </>
            ) : (
              <form className="guess-form" onSubmit={guess} noValidate>
                <p id="silhouette-error" className="error-text" role="alert">
                  {error}
                </p>
                <div className="actions-row">
                  {/* Two taps, so a slip beside Guess can't end the outline. */}
                  <button type="button" className={sure ? 'button secondary give-up sure' : 'button secondary give-up'} onClick={giveUp}>
                    {sure ? 'Give up?' : 'Give up'}
                  </button>
                  {/* Nothing picked: it opens the list, and looks like the step before the main one. */}
                  <button type="submit" ref={guessRef} className={text ? 'button primary guess-button' : 'button secondary guess-button'}>
                    <span>{text ? `Guess ${text}` : 'Guess'}</span>
                  </button>
                  <span className="sr-only" role="status">
                    {sure ? 'Tap Give up again to give up this outline.' : ''}
                  </span>
                </div>
              </form>
            )}
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
};
