// The dial an estimate is answered on (the Daily plan, package 7; WM chose it over a track on 22 Dec 2026): the scale
// slides under a pointer. It keeps to the hand, opens up fourfold when the hand slows, and once more when it rests:
// then every step is one figure of two digits (7.6, 7.7), and of three digits if the hand goes on resting (WM, 23 Dec
// 2026: 7.7 million was very hard to set). − and + step at whatever level is open. No keyboard, no unit buttons.
// Built from the working page WM tuned on an iPhone; the rules and their settings are in engine/dial.ts.
import { useCallback, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type Ref } from 'react';
import {
  chosenStop,
  dialScale,
  DWELL,
  FLING,
  gaugeOf,
  inShort,
  inWords,
  leftExact,
  levelForSpeed,
  mainFrom,
  nearestStop,
  OPEN,
  PITCH,
  placeAt,
  REST,
  REST_AGAIN,
  restLevel,
  runOnStop,
  sensedVelocity,
  SLOW,
  spotOf,
  startStop,
  stepFrom,
  STRAY,
  toThree,
  toTwo,
  type DialKind,
  type DialLevel,
  type DialScale,
} from '../engine/dial';
import './dial.css';

type View = { index: number; level: DialLevel; touched: boolean };
type From = 'start' | 'drag' | 'step' | 'key' | 'wheel';
type Sample = { at: number; x: number; index: number };
/** `opened`: the stop it stood on when a rest first brought finer steps in during this touch; `again`: when a second rest brought the third digit. */
type Hand = { x: number; at: number; velocity: number; slowSince: number | null; trail: Sample[]; anchor: number; anchorAt: number; movedAt: number; opened: number | null; again: number | null };
type Glide = { from: number; tau: number; running: boolean; place0: number; spot0: number; place: number; spot: number };

type Engine = {
  lay: () => void;
  step: (by: 1 | -1, from: From) => void;
  toMain: (by: 1 | -1) => void;
  toEnd: (by: 1 | -1) => void;
  level: () => DialLevel;
  setLevel: (next: DialLevel) => void;
  stop: () => void;
};

// Where the scale is drawn, in px from the top of the dial: its line, the ticks under it and the figures under those.
const LINE = 18;
const LABELS = 58;

