import { FormEvent, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useInRound } from './ui/AppShell';
import { PinMethod } from './surfaces/types';
import { describePosition } from './surfaces/describe';
import { mulberry32 } from './lib/random';
import {
  evaluateChineseNameChoiceQuestion,
  evaluateLocationQuestion,
  evaluateOutlineTextQuestion,
  evaluateTextQuestion,
  questionOrderForScope,
} from './engine/questions';
import { buildRoundQuestions, RoundQuestion, shuffled } from './engine/picker';
import { buildDailyQuestions, dailyNumber, utcDay } from './engine/daily';
import { dailyLabel, shareText } from './engine/share';
import { buildPinpointRound, pinpointBestKey, Tier, TIER_LABEL, playableRegion } from './engine/pinpoint';
import { buildReviewQuestions, unitSrsWeight } from './engine/srs';
import { STRONG_SCORE } from './engine/scoring';
import {
  DailyRecord,
  loadCards,
  loadBest,
  loadDaily,
  loadDailyProgress,
  saveDailyProgress,
  STORE_KEY,
  loadDayStreak,
  saveSettings,
  type StartGame,
} from './store/progress';
import { shortEnglishName } from './lib/strings';
import { GeoScope, GeoUnitRecord, ProgressState, QuestionResult, QuizDimension } from './types';
import { mergeForward, readSavedRound, SavedRound, writeSavedRound } from './store/round';
import { newRunId, publishRun, readSharedRun, runGone } from './store/sharedRun';
import { Route, routeHash } from './app/router';
import { PickerOption } from './ui/NamePicker';
import { play, playScore } from './ui/sound';
import { initialRoundState, roundReducer } from './app/roundReducer';
import { initialSavedRound, planDailyStart, savedRoundHere } from './app/roundSync';
import { howClassic, howPinpoint, howReview } from './app/howToPlay';
import { dailyInScope, markDailyPlaying } from './app/dailyLink';
import { PinpointSetup } from './app/PinpointIntro';
import { ReviewIntro } from './app/ReviewIntro';
import { QuestionRefs, QuestionView } from './app/QuestionView';
import { RoundSummaryView, XpResult } from './app/RoundSummaryView';
import { ProgressPanel } from './app/ProgressPanel';
import { RoundHeader } from './app/RoundHeader';
import { LoadingScreen } from './app/LoadingScreen';
import { scoreRound } from './app/scoreRound';
import { useRegistries } from './app/useRegistries';
import { useDailyClock } from './app/useDaily';
import type { SurfaceProps } from './surfaces/types';
import { isPublicDay, type DailyAnswer } from './api/contract';
import { rawAnswer, startDaily } from './beta/daily';
import { dailyRoundId } from './beta/records';
import { useRoundRecord } from './beta/roundRecord';
import { activeBeta } from './beta/state';
import { DailyRules } from './app/DailyRules';
import { PostScore } from './app/PostScore';
import { LEAVE_NOTE } from './ui/LeaveRound';
import { GameIntro, HelpButton, skipsStart } from './ui/StartScreen';
import {
  parseGuess,
  averageScore,
  loadAllProgress,
  otherScope,
  resumable,
  runEndedMessage,
  scrollBehavior,
} from './app/roundHelpers';

export type ClassicProps = {
  scope: GeoScope;
  /** 'daily': the day's shared five questions, one attempt. 'pinpoint': five map questions. Default 'classic'. */
  mode?: 'classic' | 'daily' | 'pinpoint' | 'review';
  /** Pinpoint difficulty and region (region id from regionOptions, or 'all'). */
  tier?: Tier;
  region?: string;
  /** UTC day for a Daily. */
  day?: string;
  /** Set when the player pressed Play / Resume on Home: start without a second tap on this screen. */
  autoStart?: 'new' | 'resume';
  onNavigate: (route: Route) => void;
};

