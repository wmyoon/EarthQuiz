// The `test` every spec uses: Playwright's own, with the game's sound muted in every page.
//
// Muting happens in the test browser only, before any page script runs: every Web Audio connection to
// the speakers goes through a gain node set to 0. The app itself is unchanged (no test flag in the
// shipped code, so nothing here can mute a real player), its sound switch still starts on, and the
// cues are still built and played into the graph, so the sound test can count them. Chromium also
// runs with --mute-audio (playwright.config.ts).
//
// Each page counts what it made, for checks: window.__audio = { oscillators, connections, muted, gates },
// where `gates` are the silent gain nodes in front of the speakers.
//
// Shared test fixture for the specs written before the beta (docs/LEADERBOARD-PLAN.md): every page in
// the test's browser context starts as a player who isn't in the beta and has been asked (the state left
// when the beta wasn't open: `beta: { declined: true }`). So the join prompt doesn't stand over Home, a
// deep link doesn't join the beta, and nothing is sent. Nothing about the app changes: the store is read
// exactly as the app stores it, with `beta: { declined: true }` added when it is missing (and an empty
// store with only that when there is none yet). e2e/beta.spec.ts uses `mutedTest` (sound muted
// only) and sees the real first launch.
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';
export type { Page } from '@playwright/test';

/** Runs in the page before its own scripts (also exported for the check that it works). */
export const muteAudio = (): void => {
  const w = window as unknown as {
    __audio?: { oscillators: number; connections: number; muted: number; gates: GainNode[] };
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  if (w.__audio || typeof AudioNode === 'undefined') return;
  const audio = { oscillators: 0, connections: 0, muted: 0, gates: [] as GainNode[] };
  w.__audio = audio;
  const mutes = new WeakMap<AudioDestinationNode, GainNode>();
  const connect = AudioNode.prototype.connect as (this: AudioNode, ...args: unknown[]) => unknown;
  /** One silent gain node per context, in front of its speakers. */
  const muteFor = (node: AudioNode, destination: AudioDestinationNode): GainNode => {
    let gate = mutes.get(destination);
    if (!gate) {
      gate = node.context.createGain();
      gate.gain.value = 0;
      connect.call(gate, destination);
      mutes.set(destination, gate);
      audio.gates.push(gate);
    }
    return gate;
  };
  AudioNode.prototype.connect = function (this: AudioNode, ...args: unknown[]) {
    const [target] = args;
    if (target instanceof AudioDestinationNode) {
      audio.connections += 1;
      const gate = muteFor(this, target);
      if (this !== gate) {
        audio.muted += 1;
        return connect.call(this, gate, ...args.slice(1));
      }
    }
    return connect.call(this, ...args);
  } as typeof AudioNode.prototype.connect;
  for (const Ctor of new Set([w.AudioContext, w.webkitAudioContext])) {
    if (!Ctor) continue;
    const create = Ctor.prototype.createOscillator;
    Ctor.prototype.createOscillator = function (this: AudioContext) {
      audio.oscillators += 1;
      return create.call(this);
    };
  }
};

/** Runs in the page before its scripts: the v3 store, as read by the app, always has a beta answer. */
const declineBeta = (): void => {
  const KEY = 'geofusion-v3';
  const getItem = Storage.prototype.getItem;
  Storage.prototype.getItem = function (this: Storage, key: string): string | null {
    const value = getItem.call(this, key);
    if (key !== KEY || this !== window.localStorage) return value;
    if (value === null) {
      return JSON.stringify({ version: 3, savedAt: '2026-01-01T00:00:00.000Z', scopes: { world: {}, china: {} }, beta: { declined: true } });
    }
    try {
      const store = JSON.parse(value) as { beta?: unknown } | null;
      if (store && typeof store === 'object' && !store.beta) return JSON.stringify({ ...store, beta: { declined: true } });
    } catch {
      // not JSON: the app handles it as it always has
    }
    return value;
  };
};

/** Sound muted only: for e2e/beta.spec.ts, which needs the real first launch. */
export const mutedTest = base.extend({
  context: async ({ context }, provide) => {
    await context.addInitScript(muteAudio);
    await provide(context);
  },
});

/** Sound muted, and the player has already declined the beta. */
export const test = base.extend({
  context: async ({ context }, provide) => {
    await context.addInitScript(muteAudio);
    await context.addInitScript(declineBeta);
    await provide(context);
  },
});