const still = (): boolean => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** The dial itself: the scale on a canvas, and a hand read by the rules of engine/dial.ts. */
const makeDial = (dial: HTMLDivElement, canvas: HTMLCanvasElement, scale: DialScale, unit: string, start: View, show: (view: View) => void): Engine => {
  const pen = canvas.getContext('2d');
  const last = scale.stops.length - 1;
  const mains = scale.main.length;
  let { index, level, touched } = start;
  let place = scale.at[index]; // where the scale is, counted in main stops (between stops while it is moving)
  let spot = index; // the same, counted in stops of every kind
  let zoom = 1; // 1 closed up, OPEN for a slow hand
  let deep = 0; // 0 to 1: how far a resting hand's steps have come in
  let gauge = gaugeOf(3); // px to a stop while they are in: 1 with the figures of two digits, EXACT with those of three
  let wide = 0;
  let high = 0;
  let hand: Hand | null = null;
  let glide: Glide | null = null;
  let frame = 0;
  let then = 0;
  let ink = '#33302e';
  let soft = '#66605c';
  let label = '12px sans-serif';

  const draw = (): void => {
    if (!pen || !wide) return;
    const p = PITCH * zoom;
    const mid = wide / 2;
    const open = Math.max(0, Math.min(1, (zoom - 1.2) / 1.4)); // how far the finer stops have come in
    // Closed up or opened up, a stop's distance from the pointer goes by its place on the scale. With a resting hand's
    // steps in, it goes by the count of stops, so every step is the same travel.
    const xOf = (at: number, i: number): number => Math.round(mid + (at - place) * p * (1 - deep) + (i - spot) * gauge * deep);
    const seen = (x: number): boolean => x > -40 && x < wide + 40;
    pen.clearRect(0, 0, wide, high);
    pen.fillStyle = ink;
    pen.fillRect(0, LINE, wide, 1);
    pen.textAlign = 'center';
    pen.textBaseline = 'alphabetic';
    pen.font = label;
    if (deep > 0) {
      // A resting hand's steps. Every figure of two digits: a longer tick at each whole figure and each half, and a
      // label at those. Then, as it opens once more, every figure of three: a longer tick at each fifth and tenth, and
      // a label at each fifth.
      const named = Math.max(0, Math.min(1, (deep - 0.6) / 0.4));
      const third = Math.max(0, Math.min(1, (gauge - 2) / 4)); // how far the figures of three digits have come in
      const near = Math.round(spot);
      const reach = Math.ceil((wide / 2 + 40) / gauge);
      for (let i = Math.max(0, near - reach); i <= Math.min(last, near + reach); i += 1) {
        const n = scale.lead[i];
        const two = n % 10 === 0;
        if (!two && third === 0) continue;
        const x = xOf(scale.at[i], i);
        if (!seen(x)) continue;
        pen.globalAlpha = two ? deep : deep * third;
        pen.fillStyle = ink;
        pen.fillRect(x, LINE + 1, 1, third < 0.5 ? (n % 100 === 0 ? 11 : n % 50 === 0 ? 8 : 5) : two ? 9 : n % 5 === 0 ? 7 : 4);
        const shown = n % 50 === 0 ? named : n % 5 === 0 ? named * third : 0;
        if (shown > 0) {
          pen.globalAlpha = shown;
          pen.fillStyle = soft;
          pen.fillText(inShort(scale.stops[i]), x, LABELS);
        }
      }
      pen.globalAlpha = 1;
    }
    if (open > 0) {
      pen.globalAlpha = open;
      pen.fillStyle = ink;
      for (const i of scale.fineStop) {
        if (Number.isInteger(scale.at[i])) continue; // a main stop: drawn below
        const x = xOf(scale.at[i], i);
        if (seen(x)) pen.fillRect(x, LINE + 1, 1, 6);
      }
      pen.globalAlpha = 1;
    }
    for (let k = 0; k < mains; k += 1) {
      const x = xOf(k, scale.mainStop[k]);
      if (!seen(x)) continue;
      const lead = k % 10;
      pen.fillStyle = ink;
      if (lead === 0) pen.fillRect(x - 1, LINE + 1, 2, 22);
      else pen.fillRect(x, LINE + 1, 1, lead === 3 || lead === 7 ? 15 : 9);
      // The powers of ten in words; once it has opened up, every main stop in short; with the exact steps in, their own labels.
      pen.fillStyle = soft;
      if (lead === 0 && open < 1) {
        pen.globalAlpha = 1 - open;
        pen.fillText(unit === 'people' ? inWords(scale.main[k]) : `${inWords(scale.main[k])} ${unit}`, x, LABELS);
      }
      if (open > 0 && deep < 1) {
        pen.globalAlpha = open * (1 - deep);
        pen.fillText(inShort(scale.main[k]), x, LABELS);
      }
      pen.globalAlpha = 1;
    }
    // For the tests, and for nothing else: where the scale stands.
    dial.dataset.zoom = zoom.toFixed(2);
    dial.dataset.deep = deep.toFixed(2);
    dial.dataset.gauge = gauge.toFixed(2);
    dial.dataset.place = place.toFixed(3);
  };

  const view = (): void => show({ index, level, touched });
  const setLevel = (next: DialLevel): void => {
    if (next === level) return;
    level = next;
    view();
  };
  const run = (): void => {
    if (!frame) {
      then = performance.now();
      frame = requestAnimationFrame(tick);
    }
  };
  /** Sets it gliding to a stop. */
  const glideTo = (to: number, tau: number, running: boolean): void => {
    glide = { from: performance.now(), tau, running, place0: place, spot0: spot, place: scale.at[to], spot: to };
  };
  /** A hand takes the dial: a glide to a stop is finished at once, so the hand starts from the stop; a run-on is caught where it is. */
  const take = (): void => {
    if (glide && !glide.running) {
      place = glide.place;
      spot = glide.spot;
    }
    glide = null;
  };
  const setIndex = (next: number, from: From): void => {
    index = Math.max(0, Math.min(last, next));
    if (from !== 'start') touched = true;
    // A step, a key or the wheel is a careful move: the finer stops come in, and the scale goes to the stop.
    if ((from === 'step' || from === 'key' || from === 'wheel') && level === 0) level = 1;
    view();
    if (from !== 'drag') {
      glideTo(index, 60, false);
      run();
    }
  };

  function tick(now: number): void {
    frame = 0;
    const dt = Math.max(1, Math.min(64, now - then));
    then = now;
    const calm = still();
    // A hand that has stopped is a slow hand, and one that goes on resting gets finer steps: the figures of two digits,
    // then (still resting) those of three. The figure it stopped on stays.
    if (hand && level === 0 && now - hand.movedAt >= DWELL) {
      setLevel(1);
      glideTo(index, 60, false);
    }
    if (hand && level < 2 && now - hand.anchorAt >= REST) {
      level = restLevel(scale, index);
      setIndex(index, 'drag'); // a rest counts as an answer
      hand.opened = index;
      hand.anchorAt = now; // a second rest is counted from here
      spot = index;
      glideTo(index, 60, false);
    } else if (hand && level === 2 && now - hand.anchorAt >= REST_AGAIN) {
      level = 3;
      view();
      hand.again = index;
      spot = index;
      glideTo(index, 60, false);
    }
    const goal = level >= 1 ? OPEN : 1;
    zoom += (goal - zoom) * (1 - Math.exp(-dt / 90));
    if (calm || Math.abs(goal - zoom) < 0.004) zoom = goal;
    const depth = level >= 2 ? 1 : 0;
    // The travel to a stop goes with the level. Coming in from the scale it is set at once; from two digits to three
    // (or back) it opens over a moment, as the scale does for a slow hand. Going out, it stays as it was.
    const travel = level >= 2 ? gaugeOf(level) : gauge;
    if (calm || deep < 0.02) gauge = travel;
    else gauge += (travel - gauge) * (1 - Math.exp(-dt / 90));
    if (Math.abs(travel - gauge) < 0.02) gauge = travel;
    deep += (depth - deep) * (1 - Math.exp(-dt / 110));
    if (calm || Math.abs(depth - deep) < 0.004) deep = depth;
    if (glide) {
      const left = calm ? 0 : Math.exp(-(now - glide.from) / glide.tau);
      place = glide.place - (glide.place - glide.place0) * left;
      spot = glide.spot - (glide.spot - glide.spot0) * left;
      if (Math.abs(glide.place - place) < 0.02 && (deep === 0 || Math.abs(glide.spot - spot) < 0.05)) {
        place = glide.place;
        spot = glide.spot;
      }
      if (glide.running) setIndex(chosenStop(scale, 0, place, spot, index), 'drag');
      if (place === glide.place) glide = null;
    }
    draw();
    if (hand || glide || zoom !== goal || deep !== depth || gauge !== travel) run();
  }

  /** How fast the hand is going, and what that opens or closes. Returns how far it has moved. */
  const sense = (held: Hand, event: PointerEvent): number => {
    const dx = event.clientX - held.x;
    held.velocity = sensedVelocity(held.velocity, dx, Math.max(1, event.timeStamp - held.at));
    held.x = event.clientX;
    held.at = event.timeStamp;
    const speed = Math.abs(held.velocity);
    if (level >= 2) {
      // A resting hand's steps stay in until the hand really moves off.
      const since = held.trail.filter((sample) => sample.at <= event.timeStamp - 120).pop() ?? held.trail[0];
      if (since && leftExact(event.clientX - since.x)) {
        setLevel(1);
        held.slowSince = null;
      }
    } else {
      if (speed < SLOW) held.slowSince ??= event.timeStamp;
      else held.slowSince = null;
      setLevel(levelForSpeed(level, speed, held.slowSince === null ? null : event.timeStamp - held.slowSince));
    }
    // A hand that strays is not resting.
    if (Math.abs(event.clientX - held.anchor) > STRAY) {
      held.anchor = event.clientX;
      held.anchorAt = performance.now();
    }
    return dx;
  };
  const leaveTrail = (held: Hand, event: PointerEvent): void => {
    held.trail.push({ at: event.timeStamp, x: event.clientX, index });
    if (held.trail.length > 60) held.trail.shift();
  };

  const down = (event: PointerEvent): void => {
    if (event.button > 0) return;
    try {
      dial.setPointerCapture(event.pointerId);
    } catch {
      // A pointer that has already gone: the dial is turned without it.
    }
    take();
    if (level < 2) spot = spotOf(scale, place);
    const now = performance.now();
    hand = { x: event.clientX, at: event.timeStamp, velocity: 0, slowSince: null, trail: [], anchor: event.clientX, anchorAt: now, movedAt: now, opened: null, again: null };
    leaveTrail(hand, event);
    run();
  };
  const move = (event: PointerEvent): void => {
    if (!hand || event.clientX === hand.x) return;
    take();
    const dx = sense(hand, event);
    hand.movedAt = performance.now();
    if (level >= 2) {
      // a resting hand's steps: the same travel to each (EXACT px), whether it is a figure of two digits or of three
      spot = Math.max(0, Math.min(last, spot - dx / gaugeOf(level)));
      place = placeAt(scale, spot);
    } else {
      place = Math.max(0, Math.min(mains - 1, place - dx / (PITCH * zoom)));
      spot = spotOf(scale, place);
    }
    setIndex(chosenStop(scale, level, place, spot, index), 'drag');
    leaveTrail(hand, event);
    run();
  };
  const drop = (event: PointerEvent): void => {
    if (!hand) return;
    const { velocity, at, trail, opened, again } = hand;
    hand = null;
    const wasStill = event.timeStamp - at > 90;
    if (event.type === 'pointerup' && !wasStill && Math.abs(velocity) > FLING && level < 2) {
      // Let go at speed: it runs on, as far as the speed carries it, and comes to rest on a main stop.
      setLevel(0);
      glideTo(runOnStop(scale, place, velocity), 325, true);
    } else {
      // A finger rolls a little as it lifts. If it had been still, the answer is the stop it was resting on.
      if (event.type === 'pointerup' && event.pointerType !== 'mouse') {
        const before = trail.filter((sample) => sample.at <= event.timeStamp - 90).pop();
        if (before && before.index !== index && Math.abs(event.clientX - before.x) <= 6) setIndex(before.index, 'drag');
      }
      // Let go with a rest's steps in but not used (they came in during this touch, and the figure is as it was):
      // they go again, so that − and + step as they did. Once used, they stay until the hand moves off at speed.
      // The third digit first, back to the steps of two digits it came in over; then those, if they weren't used either.
      if (level === 3 && again === index) setLevel(2);
      if (level >= 2 && opened === index) setLevel(1);
      glideTo(index, 60, false);
    }
    run();
  };
  // The wheel, or two fingers on a trackpad: a step at a time.
  let turned = 0;
  const wheel = (event: WheelEvent): void => {
    event.preventDefault();
    turned += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    const steps = Math.trunc(turned / 30);
    if (!steps) return;
    turned -= steps * 30;
    for (let n = 0; n < Math.abs(steps); n += 1) setIndex(stepFrom(scale, level, index, steps > 0 ? 1 : -1), 'wheel');
  };
  const lay = (): void => {
    const styles = getComputedStyle(dial);
    ink = styles.getPropertyValue('--color-ink').trim() || ink;
    soft = styles.getPropertyValue('--color-ink-soft').trim() || soft;
    label = `12px ${styles.fontFamily}`;
    wide = dial.clientWidth;
    high = dial.clientHeight;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(wide * ratio);
    canvas.height = Math.round(high * ratio);
    canvas.style.width = `${wide}px`;
    canvas.style.height = `${high}px`;
    pen?.setTransform(ratio, 0, 0, ratio, 0, 0);
    draw();
  };

  dial.addEventListener('pointerdown', down);
  dial.addEventListener('pointermove', move);
  dial.addEventListener('pointerup', drop);
  dial.addEventListener('pointercancel', drop);
  dial.addEventListener('wheel', wheel, { passive: false });
  window.addEventListener('resize', lay);
  const theme = window.matchMedia?.('(prefers-color-scheme: dark)');
  theme?.addEventListener?.('change', lay);
  void document.fonts?.ready.then(lay);
  lay();

  return {
    lay,
    step: (by, from) => setIndex(stepFrom(scale, level, index, by), from),
    toMain: (by) => {
      if (level >= 2) level = 1;
      setIndex(mainFrom(scale, index, by), 'key');
    },
    toEnd: (by) => {
      if (level >= 2) level = 1;
      setIndex(by > 0 ? last : 0, 'key');
    },
    level: () => level,
    setLevel,
    stop: () => {
      cancelAnimationFrame(frame);
      dial.removeEventListener('pointerdown', down);
      dial.removeEventListener('pointermove', move);
      dial.removeEventListener('pointerup', drop);
      dial.removeEventListener('pointercancel', drop);
      dial.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', lay);
      theme?.removeEventListener?.('change', lay);
    },
  };
};

