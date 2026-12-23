// Name It (Phase 3g, WM #10): a map highlights one place; pick its name from four. See engine/choice.ts
// for how the four are chosen fairly. 10 seconds a question (WM, 8 Dec 2026; was 20): a right name scores for the time left (5,000
// within the first second, then falling to 0), a wrong one or none scores 0 (WM, 7 Dec 2026). A pick is recognition, so it
// schedules Review gently and earns no Passport stamp.
import { chinaDockAtTop } from '../lib/geo';
import { ScoreChip } from '../ui/ScoreChip';
import { MARK_MAX, markOf, marksBestKey, scoreBand } from '../engine/scoring';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AnswerRows } from '../app/AnswerRows';
import { GameScoringHelp } from '../app/ScoringHelp';
import { SummaryHead, SummaryMedals } from '../app/SummaryHead';
import { nameItScoring } from '../engine/gameScoring';
import { Route } from '../app/router';
import { placeToStudy } from '../engine/study';
import { SpotMap } from '../components/SpotMap';
import { buildChoiceRound, CHOICE_LEVELS, ChoiceLevel, choicePool, ChoiceQuestion, choiceRoundSize, SPOT_SECONDS, timedPoints } from '../engine/choice';
import type { LevelInfo } from '../engine/levels';
import { ALL_REGIONS, regionLabel, TIER_CHOICE, TIER_LABEL, tierLine } from '../engine/pinpoint';
import { areaLimit, inMeasure } from '../lib/measure';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { loadBest, loadSettings, recordScoredRound, recordBest, saveSettings } from '../store/progress';
import { recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { collectSpotXp, settleSpotPick } from '../store/spotLedger';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord, QuestionResult } from '../types';
import { useInRound } from '../ui/AppShell';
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
import { useMeasure } from '../ui/measure';

