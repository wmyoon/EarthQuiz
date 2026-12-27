// The warm-up on Home's globe (approved by WM on 23 Dec 2026), as it is played: this keeps where it stands and the clock,
// and stands between the globe (HeroGlobe.tsx, `game`) and the words under it (WarmUp.tsx). Its rules are in
// engine/warmUp.ts. Nothing of it is kept: leaving Home ends it, and no answer is stored, counted or sent.
import { MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadFacts } from '../data/facts';
import { buildDailyQuestions } from '../engine/daily';
import { unitAtPoint } from '../engine/questions';
import {
  ask,
  Askable,
  askable,
  Attract,
  attractOn,
  CARRIED_DEG,
  choiceOf,
  degreesApart,
  guess,
  isRight,
  leave,
  LIGHT_UNDER,
  look,
  lose,
  nearFor,
  nextQuestion,
  NOT_BEGUN,
  Painted,
  painted,
  SHOW_CORRECT_MS,
  SHOW_WRONG_MS,
  STILL_AFTER_MS,
  touch,
  TURN_MS,
  WarmUp,
} from '../engine/warmUp';
import { placeInPicture } from '../lib/globeLens';
import { lightUnitsFromFacts } from '../lib/registry';
import type { Point, RegionGeometry } from '../types';
import { GlobeDriver, GlobeGame, heroShapes } from './HeroGlobe';
import type { GlobeMotion, GlobeView } from './heroGlobeScene';

/** For a screen reader, and what the keys do. */
const LABEL = 'Globe. Turn it with the arrow keys to bring a place under the ring in the middle, then press Enter to guess.';

/** What the warm-up asks from: the large places, where every place is drawn, and every place's name and middle. */
type Atlas = { places: Askable[]; drawn: Array<{ id: string; geometry: RegionGeometry }>; names: Map<string, string>; middles: Map<string, Point> };

/** Everything the warm-up needs, from files Home and the Daily read anyway. `day`: its Daily's five places are left out. */
const loadAtlas = async (day: string): Promise<Atlas> => {
  const shapes = await heroShapes();
  const units = lightUnitsFromFacts(await loadFacts('world'));
  const today = new Set(buildDailyQuestions('world', units, day).map((question) => question.unit.id));
  return {
    places: askable(units, today),
    drawn: [...shapes.units].map(([id, geometry]) => ({ id, geometry })),
    names: new Map(units.map((unit) => [unit.id, unit.name])),
    middles: new Map(units.map((unit) => [unit.id, unit.labelPoint ?? unit.centroid])),
  };
};

/** What is shown of it: read again only when one of these changes, not each time another place passes under the ring. */
type Shown = { now: WarmUp; painted: Painted; ready: boolean };
const shownAs = (now: WarmUp, slow: boolean): Shown => ({ now, painted: painted(now, slow), ready: choiceOf(now) !== null });
const same = (a: Shown, b: Shown): boolean =>
  a.ready === b.ready &&
  a.painted.found === b.painted.found &&
  a.painted.lit === b.painted.lit &&
  a.painted.ring === b.painted.ring &&
  (['phase', 'target', 'picked', 'last', 'answered', 'arrow'] as const).every((part) => a.now[part] === b.now[part]);

export type WarmUpHere = {
  /** Given to the globe, which fills it (HeroGlobe.tsx, `drive`). */
  driver: MutableRefObject<GlobeDriver | null>;
  /** Given to the globe while the warm-up can be played; null otherwise. */
  game: GlobeGame | null;
  now: WarmUp;
  /** A place is chosen: Guess can be pressed. */
  ready: boolean;
  onGuess: () => void;
  nameOf: (id: string) => string;
  /** Where the place asked for is in the globe's picture, in px from its middle (y down): the fireworks come out of it. */
  whereAsked: () => { x: number; y: number } | null;
  /** How the globe stands before the warm-up is begun: the prompt under it goes by this (TurnPrompt.tsx). */
  attract: Attract;
};

