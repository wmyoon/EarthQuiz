// Checks public/manifest.webmanifest, which lets Add to Home Screen open EarthQuiz as an app (B5 (a),
// docs/OFFLINE-PLAN.md PR 1). Run by scripts/run-tests.ts.
import fs from 'node:fs';
import type { TestCase } from './harness.ts';

const publicFile = (name: string): URL => new URL(`../../public/${name.replace(/^\//, '')}`, import.meta.url);

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

/** A PNG's width and height, from its IHDR chunk. */
const pngSize = (bytes: Buffer): [number, number] => {
  check(bytes.subarray(1, 4).toString('latin1') === 'PNG', 'not a PNG');
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

type Icon = { src: string; sizes: string; type: string; purpose?: string };
type Manifest = Record<string, unknown> & { icons: Icon[] };

export const manifestTests: TestCase[] = [
  {
    name: "What's new: one line, short enough for the notice on the smallest phone (src/app/appUpdate.ts)",
    run: () => {
      const { line } = JSON.parse(fs.readFileSync(publicFile('whats-new.json'), 'utf8')) as { line: unknown };
      check(typeof line === 'string' && line.length > 0 && line.length <= 45, "public/whats-new.json: `line` must be 1 to 45 characters");
    },
  },
  {
    name: 'Manifest: opens EarthQuiz standalone at /, with no orientation lock (tablets play sideways)',
    run: () => {
      const manifest = JSON.parse(fs.readFileSync(publicFile('manifest.webmanifest'), 'utf8')) as Manifest;
      check(manifest.name === 'EarthQuiz' && manifest.short_name === 'EarthQuiz', 'name must be EarthQuiz');
      check(manifest.start_url === '/' && manifest.scope === '/' && manifest.id === '/', 'start_url, scope and id must be /');
      check(manifest.display === 'standalone', `display is ${String(manifest.display)}`);
      check(!('orientation' in manifest), 'an orientation lock would stop tablets playing sideways');
      // The light theme colour from index.html, so the splash screen matches the paper background.
      const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
      const light = /<meta name="theme-color" content="(#[0-9a-f]{6})" media="\(prefers-color-scheme: light\)"/.exec(html)?.[1];
      check(manifest.theme_color === light && manifest.background_color === light, `colours should be ${light}`);
      check(html.includes('<link rel="manifest" href="/manifest.webmanifest" />'), 'index.html must link the manifest');
    },
  },
  {
    name: 'Manifest: every icon exists at its stated size, with 192 and 512 px and a maskable one',
    run: () => {
      const manifest = JSON.parse(fs.readFileSync(publicFile('manifest.webmanifest'), 'utf8')) as Manifest;
      for (const icon of manifest.icons) {
        check(icon.type === 'image/png', `${icon.src} should be a PNG`);
        const [w, h] = pngSize(fs.readFileSync(publicFile(icon.src)));
        check(icon.sizes === `${w}x${h}`, `${icon.src} says ${icon.sizes} but is ${w}x${h}`);
      }
      const has = (sizes: string, purpose: string) => manifest.icons.some((i) => i.sizes === sizes && (i.purpose ?? 'any') === purpose);
      check(has('192x192', 'any') && has('512x512', 'any'), 'needs 192 and 512 px icons');
      check(has('512x512', 'maskable'), 'needs a 512 px maskable icon (Android)');
    },
  },
];
