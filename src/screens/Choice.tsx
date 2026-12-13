// Name It (Phase 3g, WM #10): a map highlights one place; pick its name from four. See engine/choice.ts
// for how the four are chosen fairly. 10 seconds a question (WM, 8 Dec 2026; was 20): a right name scores for the time left (5,000
// within the first second, then falling to 0), a wrong one or none scores 0 (WM, 7 Dec 2026). A pick is recognition, so it
// schedules Review gently and earns no Passport stamp.
import { ScoreLegend } from '../ui/ScoreLegend';
import { chinaDockAtTop } from '../lib/geo';
import { ScoreChip } from '../ui/ScoreChip';
import { scoreBand } from '../engine/scoring';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route, routeHash } from '../app/router';
import { placeToStudy } from '../engine/study';
import { SpotMap } from '../components/SpotMap';
import { buildChoiceRound, CHOICE_POINTS, ChoiceQuestion, choiceRoundSize, SPOT_FULL_SECONDS, SPOT_SECONDS, timedPoints } from '../engine/choice';
import type { LevelInfo } from '../engine/levels';
import { ALL_REGIONS, regionLabel } from '../engine/pinpoint';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { recordScoredRound } from '../store/progress';
import { recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { collectSpotXp, settleSpotPick } from '../store/spotLedger';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord, QuestionResult } from '../types';
import { useInRound } from '../ui/AppShell';
import { LevelProgress } from '../ui/LevelProgress';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { newRunId } from '../store/sharedRun';
import { SheetButton } from '../ui/Sheet';
import { HelpButton, SkipStart } from '../ui/StartScreen';
import { SpotTimer } from '../ui/SpotTimer';

