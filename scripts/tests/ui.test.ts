// The interface: surface choice, design tokens, stylesheets, the place picker, sound.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import fs from 'node:fs';
import { loadSettings, saveMapChoice, saveSettings } from '../../src/store/progress.ts';
import { filterOptions } from '../../src/ui/NamePicker.tsx';
import { postmarkDate, postmarkLabel, postmarkLines } from '../../src/ui/Postmark.tsx';
import { CUES, DROP, playDrop, setSoundOn } from '../../src/ui/sound.ts';
import { chooseSurface } from '../../src/surfaces/capability.ts';
import { reloadOnce, untilReloaded } from '../../src/ui/Recovery.tsx';
import { TestCase, assertEqual, assert, memoryStorage } from './harness.ts';

export const uiTests: TestCase[] = [
  {
    // A screen file that failed to load makes the page reload, and the import then gives undefined
    // (vite:preloadError cancelled): 'undefined is not an object (evaluating n.Learn)', 14 Dec 2026.
    name: 'Screen loading: a cancelled load waits for the reload instead of throwing; a loaded screen passes through',
    run: async () => {
      const screen = { Learn: 'Learn' };
      assertEqual((await untilReloaded(screen)).Learn, 'Learn', 'a loaded screen passes through');
      const waiting = Promise.resolve(undefined as typeof screen | undefined)
        .then(untilReloaded)
        .then((m) => m.Learn);
      const settled = await Promise.race([waiting.then(() => 'settled', () => 'threw'), new Promise((r) => setTimeout(() => r('waiting'), 20))]);
      assertEqual(settled, 'waiting', 'undefined neither resolves nor throws');
    },
  },
  {
    // Safari words both the same way (15 Dec 2026). GitHub's checks have no Safari, hence its message here;
    // the real thing is in e2e/leaving.spec.ts.
    name: 'Screen loading: a file Safari cut off because the tab is leaving never reloads the page; one gone from the server does, once',
    run: async () => {
      const SAFARI = new Error('Importing a module script failed.');
      // The app waits up to 5 seconds here, so time is moved on by hand: each timer runs when its moment comes.
      let now = Date.now();
      let timers: Array<{ at: number; run: () => void }> = [];
      const settle = () => new Promise((r) => setImmediate(r));
      const pass = async (ms: number): Promise<void> => {
        const end = now + ms;
        await settle();
        for (;;) {
          const next = timers.filter((timer) => timer.at <= end).sort((a, b) => a.at - b.at)[0];
          if (!next) break;
          timers = timers.filter((timer) => timer !== next);
          now = next.at;
          next.run();
          await settle();
        }
        now = end;
      };
      class FakeDate extends Date {
        static now = () => now;
      }
      let reloads = 0;
      let answer: () => Promise<Response> = () => Promise.reject(new TypeError('Load failed'));
      const asked: string[] = [];
      const notes = new Map<string, string>();
      const stubs: Record<string, unknown> = {
        Date: FakeDate,
        setTimeout: (run: () => void, ms = 0) => void timers.push({ at: now + ms, run }),
        window: { location: { origin: 'https://earthquiz.org', reload: () => (reloads += 1) } },
        sessionStorage: { getItem: (key: string) => notes.get(key) ?? null, setItem: (key: string, value: string) => void notes.set(key, value) },
        performance: { getEntriesByType: () => [{ name: 'https://earthquiz.org/assets/Learn-abc.js' }, { name: 'https://earthquiz.org/data/x.json' }] },
        fetch: (url: string) => {
          asked.push(url);
          return answer();
        },
      };
      const before = Object.keys(stubs).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
      for (const [key, value] of Object.entries(stubs)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
      try {
        // Leaving: first no answer (Safari refuses the request), then the file turns out to be there.
        assert(reloadOnce(SAFARI), 'taken care of');
        const screen = Promise.resolve(untilReloaded(undefined)).then(() => 'loaded', () => 'message');
        await pass(400);
        answer = () => Promise.resolve(new Response('', { headers: { 'content-type': 'text/javascript' } }));
        await pass(4_500);
        assertEqual(await Promise.race([screen, settle().then(() => 'waiting')]), 'waiting', 'Loading… for five seconds');
        await pass(200);
        assertEqual(await screen, 'message', 'still here after a while: the message, not an endless Loading…');
        assertEqual(reloads, 0, 'never reloaded');
        assert(asked.length > 1 && asked.every((url) => url === '/assets/Learn-abc.js'), 'asked again, and only for its own files');

        // A deploy removed it.
        answer = () => Promise.resolve(new Response('', { status: 404 }));
        assert(reloadOnce(SAFARI), 'taken care of');
        assert(reloadOnce(SAFARI), 'a second failed file joins the first');
        await pass(600);
        assertEqual(reloads, 1, 'reloaded once');
        assert(!reloadOnce(new Error('error loading dynamically imported module')), 'not again straight after');
        assertEqual(reloads, 1, 'no loop');
      } finally {
        for (const [key, descriptor] of before) {
          if (descriptor) Object.defineProperty(globalThis, key, descriptor);
          else delete (globalThis as Record<string, unknown>)[key];
        }
      }
    },
  },
  {
    name: 'Surface choice: China always 2D; a flat-map preference wins; no WebGL falls back to 2D',
    run: () => {
      assertEqual(chooseSurface('china').kind, 'map2d', 'china');
      assertEqual(chooseSurface('world', 'flat').reason, 'user', 'preference');
      // Node has no DOM, so no WebGL: the World falls back with a stated reason.
      const world = chooseSurface('world');
      assertEqual(world.kind, 'map2d', 'no webgl');
      assertEqual(world.reason, 'no-webgl', 'reason');
    },
  },
  {
    name: 'Design tokens: every text/background pair meets WCAG AA (4.5:1), and stamps on land 3:1, in light and dark themes',
    run: () => {
      const css = fs.readFileSync(new URL('../../src/ui/tokens.css', import.meta.url), 'utf8');
      const block = (re: RegExp) => Object.fromEntries([...(css.match(re)?.[1] ?? '').matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
      const light = block(/^:root \{([\s\S]*?)\n\}/m);
      const dark = { ...light, ...block(/prefers-color-scheme: dark\) \{\s*:root \{([\s\S]*?)\n {2}\}/) };
      const resolve = (vars: Record<string, string>, name: string): string => {
        let v = vars[name];
        for (let i = 0; i < 5 && v?.startsWith('var('); i += 1) v = vars[v.slice(4, -1).trim()];
        return v;
      };
      const lum = (hex: string): number => {
        const n = hex.replace('#', '');
        const c = [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
        return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
      };
      const ratio = (a: string, b: string): number => {
        const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
        return (x + 0.05) / (y + 0.05);
      };
      const pairs: Array<[string, string]> = [
        ['--color-ink', '--color-bg'], ['--color-ink', '--color-surface'], ['--color-ink', '--color-surface-2'],
        ['--color-ink-soft', '--color-bg'], ['--color-ink-soft', '--color-surface'],
        ['--color-accent', '--color-bg'], ['--color-accent', '--color-surface'], ['--color-accent-ink', '--color-accent'], ['--color-fill-ink', '--color-fill'],
        ['--color-link', '--color-bg'], ['--color-link', '--color-surface'],
        ['--color-band-great-ink', '--color-band-great'], ['--color-band-good-ink', '--color-band-good'],
        ['--color-band-close-ink', '--color-band-close'], ['--color-band-miss-ink', '--color-band-miss'],
        ['--color-on-ocean', '--color-ocean'],
        // The Daily's calendar: a perfect day's time in its circle, and a score or the sign to play on the streak's band.
        ['--color-perfect-ink', '--color-perfect'], ['--color-ink', '--color-streak'], ['--color-accent', '--color-streak'],
        // A capital's name on Learn's map: on the land, and on the light line drawn round it wherever it lies. In the
        // page's ink it was light on both in dark mode (WM, 27 Dec 2026).
        ['--color-map-ink', '--color-land'], ['--color-map-ink', '--color-pin-halo-light'],
      ];
      // Shapes, not text (WCAG 1.4.11, 3:1): Passport stamps painted on land; on the calendar, the rims of the band and
      // of a perfect day's circle.
      const shapes: Array<[string, string]> = [
        ['--color-stamp', '--color-land'], ['--color-pin-map', '--color-land'],
        ['--color-streak-rim', '--color-bg'], ['--color-perfect-rim', '--color-bg'], ['--color-perfect-rim', '--color-streak'],
      ];
      const failures: string[] = [];
      for (const [theme, vars] of [['light', light], ['dark', dark]] as const) {
        for (const [fg, bg] of pairs) {
          const r = ratio(resolve(vars, fg), resolve(vars, bg));
          if (!(r >= 4.5)) failures.push(`${theme}: ${fg} on ${bg} = ${r.toFixed(2)}:1`);
        }
        for (const [fg, bg] of shapes) {
          const r = ratio(resolve(vars, fg), resolve(vars, bg));
          if (!(r >= 3)) failures.push(`${theme}: ${fg} on ${bg} = ${r.toFixed(2)}:1 (shapes need 3:1)`);
        }
      }
      assert(failures.length === 0, failures.join('; '));
    },
  },
  {
    name: 'A stamp\'s postmark: the UTC day as written, a long name on two lines, split nearest its middle',
    run: () => {
      assertEqual(postmarkDate('2026-12-20'), '20 DEC', 'date');
      assertEqual(postmarkDate('2027-01-05'), '5 JAN', 'no leading zero');
      assertEqual(postmarkLines('Kenya').join('|'), 'KENYA', 'short');
      assertEqual(postmarkLines('New Zealand').join('|'), 'NEW|ZEALAND', 'two words');
      assertEqual(postmarkLines('DR Congo').join('|'), 'DR CONGO', 'eight letters stay on one line');
      assertEqual(postmarkLines('Bosnia and Herzegovina').join('|'), 'BOSNIA AND|HERZEGOVINA', 'nearest the middle');
      assertEqual(postmarkLines('Liechtenstein').join('|'), 'LIECHTENSTEIN', 'no space, one line');
      // What a screen reader hears of each kind: a region's window has all three (WM, 28 Dec 2026).
      assertEqual(postmarkLabel('France', '2026-12-02'), 'France, stamped 2 Dec', 'stamped');
      assertEqual(postmarkLabel('Germany', undefined, true), 'Germany, started', 'started');
      assertEqual(postmarkLabel('Malta'), 'Malta, not stamped yet', 'not yet');
    },
  },
  {
    // The kit (WM, 22 Dec 2026): one set of colours and three corners on every screen. Nothing held a stylesheet to
    // it before; a loose colour was how dark mode lost its text twice (Gate 2, R11-1 and R12-1).
    name: 'The kit: no stylesheet holds a colour or a corner that is not a token; corners are square, 6 px, 10 px or a full round',
    run: () => {
      const dir = new URL('../../src/', import.meta.url);
      const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.css') && !/ \d\.css$/.test(f));
      const tokens = fs.readFileSync(new URL('ui/tokens.css', dir), 'utf8');
      const radii = [...tokens.matchAll(/--radius-([a-z]+):\s*([^;]+);/g)].map((m) => `${m[1]}=${m[2].trim()}`).sort();
      assertEqual(radii.join(' '), 'full=999px lg=10px md=6px', 'the corner tokens');
      const CORNER = /^(0|50%|var\(--radius-(md|lg|full)\))$/;
      const COLOUR = /#[0-9a-fA-F]{3,8}\b|\b(rgba?|hsla?|oklch|oklab|lab|lch)\(|:\s*(white|black)\s*[;}]/;
      const faults: string[] = [];
      for (const file of files.filter((f) => !f.endsWith('tokens.css'))) {
        const css = fs.readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '));
        css.split('\n').forEach((line, i) => {
          if (COLOUR.test(line)) faults.push(`${file}:${i + 1} a colour that is not a token: ${line.trim()}`);
          const corner = /border(?:-[a-z]+)*-radius:\s*([^;}]+)/.exec(line);
          if (corner && !corner[1].trim().split(/\s+/).every((part) => CORNER.test(part))) faults.push(`${file}:${i + 1} a corner outside the kit: ${line.trim()}`);
        });
      }
      assertEqual(faults.join('\n'), '', 'every colour and corner is a token');
    },
  },
  {
    // A mistake a tester reports is filed under a game and a kind of question (src/ui/TesterNote.tsx). Each of these
    // screens lists its own answers, and says both itself: they must be the ones its rounds and its counted answers
    // go under, or the report couldn't be set beside the totals for that question.
    name: 'A mistake reported in an answer names the game its screen records rounds as, and the kind of question it counts answers as',
    run: () => {
      for (const file of ['Flight', 'Silhouette', 'Choice', 'Characters']) {
        const source = fs.readFileSync(new URL(`../../src/screens/${file}.tsx`, import.meta.url), 'utf8');
        const all = (pattern: RegExp) => [...new Set([...source.matchAll(pattern)].map((m) => m[1]))].join(' ');
        const recorded = all(/recordRound\(\{[^}]*?\bmode: '(\w+)'/g);
        const counted = all(/answerCount\([^,]+, '(\w+)'/g);
        assert(/^\w+$/.test(recorded) && /^\w+$/.test(counted), `${file}: one game (${recorded}) and one kind of question (${counted})`);
        assertEqual(all(/<AnswerRows[^>]*?\bgame="(\w+)"/g), recorded, `${file}: the game its answers are reported under`);
        assertEqual(all(/\basking: '(\w+)' as const/g), counted, `${file}: the kind of question they are reported as`);
      }
    },
  },
  {
    name: 'Every stylesheet has balanced braces (a lost } silently drops the rules after it)',
    run: () => {
      const dir = new URL('../../src/', import.meta.url);
      const files = fs.readdirSync(dir, { recursive: true }).map(String).filter((f) => f.endsWith('.css') && !/ \d\.css$/.test(f));
      assert(files.length >= 4, `found ${files.length} stylesheets`);
      for (const file of files) {
        const css = fs.readFileSync(new URL(file, dir), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
        let depth = 0;
        for (const ch of css) {
          if (ch === '{') depth += 1;
          if (ch === '}') depth -= 1;
          assert(depth >= 0, `${file}: a } with no {`);
        }
        assertEqual(depth, 0, `${file}: unclosed {`);
      }
    },
  },
  {
    name: 'Picker search: the name itself, names that start so, words that do, then anywhere; aliases and accents count',
    run: () => {
      const options = [
        { label: 'Bhutan', keys: [] },
        { label: 'Côte d’Ivoire', keys: ['Ivory Coast'] },
        { label: 'Tanzania', keys: [] },
        { label: 'United Kingdom', keys: ['UK', 'Britain'] },
      ];
      assertEqual(filterOptions(options, '').length, 4, 'empty search lists all');
      assertEqual(filterOptions(options, 'tan').map((o) => o.label).join(), 'Tanzania,Bhutan', 'start of a word first');
      assertEqual(filterOptions(options, 'ivory')[0]?.label, 'Côte d’Ivoire', 'alias');
      assertEqual(filterOptions(options, 'cote')[0]?.label, 'Côte d’Ivoire', 'accents folded');
      assertEqual(filterOptions(options, 'brit')[0]?.label, 'United Kingdom', 'alias word');
      assertEqual(filterOptions(options, 'atlantis').length, 0, 'no match');
      const guineas = ['Equatorial Guinea', 'Guinea', 'Guinea-Bissau', 'Papua New Guinea'].map((label) => ({ label, keys: [] }));
      assertEqual(filterOptions(guineas, 'guinea').map((o) => o.label).join(), 'Guinea,Guinea-Bissau,Equatorial Guinea,Papua New Guinea', 'the name itself first');
    },
  },
  {
    name: 'Sound: on by default, the switch is kept, and every cue is short and audible',
    run: () => {
      memoryStorage();
      assertEqual(loadSettings().sound, undefined, 'no choice yet means on');
      saveSettings({ sound: 'off' });
      assertEqual(loadSettings().sound, 'off', 'off is kept');
      saveMapChoice('pinpoint', 'flat');
      assertEqual(loadSettings().sound, 'off', 'another setting leaves it alone');
      saveSettings({ sound: 'loud' as never });
      assertEqual(loadSettings().sound, 'off', 'junk is ignored');
      saveSettings({ sound: 'on' });
      assertEqual(loadSettings().sound, 'on', 'on again');
      for (const [cue, notes] of Object.entries(CUES)) {
        assert(notes.length > 0, `${cue} has notes`);
        const end = Math.max(...notes.map((n) => n.at + n.length));
        assert(end <= 0.65, `${cue} lasts ${end}s`);
        for (const n of notes) assert(n.freq >= 60 && n.freq <= 2000 && (n.level ?? 1) <= 1, `${cue} note in range`);
      }
      // One sound per score band, so the sound says what the coloured chip says.
      for (const band of ['great', 'good', 'close', 'miss'] as const) assert(CUES[band].length > 0, `${band} has a sound`);
    },
  },
  {
    // WM, 24 Dec 2026: the pin's drop should look real and be in time with its sound, and 0.35 s is how long it falls.
    name: 'Pin drop: its tap is heard as it lands, however late the sound comes out or wakes, and its whistle comes down with it',
    run: async () => {
      memoryStorage();
      const FALL = 0.35;
      assertEqual(DROP.fall, FALL * 1000, 'the time WM chose');
      // The picture takes its time from the same place, and falls as things do: as far as the square of the time.
      const css = fs.readFileSync('src/styles/globe.css', 'utf8');
      const curve = /animation: pin-falls var\(--fall\) cubic-bezier\(([^)]+)\)/.exec(css)?.[1].split(',').map(Number);
      assert(curve?.length === 4, 'the fall lasts --fall');
      for (const s of [0.25, 0.5, 0.75]) {
        const [x, y] = [0, 1].map((i) => 3 * (1 - s) ** 2 * s * curve[i] + 3 * (1 - s) * s ** 2 * curve[i + 2] + s ** 3);
        assert(Math.abs(y - x ** 2) < 0.001, `${x} of the time, ${y} of the way`);
      }
      for (const after of ['pin-lands', 'reticle-struck']) assert(new RegExp(`animation: ${after} \\d+ms var\\(--fall\\)`).test(css), `${after} starts as the pin lands`);

      // An audio clock that reads 2 s when the page's reads 5 s, and notes what it is asked to play.
      let now = 5_000;
      const audio = { state: 'running', latency: 0, stamp: { contextTime: 0, performanceTime: 0 }, wakes: async (): Promise<void> => undefined };
      type Steps = [value: number, at: number][];
      type Tone = { type: string; from: number; to: number; pitch: Steps; level: Steps };
      let tones: Tone[] = [];
      let cutShort = 0;
      const param = (steps: Steps) => {
        const set = (value: number, at: number): void => void steps.push([value, at]);
        return { value: 0, setValueAtTime: set, exponentialRampToValueAtTime: set, linearRampToValueAtTime: set, setTargetAtTime: () => (cutShort += 1) };
      };
      class FakeAudio {
        destination = {};
        get state() {
          return audio.state;
        }
        get currentTime() {
          return 2 + (now - 5_000) / 1000;
        }
        get outputLatency() {
          return audio.latency;
        }
        getOutputTimestamp = () => audio.stamp;
        resume = () => audio.wakes();
        suspend = async () => void (audio.state = 'suspended');
        createGain = () => {
          const level: Steps = [];
          return { context: this, level, gain: param(level), connect: (to: unknown) => to };
        };
        createOscillator = () => {
          const tone: Tone = { type: '', from: 0, to: 0, pitch: [], level: [] };
          tones.push(tone);
          return {
            set type(type: string) {
              tone.type = type;
            },
            frequency: param(tone.pitch),
            connect: (env: { level: Steps }) => ((tone.level = env.level), env),
            start: (at: number) => (tone.from = at),
            stop: (at: number) => (tone.to = at),
          };
        };
      }
      const stubs: Record<string, unknown> = {
        window: { AudioContext: FakeAudio, addEventListener: () => undefined, removeEventListener: () => undefined },
        document: { hidden: false },
        performance: { now: () => now },
      };
      const before = Object.keys(stubs).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
      for (const [key, value] of Object.entries(stubs)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
      /** A pin that began to fall 17 ms ago, a frame: it lands 0.333 s from now, at 2.333 s on the audio clock. */
      const drop = (): (() => void) => {
        [now, tones, cutShort] = [5_000, [], 0];
        return playDrop(5_333);
      };
      const near = (actual: number, expected: number, what: string): void => assert(Math.abs(actual - expected) < 0.0005, `${what}: ${actual.toFixed(4)}, not ${expected.toFixed(4)}`);
      const [whistle, tap] = [() => tones.find((t) => t.type === 'sine'), () => tones.find((t) => t.type === 'triangle')];
      try {
        drop();
        assertEqual(tones.length, 2, 'a whistle and a tap');
        near(tap()!.from, 2.333, 'the tap comes as the pin lands');
        near(tap()!.level.find(([level]) => level === 0.8)![1], 2.336, 'at its loudest 3 ms later');
        near(whistle()!.from, 2, 'the whistle begins at once');
        near(whistle()!.level.at(-1)![1], 2.333, 'and is gone as the tap begins');
        for (const [hz, at] of whistle()!.pitch) near(hz / 294, (880 / 294) ** (1 - ((at - 1.983) / FALL) ** 2), 'its pitch is as high as the pin is');
        // The sound comes out late (wireless headphones): it is set that much earlier, whichever way the browser says so.
        audio.latency = 0.15;
        drop();
        near(tap()!.from, 2.183, 'heard as the pin lands, 0.15 s later');
        audio.stamp = { contextTime: 1.96, performanceTime: 5_000 };
        drop();
        near(tap()!.from, 2.183, 'the longer of two delays');
        audio.latency = 0;
        drop();
        near(tap()!.from, 2.293, 'a delay of 0.04 s, by the timestamp');
        // What can't be a delay is left aside: Safari's timestamp from before the page was left, or one of a second and a half.
        for (const stamp of [{ contextTime: 1.5, performanceTime: 1_000 }, { contextTime: 0.5, performanceTime: 5_000 }]) {
          audio.stamp = stamp;
          drop();
          near(tap()!.from, 2.333, 'on time by the clock alone');
        }
        audio.stamp = { contextTime: 0, performanceTime: 0 };
        // Back from another app the sound has to wake: it joins the fall where it has got to, and the tap is on time.
        const wakeIn = (ms: number) => () => {
          audio.state = 'suspended';
          audio.wakes = async () => {
            await null; // never at once
            now = 5_000 + ms;
            audio.state = 'running';
          };
          const stop = drop();
          assertEqual(tones.length, 0, 'nothing until it has woken');
          return stop;
        };
        wakeIn(120)();
        await new Promise((r) => setImmediate(r));
        near(tap()!.from, 2.333, 'still as the pin lands');
        near(whistle()!.from, 2.12, 'the rest of the whistle');
        assert(whistle()!.pitch[0][0] < 800, 'from as low as the pin is by then');
        wakeIn(420)();
        await new Promise((r) => setImmediate(r));
        assertEqual(tones.length, 0, 'too late for the landing: no tap out of place');
        // Moving the globe calls the drop off, and its sound with it.
        wakeIn(120)()();
        await new Promise((r) => setImmediate(r));
        assertEqual(tones.length, 0, 'called off before the sound woke');
        audio.state = 'running';
        drop()();
        assertEqual(cutShort, 1, 'called off while it plays');
        setSoundOn(false);
        drop();
        assertEqual(tones.length, 0, 'sound off');
        setSoundOn(true);
      } finally {
        for (const [key, was] of before) {
          if (was) Object.defineProperty(globalThis, key, was);
          else Reflect.deleteProperty(globalThis, key);
        }
      }
    },
  },
];