type Props = {
  kind: DialKind;
  /** What is counted, after the figure: "people", "km²", "sq mi". */
  unit: string;
  /** The dial's name for a screen reader: "Population", "Area in km²". */
  label: string;
  /** The answer so far, in the scale's own unit; null until the dial has been moved. */
  value: number | null;
  onChange: (value: number) => void;
  dialRef?: Ref<HTMLDivElement>;
  describedBy?: string;
  invalid?: boolean;
};

export const Dial = ({ kind, unit, label, value, onChange, dialRef, describedBy, invalid }: Props) => {
  const scale = dialScale(kind);
  const [view, setView] = useState<View>(() => (value === null ? { index: startStop(scale), level: 0, touched: false } : { index: nearestStop(scale, value), level: 1, touched: true }));
  const node = useRef<HTMLDivElement | null>(null);
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const engine = useRef<Engine | null>(null);
  const holding = useRef({ wait: 0, every: 0 });
  // The newest of each, for a dial that lives as long as its question.
  const latest = useRef({ onChange, view });
  latest.current.onChange = onChange;

  useEffect(() => {
    if (!node.current || !canvas.current) return undefined;
    const made = makeDial(node.current, canvas.current, scale, unit, latest.current.view, (next) => {
      const was = latest.current.view;
      latest.current.view = next;
      setView(next);
      if (next.touched && (!was.touched || was.index !== next.index)) latest.current.onChange(scale.stops[next.index]);
    });
    engine.current = made;
    return () => {
      made.stop();
      engine.current = null;
    };
  }, [scale, unit]);

  const setNode = useCallback(
    (element: HTMLDivElement | null): void => {
      node.current = element;
      if (typeof dialRef === 'function') dialRef(element);
      else if (dialRef) dialRef.current = element;
    },
    [dialRef],
  );

  const release = (): void => {
    window.clearTimeout(holding.current.wait);
    window.clearInterval(holding.current.every);
    holding.current = { wait: 0, every: 0 };
  };
  useEffect(() => release, []);

  // − and +: one step, a finer one or, while a resting hand's steps are in, one of those. Held down it runs on, by
  // bigger steps after a moment.
  const press = (by: 1 | -1) => (event: ReactPointerEvent<HTMLButtonElement>) => {
    const made = engine.current;
    if (!made || event.button > 0 || event.currentTarget.disabled) return;
    made.step(by, 'step');
    release();
    let ran = 0;
    const far = made.level() >= 2 ? 24 : 12; // a rest's steps first, then finer ones, then main stops
    holding.current.wait = window.setTimeout(() => {
      holding.current.every = window.setInterval(() => {
        ran += 1;
        if (ran > far) {
          made.toMain(by);
        } else {
          if (ran > 12 && made.level() >= 2) made.setLevel(1);
          made.step(by, 'step');
        }
      }, 70);
    }, 380);
  };
  const stepper = (by: 1 | -1, name: string, sign: string, disabled: boolean) => (
    <button
      type="button"
      className="dial-step"
      aria-label={name}
      disabled={disabled}
      onPointerDown={press(by)}
      onPointerUp={release}
      onPointerCancel={release}
      onPointerLeave={release}
      // Pressed from the keyboard: a click with no pointer before it.
      onClick={(event) => {
        if (event.detail === 0) engine.current?.step(by, 'step');
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      {sign}
    </button>
  );

  // Keys: the arrows a finer stop (with Alt, a figure of two digits; with Shift, an exact step of three), Page Up and
  // Down a main one, Home and End the ends.
  const onKey = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    const made = engine.current;
    if (!made) return;
    const by = ({ ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1 } as const)[event.key as 'ArrowLeft'];
    if (by) {
      if (event.shiftKey) made.setLevel(3);
      else if (event.altKey) made.setLevel(2);
      made.step(by, 'key');
    } else if (event.key === 'PageUp') made.toMain(1);
    else if (event.key === 'PageDown') made.toMain(-1);
    else if (event.key === 'Home') made.toEnd(-1);
    else if (event.key === 'End') made.toEnd(1);
    else if (event.key === 'Enter') event.currentTarget.closest('form')?.requestSubmit();
    else return;
    event.preventDefault();
  };

  const figure = scale.stops[view.index];
  return (
    <div className={['dial-entry', view.touched ? '' : 'unset', view.level >= 1 ? 'fine' : '', view.level === 3 ? 'exact' : ''].filter(Boolean).join(' ')}>
      <div className="dial-stepper">
        {stepper(-1, 'A little less', '−', view.index === 0)}
        {/* What the dial reads. A screen reader has it from the dial itself. */}
        <div className="dial-readout" aria-hidden="true">
          {/* With a rest's steps in, the digits they step by, always: 7.0 million, then 7.00 million. Otherwise as many as the figure has. */}
          <output>{view.level === 3 ? toThree(figure) : view.level === 2 ? toTwo(figure) : inWords(figure)}</output>
          <span className="dial-unit">{view.touched ? (view.level === 3 ? `${unit} · exact` : unit) : `${unit} · slide to answer`}</span>
        </div>
        {stepper(1, 'A little more', '+', view.index === scale.stops.length - 1)}
      </div>
      <div className="dial-scale">
        <div
          ref={setNode}
          className="dial"
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={scale.stops.length - 1}
          aria-valuenow={view.index}
          aria-valuetext={view.touched ? `${inWords(figure)} ${unit}` : `Not set. ${inWords(figure)} ${unit}`}
          aria-describedby={describedBy}
          aria-invalid={invalid || undefined}
          // For the tests: the figure it reads, and which stops are open.
          data-value={figure}
          data-level={view.level}
          onKeyDown={onKey}
        >
          <canvas ref={canvas} aria-hidden="true" />
          <div className="dial-pointer" />
        </div>
      </div>
    </div>
  );
};
