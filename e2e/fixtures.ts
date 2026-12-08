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

export const test = base.extend({
  context: async ({ context }, provide) => {
    await context.addInitScript(muteAudio);
    await provide(context);
  },
});