type Props = { scope: GeoScope; region: string; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

const KEYS = ['1', '2', '3', '4'];
/** The "pick" when the time runs out: matches no place. */
const TIMED_OUT = '(time)';
/** How long "Ready" shows before question 1 when the start screen was skipped. */
const READY_MS = 1200;
const seconds = (ms: number): string => `${(Math.min(ms, SPOT_SECONDS * 1000) / 1000).toFixed(1)}\u00a0s`; // the unit never wraps away from its figure

export const Choice = ({ scope, region, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState<ChoiceQuestion[] | null>(null);
  const [index, setIndex] = useState(0);
  const [picks, setPicks] = useState<string[]>([]);
  // How long each pick took (ms), for its points.
  const [times, setTimes] = useState<number[]>([]);
  const [done, setDone] = useState(false);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [behind, setBehind] = useState(0);
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const rounds = useRef(0);
  const shownAt = useRef(0);
  const firstRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useInRound(Boolean(round) && !done);
  // For the beta's records of play: a new id each round (a round here isn't kept over a reload).
  const [roundId, setRoundId] = useState('');
  useRoundRecord(round && !done ? { roundId, mode: 'nameit', scope, questions: round.length, answered: picks.length } : null);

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
  const regionText = playRegion === ALL_REGIONS ? (scope === 'world' ? 'the whole world' : 'all of China') : regionLabel(playRegion, scope);
  const planned = registry ? choiceRoundSize(scope, registry.units, playRegion) : 0;

  // Started from Play with the start screen skipped: a "Ready" beat first, so the clock never starts unseen.
  const [countIn, setCountIn] = useState(false);
  useEffect(() => {
    if (!countIn) return undefined;
    const id = window.setTimeout(() => setCountIn(false), READY_MS);
    return () => window.clearTimeout(id);
  }, [countIn]);

  const start = (beat = false): void => {
    if (!registry) return;
    rounds.current += 1;
    setRoundId(newRunId());
    setRound(buildChoiceRound(scope, registry.units, seed + rounds.current * 7919, playRegion));
    setIndex(0);
    setPicks([]);
    setTimes([]);
    setDone(false);
    setXp(null);
    setCountIn(beat);
    shownAt.current = performance.now() + (beat ? READY_MS : 0);
  };

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current || !autoStart) return;
    autoStarted.current = true;
    start(true);
    window.history.replaceState(null, '', `#/choice/${scope}/${region}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);

  const question = round?.[index] ?? null;
  const target = question ? byId.get(question.unitId) ?? null : null;
  const picked = round ? picks[index] ?? null : null;
  const pointsAt = (i: number): number => (round && picks[i] === round[i]?.unitId ? timedPoints(times[i] ?? Infinity) : 0);
  const score = round ? picks.reduce((sum, _id, i) => sum + pointsAt(i), 0) : 0;

  useEffect(() => {
    if (done) headingRef.current?.focus();
    else if (picked) nextRef.current?.focus();
    else firstRef.current?.focus({ preventScroll: true });
  }, [round, index, picked, done]);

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
    const recorded = recordScoredRound(scope, questions, results, collected.roundXp, { scope, mode: 'choice', score: right, max: results.length, note: `${right} of ${results.length} right` });
    setXp(recorded);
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

  const total = round ? round.length * CHOICE_POINTS : 0;

  // The rules: behind "How it works" on the start screen and the ? in the round bar.
  const rules = (
    <>
      <p>
        A map fills in one {scope === 'world' ? 'country or territory' : 'province-level division'}; pick its name from four.{' '}
        {planned} questions, {SPOT_SECONDS} seconds each. A right name scores for the time left: {formatNumber(CHOICE_POINTS)} within{' '}
        {SPOT_FULL_SECONDS} second, then falling evenly to 0 at {SPOT_SECONDS} seconds (so {SPOT_SECONDS / 2} seconds earns{' '}
        {formatNumber(timedPoints(SPOT_SECONDS * 500))}). A wrong name,
        or none in time, scores 0. The four come from the same part of the map, and the answer is drawn from among them, so the
        odd one out is no more likely than the rest. Keys: 1 to 4.
      </p>
      {scope === 'china' ? <p>Hong Kong and Macau are left out: they’re too small to see on this map.</p> : null}
      <p>
        Picking from four helps you learn, so XP counts only right answers beyond what guessing would get, over all your
        rounds, and it earns no Passport stamps (those need a name or a pin).
      </p>
    </>
  );

  return (
    <main className={round && done ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar
          scope={scope}
          title="Name It"
          help={
            done ? undefined : (
              <HelpButton title="How Name It works" help="nameit" game="choice">
                {rules}
              </HelpButton>
            )
          }
        >
          <span>{done ? 'Done' : `${index + 1}/${round.length}`}</span>
          <span className="round-score points" data-one={score === 1 || undefined} aria-label={`Score ${formatNumber(score)} of ${formatNumber(total)}`}>
            {formatNumber(score)}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Name It · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      <section className="card quiz-card spot">
        {failed ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          <>
            <p className="eyebrow">{regionText}</p>
            <h2>Which place is filled in?</h2>
            <p>
              Pick its name from four. {planned} questions, {SPOT_SECONDS} seconds each: {formatNumber(CHOICE_POINTS)} for a right name
              within {SPOT_FULL_SECONDS} second, less the longer you take after that.
            </p>
            <SheetButton label="How it works" title="How Name It works" help="nameit">
              {rules}
            </SheetButton>
            {scope === 'china' && region !== ALL_REGIONS ? <p className="meta">China’s regions are too small for this game, so it plays all of China.</p> : null}
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => start()}>
                Play
              </button>
            </div>
            <SkipStart game="choice" />
          </>
        ) : done ? (
          <>
            <p className="eyebrow">
              Name It complete · {playRegion === ALL_REGIONS ? '' : `${regionLabel(playRegion, scope)} · `}
              {scope === 'world' ? 'World' : 'China'}
            </p>
            <h2 ref={headingRef} tabIndex={-1}>
              {formatNumber(score)} / {formatNumber(total)}{' '}
              <span className="summary-sub">
                {round.filter((q, i) => picks[i] === q.unitId).length} of {round.length} right
              </span>
            </h2>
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
            <ScoreLegend />
            <ol className="result-list" aria-label="Your answers: swipe for more" tabIndex={0}>
              {round.map((q, i) => {
                const answer = byId.get(q.unitId);
                const guess = byId.get(picks[i] ?? '');
                const right = picks[i] === q.unitId;
                const points = pointsAt(i);
                return (
                  <li key={q.unitId}>
                    <div className="result-main">
                      <a className="result-title" href={routeHash({ name: 'learn', scope, place: q.unitId })}>
                        {answer ? name(answer) : q.unitId}
                      </a>
                      <span className="result-answers">
                        {right ? (
                          `✓ Right in ${seconds(times[i] ?? 0)}`
                        ) : (
                          <>
                            {picks[i] === TIMED_OUT ? 'Time ran out' : guess ? name(guess) : '—'} → <strong>{answer ? name(answer) : q.unitId}</strong>
                          </>
                        )}
                      </span>
                    </div>
                    <ScoreChip score={points} />
                  </li>
                );
              })}
            </ol>
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => start()}>
                Play again
              </button>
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
            {/* On phones the feedback lies over the foot of the map, so nothing moves when it appears (Gate 3, R3-6). */}
            <div className="spot-stage">
              <SpotMap
                scope={scope}
                target={target}
                units={registry.units}
                context={context}
              />
              {countIn ? (
                <p className="spot-ready" role="status">
                  Ready
                </p>
              ) : null}
              {picked ? (
                <div className={scope === 'china' && chinaDockAtTop(target.geometry) ? 'answer-dock top' : 'answer-dock'}>
                  {/* The shared answer dock: Next first, then the feedback card with its score chip (as in Classic). */}
                  <div className="actions-row">
                    <button type="button" className="button primary" ref={nextRef} onClick={next}>
                      {index >= round.length - 1 ? 'See results' : 'Next question →'}
                    </button>
                  </div>
                  <section className={`feedback ${scoreBand(pointsAt(index))}`}>
                    <div className="feedback-row">
                      <ScoreChip score={pointsAt(index)} />
                      <p>
                        <strong>
                          {picked === target.id ? `Right: ${name(target)}, in ${seconds(times[index] ?? 0)}.` : picked === TIMED_OUT ? `Time’s up: it was ${name(target)}.` : picked && byId.get(picked) ? `That’s ${name(byId.get(picked)!)}. This is ${name(target)}.` : `This is ${name(target)}.`}
                        </strong>
                      </p>
                    </div>
                  </section>
                </div>
              ) : null}
            </div>
            {/* Always mounted, so the result is announced when it appears. */}
            <p className="sr-only" role="status">
              {picked
                ? picked === target.id
                  ? `Right: ${name(target)}, ${formatNumber(pointsAt(index))} points.`
                  : picked === TIMED_OUT
                    ? `Time’s up: it was ${name(target)}.`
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
                    className={`choice-option${state}${countIn ? ' waiting' : ''}`}
                    onClick={() => pick(id)}
                    aria-disabled={Boolean(picked) || countIn}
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
