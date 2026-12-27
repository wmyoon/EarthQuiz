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
// Shared test fixture for nearly every spec: the app can't be played without joining the beta (WM,
// 10 Dec 2026), so every page in the test's browser context starts as a tester who has joined, and the
// beta's API is answered here (nothing is sent to a server, the deployed one the smoke tests open included).
// Nothing about the app changes: the store is read exactly as the app stores it, with `beta` added when it
// is missing. e2e/beta.spec.ts and pages.spec.ts use `mutedTest` (sound muted only) and see the real first launch.
//
// Learn's window (how to use it, over Learn each time it opens: WM, 26 Dec 2026) is switched off here, as its box or
// Settings would switch it off, so that the many tests that open Learn find Learn. e2e/start.spec.ts switches it on.
import { BrowserContext, test as base } from '@playwright/test';
import { BETA_TERMS_VERSION } from '../src/api/contract';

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

/** The tester nearly every spec plays as. */
const TESTER = {
  key: 'T'.repeat(43),
  playerId: '42',
  name: 'Amber Heron 27',
  nameKind: 'madeup',
  termsVersion: BETA_TERMS_VERSION,
  acceptedAt: '2026-01-01T00:00:00.000Z',
};

/** Runs in the page before its scripts: the v3 store, as read by the app, always has a joined tester. */
const joinBeta = (tester: typeof TESTER): void => {
  const KEY = 'geofusion-v3';
  const getItem = Storage.prototype.getItem;
  Storage.prototype.getItem = function (this: Storage, key: string): string | null {
    const value = getItem.call(this, key);
    if (key !== KEY || this !== window.localStorage) return value;
    if (value === null) {
      return JSON.stringify({ version: 3, savedAt: '2026-01-01T00:00:00.000Z', scopes: { world: {}, china: {} }, beta: tester, settings: { dailyHelp: 'seen', skipStart: { learn: true } } });
    }
    try {
      const store = JSON.parse(value) as { beta?: unknown; settings?: { skipStart?: object } } | null;
      // Nor is a first Daily's line of rule (tested in beta.spec.ts): it is over the first question of the first one only.
      // Nor Learn's window, unless the test's own store says so.
      if (store && typeof store === 'object' && !store.beta) {
        return JSON.stringify({ ...store, beta: tester, settings: { dailyHelp: 'seen', ...store.settings, skipStart: { learn: true, ...store.settings?.skipStart } } });
      }
    } catch {
      // not JSON: the app handles it as it always has
    }
    return value;
  };
};

/** The beta's API: every call succeeds, the boards are empty, and nothing is kept. */
const answerApi = (context: BrowserContext): Promise<unknown> =>
  context.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const board = { rows: [], me: null, count: 0 };
    const body = path.endsWith('/events')
      ? { stored: 0 }
      : path.endsWith('/start')
        ? { startId: 'test-start', startedAt: new Date().toISOString() }
        : path.startsWith('/api/board')
          ? board
          : path === '/api/leagues/me'
            ? { leagues: [] }
            : { playerId: TESTER.playerId, name: TESTER.name, nameKind: TESTER.nameKind, termsVersion: TESTER.termsVersion };
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) }).catch(() => undefined); // the page has gone
  });

/** Sound muted only: for e2e/beta.spec.ts and the others that need the real first launch. */
export const mutedTest = base.extend({
  context: async ({ context }, provide) => {
    await context.addInitScript(muteAudio);
    await provide(context);
  },
});

/** Sound muted, and the player has joined the beta. */
export const test = base.extend({
  context: async ({ context }, provide) => {
    await context.addInitScript(muteAudio);
    await context.addInitScript(joinBeta, TESTER);
    await answerApi(context);
    await provide(context);
  },
});
