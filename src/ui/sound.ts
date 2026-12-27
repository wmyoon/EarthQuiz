// Sound effects. Short tones made in the browser with the Web Audio API: no audio files, no
// downloads, nothing fetched. Each sound repeats something that is already shown on screen
// (the score band, a finished round, a new stamp), so turning sound off loses nothing.
//
// Rules, from the research for this feature (WM, 7 Dec 2026):
// - Sounds play only in answer to something the player did. Nothing plays on load, and there is no
//   music, so WCAG 1.4.2 (audio that starts on its own) never applies.
// - On iOS the audio session is "ambient": a podcast or music keeps playing, and the silent switch
//   mutes the game. The app never overrides the switch.
// - The audio context starts only on a tap or key press (browsers' autoplay rules). It is suspended
//   while the page is hidden, to save battery.
// - One on/off switch, kept on this device: in Settings, and beside the title all through a game.
// - Quiet and short: soft attack and release (no clicks), at most about two thirds of a second.
import { useSyncExternalStore } from 'react';
import { loadSettings, onSettingsChange, saveSettings, STORE_KEY } from '../store/progress';
import { scoreBand, ScoreBand } from '../engine/scoring';

export type Cue = ScoreBand | 'round' | 'stamp';

type Note = { freq: number; at: number; length: number; type?: OscillatorType; level?: number; slideTo?: number };

/** The sounds, as notes: frequency (Hz), start and length (seconds). A note fades from its start. */
export const CUES: Record<Cue, Note[]> = {
  // Great: two bright, rising notes. They are in the key the pin's tap ends on, a breath after it: a score often
  // follows a drop, and the two clashed (WM, 16 Dec 2026).
  great: [
    { freq: 783.99, at: 0.05, length: 0.12, type: 'triangle', level: 0.8 },
    { freq: 1174.66, at: 0.14, length: 0.28, type: 'triangle', level: 0.8 },
  ],
  // Good and close: one soft middle note for both (WM, 16 Dec 2026).
  good: [{ freq: 523.25, at: 0, length: 0.2, type: 'sine', level: 0.8 }],
  close: [{ freq: 523.25, at: 0, length: 0.2, type: 'sine', level: 0.8 }],
  // Miss: a low note that falls a little. Soft, not a buzzer.
  miss: [{ freq: 220, at: 0, length: 0.26, type: 'sine', slideTo: 175 }],
  // A finished round: great's two notes grown into a quick run up the G major chord, the top one left to ring.
  round: [
    { freq: 783.99, at: 0.05, length: 0.12, type: 'triangle', level: 0.8 },
    { freq: 987.77, at: 0.12, length: 0.12, type: 'triangle', level: 0.85 },
    { freq: 1174.66, at: 0.19, length: 0.12, type: 'triangle', level: 0.9 },
    { freq: 1567.98, at: 0.26, length: 0.38, type: 'triangle', level: 0.9 },
  ],
  // A new Passport stamp: a soft thump, then a bell.
  stamp: [
    { freq: 140, at: 0, length: 0.1, type: 'sine', slideTo: 70 },
    { freq: 1567.98, at: 0.08, length: 0.45, type: 'sine', level: 0.5 },
  ],
};

/**
 * How a pin goes down on the globe (Globe3D.tsx), in ms: its fall (WM chose the time, 24 Dec 2026), then how long it
 * stands there before it is the answer. Moving the globe until then calls it off.
 */
export const DROP = { fall: 350, settle: 240 };

const MASTER = 0.2;

let context: AudioContext | null = null;
let primed = false;

// The setting, read once and kept (D4a): it was re-read from the whole store on every tap. It is read
// again after a settings save or import here, or another tab's write.
let soundOn: boolean | null = null;
const enabled = (): boolean => {
  if (soundOn === null) soundOn = loadSettings().sound !== 'off';
  return soundOn;
};
const forgetSetting = (): void => {
  soundOn = null;
};
if (typeof window !== 'undefined') {
  onSettingsChange(forgetSetting);
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === STORE_KEY) forgetSetting();
  });
}

const GESTURES = ['pointerdown', 'keydown', 'touchend'] as const;
const GESTURE_OPTIONS = { capture: true, passive: true } as const;
/** Once audio is running, the first-gesture listeners have done their job. */
const stopListening = (): void => {
  for (const type of GESTURES) window.removeEventListener(type, unlock, GESTURE_OPTIONS);
};

/** Creates (or wakes) the audio context. Called from a tap or key press, so the browser allows it. */
const unlock = (): void => {
  if (!enabled()) return;
  try {
    if (!context) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      // iOS: mix with other audio and obey the silent switch.
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'ambient';
      context = new Ctor();
    }
    if (context.state === 'running') stopListening();
    else if (context.state !== 'closed') {
      const ctx = context;
      void ctx.resume().then(() => {
        if (ctx.state === 'running') stopListening();
      }, () => undefined);
    }
  } catch {
    context = null;
  }
};

const listen = (): void => {
  for (const type of GESTURES) window.addEventListener(type, unlock, GESTURE_OPTIONS);
};

/** Listens for the first gestures, so a sound triggered by one already has a running context. */
export const primeSound = (): void => {
  if (primed || typeof window === 'undefined') return;
  primed = true;
  listen();
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (context?.state === 'running') void context.suspend();
    listen(); // the first touch back wakes it: waking takes a moment, and a pin's fall is short
  });
};

/** The audio context, if a sound may play now: not with sound off or the page hidden, nor before a tap has unlocked it. */
const player = (): AudioContext | null => {
  if (!enabled() || typeof document === 'undefined' || document.hidden) return null;
  unlock();
  return context && context.state !== 'closed' ? context : null;
};

