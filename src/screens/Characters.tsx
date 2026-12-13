import './results.css'; // the setup card and its tiles, as Pinpoint's
// Characters (China only): ten places to find on the map (two tries), each given by its Chinese name
// (Easy) or by a one-character short name (简称) alone (Advanced). Rules: engine/characters.ts.
import { ScoreLegend } from '../ui/ScoreLegend';
import { ScoreChip } from '../ui/ScoreChip';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route, routeHash } from '../app/router';
import { placeToStudy } from '../engine/study';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { describePosition } from '../surfaces/describe';
import { abbreviationFor, buildCharacterRound, characterPlaceIds, CharacterLevel, CharacterQuestion, CHARACTERS_SIZE, characterScore, MAP_TRIES } from '../engine/characters';
import { answersXp, type LevelInfo } from '../engine/levels';
import { clickedPlace, resolveClick } from '../engine/questions';
import { ROUND_MAX, scoreBand } from '../engine/scoring';
import { chinaDockAtTop } from '../lib/geo';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { awardPracticeXp, loadBest, loadSettings, recordBest, saveSettings } from '../store/progress';
import { recordRound } from '../beta/records';
import { useRoundRecord } from '../beta/roundRecord';
import { GeoRegistryBundle, GeoUnitRecord, Point } from '../types';
import { LevelProgress } from '../ui/LevelProgress';
import { latestRun, newRunId, publishRun, advanceRun, Versioned } from '../store/sharedRun';
import { useInRound } from '../ui/AppShell';
import { RoundBar } from '../ui/RoundBar';
import { play } from '../ui/sound';
import { appWidth } from '../ui/column';
import { SheetButton } from '../ui/Sheet';
import { HelpButton, SkipStart } from '../ui/StartScreen';

const SAVE_KEY = 'geofusion-characters-round';

type Item = CharacterQuestion & {
  /** Wrong map clicks, as the place clicked (null = outside every place). */
  misses: Array<string | null>;
  found: boolean;
};
/** Shared with other tabs through sharedRun (R9-2); `recorded` once XP and best are in. */
type Saved = Versioned & { level: CharacterLevel; items: Item[]; index: number; recorded?: boolean };

const readSaved = (): Saved | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
    // Rounds saved in an older format (ten questions, before Easy and Advanced) are dropped.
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
const mapDone = (item: Item): boolean => item.found || item.misses.length >= MAP_TRIES;
const itemDone = mapDone;
const itemScore = (item: Item): number => characterScore(item.misses.length + 1, item.found);

// A best for each level, out of ten questions (WM, 11 Dec 2026). Bests from the five-question rounds of 11 Dec
// ('characters:china:easy', ':advanced') aren't carried over: they were out of half as much.
const BEST_KEY = (level: CharacterLevel): string => `characters:china:${level}:10`;
const LEVELS: CharacterLevel[] = ['easy', 'advanced'];
const LEVEL_LABEL: Record<CharacterLevel, string> = { easy: 'Easy', advanced: 'Advanced' };

