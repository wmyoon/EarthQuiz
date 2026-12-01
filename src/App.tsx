import { ChangeEvent, FormEvent, ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { OutlinePreview } from './components/OutlinePreview';
import { WorldMapPicker } from './components/WorldMapPicker';
import { chooseSurface, preloadGlobe } from './surfaces/capability';
import { LocationSurface } from './surfaces/LocationSurface';
import { describePosition } from './surfaces/describe';
import { mulberry32 } from './lib/random';
import {
  dimensionLabel,
  evaluateChineseNameChoiceQuestion,
  evaluateLocationQuestion,
  evaluateOutlineTextQuestion,
  evaluateTextQuestion,
  HINT_PENALTY_POINTS,
  questionHint,
  questionOrderForScope,
  questionPrompt,
} from './engine/questions';
import { buildRoundQuestions, RoundQuestion, shuffled } from './engine/picker';
import { buildDailyQuestions, dailyNumber, msUntilNextDaily, utcDay } from './engine/daily';
import { dailyLabel, shareText } from './engine/share';
import { buildPinpointRound, regionOptions, Tier, TIER_LABEL, TIER_RULE, TIERS } from './engine/pinpoint';
import { buildReviewQuestions, duePlaceCount, nextDue, REVIEW_SIZE, unitSrsWeight } from './engine/srs';
import { BAND_GLYPH, ROUND_MAX, ScoreBand, scoreBand, scopeDiagonalKm, STRONG_SCORE } from './engine/scoring';
import { loadRegistry } from './lib/registry';
import {
  applyRoundToProgress,
  DailyRecord,
  awardXp,
  loadCards,
  recordCards,
  recordReviewSession,
  loadBest,
  loadLevel,
  loadDaily,
  loadDailyProgress,
  saveDailyProgress,
  STORE_KEY,
  recordBest,
  loadDayStreak,
  recordDaily,
  loadSettings,
  clearProgress,
  exportFileName,
  exportProgress,
  importProgress,
  loadProgress,
  saveProgress,
} from './store/progress';
import { formatNumber, parseHumanNumber, shortChineseName, shortEnglishName } from './lib/strings';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord, Point, ProgressState, QuestionResult, QuizDimension } from './types';
import { mergeForward, readSavedRound, SavedRound, writeSavedRound } from './store/round';
import { newRunId, publishRun, readSharedRun, runGone } from './store/sharedRun';
import { Route } from './app/router';
import { LevelProgress } from './ui/LevelProgress';
import type { LevelInfo } from './engine/levels';

type RoundSummary = {
  scope: GeoScope;
  questions: RoundQuestion[];
  results: QuestionResult[];
  averageScore: number;
  isRetry: boolean;
  isNewBest: boolean;
};

type ChinaSortMetric = 'area' | 'population';
type ChinaPanel = 'none' | 'map' | 'capitals' | 'stats';
type QuizPhase = 'intro' | 'quiz' | 'summary';

type ChinaProvinceRow = {
  rank: number;
  id: string;
  name: string;
  nameLocal?: string;
  areaKm2: number;
  population: number;
};

type ChinaCapitalRow = {
  id: string;
  name: string;
  nameLocal?: string;
  capitalPrimary: string;
  capitalAliases: string[];
};

type TopActionButtonProps = {
  label: string;
  caption: string;
  icon: ReactNode;
  active: boolean;
  onClick: () => void;
  disabled?: boolean;
};


/** A saved Classic/Pinpoint/Review round that can still be resumed here (not scored or dropped elsewhere). */
const resumable = (round: SavedRound | null): SavedRound | null => {
  if (!round?.runId || round.mode === 'daily' || round.isRetry) return round;
  return runGone(round.runId) || readSharedRun<SavedRound>(round.runId)?.finished ? null : round;
};

const runEndedMessage = (runId: string): string =>
  runGone(runId)
    ? 'That round can’t be continued here: too many games have been played since, in this or another tab. Start a new one.'
    : 'That round was finished in another tab, and its score counted there.';

const TopActionButton = ({ label, caption, icon, active, onClick, disabled = false }: TopActionButtonProps) => (
  <button
    type="button"
    className={active ? 'icon-button active' : 'icon-button'}
    onClick={onClick}
    disabled={disabled}
    aria-pressed={active}
    title={label}
  >
    {icon}
    <span className="icon-button-label">{caption}</span>
  </button>
);

const MapPanelIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M8 5 3 7v12l5-2 8 2 5-2V5l-5 2-8-2zm0 0v12m8-10v12" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const CapitalsPanelIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M3 20h18M6 20v-6h12v6M5 14l7-5 7 5M12 9V4m-2 0h4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const StatsPanelIcon = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d="M4 5h16M4 11h16M4 17h16M4 5v14M10 5v14M16 5v14M20 5v14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const ROUND_LENGTH_LABEL: Record<GeoScope, string> = { world: 'country', china: 'province' };
const MIN_ATTEMPTS_FOR_STRONGEST = 3;

// CSS classes are the band names (great / good / close / miss); see the band tokens in tokens.css.
const bandClass = (score: number): ScoreBand => scoreBand(score);
const scoreChipClass = (score: number): string => `score-chip ${bandClass(score)}`;

const averageScore = (results: QuestionResult[]): number =>
  results.reduce((sum, item) => sum + item.finalScore, 0) / Math.max(1, results.length);

const ROLLOVER_FLAG = 'geofusion-daily-rolled-over';
const missCount = (results: QuestionResult[]): number => results.filter((item) => item.finalScore < STRONG_SCORE).length;
const formatScore = (value: number): string => formatNumber(Math.round(value));
const sumScores = (results: QuestionResult[]): number => results.reduce((sum, item) => sum + item.finalScore, 0);

const scopeLabel = (scope: GeoScope): string => (scope === 'world' ? 'World Countries' : 'China Provinces');

const otherScope = (scope: GeoScope): GeoScope => (scope === 'world' ? 'china' : 'world');

const scopeDescription = (scope: GeoScope): string =>
  scope === 'world'
    ? 'Five quick questions per round: spot the outline, place it on the map, name the capital, and estimate population and area.'
    : 'Six questions per round on China’s province-level divisions: outline, map, capital, population, area and Chinese name.';

const unitProgressKey = (scope: GeoScope, unitId: string): string => `${scope}:${unitId}`;

const answerFieldLabel = (dimension: QuizDimension, scope: GeoScope): string => {
  if (dimension === 'outline') {
    return scope === 'world' ? 'Country name' : 'Province name';
  }
  if (dimension === 'capital') {
    return 'Capital city';
  }
  if (dimension === 'population') {
    return 'Population';
  }
  return 'Area in km²';
};

const answerPlaceholder = (dimension: QuizDimension): string => {
  if (dimension === 'population') {
    return 'e.g. 45m, 8.2 million, 1.4b';
  }
  if (dimension === 'area') {
    return 'e.g. 650k, 1.2m, 30000';
  }
  return 'Start typing…';
};

const chinaMapLabel = (unit: GeoUnitRecord): string =>
  unit.nameLocal ? `${shortChineseName(unit.nameLocal)} ${shortEnglishName(unit.name)}` : shortEnglishName(unit.name);

const scrollBehavior = (): ScrollBehavior =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';


