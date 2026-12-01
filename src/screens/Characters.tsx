// Characters (China only): ten places. Read the Chinese name and find the place on the map (two tries),
// then pick its one-character short name (简称) where a sourced one exists; other places are map-only.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { WorldMapPicker } from '../components/WorldMapPicker';
import { describePosition } from '../surfaces/describe';
import {
  abbreviationFor,
  buildCharacterRound,
  CharacterQuestion,
  charScore,
  CHARACTERS_SIZE,
  isRightChoice,
  MAP_TRIES,
  mapScore,
} from '../engine/characters';
import type { LevelInfo } from '../engine/levels';
import { unitAtPoint } from '../engine/questions';
import { ROUND_MAX } from '../engine/scoring';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortChineseName, shortEnglishName } from '../lib/strings';
import { awardXp, loadBest, recordBest } from '../store/progress';
import { GeoRegistryBundle, GeoUnitRecord, Point } from '../types';
import { LevelProgress } from '../ui/LevelProgress';

const SAVE_KEY = 'geofusion-characters-round';

type Item = CharacterQuestion & {
  /** Wrong map clicks, as the place clicked (null = outside every place). */
  misses: Array<string | null>;
  found: boolean;
  /** The 简称 chosen, once chosen. */
  picked: string | null;
};
type Saved = { items: Item[]; index: number };

