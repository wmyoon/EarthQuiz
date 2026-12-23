// The interface: surface choice, design tokens, stylesheets, the place picker, sound.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import fs from 'node:fs';
import { loadSettings, saveMapChoice, saveSettings } from '../../src/store/progress.ts';
import { filterOptions } from '../../src/ui/NamePicker.tsx';
import { postmarkDate, postmarkLines } from '../../src/ui/Postmark.tsx';
import { CUES } from '../../src/ui/sound.ts';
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
      ];
      // Shapes, not text (WCAG 1.4.11, 3:1): Passport stamps painted on land.
      const shapes: Array<[string, string]> = [['--color-stamp', '--color-land'], ['--color-pin-map', '--color-land']];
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
        if (cue === 'drop') {
          // The pin's drop starts and ends with its animation (WM, 16 Dec 2026).
          const ms = /animation: pin-lands (\d+)ms/.exec(fs.readFileSync('src/styles.css', 'utf8'))?.[1];
          assertEqual(Math.min(...notes.map((n) => n.at)), 0, 'the drop starts with its animation');
          assertEqual(Math.round(end * 1000), Number(ms), 'the drop ends with its animation');
        } else assert(end <= 0.65, `${cue} lasts ${end}s`);
        for (const n of notes) assert(n.freq >= 60 && n.freq <= 2000 && (n.level ?? 1) <= 1, `${cue} note in range`);
      }
      // One sound per score band, so the sound says what the coloured chip says.
      for (const band of ['great', 'good', 'close', 'miss'] as const) assert(CUES[band].length > 0, `${band} has a sound`);
    },
  },
];
