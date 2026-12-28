// Quick Pick (Phase 3g, WM #10): a map highlights one place; pick its name from four. See engine/choice.ts
// for how the four are chosen fairly. 10 seconds a question (WM, 8 Dec 2026; was 20): a right name scores for the time left (5,000
// within the first second, then a mark less a second, never under 1), a wrong one or none 0 (WM, 7 Dec 2026).
// The whole World's Easy has no clock (WM, 28 Dec 2026): no countdown, no time in what it says of an answer, and a
// right name scores 10 however long it took.
// A pick is recognition, so it schedules Review gently and earns no Passport stamp.
import { ScoreChip } from '../ui/ScoreChip';
import { MARK_MAX, markOf, marksBestKey, scoreBand } from '../engine/scoring';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnswerRows } from '../app/AnswerRows';
import { GameScoringHelp } from '../app/ScoringHelp';
import { SummaryHead, SummaryMedals } from '../app/SummaryHead';
import { nameItScoring } from '../engine/gameScoring';
import { Route } from '../app/router';
import { placeToStudy } from '../engine/study';
import { SpotMap } from '../components/SpotMap';
import {
  buildChoiceRound,
  CHOICE_LEVEL_LABEL,
  CHOICE_LEVELS,
  ChoiceLevel,
  choiceLevelLine,
  choicePoints,
  choicePool,
  ChoiceQuestion,
  choiceRoundSize,
  isTimed,
  SPOT_SECONDS,
} from '../engine/choice';
import type { LevelInfo } from '../engine/levels';
import { ALL_REGIONS, regionLabel } from '../engine/pinpoint';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { choiceLevel } from '../store/difficulty';
import { recordScoredRound, recordBest, saveSettings } from '../store/progress';
import { answerCount, holdAnswer } from '../beta/answers';
import { medalsWon, recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { collectSpotXp, settleSpotPick } from '../store/spotLedger';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord, QuestionResult } from '../types';
import { useInRound } from '../ui/AppShell';
import { FourNames } from '../ui/FourNames';
import { LevelChoice } from '../ui/LevelChoice';
import { LevelProgress } from '../ui/LevelProgress';
import { LEAVE_NOTE } from '../ui/LeaveRound';
import { Best, BestLine } from '../ui/BestLine';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { newRunId } from '../store/sharedRun';
import { SheetButton } from '../ui/Sheet';
import { readSavedChoice, SavedChoice, writeSavedChoice } from '../store/savedRuns';
import { howNameIt } from '../app/howToPlay';
import { useBackAfterAway } from '../app/useBackAfterAway';
import { onPress } from '../ui/press';
import { GameIntro, HelpButton, skipsStart } from '../ui/StartScreen';
import { SpotTimer } from '../ui/SpotTimer';