const readSaved = (): Saved | null => {
  try {
    const saved = JSON.parse(sessionStorage.getItem(SAVE_KEY) ?? 'null') as Saved | null;
    // Rounds saved before every question had a short-name step are dropped.
    return saved && Array.isArray(saved.items) && saved.items.length > 0 && saved.items.every((it) => (it.choices === null || Array.isArray(it.choices)) && Array.isArray(it.accepted) && !('sourced' in it))
      ? saved
      : null;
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

/** Map step over: found, or out of tries. */
const mapDone = (item: Item): boolean => item.found || item.misses.length >= MAP_TRIES;
/** Whole question over. */
const itemDone = (item: Item): boolean => mapDone(item) && (item.choices === null || item.picked !== null);
const itemScore = (item: Item): number =>
  mapScore(item, item.misses.length + 1, item.found) + (item.choices && item.picked !== null ? charScore(isRightChoice(item, item.picked)) : 0);

const BEST_KEY = 'characters:china';

type Props = { autoStart?: 'new' | 'resume'; onNavigate: (route: Route) => void };

export const Characters = ({ autoStart, onNavigate }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  const [round, setRound] = useState<Saved | null>(null);
  const [savedForResume, setSavedForResume] = useState<Saved | null>(() => readSaved());
  const [pin, setPin] = useState<Point | null>(null);
  const [xp, setXp] = useState<{ gained: number; before: LevelInfo; after: LevelInfo } | null>(null);
  const [best, setBest] = useState<{ best: number | null; isNew: boolean }>(() => ({ best: loadBest(BEST_KEY), isNew: false }));
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const stepRef = useRef<HTMLDivElement | null>(null);
  const promptRef = useRef<HTMLParagraphElement | null>(null);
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

  const update = (next: Saved): void => {
    setRound(next);
    writeSaved(next);
  };

  const start = (): void => {
    if (!registry) return;
    const items = buildCharacterRound(registry.units, Date.now() % 2_147_483_647).map((q) => ({ ...q, misses: [], found: false, picked: null }));
    recorded.current = false;
    update({ items, index: 0 });
    setSavedForResume(null);
    setPin(null);
    setXp(null);
  };
  const resume = (): void => {
    if (!savedForResume) return;
    setRound(savedForResume);
    setSavedForResume(null);
  };

  const autoStarted = useRef(false);
  useEffect(() => {
    if (!registry || autoStarted.current || !autoStart) return;
    autoStarted.current = true;
    if (autoStart === 'resume' && savedForResume) resume();
    else start();
    window.history.replaceState(null, '', '#/characters');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registry, autoStart]);

  const finished = round !== null && round.index >= round.items.length;
  const item = round && !finished ? round.items[round.index] : null;
  const target = item ? byId.get(item.unitId) ?? null : null;
  const total = round ? round.items.reduce((sum, it) => sum + (itemDone(it) ? itemScore(it) : 0), 0) : 0;

  // End of round: XP and best, once.
  useEffect(() => {
    if (!finished || !round || recorded.current) return;
    recorded.current = true;
    const score = round.items.reduce((sum, it) => sum + itemScore(it), 0);
    setXp(awardXp(score));
    const result = recordBest(BEST_KEY, score);
    setBest({ best: result.isNew ? score : result.previous, isNew: result.isNew && result.previous !== null });
    writeSaved(null);
    headingRef.current?.focus();
  }, [finished, round]);

  // Each new step gets focus on its prompt, so keyboard and screen-reader users hear it.
  const step = item ? (mapDone(item) ? (itemDone(item) ? 'done' : 'char') : 'map') : null;
  useEffect(() => {
    if (step === 'char' || step === 'done') stepRef.current?.focus();
  }, [step, round?.index]);
  // Each question, the first included, starts at its prompt (focus and view; Gate 2, R2-4).
  useEffect(() => {
    if (round && !finished) {
      promptRef.current?.focus({ preventScroll: true });
      promptRef.current?.scrollIntoView({ block: 'start' });
    }
  }, [round?.index, finished]);

  const clickMap = (point: Point | null): void => {
    if (!round || !item || !target || !registry || !point || mapDone(item)) return;
    if (performance.now() - lastClick.current < 250) return; // double-click guard
    lastClick.current = performance.now();
    const hit = unitAtPoint(point, registry.units);
    const nextItem: Item = hit?.id === item.unitId ? { ...item, found: true } : { ...item, misses: [...item.misses, hit?.id ?? null] };
    const items = round.items.map((it, i) => (i === round.index ? nextItem : it));
    update({ ...round, items });
    setPin(null);
  };

  const pick = (char: string): void => {
    if (!round || !item || item.picked !== null) return;
    update({ ...round, items: round.items.map((it, i) => (i === round.index ? { ...it, picked: char } : it)) });
  };

  const next = (): void => {
    if (!round) return;
    update({ ...round, index: round.index + 1 });
    setPin(null);
  };

  const zh = (u: GeoUnitRecord | undefined | null): string => u?.nameLocal ?? '';
  const en = (u: GeoUnitRecord | undefined | null): string => (u ? shortEnglishName(u.name) : '');
  const nameOf = (id: string | null): string => {
    if (!id) return 'the sea or outside China’s divisions';
    const u = byId.get(id);
    return u ? `${en(u)} (${shortChineseName(zh(u))})` : id;
  };

  const lastMiss = item && item.misses.length > 0 ? item.misses[item.misses.length - 1] : undefined;
  const mapFeedback = !item
    ? ''
    : item.found
      ? `Right: ${en(target)}.`
      : mapDone(item)
        ? `That’s ${nameOf(lastMiss ?? null)}. The answer was ${en(target)}, shown on the map.`
        : lastMiss !== undefined
          ? `That’s ${nameOf(lastMiss)}. One more try.`
          : '';
  const abbr = item ? abbreviationFor(item.unitId) : null;

  return (
    <main className="app-shell">
      <header className="hero card hero-compact">
        <div>
          <p className="eyebrow">
            <a className="home-link" href="#/china">
              ← Geofusion
            </a>{' '}
            · Characters
          </p>
          <h1>Characters</h1>
        </div>
        {round ? (
          <dl className="hero-stats hero-stats-round">
            <div>
              <dt>Question</dt>
              <dd>
                {Math.min(round.index + 1, round.items.length)} / {round.items.length}
              </dd>
            </div>
            <div>
              <dt>Score</dt>
              <dd>{formatNumber(total)}</dd>
            </div>
          </dl>
        ) : null}
      </header>

      <section className="card quiz-card characters">
        {failed ? (
          <p role="alert">Couldn’t load the map. Check the connection and reload.</p>
        ) : !registry ? (
          <p aria-live="polite">Loading…</p>
        ) : !round ? (
          <>
            <p className="eyebrow">China · {CHARACTERS_SIZE} questions</p>
            <h2>Read the name, find the place</h2>
            <p>
              Each question gives a province-level division’s name in Chinese. Find it on the map (two tries), then pick its
              one-character short name (简称). Up to {formatNumber(ROUND_MAX)} points a question: 2,500 for the map (1,250 on
              the second try) and 2,500 for the 简称.
            </p>
            <p className="meta">
              A few places have no 简称 confirmed by an official source; they are asked on the map alone, for the full{' '}
              {formatNumber(ROUND_MAX)} (2,500 on the second try). Macau is left out: it’s too small to click fairly on this map.
            </p>
            {best.best !== null ? <p className="meta">Your best: {formatNumber(best.best)}</p> : null}
            <div className="actions-row">
              <button type="button" className="button primary" onClick={start}>
                Start
              </button>
              {savedForResume ? (
                <button type="button" className="button secondary" onClick={resume}>
                  Resume (question {Math.min(savedForResume.index + 1, savedForResume.items.length)})
                </button>
              ) : null}
            </div>
          </>
        ) : finished ? (
          <>
            <p className="eyebrow">Characters complete</p>
            <h2 ref={headingRef} tabIndex={-1}>
              {formatNumber(total)} / {formatNumber(round.items.length * ROUND_MAX)}
            </h2>
            {best.isNew ? <p className="badge">New best!</p> : best.best !== null ? <p className="meta">Your best: {formatNumber(best.best)}</p> : null}
            <ol className="characters-summary">
              {round.items.map((it) => {
                const u = byId.get(it.unitId);
                return (
                  <li key={it.unitId}>
                    <span lang="zh-Hans" className="cjk">
                      {zh(u)}
                    </span>{' '}
                    {en(u)}
                    {it.accepted.length ? (
                      <>
                        {' · '}
                        <span lang="zh-Hans" className="cjk">
                          {it.accepted.join(' / ')}
                        </span>
                      </>
                    ) : null}
                    {' — '}
                    {formatNumber(itemScore(it))}
                  </li>
                );
              })}
            </ol>
            {xp ? <LevelProgress info={xp.after} gained={xp.gained} levelledUp={xp.after.level > xp.before.level} /> : null}
            <div className="actions-row">
              <button type="button" className="button primary" onClick={start}>
                Play again
              </button>
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'learn', scope: 'china' })}>
                Study in Learn
              </button>
              <button type="button" className="button secondary" onClick={() => onNavigate({ name: 'home', scope: 'china' })}>
                Home
              </button>
            </div>
          </>
        ) : item && target ? (
          <>
            <p className="characters-prompt" ref={promptRef} tabIndex={-1}>
              Find:{' '}
              <strong lang="zh-Hans" className="cjk characters-name">
                {zh(target)}
              </strong>
            </p>
            <p className="sr-only" role="status">
              {mapFeedback}
            </p>
            <WorldMapPicker
              units={registry.units}
              projection="china"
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
              revealTarget={mapDone(item)}
              interactive={!mapDone(item)}
              ariaLabel="Map of China’s province-level divisions. Click the named place, or move the pin with the arrow keys and press Enter."
              helpText="Click the named place. Zoom with +/−, pinch or Ctrl+scroll."
            />
            <p className="characters-feedback" aria-hidden="true">
              {mapFeedback}
            </p>
            {step === 'char' && item.choices ? (
              <div className="characters-step" ref={stepRef} tabIndex={-1} role="group" aria-labelledby="char-question">
                <p id="char-question">
                  Which is the one-character short name (简称) of{' '}
                  <span lang="zh-Hans" className="cjk">
                    {zh(target)}
                  </span>
                  ?
                </p>
                <div className="char-choices">
                  {item.choices.map((c) => (
                    <button key={c} type="button" className="button secondary char-choice" lang="zh-Hans" onClick={() => pick(c)}>
                      {c}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
            {step === 'done' ? (
              <div className="characters-step" ref={stepRef} tabIndex={-1} role="status">
                {abbr ? (
                  <p>
                    {item.picked && isRightChoice(item, item.picked) ? 'Right: ' : `Not ${item.picked}. `}
                    <span lang="zh-Hans" className="cjk">
                      {shortChineseName(zh(target))}
                    </span>{' '}
                    is{' '}
                    <strong lang="zh-Hans" className="cjk">
                      {abbr.char}
                    </strong>
                    {abbr.also ? (
                      <>
                        {' '}
                        (also{' '}
                        <span lang="zh-Hans" className="cjk">
                          {abbr.also.join(', ')}
                        </span>
                        )
                      </>
                    ) : null}
                    .
                  </p>
                ) : (
                  <p>No official source for a one-character 简称 was found for this place, so the map step was the whole question.</p>
                )}
                <p className="meta">+{formatNumber(itemScore(item))} points</p>
                <button type="button" className="button primary" onClick={next}>
                  {round.index + 1 < round.items.length ? 'Next' : 'See results'}
                </button>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </main>
  );
};
