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
// - One on/off switch, kept on this device, and shown in the top bar and every round's header.
// - Quiet and short: soft attack and release (no clicks), at most about half a second (the pin's drop
//   lasts as long as its animation: 0.8 s).
import { useSyncExternalStore } from 'react';
import { loadSettings, onSettingsChange, saveSettings, STORE_KEY } from '../store/progress';
import { scoreBand, ScoreBand } from '../engine/scoring';

export type Cue = ScoreBand | 'round' | 'stamp' | 'drop';

type Note = { freq: number; at: number; length: number; type?: OscillatorType; level?: number; slideTo?: number; hold?: number };

/** The sounds, as notes: frequency (Hz), start and length (seconds). A note fades from its start, or after `hold`. */
export const CUES: Record<Cue, Note[]> = {
  // Great: a quick, bright run up a G major chord, its top note left to ring. It is in the key the pin's tap ends on,
  // a breath after it: a score often follows a drop, and the two clashed (WM, 16 Dec 2026).
  great: [
    { freq: 783.99, at: 0.05, length: 0.12, type: 'triangle', level: 0.8 },
    { freq: 987.77, at: 0.12, length: 0.12, type: 'triangle', level: 0.85 },
    { freq: 1174.66, at: 0.19, length: 0.12, type: 'triangle', level: 0.9 },
    { freq: 1567.98, at: 0.26, length: 0.38, type: 'triangle', level: 0.9 },
  ],
  // Good: the same spring, in two notes.
  good: [
    { freq: 783.99, at: 0.05, length: 0.12, type: 'triangle', level: 0.8 },
    { freq: 1174.66, at: 0.14, length: 0.28, type: 'triangle', level: 0.8 },
  ],
  // Close: one soft middle note.
  close: [{ freq: 523.25, at: 0, length: 0.2, type: 'sine', level: 0.8 }],
  // Miss: a low note that falls a little. Soft, not a buzzer.
  miss: [{ freq: 220, at: 0, length: 0.26, type: 'sine', slideTo: 175 }],
  // A finished round: a rising arpeggio.
  round: [
    { freq: 523.25, at: 0, length: 0.14, type: 'triangle' },
    { freq: 659.25, at: 0.1, length: 0.14, type: 'triangle' },
    { freq: 783.99, at: 0.2, length: 0.14, type: 'triangle' },
    { freq: 1046.5, at: 0.3, length: 0.3, type: 'triangle' },
  ],
  // A new Passport stamp: a soft thump, then a bell.
  stamp: [
    { freq: 140, at: 0, length: 0.1, type: 'sine', slideTo: 70 },
    { freq: 1567.98, at: 0.08, length: 0.45, type: 'sine', level: 0.5 },
  ],
  // A pin dropped at the crosshair: a soft falling whistle while its dot shrinks, then a tap as it settles. It
  // starts and ends with the animation (pin-lands in styles.css, 800 ms; a test compares the two).
  drop: [
    { freq: 880, at: 0, length: 0.68, type: 'sine', level: 0.35, slideTo: 294, hold: 0.45 },
    { freq: 587.33, at: 0.64, length: 0.16, type: 'triangle', level: 0.8, slideTo: 392, hold: 0.05 },
  ],
};

/** How long a pin takes to land: its sound, its animation, and the time to change your mind (Globe3D.tsx). */
export const DROP_MS = Math.round(1000 * Math.max(...CUES.drop.map((n) => n.at + n.length)));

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

/** Listens for the first gestures, so a sound triggered by one already has a running context. */
export const primeSound = (): void => {
  if (primed || typeof window === 'undefined') return;
  primed = true;
  for (const type of GESTURES) window.addEventListener(type, unlock, GESTURE_OPTIONS);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && context?.state === 'running') void context.suspend();
  });
};

/** Plays a cue now, or after `delay` seconds. Silent when sound is off, the page is hidden, or no
 *  tap has unlocked audio yet (so nothing ever plays on load). Returns a way to cut it short. */
export const play = (cue: Cue, delay = 0): (() => void) => {
  const nothing = (): void => undefined;
  if (!enabled() || typeof document === 'undefined' || document.hidden) return nothing;
  unlock();
  const ctx = context;
  if (!ctx || ctx.state === 'closed') return nothing;
  try {
    const start = ctx.currentTime + 0.01 + delay;
    const out = ctx.createGain();
    out.gain.value = MASTER;
    out.connect(ctx.destination);
    for (const note of CUES[cue]) {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      const t0 = start + note.at;
      const t1 = t0 + note.length;
      osc.type = note.type ?? 'sine';
      osc.frequency.setValueAtTime(note.freq, t0);
      if (note.slideTo) osc.frequency.exponentialRampToValueAtTime(note.slideTo, t1);
      // A 10 ms attack and an exponential release: no clicks.
      env.gain.setValueAtTime(0.0001, t0);
      env.gain.exponentialRampToValueAtTime(note.level ?? 1, t0 + 0.01);
      if (note.hold) env.gain.setValueAtTime(note.level ?? 1, t0 + note.hold);
      env.gain.exponentialRampToValueAtTime(0.0001, t1);
      osc.connect(env).connect(out);
      osc.start(t0);
      osc.stop(t1 + 0.02);
    }
    return () => {
      out.gain.setTargetAtTime(0, ctx.currentTime, 0.01); // a quick fade: no click
    };
  } catch {
    // Sound is extra: a failure never interrupts the game.
    return nothing;
  }
};

/** The cue for an answer's score: the same four bands the screen shows. */
export const playScore = (score: number): void => void play(scoreBand(score));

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