type Props = { scope: GeoScope; region: string; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

const KEYS = ['1', '2', '3', '4'];
/** The "pick" when the time runs out, or a question was left unanswered: matches no place. */
const TIMED_OUT = '(time)';
/** How long "Ready" shows before question 1 when the start screen was skipped. */
const READY_MS = 1200;
/** A second tap this soon is part of the first, a double tap: it doesn't count for what has just appeared under it. */
const DOUBLE_TAP_MS = 350;
const seconds = (ms: number): string => `${(Math.min(ms, SPOT_SECONDS * 1000) / 1000).toFixed(1)}\u00a0s`; // the unit never wraps away from its figure

/** A difficulty a saved round may have been begun at: one from before there was an Easy has `easy` or `medium`, or none. */
const levelOf = (saved: SavedChoice): ChoiceLevel => (saved.level && CHOICE_LEVELS.includes(saved.level) ? saved.level : 'medium');

/** Quick Pick's difficulties, in the window before a round of the whole World (WM, 23 and 28 Dec 2026). */
const ChoiceSetup = ({ units, level, onChange }: { units: GeoUnitRecord[]; level: ChoiceLevel; onChange: (level: ChoiceLevel) => void }) => (
  <LevelChoice
    value={level}
    options={CHOICE_LEVELS.map((option) => [option, CHOICE_LEVEL_LABEL[option], choiceLevelLine(option, choicePool('world', units, option).length)])}
    onChange={(next) => next !== level && onChange(next)}
  />
);

export const Choice = ({ scope, region, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState<ChoiceQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  // How long each pick took (ms), for its points.
  const [times, setTimes] = useState<number[]>([]);
  const [done, setDone] = useState(false);
  /** The round's difficulty, and the next one's: the whole World only (see `levels`, below). */
  const [level, setLevel] = useState<ChoiceLevel>(choiceLevel);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [behind, setBehind] = useState(0);
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const rounds = useRef(0);
  const shownAt = useRef(0);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  /** The window over the map's foot, which holds the four names and then the answer. */
  const windowRef = useRef<HTMLDivElement | null>(null);
  /** How much of the map, from its foot up, that window covers (CSS px): the place is drawn in the middle of the rest. */
  const [covered, setCovered] = useState(0);
  // Drawn behind the window that says how to play: the map stays covered and the clock doesn't run until Play.
  const [waiting, setWaiting] = useState(false);
  const [best, setBest] = useState<Best>({ best: null, isNew: false });
  /** The question whose time ran out because the player was away (a round, by its count, and the question in it). */
  const [away, setAway] = useState<string | null>(null);
  useInRound(Boolean(round) && !done);
  // For the beta's records of play: a new id each round (a round here isn't kept over a reload).
  const [roundId, setRoundId] = useState('');

  useEffect(() => {
    let alive = true;
    loadRegistry(scope)
      .then((bundle) => alive && setRegistry(bundle))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);

  const byId = useMemo(() => new Map((registry?.units ?? []).map((u) => [u.id, u])), [registry]);
  const context = useMemo(() => (registry?.contextLand ?? []).map((c) => c.geometry), [registry]);
  const name = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);
  // China always plays the whole country (its regions are too small for fair fours). A World region too
  // small for three questions, or one that doesn't exist (an old or typed link), plays the whole world
  // (Gate 3, R2-5).
  const playRegion =
    scope === 'china' || (registry && region !== ALL_REGIONS && choiceRoundSize(scope, registry.units, region) < 3) ? ALL_REGIONS : region;
  /** The whole World has difficulties to choose from. One region (from a public page's link) plays every place in it. */
  const levels = scope === 'world' && playRegion === ALL_REGIONS;
  /** Against the clock: everywhere but at the whole World's Easy. */
  const timed = !levels || isTimed(level);
  /** What the round was set to, for the beta's records: its difficulty's code, or the one region it asks about. */
  const setup = levels ? level : playRegion === ALL_REGIONS ? undefined : playRegion;
  useRoundRecord(round && !done && !waiting ? { roundId, mode: 'nameit', scope, questions: round.length, answered: picks.length, setup } : null);

  // A round left under way (WM, 13 Dec 2026): kept for this tab, carried on from Games, where its tile says so.
  // A question left unanswered counts as time's up (a miss, where there is no clock), so leaving can't be used to
  // look a place up; so does one on screen while the page is hidden a few seconds (WM, 20 Dec 2026), against the clock.
  const saved = useMemo(() => (registry && !round ? readSavedChoice(scope, playRegion) : null), [registry, round, scope, playRegion]);
  useEffect(() => {
    if (!round || waiting) return; // not kept until Play is pressed
    writeSavedChoice(done ? null : { scope, region: playRegion, ...(levels ? { level } : {}), roundId, round, index, picks, times });
  }, [round, waiting, done, index, picks, times, scope, playRegion, levels, level, roundId]);
  /**
   * Beta: what a pick adds to the totals for its place: right or not, how long it took, and the wrong place picked
   * (beta/answers.ts). Out of time counts as a skip. Kept under no player.
   */
  const countPick = (ofRound: string, at: number, unitId: string | undefined, id: string, ms: number, asked: ChoiceLevel | undefined): void => {
    if (!unitId) return;
    holdAnswer(ofRound, at, answerCount(unitId, 'location', id === unitId ? choicePoints(asked, ms) : 0, { ms, level: asked, skip: id === TIMED_OUT, picked: [id === TIMED_OUT ? null : id] }));
  };
  const resume = (from: SavedChoice): void => {
    const nextPicks = [...from.picks];
    const nextTimes = [...from.times];
    if (!nextPicks[from.index]) {
      nextPicks[from.index] = TIMED_OUT;
      nextTimes[from.index] = SPOT_SECONDS * 1000;
      settleSpotPick(scope, false);
      countPick(from.roundId, from.index, from.round[from.index]?.unitId, TIMED_OUT, SPOT_SECONDS * 1000, levels ? levelOf(from) : undefined);
    }
    rounds.current += 1;
    setAway(from.picks[from.index] ? null : `${rounds.current}-${from.index}`);
    setRoundId(from.roundId);
    setLevel(levelOf(from));
    setRound(from.round);
    setIndex(from.index);
    setPicks(nextPicks);
    setTimes(nextTimes);
    setDone(false);
    setXp(null);
    setCountIn(false);
    shownAt.current = performance.now();
  };

  // "Ready" for a beat, so the clock never starts unseen. (None where there is no clock.)
  const [countIn, setCountIn] = useState(false);
  useEffect(() => {
    if (!countIn) return undefined;
    const id = window.setTimeout(() => setCountIn(false), READY_MS);
    return () => window.clearTimeout(id);
  }, [countIn]);

  const start = (asked: 'now' | 'beat' | 'held' = 'now', at: ChoiceLevel = level): void => {
    if (!registry) return;
    const how = asked === 'beat' && levels && !isTimed(at) ? 'now' : asked;
    rounds.current += 1;
    setRoundId(newRunId());
    setRound(buildChoiceRound(scope, registry.units, seed + rounds.current * 7919, playRegion, at));
    setIndex(0);
    setPicks([]);
    setTimes([]);
    setDone(false);
    setXp(null);
    setCountIn(how === 'beat');
    setWaiting(how === 'held');
    shownAt.current = how === 'held' ? Number.MAX_SAFE_INTEGER : performance.now() + (how === 'beat' ? READY_MS : 0);
  };

  // Opened from Games: a round left under way carries on; otherwise a new one is drawn at once, held behind the
  // window that says how to play. With that window skipped, "Ready" shows for a beat first; a link that asks to
  // start straight away does.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current) return;
    autoStarted.current = true;
    if (saved) resume(saved);
    else start(autoStart ? 'now' : skipsStart('choice') ? 'beat' : 'held');
    window.history.replaceState(null, '', `#/choice/${scope}/${region}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);
  /** Another difficulty, in that window: a new round is drawn behind it, so Play begins what it says. */
  const changeLevel = (next: ChoiceLevel): void => {
    setLevel(next);
    start('held', next);
  };
  const playFromIntro = (): void => {
    if (levels) saveSettings({ nameLevel: level }); // it starts at this difficulty next time, and Games says so
    shownAt.current = performance.now();
    setWaiting(false);
  };

  const question = round?.[index] ?? null;
  const target = question ? byId.get(question.unitId) ?? null : null;
  const picked = round ? picks[index] ?? null : null;
  const pointsAt = (i: number): number => (round && picks[i] === round[i]?.unitId ? choicePoints(levels ? level : undefined, times[i] ?? Infinity) : 0);
  /** The round in marks: each pick's, added. */
  const score = round ? picks.reduce((sum, _id, i) => sum + markOf(pointsAt(i)), 0) : 0;

  useEffect(() => {
    if (done) headingRef.current?.focus();
    else if (picked) nextRef.current?.focus();
    else firstRef.current?.focus({ preventScroll: true });
  }, [round, index, picked, done, waiting]);

  const asking = Boolean(target) && !done;
  useLayoutEffect(() => {
    const pane = windowRef.current;
    const stage = pane?.parentElement;
    if (!asking || !pane || !stage) return undefined;
    const measure = (): void => setCovered(Math.round(stage.getBoundingClientRect().bottom - pane.getBoundingClientRect().top));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(pane);
    observer.observe(stage);
    return () => observer.disconnect();
  }, [asking]);

  // Once per question, for an answer and for moving on: two presses in one moment (before React re-renders) would
  // otherwise answer twice or record the round twice (audit C-03, 13 Dec 2026). A new round is a new array.
  const answeredAt = useRef<{ round: unknown; index: number }>({ round: null, index: -1 });
  const movedAt = useRef<{ round: unknown; index: number }>({ round: null, index: -1 });
  const once = (step: { current: { round: unknown; index: number } }): boolean => {
    if (step.current.round === round && step.current.index === index) return false;
    step.current = { round, index };
    return true;
  };
  /** When the window last changed what it holds, or the results came up in its place. */
  const changedAt = useRef(-Infinity);
  const doubleTap = (): boolean => performance.now() - changedAt.current < DOUBLE_TAP_MS;

  const answer = (id: string, ms: number): void => {
    if (!round || !once(answeredAt)) return;
    changedAt.current = performance.now();
    settleSpotPick(scope, id === round[index]?.unitId);
    countPick(roundId, index, round[index]?.unitId, id, ms, levels ? level : undefined);
    play(id === round[index]?.unitId ? 'great' : 'miss');
    setPicks((list) => {
      const next = [...list];
      next[index] = id;
      return next;
    });
    setTimes((list) => {
      const next = [...list];
      next[index] = ms;
      return next;
    });
  };

  const pick = (id: string): void => {
    const ms = performance.now() - shownAt.current;
    if (!round || picked || ms < DOUBLE_TAP_MS || (timed && ms >= SPOT_SECONDS * 1000)) return; // too soon, or too late
    answer(id, ms);
  };

  // Time's up: counted as a wrong pick, so waiting can't dodge one.
  const expire = (): void => {
    if (!round || picked || done) return;
    answer(TIMED_OUT, SPOT_SECONDS * 1000);
  };

  // Back after the page was hidden a while: a question still running is out of time, however much the clock shows.
  // With no clock there is nothing to run out: the question is still there.
  useBackAfterAway(() => {
    if (!round || picked || done || waiting || countIn || !timed) return;
    setAway(`${rounds.current}-${index}`);
    answer(TIMED_OUT, SPOT_SECONDS * 1000);
  });

  const finish = (): void => {
    if (!round || !registry) return;
    const questions = round.map((q) => ({ dimension: 'location' as const, unit: { id: q.unitId } }));
    const results: QuestionResult[] = round.map((q, i) => {
      const right = picks[i] === q.unitId;
      const answer = byId.get(q.unitId);
      const guess = byId.get(picks[i] ?? '');
      return {
        dimension: 'location',
        rawScore: pointsAt(i),
        finalScore: pointsAt(i),
        hintUsed: false,
        isCorrect: right,
        guessLabel: guess ? name(guess) : picks[i] === TIMED_OUT ? (timed ? 'No answer in time' : 'No answer') : '—',
        answerLabel: answer ? name(answer) : q.unitId,
        feedback: right ? 'Correct' : 'Not this one',
        recognition: true,
      };
    });
    const collected = collectSpotXp(scope);
    const right = results.filter((r) => r.isCorrect).length;
    const recorded = recordScoredRound(scope, questions, results, collected.roundXp, { scope, mode: 'choice', score: right, max: results.length, marks: score, outOf: results.length * MARK_MAX, note: `${right} of ${results.length} correct` });
    setXp(recorded);
    // The best in marks, afresh beside the old one in points, never converted. One for each difficulty: `medium` (Hard)
    // keeps the one from before there was a choice, when it was what every round asked; `easy` (Normal) keeps its own
    // from when it was Well-known; `untimed` (Easy) starts with none (WM, 28 Dec 2026).
    const result = recordBest(marksBestKey(`nameit:${scope}:${playRegion}${levels && level !== 'medium' ? `:${level}` : ''}`), score);
    setBest({ best: result.isNew ? score : result.previous, isNew: result.isNew && result.previous !== null });
    recordRound({ roundId, mode: 'nameit', scope, score: right, max: results.length, questions: results.length, setup, medals: medalsWon(results.map((r) => r.finalScore)) });
    setBehind(collected.behind);
    setDone(true);
    play('round');
  };

  const next = (): void => {
    if (!round || !picked || doubleTap() || !once(movedAt)) return;
    changedAt.current = performance.now();
    if (index >= round.length - 1) {
      finish();
      return;
    }
    setIndex(index + 1);
    shownAt.current = performance.now();
  };

  // Keys 1–4 pick an option. One listener for the screen's life, reading this render's state through a ref
  // (audit C-07, 13 Dec 2026: it was added again on every render).
  const onKeyRef = useRef<(event: KeyboardEvent) => void>(() => undefined);
  onKeyRef.current = (event: KeyboardEvent): void => {
    if (!question || picked || done || event.altKey || event.ctrlKey || event.metaKey) return;
    const at = KEYS.indexOf(event.key);
    if (at >= 0 && question.options[at]) pick(question.options[at]);
  };
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => onKeyRef.current(event);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** The most marks: ten a question, so 100 in World, 80 in China, and fewer in a region with fewer places. */
  const total = round ? round.length * MARK_MAX : 0;
  /** What came of the question on screen, under the place's name. */
  const outcome = (): string => {
    if (picked === target?.id) return timed ? `in ${seconds(times[index] ?? 0)}` : '';
    // With no clock, only a question left unanswered (Save and leave) comes to this.
    if (picked === TIMED_OUT && !timed) return 'You left: it counts as a miss.';
    if (picked === TIMED_OUT) return away === `${rounds.current}-${index}` ? 'You were away: time’s up.' : 'Time’s up.';
    const said = byId.get(picked ?? '');
    return said ? `You said ${name(said)}.` : '';
  };

  return (
    <main className={round && done ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar
          scope={scope}
          title={levels ? <>Quick Pick <span className="round-scope">· {CHOICE_LEVEL_LABEL[level]}</span></> : 'Quick Pick'}
          help={done ? undefined : <HelpButton how={howNameIt(scope, playRegion, round?.length)} help="nameit" skip="choice" />}
          leave={
            done
              ? undefined
              : {
                  onQuit: () => {
                    writeSavedChoice(null);
                    onNavigate({ name: 'home', scope });
                  },
                  note: `${LEAVE_NOTE} If you save and leave, the question you’re on counts as ${timed ? 'time’s up' : 'a miss'}.`,
                }
          }
        >
          <span>{done ? 'Done' : `${index + 1}/${round.length}`}</span>
          <span className="round-score marks" data-one={score === 1 || undefined} aria-label={`${score} out of ${total} so far`}>
            {score}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Quick Pick · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      {waiting ? (
        <GameIntro
          how={howNameIt(scope, playRegion, round?.length)}
          skip="choice"
          setup={levels && registry ? <ChoiceSetup units={registry.units} level={level} onChange={changeLevel} /> : undefined}
          onPlay={playFromIntro}
          onLeave={() => onNavigate({ name: 'home', scope })}
        />
      ) : null}

      <section className="card quiz-card spot">
        {failed ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          <p aria-live="polite">Loading…</p>
        ) : done ? (
          <>
            <p className="eyebrow">
              Quick Pick complete · {levels ? `${CHOICE_LEVEL_LABEL[level]} · ` : playRegion === ALL_REGIONS ? '' : `${regionLabel(playRegion, scope)} · `}
              {scope === 'world' ? 'World' : 'China'}
            </p>
            <SummaryHead headingRef={headingRef} marks={score} most={total} end={`${round.filter((q, i) => picks[i] === q.unitId).length} of ${round.length} correct`} />
            <SummaryMedals medals={round.map((_q, i) => scoreBand(pointsAt(i)))}>
              <GameScoringHelp lines={nameItScoring(timed)} />
            </SummaryMedals>
            <BestLine best={best} difficulty={levels} />
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            {behind > 0 ? (
              // XP comes once the balance passes its best: more than `behind` correct picks in a row (Gate 3, R4-4).
              <div className="meta xp-catch-up">
                {formatNumber(Math.floor(behind) + 1)} correct {Math.floor(behind) + 1 === 1 ? 'pick' : 'picks'} in a row to earn XP again.{' '}
                <SheetButton label="Why?" title="How Quick Pick XP works" help="nameit-xp">
                  <p>
                    Quick Pick XP is for correct picks beyond what guessing would get, counted over all your rounds: each wrong pick takes
                    back half a correct one{xp && xp.gained > 0 ? ' (the XP on the summary is from earlier correct picks)' : ''}. From here,{' '}
                    {formatNumber(Math.floor(behind) + 1)} correct {Math.floor(behind) + 1 === 1 ? 'pick' : 'picks'} in a row will start
                    earning XP again.
                  </p>
                </SheetButton>
              </div>
            ) : null}
            <AnswerRows
              scope={scope}
              game="nameit"
              rows={round.map((q, i) => {
                const answer = byId.get(q.unitId);
                const guess = byId.get(picks[i] ?? '');
                const place = answer ? name(answer) : q.unitId;
                const right = picks[i] === q.unitId;
                const took = seconds(times[i] ?? 0);
                return {
                  key: q.unitId,
                  lead: place,
                  rest: right ? (timed ? took : '') : guess ? `not ${name(guess)}` : timed ? 'time ran out' : 'no answer',
                  score: pointsAt(i),
                  headline: right ? (timed ? `Correct in ${took}.` : 'Correct.') : guess ? 'Wrong.' : timed ? 'Time ran out.' : 'No answer.',
                  facts: [...(!right && guess ? [['You said', name(guess)] as [string, string]] : []), ['Answer', place]],
                  place: answer ? { id: answer.id, name: place } : undefined,
                  asking: 'location' as const,
                };
              })}
            />
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => doubleTap() || start()}>
                Play again
              </button>
              {levels ? (
                // Back to the window, whether or not its box says to skip it: the way to another difficulty, as in Pinpoint.
                <button type="button" className="button secondary" onClick={() => doubleTap() || start('held')}>
                  Change difficulty
                </button>
              ) : null}
              {(() => {
                const id = placeToStudy(round, (q) => q.unitId, (_q, i) => pointsAt(i));
                const unit = id ? byId.get(id) : undefined;
                return unit ? (
                  <button type="button" className="button secondary" onClick={() => doubleTap() || onNavigate({ name: 'learn', scope, place: unit.id })}>
                    Study {name(unit)}
                  </button>
                ) : null;
              })()}
            </div>
          </>
        ) : question && target ? (
          <>
            <div className="spot-head">
              <h2>Which {scope === 'world' ? 'place' : 'division'} is filled in?</h2>
              {/* No clock at the whole World's Easy: no seconds beside the question, and no bar along the map's top. */}
              {timed ? (
                <SpotTimer
                  key={`${rounds.current}-${index}`}
                  startedAt={shownAt.current}
                  seconds={SPOT_SECONDS}
                  stoppedAfter={picked ? (times[index] ?? SPOT_SECONDS * 1000) : null}
                  onExpire={expire}
                />
              ) : null}
            </div>
            {/* The names lie over the map's foot in a window; the answer and Next take their place in it, at the same
                size (WM, 23 Dec 2026). So nothing moves, and the place asked about is never covered. */}
            <div className="spot-stage">
              <SpotMap scope={scope} target={target} units={registry.units} context={context} covered={covered} question={`${rounds.current}-${index}`} />
              {countIn || waiting ? (
                <p className="spot-ready" role="status">
                  {countIn ? 'Ready' : ''}
                </p>
              ) : null}
              <div className="spot-window" ref={windowRef}>
                {picked ? (
                  <div className="spot-answer">
                    <div className="spot-said">
                      <ScoreChip score={pointsAt(index)} />
                      <p>
                        <strong>
                          {name(target)}
                          {target.nameLocal ? (
                            <span lang="zh-Hans" className="cjk">
                              {' '}
                              {shortChineseName(target.nameLocal)}
                            </span>
                          ) : null}
                        </strong>
                        <span>{outcome()}</span>
                      </p>
                      {picked === target.id ? (
                        <span className="spot-tick" aria-hidden="true">
                          ✓
                        </span>
                      ) : null}
                    </div>
                    <button type="button" className="button primary" ref={nextRef} {...onPress(next)}>
                      {index >= round.length - 1 ? 'See results' : 'Next question →'}
                    </button>
                  </div>
                ) : (
                  <FourNames
                    label="Four names: pick one"
                    options={question.options.flatMap((id) => {
                      const unit = byId.get(id);
                      if (!unit) return [];
                      // 中国: the name in Chinese alone, the characters that stood under the English one (WM, 26 Dec 2026).
                      return [scope === 'china' && unit.nameLocal ? { id, chinese: shortChineseName(unit.nameLocal) } : { id, name: name(unit) }];
                    })}
                    firstRef={firstRef}
                    waiting={countIn || waiting}
                    onPick={pick}
                  />
                )}
              </div>
            </div>
            {/* Always mounted, so the result is announced when it appears. */}
            <p className="sr-only" role="status">
              {picked
                ? picked === target.id
                  ? `Correct: ${name(target)}, ${markOf(pointsAt(index))} out of ${MARK_MAX}.`
                  : picked === TIMED_OUT
                    ? `${outcome()} It was ${name(target)}.`
                    : `Not this one: it was ${name(target)}.`
                : ''}
            </p>
          </>
        ) : null}
      </section>
    </main>
  );
};