const loadAllProgress = (): Record<GeoScope, ProgressState> => ({
  world: loadProgress('world'),
  china: loadProgress('china'),
});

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
  const bestKey = `pinpoint:${scope}:${setupKey}`;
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
  const [, setClockTick] = useState(0);
  useEffect(() => {
    if (!isDaily) return undefined;
    const bump = (): void => setClockTick((value) => value + 1);
    const id = window.setTimeout(bump, msUntilNextDaily() + 1000);
    window.addEventListener('focus', bump);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('focus', bump);
    };
  });
  const [xpResult, setXpResult] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  /** Places stamped in the Passport by the round just finished. */
  const [newStamps, setNewStamps] = useState<string[]>([]);
  /** UTC day the current round began (set on its first save; restored on resume). */
  const roundStartDay = useRef<string | null>(null);
  /** Classic, Pinpoint and Review: this round's id, shared with other tabs (Gate 2, R12-3). */
  const roundRunId = useRef<string | null>(null);
  const [registries, setRegistries] = useState<Partial<Record<GeoScope, GeoRegistryBundle>>>({});
  const [loadError, setLoadError] = useState<Partial<Record<GeoScope, boolean>>>({});
  // Open on the scope of an interrupted round (if any) so the Resume button is right there.
  // The route owns the scope; switching scope navigates (and remounts this screen).
  const selectedScope = scope;
  const [progressByScope, setProgressByScope] = useState<Record<GeoScope, ProgressState>>(loadAllProgress);
  const [confirmReset, setConfirmReset] = useState(false);
  const [fileMessage, setFileMessage] = useState('');
  const [savedRound, setSavedRound] = useState<SavedRound | null>(() =>
    // A started Daily lives in localStorage (all tabs); other rounds in this tab's sessionStorage.
    isDaily ? (loadDaily(scope, dailyDay) ? null : loadDailyProgress(scope, dailyDay)) : resumable(readSavedRound()),
  );
  /** Why the round on screen was ended by another tab (or by storage), shown on the intro (Gate 2, R13-1/4). */
  const [tabNotice, setTabNotice] = useState('');
  /** The saved round belongs to this screen: same scope, same mode, and for a Daily the same day. */
  const savedHere =
    savedRound &&
    savedRound.scope === scope &&
    (savedRound.mode ?? 'classic') === mode &&
    (!isDaily || savedRound.day === dailyDay) &&
    (!isPinpoint || savedRound.setup === setupKey)
      ? savedRound
      : null;

  const [seed] = useState<number>(() => Date.now() % 2_147_483_647);
  const [roundCount, setRoundCount] = useState(0);
  const [lastRoundUnitIds, setLastRoundUnitIds] = useState<Record<GeoScope, string[]>>({ world: [], china: [] });

  const [phase, setPhase] = useState<QuizPhase>('intro');
  const [isRetryRound, setIsRetryRound] = useState(false);
  const [confirmQuit, setConfirmQuit] = useState(false);
  const [roundQuestions, setRoundQuestions] = useState<RoundQuestion[]>([]);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [results, setResults] = useState<QuestionResult[]>([]);

  const [textGuess, setTextGuess] = useState('');
  const [choiceGuessId, setChoiceGuessId] = useState<string | null>(null);
  const [locationGuess, setLocationGuess] = useState<Point | null>(null);
  const [hintUsed, setHintUsed] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<QuestionResult | null>(null);
  const [inputError, setInputError] = useState('');

  const [summary, setSummary] = useState<RoundSummary | null>(null);
  const [activeChinaPanel, setActiveChinaPanel] = useState<ChinaPanel>('none');
  const [chinaSortMetric, setChinaSortMetric] = useState<ChinaSortMetric>('area');

  const answerInputRef = useRef<HTMLInputElement | null>(null);
  // Time of the last submit: a double click / double tap / held Enter must not skip the feedback.
  const submittedAtRef = useRef(0);
  // Time the current question appeared: the second tap of a fast double tap on "Next"
  // must not land on whatever control now sits under the finger.
  const questionShownAtRef = useRef(0);
  const formRef = useRef<HTMLFormElement | null>(null);
  const nextButtonRef = useRef<HTMLButtonElement | null>(null);
  const quizCardRef = useRef<HTMLElement | null>(null);
  const summaryHeadingRef = useRef<HTMLHeadingElement | null>(null);

  // Load only the scope being played; the other one loads the first time it's selected.
  const inFlight = useRef(new Set<GeoScope>());
  const ensureRegistry = useCallback(
    (scope: GeoScope) => {
      if (registries[scope] || inFlight.current.has(scope)) {
        return;
      }
      inFlight.current.add(scope);
      setLoadError((previous) => ({ ...previous, [scope]: false }));
      loadRegistry(scope)
        .then((bundle) => setRegistries((previous) => ({ ...previous, [scope]: bundle })))
        .catch(() => setLoadError((previous) => ({ ...previous, [scope]: true })))
        .finally(() => inFlight.current.delete(scope));
    },
    [registries],
  );

  useEffect(() => {
    ensureRegistry(selectedScope);
  }, [ensureRegistry, selectedScope]);

  // Fetch the globe chunk in idle time once the World data is in, so the first map question doesn't wait.
  useEffect(() => {
    if (!registries.world || chooseSurface('world', loadSettings().surface).kind !== 'globe') {
      return undefined;
    }
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(() => void preloadGlobe());
      return () => window.cancelIdleCallback(id);
    }
    const id = globalThis.setTimeout(() => void preloadGlobe(), 2000);
    return () => globalThis.clearTimeout(id);
  }, [registries.world]);

  // Once the chosen scope is ready, quietly fetch the other one so switching later is instant.
  useEffect(() => {
    if (registries[selectedScope]) {
      const other = otherScope(selectedScope);
      const id = window.setTimeout(() => ensureRegistry(other), 1500);
      return () => window.clearTimeout(id);
    }
    return undefined;
  }, [registries, selectedScope, ensureRegistry]);

  const activeRegistry = registries[selectedScope] ?? null;
  const chinaRegistry = registries.china ?? null;
  const progress = progressByScope[selectedScope];
  const inRound = phase === 'quiz';

  const questionOrder = useMemo<QuizDimension[]>(
    () => questionOrderForScope(selectedScope, activeRegistry?.units ?? []),
    [activeRegistry, selectedScope],
  );

  const chinaProvinceRows = useMemo<ChinaProvinceRow[]>(() => {
    if (!chinaRegistry) {
      return [];
    }

    const rows = chinaRegistry.units.map((unit) => ({
      id: unit.id,
      name: unit.name,
      nameLocal: unit.nameLocal,
      areaKm2: unit.areaKm2.value,
      population: unit.population.value,
    }));

    rows.sort((left, right) =>
      chinaSortMetric === 'area'
        ? right.areaKm2 - left.areaKm2 || right.population - left.population
        : right.population - left.population || right.areaKm2 - left.areaKm2,
    );

    return rows.map((row, index) => ({ rank: index + 1, ...row }));
  }, [chinaRegistry, chinaSortMetric]);

  const chinaAreaRefs = useMemo(
    () => (chinaRegistry ? [...new Set(chinaRegistry.units.map((unit) => unit.areaKm2.refDate))].sort().join(', ') : ''),
    [chinaRegistry],
  );

  const chinaPopulationRefs = useMemo(
    () => (chinaRegistry ? [...new Set(chinaRegistry.units.map((unit) => unit.population.refDate))].sort().join(', ') : ''),
    [chinaRegistry],
  );

  const chinaCapitalRows = useMemo<ChinaCapitalRow[]>(
    () =>
      chinaRegistry
        ? [...chinaRegistry.units]
            .sort((left, right) => left.name.localeCompare(right.name))
            .map((unit) => ({
              id: unit.id,
              name: unit.name,
              nameLocal: unit.nameLocal,
              capitalPrimary: unit.capitalPrimary,
              capitalAliases: unit.capitalAliases,
            }))
        : [],
    [chinaRegistry],
  );

  const resetQuestionState = (): void => {
    setTextGuess('');
    setChoiceGuessId(null);
    setLocationGuess(null);
    setHintUsed(false);
    setSubmittedResult(null);
    setInputError('');
  };

  const resetToIntro = (): void => {
    setRoundQuestions([]);
    setQuestionIndex(0);
    setResults([]);
    setSummary(null);
    resetQuestionState();
    setIsRetryRound(false);
    setConfirmQuit(false);
    writeSavedRound(null);
    roundStartDay.current = null;
    setPhase('intro');
  };

  const switchScope = (next: GeoScope): void => {
    if (next === selectedScope) {
      return;
    }
    onNavigate(
      isDaily
        ? { name: 'daily', scope: next, day: dailyDay }
        : isPinpoint
          ? { name: 'pinpoint', scope: next, tier: pinTier, region: 'all' }
          : isReview
            ? { name: 'review', scope: next }
            : { name: 'classic', scope: next },
    );
  };

  const beginRound = (questions: RoundQuestion[], retry = false): void => {
    roundRunId.current = retry ? null : newRunId();
    setTabNotice('');
    setIsRetryRound(retry);
    setConfirmQuit(false);
    setRoundQuestions(questions);
    setQuestionIndex(0);
    setResults([]);
    setSummary(null);
    resetQuestionState();
    setActiveChinaPanel('none');
    setPhase('quiz');
  };

  const startRound = (): void => {
    if (!activeRegistry || activeRegistry.units.length === 0) {
      return;
    }

    if (isDaily) {
      // One attempt: a finished Daily only ever shows its result, and a started one only resumes.
      if (dailyRecord || loadDaily(selectedScope, dailyDay)) return;
      const started = loadDailyProgress(selectedScope, dailyDay);
      if (started) {
        resumeSavedRound(started);
        return;
      }
      // Opened as today's Daily but the UTC day has moved on: go to the new one rather than start a
      // puzzle that no longer counts (Gate 1, N14).
      if (dailyDay === mountedDay && utcDay() !== dailyDay) {
        onNavigate({ name: 'daily', scope: selectedScope, day: utcDay(), start: 'new' });
        return;
      }
      beginRound(buildDailyQuestions(selectedScope, activeRegistry.units, dailyDay));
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

  const isNumericQuestion = currentDimension === 'population' || currentDimension === 'area';
  const parsedRaw = isNumericQuestion && textGuess.trim() ? parseHumanNumber(textGuess) : null;
  const parsedPreview = parsedRaw !== null && parsedRaw > 0 ? parsedRaw : null;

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
    if (answerInputRef.current) {
      answerInputRef.current.focus({ preventScroll: true });
    } else {
      // Map / multiple-choice: move focus off the stale button onto the question itself
      // (the option group, not an option, so Enter submits rather than re-picking option 1).
      // Skip the map on touch screens, where a focus ring only looks like an error state.
      const coarse = window.matchMedia?.('(pointer: coarse)').matches;
      const target = card?.querySelector<HTMLElement>(coarse ? '.dimension-picker' : '.world-map, .dimension-picker');
      target?.focus({ preventScroll: true });
    }
  }, [inRound, questionIndex, submittedResult]);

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
        setSubmittedResult(null);
        writeSavedRound(null);
        roundRunId.current = null;
        setPhase('intro');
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
      setSubmittedResult(null);
      writeSavedRound(null);
      setPhase('intro');
      return true;
    }
    const stored = sharedRound();
    if (!stored) return false;
    // A hint seen in another tab on this question applies here too (Gate 1, N6).
    if (stored.index === questionIndex && stored.hintUsed && !hintUsed && !submittedResult) setHintUsed(true);
    // This tab scored without a hint that another tab took at the same moment: take the penalised result (N13).
    if (stored.index === questionIndex && submittedResult && !submittedResult.hintUsed && stored.submitted?.hintUsed) {
      setHintUsed(true);
      setSubmittedResult(stored.submitted);
      return true;
    }
    const ahead = stored.index > questionIndex || (stored.index === questionIndex && Boolean(stored.submitted) && !submittedResult);
    if (!ahead) return false;
    setQuestionIndex(Math.min(stored.index, roundQuestions.length - 1));
    setResults(stored.results.slice(0, stored.index));
    setTextGuess('');
    setChoiceGuessId(null);
    setLocationGuess(null);
    setInputError('');
    setHintUsed(Boolean(stored.hintUsed || stored.submitted?.hintUsed));
    submittedAtRef.current = 0;
    questionShownAtRef.current = performance.now();
    setSubmittedResult(stored.submitted ?? null);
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

    let next: QuestionResult | null = null;
    let emptyMessage = 'Type an answer first.';

    if (currentDimension === 'outline') {
      next = evaluateOutlineTextQuestion(activeUnit, textGuess, hint, activeRegistry.units);
    } else if (currentDimension === 'location') {
      next = evaluateLocationQuestion(activeUnit, locationGuess, hint, {
        scope: selectedScope,
        units: activeRegistry.units,
        contextLand: activeRegistry.contextLand,
      });
      emptyMessage = 'Tap the map to drop your pin first.';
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
      setInputError(emptyMessage);
      return;
    }

    setInputError('');
    submittedAtRef.current = performance.now();
    setSubmittedResult(next);
  };

  const proceed = (): void => {
    if (!submittedResult || roundQuestions.length === 0) {
      return;
    }
    if (adoptSharedDaily()) return;

    if (performance.now() - submittedAtRef.current < 450) {
      return;
    }

    // Daily: the shared copy is the source of truth (first answer stands, every hint penalty applied).
    const shared = sharedRound();
    const mergedResults = [...results, submittedResult].map((result, i) =>
      shared ? (i < shared.results.length ? shared.results[i] : i === shared.index && shared.submitted ? shared.submitted : result) : result,
    );

    if (questionIndex < roundQuestions.length - 1) {
      setResults(mergedResults);
      questionShownAtRef.current = performance.now();
      setQuestionIndex((value) => value + 1);
      resetQuestionState();
      return;
    }

    const roundAverage = averageScore(mergedResults);
    setResults(mergedResults);
    setSummary({
      scope: selectedScope,
      questions: roundQuestions,
      results: mergedResults,
      averageScore: roundAverage,
      isRetry: isRetryRound,
      isNewBest: !isRetryRound && progress.roundsPlayed > 0 && roundAverage > progress.bestRoundScore,
    });

    setNewStamps([]);
    // A Daily finished first in another tab stands; this attempt neither scores nor earns XP.
    const finishedElsewhere = isDaily && !isRetryRound ? loadDaily(selectedScope, dailyDay) : null;
    if (finishedElsewhere) {
      const shown = finishedElsewhere.results ?? mergedResults;
      setResults(shown);
      setSummary((previous) => (previous ? { ...previous, results: shown } : previous));
      setDailyRecord(finishedElsewhere);
      setDayStreak(loadDayStreak());
      saveDailyProgress(selectedScope, dailyDay, null);
    } else if (!isRetryRound) {
      // Mark the shared run scored, so no other tab with it can score it again (R12-3).
      if (!isDaily && roundRunId.current) {
        const runId = roundRunId.current;
        const merged = { ...(readSharedRun<SavedRound>(runId) ?? { scope: selectedScope, questions: [], index: 0, results: [], isRetry: false }), finished: true };
        publishRun({ ...merged, runId, v: Number.MAX_SAFE_INTEGER });
      }
      // Re-read before saving: another tab may have saved progress since this screen loaded (Gate 1, F8).
      const updatedProgress = applyRoundToProgress(
        loadProgress(selectedScope),
        roundQuestions.map((question) => unitProgressKey(selectedScope, question.unit.id)),
        mergedResults,
      );
      setProgressByScope((previous) => ({ ...previous, [selectedScope]: updatedProgress }));
      saveProgress(selectedScope, updatedProgress);
      setXpResult(awardXp(mergedResults.reduce((sum, result) => sum + result.finalScore, 0)));
      // Every scored round reschedules its cards (spaced repetition).
      setNewStamps(recordCards(selectedScope, roundQuestions, mergedResults));
      if (isReview) setDayStreak(recordReviewSession(utcDay(), roundStartDay.current ?? undefined));
      setLastRoundUnitIds((previous) => ({ ...previous, [selectedScope]: roundQuestions.map((question) => question.unit.id) }));
      if (isPinpoint) {
        const total = mergedResults.reduce((sum, result) => sum + result.finalScore, 0);
        const { previous, isNew } = recordBest(bestKey, total);
        setPinBest({ best: isNew ? total : previous, isNew: isNew && previous !== null });
      }
      if (isDaily) {
        const saved = recordDaily({
          scope: selectedScope,
          day: dailyDay,
          number: dailyNo,
          dimensions: roundQuestions.map((question) => question.dimension),
          unitIds: roundQuestions.map((question) => question.unit.id),
          scores: mergedResults.map((result) => result.finalScore),
          max: roundQuestions.length * ROUND_MAX,
          completedAt: new Date().toISOString(),
          results: mergedResults,
        }, undefined, loadDailyProgress(selectedScope, dailyDay)?.startedDay);
        setDailyRecord(saved.record);
        setDayStreak(saved.streak);
        saveDailyProgress(selectedScope, dailyDay, null);
      }
    }

    setSubmittedResult(null);
    writeSavedRound(null);
    roundStartDay.current = null;
    setRoundCount((value) => value + 1);
    setPhase('summary');
    window.requestAnimationFrame(() => {
      quizCardRef.current?.scrollIntoView({ block: 'start', behavior: scrollBehavior() });
      summaryHeadingRef.current?.focus({ preventScroll: true });
    });
  };

  useEffect(() => {
    if (phase !== 'quiz') {
      return;
    }
    const snapshot: SavedRound = {
      scope: selectedScope,
      mode,
      day: isDaily ? dailyDay : undefined,
      setup: isPinpoint ? setupKey : undefined,
      // First write wins in the shared copy, so this records the day the attempt began. Other rounds keep
      // the day they began too, so a Review started before midnight counts for that day (Gate 2, R2-1).
      startedDay: isDaily ? utcDay() : (roundStartDay.current ??= utcDay()),
      questions: roundQuestions.map((q) => ({ dimension: q.dimension, unitId: q.unit.id, choiceOptionIds: q.choiceOptionIds })),
      index: questionIndex,
      results,
      isRetry: isRetryRound,
      submitted: submittedResult,
      hintUsed,
      runId: isDaily ? undefined : roundRunId.current ?? undefined,
    };
    writeSavedRound(snapshot);
    // Classic, Pinpoint, Review: merged forward into the run's shared copy, like the Daily (R12-3).
    if (!isDaily && !isRetryRound && snapshot.runId) {
      const merged = mergeForward(readSharedRun<SavedRound>(snapshot.runId), snapshot);
      publishRun({ ...merged, runId: snapshot.runId, v: merged.index * 2 + (merged.submitted ? 1 : 0) });
    }
    // The Daily's attempt is also kept in localStorage, so no tab can start it afresh (practice excluded).
    if (isDaily && !isRetryRound) saveDailyProgress(selectedScope, dailyDay, snapshot);
  }, [phase, selectedScope, mode, isDaily, dailyDay, isPinpoint, setupKey, roundQuestions, questionIndex, results, isRetryRound, submittedResult, hintUsed]);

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
    const runId = round.runId ?? (round.mode === 'daily' || round.isRetry ? null : newRunId());
    const byId = new Map(activeRegistry.units.map((unit) => [unit.id, unit]));
    const questions = round.questions
      .map((q): RoundQuestion | null => {
        const unit = byId.get(q.unitId);
        return unit ? { dimension: q.dimension, unit, choiceOptionIds: q.choiceOptionIds } : null;
      })
      .filter((q): q is RoundQuestion => q !== null);
    setSavedRound(null);
    if (questions.length !== round.questions.length) {
      return;
    }
    beginRound(questions, round.isRetry);
    roundRunId.current = runId; // beginRound gave it a new id: keep the resumed run's
    setQuestionIndex(Math.min(round.index, questions.length - 1));
    setResults(round.results.slice(0, round.index));
    // Come back exactly as it was: an answered question stays answered, a used hint stays used.
    setHintUsed(Boolean(round.hintUsed || round.submitted?.hintUsed));
    if (round.submitted) {
      submittedAtRef.current = 0;
      setSubmittedResult(round.submitted);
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
    setRoundQuestions(questions);
    setResults(dailyRecord.results);
    setSummary({
      scope: selectedScope,
      questions,
      results: dailyRecord.results,
      averageScore: averageScore(dailyRecord.results),
      isRetry: false,
      isNewBest: false,
    });
    setPhase('summary');
  }, [isDaily, dailyRecord, activeRegistry, phase, selectedScope]);

  // A Daily screen opened as today's and not started rolls over to the new Daily at 00:00 UTC, as Home
  // does (Gate 1, N14). Started or finished ones stay: a started one still counts until it is finished.
  useEffect(() => {
    if (isDaily && phase === 'intro' && !savedHere && !dailyRecord && dailyDay === mountedDay && utcDay() !== dailyDay) {
      // Replace, not push: Back shouldn't return to yesterday's intro (P2-c). The new screen takes focus
      // and announces itself (P2-a).
      try {
        sessionStorage.setItem(ROLLOVER_FLAG, '1');
      } catch {
        // focus just won't move
      }
      window.location.replace(`#/daily/${selectedScope}/${utcDay()}`);
    }
  });

  // Arrived here by the midnight rollover: focus the heading and say what happened.
  const [rolloverNote, setRolloverNote] = useState('');
  useEffect(() => {
    try {
      if (isDaily && sessionStorage.getItem(ROLLOVER_FLAG)) {
        sessionStorage.removeItem(ROLLOVER_FLAG);
        setRolloverNote('A new Daily has started.');
        window.requestAnimationFrame(() => document.querySelector<HTMLElement>('.quiz-card h2')?.focus());
      }
    } catch {
      // storage unavailable
    }
  }, [isDaily]);

  // Play / Resume pressed on Home: begin as soon as the data is ready, so Home → first guess is two taps.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!autoStart || autoStarted.current || !activeRegistry || phase !== 'intro') {
      return;
    }
    autoStarted.current = true;
    if (autoStart === 'resume' && savedHere) {
      resumeSavedRound();
    } else if (autoStart === 'new' || (autoStart === 'resume' && isDaily)) {
      startRound();
    }
    // Drop the start flag from the URL, so a refresh resumes rather than starting again.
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
        setChoiceGuessId(choiceOptions[index].id);
        setInputError('');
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

  const scopeDimensions = questionOrder;

  const aggregateAverage = useMemo(() => {
    const total = scopeDimensions.reduce((sum, dimension) => sum + progress.dimensions[dimension].totalScore, 0);
    const attempts = scopeDimensions.reduce((sum, dimension) => sum + progress.dimensions[dimension].attempts, 0);
    return attempts === 0 ? null : total / attempts;
  }, [progress, scopeDimensions]);

  const dimensionAverages = scopeDimensions.map((dimension) => {
    const stats = progress.dimensions[dimension];
    return {
      dimension,
      average: stats.attempts ? stats.totalScore / stats.attempts : null,
      attempts: stats.attempts,
    };
  });

  const ranked = dimensionAverages
    .filter((item): item is { dimension: QuizDimension; average: number; attempts: number } => item.average !== null && item.attempts >= MIN_ATTEMPTS_FOR_STRONGEST)
    .sort((a, b) => b.average - a.average);
  const strongest = ranked.length >= 2 ? ranked[0] : null;
  const weakest = ranked.length >= 2 ? ranked[ranked.length - 1] : null;

  // A unit counts as mastered once its most recent answer was strong (4,000+).
  const masteredCount = useMemo(
    () =>
      Object.entries(progress.units).filter(([key, value]) => key.startsWith(`${selectedScope}:`) && value.lastScore >= STRONG_SCORE)
        .length,
    [progress, selectedScope],
  );
  // The day streak is the player's (not per scope) and follows the Daily, in UTC days.
  const streak = dayStreak;

  const liveRoundResults = submittedResult ? [...results, submittedResult] : results;
  const liveRoundScore = liveRoundResults.length > 0 ? averageScore(liveRoundResults) : null;

  const isChinaScope = selectedScope === 'china';
  const showChinaMap = isChinaScope && !inRound && activeChinaPanel === 'map';
  const showChinaCapitalTable = isChinaScope && !inRound && activeChinaPanel === 'capitals';
  const showChinaProvinceTable = isChinaScope && !inRound && activeChinaPanel === 'stats';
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

  const hoursMinutes = (ms: number): string => {
    const minutes = Math.max(0, Math.round(ms / 60_000));
    return `${Math.floor(minutes / 60)} h ${minutes % 60} m`;
  };

  // Progress stays on the device; a file is the only way to move it to another one.
  const downloadProgress = (): void => {
    const url = URL.createObjectURL(new Blob([exportProgress()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName();
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setFileMessage('Progress exported.');
  };

  const uploadProgress = (event: ChangeEvent<HTMLInputElement>): void => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) {
      return;
    }
    file.text().then((text) => {
      const result = importProgress(text);
      if (result.ok) {
        setProgressByScope(result.store.scopes);
        setFileMessage('Progress imported.');
      } else {
        setFileMessage(result.error);
      }
    });
  };

  const togglePanel = (panel: ChinaPanel): void => setActiveChinaPanel((current) => (current === panel ? 'none' : panel));

  const chineseNameDisplay =
    currentDimension === 'chineseName' && activeUnit?.nameLocal ? shortChineseName(activeUnit.nameLocal) : '';
  const usesTextInput =
    currentDimension === 'outline' || currentDimension === 'capital' || currentDimension === 'population' || currentDimension === 'area';
  const showTargetOutline = currentDimension === 'capital' || currentDimension === 'population' || currentDimension === 'area';

  if (!activeRegistry) {
    const failed = loadError[selectedScope];
    return (
      <main className="app-shell">
        <section className="card center-card" aria-live="polite">
          <p className="eyebrow">Geo Fusion Quiz</p>
          <h1>{failed ? 'Couldn’t load the maps' : `Loading ${scopeLabel(selectedScope)}…`}</h1>
          {failed ? (
            <button type="button" className="button primary" onClick={() => ensureRegistry(selectedScope)}>
              Try again
            </button>
          ) : (
            <div className="loading-bar" role="progressbar" aria-label="Loading map data" />
          )}
          {registries[otherScope(selectedScope)] ? (
            <button type="button" className="button secondary" onClick={() => switchScope(otherScope(selectedScope))}>
              Back to {scopeLabel(otherScope(selectedScope))}
            </button>
          ) : null}
        </section>
      </main>
    );
  }

  return (
    <main className={phase !== 'intro' ? 'app-shell in-round' : 'app-shell'}>
      <header className={phase !== 'intro' ? 'hero card hero-compact hero-slim' : 'hero card hero-compact'}>
        <div>
          <p className="eyebrow">
            <a className="home-link" href={selectedScope === 'world' ? '#/' : '#/china'}>
              ← Geofusion
            </a>{' '}
            · {isDaily ? `Daily ${dailyLabel(dailyNo, dailyDay)}` : isPinpoint ? `Pinpoint · ${TIER_LABEL[pinTier]}` : isReview ? 'Review' : 'Classic'}
          </p>
          <h1>{scopeLabel(selectedScope)}</h1>
          {phase === 'intro' && mode === 'classic' ? <p>{scopeDescription(selectedScope)}</p> : null}
          {phase === 'intro' && tabNotice ? (
            <p className="notice" role="status">
              {tabNotice}
            </p>
          ) : null}

          {phase === 'intro' ? (
            <div className="mode-grid" role="group" aria-label="Choose what to play">
              {(['world', 'china'] as GeoScope[]).map((scope) => (
                <button
                  key={scope}
                  type="button"
                  className={selectedScope === scope ? 'mode-button active' : 'mode-button'}
                  aria-pressed={selectedScope === scope}
                  onClick={() => switchScope(scope)}
                >
                  {scopeLabel(scope)}
                </button>
              ))}
            </div>
          ) : null}

          {isChinaScope && phase === 'intro' && mode === 'classic' ? (
            <div className="actions-row hero-actions" role="group" aria-label="Study China provinces">
              <span className="study-label">Study:</span>
              <TopActionButton label="Province map" caption="Map" icon={<MapPanelIcon />} active={showChinaMap} onClick={() => togglePanel('map')} disabled={!chinaRegistry} />
              <TopActionButton label="Province capitals" caption="Capitals" icon={<CapitalsPanelIcon />} active={showChinaCapitalTable} onClick={() => togglePanel('capitals')} disabled={!chinaRegistry} />
              <TopActionButton label="Area and population table" caption="Stats" icon={<StatsPanelIcon />} active={showChinaProvinceTable} onClick={() => togglePanel('stats')} disabled={!chinaRegistry} />
            </div>
          ) : null}
        </div>

        {phase !== 'intro' ? (
          <dl className="hero-stats hero-stats-round">
            <div>
              <dt>{isRetryRound ? 'Practice' : 'Round'}</dt>
              <dd>{inRound ? `Q${questionIndex + 1} / ${roundQuestions.length}` : 'Complete'}</dd>
            </div>
            <div>
              <dt>Round score</dt>
              <dd>{liveRoundScore === null ? '–' : `${formatScore(sumScores(liveRoundResults))} / ${formatScore(roundQuestions.length * ROUND_MAX)}`}</dd>
            </div>
          </dl>
        ) : (
          <dl className="hero-stats">
            <div>
              <dt>Mastered</dt>
              <dd>
                {masteredCount} <small>/ {activeRegistry.units.length}</small>
              </dd>
            </div>
            <div>
              <dt>Avg score</dt>
              <dd>{aggregateAverage === null ? '–' : formatScore(aggregateAverage)}</dd>
            </div>
            <div>
              <dt>{streak > 1 ? 'Day streak' : 'Best round'}</dt>
              <dd>{streak > 1 ? `${streak} 🔥` : progress.roundsPlayed ? formatScore(progress.bestRoundScore * questionOrder.length) : '–'}</dd>
            </div>
          </dl>
        )}
      </header>
      {showChinaMap && chinaRegistry ? (
        <section className="card stats-card" aria-label="China map">
          <div className="stats-card-head">
            <div>
              <p className="eyebrow">China Provinces</p>
              <h2>China Province Map</h2>
            </div>
            <button
              type="button"
              className="button secondary"
              onClick={() => setActiveChinaPanel('none')}
            >
              Close
            </button>
          </div>
          <WorldMapPicker
            units={chinaRegistry.units}
            projection="china"
            selectedPoint={null}
            onSelect={() => {
              // Read-only map panel.
            }}
            ariaLabel="China province boundaries map"
            interactive={false}
            helpText="Zoom in to read the names: pinch, Ctrl+scroll or +/−; drag to pan."
            showUnitLabels
            unitLabelAccessor={chinaMapLabel}
          />
        </section>
      ) : null}

      {showChinaCapitalTable && chinaRegistry ? (
        <section className="card stats-card" aria-label="China province capitals">
          <div className="stats-card-head">
            <div>
              <p className="eyebrow">China Provinces</p>
              <h2>Province Capitals</h2>
            </div>
            <button
              type="button"
              className="button secondary"
              onClick={() => setActiveChinaPanel('none')}
            >
              Close
            </button>
          </div>

          {/* Focusable, so the scrolling table can be scrolled by keyboard in every browser (Gate 2, R12-4). */}
          <div className="stats-table-wrap" tabIndex={0} role="region" aria-label="Capitals table">
            <table className="stats-table capitals-table">
              <thead>
                <tr>
                  <th scope="col">Province / Division</th>
                  <th scope="col">Capital</th>
                </tr>
              </thead>
              <tbody>
                {chinaCapitalRows.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <strong>{row.name}</strong>
                      {row.nameLocal ? <span>{row.nameLocal}</span> : null}
                    </td>
                    <td>
                      <strong>{row.capitalPrimary}</strong>
                      {row.capitalAliases.length > 0 ? <span>{row.capitalAliases.join(', ')}</span> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {showChinaProvinceTable && chinaRegistry ? (
        <section className="card stats-card" aria-label="China province rankings">
          <div className="stats-card-head">
            <div>
              <p className="eyebrow">China Provinces</p>
              <h2>Area and Population Table</h2>
              <p>
                Sorted descending by{' '}
                <strong>{chinaSortMetric === 'area' ? 'area size' : 'population'}</strong>.
              </p>
            </div>
            <button
              type="button"
              className="button secondary"
              onClick={() => setActiveChinaPanel('none')}
            >
              Close
            </button>
          </div>

          <div className="stats-sort-row" role="radiogroup" aria-label="China table sort metric">
            <button
              type="button"
              className={chinaSortMetric === 'area' ? 'mode-button active' : 'mode-button'}
              onClick={() => setChinaSortMetric('area')}
            >
              Area Desc
            </button>
            <button
              type="button"
              className={chinaSortMetric === 'population' ? 'mode-button active' : 'mode-button'}
              onClick={() => setChinaSortMetric('population')}
            >
              Population Desc
            </button>
          </div>

          <div className="stats-table-wrap" tabIndex={0} role="region" aria-label="Stats table">
            <table className="stats-table">
              <thead>
                <tr>
                  <th scope="col">Rank</th>
                  <th scope="col">Province / Division</th>
                  <th scope="col">Area (km²)</th>
                  <th scope="col">Population</th>
                </tr>
              </thead>
              <tbody>
                {chinaProvinceRows.map((row) => (
                  <tr key={row.id}>
                    <td>{row.rank}</td>
                    <td>
                      <strong>{row.name}</strong>
                      {row.nameLocal ? <span>{row.nameLocal}</span> : null}
                    </td>
                    <td>{formatNumber(row.areaKm2)}</td>
                    <td>{formatNumber(row.population)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="map-help">
            Area reference dates: {chinaAreaRefs || 'n/a'} · Population reference dates: {chinaPopulationRefs || 'n/a'}
          </p>
        </section>
      ) : null}


      <section className="layout-grid">
        <article className="card quiz-card" ref={quizCardRef}>
          {phase === 'intro' && isDaily ? (
            <>
              <p className="eyebrow">
                Daily challenge · {scopeLabel(selectedScope)} {dailyLabel(dailyNo, dailyDay)}
              </p>
              <h2 tabIndex={-1}>{dailyRecord ? 'Already played' : 'Five rounds, one attempt'}</h2>
              <p className="sr-only" role="status">
                {rolloverNote}
              </p>
              <p>
                {dailyDay === utcDay()
                  ? `The same five questions for everyone today (a new puzzle at 00:00 UTC, in ${hoursMinutes(msUntilNextDaily())}).`
                  : savedHere?.startedDay === dailyDay &&
                      dailyDay === new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
                    ? `Yesterday’s Daily, started before midnight UTC: finish it now and it still counts towards your streak.`
                    : `A past Daily: the five questions everyone had on ${dailyDay}. It doesn’t count towards your streak.`}{' '}
                Up to{' '}
                {formatScore(ROUND_MAX)} points each, {formatScore(ROUND_MAX * 5)} in all. Exact names score full marks and close
                spellings get partial credit. Map pins score full marks inside the border, then less the further away they land.
                Estimates score full marks within ×1.1 and fall smoothly to zero at ×4. A hint costs{' '}
                {formatScore(HINT_PENALTY_POINTS)}. Untimed.
              </p>
              <div className="actions-row">
                {savedHere ? (
                  <button type="button" className="button primary" onClick={() => resumeSavedRound()}>
                    Resume (Q{savedHere.index + 1} of {savedHere.questions.length})
                  </button>
                ) : (
                  <>
                    <button type="button" className="button primary" onClick={startRound} disabled={Boolean(dailyRecord)}>
                      {dailyDay === utcDay() ? 'Play today’s challenge' : 'Play this past Daily'}
                    </button>
                    {dailyDay !== utcDay() ? (
                      <button
                        type="button"
                        className="button secondary"
                        onClick={() => onNavigate({ name: 'daily', scope: selectedScope, day: utcDay() })}
                      >
                        Go to today’s Daily
                      </button>
                    ) : null}
                  </>
                )}
              </div>
            </>
          ) : null}

          {phase === 'intro' && isPinpoint && activeRegistry ? (
            <>
              <p className="eyebrow">Pinpoint · {scopeLabel(selectedScope)}</p>
              <h2>Drop a pin on each place</h2>
              <p>
                {selectedScope === 'world' ? 'Turn the globe' : 'Use the map'} and drop a pin on the named place. Up to{' '}
                {formatScore(ROUND_MAX)} points each: full marks anywhere inside the border, then less the further away the pin
                lands (it halves about every {formatScore((scopeDiagonalKm(activeRegistry.units) * Math.LN2) / 10)} km). Untimed. A hint costs{' '}
                {formatScore(HINT_PENALTY_POINTS)}.
              </p>
              <fieldset className="setup-group">
                <legend>Difficulty</legend>
                <div className="setup-options">
                  {TIERS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={option === pinTier ? 'mode-button active' : 'mode-button'}
                      aria-pressed={option === pinTier}
                      onClick={() => onNavigate({ name: 'pinpoint', scope: selectedScope, tier: option, region: pinRegion })}
                    >
                      {TIER_LABEL[option]}
                    </button>
                  ))}
                </div>
                <p className="setup-help">{TIER_RULE[selectedScope][pinTier]}</p>
              </fieldset>
              <label className="setup-group">
                <span className="setup-label">Region</span>
                <select
                  value={pinRegion}
                  onChange={(event) => onNavigate({ name: 'pinpoint', scope: selectedScope, tier: pinTier, region: event.target.value })}
                >
                  {regionOptions(selectedScope, activeRegistry.units, pinTier).map((option) => (
                    <option key={option.id} value={option.id} disabled={!option.playable}>
                      {option.label} ({option.count}
                      {option.playable ? '' : ', too few to play'})
                    </option>
                  ))}
                </select>
              </label>
              {pinBest.best !== null ? <p className="meta">Your best with this setup: {formatScore(pinBest.best)}</p> : null}
              <div className="actions-row">
                {savedHere ? (
                  <button type="button" className="button primary" onClick={() => resumeSavedRound()}>
                    Resume (Q{savedHere.index + 1} of {savedHere.questions.length})
                  </button>
                ) : null}
                <button
                  type="button"
                  className={savedHere ? 'button secondary' : 'button primary'}
                  onClick={() => {
                    setSavedRound(null);
                    startRound();
                  }}
                >
                  {savedHere ? 'Start a new round' : 'Play'}
                </button>
              </div>
            </>
          ) : null}

          {phase === 'intro' && isReview ? (
            (() => {
              const cards = loadCards();
              const due = duePlaceCount(cards, selectedScope);
              const upcoming = nextDue(cards, selectedScope);
              return (
                <>
                  <p className="eyebrow">Review · {scopeLabel(selectedScope)}</p>
                  <h2>{due ? `${Math.min(due, REVIEW_SIZE)} ${Math.min(due, REVIEW_SIZE) === 1 ? 'place' : 'places'} to review` : 'Nothing to review right now'}</h2>
                  <p>
                    Places you found hard come back just before you’re likely to forget them; ones you know well come back less
                    often (spaced repetition, FSRS). Same scoring as Classic: up to {formatScore(ROUND_MAX)} each. A finished
                    Review session also keeps your day streak going.
                  </p>
                  {due === 0 ? (
                    <p className="meta">
                      {upcoming
                        ? `The next one is due ${upcoming.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}.`
                        : 'Play a few rounds first: anything you answer is scheduled for review.'}
                    </p>
                  ) : null}
                  <div className="actions-row">
                    {savedHere ? (
                      <button type="button" className="button primary" onClick={() => resumeSavedRound()}>
                        Resume (Q{savedHere.index + 1} of {savedHere.questions.length})
                      </button>
                    ) : due ? (
                      <button type="button" className="button primary" onClick={startRound}>
                        Start reviewing
                      </button>
                    ) : (
                      <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope: selectedScope, start: 'new' })}>
                        Play a Classic round
                      </button>
                    )}
                  </div>
                </>
              );
            })()
          ) : null}

          {phase === 'intro' && mode === 'classic' ? (
            <>
              <p className="eyebrow">Ready when you are</p>
              <h2>Start a round</h2>
              <p>
                {questionOrder.length} questions, each about a different {ROUND_LENGTH_LABEL[selectedScope]}, up to{' '}
                {formatScore(ROUND_MAX)} points each. Exact names score full marks and close spellings get partial credit.
                Estimates score full marks within ×1.1 and fall smoothly to zero at ×4. Map pins score full marks anywhere
                inside the border, then less the further away they land. {formatScore(STRONG_SCORE)}+ counts as a strong
                answer. A hint costs {formatScore(HINT_PENALTY_POINTS)} points.
              </p>
              <div className="actions-row">
                {savedHere ? (
                  <button type="button" className="button primary" onClick={() => resumeSavedRound()}>
                    Resume round (Q{savedHere.index + 1} of {savedHere.questions.length})
                  </button>
                ) : null}
                <button
                  type="button"
                  className={savedHere ? 'button secondary' : 'button primary'}
                  onClick={() => {
                    setSavedRound(null);
                    startRound();
                  }}
                >
                  {savedHere ? 'Start new round' : 'Start Round'}
                </button>
              </div>
            </>
          ) : null}

          {inRound && activeUnit && currentQuestion && currentDimension ? (
            <>
              <div className="quiz-head">
                <div>
                  <p className="eyebrow">
                    Question {questionIndex + 1} of {roundQuestions.length}
                  </p>
                  <h2>{dimensionLabel(currentDimension)}</h2>
                </div>
                <ol className="progress-pill" aria-label={`Question ${questionIndex + 1} of ${roundQuestions.length}`}>
                  {roundQuestions.map((question, index) => {
                    const result = liveRoundResults[index];
                    const band = result ? scoreBand(result.finalScore) : null;
                    const cls = band ? `dot done ${band}` : index === questionIndex ? 'dot current' : 'dot';
                    return (
                      <li
                        key={`${question.dimension}-${question.unit.id}-${index}`}
                        className={cls}
                        aria-label={result ? `${dimensionLabel(question.dimension)}: ${formatScore(result.finalScore)}` : dimensionLabel(question.dimension)}
                      >
                        {band ? <span aria-hidden="true">{BAND_GLYPH[band]}</span> : null}
                      </li>
                    );
                  })}
                </ol>
              </div>

              <p className="prompt">{questionPrompt(currentDimension, activeUnit, selectedScope)}</p>

              {currentDimension === 'outline' ? (
                <OutlinePreview geometry={activeUnit.outlineGeometry ?? activeUnit.geometry} label={`Outline of the mystery ${ROUND_LENGTH_LABEL[selectedScope]}`} />
              ) : null}

              {showTargetOutline ? (
                <OutlinePreview geometry={activeUnit.outlineGeometry ?? activeUnit.geometry} label={`Outline of ${activeUnit.name}`} compact />
              ) : null}

              {currentDimension === 'chineseName' ? (
                <section className="local-name-card" aria-label="Chinese name">
                  <p className="local-name-text" lang="zh-Hans">
                    {chineseNameDisplay || 'N/A'}
                  </p>
                </section>
              ) : null}

              {currentDimension === 'location' ? (
                <LocationSurface
                  scope={selectedScope}
                  units={activeRegistry.units}
                  contextGeometries={contextGeometries}
                  guess={locationGuess}
                  onGuess={(point) => {
                    if (!submittedResult && !isGhostTap()) {
                      setLocationGuess(point);
                      setInputError('');
                    }
                  }}
                  reveal={locationReveal}
                  ariaLabel={`Map of ${scopeLabel(selectedScope)}.`}
                  helpText={
                    submittedResult
                      ? undefined
                      : locationGuess
                        ? 'Pin placed. Tap elsewhere to move it, then Submit.'
                        : 'Tap to drop a pin. Pinch, Ctrl+scroll or +/− to zoom; drag to pan.'
                  }
                  onSubmitRequest={() => formRef.current?.requestSubmit()}
                  pinDescription={pinDescription}
                />
              ) : null}

              <form ref={formRef} className="answer-form" onSubmit={submitAnswer} noValidate>
                {usesTextInput ? (
                  <label className="field">
                    <span>{answerFieldLabel(currentDimension, selectedScope)}</span>
                    <input
                      ref={answerInputRef}
                      type="text"
                      inputMode={isNumericQuestion ? 'decimal' : 'text'}
                      autoComplete="off"
                      autoCorrect="off"
                      autoCapitalize={isNumericQuestion ? 'none' : 'words'}
                      spellCheck={false}
                      enterKeyHint="go"
                      value={textGuess}
                      list={currentDimension === 'outline' ? 'unit-name-list' : undefined}
                      placeholder={answerPlaceholder(currentDimension)}
                      onChange={(event) => {
                        setTextGuess(event.target.value);
                        setInputError('');
                      }}
                      disabled={Boolean(submittedResult)}
                      aria-invalid={Boolean(inputError)}
                      aria-describedby={inputError ? 'answer-error' : isNumericQuestion ? 'parsed-preview' : undefined}
                    />
                    {isNumericQuestion && !submittedResult ? (
                      <small id="parsed-preview" className="parsed-preview" aria-live="polite">
                        {parsedPreview !== null
                          ? `= ${formatNumber(parsedPreview)}${currentDimension === 'area' ? ' km²' : ' people'}`
                          : parsedRaw !== null
                            ? 'Must be more than 0.'
                            : textGuess.trim()
                              ? 'Not a number yet. Try 45m, 1.2 million or 650000.'
                              : 'Use k, m or b (or bn, mn) for thousand, million, billion.'}
                      </small>
                    ) : null}
                  </label>
                ) : null}

                {currentDimension === 'chineseName' ? (
                  <fieldset className="dimension-picker" tabIndex={-1}>
                    <legend>Choose one (keys 1–{choiceOptions.length})</legend>
                    <div className="option-grid">
                      {choiceOptions.map((option, index) => {
                        const isAnswer = submittedResult && option.id === activeUnit.id;
                        const isWrongPick = submittedResult && option.id === choiceGuessId && option.id !== activeUnit.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            className={[
                              'option-button',
                              choiceGuessId === option.id ? 'selected' : '',
                              isAnswer ? 'correct' : '',
                              isWrongPick ? 'wrong' : '',
                            ]
                              .filter(Boolean)
                              .join(' ')}
                            onClick={() => {
                              if (!submittedResult && !isGhostTap()) {
                                setChoiceGuessId(option.id);
                                setInputError('');
                              }
                            }}
                            onKeyDown={(event) => {
                              // Enter on the already-chosen option submits instead of re-picking it.
                              if (event.key === 'Enter' && choiceGuessId === option.id) {
                                event.preventDefault();
                                formRef.current?.requestSubmit();
                              }
                            }}
                            disabled={Boolean(submittedResult)}
                            aria-pressed={choiceGuessId === option.id}
                          >
                            <span className="option-key" aria-hidden="true">
                              {index + 1}
                            </span>
                            {shortEnglishName(option.name)}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>
                ) : null}

                {currentDimension === 'outline' ? (
                  <datalist id="unit-name-list">
                    {activeRegistry.units.map((unit) => (
                      <option key={unit.id} value={unit.name} />
                    ))}
                  </datalist>
                ) : null}

                {inputError ? (
                  <p id="answer-error" className="error-text" role="alert">
                    {inputError}
                  </p>
                ) : null}

                {hintUsed && !submittedResult ? (
                  <p className="hint" role="status">
                    Hint: {questionHint(currentDimension, activeUnit)}
                  </p>
                ) : null}

              <div aria-live="polite" className="feedback-slot">
                {submittedResult ? (
                  <section className={`feedback ${bandClass(submittedResult.finalScore)}`}>
                    <div className="feedback-row">
                      <span className={scoreChipClass(submittedResult.finalScore)}>{formatScore(submittedResult.finalScore)}</span>
                      <p>
                        <strong>{submittedResult.feedback}</strong>
                      </p>
                    </div>
                    {submittedResult.rawScore === ROUND_MAX && submittedResult.dimension !== 'population' && submittedResult.dimension !== 'area' ? (
                      <p className="feedback-correct">✓ {submittedResult.answerLabel}</p>
                    ) : (
                      <dl className="feedback-answers">
                        <div>
                          <dt>You said</dt>
                          <dd>{submittedResult.guessLabel}</dd>
                        </div>
                        <div>
                          <dt>Answer</dt>
                          <dd>{submittedResult.answerLabel}</dd>
                        </div>
                      </dl>
                    )}
                    {submittedResult.detail ? <p className="feedback-detail">{submittedResult.detail}</p> : null}
                    <p className="feedback-facts">
                      {shortEnglishName(activeUnit.name)}
                      {activeUnit.nameLocal && activeUnit.nameLocal !== activeUnit.name ? ` (${activeUnit.nameLocal})` : ''} · capital{' '}
                      {activeUnit.capitalPrimary} · {formatNumber(activeUnit.population.value)} people ({activeUnit.population.refDate}) ·{' '}
                      {formatNumber(activeUnit.areaKm2.value)} km²
                    </p>
                    {submittedResult.hintUsed ? (
                      <p className="penalty-note">Hint used: −{formatScore(HINT_PENALTY_POINTS)} points.</p>
                    ) : null}
                  </section>
                ) : null}
              </div>

                <div className="actions-row">
                  {!submittedResult ? (
                    <>
                      <button key="submit" type="submit" className="button primary">
                        Submit
                      </button>
                      <button key="hint" type="button" className="button secondary" onClick={() => setHintUsed(true)} disabled={hintUsed}>
                        {hintUsed ? 'Hint shown' : `Hint (−${formatScore(HINT_PENALTY_POINTS)})`}
                      </button>
                    </>
                  ) : (
                    <button
                      key="next"
                      ref={nextButtonRef}
                      type="button"
                      className="button primary"
                      onClick={proceed}
                      onKeyDown={(event) => {
                        // A held-down Enter from the submit keypress auto-repeats; ignore repeats.
                        if (event.repeat) {
                          event.preventDefault();
                        }
                      }}
                    >
                      {questionIndex === roundQuestions.length - 1 ? 'See Results' : 'Next Question →'}
                    </button>
                  )}
                </div>
              </form>

              {isDaily && !isRetryRound ? (
                <button type="button" className="text-button quit-button" onClick={() => onNavigate({ name: 'home', scope: selectedScope })}>
                  Leave for now (you can resume)
                </button>
              ) : confirmQuit ? (
                <p className="quit-confirm">
                  Quit and lose this round’s answers?{' '}
                  <button type="button" className="text-button" onClick={resetToIntro}>
                    Yes, quit
                  </button>{' '}
                  <button type="button" className="text-button" onClick={() => setConfirmQuit(false)}>
                    Keep playing
                  </button>
                </p>
              ) : (
                <button
                  type="button"
                  className="text-button quit-button"
                  onClick={() => (results.length > 0 || submittedResult ? setConfirmQuit(true) : resetToIntro())}
                >
                  Quit round
                </button>
              )}
            </>
          ) : null}

          {phase === 'summary' && summary ? (
            <>
              <p className="eyebrow">
                {summary.isRetry
                  ? 'Practice complete (not counted in stats)'
                  : isDaily
                    ? `Daily ${dailyLabel(dailyNo, dailyDay)} complete`
                    : isPinpoint
                      ? `Pinpoint · ${TIER_LABEL[pinTier]} complete`
                      : isReview
                        ? 'Review complete'
                        : 'Round complete'}{' '}
                · {scopeLabel(summary.scope)}
              </p>
              <h2 ref={summaryHeadingRef} tabIndex={-1}>
                <span className="sr-only">{summary.isRetry ? 'Practice complete, score ' : 'Round complete, score '}</span>
                {formatScore(sumScores(summary.results))} / {formatScore(summary.results.length * ROUND_MAX)}{' '}
                <span className="summary-sub">
                  {summary.results.filter((item) => item.finalScore >= STRONG_SCORE).length} of {summary.results.length} strong answers
                </span>
              </h2>
              {isPinpoint && !summary.isRetry ? (
                pinBest.isNew ? (
                  <p className="badge">New best for this setup!</p>
                ) : pinBest.best !== null ? (
                  <p className="meta">Your best with this setup: {formatScore(pinBest.best)}</p>
                ) : null
              ) : summary.isNewBest ? (
                <p className="badge">New best round!</p>
              ) : null}
              {!summary.isRetry ? (
                xpResult ? (
                  <LevelProgress
                    info={xpResult.after}
                    gained={xpResult.gained}
                    levelledUp={xpResult.after.level > xpResult.before.level}
                  />
                ) : (
                  <LevelProgress info={loadLevel()} />
                )
              ) : null}
              {!summary.isRetry && newStamps.length > 0 ? (
                <p className="passport-new">
                  New Passport {newStamps.length === 1 ? 'stamp' : 'stamps'}:{' '}
                  {newStamps
                    .map((id) => roundQuestions.find((q) => q.unit.id === id)?.unit.name ?? id)
                    .map((name) => shortEnglishName(name))
                    .join(', ')}
                  .{' '}
                  <a href={`#/passport/${selectedScope}`}>See your Passport</a>
                </p>
              ) : null}
              <p className="score-legend" aria-hidden="true">
                <span className="score-chip great">{BAND_GLYPH.great}</span> 4,000+ great{' '}
                <span className="score-chip good">{BAND_GLYPH.good}</span> 2,000+ good{' '}
                <span className="score-chip close">{BAND_GLYPH.close}</span> 500+ close{' '}
                <span className="score-chip miss">{BAND_GLYPH.miss}</span> under 500
              </p>

              <ol className="result-list">
                {summary.results.map((item, index) => {
                  const question = summary.questions[index];
                  return (
                    <li key={`${item.dimension}-${question?.unit.id ?? 'unknown'}-${index}`}>
                      <div className="result-main">
                        <span className="result-title">
                          {dimensionLabel(item.dimension)} · {question ? shortEnglishName(question.unit.name) : 'Unknown'}
                        </span>
                        <span className="result-answers">
                          {item.finalScore >= ROUND_MAX ? (
                            <>✓ {item.answerLabel}</>
                          ) : (
                            <>
                              {item.guessLabel} → <strong>{item.answerLabel}</strong>
                            </>
                          )}
                        </span>
                      </div>
                      <span className={scoreChipClass(item.finalScore)}>{formatScore(item.finalScore)}</span>
                    </li>
                  );
                })}
              </ol>

              {isDaily && dailyRecord && !summary.isRetry ? (
                <section className="share-card" aria-labelledby="share-heading">
                  <h3 id="share-heading">Share your result</h3>
                  <pre className="share-text" aria-label="Share text: your score and one coloured square per round, no answers">
                    {dailyShareText()}
                  </pre>
                  <div className="actions-row">
                    <button type="button" className="button primary" onClick={() => void copyShare()}>
                      Copy result
                    </button>
                    {typeof navigator !== 'undefined' && 'share' in navigator ? (
                      <button type="button" className="button secondary" onClick={() => void nativeShare()}>
                        Share…
                      </button>
                    ) : null}
                  </div>
                  <p className="share-status" role="status">
                    {shareStatus}
                  </p>
                  <p className="meta">Next Daily in {hoursMinutes(msUntilNextDaily())} (00:00 UTC).</p>
                </section>
              ) : null}

              <div className="actions-row">
                {isDaily ? (
                  <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope: selectedScope, start: 'new' })}>
                    Play a Classic round
                  </button>
                ) : isReview ? (
                  duePlaceCount(loadCards(), selectedScope) ? (
                    <button type="button" className="button primary" onClick={startRound}>
                      Review more ({Math.min(duePlaceCount(loadCards(), selectedScope), REVIEW_SIZE)})
                    </button>
                  ) : (
                    <button type="button" className="button primary" onClick={() => onNavigate({ name: 'classic', scope: selectedScope, start: 'new' })}>
                      Play a Classic round
                    </button>
                  )
                ) : isPinpoint ? (
                  <>
                    <button type="button" className="button primary" onClick={startRound}>
                      Play again
                    </button>
                    <button type="button" className="button secondary" onClick={resetToIntro}>
                      Change difficulty or region
                    </button>
                  </>
                ) : (
                  <button type="button" className="button primary" onClick={startRound}>
                    New Round
                  </button>
                )}
                {summary.results.some((item) => item.finalScore < STRONG_SCORE) ? (
                  <button type="button" className="button secondary" onClick={retryMisses}>
                    Practise {missCount(summary.results)} {missCount(summary.results) === 1 ? 'miss' : 'misses'} (unscored)
                  </button>
                ) : null}
                <button type="button" className="button secondary" onClick={() => switchScope(otherScope(selectedScope))}>
                  Play {scopeLabel(otherScope(selectedScope))}
                </button>
                <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'home', scope: selectedScope })}>
                  Home
                </button>
              </div>
            </>
          ) : null}
        </article>

        <aside className="card side-card" aria-label="Your progress">
          <h3>Your {scopeLabel(selectedScope)} progress</h3>
          <p>
            {progress.roundsPlayed === 0
              ? 'Finish a round to start tracking your strengths.'
              : strongest && weakest
                ? `Strongest: ${dimensionLabel(strongest.dimension)} (${formatScore(strongest.average)}). Work on: ${dimensionLabel(weakest.dimension)} (${formatScore(weakest.average)}).`
                : `Play a few more rounds to see your strongest and weakest skills.`}
          </p>

          <ul className="dimension-list">
            {dimensionAverages.map((item) => (
              <li key={item.dimension}>
                <div>
                  <strong>{dimensionLabel(item.dimension)}</strong>
                  <span>
                    {item.attempts} {item.attempts === 1 ? 'attempt' : 'attempts'}
                  </span>
                </div>
                <div className="dimension-score">
                  {item.average === null ? '–' : formatScore(item.average)}
                  <span className="meter" aria-hidden="true">
                    <span style={{ width: `${((item.average ?? 0) / ROUND_MAX) * 100}%` }} className={item.average === null ? '' : bandClass(item.average)} />
                  </span>
                </div>
              </li>
            ))}
          </ul>

          {progress.roundsPlayed > 0 && !inRound ? (
            confirmReset ? (
              <div className="actions-row">
                <button
                  type="button"
                  className="button secondary danger"
                  onClick={() => {
                    clearProgress(selectedScope);
                    setProgressByScope((previous) => ({ ...previous, [selectedScope]: loadProgress(selectedScope) }));
                    setConfirmReset(false);
                  }}
                >
                  Yes, reset
                </button>
                <button type="button" className="button secondary" onClick={() => setConfirmReset(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="text-button" onClick={() => setConfirmReset(true)}>
                Reset {scopeLabel(selectedScope)} progress
              </button>
            )
          ) : null}

          <div className="actions-row progress-file">
            <button type="button" className="text-button" onClick={downloadProgress}>
              Export progress
            </button>
            <label className="text-button">
              Import progress
              <input type="file" accept="application/json,.json" className="sr-only" onChange={uploadProgress} />
            </label>
          </div>
          {fileMessage ? (
            <p className="file-message" role="status">
              {fileMessage}
            </p>
          ) : null}

          <details className="data-note">
            <summary>About the data</summary>
            <p>{activeRegistry.dataNote}</p>
            <p>
              Boundaries: {activeRegistry.boundaryModel.replace(/\.+$/, '')}. {activeRegistry.units.length} units loaded. Map shapes are simplified for
              fast loading.
            </p>
          </details>
        </aside>
      </section>
    </main>
  );
};

export default App;
