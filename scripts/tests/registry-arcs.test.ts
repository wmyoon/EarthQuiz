// Checks the shared-arc registries (A4): public/data/*-registry.min.json, written by
// scripts/encode-registries.mjs and decoded in the app by src/lib/registryArcs.ts. Run by scripts/run-tests.ts.
//
// The decoded shapes must be the plain shapes the app used before the encoding (git f74492a), point for
// point. Where that commit is at hand (only in a copy with the old git history, from before 17 Dec 2026) the test
// compares every coordinate with its file (max error ≤ 1e-6°); everywhere (CI checks out one commit) it compares
// a SHA-256 of all decoded coordinates with registry-shapes.json, computed from the plain files at f74492a and
// again when outlines were added.
// If the shapes change on purpose (a data rebuild), regenerate registry-shapes.json and set PLAIN_COMMIT to
// the commit that carries the rebuilt files:
//   npx tsx scripts/tests/registry-arcs.test.ts --write
// Outlines added since (scripts/add-china-outlines.mjs), and the credit that came with them, aren't in that commit: the
// comparison with it leaves them out, so it still shows that the map's own shapes and figures haven't moved.
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decodeRegistryShapes } from '../../src/lib/registryArcs.ts';
// @ts-expect-error plain .mjs build script without types
import { decodeBundle, encodeBundle } from '../encode-registries.mjs';

type Geometry = { type: string; coordinates: unknown };
type Bundle = Record<string, unknown> & { contextLand?: Array<{ name: string; geometry: Geometry }> };

/** The last commit with plain (unencoded) registries. */
export const PLAIN_COMMIT = 'f74492a';
const ADDED_OUTLINES = new Set(['CN-BJ', 'CN-TJ', 'CN-SH', 'CN-HK', 'CN-HE', 'CN-JS', 'CN-ZJ'].map((id) => `${id}.outlineGeometry`));
const FILES = [
  { file: 'country-registry.min.json', listKey: 'countries', idKey: 'iso3' },
  { file: 'prc-province-registry.min.json', listKey: 'divisions', idKey: 'divisionId' },
] as const;
const FIXTURE = new URL('./registry-shapes.json', import.meta.url);

