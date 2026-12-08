// Writes server/generated/answer-keys.js: the Daily answer keys the Pages Function scores with, from
// yesterday to KEY_DAYS_AHEAD days ahead (UTC). Run after `npm run build`, from the files in dist/data
// (the exact bytes the app downloads), before `wrangler pages deploy`:
//
//   npx tsx scripts/build-answer-keys.ts            # reads dist/data
//   npx tsx scripts/build-answer-keys.ts public/data
//
// The output is bundled into the Function only: it is never under public/ or dist/, so the answers
// can't be downloaded. It is git-ignored.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { answerKeysModule, buildAnswerKeys, REGISTRY_FILES } from './answer-keys.ts';

/** Days ahead covered by one deploy. A Daily past the last day can't be posted until the next deploy. */
export const KEY_DAYS_AHEAD = 60;

const dataDir = path.resolve(process.argv[2] ?? 'dist/data');
const out = path.resolve('server/generated/answer-keys.js');

const read = (file: string): Uint8Array => {
  const full = path.join(dataDir, file);
  if (!fs.existsSync(full)) {
    console.error(`Missing ${full}: run npm run build first (or pass the data folder).`);
    process.exit(1);
  }
  return fs.readFileSync(full);
};

const today = new Date().toISOString().slice(0, 10);
const shift = (days: number): string => new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const started = performance.now();
const keys = buildAnswerKeys({ world: read(REGISTRY_FILES.world), china: read(REGISTRY_FILES.china) }, shift(-1), shift(KEY_DAYS_AHEAD));
const text = answerKeysModule(keys);
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, text);

const kb = (n: number): string => `${(n / 1000).toFixed(0)} kB`;
console.log(`Answer keys: ${keys.from} to ${keys.to} (${Object.keys(keys.scopes.world.days).length} days), built in ${(performance.now() - started).toFixed(0)} ms.`);
for (const scope of ['world', 'china'] as const) {
  const s = keys.scopes[scope];
  const geometryBytes = Object.values(s.geometries).reduce((sum, g) => sum + g.length, 0);
  console.log(`  ${scope}: data version ${s.dataVersion}, units ${kb(s.units.length)}, ${Object.keys(s.geometries).length} shapes ${kb(geometryBytes)}`);
}
console.log(`  ${path.relative(process.cwd(), out)}: ${kb(text.length)}, ${kb(zlib.gzipSync(text, { level: 9 }).length)} gzipped.`);