/** One sound's way out to the speakers. */
const output = (ctx: AudioContext): GainNode => {
  const out = ctx.createGain();
  out.gain.value = MASTER;
  out.connect(ctx.destination);
  return out;
};

/** A tone between two times, silent until its level is set. Returns its pitch and its level. */
const tone = (out: GainNode, type: OscillatorType, from: number, to: number): [AudioParam, AudioParam] => {
  const osc = out.context.createOscillator();
  const env = out.context.createGain();
  osc.type = type;
  env.gain.setValueAtTime(0.0001, from);
  osc.connect(env).connect(out);
  osc.start(from);
  osc.stop(to);
  return [osc.frequency, env.gain];
};

/** Plays a cue now, or after `delay` seconds. Silent when sound is off, the page is hidden, or no
 *  tap has unlocked audio yet (so nothing ever plays on load). */
export const play = (cue: Cue, delay = 0): void => {
  const ctx = player();
  if (!ctx) return;
  try {
    const start = ctx.currentTime + 0.01 + delay;
    const out = output(ctx);
    for (const note of CUES[cue]) {
      const t0 = start + note.at;
      const t1 = t0 + note.length;
      const [pitch, level] = tone(out, note.type ?? 'sine', t0, t1 + 0.02);
      pitch.setValueAtTime(note.freq, t0);
      if (note.slideTo) pitch.exponentialRampToValueAtTime(note.slideTo, t1);
      // A 10 ms attack and an exponential release: no clicks.
      level.exponentialRampToValueAtTime(note.level ?? 1, t0 + 0.01);
      level.exponentialRampToValueAtTime(0.0001, t1);
    }
  } catch {
    // Sound is extra: a failure never interrupts the game.
  }
};

/** A delay the browser reports (s), if it can be one: after a return from another app, Safari's is from before it left. */
const believable = (late: number | undefined): number => (late && late > 0 && late < 0.35 ? late : 0);

/**
 * The audio clock's time for a moment on the page's clock (performance.now(), in ms) to be heard then. A sound comes out
 * a little after its time, through wireless headphones a good deal, so it is set that much earlier. Browsers report that
 * delay in either of two ways: the longer of the two is taken.
 */
const heardAt = (ctx: AudioContext, at: number): number => {
  const plain = ctx.currentTime + (at - performance.now()) / 1000;
  const { contextTime = 0, performanceTime = 0 } = ctx.getOutputTimestamp?.() ?? {};
  const stamped = contextTime > 0 && performanceTime > 0 ? plain - (contextTime + (at - performanceTime) / 1000) : 0;
  return plain - Math.max(believable(stamped), believable(ctx.outputLatency));
};

/** The whistle's pitch (Hz) when this share of the fall's time has passed: it comes down as the pin does. */
const whistleAt = (passed: number): number => 294 * (880 / 294) ** (1 - passed ** 2);

/**
 * A pin's drop, heard: a soft whistle that comes down with it, then a tap as it lands. `lands` is that moment on the
 * page's clock, taken from the fall itself (Globe3D.tsx). If the sound has to wake first, it joins the fall where it has
 * got to, so the tap is still on time. Returns the way to cut it short.
 */
export const playDrop = (lands: number): (() => void) => {
  const ctx = player();
  let out: GainNode | null = null;
  let off = false;
  const begin = (): void => {
    // More than a moment after the landing, a tap would no longer belong to it.
    if (!ctx || off || ctx.state !== 'running' || performance.now() > lands + 80) return;
    try {
      out = output(ctx);
      const fall = DROP.fall / 1000;
      const tap = Math.max(ctx.currentTime, heardAt(ctx, lands));
      const from = Math.max(ctx.currentTime, tap - fall);
      if (tap - from > 0.06) {
        const [pitch, level] = tone(out, 'sine', from, tap + 0.01);
        const steps = 12;
        for (let i = 0; i <= steps; i += 1) {
          const t = from + ((tap - from) * i) / steps;
          const hz = whistleAt(1 - (tap - t) / fall);
          if (i) pitch.exponentialRampToValueAtTime(hz, t);
          else pitch.setValueAtTime(hz, t);
        }
        // A little louder as it nears, and gone as the tap begins.
        level.exponentialRampToValueAtTime(0.24, from + 0.012);
        level.linearRampToValueAtTime(0.36, tap - 0.02);
        level.linearRampToValueAtTime(0.0001, tap);
      }
      // It starts at once (in 3 ms), as a knock does, so the ear puts the landing there.
      const [pitch, level] = tone(out, 'triangle', tap, tap + 0.18);
      pitch.setValueAtTime(587.33, tap);
      pitch.exponentialRampToValueAtTime(392, tap + 0.16);
      level.exponentialRampToValueAtTime(0.8, tap + 0.003);
      level.setValueAtTime(0.8, tap + 0.05);
      level.exponentialRampToValueAtTime(0.0001, tap + 0.16);
    } catch {
      // Sound is extra: a failure never interrupts the game.
    }
  };
  if (ctx?.state === 'running') begin();
  else void ctx?.resume().then(begin, () => undefined);
  return () => {
    off = true;
    out?.gain.setTargetAtTime(0, out.context.currentTime, 0.01); // a quick fade: no click
  };
};

/** The cue for an answer's score: the same four bands the screen shows. */
export const playScore = (score: number): void => play(scoreBand(score));

// --- The on/off switch -------------------------------------------------------------------------

const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
};

export const setSoundOn = (on: boolean): void => {
  saveSettings({ sound: on ? 'on' : 'off' });
  // Kept even if saving failed, so the switch still works for this visit.
  soundOn = on;
  if (!on && context?.state === 'running') void context.suspend();
  listeners.forEach((listener) => listener());
};

export const useSoundOn = (): boolean => useSyncExternalStore(subscribe, enabled, () => true);