const readText = (file: string): string => fs.readFileSync(new URL(`../../public/data/${file}`, import.meta.url), 'utf8');
const plainFromGit = (file: string): string | null => {
  try {
    return execFileSync('git', ['show', `${PLAIN_COMMIT}:public/data/${file}`], { encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch {
    return null;
  }
};

/** Every shape of a bundle, labelled, in file order. */
const shapes = (bundle: Bundle, listKey: string, idKey: string): Array<[string, Geometry]> => {
  const out: Array<[string, Geometry]> = [];
  for (const unit of bundle[listKey] as Array<Record<string, unknown>>) {
    out.push([`${unit[idKey]}.geometry`, unit.geometry as Geometry]);
    if (unit.outlineGeometry) out.push([`${unit[idKey]}.outlineGeometry`, unit.outlineGeometry as Geometry]);
  }
  for (const land of bundle.contextLand ?? []) out.push([`context:${land.name}`, land.geometry]);
  return out;
};

const summary = (list: Array<[string, Geometry]>) => {
  const hash = crypto.createHash('sha256');
  let rings = 0;
  let points = 0;
  for (const [label, g] of list) {
    hash.update(`${label}|${g.type}|${JSON.stringify(g.coordinates)}\n`);
    const polygons = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as number[][][][];
    for (const polygon of polygons) for (const ring of polygon) {
      rings += 1;
      points += ring.length;
    }
  }
  return { shapes: list.length, rings, points, sha256: hash.digest('hex') };
};

/** Largest coordinate difference; throws if the structure (shapes, polygons, rings, points) differs. */
const maxError = (a: Array<[string, Geometry]>, b: Array<[string, Geometry]>): number => {
  if (a.length !== b.length) throw new Error(`${a.length} shapes, expected ${b.length}`);
  let max = 0;
  a.forEach(([label, ga], i) => {
    const [labelB, gb] = b[i];
    if (label !== labelB || ga.type !== gb.type) throw new Error(`${label}: ${ga.type}, expected ${labelB}: ${gb.type}`);
    const pa = (ga.type === 'Polygon' ? [ga.coordinates] : ga.coordinates) as number[][][][];
    const pb = (gb.type === 'Polygon' ? [gb.coordinates] : gb.coordinates) as number[][][][];
    if (pa.length !== pb.length) throw new Error(`${label}: ${pa.length} polygons, expected ${pb.length}`);
    pa.forEach((polygon, j) => {
      if (polygon.length !== pb[j].length) throw new Error(`${label}: polygon ${j} has ${polygon.length} rings, expected ${pb[j].length}`);
      polygon.forEach((ring, k) => {
        const ringB = pb[j][k];
        if (ring.length !== ringB.length) throw new Error(`${label}: ring ${j}.${k} has ${ring.length} points, expected ${ringB.length}`);
        ring.forEach((p, m) => {
          max = Math.max(max, Math.abs(p[0] - ringB[m][0]), Math.abs(p[1] - ringB[m][1]));
        });
      });
    });
  });
  return max;
};

const check = (condition: boolean, message: string): void => {
  if (!condition) throw new Error(message);
};

export const registryArcsTests = FILES.flatMap(({ file, listKey, idKey }) => [
  {
    name: `A4: ${file} decodes to the same shapes as before the arc encoding (every coordinate, ≤ 1e-6°)`,
    run: () => {
      const text = readText(file);
      const encoded = JSON.parse(text) as Bundle;
      check(Boolean(encoded.topology), `${file} is arc-encoded (run scripts/encode-registries.mjs)`);
      const decoded = shapes(decodeRegistryShapes(encoded), listKey, idKey);
      check(!('topology' in encoded), 'topology removed after decoding');
      const fixture = JSON.parse(fs.readFileSync(FIXTURE, 'utf8'))[file];
      const got = summary(decoded);
      check(got.shapes === fixture.shapes && got.rings === fixture.rings && got.points === fixture.points,
        `${got.shapes} shapes / ${got.rings} rings / ${got.points} points, expected ${fixture.shapes} / ${fixture.rings} / ${fixture.points}`);
      check(got.sha256 === fixture.sha256, `decoded coordinates hash ${got.sha256}, expected ${fixture.sha256}`);
      const plainText = plainFromGit(file);
      if (plainText) {
        const error = maxError(decoded.filter(([label]) => !ADDED_OUTLINES.has(label)), shapes(JSON.parse(plainText) as Bundle, listKey, idKey));
        check(error <= 1e-6, `max coordinate error ${error}° against ${PLAIN_COMMIT}`);
      }
    },
  },
  {
    name: `A4: ${file} keeps every non-shape field, and re-encoding it gives identical bytes`,
    run: () => {
      const text = readText(file);
      const decodedApp = decodeRegistryShapes(JSON.parse(text) as Bundle);
      const decodedScript = decodeBundle(JSON.parse(text), listKey) as Bundle;
      check(JSON.stringify(decodedApp) === JSON.stringify(decodedScript), 'app decoder and build-script decoder agree');
      check(JSON.stringify(encodeBundle(decodedScript, listKey).bundle) === text, 'encoding is deterministic and the shipped file is up to date');
      const plainText = plainFromGit(file);
      if (plainText) {
        // China's populations have been updated since (the test below checks them against their own file).
        const changed = ['geometry', 'outlineGeometry', 'cityOutlines', ...(listKey === 'divisions' ? ['population', 'facts'] : [])];
        const strip = (b: Bundle): string =>
          JSON.stringify(b, (key, value) => (changed.includes(key) ? undefined : value))
            .replace(/ Outlines of Beijing, [^"]*ODbL 1\.0\)\./, '')
            .replace(/ (Mainland population is parsed from NBS Census Communiqué No\.3 \(2020 reference point\)|Population is for the end of 2025: [^.]*)\./, '');
        check(strip(decodedApp) === strip(JSON.parse(plainText) as Bundle), `non-shape fields identical to ${PLAIN_COMMIT}`);
      }
    },
  },
]).concat({
  name: 'China’s populations are the ones in scripts/data/china-population.json, in every data file',
  run: () => {
    const { refDate, people } = JSON.parse(fs.readFileSync(new URL('../data/china-population.json', import.meta.url), 'utf8')) as { refDate: string; people: Record<string, number> };
    type Place = { id?: string; divisionId?: string; population: { value: number; refDate: string } };
    for (const [file, list] of [['prc-province-registry.json', 'divisions'], ['prc-province-registry.min.json', 'divisions'], ['china-facts.json', 'units']]) {
      const places = (JSON.parse(readText(file)) as Record<string, Place[]>)[list];
      check(places.length === Object.keys(people).length, `${file}: ${places.length} places`);
      for (const { id, divisionId, population } of places) {
        const key = id ?? divisionId ?? '';
        check(population.value === people[key] && population.refDate === refDate, `${file}: ${key} (run scripts/apply-china-population.mjs)`);
      }
    }
  },
});

// `--write`: regenerate the fixture from the current files (after an intended data change).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href && process.argv.includes('--write')) {
  const fixture = Object.fromEntries(
    FILES.map(({ file, listKey, idKey }) => [file, summary(shapes(decodeRegistryShapes(JSON.parse(readText(file)) as Bundle), listKey, idKey))]),
  );
  fs.writeFileSync(FIXTURE, `${JSON.stringify(fixture, null, 2)}\n`);
  console.log(fixture);
}