type Props = { autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Characters = ({ autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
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
    const fresh: Saved = { runId: newRunId(), v: 0, level, items, index: 0 };
    publishRun(fresh);
    setRound(fresh);
    writeSaved(fresh);
    setSavedForResume(null);
    setPin(null);
    setXp(null);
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
    setRound(newest);
    setSavedForResume(null);
  };

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current || !autoStart) return;
    autoStarted.current = true;
    if (autoStart === 'resume' && savedForResume) resume();
    else if (!savedForResume) start(level); // the last level played; a round under way is never thrown away unasked
    window.history.replaceState(null, '', '#/characters');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);

  const finished = round !== null && round.index >= round.items.length;
  useInRound(round !== null && !finished);
  useRoundRecord(
    round && !finished
      ? { roundId: round.runId, mode: 'characters', scope: 'china', questions: round.items.length, answered: round.items.filter(itemDone).length }
      : null,
  );
  // On a portrait phone the map frame grows taller (sea and neighbours above and below China) to use
  // the screen; China itself is never cropped (Gate 3, R2-4).
  const [phoneAspect] = useState(() =>
    typeof window !== 'undefined' && appWidth() <= 520
      ? Math.min(1.3, Math.max(0, (window.innerHeight - 400) / Math.max(1, appWidth() - 40)))
      : 0,
  );
  const item = round && !finished ? round.items[round.index] : null;
  const target = item ? byId.get(item.unitId) ?? null : null;
  const total = round ? round.items.reduce((sum, it) => sum + (itemDone(it) ? itemScore(it) : 0), 0) : 0;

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
    setXp(awardPracticeXp(answersXp(round.items.map(itemScore)), { scope: 'china', mode: 'characters', score, max: round.items.length * ROUND_MAX }));
    recordRound({ roundId: round.runId, mode: 'characters', scope: 'china', score, max: round.items.length * ROUND_MAX, questions: round.items.length });
    const result = recordBest(BEST_KEY(round.level), score);
    setBest({ best: result.isNew ? score : result.previous, isNew: result.isNew && result.previous !== null });
    writeSaved(null);
    headingRef.current?.focus();
  }, [finished, round]);

  // Each new step gets focus on its prompt, so keyboard and screen-reader users hear it.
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
  }, [round?.index, finished]);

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
    setPin(null);
  };

  const next = (): void => {
    if (!round) return;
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
          : '';
  const abbr = item ? abbreviationFor(item.unitId) : null;

  // The rules: behind "How it works" on the start screen and the ? in the round bar.
  const rules = (
    <>
      <p>
        Each question gives a province-level division: in Easy by its name in Chinese (吉林省), in Advanced by a
        one-character short name alone (简称: 吉). Find it on the map: {formatNumber(ROUND_MAX)} points on the first try, 2,500 on the second.
      </p>
      <p>
        Some places have two 简称 (Sichuan: 川 and 蜀); Advanced can ask either. They’re all in Learn’s Tables. Macau is
        left out: it’s too small to tap fairly on this map.
      </p>
    </>
  );

  return (
    <main className={finished ? 'app-shell in-round round-summary screen-fit' : round ? 'app-shell in-round' : 'app-shell game-intro'}>
      {round ? (
        <RoundBar scope="china" title={<>Characters <span className="round-scope">· {LEVEL_LABEL[round.level]}</span></>} showScope={false}
          help={
            finished ? undefined : (
              <HelpButton title="How Characters works" help="characters" game="characters">
                {rules}
              </HelpButton>
            )
          }
        >
          <span>
            {Math.min(round.index + 1, round.items.length)}/{round.items.length}
          </span>
          <span className="round-score points" data-one={total === 1 || undefined} aria-label={`Score ${formatNumber(total)}`}>
            {formatNumber(total)}
          </span>
        </RoundBar>
      ) : (
        <h1 className="page-title">Characters · China</h1>
      )}

      <section className={round || !registry || failed ? 'card quiz-card characters' : 'card quiz-card characters intro-cards'} ref={cardRef}>
        {failed ? (
          <p role="alert">Couldn’t load the map. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          <>
            {/* Laid out as Pinpoint's setup: the title outside, a Difficulty card with this setup's figures, then
                Play below (visual consistency, 12 Dec 2026). */}
            <div className="pinpoint-intro">
              <header className="pinpoint-intro-head">
                <h2 className="pinpoint-intro-title">Read the characters, find the place</h2>
                <SheetButton label="How it works" title="How Characters works" help="characters">
                  {rules}
                </SheetButton>
              </header>
              <section className="results-card" aria-labelledby="characters-difficulty">
                <h3 id="characters-difficulty" className="results-label">
                  Difficulty
                </h3>
                <div className="setup-options segmented" role="group" aria-labelledby="characters-difficulty">
                  {LEVELS.map((option) => (
                    <button
                      key={option}
                      type="button"
                      className={option === level ? 'mode-button active' : 'mode-button'}
                      aria-pressed={option === level}
                      onClick={() => setLevel(option)}
                    >
                      {LEVEL_LABEL[option]}
                    </button>
                  ))}
                </div>
                <p className="setup-help">
                  {level === 'easy' ? 'Each place by its full name in Chinese (吉林省).' : 'Each place by its one-character short name, its 简称 (吉).'}{' '}
                  {formatNumber(ROUND_MAX)} points on the first try, 2,500 on the second.
                </p>
                <dl className="results-stats" aria-label="This setup">
                  <div>
                    <dt>Your best</dt>
                    <dd>{loadBest(BEST_KEY(level)) !== null ? formatNumber(loadBest(BEST_KEY(level))!) : '—'}</dd>
                  </div>
                  <div>
                    <dt>Places</dt>
                    <dd>{characterPlaceIds(registry.units, level).length}</dd>
                  </div>
                  <div>
                    <dt>Questions</dt>
                    <dd>{CHARACTERS_SIZE}</dd>
                  </div>
                </dl>
              </section>
              <div className="actions-row">
                {savedForResume ? (
                  <button type="button" className="button primary" onClick={resume}>
                    Resume {LEVEL_LABEL[savedForResume.level]} (question {Math.min(savedForResume.index + 1, savedForResume.items.length)})
                  </button>
                ) : null}
                <button type="button" className={savedForResume ? 'button secondary' : 'button primary'} onClick={() => start(level)}>
                  Play
                </button>
              </div>
              <SkipStart game="characters" />
            </div>
          </>
        ) : finished ? (
          <>
            <p className="eyebrow">Characters complete · {LEVEL_LABEL[round.level]}</p>
            <h2 ref={headingRef} tabIndex={-1}>
              {formatNumber(total)} / {formatNumber(round.items.length * ROUND_MAX)}{' '}
              <span className="summary-sub">
                {round.items.filter((it) => itemScore(it) > 0).length} of {round.items.length} found
              </span>
            </h2>
            {best.isNew ? (
              <p className="badge">New best for this setup!</p>
            ) : best.best !== null ? (
              <p className="meta">Your best with this setup: {formatNumber(best.best)}</p>
            ) : null}
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            <ScoreLegend />
            <ol className="characters-summary result-list" aria-label="Your answers: swipe for more" tabIndex={0}>
              {round.items.map((it) => {
                const u = byId.get(it.unitId);
                const short = abbreviationFor(it.unitId);
                return (
                  <li key={it.unitId}>
                    <div className="result-main">
                      <a className="result-title" href={routeHash({ name: 'learn', scope: 'china', place: it.unitId })}>
                        {en(u)}
                      </a>
                      {/* What you tapped, then the answer, as every game's answer card reads. */}
                      <span className="result-answers">
                        {it.misses.length === 0 ? (
                          '✓ Found first try'
                        ) : (
                          <>
                            {(([first, ...rest]) => [first.toUpperCase(), ...rest].join(''))(nameOf(it.misses[it.misses.length - 1]))}
                            {' → '}
                            <strong>{it.found ? '✓ found' : en(u)}</strong>
                          </>
                        )}
                      </span>
                      <span className="result-answers">
                        <span lang="zh-Hans" className="cjk">
                          {zh(u)}
                        </span>
                        {short ? (
                          <>
                            {' · 简称 '}
                            <span lang="zh-Hans" className="cjk">
                              {short.names.map((n) => n.char).join(' / ')}
                            </span>
                          </>
                        ) : null}
                      </span>
                    </div>
                    <ScoreChip score={itemScore(it)} />
                  </li>
                );
              })}
            </ol>
            <div className="actions-row">
              <button type="button" className="button primary" onClick={() => start(round.level)}>
                Play again
              </button>
              <button type="button" className="button secondary" onClick={() => start(round.level === 'easy' ? 'advanced' : 'easy')}>
                Try {LEVEL_LABEL[round.level === 'easy' ? 'advanced' : 'easy']}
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
            {/* As in Name It, the answer lies over the map (at its foot, or its top for a place in the south), so
                nothing moves or scrolls when it appears (visual consistency, 12 Dec 2026). */}
            <div className="spot-stage characters-stage">
            <WorldMapPicker
              units={registry.units}
              projection="china"
              minAspect={phoneAspect}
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
              // The shared answer dock: Next first, then the feedback card with its score chip (as in Classic).
              <div className={`answer-dock characters-step${chinaDockAtTop(target.geometry) ? ' top' : ''}`} ref={stepRef} tabIndex={-1} role="status">
                <div className="actions-row">
                  <button type="button" className="button primary" onClick={next}>
                    {round.index + 1 < round.items.length ? 'Next question →' : 'See results'}
                  </button>
                </div>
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