type Props = { scope: GeoScope; region: string; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

const KEYS = ['1', '2', '3', '4'];
/** The "pick" when the time runs out: matches no place. */
const TIMED_OUT = '(time)';
/** How long "Ready" shows before question 1 when the start screen was skipped. */
const READY_MS = 1200;
/** CSS px at the foot of China's map that China is drawn above: room for Next (the score card moves to the top for
 * a place in the south). */
const CHINA_FOOT_ROOM = 64;
const seconds = (ms: number): string => `${(Math.min(ms, SPOT_SECONDS * 1000) / 1000).toFixed(1)}\u00a0s`; // the unit never wraps away from its figure

/**
 * The level Name It was last played at, where it starts again. It has been kept only since the levels came (WM, 23 Dec
 * 2026): someone with a best from before them was playing what is now Most, and goes on with it until they choose.
 */
const lastLevel = (): ChoiceLevel => {
  const before = `nameit:world:${ALL_REGIONS}`;
  return loadSettings().nameLevel ?? ((loadBest(marksBestKey(before)) ?? loadBest(before)) === null ? 'easy' : 'medium');
};

/** Name It's setup, in the window before a round (WM, 23 Dec 2026): which countries, as in Pinpoint, less its All. */
const ChoiceSetup = ({ units, level, onChange }: { units: GeoUnitRecord[]; level: ChoiceLevel; onChange: (level: ChoiceLevel) => void }) => {
  const measure = useMeasure();
  return (
    <LevelChoice
      label={TIER_CHOICE.world}
      value={level}
      options={CHOICE_LEVELS.map((option) => [option, TIER_LABEL.world[option]])}
      says={inMeasure(tierLine('world', level, () => choicePool('world', units, level).length), measure, areaLimit)}
      onChange={(next) => next !== level && onChange(next)}
    />
  );
};

export const Choice = ({ scope, region, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState<ChoiceQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  // How long each pick took (ms), for its points.
  const [times, setTimes] = useState<number[]>([]);
  const [done, setDone] = useState(false);
  /** Which countries the round asks, and the next one will: the whole World only (see `levels`, below). */
  const [level, setLevel] = useState<ChoiceLevel>(lastLevel);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [behind, setBehind] = useState(0);
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const rounds = useRef(0);
  const shownAt = useRef(0);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  // Drawn behind the window that says how to play: the map stays covered and the clock doesn't run until Play.
  const [waiting, setWaiting] = useState(false);
  const [best, setBest] = useState<Best>({ best: null, isNew: false });
  /** The question whose time ran out because the player was away (a round, by its count, and the question in it). */
  const [away, setAway] = useState<string | null>(null);
  useInRound(Boolean(round) && !done);
  // For the beta's records of play: a new id each round (a round here isn't kept over a reload).
  const [roundId, setRoundId] = useState('');
  useRoundRecord(round && !done && !waiting ? { roundId, mode: 'nameit', scope, questions: round.length, answered: picks.length } : null);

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
  /** The whole World has levels to choose from. One region (from a public page's link) plays every place in it. */
  const levels = scope === 'world' && playRegion === ALL_REGIONS;

  // A round left under way (WM, 13 Dec 2026): kept for this tab, carried on from Play, where its tile says so.
  // A question left unanswered counts as time's up, so leaving can't be used to look a place up; so does one
  // on screen while the page is hidden a few seconds (WM, 20 Dec 2026).
  const saved = useMemo(() => (registry && !round ? readSavedChoice(scope, playRegion) : null), [registry, round, scope, playRegion]);
  useEffect(() => {
    if (!round || waiting) return; // not kept until Play is pressed
    writeSavedChoice(done ? null : { scope, region: playRegion, ...(levels ? { level } : {}), roundId, round, index, picks, times });
  }, [round, waiting, done, index, picks, times, scope, playRegion, levels, level, roundId]);
  const resume = (from: SavedChoice): void => {
    const nextPicks = [...from.picks];
    const nextTimes = [...from.times];
    if (!nextPicks[from.index]) {
      nextPicks[from.index] = TIMED_OUT;
      nextTimes[from.index] = SPOT_SECONDS * 1000;
      settleSpotPick(scope, false);
    }
    rounds.current += 1;
    setAway(from.picks[from.index] ? null : `${rounds.current}-${from.index}`);
    setRoundId(from.roundId);
    setLevel(from.level === 'easy' ? 'easy' : 'medium');
    setRound(from.round);
    setIndex(from.index);
    setPicks(nextPicks);
    setTimes(nextTimes);
    setDone(false);
    setXp(null);
    setCountIn(false);
    shownAt.current = performance.now();
  };

  // "Ready" for a beat, so the clock never starts unseen.
  const [countIn, setCountIn] = useState(false);
  useEffect(() => {
    if (!countIn) return undefined;
    const id = window.setTimeout(() => setCountIn(false), READY_MS);
    return () => window.clearTimeout(id);
  }, [countIn]);

  const start = (how: 'now' | 'beat' | 'held' = 'now', at: ChoiceLevel = level): void => {
    if (!registry) return;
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

  // Opened from Play: a round left under way carries on; otherwise a new one is drawn at once, held behind the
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
  /** Another level, in that window: a new round is drawn behind it, so Play begins what it says. */
  const changeLevel = (next: ChoiceLevel): void => {
    setLevel(next);
    start('held', next);
  };
  const playFromIntro = (): void => {
    if (levels) saveSettings({ nameLevel: level }); // it starts at this level next time
    shownAt.current = performance.now();
    setWaiting(false);
  };

  const question = round?.[index] ?? null;
  const target = question ? byId.get(question.unitId) ?? null : null;
  const picked = round ? picks[index] ?? null : null;
  const pointsAt = (i: number): number => (round && picks[i] === round[i]?.unitId ? timedPoints(times[i] ?? Infinity) : 0);
  /** The round in marks: each pick's, added. */
  const score = round ? picks.reduce((sum, _id, i) => sum + markOf(pointsAt(i)), 0) : 0;

  useEffect(() => {
    if (done) headingRef.current?.focus();
    else if (picked) nextRef.current?.focus();
    else firstRef.current?.focus({ preventScroll: true });
  }, [round, index, picked, done, waiting]);

  // Once per question, for an answer and for moving on: two presses in one moment (before React re-renders) would
  // otherwise answer twice or record the round twice (audit C-03, 13 Dec 2026). A new round is a new array.
  const answeredAt = useRef<{ round: unknown; index: number }>({ round: null, index: -1 });
  const movedAt = useRef<{ round: unknown; index: number }>({ round: null, index: -1 });
  const once = (step: { current: { round: unknown; index: number } }): boolean => {
    if (step.current.round === round && step.current.index === index) return false;
    step.current = { round, index };
    return true;
  };

  const answer = (id: string, ms: number): void => {
    if (!round || !once(answeredAt)) return;
    settleSpotPick(scope, id === round[index]?.unitId);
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
    if (!round || picked || ms < 350 || ms >= SPOT_SECONDS * 1000) return; // double-tap guard; too late
    answer(id, ms);
  };

  // Time's up: counted as a wrong pick, so waiting can't dodge one.
  const expire = (): void => {
    if (!round || picked || done) return;
    answer(TIMED_OUT, SPOT_SECONDS * 1000);
  };

  // Back after the page was hidden a while: a question still running is out of time, however much the clock shows.
  useBackAfterAway(() => {
    if (!round || picked || done || waiting || countIn) return;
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
        guessLabel: guess ? name(guess) : picks[i] === TIMED_OUT ? 'No answer in time' : '—',
        answerLabel: answer ? name(answer) : q.unitId,
        feedback: right ? 'Right' : 'Not this one',
        recognition: true,
      };
    });
    const collected = collectSpotXp(scope);
    const right = results.filter((r) => r.isCorrect).length;
    const recorded = recordScoredRound(scope, questions, results, collected.roundXp, { scope, mode: 'choice', score: right, max: results.length, marks: score, outOf: results.length * MARK_MAX, note: `${right} of ${results.length} right` });
    setXp(recorded);
    // The best in marks, afresh beside the old one in points, which is never converted. Most keeps the one from before
    // there were levels, when it was what every round asked.
    const result = recordBest(marksBestKey(`nameit:${scope}:${playRegion}${levels && level === 'easy' ? ':easy' : ''}`), score);
    setBest({ best: result.isNew ? score : result.previous, isNew: result.isNew && result.previous !== null });
    recordRound({ roundId, mode: 'nameit', scope, score: right, max: results.length, questions: results.length });
    setBehind(collected.behind);
    setDone(true);
    play('round');
  };

  const next = (): void => {
    if (!round || !picked || !once(movedAt)) return;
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
  /** How a question out of time is put. */
  const timeUp = away === `${rounds.current}-${index}` ? `You were away: time’s up. It was ${target ? name(target) : ''}.` : `Time’s up: it was ${target ? name(target) : ''}.`;

  /** A place in China's south: its score card lies over the top of the map, not the foot. */
  const southern = scope === 'china' && target ? chinaDockAtTop(target.geometry) : false;
  const feedbackCard =
    picked && target && round ? (
      <section className={`feedback ${scoreBand(pointsAt(index))}`}>
        <div className="feedback-row">
          <ScoreChip score={pointsAt(index)} />
          <p>
            <strong>
              {picked === target.id ? `Right: ${name(target)}, in ${seconds(times[index] ?? 0)}.` : picked === TIMED_OUT ? timeUp : picked && byId.get(picked) ? `That’s ${name(byId.get(picked)!)}. This is ${name(target)}.` : `This is ${name(target)}.`}
            </strong>
          </p>
        </div>
      </section>
    ) : null;
  const nextRow = round ? (
    <div className="actions-row">
      <button type="button" className="button primary" ref={nextRef} {...onPress(next)}>
        {index >= round.length - 1 ? 'See results' : 'Next question →'}
      </button>
    </div>
  ) : null;

  return (
    <main className={round && done ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar
          scope={scope}
          title={levels ? <>Name It <span className="round-scope">· {TIER_LABEL.world[level]}</span></> : 'Name It'}
          help={done ? undefined : <HelpButton how={howNameIt(scope, playRegion)} help="nameit" skip="choice" />}
          leave={
            done
              ? undefined
              : {
                  onQuit: () => {
                    writeSavedChoice(null);
                    onNavigate({ name: 'home', scope });
                  },
                  note: `${LEAVE_NOTE} If you save and leave, the question you’re on counts as time’s up.`,
                }
          }
        >
          <span>{done ? 'Done' : `${index + 1}/${round.length}`}</span>
          <span className="round-score marks" data-one={score === 1 || undefined} aria-label={`${score} out of ${total} so far`}>
            {score}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Name It · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      {waiting ? (
        <GameIntro
          how={howNameIt(scope, playRegion)}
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
              Name It complete · {levels ? `${TIER_LABEL.world[level]} · ` : playRegion === ALL_REGIONS ? '' : `${regionLabel(playRegion, scope)} · `}
              {scope === 'world' ? 'World' : 'China'}
            </p>
            <SummaryHead headingRef={headingRef} marks={score} most={total} end={`${round.filter((q, i) => picks[i] === q.unitId).length} of ${round.length} right`} />
            <SummaryMedals medals={round.map((_q, i) => scoreBand(pointsAt(i)))}>
              <GameScoringHelp lines={nameItScoring()} />
            </SummaryMedals>
            <BestLine best={best} setup={scope === 'world'} />
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            {behind > 0 ? (
              // XP comes once the balance passes its best: more than `behind` right picks in a row (Gate 3, R4-4).
              <div className="meta xp-catch-up">
                {formatNumber(Math.floor(behind) + 1)} right {Math.floor(behind) + 1 === 1 ? 'pick' : 'picks'} in a row to earn XP again.{' '}
                <SheetButton label="Why?" title="How Name It XP works" help="nameit-xp">
                  <p>
                    Name It XP is for right picks beyond what guessing would get, counted over all your rounds: each wrong pick takes
                    back half a right one{xp && xp.gained > 0 ? ' (the XP on the summary is from earlier right picks)' : ''}. From here,{' '}
                    {formatNumber(Math.floor(behind) + 1)} right {Math.floor(behind) + 1 === 1 ? 'pick' : 'picks'} in a row will start
                    earning XP again.
                  </p>
                </SheetButton>
              </div>
            ) : null}
            <AnswerRows
              scope={scope}
              rows={round.map((q, i) => {
                const answer = byId.get(q.unitId);
                const guess = byId.get(picks[i] ?? '');
                const place = answer ? name(answer) : q.unitId;
                const right = picks[i] === q.unitId;
                const took = seconds(times[i] ?? 0);
                return {
                  key: q.unitId,
                  lead: place,
                  rest: right ? took : guess ? `not ${name(guess)}` : 'time ran out',
                  score: pointsAt(i),
                  headline: right ? `Right in ${took}.` : guess ? 'Wrong.' : 'Time ran out.',
                  facts: [...(!right && guess ? [['You said', name(guess)] as [string, string]] : []), ['Answer', place]],
                  place: answer ? { id: answer.id, name: place } : undefined,
                };
              })}
            />
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => start()}>
                Play again
              </button>
              {levels ? (
                // Back to the window, whether or not its box says to skip it: the way to the other level, as in Pinpoint.
                <button type="button" className="button secondary" onClick={() => start('held')}>
                  Change setup
                </button>
              ) : null}
              {(() => {
                const id = placeToStudy(round, (q) => q.unitId, (_q, i) => pointsAt(i));
                const unit = id ? byId.get(id) : undefined;
                return unit ? (
                  <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope, place: unit.id })}>
                    Study {name(unit)}
                  </button>
                ) : null;
              })()}
            </div>
          </>
        ) : question && target ? (
          <>
            <h2 className="spot-question">Which {scope === 'world' ? 'place' : 'division'} is filled in?</h2>
            <SpotTimer
              key={`${rounds.current}-${index}`}
              startedAt={shownAt.current}
              seconds={SPOT_SECONDS}
              stoppedAfter={picked ? (times[index] ?? SPOT_SECONDS * 1000) : null}
              onExpire={expire}
            />
            {/* On phones the feedback lies over the map, so nothing moves when it appears (Gate 3, R3-6). */}
            <div className="spot-stage">
              <SpotMap
                scope={scope}
                target={target}
                units={registry.units}
                context={context}
                footRoom={scope === 'china' ? CHINA_FOOT_ROOM : 0}
              />
              {countIn || waiting ? (
                <p className="spot-ready" role="status">
                  {countIn ? 'Ready' : ''}
                </p>
              ) : null}
              {picked ? (
                scope === 'china' ? (
                  // China: Next always lies at the map's foot, just above the names; the score card lies over the
                  // top of the map for a place in the south, so the revealed place stays in view (WM, 21 Dec 2026).
                  <>
                    {southern ? <div className="answer-dock top">{feedbackCard}</div> : null}
                    <div className="answer-dock">
                      {southern ? null : feedbackCard}
                      {nextRow}
                    </div>
                  </>
                ) : (
                  // The shared answer dock: Next first, then the feedback card with its score chip (as in Classic).
                  <div className="answer-dock">
                    {nextRow}
                    {feedbackCard}
                  </div>
                )
              ) : null}
            </div>
            {/* Always mounted, so the result is announced when it appears. */}
            <p className="sr-only" role="status">
              {picked
                ? picked === target.id
                  ? `Right: ${name(target)}, ${markOf(pointsAt(index))} out of ${MARK_MAX}.`
                  : picked === TIMED_OUT
                    ? timeUp
                    : `Not this one: it was ${name(target)}.`
                : ''}
            </p>
            <div className="choice-options" role="group" aria-label="Four names: pick one">
              {question.options.map((id, i) => {
                const unit = byId.get(id);
                if (!unit) return null;
                const state = picked ? (id === target.id ? ' right' : id === picked ? ' wrong' : '') : '';
                return (
                  <button
                    key={id}
                    type="button"
                    ref={i === 0 ? firstRef : undefined}
                    className={`choice-option${state}${countIn || waiting ? ' waiting' : ''}`}
                    {...onPress(() => pick(id))}
                    aria-disabled={Boolean(picked) || countIn || waiting}
                    aria-keyshortcuts={KEYS[i]}
                  >
                    <span className="choice-key" aria-hidden="true">
                      {KEYS[i]}
                    </span>
                    {/* The longest names ("Central African Republic") are set smaller, so every name fits the
                        two lines each button keeps (no button, and so no map, changes height). */}
                    <span className={name(unit).length > 22 ? 'long-name' : undefined}>
                      {name(unit)}
                      {unit.nameLocal ? (
                        <span lang="zh-Hans" className="cjk">
                          {' '}
                          {shortChineseName(unit.nameLocal)}
                        </span>
                      ) : null}
                    </span>
                    {/* A fixed slot, so a mark never rewraps the name and moves the buttons (Gate 3, R4-5). */}
                    {picked && id === target.id ? (
                      <span className="choice-mark" aria-label="the right answer">
                        ✓
                      </span>
                    ) : picked && id === picked ? (
                      <span className="choice-mark" aria-label="your pick">
                        ✕
                      </span>
                    ) : (
                      <span className="choice-mark" aria-hidden="true" />
                    )}
                  </button>
                );
              })}
            </div>
          </>
        ) : null}
      </section>
    </main>
  );
};
