import { FormEvent, useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { useInRound } from './ui/AppShell';
import { PinMethod } from './surfaces/types';
import { chooseSurface, usesCoarsePointer } from './surfaces/capability';
import type { MapKind } from './surfaces/MapOptions';
import { describePosition } from './surfaces/describe';
import { mulberry32 } from './lib/random';
import {
  answerDetail,
  evaluateChineseNameChoiceQuestion,
  evaluateLocationQuestion,
  evaluateOutlineTextQuestion,
  evaluateTextQuestion,
  questionOrderForScope,
  skippedResult,
} from './engine/questions';
import { buildRoundQuestions, RoundQuestion } from './engine/picker';
import { buildDailyQuestions, dailyNumber, utcDay } from './engine/daily';
import { dailySeconds } from './engine/dailyResult';
import { marksBestKey } from './engine/scoring';
import { dailyLabel, shareText } from './engine/share';
import { buildPinpointRound, pinpointBestKey, Tier, TIER_LABEL, tierIn, playableRegion } from './engine/pinpoint';
import { buildReviewQuestions, cardKey, unitSrsWeight } from './engine/srs';
import {
  DailyRecord,
  hasNewerStore,
  loadCards,
  loadBest,
  loadDaily,
  loadDailyProgress,
  saveDailyProgress,
  loadDayStreak,
  loadResultsData,
  loadSettings,
  mapChoice,
  saveSettings,
  type StartGame,
} from './store/progress';
import { shortEnglishName } from './lib/strings';
import { GeoScope, GeoUnitRecord, ProgressState, QuestionResult, QuizDimension } from './types';
import { readSavedRound, SavedRound, writeSavedRound } from './store/round';
import { newRunId, publishRun, readSharedRun, runGone } from './store/sharedRun';
import { Route, routeBeforeDaily, routeHash } from './app/router';
import { useMeasure } from './ui/measure';
import { PickerOption } from './ui/NamePicker';
import { cityList } from './engine/capitals';
import { play, playScore } from './ui/sound';
import { initialRoundState, roundReducer } from './app/roundReducer';
import {
  adopted,
  emptyMeta,
  hintCounts,
  mergeWithShared,
  planAdoption,
  initialSavedRound,
  metaForBegin,
  planDailyStart,
  afterUnplayable,
  planResume,
  publishedRun,
  replaceUnanswered,
  type ResumeAction,
  roundSnapshot,
  RoundMeta,
  savedRoundHere,
  sharedRunIdOf,
  withDailyAnswer,
} from './app/roundSync';
import { howClassic, howPinpoint, howReview } from './app/howToPlay';
import { useBackAfterAway } from './app/useBackAfterAway';
import { redeal, type Redeal } from './engine/redeal';
import { dailyInScope, markDailyPlaying } from './app/dailyLink';
import { PinpointSetup, setupChanged, setupChanging } from './app/PinpointIntro';
import { ReviewIntro } from './app/ReviewIntro';
import { QuestionRefs, QuestionView } from './app/QuestionView';
import { RoundSummaryView, XpResult } from './app/RoundSummaryView';
import { ProgressPanel } from './app/ProgressPanel';
import { RoundHeader } from './app/RoundHeader';
import { LoadingScreen } from './app/LoadingScreen';
import { pinpointSetup, scoreRound } from './app/scoreRound';
import { afterScoring, planFinish, practiceMisses, summaryFromDailyRecord } from './app/roundEnd';
import { useRegistries } from './app/useRegistries';
import { useDailyClock } from './app/useDaily';
import { useOnSharedChange } from './app/useSharedRoundSync';
import type { SurfaceProps } from './surfaces/types';
import { isPublicDay } from './api/contract';
import { answerCount, holdAnswer, reviewCount } from './beta/answers';
import { NOTHING_GIVEN, rawAnswer, startDaily, type GivenAnswer } from './beta/daily';
import { sendDailies } from './beta/send';
import { dailyRoundId, recordNext, recordShare } from './beta/records';
import { useRoundRecord } from './beta/roundRecord';
import { noteProblem } from './beta/noticed';
import { activeBeta } from './beta/state';
import { DailyRules } from './app/DailyRules';
import { LeagueLine } from './app/LeagueLine';
import { PostScore } from './app/PostScore';
import { LEAVE_NOTE } from './ui/LeaveRound';
import { GameIntro, HelpButton, skipsStart } from './ui/StartScreen';
import {
  isPicked,
  parseGuess,
  loadAllProgress,
  otherScope,
  readSharedView,
  resumable,
  runEndedMessage,
  scrollBehavior,
} from './app/roundHelpers';

export type ClassicProps = {
  scope: GeoScope;
  /** 'daily': the day's shared five questions, one attempt. 'pinpoint': five map questions. Default 'classic'. */
  mode?: 'classic' | 'daily' | 'pinpoint' | 'review';
  /** Pinpoint's level and region (region id from regionOptions, or 'all'). */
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
  const pinTier: Tier = tierIn(scope, tier ?? 'easy');
  const pinRegion = region ?? 'all';
  const setupKey = `${pinTier}:${pinRegion}`;
  // Classic keeps a best too (WM, 13 Dec 2026): every summary shows the score to beat.
  // Bests are in marks and start afresh (WM, 22 Dec 2026): under new names, beside the old ones in points, which are
  // kept and never converted. The Daily has one of its own, where it was once compared with Free Practice's.
  const bestKey = marksBestKey(mode === 'pinpoint' ? pinpointBestKey(scope, pinTier, pinRegion) : mode === 'daily' ? `daily:${scope}` : `classic:${scope}`);
  const [pinBest, setPinBest] = useState<{ best: number | null; isNew: boolean }>(() => ({
    best: isPinpoint || mode === 'classic' || mode === 'daily' ? loadBest(bestKey) : null,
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
  /** The round's run id, start day, and (beta, the Daily) answers as given and when the question appeared. */
  const meta = useRef<RoundMeta>(emptyMeta);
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
  /** The question put in front of the player in place of one left unanswered, or skipped for it (engine/redeal.ts). */
  const [away, setAway] = useState<{ unitId: string; skipped: boolean } | null>(null);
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
    dropped,
    results,
    summary,
    choiceGuessId,
    locationGuess,
    hintUsed,
    submitted: submittedResult,
    inputError,
    // A picked name, or an estimate's figure from the dial, in the player's own unit.
    textGuess,
  } = roundState;
  // How the map takes a pin right now (the globe's crosshair, or a tap), for the "pin first" message.
  const [pinMethod, setPinMethod] = useState<PinMethod>('tap');
  // Which map Pinpoint's places are on, as the map itself reports it, for how to play (the globe can give way to the
  // flat map, and the player can choose that one).
  const [mapShown, setMapShown] = useState<{ scope: GeoScope; map: MapKind } | null>(null);
  const onMapKind = useCallback((map: MapKind) => setMapShown({ scope: selectedScope, map }), [selectedScope]);
  // Before it has (the window opens with the map still loading): the one this device and the player's choice give.
  const mapAtFirst = useMemo<MapKind>(() => (isPinpoint && chooseSurface(selectedScope, mapChoice('pinpoint')).kind === 'globe' ? 'globe' : 'flat'), [isPinpoint, selectedScope]);
  // On a short phone the message can land under the sticky answer dock: bring it into view (its scroll
  // margin clears the dock). 'nearest' leaves the page alone when it's already in view. An estimate's
  // message is in the dock itself, always in view: scrolling to it would push the question off.
  useEffect(() => {
    const message = inputError ? document.getElementById('answer-error') : null;
    if (message && !message.closest('.answer-dock')) message.scrollIntoView({ block: 'nearest' });
  }, [inputError]);

  const answerInputRef = useRef<HTMLDivElement | null>(null);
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
  const recordId = isDaily ? dailyRoundId(scope, dailyDay) : meta.current.runId;
  useRoundRecord(
    inRound && !intro && !isRetryRound && recordId
      ? {
          roundId: recordId, mode, scope, questions: roundQuestions.length, answered: questionIndex + (submittedResult ? 1 : 0),
          asking: roundQuestions[questionIndex]?.dimension,
          ...(isPinpoint ? { setup: pinpointSetup(pinTier, pinRegion) } : {}),
        }
      : null,
  );

  const questionOrder = useMemo<QuizDimension[]>(
    () => questionOrderForScope(selectedScope, activeRegistry?.units ?? []),
    [activeRegistry, selectedScope],
  );

  const resetToIntro = (): void => {
    dispatch({ type: 'reset' });
    writeSavedRound(null);
    meta.current = { ...meta.current, startDay: null };
  };

  const switchScope = (next: GeoScope): void => {
    if (next === selectedScope) {
      return;
    }
    onNavigate(
      isDaily
        ? dailyInScope(next, dailyDay)
        : isPinpoint
          ? { name: 'pinpoint', scope: next, tier: tierIn(next, pinTier), region: 'all' }
          : isReview
            ? { name: 'review', scope: next }
            : { name: 'classic', scope: next },
    );
  };

  const beginRound = (questions: RoundQuestion[], retry = false): void => {
    meta.current = metaForBegin(meta.current, retry, newRunId);
    setTabNotice('');
    setAway(null);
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
        newerStore: hasNewerStore(),
      });
      if (plan.kind === 'reload') window.location.reload();
      else if (plan.kind === 'resume') resumeSavedRound(plan.round);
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
    const misses = practiceMisses(summary, mulberry32(seed + roundCount * 104729 + 3));
    if (misses.length > 0) {
      recordNext('practised');
      beginRound(misses, true);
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
    meta.current = { ...meta.current, startDay: null };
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

  const measure = useMeasure();
  const { isNumeric: isNumericQuestion, typed, parsedRaw } = parseGuess(currentDimension, textGuess, measure);
  // How it's answered shapes the card (styles.css): an estimate is set on a dial in the dock; a place or a city is
  // picked in a window over the round; a pin goes on the map; a Chinese name is chosen from four. In each the picture
  // takes the room that's left, so the button at the foot is in one place whatever is asked.
  const answerKind = isNumericQuestion ? 'dialled' : isPicked(currentDimension) ? 'picked' : currentDimension === 'location' ? 'pinned' : 'chosen';

  // An answer's time runs from when its question can be answered (WM, 23 Dec 2026): an outline to name has to be
  // drawn first, and a pin needs its globe or map. Any other question can be answered as soon as it is read.
  const questionKey = `${questionIndex}:${dropped.length}:${activeUnit?.id ?? ''}:${currentDimension}`;
  const [readyFor, setReadyFor] = useState<string | null>(null);
  const onQuestionReady = useCallback(() => setReadyFor(questionKey), [questionKey]);
  const answerable = (currentDimension !== 'location' && currentDimension !== 'outline') || readyFor === questionKey;

  // A first Daily (WM, 23 Dec 2026): question 1 opens at once, the rule in a line over it, where a "How to play"
  // window stood before the Daily. Only until question 2: the rules stay behind "?".
  const [firstDaily] = useState(() => isDaily && !loadSettings().dailyHelp);
  useEffect(() => {
    if (firstDaily && phase === 'quiz' && !isRetryRound && questionIndex > 0) saveSettings({ dailyHelp: 'seen' });
  }, [firstDaily, phase, isRetryRound, questionIndex]);

  // Keyboard flow: focus the answer on each new question, then "Next" once feedback shows,
  // so a desktop player can type → Enter → Enter. On phones, bring the question card into view. A question
  // replaced at the same number (another tab dealt a new one: Gate 2, R12-3) is a new question too: its
  // field is a new element, and the old one took the focus with it.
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
    // Skip the dial and the map on touch screens, where a focus ring only looks like an error state.
    const coarse = window.matchMedia?.('(pointer: coarse)').matches;
    const field = pickerButtonRef.current ?? (coarse ? null : answerInputRef.current);
    if (field) {
      field.focus({ preventScroll: true });
    } else {
      // Map / multiple-choice: move focus off the stale button onto the question itself
      // (the option group, not an option, so Enter submits rather than re-picking option 1).
      const target = card?.querySelector<HTMLElement>(coarse ? '.dimension-picker' : '.world-map, .dimension-picker');
      target?.focus({ preventScroll: true });
    }
  }, [inRound, questionIndex, activeUnit?.id, currentDimension, submittedResult, intro]); // and once the window before the round is put away

  // Stable between renders, so the globe plays its reveal once rather than restarting it on every render.
  const locationReveal = useMemo(
    () =>
      submittedResult && activeUnit
        ? { target: activeUnit, targetPoint: activeUnit.labelPoint, score: submittedResult.rawScore }
        : null,
    [submittedResult, activeUnit],
  );

  const isGhostTap = (): boolean => performance.now() - questionShownAtRef.current < 350;

  /** What storage says about this round now: the Daily's record and attempt, or (Classic, Pinpoint, Review) the run's. */
  const sharedView = () => readSharedView(isDaily, selectedScope, dailyDay, meta.current.runId, isRetryRound);
  /** The shared copy of this round: the Daily's attempt, or (Classic, Pinpoint, Review) the run's. */
  const sharedRound = (): SavedRound | null => sharedView().shared;

  /**
   * Several tabs: take over what another tab did to this round (planAdoption, roundSync.ts). Returns true if it
   * did, so the submit or Next that asked stops there.
   */
  const adoptSharedDaily = (): boolean => {
    const plan = planAdoption({ isDaily, round: roundState, units: activeRegistry?.units ?? [], runId: meta.current.runId, hasDailyRecord: Boolean(dailyRecord), view: sharedView() });
    switch (plan.kind) {
      case 'refresh':
        // Intro or summary: refresh what this screen offers (Gate 1, N8).
        if (plan.dailyRecord) setDailyRecord(plan.dailyRecord);
        setSavedRound(plan.savedRound);
        break;
      case 'runEnded':
        // Scored in another tab, or pushed out of storage: this copy can't score it (Gate 2, R12-3).
        setTabNotice(runEndedMessage(meta.current.runId!));
        dispatch({ type: 'ended' });
        writeSavedRound(null);
        meta.current = { ...meta.current, runId: null };
        break;
      case 'finishedDaily':
        // Finished in another tab: show that result (rebuilt by the summary effect from the record).
        setDailyRecord(plan.record);
        setDayStreak(loadDayStreak());
        dispatch({ type: 'ended' });
        writeSavedRound(null);
        break;
      default:
        for (const action of plan.actions) dispatch(action);
        if (plan.kind === 'adopt' && plan.resetGuards) {
          submittedAtRef.current = 0;
          questionShownAtRef.current = performance.now();
        }
    }
    return adopted(plan);
  };
  useOnSharedChange(() => void adoptSharedDaily());

  /** The question on screen has its answer, or was skipped: just after it, a second tap doesn't press Next. */
  const noteAnswer = (given: GivenAnswer, hint: boolean, result: QuestionResult): void => {
    submittedAtRef.current = performance.now();
    if (!currentDimension || !activeUnit || isRetryRound || !activeBeta()) return;
    // When it could first be answered; none if it was skipped before that, and then its answer isn't timed.
    const timedFrom = meta.current.shownAt?.index === questionIndex ? meta.current.shownAt.at : null;
    const shownAt = timedFrom ?? Date.now();
    // Beta: the Daily's answer as given, for the player's leagues (testers only; the first answer stands).
    if (isDaily && !meta.current.dailyAnswers[questionIndex]) {
      meta.current = withDailyAnswer(meta.current, questionIndex, rawAnswer(currentDimension, given, hint, (Date.now() - shownAt) / 1000));
    }
    // Beta: what the answer adds to the totals for its place, held until the round is recorded (beta/answers.ts).
    // The totals are kept under no player: how close, how long, and which other place a wrong answer was about.
    if (!recordId) return;
    const skipped = given === NOTHING_GIVEN;
    const detail = skipped ? {} : answerDetail(currentDimension, activeUnit, given, activeRegistry?.units ?? []);
    const counted = answerCount(activeUnit.id, currentDimension, result.rawScore, {
      ms: timedFrom === null ? undefined : Date.now() - timedFrom,
      hint: result.hintUsed,
      skip: skipped,
      way: detail.way,
      picked: [detail.picked],
      ...(isPinpoint ? { level: pinTier } : {}),
    });
    holdAnswer(recordId, questionIndex, isReview ? reviewCount(counted, result, loadCards()[cardKey(selectedScope, activeUnit.id, currentDimension)]?.last_review) : counted);
  };

  const submitAnswer = (event?: FormEvent): void => {
    event?.preventDefault();
    // Another tab already answered this question (or went further): show that instead.
    if (adoptSharedDaily()) return;
    // A hint seen in any tab costs here too (Gate 1, N6).
    const hint = hintCounts(hintUsed, questionIndex, sharedRound());
    if (!activeUnit || !currentDimension || submittedResult || !activeRegistry) {
      return;
    }

    const nativeEvent = event?.nativeEvent as SubmitEvent | undefined;
    if (nativeEvent?.submitter && isGhostTap()) {
      return;
    }

    let next: QuestionResult | null;
    let emptyMessage = 'Slide the dial first.';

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
      next = evaluateTextQuestion(currentDimension, activeUnit, typed, hint, activeRegistry.units);
      if (currentDimension === 'capital') emptyMessage = 'Choose a city first.';
    }

    if (!next) {
      dispatch({ type: 'error', message: emptyMessage });
      return;
    }

    noteAnswer({ text: typed, number: parsedRaw, point: locationGuess, pickedId: choiceGuessId }, hint, next);
    dispatch({ type: 'answer', result: next });
    playScore(next.finalScore);
  };

  /** Skip: no points, and the right answer is shown (WM, 15 Dec 2026). Silent, like Silhouette's Give up. */
  const skipQuestion = (): void => {
    if (adoptSharedDaily()) return;
    // Skip can sit where Next was: the second tap of a double tap must not lose the next question.
    if (!activeUnit || !currentDimension || submittedResult || isGhostTap()) return;
    const hint = hintCounts(hintUsed, questionIndex, sharedRound());
    const skipped = skippedResult(currentDimension, activeUnit, hint);
    noteAnswer(NOTHING_GIVEN, hint, skipped);
    dispatch({ type: 'skip', result: skipped });
  };

  const proceededFrom = useRef<{ questions: RoundQuestion[] | null; index: number }>({ questions: null, index: -1 });
  const proceed = (): void => {
    if (!submittedResult || roundQuestions.length === 0) {
      return;
    }
    if (adoptSharedDaily()) return;
    if (tabNotice) setTabNotice(''); // a Daily started again (U2): the note has been read

    if (performance.now() - submittedAtRef.current < 450) {
      return;
    }
    // Once per question: two presses in one moment (before React re-renders) would otherwise skip a question
    // or score the round twice (audit C-03, 13 Dec 2026). The questions array is new for every round.
    if (proceededFrom.current.questions === roundQuestions && proceededFrom.current.index === questionIndex) return;
    proceededFrom.current = { questions: roundQuestions, index: questionIndex };

    // Daily: the shared copy is the source of truth (first answer stands, every hint penalty applied).
    const mergedResults = mergeWithShared(results, submittedResult, sharedRound());

    if (questionIndex < roundQuestions.length - 1) {
      questionShownAtRef.current = performance.now();
      dispatch({ type: 'next', results: mergedResults });
      return;
    }

    play('round');

    setNewStamps([]);
    // A Daily finished first in another tab stands; this attempt neither scores nor earns XP.
    const { outcome, finish } = planFinish({
      scope: selectedScope,
      isDaily,
      isRetry: isRetryRound,
      questions: roundQuestions,
      results: mergedResults,
      finishedElsewhere: isDaily && !isRetryRound ? loadDaily(selectedScope, dailyDay) : null,
      progress,
      runId: meta.current.runId,
      startDay: meta.current.startDay,
    });
    if (outcome.kind === 'elsewhere') {
      setDailyRecord(outcome.record);
      setDayStreak(loadDayStreak());
      saveDailyProgress(selectedScope, dailyDay, null);
    } else if (outcome.kind === 'score') {
      const scored = afterScoring(
        scoreRound({ scope: selectedScope, mode, dailyDay, dailyNo, pinTier, pinRegion, bestKey }, roundQuestions, mergedResults, outcome.runId, outcome.startDay),
        roundQuestions,
      );
      setProgressByScope((previous) => ({ ...previous, [selectedScope]: scored.progress }));
      setXpResult(scored.xp);
      setNewStamps(scored.stamps);
      if (scored.playStamp) play('stamp', 0.65);
      setLastRoundUnitIds((previous) => ({ ...previous, [selectedScope]: scored.lastUnitIds }));
      if (scored.pinBest) setPinBest(scored.pinBest);
      if (scored.dailyRecord) setDailyRecord(scored.dailyRecord);
      if (scored.streak !== null) setDayStreak(scored.streak);
    }

    dispatch(finish);
    writeSavedRound(null);
    meta.current = { ...meta.current, startDay: null };
    setRoundCount((value) => value + 1);
    window.requestAnimationFrame(() => {
      quizCardRef.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
      summaryHeadingRef.current?.focus({ preventScroll: true });
    });
  };

  // Beta: a league member's Daily goes to their leagues as the last answer is given (beta/send.ts).
  useEffect(() => {
    if (dailyRecord) void sendDailies();
  }, [dailyRecord]);

  // Beta: the server is told the Daily has begun when question 1 can be answered (joined testers only, once).
  useEffect(() => {
    if (isDaily && phase === 'quiz' && !isRetryRound && questionIndex === 0 && answerable) startDaily(selectedScope, dailyDay);
    // This tab is playing it: a refresh goes straight back to the question, not to Home's dialog.
    if (isDaily && phase === 'quiz' && !isRetryRound) markDailyPlaying(selectedScope, dailyDay);
  }, [isDaily, phase, isRetryRound, questionIndex, answerable, selectedScope, dailyDay]);

  useEffect(() => {
    if (phase !== 'quiz' || intro) {
      return;
    }
    // The round as it stands; the round's start day is set on its first save, and the time of the question on screen
    // on the first one once it can be answered.
    const saved = roundSnapshot({
      round: { questions: roundQuestions, index: questionIndex, results, isRetry: isRetryRound, submitted: submittedResult, hintUsed, dropped },
      mode,
      scope: selectedScope,
      dailyDay,
      setupKey,
      meta: meta.current,
      betaDaily: isDaily && !isRetryRound && activeBeta() !== null,
      ready: answerable,
      now: Date.now(),
      today: utcDay(),
    });
    meta.current = saved.meta;
    const { snapshot } = saved;
    writeSavedRound(snapshot);
    // Classic, Pinpoint, Review: merged forward into the run's shared copy, like the Daily (R12-3).
    if (!isDaily && !isRetryRound && snapshot.runId) {
      publishRun(publishedRun(readSharedRun<SavedRound>(snapshot.runId), { ...snapshot, runId: snapshot.runId }));
    }
    // The Daily's attempt is also kept in localStorage, so no tab can start it afresh (practice excluded).
    if (isDaily && !isRetryRound) saveDailyProgress(selectedScope, dailyDay, snapshot);
  }, [phase, intro, selectedScope, mode, isDaily, dailyDay, isPinpoint, setupKey, roundQuestions, questionIndex, dropped, results, isRetryRound, submittedResult, hintUsed, answerable]);

  /** What takes the place of a question left unanswered, as this game draws its questions. */
  const deal = (action: ResumeAction): Redeal => {
    const cards = loadCards();
    const common = {
      scope: selectedScope,
      units: activeRegistry?.units ?? [],
      questions: action.questions,
      index: action.index,
      dropped: action.dropped ?? [],
      seed: Date.now() % 2_147_483_647,
      history: progress.units,
      repetition: (unitId: string) => unitSrsWeight(cards, selectedScope, unitId),
    };
    if (isPinpoint) return redeal({ ...common, mode: 'pinpoint', tier: pinTier, region: pinRegion });
    if (isReview) return redeal({ ...common, mode: 'review', cards, now: new Date() });
    return redeal({ ...common, mode: 'classic' });
  };

  /**
   * Resumes this screen's saved round, or `override` (a Daily another tab started since this loaded, or the round
   * on screen once the player is back to it).
   */
  const resumeSavedRound = (override?: SavedRound | null): void => {
    const round = override ?? savedHere;
    if (!round || !activeRegistry) {
      return;
    }
    // Classic, Pinpoint, Review resume from the run's newest shared state; a run scored in another tab (or
    // pushed out of storage) can't be resumed here (Gate 2, R12-3).
    const sharedId = sharedRunIdOf(round);
    const plan = planResume({
      round,
      sharedRun: sharedId ? readSharedRun<SavedRound>(sharedId) : null,
      runGone: sharedId ? runGone(sharedId) : false,
      units: activeRegistry.units,
      meta: meta.current,
      newId: newRunId,
    });
    if (plan.kind === 'runEnded') {
      setTabNotice(runEndedMessage(plan.runId));
      setSavedRound(null);
      writeSavedRound(null);
      return;
    }
    meta.current = plan.meta;
    setSavedRound(null);
    if (plan.kind === 'unplayable') {
      // A place in it changed in a data update (U2): say so, and start the Daily again or drop the round.
      const next = afterUnplayable(round);
      noteProblem(next.kind === 'restartDaily' ? 'daily-restarted' : 'round-dropped');
      writeSavedRound(null);
      if (next.kind === 'restartDaily') {
        saveDailyProgress(selectedScope, dailyDay, null);
        beginRound(buildDailyQuestions(selectedScope, activeRegistry.units, dailyDay));
      }
      setTabNotice(next.notice);
      return;
    }
    setTabNotice('');
    // As it was: an answered question stays answered, a used hint stays used. A question left unanswered is
    // replaced, so leaving can't be used to look it up (WM, 20 Dec 2026); the Daily's is the same for everyone.
    const replaced = isDaily || !round.shown ? null : replaceUnanswered(plan.action, deal, (q, hint) => skippedResult(q.dimension, q.unit, hint));
    dispatch(replaced?.action ?? plan.action);
    setAway(replaced?.away ?? null);
    if (replaced) questionShownAtRef.current = performance.now();
    if (plan.submitted) {
      submittedAtRef.current = 0;
    }
  };

  // Back after the page was hidden a while: the same for the round on screen. Behind the window that says how to
  // play too (the question can be read there), but without a word about it, as the round hasn't begun.
  useBackAfterAway(() => {
    if (isDaily || !inRound || isRetryRound || submittedResult) return;
    const { startDay } = meta.current;
    const { snapshot } = roundSnapshot({
      round: { questions: roundQuestions, index: questionIndex, results, isRetry: false, submitted: null, hintUsed, dropped },
      mode,
      scope: selectedScope,
      dailyDay,
      setupKey,
      meta: meta.current,
      betaDaily: false,
      ready: answerable,
      now: Date.now(),
      today: utcDay(),
    });
    resumeSavedRound(snapshot);
    if (intro) {
      meta.current = { ...meta.current, startDay };
      setAway(null);
    }
  });

  // A finished Daily (this visit or an earlier one) opens on its summary, rebuilt from the store.
  useEffect(() => {
    if (!isDaily || !dailyRecord || !activeRegistry || phase !== 'intro') {
      return;
    }
    const shown = summaryFromDailyRecord(dailyRecord, activeRegistry.units, selectedScope);
    if (shown) dispatch(shown);
  }, [isDaily, dailyRecord, activeRegistry, phase, selectedScope]);


  // Opened: a round left under way here carries on; otherwise one is drawn as soon as the data is ready, behind
  // the window that says how to play (unless its box says skip it, or a link asked to start straight away).
  // Pinpoint's window stays up while its setup is being changed. The Daily's is on Home: it starts only when asked.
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
      const changing = isPinpoint && setupChanging();
      setIntro(!autoStart && (changing || !skipsStart(mode as StartGame)));
      // A region this level can't play is about to be replaced (above), by a screen that needs to know too.
      if (changing && playableRegion(selectedScope, activeRegistry.units, pinTier, pinRegion) === pinRegion) setupChanged();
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
          // The streak is the one the Daily was finished into: its text has it on the day it was finished (that is the
          // day after its own, for one begun before midnight and finished after), and none when an older result is
          // opened again, or for a past Daily played today: neither is what the streak is for.
          streak: utcDay(new Date(dailyRecord.completedAt)) === utcDay() && loadResultsData().streakDays.includes(dailyDay) ? dayStreak : 0,
          seconds: dailySeconds(dailyRecord),
          url: `${window.location.origin}${window.location.pathname}#/daily/${selectedScope}/${dailyDay}`,
        })
      : '';

  const copyShare = async (): Promise<void> => {
    recordShare();
    try {
      await navigator.clipboard.writeText(dailyShareText());
      setShareStatus('Copied. Paste it anywhere: it gives nothing away.');
    } catch {
      setShareStatus('Couldn’t copy it for you: select the text above and copy it.');
    }
  };

  const nativeShare = async (): Promise<void> => {
    recordShare();
    try {
      await navigator.share({ text: dailyShareText() });
      setShareStatus('');
    } catch {
      // Cancelled or unsupported: nothing to report.
    }
  };


  // What an outline's and a capital's answers are picked from (ui/NamePicker).
  const pickerOptions = useMemo<PickerOption[]>(
    () =>
      [...(activeRegistry?.units ?? [])]
        .map((u) => ({ label: u.name, keys: [shortEnglishName(u.name), ...(u.nameLocal ? [u.nameLocal] : []), ...u.aliases] }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [activeRegistry],
  );
  const cityOptions = useMemo<PickerOption[]>(() => cityList(activeRegistry?.units ?? []), [activeRegistry]);
  const questionRefs: QuestionRefs = { form: formRef, answerInput: answerInputRef, pickerButton: pickerButtonRef, nextButton: nextButtonRef };
  const onPin: SurfaceProps['onGuess'] = (point) => {
    if (!submittedResult && !isGhostTap()) dispatch({ type: 'pin', point });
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

  // Pinpoint's window counts the round drawn behind it (a small region has fewer than five places), and says where its
  // pins go and how one is dropped there: on the globe, under the crosshair on a touch screen and with a click of a
  // mouse; on the flat map, with a tap or a click. Until the map has said which it is, it is the one the device and
  // the player's choice give.
  const pinMap = mapShown?.scope === selectedScope ? mapShown.map : mapAtFirst;
  const touch = usesCoarsePointer();
  const pinpointHow = howPinpoint(selectedScope, pinRegion, roundQuestions.length || undefined, {
    map: pinMap,
    pin: pinMap === 'globe' && (touch || pinMethod === 'crosshair') ? 'crosshair' : touch ? 'tap' : 'click',
  });
  const modeTitle = isDaily ? `Daily ${dailyLabel(dailyNo, dailyDay)}` : isPinpoint ? `Pinpoint · ${TIER_LABEL[selectedScope][pinTier]}` : isReview ? 'Review' : 'Free Practice';
  return (
    <main className={phase === 'summary' ? 'app-shell in-round round-summary screen-fit' : phase !== 'intro' ? 'app-shell in-round' : 'app-shell mode-intro'}>
      {phase !== 'intro' ? (
        <RoundHeader
          scope={selectedScope}
          title={modeTitle}
          stacks={mode === 'classic'}
          isRetry={isRetryRound}
          inRound={inRound}
          index={questionIndex}
          total={roundQuestions.length}
          liveRoundResults={liveRoundResults}
          back={isDaily ? routeBeforeDaily(selectedScope) : undefined}
          leave={
            !inRound
              ? undefined
              : isDaily && !isRetryRound
                ? { onQuit: null, note: 'Your Daily is kept, and you can come back to finish it.' }
                : { onQuit: quitRound, note: LEAVE_NOTE }
          }
          help={
            !inRound ? undefined : isDaily ? (
              <HelpButton help="daily">
                <DailyRules scope={selectedScope} />
              </HelpButton>
            ) : isPinpoint ? (
              <HelpButton how={pinpointHow} help="pinpoint" skip="pinpoint" />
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
      {/* On the intro; and on a Daily started again (U2), until its first Next. */}
      {phase !== 'summary' && tabNotice ? (
        <p className="notice" role="status">
          {tabNotice}
        </p>
      ) : null}
      {intro && activeRegistry && (inRound || isPinpoint) ? (
        <GameIntro
          how={isPinpoint ? pinpointHow : isReview ? howReview() : howClassic(selectedScope, questionOrder.length)}
          skip={mode as StartGame}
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
        <article className={inRound && answerKind ? `card quiz-card ${answerKind}` : 'card quiz-card'} ref={quizCardRef}>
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
              note={
                away && away.unitId === activeUnit.id && (away.skipped || !submittedResult)
                  ? away.skipped
                    ? 'You were away, so this question counts as skipped.'
                    : 'You were away, so here’s a new question.'
                  : null
              }
              rule={
                firstDaily && !isRetryRound && questionIndex === 0 ? (
                  <>
                    The same five questions for everyone, every day. <strong>You get one go.</strong>
                  </>
                ) : undefined
              }
              onReady={onQuestionReady}
              noHint={isDaily && !isRetryRound}
              choiceOptions={choiceOptions}
              pickerOptions={pickerOptions}
              cityOptions={cityOptions}
              contextGeometries={contextGeometries}
              borderless={isPinpoint && pinTier === 'borderless'}
              locationReveal={locationReveal}
              pinDescription={pinDescription}
              refs={questionRefs}
              isGhostTap={isGhostTap}
              onPin={onPin}
              onPinMethod={setPinMethod}
              onMapKind={isPinpoint ? onMapKind : undefined}
              onSubmit={submitAnswer}
              onSkip={skipQuestion}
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
                      seconds: dailySeconds(dailyRecord),
                      post: isPublicDay(dailyRecord.day) ? (
                        <PostScore key={`${dailyRecord.scope}:${dailyRecord.day}`} record={dailyRecord} onNavigate={onNavigate} />
                      ) : (
                        <LeagueLine key={`${dailyRecord.scope}:${dailyRecord.day}`} record={dailyRecord} onNavigate={onNavigate} />
                      ),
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
