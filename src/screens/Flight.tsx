// Capital Flight (WM, 21 Dec 2026): given a capital, pick the one of four that is furthest away. Five questions, all
// at the level chosen in the window before them: easy, medium or hard (WM, 26 Dec 2026; FLIGHT_LEVELS, engine/flight.ts;
// until then a game went from easy to hard). While a question is asked the globe is hidden, and a plane flies in its
// place (WM, 28 Dec 2026: FlightPlane.tsx); "Show globe" brings it back for that question, for 10 marks. The reveal
// draws a line from the given capital to each choice on a small globe, and lists them furthest first with their
// countries and distances. Counts for XP and Results, not the Passport.
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { AnswerRows } from '../app/AnswerRows';
import { GameScoringHelp } from '../app/ScoringHelp';
import { SummaryHead, SummaryMedals } from '../app/SummaryHead';
import { Route } from '../app/router';
import { useBackAfterAway } from '../app/useBackAfterAway';
import { loadFacts } from '../data/facts';
import {
  buildFlightGame,
  flightAnswerScore,
  flightMax,
  FlightCapital,
  FlightLevel,
  flightPool,
  flightPickPoints,
  FlightQuestion,
  FLIGHT_LEVEL_LABEL,
  FLIGHT_LEVEL_LINE,
  FLIGHT_LEVELS,
  FLIGHT_MARK_POINTS,
  FLIGHT_QUESTIONS,
  flightBestKey,
  GLOBE_MARKS,
  questionMarks,
  replaceFlightQuestion,
  scoreFlight,
} from '../engine/flight';
import { flightScoring } from '../engine/gameScoring';
import { answersXp, answersXpNote, type LevelInfo } from '../engine/levels';
import { chineseCapital } from '../engine/capitals';
import { scoreBand } from '../engine/scoring';
import { midpointOf } from '../lib/geo';
import { distanceText } from '../lib/measure';
import { lightUnitsFromFacts } from '../lib/registry';
import { shortEnglishName } from '../lib/strings';
import { answerCount, holdAnswer } from '../beta/answers';
import { medalsWon, recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { flightLevel as lastLevel } from '../store/difficulty';
import { awardPracticeXp, recordBest, saveSettings } from '../store/progress';
import { readSavedRun, writeSavedRun } from '../store/savedRuns';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { GeoScope, GeoUnitRecord } from '../types';
import { useInRound } from '../ui/AppShell';
import { AwayNote } from '../ui/AwayNote';
import { Best, BestLine } from '../ui/BestLine';
import { FourNames } from '../ui/FourNames';
import { LEAVE_NOTE } from '../ui/LeaveRound';
import { LevelChoice } from '../ui/LevelChoice';
import { LevelProgress } from '../ui/LevelProgress';
import { useMeasure } from '../ui/measure';
import { onPress } from '../ui/press';
import { RoundBar } from '../ui/RoundBar';
import { chipWords, ScoreChip } from '../ui/ScoreChip';
import { play } from '../ui/sound';
import { howCapitalFlight } from '../app/howToPlay';
import { GameIntro, HelpButton, skipsStart } from '../ui/StartScreen';
import { useIntroWindow } from '../ui/useIntroWindow';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import { loadWorldLand } from '../surfaces/landLoader';
import { untilReloaded } from '../ui/Recovery';
import type { FlightEnd } from './FlightGlobe3D';
import { FlightPlane } from './FlightPlane';
import { MiniGlobe } from './MiniGlobe';

const FlightGlobe3D = lazy(() => import('./FlightGlobe3D').then(untilReloaded));

const KEYS = ['1', '2', '3', '4'];
/** China's globe: the whole country, twice as big, as in Silhouette's reveal. */
const CHINA_MIDDLE = { lng: 104, lat: 36 };

/** px: the least the globe's box measures. The drawn globe and the reveal's 3D one share it, so nothing moves. */
const GLOBE_PX = 200;

/**
 * Shared with other tabs through sharedRun. `shown`: the question on screen has been seen, so leaving it replaces it.
 * `level`: the one chosen for all five questions; absent from a game saved before there was a choice (26 Dec 2026),
 * which went from easy to hard and is played out as it was. `globe`: the questions, by their number, on which the
 * globe was asked for; a game saved before the globe was hidden (28 Dec 2026) has none, and is played out with it hidden.
 */
type Saved = Versioned & {
  scope: GeoScope;
  level?: FlightLevel;
  questions: FlightQuestion[];
  picks: Array<string | null>;
  index: number;
  shown?: boolean;
  globe?: boolean[];
};

const readSaved = (scope: GeoScope): Saved | null =>
  readSavedRun<Saved>(
    'flight',
    (saved) => saved.scope === scope && Array.isArray(saved.questions) && Array.isArray(saved.picks),
    (round) => round.picks.filter(Boolean).length >= round.questions.length,
  );
const writeSaved = (saved: Saved | null): void => writeSavedRun('flight', saved);

const newSeed = (): number => Date.now() % 2_147_483_647;

/**
 * A choice's colour on the reveal: the furthest, or one of the others. A wrong pick is grey like the rest, marked ✕ in
 * the list (WM, 21 Dec 2026: claret is Size Off's colour for the advanced level).
 */
const toneOf = (question: FlightQuestion, id: string): FlightEnd['tone'] => (id === question.answerId ? 'answer' : 'other');

type Props = { scope: GeoScope; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Flight = ({ scope, autoStart, onNavigate }: Props) => {
  const measure = useMeasure();
  const [units, setUnits] = useState<GeoUnitRecord[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    loadFacts(scope)
      .then((file) => alive && setUnits(lightUnitsFromFacts(file)))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);
  const pool = useMemo<FlightCapital[]>(() => (units ? flightPool(scope, units) : []), [scope, units]);
  const byId = useMemo(() => new Map((units ?? []).map((unit) => [unit.id, unit])), [units]);
  const pointOf = useMemo(() => new Map(pool.map((c) => [c.id, c.point])), [pool]);

  const { intro, setIntro, opened, setOpened } = useIntroWindow('flight');
  const [round, setRound] = useState<Saved | null>(null);
  const [savedForResume, setSavedForResume] = useState<Saved | null>(() => readSaved(scope));
  const [best, setBest] = useState<Best>({ best: null, isNew: false });
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [away, setAway] = useState<number | null>(null);
  const [showSummary, setShowSummary] = useState(false);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const question = round ? round.questions[round.index] : null;
  const picked = round ? round.picks[round.index] : null;
  const answered = round ? round.picks.filter(Boolean).length : 0;
  const roundDone = Boolean(round && answered >= round.questions.length) && showSummary;
  useInRound(Boolean(round) && !roundDone);
  useRoundRecord(round && !intro && answered < round.questions.length ? { roundId: round.runId, mode: 'flight', scope, questions: round.questions.length, answered, setup: round.level } : null);
  // Beta: when the question on screen appeared, for how long its answer took (the totals: beta/answers.ts).
  const questionShownAt = useRef(0);
  const shownRun = round?.runId;
  const shownIndex = round?.index;
  const shownQuestion = question ? `${question.from.id}:${question.answerId}` : null; // one left unanswered is replaced by another, timed afresh
  useEffect(() => {
    questionShownAt.current = performance.now();
  }, [shownRun, shownIndex, shownQuestion, intro]);

  const start = (level: FlightLevel): void => {
    if (!pool.length) return;
    const next: Saved = {
      runId: newRunId(), v: 0, scope, level,
      questions: buildFlightGame(scope, pool, newSeed(), level), picks: Array<string | null>(FLIGHT_QUESTIONS).fill(null), index: 0, shown: true,
    };
    publishRun(next);
    setRound(next);
    setAway(null);
    setXp(null);
    setShowSummary(false);
    setSavedForResume(null);
    writeSaved(next);
  };

  /** Back to a saved or running game: a question still waiting for its answer is replaced (the other games' rule). */
  const comeBack = (from: Saved, note = true): void => {
    if (!pool.length || from.picks[from.index] || !from.shown) {
      const seen = { ...from, shown: true };
      setRound(seen);
      writeSaved(seen);
      return;
    }
    // The new question begins as every one does, with the globe hidden.
    const globe = (from.globe ?? []).map((shown, i) => shown && i !== from.index);
    const next = advanceRun(from, { questions: replaceFlightQuestion(scope, pool, from.questions, from.index, newSeed()), globe });
    setRound(next);
    writeSaved(next);
    setAway(note ? next.index : null);
  };

  const leaveIntro = (): void => {
    writeSaved(null);
    onNavigate({ name: 'home', scope });
  };

  // Opened from Games: a game left under way carries on; otherwise a new one, behind the window that says how to play.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!pool.length || autoStarted.current) return;
    autoStarted.current = true;
    setOpened(true);
    const saved = savedForResume ? latestRun(savedForResume) : null;
    if (saved && !saved.gone) {
      comeBack(saved);
      setSavedForResume(null);
    } else {
      start(lastLevel(scope));
      setIntro(!autoStart && !skipsStart('flight'));
    }
    window.history.replaceState(null, '', `#/flight/${scope}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pool, autoStart]);

  /** The game's level; with none on screen, the next one's. A game from before there were any to choose has none. */
  const level = round ? round.level : lastLevel(scope);
  /** The level the next game is played at: this one's, or for a game from before the choice, the one a new game starts at. */
  const nextLevel = level ?? lastLevel(scope);
  const playFromIntro = (): void => {
    saveSettings({ flightLevel: { [scope]: nextLevel } }); // it starts at this level next time, and Games says so
    setIntro(false);
  };

  /** Applies a change as the run's next version, shared with other tabs. */
  const update = (change: Partial<Pick<Saved, 'picks' | 'index' | 'globe'>>): Saved => {
    const picks = change.picks ?? round!.picks;
    const next = advanceRun(round!, { ...change, finished: picks.every(Boolean) });
    setRound(next);
    writeSaved(next.picks.every(Boolean) ? null : next);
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
    writeSaved(newest.picks.every(Boolean) ? null : newest);
    if (newest.picks.every(Boolean)) setShowSummary(true);
    return true;
  };

  useBackAfterAway(() => {
    if (!round || roundDone) return;
    const newest = latestRun(round);
    if (newest.gone || newest.picks[newest.index]) {
      behind();
      return;
    }
    comeBack(newest, !intro);
  });

  /** The globe was asked for on this question. */
  const globeAt = (saved: Saved, i: number): boolean => Boolean(saved.globe?.[i]);
  const pointsAt = (saved: Saved, i: number): number => {
    const pick = saved.picks[i];
    return pick ? scoreFlight(scope, saved.questions[i], pick, globeAt(saved, i)) : 0;
  };
  const bandAt = (saved: Saved, i: number) => scoreBand(flightAnswerScore(scope, saved.questions[i], pointsAt(saved, i)));
  /** The game in marks: an answer's, what its question is worth, and the whole game's (100, unless it was saved before its levels changed). */
  const marksAt = (saved: Saved, i: number): number => pointsAt(saved, i) / FLIGHT_MARK_POINTS;
  const worthAt = (saved: Saved, i: number): number => questionMarks(scope, saved.questions[i]);
  const mostOf = (saved: Saved): number => flightMax(scope, saved.questions) / FLIGHT_MARK_POINTS;

  const finishRound = (finished: Saved): void => {
    const points = finished.questions.map((_, i) => pointsAt(finished, i));
    const total = points.reduce((sum, p) => sum + p, 0);
    const scaled = finished.questions.map((q, i) => flightAnswerScore(scope, q, points[i]));
    const marks = total / FLIGHT_MARK_POINTS;
    setXp(awardPracticeXp(answersXp(scaled), { scope, mode: 'flight', score: total, max: flightMax(scope, finished.questions), marks, outOf: mostOf(finished) }));
    // The best in marks, one for each level, afresh beside the old one in points (which is left as it was: Games reads
    // it for "New"). A game from before there were levels to choose counts for Normal's, where its best went on.
    const result = recordBest(flightBestKey(scope, finished.level ?? 'medium'), marks);
    setBest({ best: result.isNew ? marks : result.previous, isNew: result.isNew && result.previous !== null });
    // The beta's record of the round stays in exact points, as every game's does; its level is how it was set up.
    recordRound({
      roundId: finished.runId, mode: 'flight', scope, score: total, max: flightMax(scope, finished.questions), questions: finished.questions.length,
      setup: finished.level,
      medals: medalsWon(scaled),
      hints: finished.questions.filter((_, i) => globeAt(finished, i)).length, // the globe, asked for
    });
  };

  /** "Show globe": the globe comes back for the question on screen, at a cost (GLOBE_MARKS). One press, and it stays. */
  const showGlobe = (): void => {
    if (!round || !question || picked || intro || globeAt(round, round.index)) return;
    if (behind()) return;
    const globe = round.questions.map((_, i) => i === round.index || globeAt(round, i));
    update({ globe });
  };

  const pick = (id: string): void => {
    if (!round || !question || picked || intro) return;
    if (behind()) return;
    const picks = round.picks.map((p, i) => (i === round.index ? id : p));
    const next = update({ picks });
    // Beta: what the pick adds to the totals for the capital that was the answer: the question's level, how long it
    // took, and the wrong capital picked, by its place (beta/answers.ts). Kept under no player. As with a hint, the
    // marks are the pick's own, before the globe's cost, and the answer says the globe was shown.
    holdAnswer(round.runId, round.index, answerCount(question.answerId, 'capital', flightAnswerScore(scope, question, flightPickPoints(scope, question, id)), {
      ms: performance.now() - questionShownAt.current, level: question.level, picked: [id], hint: globeAt(round, round.index),
    }));
    play(id === question.answerId ? 'great' : bandAt(next, next.index));
    if (picks.every(Boolean)) finishRound(next);
  };

  const nextQuestion = (): void => {
    if (!round) return;
    if (behind()) return;
    if (round.index < round.questions.length - 1) {
      setAway(null);
      update({ index: round.index + 1 });
    } else {
      setShowSummary(true);
      play('round');
    }
  };

  // Keys 1–4 pick a choice; one listener for the screen's life, reading this render's state through a ref.
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  onKeyRef.current = (event: KeyboardEvent): void => {
    if (!question || picked || intro || event.altKey || event.ctrlKey || event.metaKey) return;
    const at = KEYS.indexOf(event.key);
    if (at >= 0 && question.choices[at]) pick(question.choices[at].id);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => onKeyRef.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Focus: the first choice on a new question, Next once it's answered, the heading on the summary.
  useEffect(() => {
    if (roundDone) headingRef.current?.focus();
    else if (picked) nextRef.current?.focus();
    else firstRef.current?.focus({ preventScroll: true });
  }, [round?.index, picked, roundDone, intro]);

  /** The capital's place, by its id: "Uruguay". */
  const placeOf = (id: string): string => {
    const unit = byId.get(id);
    return unit ? shortEnglishName(unit.name) : id;
  };
  const total = round ? round.questions.reduce((sum, _, i) => sum + marksAt(round, i), 0) : 0;
  const correct = round ? round.questions.filter((q, i) => round.picks[i] === q.answerId).length : 0;

  // The globe: before the pick, hidden unless it was asked for, and then centred on the given capital, with only it
  // marked; after, centred halfway to the answer, with a line to each choice. China's shows the whole country until the pick.
  const globeShown = Boolean(round && globeAt(round, round.index));
  const from = question ? pointOf.get(question.from.id) : undefined;
  const answerPoint = question ? pointOf.get(question.answerId) : undefined;
  const flights = useMemo(() => {
    if (!question || !from) return undefined;
    if (!picked) return { from, to: [] };
    // The answer's line last, so it is drawn on top.
    const order = [...question.choices].sort((a, b) => Number(a.id === question.answerId) - Number(b.id === question.answerId));
    return {
      from,
      to: order.flatMap((c) => (pointOf.has(c.id) ? [{ point: pointOf.get(c.id)!, className: toneOf(question, c.id) }] : [])),
    };
  }, [question, from, picked, pointOf]);
  // The reveal's globe can be turned and zoomed to check the answer (WM, 21 Dec 2026): in 3D where Passport's globe
  // runs (World, WebGL, not reduced motion or a slow device), else the drawn globe with + and − (and China's map).
  const use3d = useMemo(() => scope === 'world' && !prefersReducedMotion() && hasWebGL() && !isLowPower(), [scope]);
  // The reveal's globe, its code and land, loaded while the first question is up: on the iPhone it otherwise left a
  // blank space for a few seconds after the first pick (21 Dec 2026).
  useEffect(() => {
    if (!use3d) return;
    void import('./FlightGlobe3D').catch(() => undefined);
    void loadWorldLand().catch(() => undefined);
  }, [use3d]);
  // The globe takes the room its box has: the screen's width, so zooming in fills that, not a round window, and on a phone
  // the height the question and the answers at the foot leave (WM, 21 Dec 2026). Never less than GLOBE_PX.
  const globeBox = useRef<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = globeBox.current;
    if (!el) return undefined;
    const measure = (): void =>
      setBox((was) => (was.width === el.clientWidth && was.height === el.clientHeight ? was : { width: el.clientWidth, height: el.clientHeight }));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  }, [round?.index, roundDone]);
  const frameWidth = Math.max(GLOBE_PX, box.width);
  const globeHeight = Math.max(GLOBE_PX, box.height);
  // Before the pick it's a whole globe, as large as the box allows.
  const globeSize = Math.max(GLOBE_PX, Math.min(box.width, box.height));
  const ends = useMemo<FlightEnd[]>(
    () =>
      question && picked
        ? question.choices.flatMap((c) => (pointOf.has(c.id) ? [{ point: pointOf.get(c.id)!, tone: toneOf(question, c.id) }] : []))
        : [],
    [question, picked, pointOf],
  );
  const centre = useMemo(
    // After the pick, the flight's middle (China's too, so zooming in keeps both ends in view); before it, the given
    // capital, or the middle of China.
    () => (from && answerPoint && picked ? midpointOf(from, answerPoint) : scope === 'china' ? CHINA_MIDDLE : from ?? { lng: 0, lat: 0 }),
    [scope, from, answerPoint, picked],
  );

  return (
    <main className={roundDone ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar
          scope={scope}
          title={
            <>
              {/* "Capital Flight · World" doesn't fit a phone's bar beside the score: there it's "Capital" (WM, 21 Dec 2026). */}
              Capital<span className="phone-sr-only"> Flight</span>
              {/* The level, where the bar has room for it, as in Silhouette. */}
              {level ? <span className="round-scope"> · {FLIGHT_LEVEL_LABEL[scope][level]}</span> : null}
            </>
          }
          leave={roundDone ? undefined : { onQuit: leaveIntro, note: LEAVE_NOTE }}
          help={roundDone ? undefined : <HelpButton how={howCapitalFlight(scope)} help="flight" skip="flight" />}
        >
          {roundDone ? (
            <span>Done</span>
          ) : (
            <span>
              {round.index + 1}/{round.questions.length}
            </span>
          )}
          <span className="round-score marks" data-one={total === 1 || undefined} aria-label={`${total} out of ${mostOf(round)} so far`}>
            {total}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Capital Flight · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      {intro ? (
        <GameIntro
          how={howCapitalFlight(scope)}
          skip="flight"
          setup={
            <LevelChoice
              value={nextLevel}
              options={FLIGHT_LEVELS[scope].map((option) => [option, FLIGHT_LEVEL_LABEL[scope][option], FLIGHT_LEVEL_LINE[option]])}
              // Five other questions: the one behind the window was of the other level.
              onChange={(next) => next !== level && start(next)}
            />
          }
          onPlay={playFromIntro}
          onLeave={leaveIntro}
        />
      ) : null}

      <section className="card quiz-card flight">
        {failed ? (
          <p role="alert">Couldn’t load the capitals. Check the connection and reload.</p>
        ) : !units ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          opened ? (
            <div className="actions">
              <button type="button" className="button primary" onClick={() => start(nextLevel)}>
                Play
              </button>
            </div>
          ) : (
            <p aria-live="polite">Loading…</p>
          )
        ) : roundDone ? (
          <>
            <p className="eyebrow">
              Capital Flight complete · {level ? `${FLIGHT_LEVEL_LABEL[scope][level]} · ` : ''}
              {scope === 'world' ? 'World' : 'China'}
            </p>
            <SummaryHead headingRef={headingRef} marks={total} most={mostOf(round)} end={`${correct} of ${round.questions.length} correct`} />
            <SummaryMedals medals={round.questions.map((_, i) => bandAt(round, i))}>
              <GameScoringHelp lines={flightScoring(scope, round.questions)} legend={false} />
            </SummaryMedals>
            <BestLine best={best} difficulty />
            {xp ? (
              <LevelProgress
                info={xp.after}
                gained={xp.gained}
                note={answersXpNote(
                  round.questions.map((q, i) => flightAnswerScore(scope, q, pointsAt(round, i))),
                  xp.gained,
                )}
                levelledUp={xp.after.level > xp.before.level}
              />
            ) : null}
            <AnswerRows
              scope={scope}
              game="flight"
              rows={round.questions.map((q, i) => {
                const pickId = round.picks[i];
                const answer = q.choices.find((c) => c.id === q.answerId)!;
                const mine = q.choices.find((c) => c.id === pickId);
                return {
                  key: `${i}-${q.from.id}`,
                  lead: `From ${q.from.capital}`,
                  // A game of one level says it once, over the score; one from before the choice, on each question.
                  // A question on which the globe was asked for says so (as its answer did, with the cost).
                  rest: [level ? '' : FLIGHT_LEVEL_LABEL[scope][q.level].toLowerCase(), globeAt(round, i) ? 'globe shown' : ''].filter(Boolean).join(', '),
                  score: pointsAt(round, i),
                  per: FLIGHT_MARK_POINTS,
                  outOf: worthAt(round, i),
                  band: bandAt(round, i),
                  headline: pickId === q.answerId ? `Correct: ${answer.capital} is furthest.` : `${answer.capital} is furthest.`,
                  facts: [
                    ...(mine && pickId !== q.answerId ? [['Your pick', `${mine.capital}, ${placeOf(mine.id)} · ${distanceText(mine.km, measure)}`] as [string, string]] : []),
                    ['Furthest', `${answer.capital}, ${placeOf(answer.id)} · ${distanceText(answer.km, measure)}`],
                  ],
                  place: { id: answer.id, name: placeOf(answer.id) },
                  asking: 'capital' as const,
                };
              })}
            />
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => start(nextLevel)}>
                Play again
              </button>
              {/* Back to the window, whether or not its box says to skip it: the way to another level, as in Silhouette. */}
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  start(nextLevel);
                  setIntro(true);
                }}
              >
                Change difficulty
              </button>
            </div>
          </>
        ) : question ? (
          <>
            {/* No level or points above the question (WM, 21 Dec 2026): the summary has the game's level. */}
            <div className="pair-head flight-head">
              <h2>
                Which city is furthest from <span className="flight-from">{question.from.capital}</span>?
              </h2>
            </div>
            <AwayNote>{away === round.index && !picked ? 'You were away, so here’s a new question.' : null}</AwayNote>
            <div className={picked ? 'flight-globe revealed' : 'flight-globe'} ref={globeBox}>
              {(() => {
                // Hidden until it is asked for, or the pick is made: the plane has the globe's own square, so nothing moves.
                if (!picked && !globeShown) return <FlightPlane key={`${round.runId}-${round.index}-${question.from.id}`} from={question.from.capital} size={globeSize} />;
                const drawnGlobe = <MiniGlobe scope={scope} centre={centre} zoom={scope === 'china' ? 2 : 1} size={picked ? globeHeight : globeSize} flights={flights} draggable={Boolean(picked)} zoomable={Boolean(picked)} frameWidth={picked ? frameWidth : undefined} />;
                return picked && use3d && from ? (
                  <Suspense fallback={drawnGlobe}>
                    <div className="flight-globe-3d" style={{ height: globeHeight }}>
                      <FlightGlobe3D from={{ point: from, tone: 'from' }} ends={ends} centre={centre} width={frameWidth} height={globeHeight} />
                    </div>
                  </Suspense>
                ) : (
                  drawnGlobe
                );
              })()}
              {picked ? <p className="flight-globe-hint" aria-hidden="true">{use3d ? 'Drag to turn, pinch to zoom' : 'Drag to turn'}</p> : null}
              {picked ? null : (
                // The app's Hint button (QuestionView.tsx), with its cost on it: both labels share one cell, the unused
                // one hidden, so the button keeps its width.
                <button type="button" className="hint-button flight-show-globe" disabled={globeShown} {...onPress(showGlobe)}>
                  <span className="hint-label" style={globeShown ? { visibility: 'hidden' } : undefined}>
                    Show globe −{GLOBE_MARKS}
                  </span>
                  <span className="hint-label" style={globeShown ? undefined : { visibility: 'hidden' }}>
                    Globe shown
                  </span>
                </button>
              )}
            </div>
            {/* Always mounted, so the result is announced when it appears. */}
            <p className="sr-only" role="status">
              {picked
                ? `${picked === question.answerId ? 'Correct' : 'Not this one'}. Furthest first: ${[...question.choices]
                    .sort((a, b) => b.km - a.km)
                    .map((c) => `${c.capital}, ${distanceText(c.km, measure)}`)
                    .join('; ')}. ${globeShown ? `Globe shown: −${GLOBE_MARKS} marks. ` : ''}${chipWords({ score: pointsAt(round, round.index), per: FLIGHT_MARK_POINTS, outOf: worthAt(round, round.index), band: bandAt(round, round.index) })}.`
                : ''}
            </p>
            {picked ? (
              <div className="answer-dock">
                <div className="actions-row">
                  <button type="button" className="button primary" ref={nextRef} {...onPress(nextQuestion)}>
                    {round.index < round.questions.length - 1 ? 'Next question →' : 'See results'}
                  </button>
                </div>
                <section className={`feedback ${bandAt(round, round.index)}`}>
                  <div className="feedback-row">
                    <ScoreChip score={pointsAt(round, round.index)} per={FLIGHT_MARK_POINTS} outOf={worthAt(round, round.index)} band={bandAt(round, round.index)} />
                    <p>
                      <strong>
                        {picked === question.answerId
                          ? `Correct: ${question.choices.find((c) => c.id === question.answerId)!.capital} is furthest.`
                          : `${question.choices.find((c) => c.id === question.answerId)!.capital} is furthest.`}
                      </strong>
                    </p>
                  </div>
                  {globeShown ? <p className="penalty-note">Globe shown: −{GLOBE_MARKS} marks.</p> : null}
                  <ol className="flight-list" aria-hidden="true">
                    {[...question.choices]
                      .sort((a, b) => b.km - a.km)
                      .map((c) => {
                        const tone = c.id === question.answerId ? 'answer' : c.id === picked ? 'picked' : 'other';
                        const unit = byId.get(c.id);
                        const chinese = scope === 'china' && unit ? chineseCapital(unit) : undefined;
                        return (
                          <li key={c.id} className={tone}>
                            <span className="flight-key" />
                            <span className="flight-place">
                              <strong>{c.capital}</strong>
                              {chinese ? (
                                <>
                                  {' '}
                                  <span lang="zh-Hans" className="cjk">
                                    {chinese}
                                  </span>
                                </>
                              ) : null}
                              <span className="flight-country">{placeOf(c.id)}</span>
                            </span>
                            <span className="flight-km">{distanceText(c.km, measure)}</span>
                            <span className="choice-mark">{c.id === question.answerId ? '✓' : c.id === picked ? '✕' : ''}</span>
                          </li>
                        );
                      })}
                  </ol>
                </section>
              </div>
            ) : (
              <FourNames
                label="Four capitals: pick the furthest"
                options={question.choices.map((c) => ({ id: c.id, name: c.capital }))}
                firstRef={firstRef}
                onPick={pick}
              />
            )}
          </>
        ) : null}
      </section>
    </main>
  );
};
