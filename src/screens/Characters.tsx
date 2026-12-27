import './results.css'; // the setup card and its tiles, as Pinpoint's
// Characters (China only): ten places to find on the map (two tries), each given by its Chinese name
// or by a one-character short name (简称) alone. Rules: engine/characters.ts.
import { ScoreChip } from '../ui/ScoreChip';
import { type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { AnswerRows } from '../app/AnswerRows';
import { GameScoringHelp } from '../app/ScoringHelp';
import { SummaryHead, SummaryMedals } from '../app/SummaryHead';
import { charactersScoring } from '../engine/gameScoring';
import { Route } from '../app/router';
import { placeToStudy } from '../engine/study';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { describePosition } from '../surfaces/describe';
import { abbreviationFor, buildCharacterRound, CharacterLevel, characterScore, MAP_TRIES } from '../engine/characters';
import { CharacterItem, missCount, replaceCharacter } from '../engine/redeal';
import { useBackAfterAway } from '../app/useBackAfterAway';
import { answersXp, answersXpNote, type LevelInfo } from '../engine/levels';
import { clickedPlace, resolveClick } from '../engine/questions';
import { MARK_MAX, markOf, marksBestKey, marksOf, ROUND_MAX, scoreBand } from '../engine/scoring';
import { chinaDockAtTop } from '../lib/geo';
import { loadRegistry } from '../lib/registry';
import { shortEnglishName } from '../lib/strings';
import { awardPracticeXp, loadSettings, recordBest, saveSettings } from '../store/progress';
import { answerCount, holdAnswer } from '../beta/answers';
import { medalsWon, recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { GeoRegistryBundle, GeoUnitRecord, Point } from '../types';
import { LevelChoice } from '../ui/LevelChoice';
import { LevelProgress } from '../ui/LevelProgress';
import { latestRun, newRunId, publishRun, advanceRun, Versioned } from '../store/sharedRun';
import { useInRound } from '../ui/AppShell';
import { LEAVE_NOTE } from '../ui/LeaveRound';
import { BestLine } from '../ui/BestLine';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { appWidth } from '../ui/column';
import { howCharacters } from '../app/howToPlay';
import { GameIntro, HelpButton, skipsStart } from '../ui/StartScreen';

const SAVE_KEY = 'geofusion-characters-round';

/** `misses`: wrong map clicks, as the place clicked (null = outside every place). */
type Item = CharacterItem;
/** Shared with other tabs through sharedRun (R9-2); `recorded` once XP and best are in. `shown`: its question has
 * been on screen (rounds saved before the rule below lack it). `dropped`: questions replaced after being left
 * unanswered. */
type Saved = Versioned & { level: CharacterLevel; items: Item[]; index: number; recorded?: boolean; shown?: boolean; dropped?: string[] };

const readSaved = (): Saved | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
    // Rounds saved in an older format (ten questions, before there were levels) are dropped.
    if (!saved || typeof saved.runId !== 'string' || !Array.isArray(saved.items) || !saved.items.length) return null;
    if (saved.level !== 'easy' && saved.level !== 'advanced') return null;
    // Another tab may have moved this run on (or finished it): resume from the newest state.
    const newest = latestRun(saved);
    return newest.gone || newest.index >= newest.items.length ? null : newest;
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

/** Question over: found, or out of tries. */
const mapDone = (item: Item): boolean => item.found || missCount(item) >= MAP_TRIES;
const itemDone = mapDone;
const itemScore = (item: Item): number => characterScore(missCount(item) + 1, item.found);

// A best for each level, out of ten questions (WM, 11 Dec 2026). Bests from the five-question rounds of 11 Dec
// ('characters:china:easy', ':advanced') aren't carried over: they were out of half as much.
/** Sea at the foot of the map (px), with China drawn above it: room for Next. */
const NEXT_ROOM = 64;
/** On a phone, the height round the map: the round bar and question above it; the zoom strip, the line for a miss
 * and the card's padding below it. */
const PHONE_CHROME = 232;
/** On a phone, the question's height on one line (px); more is taken from the map. */
const PROMPT_LINE = 29;
/** A press on Next this soon is the tap that answered, or the second half of a double tap: Next has just come up under
 * the finger. Taken for a press, it left the answer unseen. */
const DOUBLE_TAP_MS = 350;
const BEST_KEY = (level: CharacterLevel): string => `characters:china:${level}:10`;
const LEVELS: CharacterLevel[] = ['easy', 'advanced'];
/** What is asked, never how hard it is (WM, 23 Dec 2026; they were Easy and Advanced). */
const LEVEL_LABEL: Record<CharacterLevel, string> = { easy: 'Full names', advanced: 'Short names' };
const LEVEL_LINE: Record<CharacterLevel, string> = { easy: 'In full: 吉林省.', advanced: 'One character: 吉.' };

type Props = { autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Characters = ({ autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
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
  const [level, setLevel] = useState<CharacterLevel>(() => loadSettings().charLevel ?? 'easy');
  const [round, setRound] = useState<Saved | null>(null);
  const [savedForResume, setSavedForResume] = useState<Saved | null>(() => readSaved());
  const [pin, setPin] = useState<Point | null>(null);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [best, setBest] = useState<{ best: number | null; isNew: boolean }>({ best: null, isNew: false });
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const stepRef = useRef<HTMLDivElement | null>(null);
  const promptRef = useRef<HTMLHeadingElement | null>(null);
  const cardRef = useRef<HTMLElement | null>(null);
  const lastClick = useRef(0);
  const recorded = useRef(false);
  /** The place asked in place of one left unanswered. */
  const [away, setAway] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    loadRegistry('china')
      .then((bundle) => alive && setRegistry(bundle))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, []);

  const byId = useMemo(() => new Map((registry?.units ?? []).map((u) => [u.id, u])), [registry]);

  /** Applies a change as the run's next version, shared with other tabs. */
  const update = (change: Partial<Pick<Saved, 'items' | 'index' | 'recorded'>>): void => {
    const next = advanceRun(round!, change);
    setRound(next);
    writeSaved(next);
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
    if (newest.recorded) recorded.current = true;
    setRound(newest);
    writeSaved(newest);
    return true;
  };

  const start = (level: CharacterLevel): void => {
    if (!registry) return;
    const items = buildCharacterRound(registry.units, Date.now() % 2_147_483_647, level).map((q) => ({ ...q, misses: [], found: false }));
    recorded.current = false;
    saveSettings({ charLevel: level });
    const fresh: Saved = { runId: newRunId(), v: 0, level, items, index: 0, shown: true };
    publishRun(fresh);
    setRound(fresh);
    writeSaved(fresh);
    setSavedForResume(null);
    setPin(null);
    setXp(null);
    setAway(null);
  };
  /**
   * The player is back to a saved or running round: a question still waiting for its answer is replaced, and the
   * tries used on it stay used (WM, 20 Dec 2026). The change goes through the shared record, so another tab with
   * this round gets the new question too. `note`: say why it changed.
   */
  const comeBack = (from: Saved, note = true): void => {
    const current = from.items[from.index];
    if (!registry || !current || mapDone(current) || !from.shown) {
      // It is on screen from here on.
      const seen = { ...from, shown: true };
      setRound(seen);
      writeSaved(seen);
      return;
    }
    const change = replaceCharacter(registry.units, from.level, from.items, from.index, from.dropped ?? [], Date.now() % 2_147_483_647);
    const next = advanceRun(from, change);
    setRound(next);
    writeSaved(next);
    setPin(null);
    setAway(note ? next.items[next.index].unitId : null);
  };
  const resume = (): void => {
    if (!savedForResume) return;
    const newest = latestRun(savedForResume);
    if (newest.gone) {
      setSavedForResume(null);
      writeSaved(null);
      return;
    }
    recorded.current = Boolean(newest.recorded);
    comeBack(newest);
    setSavedForResume(null);
  };

  // Opened from Games: a round left under way carries on; otherwise one is drawn at once at the last level played,
  // behind the window that says how to play and asks the level (unless its box says skip it).
  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current) return;
    autoStarted.current = true;
    setOpened(true);
    const saved = savedForResume ? latestRun(savedForResume) : null;
    if (saved && !saved.gone) resume();
    else {
      start(level);
      setIntro(!autoStart && !skipsStart('characters'));
    }
    window.history.replaceState(null, '', '#/characters');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);
  const playFromIntro = (): void => {
    if (round?.level !== level) start(level);
    setIntro(false);
  };
  /** The window put away without Play, or Quit round: nothing is kept. */
  const leaveIntro = (): void => {
    writeSaved(null);
    onNavigate({ name: 'home', scope: 'china' });
  };

  const finished = round !== null && round.index >= round.items.length;
  useInRound(round !== null && !finished);
  useRoundRecord(
    round && !finished && !intro
      ? { roundId: round.runId, mode: 'characters', scope: 'china', questions: round.items.length, answered: round.items.filter(itemDone).length, setup: round.level }
      : null,
  );
  // Beta: when the question on screen appeared, for how long its answer took (the totals: beta/answers.ts).
  const itemShownAt = useRef(0);
  const shownRun = round?.runId;
  const shownIndex = round?.index;
  const shownPlace = round?.items[round.index]?.unitId; // a question left unanswered is replaced by another, timed afresh
  useEffect(() => {
    itemShownAt.current = performance.now();
  }, [shownRun, shownIndex, shownPlace, intro]);
  // The map frame grows taller (sea and neighbours above and below China) to use
  // the screen down to its foot, less what is drawn round the map (PHONE_CHROME); China itself is never
  // cropped (Gate 3, R2-4). A taller question (a 简称, or a long name on two lines) takes its height from
  // the map, so the map's foot, and Next on it, never move (WM, 21 Dec 2026).
  const [phone] = useState(() =>
    typeof window !== 'undefined' && appWidth() <= 520 ? { height: window.innerHeight, width: Math.max(1, appWidth() - 24) } : null,
  );
  const [promptExtra, setPromptExtra] = useState(0);
  const phoneAspect = phone ? Math.min(2.2, Math.max(0, (phone.height - PHONE_CHROME - promptExtra) / phone.width)) : 0;
  const item = round && !finished ? round.items[round.index] : null;
  const target = item ? byId.get(item.unitId) ?? null : null;
  useLayoutEffect(() => {
    if (!phone) return;
    const height = promptRef.current?.offsetHeight;
    if (height) setPromptExtra(Math.max(0, height - PROMPT_LINE));
  }, [phone, item?.unitId, item?.char]);
  /** The round in marks so far, and the most it can reach: ten a place. */
  const total = round ? round.items.reduce((sum, it) => sum + (itemDone(it) ? markOf(itemScore(it)) : 0), 0) : 0;
  const most = round ? round.items.length * MARK_MAX : 0;

  // End of round: XP and best, once.
  useEffect(() => {
    if (!finished || !round || recorded.current) return;
    recorded.current = true;
    // Recorded once per run, whichever tab finishes it first.
    const newest = latestRun(round);
    if (newest.recorded) {
      writeSaved(null);
      return;
    }
    publishRun({ ...newest, v: newest.v + 1, recorded: true });
    play('round');
    const score = round.items.reduce((sum, it) => sum + itemScore(it), 0);
    const marks = marksOf(round.items.map(itemScore));
    setXp(awardPracticeXp(answersXp(round.items.map(itemScore)), { scope: 'china', mode: 'characters', score, max: round.items.length * ROUND_MAX, marks, outOf: round.items.length * MARK_MAX }));
    recordRound({ roundId: round.runId, mode: 'characters', scope: 'china', score, max: round.items.length * ROUND_MAX, questions: round.items.length, setup: round.level, medals: medalsWon(round.items.map(itemScore)) });
    // The best in marks, afresh beside the old one in points, which is never converted.
    const result = recordBest(marksBestKey(BEST_KEY(round.level)), marks);
    setBest({ best: result.isNew ? marks : result.previous, isNew: result.isNew && result.previous !== null });
    writeSaved(null);
    headingRef.current?.focus();
  }, [finished, round]);

  // Once a question is over, its result gets focus, so keyboard and screen-reader users hear it.
  const step = item ? (mapDone(item) ? 'done' : 'map') : null;
  useEffect(() => {
    if (step === 'done') {
      // Keep the answer on the map in view: focus the result without scrolling, show the card (R8-5).
      stepRef.current?.focus({ preventScroll: true });
    }
  }, [step, round?.index]);
  // Each question, the first included, starts at its prompt (focus and view; Gate 2, R2-4).
  useEffect(() => {
    if (round && !finished) {
      promptRef.current?.focus({ preventScroll: true });
      // The card, not the sticky prompt: scrolling the prompt to the top put it over the map (R7-5).
      cardRef.current?.scrollIntoView({ block: 'start' });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per question: `round` changes on every answer and would refocus and scroll the prompt
  }, [round?.index, finished, intro]);

  // Back after the page was hidden a while: the same for the round on screen (with no note behind the window
  // that says how to play, as the round hasn't begun).
  useBackAfterAway(() => {
    if (!round || finished) return;
    const newest = latestRun(round);
    const current = newest.items[newest.index];
    if (newest.gone || !current || mapDone(current)) {
      behind();
      return;
    }
    comeBack(newest, !intro);
  });

  const clickMap = (point: Point | null): void => {
    if (!round || !item || !target || !registry || !point || mapDone(item)) return;
    if (performance.now() - lastClick.current < 250) return; // double-click guard
    lastClick.current = performance.now();
    if (behind()) return;
    // Exact land first (any place, then context land); the coast tolerance only for sea clicks (R7-1/2).
    const hit = clickedPlace(resolveClick(point, registry.units, (registry.contextLand ?? []).map((c) => c.geometry), registry.units));
    const nextItem: Item = hit?.id === item.unitId ? { ...item, found: true } : { ...item, misses: [...item.misses, hit?.id ?? null] };
    const items = round.items.map((it, i) => (i === round.index ? nextItem : it));
    play(nextItem.found ? 'great' : 'miss');
    update({ items });
    // Beta: found, or out of tries: what it adds to the totals for its place, with the wrong places clicked. Kept under no player.
    if (mapDone(nextItem)) {
      holdAnswer(round.runId, round.index, answerCount(nextItem.unitId, 'chineseName', itemScore(nextItem), { ms: performance.now() - itemShownAt.current, level: round.level, picked: nextItem.misses }));
    }
    setPin(null);
  };

  const next = (): void => {
    if (!round || performance.now() - lastClick.current < DOUBLE_TAP_MS) return;
    if (behind()) return;
    update({ index: round.index + 1 });
    setPin(null);
  };

  const zh = (u: GeoUnitRecord | undefined | null): string => u?.nameLocal ?? '';
  const en = (u: GeoUnitRecord | undefined | null): string => (u ? shortEnglishName(u.name) : '');
  const nameOf = (id: string | null): string => {
    if (!id) return 'outside China';
    const u = byId.get(id);
    // English only: the Chinese name of a missed place would teach later name questions (Gate 2, R9-3).
    return u ? en(u) : id;
  };

  const lastMiss = item && item.misses.length > 0 ? item.misses[item.misses.length - 1] : undefined;
  const mapFeedback = !item
    ? ''
    : item.found
      ? `Right: ${en(target)}.`
      : mapDone(item)
        ? `That’s ${nameOf(lastMiss ?? null)}. This is ${en(target)}.`
        : lastMiss !== undefined
          ? `That’s ${nameOf(lastMiss)}. One more try.`
          : away === item.unitId
            ? `You were away, so here’s a new question.${item.lost ? ' One more try.' : ''}`
            : '';
  const abbr = item ? abbreviationFor(item.unitId) : null;

  /** A place in China's south: its score card lies over the top of the map, not the foot. */
  const southern = target ? chinaDockAtTop(target.geometry) : false;

  return (
    <main className={finished ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar scope="china" title={<>Characters <span className="round-scope">· {LEVEL_LABEL[round.level]}</span></>} showScope={false}
          help={finished ? undefined : <HelpButton how={howCharacters()} help="characters" skip="characters" />}
          leave={finished ? undefined : { onQuit: leaveIntro, note: LEAVE_NOTE }}
        >
          <span>
            {Math.min(round.index + 1, round.items.length)}/{round.items.length}
          </span>
          <span className="round-score marks" data-one={total === 1 || undefined} aria-label={`${total} out of ${most} so far`}>
            {total}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Characters · China</h1>
      )}

      {intro ? (
        <GameIntro
          how={howCharacters()}
          skip="characters"
          onPlay={playFromIntro}
          onLeave={leaveIntro}
          setup={
            <LevelChoice label="Which names?" value={level} options={LEVELS.map((option) => [option, LEVEL_LABEL[option], LEVEL_LINE[option]])} onChange={setLevel} />
          }
        />
      ) : null}

      <section className="card quiz-card characters" ref={cardRef}>
        {failed ? (
          <p role="alert">Couldn’t load the map. Check the connection and reload.</p>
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
        ) : finished ? (
          <>
            <p className="eyebrow">Characters complete · {LEVEL_LABEL[round.level]}</p>
            <SummaryHead headingRef={headingRef} marks={total} most={most} end={`${round.items.filter((it) => itemScore(it) > 0).length} of ${round.items.length} found`} />
            <SummaryMedals medals={round.items.map((it) => scoreBand(itemScore(it)))}>
              <GameScoringHelp lines={charactersScoring()} />
            </SummaryMedals>
            <BestLine best={best} setup />
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} note={answersXpNote(round.items.map(itemScore), xp.gained)} levelledUp={xp.after.level > xp.before.level} /> : null}
            <AnswerRows
              scope="china"
              game="characters"
              rows={round.items.map((it) => {
                const u = byId.get(it.unitId);
                const short = abbreviationFor(it.unitId);
                const tries = missCount(it) === 0 ? 'first try' : 'second try';
                const tapped = it.misses.map(nameOf).join(', ');
                const chinese = (
                  <span lang="zh-Hans" className="cjk">
                    {zh(u)}
                  </span>
                );
                return {
                  key: it.unitId,
                  lead: en(u),
                  rest: (
                    <>
                      {chinese} · {it.found ? tries : 'not found'}
                    </>
                  ),
                  score: itemScore(it),
                  headline: it.found ? `Found on the ${tries}.` : 'Not found.',
                  facts: [
                    ...(tapped ? [['You tapped', tapped.charAt(0).toUpperCase() + tapped.slice(1)] as [string, string]] : []),
                    [
                      'Answer',
                      <>
                        {en(u)} {chinese}
                      </>,
                    ],
                    ...(short
                      ? [
                          [
                            '简称 (short name)',
                            <span lang="zh-Hans" className="cjk">
                              {short.names.map((n) => n.char).join(' / ')}
                            </span>,
                          ] as [string, ReactNode],
                        ]
                      : []),
                  ],
                  place: u ? { id: u.id, name: en(u) } : undefined,
                  asking: 'chineseName' as const,
                };
              })}
            />
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => start(round.level)}>
                Play again
              </button>
              <button type="button" className="button secondary" onClick={() => start(round.level === 'easy' ? 'advanced' : 'easy')}>
                Try {LEVEL_LABEL[round.level === 'easy' ? 'advanced' : 'easy'].toLowerCase()}
              </button>
              {(() => {
                const id = placeToStudy(round.items, (it) => it.unitId, itemScore);
                const unit = id ? byId.get(id) : undefined;
                return unit ? (
                  <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope: 'china', place: unit.id })}>
                    Study {en(unit)}
                  </button>
                ) : null;
              })()}
            </div>
          </>
        ) : item && target ? (
          <>
            <h2 className="characters-prompt" ref={promptRef} tabIndex={-1}>
              {item.char ? (
                <>
                  Which place’s 简称 is{' '}
                  <strong lang="zh-Hans" className="cjk characters-name characters-abbr">
                    {item.char}
                  </strong>
                  {/* The question mark at the characters' size, outside the name itself. */}
                  <span lang="zh-Hans" className="cjk characters-q abbr" aria-hidden="true">？</span>
                </>
              ) : (
                <>
                  Where is{' '}
                  <strong lang="zh-Hans" className="cjk characters-name">
                    {zh(target)}
                  </strong>
                  {/* The question mark at the characters' size, outside the name itself. */}
                  <span lang="zh-Hans" className="cjk characters-q" aria-hidden="true">？</span>
                </>
              )}
            </h2>
            <p className="sr-only" role="status">
              {mapFeedback}
            </p>
            {/* As in Quick Pick, the answer lies over the map, so nothing moves or scrolls when it appears (visual
                consistency, 12 Dec 2026). */}
            <div className="characters-stage">
            <WorldMapPicker
              units={registry.units}
              projection="china"
              minAspect={phoneAspect}
              footRoom={NEXT_ROOM}
              contextGeometries={(registry.contextLand ?? []).map((c) => c.geometry)}
              selectedPoint={pin}
              onSelect={(point, via) => {
                if (mapDone(item)) return;
                if (via === 'keyboard') setPin(point);
                else clickMap(point);
              }}
              onSubmitRequest={() => clickMap(pin)}
              pinDescription={
                pin && !mapDone(item)
                  ? `Pin at ${describePosition(pin, registry.units, (registry.contextLand ?? []).map((c) => c.geometry))}. Press Enter to answer.`
                  : undefined
              }
              highlightUnitId={mapDone(item) ? item.unitId : undefined}
              interactive={!mapDone(item)}
              ariaLabel="Map of China’s province-level divisions. Tap the named place, or move the pin with the arrow keys and press Enter."
              helpText="Tap the named place. Pinch or +/− to zoom."
            />
            {step === 'done' ? (
              // Next always lies at the map's foot (China is drawn above it); the score card lies just above Next,
              // or over the top of the map for a place in the south, so the place stays in view (WM, 21 Dec 2026).
              (() => {
                const card = (
                  <div className="characters-step" ref={stepRef} tabIndex={-1} role="status">
                    <section className={`feedback ${scoreBand(itemScore(item))}`}>
                      <div className="feedback-row">
                        <ScoreChip score={itemScore(item)} />
                        <p className="characters-feedback">
                          <strong>{mapFeedback}</strong>
                        </p>
                      </div>
                      <p className="feedback-detail">
                        <span lang="zh-Hans" className="cjk">
                          {zh(target)}
                        </span>{' '}
                        ({en(target)})
                        {abbr ? (
                          <>
                            {': 简称 '}
                            <strong lang="zh-Hans" className="cjk">
                              {abbr.names.map((n) => n.char).join(' / ')}
                            </strong>{' '}
                            ({abbr.names.map((n) => n.pinyin).join(' / ')})
                          </>
                        ) : null}
                        .
                      </p>
                    </section>
                  </div>
                );
                return (
                  <>
                    {southern ? <div className="answer-dock top">{card}</div> : null}
                    <div className="answer-dock">
                      {southern ? null : card}
                      <div className="actions-row">
                        <button type="button" className="button primary" onClick={next}>
                          {round.index + 1 < round.items.length ? 'Next question →' : 'See results'}
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()
            ) : null}
            </div>
            {step === 'done' ? null : (
              <p className="characters-feedback" aria-hidden="true">
                {mapFeedback}
              </p>
            )}
          </>
        ) : null}
      </section>
    </main>
  );
};
