// Silhouette: five mystery outlines per round, up to six guesses each. Wrong guesses show distance, an
// arrow from the mystery place towards the guess, and proximity. A wrong guess that shares a land border with
// the mystery place is also outlined beside it (unnamed); any other guess adds no outline. The reveal shows the place on a small globe.
import { ScoreLegend } from '../ui/ScoreLegend';
import { ScoreChip } from '../ui/ScoreChip';
import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { Route, routeHash } from '../app/router';
import { placeToStudy } from '../engine/study';
import { OutlinePreview } from '../components/OutlinePreview';
import { buildRoundQuestions } from '../engine/picker';
import { ROUND_MAX, scoreBand } from '../engine/scoring';
import { evaluateSilhouetteGuess, findPlace, GuessFeedback, MAX_GUESSES, guessedNeighbours, landNeighbours, silhouetteScore } from '../engine/silhouette';
import { answerFieldLabel } from '../app/roundHelpers';
import { FactsFile, loadFacts } from '../data/facts';
import { unitSrsWeight } from '../engine/srs';
import type { LevelInfo } from '../engine/levels';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { loadCards, recordScoredRound } from '../store/progress';
import { recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { GeoRegistryBundle, GeoScope, GeoUnitRecord, QuestionResult } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { advanceRun, latestRun, newRunId, publishRun, Versioned } from '../store/sharedRun';
import { NewStamps } from '../ui/NewStamps';
import { MiniGlobe } from './MiniGlobe';
import { useInRound } from '../ui/AppShell';
import { RoundBar } from '../ui/RoundBar';
import { NamePicker, PickerOption } from '../ui/NamePicker';
import { play } from '../ui/sound';
import { SheetButton } from '../ui/Sheet';
import { HelpButton, SkipStart } from '../ui/StartScreen';

/** The middle of the smallest circle that holds all of China. */
const CHINA_MIDDLE = { lng: 104, lat: 40 };

const ROUND = 5;
const SAVE_KEY = 'geofusion-silhouette-round';

type Item = { unitId: string; guesses: string[]; done: boolean };
/** Shared with other tabs through sharedRun (R9-2). */
type Saved = Versioned & { scope: GeoScope; items: Item[]; index: number };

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

type Props = { scope: GeoScope; autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Silhouette = ({ scope, autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState<Saved | null>(null);
  const [savedForResume, setSavedForResume] = useState<Saved | null>(() => readSaved(scope));
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo; newStamps?: string[] } | null>(null);
  const [seed] = useState(() => Date.now() % 2_147_483_647);
  const roundCount = useRef(0);
  const inputRef = useRef<HTMLButtonElement | null>(null);
  const nextRef = useRef<HTMLButtonElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);

  const [facts, setFacts] = useState<FactsFile | null>(null);
  useEffect(() => {
    let alive = true;
    loadRegistry(scope)
      .then((bundle) => alive && setRegistry(bundle))
      .catch(() => alive && setFailed(true));
    // The neighbour clues need the border graph; without it the round still plays, with no clue outlines.
    loadFacts(scope)
      .then((file) => alive && setFacts(file))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [scope]);

  const byId = useMemo(() => new Map((registry?.units ?? []).map((unit) => [unit.id, unit])), [registry]);
  const label = (unit: GeoUnitRecord): string => shortEnglishName(unit.name);

  const start = (): void => {
    if (!registry) return;
    const cards = loadCards();
    roundCount.current += 1;
    const questions = buildRoundQuestions(
      scope,
      registry.units,
      Array.from({ length: ROUND }, () => 'outline' as const),
      seed + roundCount.current * 7919 + 53,
      new Set(round?.items.map((i) => i.unitId) ?? []),
      {},
      (unitId) => unitSrsWeight(cards, scope, unitId),
    );
    const next: Saved = { runId: newRunId(), v: 0, scope, items: questions.map((q) => ({ unitId: q.unit.id, guesses: [], done: false })), index: 0 };
    publishRun(next);
    setRound(next);
    setXp(null);
    setShowSummary(false);
    setSavedForResume(null);
    writeSaved(next);
  };

  // Home's Play (or a refresh with a round in progress) starts without another tap.
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current || !autoStart) return;
    autoStarted.current = true;
    if (autoStart === 'resume' && savedForResume) setRound(((r) => (r.gone ? null : r))(latestRun(savedForResume)));
    else if (!savedForResume) start(); // a round under way is never thrown away unasked: the start screen offers it
    window.history.replaceState(null, '', `#/silhouette/${scope}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);

  const item = round ? round.items[round.index] : null;
  const target = item ? byId.get(item.unitId) ?? null : null;
  const feedback: GuessFeedback[] = useMemo(
    () =>
      item && target
        ? item.guesses.map((id) => byId.get(id)).filter((u): u is GeoUnitRecord => Boolean(u)).map((g) => evaluateSilhouetteGuess(scope, target, g))
        : [],
    [item, target, byId, scope],
  );
  const solved = feedback.some((f) => f.correct);
  // Phase 3e′: a wrong guess that borders the mystery place is outlined beside it (unnamed); nothing else is.
  const neighbours = useMemo(() => {
    if (!target || !registry || !facts) return [];
    const links = facts.units.find((u) => u.id === target.id)?.neighbours ?? [];
    return landNeighbours(target, links, registry.units);
  }, [target, registry, facts]);
  const clues = useMemo(() => guessedNeighbours(neighbours, item?.guesses ?? []), [neighbours, item]);
  // A neighbour is drawn whole, not as its outline frame (mainland France): the part that is near is what
  // made it a neighbour (Martinique beside Dominica), and the frame clips the rest (WM, 7 Dec 2026).
  const clueShapes = useMemo(() => clues.map((c) => c.unit.geometry), [clues]);
  const finishedItem = Boolean(item?.done);
  // The summary waits for "See results", so the last outline gets its reveal too (Gate 2, R5-3).
  const [showSummary, setShowSummary] = useState(false);
  const roundDone = Boolean(round && round.items.every((i) => i.done)) && showSummary;
  useInRound(Boolean(round) && !roundDone);
  const answered = round ? round.items.filter((i) => i.done).length : 0;
  useRoundRecord(round && answered < round.items.length ? { roundId: round.runId, mode: 'silhouette', scope, questions: round.items.length, answered } : null);

  const itemScore = (it: Item): number => {
    const t = byId.get(it.unitId);
    const solvedAt = t ? it.guesses.indexOf(t.id) : -1;
    return silhouetteScore(solvedAt + 1, solvedAt >= 0);
  };

  // Focus: the input on a new outline, Next once it is decided, the heading on the summary.
  useEffect(() => {
    if (roundDone) headingRef.current?.focus();
    else if (finishedItem) nextRef.current?.focus();
    else inputRef.current?.focus({ preventScroll: true });
  }, [round?.index, finishedItem, roundDone]);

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

  const guess = (event: FormEvent): void => {
    event.preventDefault();
    if (!round || !item || !target || finishedItem || !registry) return;
    if (behind()) return;
    const place = findPlace(text, registry.units);
    if (!place) {
      setError(text.trim() ? `“${text.trim()}” isn’t one of the places in this quiz. Pick one from the list.` : 'Choose a place first.');
      return;
    }
    if (item.guesses.includes(place.id)) {
      setError(`You already guessed ${label(place)}.`);
      return;
    }
    setError('');
    setText('');
    const guesses = [...item.guesses, place.id];
    const done = place.id === target.id || guesses.length >= MAX_GUESSES;
    const items = round.items.map((it, i) => (i === round.index ? { ...it, guesses, done } : it));
    // Solved: the score's band. A wrong guess: the miss sound (the clue map shows where it was).
    if (place.id === target.id) play(scoreBand(silhouetteScore(guesses.length, true)));
    else play('miss');
    const next = update({ items, index: round.index });
    if (items.every((i) => i.done)) finishRound(next);
  };

  const giveUp = (): void => {
    if (!round || !item || finishedItem) return;
    if (behind()) return;
    const items = round.items.map((it, i) => (i === round.index ? { ...it, done: true } : it));
    const next = update({ items, index: round.index });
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
        guessLabel: `${it.guesses.length} ${it.guesses.length === 1 ? 'guess' : 'guesses'}`,
        answerLabel: t ? label(t) : it.unitId,
        feedback: '',
      };
    });
    const points = results.reduce((sum, r) => sum + r.finalScore, 0);
    setXp(recordScoredRound(scope, questions, results, undefined, { scope, mode: 'silhouette', score: points, max: results.length * ROUND_MAX }));
    recordRound({ roundId: finished.runId, mode: 'silhouette', scope, score: points, max: results.length * ROUND_MAX, questions: results.length });
  };

  const total = round ? round.items.reduce((sum, it) => sum + (it.done ? itemScore(it) : 0), 0) : 0;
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

  // The rules: behind "How it works" on the start screen and the ? in the round bar.
  const rules = (
    <>
      <p>
        Five mystery outlines. Each wrong guess tells you how far it is from the mystery place, how close you are (%),
        and where your guess lies from it: the arrow points from the mystery place towards your guess, as on a world
        map, going the shorter way round (from the USA, Japan is west, across the Pacific). If your guess shares a land
        border with the mystery place, its outline is added beside the shape (unnamed); a guess that doesn’t border it
        adds no outline, so islands never get any.
        {` ${formatNumber(ROUND_MAX)} for a first-guess solve, ${formatNumber(800)} less for each extra guess; not solved in six scores 0.`}
      </p>
    </>
  );

  return (
    <main className={roundDone ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar
          scope={scope}
          title="Silhouette"
          help={
            roundDone ? undefined : (
              <HelpButton title="How Silhouette works" help="silhouette" game="silhouette">
                {rules}
              </HelpButton>
            )
          }
        >
          {roundDone ? (
            <span>Done</span>
          ) : (
            <span>
              {round.index + 1}/{round.items.length}
            </span>
          )}
          <span className="round-score points" data-one={total === 1 || undefined} aria-label={`Score ${formatNumber(total)} of ${formatNumber(round.items.length * ROUND_MAX)}`}>
            {formatNumber(total)}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Silhouette · {scope === 'world' ? 'World' : 'China'}</h1>
      )}

      <section className="card quiz-card silhouette">
        {failed ? (
          <p role="alert">Couldn’t load the maps. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          <>
            <h2>Name the shape in six guesses</h2>
            <p>{`${formatNumber(ROUND_MAX)} for a first-guess solve, ${formatNumber(800)} less for each extra guess.`}</p>
            <SheetButton label="How it works" title="How Silhouette works" help="silhouette">
              {rules}
            </SheetButton>
            <div className="actions-row">
              {savedForResume ? (
                <button type="button" className="button primary" onClick={() => setRound(((r) => (r.gone ? null : r))(latestRun(savedForResume)))}>
                  Resume (outline {savedForResume.index + 1} of {savedForResume.items.length})
                </button>
              ) : null}
              <button type="button" className={savedForResume ? 'button secondary' : 'button primary'} onClick={start}>
                {savedForResume ? 'Start a new round' : 'Play'}
              </button>
            </div>
            <SkipStart game="silhouette" />
          </>
        ) : roundDone ? (
          <>
            <p className="eyebrow">Silhouette complete · {scope === 'world' ? 'World' : 'China'}</p>
            <h2 ref={headingRef} tabIndex={-1}>
              {formatNumber(total)} / {formatNumber(round.items.length * ROUND_MAX)}{' '}
              <span className="summary-sub">
                {round.items.filter((it) => itemScore(it) > 0).length} of {round.items.length} solved
              </span>
            </h2>
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
                {xp?.newStamps?.length && registry ? (
                  <NewStamps scope={scope} names={xp.newStamps.map((id) => shortEnglishName(registry.units.find((u) => u.id === id)?.name ?? id))} />
                ) : null}
            <ScoreLegend />
            <ol className="result-list" aria-label="Your answers: swipe for more" tabIndex={0}>
              {round.items.map((it) => {
                const t = byId.get(it.unitId);
                const score = itemScore(it);
                const solvedAt = t ? it.guesses.indexOf(t.id) + 1 : 0;
                return (
                  <li key={it.unitId}>
                    <div className="result-main">
                      <a className="result-title" href={routeHash({ name: 'learn', scope, place: it.unitId })}>
                        {t ? label(t) : it.unitId}
                      </a>
                      <span className="result-answers">
                        {/* As every game's answer card: ✓ when right, else your last guess → the answer. */}
                        {solvedAt ? (
                          `✓ Solved in ${solvedAt} ${solvedAt === 1 ? 'guess' : 'guesses'}`
                        ) : (
                          <>
                            {it.guesses.length ? (byId.get(it.guesses[it.guesses.length - 1]) ? label(byId.get(it.guesses[it.guesses.length - 1])!) : '—') : 'No guess'} →{' '}
                            <strong>{t ? label(t) : it.unitId}</strong>
                          </>
                        )}
                      </span>
                    </div>
                    <ScoreChip score={score} />
                  </li>
                );
              })}
            </ol>
            <div className="actions-row">
              <button type="button" className="button primary" onClick={start}>
                Play again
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
            <div className="pair-head silhouette-head">
              <p className="eyebrow">
                {/* Never counts backwards: solved, it stays on the guess that solved it; given up, on the guess it was at. */}
                {/* One form throughout, so the tag (and the question beside it) never changes width at the answer. */}
                {`Guess ${Math.max(1, Math.min(finishedItem && solved ? item.guesses.length : item.guesses.length + 1, MAX_GUESSES))} of ${MAX_GUESSES}`}
              </p>
              <h2>Which {unitWord(scope)} is this?</h2>
            </div>
            <OutlinePreview
              geometry={target.outlineGeometry ?? target.geometry}
              around={clueShapes}
              label={`Outline of the mystery ${unitWord(scope)}${clues.length ? `, filled, with ${clues.length} unnamed ${clues.length === 1 ? 'neighbour' : 'neighbours'} in outline` : ''}`}
            />

            {/* Always mounted, so each clue (or the result) is announced as it changes. */}
            <p className="sr-only" role="status">
              {(() => {
                const last = feedback[feedback.length - 1];
                if (!last) return finishedItem ? `It was ${label(target)}.` : '';
                if (last.correct) return `${label(last.unit)}: right. Solved in ${item.guesses.length} ${item.guesses.length === 1 ? 'guess' : 'guesses'}, ${formatNumber(itemScore(item))} points.`;
                const clue = `${label(last.unit)} is ${formatNumber(Math.round(last.distanceKm))} km to the ${last.direction} of the mystery place, ${last.proximity}% proximity.`;
                return finishedItem
                  ? `${clue} It was ${label(target)}.`
                  : `${clue}${clues.some((c) => c.unit.id === last.unit.id) ? ' It borders the mystery place: its outline is shown beside it.' : ''} Guess ${item.guesses.length + 1} of ${MAX_GUESSES}.`;
              })()}
            </p>
            {feedback.length ? (
              // Phones show the guesses as compact chips; the table (still read by screen readers) on wider screens.
              <ul className="guess-chips" aria-hidden="true">
                {feedback.map((f) => (
                  <li key={f.unit.id} className={f.correct ? 'guess-chip correct' : 'guess-chip'}>
                    <strong>{label(f.unit)}</strong>{' '}
                    {f.correct ? (
                      '✓'
                    ) : (
                      <>
                        {formatNumber(Math.round(f.distanceKm))} km <span className="arrow">{f.arrow}</span> {f.proximity}%
                      </>
                    )}
                  </li>
                ))}
              </ul>
            ) : null}
            {feedback.length ? (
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
                      <td>{f.correct ? '–' : `${formatNumber(Math.round(f.distanceKm))} km`}</td>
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
            ) : null}
            {feedback.some((f) => !f.correct) ? (
              <p className="meta guess-key" aria-hidden="true">
                Arrows point from the mystery place towards your guess, as on a world map.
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
                <section className={`feedback ${solved ? scoreBand(itemScore(item)) : 'miss'}`}>
                  <div className="feedback-row">
                  <ScoreChip score={solved ? itemScore(item) : 0} />
                  <p>
                    <strong>
                      {solved
                        ? `${label(target)}: solved in ${item.guesses.length} ${item.guesses.length === 1 ? 'guess' : 'guesses'}.`
                        : feedback.length >= MAX_GUESSES
                          ? `That’s ${label(feedback[feedback.length - 1].unit)}. This is ${label(target)}.`
                          : `This is ${label(target)}.`}
                    </strong>
                    {target.nameLocal ? (
                      <span lang="zh-Hans" className="cjk">
                        {' '}
                        {shortChineseName(target.nameLocal)}
                      </span>
                    ) : null}
                  </p>
                  </div>
                  <div className="reveal-row">
                    {/* China: the whole country, in the middle and twice as big, with the place marked (WM, 11 Dec 2026). */}
                    <MiniGlobe
                      scope={scope}
                      targetId={target.id}
                      centre={scope === 'china' ? CHINA_MIDDLE : target.labelPoint}
                      zoom={scope === 'china' ? 2 : 1}
                    />
                    <p className="reveal-fact">
                      Capital <strong>{target.capitalPrimary}</strong> · <strong>{formatNumber(target.areaKm2.value)}</strong>{'\u00a0'}km²
                    </p>
                  </div>
                </section>
              </>
            ) : (
              <form className="guess-form" onSubmit={guess} noValidate>
                <NamePicker
                  fieldLabel={answerFieldLabel('outline', scope)}
                  title="Which country is it?"
                  options={options}
                  value={text}
                  used={used}
                  buttonRef={inputRef}
                  describedBy="silhouette-error"
                  invalid={Boolean(error)}
                  onPick={(name) => {
                    setText(name);
                    setError('');
                  }}
                />
                <p id="silhouette-error" className="error-text" role="alert">
                  {error}
                </p>
                <div className="actions-row">
                  <button type="submit" className="button primary">
                    Guess
                  </button>
                  <button type="button" className="button secondary give-up" onClick={giveUp}>
                    Give up
                  </button>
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