const App = ({ scope, mode = 'classic', day, tier, region, autoStart, onNavigate }: ClassicProps) => {
  const isPinpoint = mode === 'pinpoint';
  const isReview = mode === 'review';
  const pinTier: Tier = tier ?? 'easy';
  const pinRegion = region ?? 'all';
  const setupKey = `${pinTier}:${pinRegion}`;
  const bestKey = pinpointBestKey(scope, pinTier, pinRegion);
  const [pinBest, setPinBest] = useState<{ best: number | null; isNew: boolean }>(() => ({
    best: isPinpoint ? loadBest(bestKey) : null,
    isNew: false,
  }));
  const isDaily = mode === 'daily';
  const dailyDay = day ?? utcDay();
  const dailyNo = dailyNumber(dailyDay);
  const [dailyRecord, setDailyRecord] = useState<DailyRecord | null>(() => (isDaily ? loadDaily(scope, dailyDay) : null));
  const [dayStreak, setDayStreak] = useState(() => loadDayStreak());
  const [shareStatus, setShareStatus] = useState('');
  // The UTC day when this screen opened, and a tick at 00:00 UTC / focus so the Daily intro stays current.
  const [mountedDay] = useState(() => utcDay());
  useDailyClock(isDaily);
  const [xpResult, setXpResult] = useState<XpResult | null>(null);
  /** Places stamped in the Passport by the round just finished. */
  const [newStamps, setNewStamps] = useState<string[]>([]);
  /** UTC day the current round began (set on its first save; restored on resume). */
  const roundStartDay = useRef<string | null>(null);
  /** Classic, Pinpoint and Review: this round's id, shared with other tabs (Gate 2, R12-3). */
  const roundRunId = useRef<string | null>(null);
  /** Beta, the Daily: each answer as given, and when the question on screen appeared (kept across a reload). */
  const dailyAnswers = useRef<Array<DailyAnswer | null>>([]);
  const questionShownAt = useRef<{ index: number; at: number } | null>(null);
  // Open on the scope of an interrupted round (if any) so the Resume button is right there.
  // The route owns the scope; switching scope navigates (and remounts this screen).
  const selectedScope = scope;
  const [progressByScope, setProgressByScope] = useState<Record<GeoScope, ProgressState>>(loadAllProgress);
  const [confirmReset, setConfirmReset] = useState(false);
  const [savedRound, setSavedRound] = useState<SavedRound | null>(() =>
    // A started Daily lives in localStorage (all tabs); other rounds in this tab's sessionStorage.
    isDaily
      ? initialSavedRound(true, { dailyFinished: Boolean(loadDaily(scope, dailyDay)), dailyProgress: loadDailyProgress(scope, dailyDay), tabRound: null })
      : initialSavedRound(false, { dailyFinished: false, dailyProgress: null, tabRound: resumable(readSavedRound()) }),
  );
  /** Why the round on screen was ended by another tab (or by storage), shown on the intro (Gate 2, R13-1/4). */
  const [tabNotice, setTabNotice] = useState('');
  /** The saved round belongs to this screen: same scope, same mode, and for a Daily the same day. */
  const savedHere = savedRoundHere(savedRound, { scope, mode, dailyDay, setupKey });

  const [seed] = useState<number>(() => Date.now() % 2_147_483_647);
  const [roundCount, setRoundCount] = useState(0);
  const [lastRoundUnitIds, setLastRoundUnitIds] = useState<Record<GeoScope, string[]>>({ world: [], china: [] });

  const [roundState, dispatch] = useReducer(roundReducer, initialRoundState);
  const {
    phase,
    isRetry: isRetryRound,
    questions: roundQuestions,
    index: questionIndex,
    results,
    summary,
    textGuess,
    choiceGuessId,
    locationGuess,
    hintUsed,
    submitted: submittedResult,
    inputError,
  } = roundState;
  // How the map takes a pin right now (the globe's crosshair, or a tap), for the "pin first" message.
  const [pinMethod, setPinMethod] = useState<PinMethod>('tap');
  // Set by a tap on the map: the pin is sent as soon as it is in state.
  const submitOnPin = useRef(false);
  useEffect(() => {
    if (!submitOnPin.current || !locationGuess) return;
    submitOnPin.current = false;
    formRef.current?.requestSubmit();
  }, [locationGuess]);
  // On a short phone the message can land under the sticky answer dock: bring it into view (its scroll
  // margin clears the dock). 'nearest' leaves the page alone when it's already in view.
  useEffect(() => {
    if (inputError) document.getElementById('answer-error')?.scrollIntoView({ block: 'nearest' });
  }, [inputError]);

  const answerInputRef = useRef<HTMLInputElement | null>(null);
  const pickerButtonRef = useRef<HTMLButtonElement | null>(null);
  // Time of the last submit: a double click / double tap / held Enter must not skip the feedback.
  const submittedAtRef = useRef(0);
  // Time the current question appeared: the second tap of a fast double tap on "Next"
  // must not land on whatever control now sits under the finger.
  const questionShownAtRef = useRef(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const nextButtonRef = useRef<HTMLButtonElement | null>(null);
  const quizCardRef = useRef<HTMLElement | null>(null);
  const summaryHeadingRef = useRef<HTMLHeadingElement | null>(null);

  const { registries, loadError, ensureRegistry } = useRegistries(selectedScope);

  const activeRegistry = registries[selectedScope] ?? null;
  // Pinpoint: a region that can't be played at this level (an old link, or a change of level) goes to the one the
  // intro shows, by its own address, so Play always has a round (audit C-09, 13 Dec 2026).
  useEffect(() => {
    if (!isPinpoint || !activeRegistry) return;
    const playable = playableRegion(selectedScope, activeRegistry.units, pinTier, pinRegion);
    if (playable !== pinRegion) {
      window.location.replace(routeHash({ name: 'pinpoint', scope: selectedScope, tier: pinTier, region: playable, ...(autoStart ? { start: autoStart } : {}) }));
    }
  }, [isPinpoint, activeRegistry, selectedScope, pinTier, pinRegion, autoStart]);
  const progress = progressByScope[selectedScope];
  const inRound = phase === 'quiz';
  // The window that says how to play is over a round drawn behind it (WM, 13 Dec 2026). Until Play, the round
  // hasn't begun: it isn't kept or recorded. (The screen is the round's all the same: one bar at the top, its own.)
  const [intro, setIntro] = useState(false);
  /** The first start has been tried: an intro phase after that is a round that couldn't begin or was ended. */
  const [settled, setSettled] = useState(false);
  useInRound(inRound);
  // Beta: this round, from its start to each answer. Not "practise my misses", which repeats a round just played.
  const recordId = isDaily ? dailyRoundId(scope, dailyDay) : roundRunId.current;
  useRoundRecord(
    inRound && !intro && !isRetryRound && recordId
      ? { roundId: recordId, mode, scope, questions: roundQuestions.length, answered: questionIndex + (submittedResult ? 1 : 0) }
      : null,
  );

  const questionOrder = useMemo<QuizDimension[]>(
    () => questionOrderForScope(selectedScope, activeRegistry?.units ?? []),
    [activeRegistry, selectedScope],
  );

  const resetToIntro = (): void => {
    dispatch({ type: 'reset' });
    writeSavedRound(null);
    roundStartDay.current = null;
  };

  const switchScope = (next: GeoScope): void => {
    if (next === selectedScope) {
      return;
    }
    onNavigate(
      isDaily
        ? dailyInScope(next, dailyDay)
        : isPinpoint
          ? { name: 'pinpoint', scope: next, tier: pinTier, region: 'all' }
          : isReview
            ? { name: 'review', scope: next }
            : { name: 'classic', scope: next },
    );
  };

  const beginRound = (questions: RoundQuestion[], retry = false): void => {
    roundRunId.current = retry ? null : newRunId();
    dailyAnswers.current = [];
    questionShownAt.current = null;
    setTabNotice('');
    dispatch({ type: 'begin', questions, retry });
  };

  const startRound = (): void => {
    if (!activeRegistry || activeRegistry.units.length === 0) {
      return;
    }

    if (isDaily) {
      // One attempt: a finished Daily only ever shows its result, and a started one only resumes. Opened as
      // today's Daily after the UTC day moved on: the new one, not a puzzle that no longer counts (Gate 1, N14).
      const finished = Boolean(dailyRecord || loadDaily(selectedScope, dailyDay));
      const plan = planDailyStart({
        finished,
        started: finished ? null : loadDailyProgress(selectedScope, dailyDay),
        day: dailyDay,
        mountedDay,
        today: utcDay(),
      });
      if (plan.kind === 'resume') resumeSavedRound(plan.round);
      else if (plan.kind === 'rollover') onNavigate({ name: 'daily', scope: selectedScope, day: plan.day, start: 'new' });
      else if (plan.kind === 'new') beginRound(buildDailyQuestions(selectedScope, activeRegistry.units, dailyDay));
      return;
    }

    if (isReview) {
      const questions = buildReviewQuestions(selectedScope, activeRegistry.units, loadCards(), new Date(), seed + roundCount * 7919 + 41);
      if (questions.length > 0) beginRound(questions);
      return;
    }

    // Spaced repetition: places with due cards come back more often, well-known ones rest.
    const cards = loadCards();
    const repetition = (unitId: string) => unitSrsWeight(cards, selectedScope, unitId);

    if (isPinpoint) {
      const questions = buildPinpointRound(
        selectedScope,
        activeRegistry.units,
        pinTier,
        pinRegion,
        seed + roundCount * 7919 + 29,
        new Set(lastRoundUnitIds[selectedScope]),
        progress.units,
        repetition,
      );
      if (questions.length > 0) beginRound(questions);
      return;
    }

    beginRound(
      buildRoundQuestions(
        selectedScope,
        activeRegistry.units,
        questionOrder,
        seed + roundCount * 7919 + 17,
        new Set(lastRoundUnitIds[selectedScope]),
        progress.units,
        repetition,
      ),
    );
  };

  const retryMisses = (): void => {
    if (!summary) {
      return;
    }
    // Practice pass: reshuffled order and options; it isn't recorded in stats (the answers were just shown).
    const rng = mulberry32(seed + roundCount * 104729 + 3);
    const misses = summary.questions
      .filter((_, index) => (summary.results[index]?.finalScore ?? 0) < STRONG_SCORE)
      .map((question) => (question.choiceOptionIds ? { ...question, choiceOptionIds: shuffled(question.choiceOptionIds, rng) } : question));
    if (misses.length > 0) {
      beginRound(shuffled(misses, rng), true);
    }
  };

  /** A new round behind the window that says how to play: from the summary's "Change setup", or after a round that couldn't carry on. */
  const openRound = (): void => {
    setSavedRound(null);
    startRound();
    setIntro(isPinpoint || !skipsStart(mode as StartGame));
  };
  /** Play, in that window: the round begins. */
  const playFromIntro = (): void => {
    if (isPinpoint) saveSettings({ pinTier: { [selectedScope]: pinTier } }); // Play starts at this difficulty next time
    setIntro(false);
  };
  /** The window put away without Play: nothing was begun (and a round kept by another game is left alone). */
  const leaveIntro = (): void => {
    dispatch({ type: 'reset' });
    roundStartDay.current = null;
    onNavigate({ name: 'home', scope: selectedScope });
  };
  /** Quit round: back to Play. */
  const quitRound = (): void => {
    resetToIntro();
    onNavigate({ name: 'home', scope: selectedScope });
  };

  const currentQuestion = inRound ? roundQuestions[questionIndex] ?? null : null;
  const currentDimension = currentQuestion?.dimension ?? null;
  const activeUnit = currentQuestion?.unit ?? null;

  const choiceOptions = useMemo<GeoUnitRecord[]>(() => {
    if (!activeRegistry || !currentQuestion?.choiceOptionIds) {
      return [];
    }

    const byId = new Map(activeRegistry.units.map((unit) => [unit.id, unit]));
    return currentQuestion.choiceOptionIds
      .map((optionId) => byId.get(optionId))
      .filter((unit): unit is GeoUnitRecord => Boolean(unit));
  }, [activeRegistry, currentQuestion]);

  // Screen-reader-only description of where the pin is. Position only: naming the place under the pin
  // before submitting would let a player sweep the map until it names the target (Gate 1, F1).
  const pinDescription = useMemo(
    () =>
      locationGuess && !submittedResult && activeRegistry
        ? `Pin at ${describePosition(
            locationGuess,
            activeRegistry.units,
            activeRegistry.contextLand?.map((land) => land.geometry),
          )}. Press Enter to submit.`
        : undefined,
    [locationGuess, submittedResult, activeRegistry],
  );

  const contextGeometries = useMemo(
    () => activeRegistry?.contextLand?.map((land) => land.geometry),
    [activeRegistry],
  );

  const { isNumeric: isNumericQuestion, parsedRaw } = parseGuess(currentDimension, textGuess);

  // Keyboard flow: focus the answer on each new question, then "Next" once feedback shows,
  // so a desktop player can type → Enter → Enter. On phones, bring the question card into view.
  useEffect(() => {
    if (!inRound) {
      return;
    }

    if (submittedResult) {
      nextButtonRef.current?.focus({ preventScroll: true });
      // Feedback sits above Next; make sure both are visible (they can land below the fold).
      nextButtonRef.current?.scrollIntoView({ block: 'nearest', behavior: scrollBehavior() });
      return;
    }

    const card = quizCardRef.current;
    if (card && card.getBoundingClientRect().top < 0) {
      card.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
    }
    const field = answerInputRef.current ?? pickerButtonRef.current;
    if (field) {
      field.focus({ preventScroll: true });
    } else {
      // Map / multiple-choice: move focus off the stale button onto the question itself
      // (the option group, not an option, so Enter submits rather than re-picking option 1).
      // Skip the map on touch screens, where a focus ring only looks like an error state.
      const coarse = window.matchMedia?.('(pointer: coarse)').matches;
      const target = card?.querySelector<HTMLElement>(coarse ? '.dimension-picker' : '.world-map, .dimension-picker');
      target?.focus({ preventScroll: true });
    }
  }, [inRound, questionIndex, submittedResult, intro]); // and once the window before the round is put away

  // Stable between renders, so the globe plays its reveal once rather than restarting it on every render.
  const locationReveal = useMemo(
    () =>
      submittedResult && activeUnit
        ? { target: activeUnit, targetPoint: activeUnit.labelPoint, score: submittedResult.finalScore }
        : null,
    [submittedResult, activeUnit],
  );

  const isGhostTap = (): boolean => performance.now() - questionShownAtRef.current < 350;

  /**
   * Daily, several tabs: if the shared attempt is further along than this tab (another tab answered or
   * revealed a question), jump to it with the revealed answer shown, so no question is answered twice
   * and no answer seen in one tab can be used in another (Gate 1, F2). Returns true if it moved.
   */
  /** The shared copy of this round: the Daily's attempt, or (Classic, Pinpoint, Review) the run's. */
  const sharedRound = (): SavedRound | null =>
    isRetryRound ? null : isDaily ? loadDailyProgress(selectedScope, dailyDay) : roundRunId.current ? readSharedRun<SavedRound>(roundRunId.current) : null;

  const adoptSharedDaily = (): boolean => {
    if (isRetryRound) return false;
    if (!isDaily) {
      if (phase !== 'quiz' || !roundRunId.current) return false;
      // Scored in another tab, or pushed out of storage: this copy can't score it (Gate 2, R12-3).
      if (runGone(roundRunId.current) || sharedRound()?.finished) {
        setTabNotice(runEndedMessage(roundRunId.current));
        dispatch({ type: 'ended' });
        writeSavedRound(null);
        roundRunId.current = null;
        return true;
      }
    } else if (phase !== 'quiz') {
      // Intro or summary: refresh what this screen offers (Gate 1, N8).
      const done = loadDaily(selectedScope, dailyDay);
      if (done && !dailyRecord) setDailyRecord(done);
      setSavedRound(done ? null : loadDailyProgress(selectedScope, dailyDay));
      return false;
    }
    // Finished in another tab: show that result (rebuilt by the summary effect from the record).
    const finished = isDaily ? loadDaily(selectedScope, dailyDay) : null;
    if (finished) {
      setDailyRecord(finished);
      setDayStreak(loadDayStreak());
      dispatch({ type: 'ended' });
      writeSavedRound(null);
      return true;
    }
    const stored = sharedRound();
    if (!stored) return false;
    // A hint seen in another tab on this question applies here too (Gate 1, N6).
    if (stored.index === questionIndex && stored.hintUsed && !hintUsed && !submittedResult) dispatch({ type: 'hint' });
    // This tab scored without a hint that another tab took at the same moment: take the penalised result (N13).
    if (stored.index === questionIndex && submittedResult && !submittedResult.hintUsed && stored.submitted?.hintUsed) {
      dispatch({ type: 'adoptAnswer', result: stored.submitted });
      return true;
    }
    const ahead = stored.index > questionIndex || (stored.index === questionIndex && Boolean(stored.submitted) && !submittedResult);
    if (!ahead) return false;
    dispatch({
      type: 'adopt',
      index: Math.min(stored.index, roundQuestions.length - 1),
      results: stored.results.slice(0, stored.index),
      hintUsed: Boolean(stored.hintUsed || stored.submitted?.hintUsed),
      submitted: stored.submitted ?? null,
    });
    submittedAtRef.current = 0;
    questionShownAtRef.current = performance.now();
    return true;
  };
  const adoptRef = useRef(adoptSharedDaily);
  adoptRef.current = adoptSharedDaily;
  useEffect(() => {
    const onStorage = (event: StorageEvent): void => {
      if (event.key === STORE_KEY || event.key?.startsWith('geofusion-run:')) adoptRef.current();
    };
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') adoptRef.current();
    };
    window.addEventListener('storage', onStorage);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener('storage', onStorage);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, []);

  const submitAnswer = (event?: FormEvent): void => {
    event?.preventDefault();
    // Another tab already answered this question (or went further): show that instead.
    if (adoptSharedDaily()) return;
    // A hint seen in any tab costs here too (Gate 1, N6).
    const sharedDaily = sharedRound();
    const hint = hintUsed || Boolean(sharedDaily && sharedDaily.index === questionIndex && sharedDaily.hintUsed);
    if (!activeUnit || !currentDimension || submittedResult || !activeRegistry) {
      return;
    }

    const nativeEvent = event?.nativeEvent as SubmitEvent | undefined;
    if (nativeEvent?.submitter && isGhostTap()) {
      return;
    }

    let next: QuestionResult | null;
    let emptyMessage = 'Type an answer first.';

    if (currentDimension === 'outline') {
      next = evaluateOutlineTextQuestion(activeUnit, textGuess, hint, activeRegistry.units);
      emptyMessage = 'Choose a place first.';
    } else if (currentDimension === 'location') {
      next = evaluateLocationQuestion(activeUnit, locationGuess, hint, {
        scope: selectedScope,
        units: activeRegistry.units,
        contextLand: activeRegistry.contextLand,
      });
      emptyMessage = pinMethod === 'crosshair' ? 'Put the crosshair on the place, then press Drop pin.' : 'Tap the map to drop your pin first.';
    } else if (currentDimension === 'chineseName') {
      const selectedUnit = choiceOptions.find((option) => option.id === choiceGuessId) ?? null;
      next = evaluateChineseNameChoiceQuestion(activeUnit, selectedUnit, hint);
      emptyMessage = 'Pick one of the options first.';
    } else {
      next = evaluateTextQuestion(currentDimension, activeUnit, textGuess, hint, activeRegistry.units);
      if (isNumericQuestion && textGuess.trim()) {
        emptyMessage =
          parsedRaw !== null && parsedRaw <= 0
            ? 'Must be more than 0.'
            : 'Couldn’t read that number. Try formats like 45m, 1.2 million or 650000.';
      }
    }

    if (!next) {
      dispatch({ type: 'error', message: emptyMessage });
      return;
    }

    submittedAtRef.current = performance.now();
    // Beta: the Daily's answer as given, for Post my score (testers only; the first answer stands).
    if (isDaily && !isRetryRound && activeBeta() && !dailyAnswers.current[questionIndex]) {
      const shownAt = questionShownAt.current?.index === questionIndex ? questionShownAt.current.at : Date.now();
      dailyAnswers.current[questionIndex] = rawAnswer(
        currentDimension,
        { text: textGuess, number: parsedRaw, point: locationGuess, pickedId: choiceGuessId },
        hint,
        (Date.now() - shownAt) / 1000,
      );
    }
    dispatch({ type: 'answer', result: next });
    playScore(next.finalScore);
  };

  const proceededFrom = useRef<{ questions: RoundQuestion[] | null; index: number }>({ questions: null, index: -1 });
  const proceed = (): void => {
    if (!submittedResult || roundQuestions.length === 0) {
      return;
    }
    if (adoptSharedDaily()) return;

    if (performance.now() - submittedAtRef.current < 450) {
      return;
    }
    // Once per question: two presses in one moment (before React re-renders) would otherwise skip a question
    // or score the round twice (audit C-03, 13 Dec 2026). The questions array is new for every round.
    if (proceededFrom.current.questions === roundQuestions && proceededFrom.current.index === questionIndex) return;
    proceededFrom.current = { questions: roundQuestions, index: questionIndex };

    // Daily: the shared copy is the source of truth (first answer stands, every hint penalty applied).
    const shared = sharedRound();
    const mergedResults = [...results, submittedResult].map((result, i) =>
      shared ? (i < shared.results.length ? shared.results[i] : i === shared.index && shared.submitted ? shared.submitted : result) : result,
    );

    if (questionIndex < roundQuestions.length - 1) {
      questionShownAtRef.current = performance.now();
      dispatch({ type: 'next', results: mergedResults });
      return;
    }

    const roundAverage = averageScore(mergedResults);
    play('round');

    setNewStamps([]);
    // A Daily finished first in another tab stands; this attempt neither scores nor earns XP.
    const finishedElsewhere = isDaily && !isRetryRound ? loadDaily(selectedScope, dailyDay) : null;
    // The results shown: this tab's, or (finished elsewhere) the ones that counted.
    let shown = mergedResults;
    if (finishedElsewhere) {
      shown = finishedElsewhere.results ?? mergedResults;
      setDailyRecord(finishedElsewhere);
      setDayStreak(loadDayStreak());
      saveDailyProgress(selectedScope, dailyDay, null);
    } else if (!isRetryRound) {
      const scored = scoreRound(
        { scope: selectedScope, mode, dailyDay, dailyNo, pinTier, pinRegion, bestKey },
        roundQuestions,
        mergedResults,
        isDaily ? null : roundRunId.current,
        roundStartDay.current,
      );
      setProgressByScope((previous) => ({ ...previous, [selectedScope]: scored.progress }));
      setXpResult(scored.xp);
      setNewStamps(scored.stamps);
      if (scored.stamps.length) play('stamp', 0.65);
      setLastRoundUnitIds((previous) => ({ ...previous, [selectedScope]: roundQuestions.map((question) => question.unit.id) }));
      if (scored.pinBest) setPinBest(scored.pinBest);
      if (scored.dailyRecord) setDailyRecord(scored.dailyRecord);
      if (scored.streak !== null) setDayStreak(scored.streak);
    }

    dispatch({
      type: 'finish',
      results: shown,
      summary: {
        scope: selectedScope,
        questions: roundQuestions,
        results: shown,
        averageScore: roundAverage,
        isRetry: isRetryRound,
        isNewBest: !isRetryRound && progress.roundsPlayed > 0 && roundAverage > progress.bestRoundScore,
      },
    });
    writeSavedRound(null);
    roundStartDay.current = null;
    setRoundCount((value) => value + 1);
    window.requestAnimationFrame(() => {
      quizCardRef.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
      summaryHeadingRef.current?.focus({ preventScroll: true });
    });
  };

  // Beta: the Daily's clock on the server starts when question 1 appears (joined testers only, once).
  useEffect(() => {
    if (isDaily && phase === 'quiz' && !isRetryRound && questionIndex === 0) startDaily(selectedScope, dailyDay);
    // This tab is playing it: a refresh goes straight back to the question, not to Home's dialog.
    if (isDaily && phase === 'quiz' && !isRetryRound) markDailyPlaying(selectedScope, dailyDay);
  }, [isDaily, phase, isRetryRound, questionIndex, selectedScope, dailyDay]);

  useEffect(() => {
    if (phase !== 'quiz' || intro) {
      return;
    }
    // Beta: when this question appeared (a resumed one keeps its time).
    if (questionShownAt.current?.index !== questionIndex) questionShownAt.current = { index: questionIndex, at: Date.now() };
    const betaDaily = isDaily && !isRetryRound && activeBeta() !== null;
    const snapshot: SavedRound = {
      scope: selectedScope,
      mode,
      day: isDaily ? dailyDay : undefined,
      setup: isPinpoint ? setupKey : undefined,
      // First write wins in the shared copy, so this records the day the attempt began. Other rounds keep
      // the day they began too, so a Review started before midnight counts for that day (Gate 2, R2-1).
      startedDay: isDaily ? utcDay() : (roundStartDay.current ??= utcDay()),
      questions: roundQuestions.map((q) => ({ dimension: q.dimension, unitId: q.unit.id, choiceOptionIds: q.choiceOptionIds, askedAs: q.askedAs })),
      index: questionIndex,
      results,
      isRetry: isRetryRound,
      submitted: submittedResult,
      hintUsed,
      runId: isDaily ? undefined : roundRunId.current ?? undefined,
      ...(betaDaily ? { answers: [...dailyAnswers.current], shownAt: questionShownAt.current.at } : {}),
    };
    writeSavedRound(snapshot);
    // Classic, Pinpoint, Review: merged forward into the run's shared copy, like the Daily (R12-3).
    if (!isDaily && !isRetryRound && snapshot.runId) {
      const merged = mergeForward(readSharedRun<SavedRound>(snapshot.runId), snapshot);
      publishRun({ ...merged, runId: snapshot.runId, v: merged.index * 2 + (merged.submitted ? 1 : 0) });
    }
    // The Daily's attempt is also kept in localStorage, so no tab can start it afresh (practice excluded).
    if (isDaily && !isRetryRound) saveDailyProgress(selectedScope, dailyDay, snapshot);
  }, [phase, intro, selectedScope, mode, isDaily, dailyDay, isPinpoint, setupKey, roundQuestions, questionIndex, results, isRetryRound, submittedResult, hintUsed]);

  /** Resumes this screen's saved round, or `override` (a Daily another tab started since this loaded). */
  const resumeSavedRound = (override?: SavedRound | null): void => {
    let round = override ?? savedHere;
    if (!round || !activeRegistry) {
      return;
    }
    // Classic, Pinpoint, Review: resume from the run's newest shared state; a run scored in another tab
    // (or pushed out of storage) can't be resumed here (Gate 2, R12-3).
    if (round.runId && round.mode !== 'daily' && !round.isRetry) {
      const shared = readSharedRun<SavedRound>(round.runId);
      if (runGone(round.runId) || shared?.finished) {
        setTabNotice(runEndedMessage(round.runId));
        setSavedRound(null);
        writeSavedRound(null);
        return;
      }
      if (shared) round = { ...mergeForward(shared, round), runId: round.runId };
    }
    roundStartDay.current = round.startedDay ?? null;
    dailyAnswers.current = [...(round.answers ?? [])];
    questionShownAt.current = round.shownAt ? { index: round.index, at: round.shownAt } : null;
    const runId = round.runId ?? (round.mode === 'daily' || round.isRetry ? null : newRunId());
    const byId = new Map(activeRegistry.units.map((unit) => [unit.id, unit]));
    const questions = round.questions
      .map((q): RoundQuestion | null => {
        const unit = byId.get(q.unitId);
        return unit ? { dimension: q.dimension, unit, choiceOptionIds: q.choiceOptionIds, askedAs: q.askedAs } : null;
      })
      .filter((q): q is RoundQuestion => q !== null);
    setSavedRound(null);
    if (questions.length !== round.questions.length) {
      return;
    }
    roundRunId.current = runId;
    setTabNotice('');
    // Come back exactly as it was: an answered question stays answered, a used hint stays used.
    dispatch({
      type: 'resume',
      questions,
      retry: round.isRetry,
      index: round.index,
      results: round.results,
      hintUsed: Boolean(round.hintUsed || round.submitted?.hintUsed),
      submitted: round.submitted ?? null,
    });
    if (round.submitted) {
      submittedAtRef.current = 0;
    }
  };

  // A finished Daily (this visit or an earlier one) opens on its summary, rebuilt from the store.
  useEffect(() => {
    if (!isDaily || !dailyRecord || !activeRegistry || phase !== 'intro' || !dailyRecord.results) {
      return;
    }
    const byId = new Map(activeRegistry.units.map((unit) => [unit.id, unit]));
    const questions = dailyRecord.unitIds
      .map((id, index) => {
        const unit = byId.get(id);
        return unit ? { dimension: dailyRecord.dimensions[index], unit } : null;
      })
      .filter((q): q is RoundQuestion => q !== null);
    if (questions.length !== dailyRecord.results.length) {
      return;
    }
    dispatch({
      type: 'showSummary',
      questions,
      results: dailyRecord.results,
      summary: {
        scope: selectedScope,
        questions,
        results: dailyRecord.results,
        averageScore: averageScore(dailyRecord.results),
        isRetry: false,
        isNewBest: false,
      },
    });
  }, [isDaily, dailyRecord, activeRegistry, phase, selectedScope]);


  // Opened: a round left under way here carries on; otherwise one is drawn as soon as the data is ready, behind
  // the window that says how to play (unless its box says skip it, or a link asked to start straight away).
  // Pinpoint's window holds its setup, so it always shows. The Daily's is on Home: it starts only when asked.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (autoStarted.current || !activeRegistry || phase !== 'intro' || (isDaily && !autoStart)) {
      return;
    }
    autoStarted.current = true;
    setSettled(true);
    if (isDaily) {
      if (autoStart === 'resume' && savedHere) resumeSavedRound();
      else startRound();
    } else if (savedHere) {
      resumeSavedRound();
    } else {
      startRound();
      setIntro(!autoStart && (isPinpoint || !skipsStart(mode as StartGame)));
    }
    // Drop the start flag from the URL, so a refresh resumes rather than starting again.
    if (autoStart) {
      window.history.replaceState(
        null,
        '',
        isDaily
          ? `#/daily/${selectedScope}/${dailyDay}`
          : isPinpoint
            ? `#/pinpoint/${selectedScope}/${pinTier}/${pinRegion}`
            : isReview
              ? `#/review/${selectedScope}`
              : `#/classic/${selectedScope}`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart, activeRegistry, phase]);

  // Number keys pick multiple-choice options.
  useEffect(() => {
    if (currentDimension !== 'chineseName' || submittedResult) {
      return undefined;
    }

    const onKey = (event: KeyboardEvent): void => {
      const index = Number(event.key) - 1;
      if (Number.isInteger(index) && index >= 0 && index < choiceOptions.length) {
        dispatch({ type: 'choose', id: choiceOptions[index].id });
        return;
      }
      // Enter submits, unless a button has focus (then the button's own click wins).
      if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        formRef.current?.requestSubmit();
      }
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [currentDimension, submittedResult, choiceOptions]);

  const liveRoundResults = submittedResult ? [...results, submittedResult] : results;

  const dailyShareText = (): string =>
    dailyRecord
      ? shareText({
          scope: selectedScope,
          day: dailyDay,
          number: dailyNo,
          scores: dailyRecord.scores,
          max: dailyRecord.max,
          streak: dayStreak,
          url: `${window.location.origin}${window.location.pathname}#/daily/${selectedScope}/${dailyDay}`,
        })
      : '';

  const copyShare = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(dailyShareText());
      setShareStatus('Copied. Paste it anywhere: it gives nothing away.');
    } catch {
      setShareStatus('Couldn’t copy automatically: select the text above and copy it.');
    }
  };

  const nativeShare = async (): Promise<void> => {
    try {
      await navigator.share({ text: dailyShareText() });
      setShareStatus('');
    } catch {
      // Cancelled or unsupported: nothing to report.
    }
  };


  // Outline answers are picked from a list in a sheet (no keyboard over the round on an iPhone).
  const pickerOptions = useMemo<PickerOption[]>(
    () =>
      [...(activeRegistry?.units ?? [])]
        .map((u) => ({ label: u.name, keys: [shortEnglishName(u.name), ...(u.nameLocal ? [u.nameLocal] : []), ...u.aliases] }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [activeRegistry],
  );
  const questionRefs: QuestionRefs = { form: formRef, answerInput: answerInputRef, pickerButton: pickerButtonRef, nextButton: nextButtonRef };
  const onPin: SurfaceProps['onGuess'] = (point, via) => {
    if (!submittedResult && !isGhostTap()) {
      dispatch({ type: 'pin', point });
      // A tap or click on the place answers at once (WM, 7 Dec 2026); sent once the pin is in state.
      submitOnPin.current = via === 'pointer';
    }
  };

  if (!activeRegistry) {
    return (
      <LoadingScreen
        scope={selectedScope}
        failed={Boolean(loadError[selectedScope])}
        otherLoaded={Boolean(registries[otherScope(selectedScope)])}
        onRetry={() => ensureRegistry(selectedScope)}
        onSwitch={() => switchScope(otherScope(selectedScope))}
      />
    );
  }

  const modeTitle = isDaily ? `Daily ${dailyLabel(dailyNo, dailyDay)}` : isPinpoint ? `Pinpoint · ${TIER_LABEL[pinTier]}` : isReview ? 'Review' : 'Classic';
  return (
    <main className={phase === 'summary' ? 'app-shell in-round round-summary screen-fit' : phase !== 'intro' ? 'app-shell in-round' : 'app-shell mode-intro'}>
      {phase !== 'intro' ? (
        <RoundHeader
          scope={selectedScope}
          title={modeTitle}
          isRetry={isRetryRound}
          inRound={inRound}
          index={questionIndex}
          total={roundQuestions.length}
          liveRoundResults={liveRoundResults}
          leave={
            !inRound
              ? undefined
              : isDaily && !isRetryRound
                ? { onQuit: null, note: 'Your Daily is kept, and you can come back to finish it. Its clock keeps running while you’re away.' }
                : { onQuit: quitRound, note: LEAVE_NOTE }
          }
          help={
            !inRound ? undefined : isDaily ? (
              <HelpButton help="daily">
                <DailyRules scope={selectedScope} />
              </HelpButton>
            ) : isPinpoint ? (
              <HelpButton how={howPinpoint(selectedScope)} help="pinpoint" />
            ) : isReview ? (
              <HelpButton how={howReview()} help="review" skip="review" />
            ) : (
              <HelpButton how={howClassic(selectedScope, questionOrder.length)} help="classic" skip="classic" />
            )
          }
        />
      ) : (
        // The top bar names the screen (Phase 4); the heading stays for screen readers.
        <h1 className="sr-only">
          {modeTitle} · {selectedScope === 'world' ? 'World' : 'China'}
        </h1>
      )}
      {phase === 'intro' && tabNotice ? (
        <p className="notice" role="status">
          {tabNotice}
        </p>
      ) : null}
      {intro && activeRegistry && (inRound || isPinpoint) ? (
        <GameIntro
          how={isPinpoint ? howPinpoint(selectedScope) : isReview ? howReview() : howClassic(selectedScope, questionOrder.length)}
          skip={isPinpoint ? undefined : (mode as StartGame)}
          setup={
            isPinpoint ? (
              <PinpointSetup scope={selectedScope} units={activeRegistry.units} tier={pinTier} region={pinRegion} onNavigate={onNavigate} />
            ) : undefined
          }
          onPlay={playFromIntro}
          onLeave={leaveIntro}
        />
      ) : null}
      <section className="layout-grid">
        <article className="card quiz-card" ref={quizCardRef}>
          {/* The Daily has no intro screen (WM, 10 Dec 2026): links open Home with a dialog (dailyLink.ts). */}

          {phase === 'intro' && isReview ? (
            <ReviewIntro scope={selectedScope} saved={savedHere} onResume={resumeSavedRound} onStart={startRound} onNavigate={onNavigate} />
          ) : null}

          {/* A round that couldn't begin or carry on (ended in another tab, say): one button starts another. */}
          {phase === 'intro' && settled && !isDaily && !isReview ? (
            <div className="actions">
              <button type="button" className="button primary" onClick={openRound}>
                Play
              </button>
            </div>
          ) : null}

          {inRound && activeUnit && currentQuestion && currentDimension ? (
            <QuestionView
              game={mode}
              scope={selectedScope}
              units={activeRegistry.units}
              round={roundState}
              dispatch={dispatch}
              question={currentQuestion}
              liveRoundResults={liveRoundResults}
              choiceOptions={choiceOptions}
              pickerOptions={pickerOptions}
              contextGeometries={contextGeometries}
              locationReveal={locationReveal}
              pinDescription={pinDescription}
              refs={questionRefs}
              isGhostTap={isGhostTap}
              onPin={onPin}
              onPinMethod={setPinMethod}
              onSubmit={submitAnswer}
              onNext={proceed}
            />
          ) : null}

          {phase === 'summary' && summary ? (
            <RoundSummaryView
              mode={mode}
              modeTitle={modeTitle}
              scope={selectedScope}
              summary={summary}
              pinBest={pinBest}
              xpResult={xpResult}
              newStamps={newStamps}
              roundQuestions={roundQuestions}
              daily={
                isDaily && dailyRecord
                  ? {
                      shareText: dailyShareText(),
                      status: shareStatus,
                      onCopy: () => void copyShare(),
                      onShare: () => void nativeShare(),
                      shareFirst: !isPublicDay(dailyRecord.day),
                      post: <PostScore key={`${dailyRecord.scope}:${dailyRecord.day}`} record={dailyRecord} onNavigate={onNavigate} />,
                    }
                  : null
              }
              headingRef={summaryHeadingRef}
              onStart={startRound}
              onChangeSetup={openRound}
              onPractise={retryMisses}
              onNavigate={onNavigate}
            />
          ) : null}
        </article>

        {/* On the Daily, Pinpoint and Review intros the panel (Classic's question types) waits for the summary (Phase 4). */}
        {phase === 'intro' && mode !== 'classic' ? null : (
          <ProgressPanel
            scope={selectedScope}
            registry={activeRegistry}
            progress={progress}
            dimensions={questionOrder}
            inRound={inRound}
            confirmReset={confirmReset}
            setConfirmReset={setConfirmReset}
            setProgressByScope={setProgressByScope}
          />
        )}
      </section>
    </main>
  );
};

export default App;