/** `on`: it can be played (the World's Home, before today's Daily is begun). `day`: today, by the Daily's clock. */
export const useWarmUp = (on: boolean, day: string): WarmUpHere => {
  const driver = useRef<GlobeDriver | null>(null);
  const [shown, setShown] = useState<Shown>(() => shownAs(NOT_BEGUN, true));
  const state = useRef<WarmUp>(NOT_BEGUN);
  const atlas = useRef<Atlas | null>(null);
  /**
   * As it goes. `begins`: this press is the one that began it. `owed`: a hand was on the globe before there was anything
   * to ask. `late`: the answer has had its time, and the next question waits for the hand, or for a push to run out.
   */
  const live = useRef({ hand: false, pace: 0, begins: false, owed: false, late: false, left: [] as Askable[] });
  const at = useRef<{ view: GlobeView; motion: GlobeMotion; pace: number } | null>(null);
  const timers = useRef({ next: 0, still: 0 });
  // Before it is begun (engine/warmUp.ts, Attract): nothing until there is something to ask, so that the words under
  // the globe never invite a touch that would begin nothing. The globe says where it faces in every picture it turns
  // in: this is told on only when it changes.
  const [attract, setAttract] = useState<Attract>('unseen');
  const attracts = useRef<Attract>('unseen');
  const attractIs = useCallback((next: Attract): void => {
    if (attracts.current === next) return;
    attracts.current = next;
    setAttract(next);
  }, []);
  /** The flat globe is the one drawn: it turns to a place at once, and never by itself. */
  const isFlat = (): boolean => !Number.isFinite(driver.current?.lens().eye ?? Infinity);

  /** Shows how it stands, if that has changed. */
  const show = useCallback((): void => {
    const { hand, pace } = live.current;
    const run = at.current?.motion === 'run' ? at.current.pace : 0;
    const slow = at.current?.motion !== 'turn' && (hand ? pace : run) < LIGHT_UNDER;
    const next = shownAs(state.current, slow);
    setShown((before) => (same(before, next) ? before : next));
  }, []);
  /** What is under the ring, now that the globe faces here. */
  const see = useCallback((): void => {
    if (!at.current || !atlas.current || state.current.phase !== 'ask') return;
    const { lng, lat } = at.current.view;
    state.current = look(state.current, unitAtPoint({ lng, lat }, atlas.current.drawn)?.id ?? null);
  }, []);
  /** A place is asked for. False if there is nothing to ask yet. */
  const next = useCallback((): boolean => {
    if (!atlas.current || !at.current) return false;
    const { lng, lat } = at.current.view;
    const question = nextQuestion(live.current.left, atlas.current.places, { lng, lat }, state.current.target?.id ?? null);
    if (!question) return false;
    live.current.late = false;
    live.current.left = question.left;
    state.current = ask(state.current, question.target);
    driver.current?.stepBack();
    see();
    return true;
  }, [see]);
  /** The answer has shown for its time, and no hand is on the globe. */
  const nextWhenFree = useCallback((): void => {
    if (live.current.hand || at.current?.motion === 'run') {
      live.current.late = true;
      return;
    }
    next();
    show();
  }, [next, show]);
  /** The first touch begins it: at once, or as soon as there is something to ask. */
  const begin = useCallback((): void => {
    live.current.owed = !next();
    if (live.current.owed) return;
    state.current = touch(state.current);
    show();
  }, [next, show]);

  /** Reads what it asks from. Without it a touch only turns the globe, and the next one tries again. */
  const loads = useRef({ of: 0, failed: false });
  const load = useCallback((): void => {
    loads.current = { of: loads.current.of + 1, failed: false };
    const mine = loads.current;
    loadAtlas(day)
      .then((loaded) => {
        if (loads.current !== mine) return;
        atlas.current = loaded;
        if (at.current) attractIs(attractOn(attracts.current, at.current.motion === 'own'));
        if (live.current.owed) begin();
      })
      .catch(() => {
        mine.failed = true;
      });
  }, [day, begin, attractIs]);
  useEffect(() => {
    if (!on) return undefined;
    const clocks = timers.current;
    load();
    return () => {
      loads.current = { of: loads.current.of + 1, failed: false };
      window.clearTimeout(clocks.next);
      window.clearTimeout(clocks.still);
      atlas.current = null;
      state.current = NOT_BEGUN;
      live.current = { hand: false, pace: 0, begins: false, owed: false, late: false, left: [] };
      attractIs('unseen'); // not begun again (a new day), and nothing to ask until it is read again
      show();
    };
  }, [on, load, show, attractIs]);

  const onGuess = useCallback((): void => {
    const was = state.current;
    state.current = guess(was);
    if (state.current === was || !state.current.target) return;
    const { target } = state.current;
    driver.current?.turnTo({ lng: target.at.lng, lat: target.at.lat, near: nearFor(target.areaKm2) }, TURN_MS);
    window.clearTimeout(timers.current.next);
    timers.current.next = window.setTimeout(nextWhenFree, (isFlat() ? 0 : TURN_MS) + (isRight(state.current) ? SHOW_CORRECT_MS : SHOW_WRONG_MS));
    show();
  }, [nextWhenFree, show]);

  const heard = useMemo<Omit<GlobeGame, 'painted' | 'waiting'>>(
    () => ({
      label: LABEL,
      onHand: () => {
        attractIs('over');
        live.current.hand = true;
        live.current.pace = 0;
        live.current.begins = state.current.phase === 'idle';
        if (live.current.begins) {
          begin();
          if (live.current.owed && loads.current.failed) load();
          return;
        }
        state.current = touch(state.current);
        show();
      },
      onPace: (pxPerSecond) => {
        live.current.pace = pxPerSecond;
        // A finger that is down and has stopped sending moves is still.
        window.clearTimeout(timers.current.still);
        timers.current.still = window.setTimeout(() => {
          live.current.pace = 0;
          show();
        }, STILL_AFTER_MS);
        show();
      },
      onLeft: (tap) => {
        const { begins, late } = live.current;
        live.current.hand = false;
        live.current.pace = 0;
        live.current.begins = false;
        window.clearTimeout(timers.current.still);
        if (late) {
          // The 3D globe says next what it does now (onView): it may run on. The flat one never does.
          if (isFlat()) nextWhenFree();
          return;
        }
        // A tap brings that place under the ring, so nothing needs a drag. The one that began the game only began it.
        if (tap && !begins && state.current.phase === 'ask') {
          const point = driver.current?.pick(tap.x, tap.y);
          if (point) driver.current?.turnTo(point);
        }
        show();
      },
      onView: (view, motion, pace) => {
        at.current = { view, motion, pace };
        if (atlas.current) attractIs(attractOn(attracts.current, motion === 'own'));
        if (state.current.phase === 'idle') return;
        if (motion === 'own') {
          // It turns by itself: what it was left on stays chosen, until it has gone round out of sight.
          state.current = leave(state.current);
          const middle = state.current.carried ? atlas.current?.middles.get(state.current.carried) : null;
          if (middle && degreesApart(middle, view) > CARRIED_DEG) state.current = lose(state.current);
        }
        see();
        if (live.current.late && !live.current.hand && motion !== 'run' && motion !== 'held') next();
        show();
      },
      onEnter: () => onGuess(),
    }),
    [attractIs, begin, load, next, nextWhenFree, onGuess, see, show],
  );

  const game = useMemo<GlobeGame | null>(() => (on ? { ...heard, painted: shown.painted, waiting: shown.now.phase === 'done' } : null), [on, heard, shown]);
  const nameOf = useCallback((id: string): string => atlas.current?.names.get(id) ?? '', []);
  const whereAsked = useCallback((): { x: number; y: number } | null => {
    const { target } = state.current;
    const lens = driver.current?.lens();
    return target && lens ? placeInPicture(lens, target.at) : null;
  }, []);
  return { driver, game, now: shown.now, ready: shown.ready, onGuess, nameOf, whereAsked, attract };
};
