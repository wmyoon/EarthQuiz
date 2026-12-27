// The accurate outlines (public/data/outlines/, made by scripts/build-outlines.py and share-island-outlines.mjs): complete,
// small, and true to the maps.
// Run by scripts/run-tests.ts.
import fs from 'node:fs';
import zlib from 'node:zlib';
import { decodeOutline, loadOutline, OutlineFile, outlineOf, OutlineShape, PlaceOutline, watchOutlines } from '../../src/data/outlines.ts';
import { evaluateSilhouetteGuess, findPlace, landNeighbours } from '../../src/engine/silhouette.ts';
import { geometryToFittedPath, isPointInsideGeometry, outlinePolygons } from '../../src/lib/geo.ts';
import { lightUnitsFromFacts } from '../../src/lib/registry.ts';
import type { GeoUnitRecord, RegionGeometry } from '../../src/types.ts';
import { assert, assertEqual, factsFile, gzipKb, realWorld, TestCase } from './harness.ts';

const FOLDER = 'public/data/outlines/';
const all = JSON.parse(fs.readFileSync('public/data/outlines.json', 'utf8')) as Record<string, OutlineFile>;
const outlines = new Map<string, PlaceOutline>(Object.entries(all).map(([id, file]) => [id, decodeOutline(file)]));
const units = realWorld.units;

const polygonsOf = (g: RegionGeometry): number[][][][] => (g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]));
/** Edges count as positive and holes as negative, whichever way round they run. */
const km2 = (polygons: number[][][][]): number => {
  const ring = (r: number[][]): number =>
    Math.abs(r.reduce((sum, [x, y], i) => {
      const [a, b] = r[(i + 1) % r.length];
      const cos = (lat: number): number => Math.cos((lat * Math.PI) / 180);
      return sum + (x * cos(y) + a * cos(b)) * (b - y);
    }, 0) / 2) * 111.195 ** 2;
  return polygons.reduce((sum, [edge, ...holes]) => sum + ring(edge) - holes.reduce((h, hole) => h + ring(hole), 0), 0);
};
const drawnToday = (id: string): number[][][][] => {
  const unit = units.find((u) => u.id === id)!;
  return outlinePolygons(unit.outlineGeometry ?? unit.geometry);
};
const has = (id: string, lat: number, lng: number): boolean => isPointInsideGeometry({ lat, lng }, outlines.get(id)!.geometry);
/** A place's own land: where an island is drawn whole, the part of the outline that is the place. */
const ownLand = (id: string): RegionGeometry => outlines.get(id)!.counted ?? outlines.get(id)!.geometry;
const owns = (id: string, lat: number, lng: number): boolean => isPointInsideGeometry({ lat, lng }, ownLand(id));
const linesOf = (shape: OutlineShape = []): string[] => shape.flat(2).map(([text]) => text);

export const outlinesTests: TestCase[] = [
  {
    name: 'Outlines: one small file for each World place, and the same files in one for the offline copy',
    run: () => {
      const ids = units.map((u) => u.id).sort();
      assertEqual(ids.length, 212, 'World places');
      assertEqual(fs.readdirSync(FOLDER).filter((f) => f.endsWith('.json')).sort().join(), ids.map((id) => `${id}.json`).join(), 'one file each');
      assertEqual(Object.keys(all).sort().join(), ids.join(), 'and all of them in the one file');
      for (const id of ids) {
        const text = fs.readFileSync(`${FOLDER}${id}.json`, 'utf8');
        assertEqual(text, JSON.stringify(all[id]), `${id}: the two copies are the same`);
        const size = zlib.gzipSync(text, { level: 9 }).length;
        assert(size <= 8000, `${id}: ${size} bytes compressed, over 8,000`);
      }
      assert(gzipKb('outlines.json') <= 270, `all in one: ${gzipKb('outlines.json')} kB compressed, over 270`);
      assert(/Open Database License/.test(fs.readFileSync(`${FOLDER}LICENSE.txt`, 'utf8')), 'the licence is beside them');
    },
  },
  {
    name: 'Outlines: every ring closes and every point is on the map',
    run: () => {
      for (const [id, { geometry, counted, beside }] of outlines) {
        for (const ring of [geometry, counted, beside].flatMap((g) => (g ? polygonsOf(g).flat() : []))) {
          assert(ring.length >= 4 && ring[0] === ring[ring.length - 1], `${id}: a ring of ${ring.length} points`);
          assert(ring.every(([lng, lat]) => Math.abs(lng) <= 180.01 && Math.abs(lat) <= 90), `${id}: a point off the map`);
        }
      }
    },
  },
  {
    name: 'Outlines: San Marino, Venezuela and the rest are the size they should be',
    run: () => {
      assert(Math.abs(km2(polygonsOf(outlines.get('SMR')!.geometry)) - 61) < 1.5, 'San Marino is 61 km²');
      assert(polygonsOf(outlines.get('SMR')!.geometry).flat(2).length > 120, 'in more than the 15 points it had');
      // Small places were drawn too roughly before to compare with; an island drawn whole can be bigger (Cyprus).
      for (const { id } of units) {
        const [now, before] = [km2(polygonsOf(outlines.get(id)!.geometry)), km2(drawnToday(id))];
        if (before > 5000 && id !== 'CYP') assert(Math.abs(now / before - 1) < 0.06, `${id}: ${Math.round(now)} km², ${Math.round(before)} on the maps`);
      }
    },
  },
  {
    name: 'Outlines: the same islands as before, and those close by that the maps lack (India with the Andamans, France without Guiana)',
    run: () => {
      // Nearly all of the coast of every island that shows on a phone is in the new outline, or within 30 km of its edge.
      for (const { id } of units) {
        const now = polygonsOf(outlines.get(id)!.geometry).map(([edge]) => edge);
        const islands = drawnToday(id);
        const largest = km2([islands[0]]);
        for (const island of islands.filter((p) => km2([p]) > Math.max(largest * 0.002, 50))) {
          // The maps draw an island of 84 km² here. It is a reef: OpenStreetMap has 0.005 km² of land on it.
          if (id === 'FJI' && Math.hypot(island[0][0][0] + 178.3, island[0][0][1] + 17.92) < 0.1) continue;
          const coast = island[0].filter((_, i) => i % Math.ceil(island[0].length / 40) === 0);
          const kept = coast.filter(([lng, lat]) => {
            const km = Math.cos((lat * Math.PI) / 180) * 111;
            return has(id, lat, lng) || now.some((edge) => edge.some(([x, y]) => Math.abs(y - lat) < 0.27 && Math.abs(x - lng) * km < 30));
          });
          assert(kept.length >= coast.length * 0.8, `${id}: the island near ${coast[0].map((v) => v.toFixed(1))} (${Math.round(km2([island]))} km²) is missing`);
        }
      }
      assert(has('IND', 12.5, 92.9), 'the Andamans');
      // Land close by that today's map lacks or puts elsewhere.
      assert(owns('SXM', 18.041, -63.109) && owns('MAF', 18.065, -63.14), 'the west of Saint Martin, with Sint Maarten’s airport');
      assert(has('SGP', 1.266, 103.699) && has('SGP', 1.41, 104.05), 'Jurong Island and Tekong');
      assert(has('BRA', -0.9, -49.6) && has('BRA', 0.15, -50), 'Marajó and Caviana, in the Amazon’s mouth');
      assert(!has('FRA', 4, -53) && !has('ECU', -0.5, -91) && !has('ESP', 28.3, -16.6), 'not Guiana, the Galápagos or the Canaries');
    },
  },
  {
    name: 'Outlines: an island is never drawn with a piece missing (WM, 16 Dec 2026)',
    run: () => {
      // The only land outside the quiz that shares an island with a quiz place.
      const pieces: Array<[name: string, id: string]> = [
        ['Turkish Republic of Northern Cyprus', 'CYP'],
        ['United Nations Buffer Zone in Cyprus', 'CYP'],
        ['Akrotiri Sovereign Base Area', 'CYP'],
        ['Dhekelia Cantonment', 'CYP'],
        ['Guantanamo Bay Naval Base', 'CUB'],
      ];
      for (const [name, id] of pieces) {
        const land = realWorld.contextLand!.find((c) => c.name === name)!.geometry;
        const points = polygonsOf(land).flat(2);
        const [west, east] = [Math.min(...points.map((p) => p[0])), Math.max(...points.map((p) => p[0]))];
        const [south, north] = [Math.min(...points.map((p) => p[1])), Math.max(...points.map((p) => p[1]))];
        let inside = 0;
        let drawn = 0;
        for (let i = 0.5; i < 60; i += 1) {
          for (let j = 0.5; j < 60; j += 1) {
            const [lng, lat] = [west + ((east - west) * i) / 60, south + ((north - south) * j) / 60];
            if (!isPointInsideGeometry({ lat, lng }, land)) continue;
            inside += 1;
            if (has(id, lat, lng)) drawn += 1;
          }
        }
        // The rest is coast that the two sources draw differently.
        assert(inside > 100 && drawn / inside > 0.85, `${name}: ${Math.round((100 * drawn) / inside)}% is in the outline of ${id}`);
      }
    },
  },
  {
    name: 'Outlines: Cyprus is one whole island; the north and the UN buffer zone are the part that doesn’t count',
    run: () => {
      for (const [id, outline] of outlines) assertEqual(Boolean(outline.counted), ['CYP', 'MAF', 'SXM'].includes(id), `${id}: grey land`);
      for (const [id, outline] of outlines) assertEqual(Boolean(outline.wholeFigures), id === 'CYP', `${id}: its figures are for all of the island`);
      const { geometry, counted } = outlines.get('CYP')!;
      assertEqual(polygonsOf(geometry).length, 1, 'one island');
      assertEqual(polygonsOf(geometry)[0].length, 1, 'with no holes');
      const area = km2(polygonsOf(geometry));
      assert(area > 9150 && area < 9350, `the whole island is 9,250 km²: ${Math.round(area)}`);
      const places: Array<[name: string, lat: number, lng: number, counts: boolean]> = [
        ['Limassol', 34.72, 33.02, true],
        ['Paphos', 34.8, 32.46, true],
        ['the Akrotiri base', 34.6, 32.97, true],
        ['the Dhekelia base', 35.0, 33.75, true],
        ['Kyrenia', 35.32, 33.32, false],
        ['Famagusta', 35.14, 33.9, false],
        ['the Karpas peninsula', 35.6, 34.35, false],
        ['Nicosia airport, in the buffer zone', 35.15, 33.28, false],
      ];
      for (const [name, lat, lng, counts] of places) {
        assert(isPointInsideGeometry({ lat, lng }, geometry), `${name} is on the island`);
        assertEqual(isPointInsideGeometry({ lat, lng }, counted!), counts, `${name} counts`);
      }
      // The counted part runs along the same coast, so no grey shows along the edge of the south.
      const coast = new Set(linesOf(all.CYP.polygons));
      assert(linesOf(all.CYP.counted).some((line) => coast.has(line)), 'they share the south coast');
    },
  },
  {
    name: 'Outlines: Sint Maarten and Saint Martin are each drawn with the whole of their island, the other’s part in grey (WM, 27 Dec 2026)',
    run: () => {
      const [dutch, french] = [all.SXM, all.MAF];
      const text = (shape: OutlineShape): string[] => shape.map((piece) => JSON.stringify(piece));
      // What each draws beyond its own land is the island, and it is the same island in both.
      const island = (file: OutlineFile): string[] => text(file.polygons).filter((piece) => !text(file.counted!).includes(piece)).sort();
      assertEqual(island(dutch).join(), island(french).join(), 'the same island in both');
      assertEqual(island(dutch).length, 2, 'in two pieces: the island, and its west beyond the lagoon’s channels');
      for (const file of [dutch, french]) {
        assertEqual(file.polygons.length, file.counted!.length, `${file.id}: as many pieces as it has itself`);
        // Its own islets are drawn as they were; the two pieces of the island have taken the place of its two parts of them.
        assertEqual(file.polygons.filter((piece, i) => JSON.stringify(piece) === JSON.stringify(file.counted![i])).length, file.polygons.length - 2, `${file.id}: its islets`);
      }
      const whole = km2(island(dutch).map((piece) => polygonsOf(decodeOutline({ ...dutch, polygons: [JSON.parse(piece)] }).geometry)[0]));
      const parts = [dutch, french].map((file) =>
        km2(file.counted!.filter((piece) => !text(file.polygons).includes(JSON.stringify(piece))).map((piece) => polygonsOf(decodeOutline({ ...file, polygons: [piece] }).geometry)[0])),
      );
      assert(Math.abs(parts[0] - 34) < 1 && Math.abs(parts[1] - 47.5) < 1, `Sint Maarten has 34 km² of it and Saint Martin 47: ${parts.map((p) => p.toFixed(1))}`);
      assert(Math.abs(whole - parts[0] - parts[1]) < 0.01, `and together they are all of it: ${whole.toFixed(2)} km²`);
      const places: Array<[name: string, lat: number, lng: number, owner: string]> = [
        ['Philipsburg', 18.027, -63.047, 'SXM'],
        ['Princess Juliana airport', 18.041, -63.109, 'SXM'],
        ['Marigot', 18.066, -63.083, 'MAF'],
        ['Grand Case', 18.1, -63.052, 'MAF'],
        ['Terres Basses', 18.065, -63.14, 'MAF'],
      ];
      for (const [name, lat, lng, owner] of places) {
        for (const id of ['SXM', 'MAF']) {
          assert(has(id, lat, lng), `${name} is in the picture of ${id}`);
          assertEqual(owns(id, lat, lng), id === owner, `${name} is ${id}’s own`);
        }
      }
      // Each part runs along the island's own coast, so no grey shows along its edge; what is left over is the border, twice.
      const borders = [dutch, french].map((file) => linesOf(file.counted).filter((line) => !linesOf(file.polygons).includes(line)).sort());
      assertEqual(JSON.stringify(borders[0]), JSON.stringify(borders[1]), 'the same stretches of border');
      assertEqual(borders[0].length, 2, 'two of them, one each side of the lagoon');
      // Beside the other as a clue, each is its own land and not the island again.
      for (const id of ['SXM', 'MAF']) assertEqual(outlines.get(id)!.beside, outlines.get(id)!.counted, `${id} beside its neighbour`);
    },
  },
  {
    name: 'Outlines: disputed land is on the side the maps have it, and rivers and gulfs stay open',
    run: () => {
      const land: Array<[name: string, lat: number, lng: number, on: string, off: string[]]> = [
        ['Crimea', 45.2, 34.3, 'RUS', ['UKR']],
        ['the Golan Heights', 33.0, 35.8, 'ISR', ['SYR']],
        ['Srinagar', 34.08, 74.8, 'IND', ['PAK']],
        ['Gilgit', 35.9, 74.3, 'PAK', ['IND']],
        ['Aksai Chin', 35.2, 79.3, 'CHN', ['IND']],
        ['Sukhumi', 43.02, 41.05, 'GEO', ['RUS']],
        ['Hargeisa', 9.5, 44.0, 'SOM', ['ETH']],
        ['Laayoune', 27.1, -13.1, 'MAR', []],
        ['Bhutan’s north', 28.15, 90.4, 'BTN', ['CHN']],
        ['Karki', 39.79, 44.95, 'ARM', ['AZE']],
        ['Barkhudarli', 41, 45.21, 'ARM', ['AZE']],
        ['Mbamba Bay, on Lake Malawi', -11.28, 34.77, 'TZA', ['MWI']],
      ];
      for (const [name, lat, lng, on, off] of land) {
        assert(isPointInsideGeometry({ lat, lng }, units.find((u) => u.id === on)!.geometry), `${name} is ${on} on the maps`);
        assert(has(on, lat, lng), `${name} is in the outline of ${on}`);
        for (const id of off) assert(!has(id, lat, lng), `${name} isn’t in the outline of ${id}`);
      }
      const nobodys: Array<[name: string, lat: number, lng: number, ids: string[]]> = [
        ['Tifariti, in the east of Western Sahara', 26.16, -10.57, ['MAR', 'MRT', 'DZA']],
        ['the Southern Patagonian Ice Field', -49.5, -73.3, ['CHL', 'ARG']],
        ['the Gambia river', 13.31, -16.42, ['GMB', 'SEN']],
        ['the Garabogazköl', 41.4, 53.5, ['TKM', 'KAZ']],
        ['the Eastern Scheldt', 51.49, 4.14, ['NLD', 'BEL']],
        ['the Amazon, west of Marajó', -0.38, -50.85, ['BRA']],
        ['the Orinoco’s mouth', 8.72, -60.65, ['VEN', 'GUY']],
        ['the lagoon of Turneffe', 17.26, -87.87, ['BLZ']],
        ['Lake Victoria', -1, 33, ['UGA', 'TZA', 'KEN']],
        ['the Caspian', 42, 50, ['KAZ', 'AZE', 'RUS']],
      ];
      for (const [name, lat, lng, ids] of nobodys) for (const id of ids) assert(!has(id, lat, lng), `${name} isn’t in the outline of ${id}`);
    },
  },
  {
    // Malawi once had a strip of Tanzania's shore, 80 km long, as an island of its own.
    name: 'Outlines: no piece of a country is land that the maps give to another',
    run: () => {
      const boxOf = (ring: number[][]): number[] => [0, 1].flatMap((k) => [Math.min(...ring.map((p) => p[k])), Math.max(...ring.map((p) => p[k]))]);
      const boxes = new Map(units.map((unit) => [unit, polygonsOf(unit.geometry).map(([edge]) => boxOf(edge))]));
      const wrong: string[] = [];
      for (const id of outlines.keys()) {
        for (const piece of polygonsOf(ownLand(id))) {
          if (km2([piece]) < 5) continue;
          const [west, east, south, north] = boxOf(piece[0]);
          const shape: RegionGeometry = { type: 'Polygon', coordinates: piece };
          // At least ten points in it, from a grid as fine as a thin piece needs.
          let points: Array<{ lat: number; lng: number }> = [];
          for (let n = 5; points.length < 10 && n < 200; n *= 2) {
            const steps = Array.from({ length: n }, (_, i) => (i + 0.5) / n);
            points = steps.flatMap((x) => steps.map((y) => ({ lng: west + (east - west) * x, lat: south + (north - south) * y }))).filter((p) => isPointInsideGeometry(p, shape));
          }
          const owners = points.map((p) => {
            const here = units.filter((unit) => boxes.get(unit)!.some(([w, e, s, n]) => p.lng >= w && p.lng <= e && p.lat >= s && p.lat <= n) && isPointInsideGeometry(p, unit.geometry));
            return here.some((unit) => unit.id === id) ? id : here[0]?.id;
          });
          const others = owners.filter((owner) => owner && owner !== id);
          if (others.length > points.length / 2) wrong.push(`${id} on ${others[0]} near ${points[0].lat.toFixed(1)}, ${points[0].lng.toFixed(1)}`);
        }
      }
      // Dahagram is Bangladesh's, inside India. The maps lack it.
      assertEqual(wrong.join('; '), 'BGD on IND near 26.3, 88.9', 'pieces on another country’s land');
    },
  },
  {
    name: 'Outlines: the neighbours in each file are the ones Silhouette shows, and their shared line is the same line',
    run: () => {
      const facts = factsFile('world');
      // Its own land's lines: where an island is drawn whole, the two have its coast in common as well.
      const lines = new Map(Object.entries(all).map(([id, f]) => [id, new Set([...linesOf(f.counted ?? f.polygons), ...linesOf(f.away)])]));
      for (const unit of units) {
        const links = facts.units.find((u) => u.id === unit.id)!.neighbours;
        const { near } = outlines.get(unit.id)!;
        assertEqual(near.join(), landNeighbours(unit, links, units).map((n) => n.unit.id).join(), `${unit.id}: neighbour clues`);
        for (const id of near) {
          // Botswana and Zambia meet for 150 metres, which no map of this size shows.
          if (`${unit.id}${id}` === 'BWAZMB' || `${unit.id}${id}` === 'ZMBBWA') continue;
          assert([...lines.get(unit.id)!].some((line) => lines.get(id)!.has(line)), `${unit.id} and ${id} share a line`);
        }
      }
      const besideIs = (what: 'geometry' | 'counted'): string => [...outlines].filter(([, o]) => o.beside === o[what]).map(([id]) => id).join();
      assertEqual(besideIs('counted'), 'CYP,MAF,SXM', 'a place on an island drawn whole is its own part beside another');
      assertEqual([...outlines].filter(([, o]) => o.beside !== o.geometry && o.beside !== o.counted).map(([id]) => id).join(), 'ESP,FRA', 'only they have land far from home that borders someone');
      assert(isPointInsideGeometry({ lat: 4, lng: -53 }, outlines.get('FRA')!.beside) && !has('FRA', 4, -53), 'French Guiana, only for when France is drawn beside Brazil');
    },
  },
  {
    name: 'Outlines: drawn as they are, with no island left out, and Cyprus’s part at its size and place in the whole island',
    run: () => {
      for (const [id, { geometry }] of outlines) assertEqual(outlinePolygons(geometry), geometry.coordinates as number[][][][], `${id}: every island is drawn`);
      const { geometry, counted } = outlines.get('CYP')!;
      const draw = (part?: RegionGeometry): string => geometryToFittedPath(geometry, 280, 220, 18, undefined, part);
      assertEqual(draw(geometry), draw(), 'all of it as a part is the whole');
      const box = (path: string): number[] => {
        const points = path.match(/[\d.]+ [\d.]+/g)!.map((pair) => pair.split(' ').map(Number));
        return [0, 1].flatMap((axis) => [Math.min(...points.map((p) => p[axis])), Math.max(...points.map((p) => p[axis]))]);
      };
      const [whole, part] = [box(draw()), box(draw(counted))];
      assertEqual([part[0], part[3]].join(), [whole[0], whole[3]].join(), 'its west and south are the island’s own');
      assert(part[1] < whole[1] - 20 && part[2] > whole[2] + 20, 'and the north and the Karpas peninsula aren’t in it');
    },
  },
  {
    name: 'Outlines: without the maps, Silhouette and Size Off have the same places, figures, names and distances',
    run: () => {
      const light = lightUnitsFromFacts(factsFile('world'));
      // All that the two games read of a place, but its shape.
      const read = ({ id, name, nameLocal, aliases, regionHint, labelPoint, population, areaKm2 }: GeoUnitRecord): string =>
        JSON.stringify({ id, name, nameLocal, aliases, regionHint, labelPoint, population, areaKm2 });
      assertEqual(light.length, units.length, 'places');
      units.forEach((unit, i) => assertEqual(read(light[i]), read(unit), `${unit.name}, in the same order`));
      for (const [i, guess] of units.entries()) {
        assertEqual(findPlace(guess.name, light)?.id, findPlace(guess.name, units)?.id, `${guess.name} typed`);
        const told = (all: GeoUnitRecord[]): string =>
          all.map((target) => Object.values({ ...evaluateSilhouetteGuess('world', target, all[i]), unit: '' }).join(' ')).join();
        assertEqual(told(light), told(units), `${guess.name} guessed for every other place`);
      }
    },
  },
  {
    name: 'Outlines: a place’s own file, or the one with all of them if that fails or is slow; from the offline copy first; null if neither can be had',
    run: async () => {
      const asked: string[] = [];
      let answers = /nothing/;
      let stalls = /nothing/;
      let stored = false;
      const read = (file: string): unknown => JSON.parse(fs.readFileSync(`public/data/${file}`, 'utf8'));
      const real = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, caches: Object.getOwnPropertyDescriptor(globalThis, 'caches') };
      globalThis.fetch = ((url: string) => {
        const file = url.replace('/data/', '');
        asked.push(file);
        if (stalls.test(file)) return new Promise(() => undefined);
        return Promise.resolve({ ok: answers.test(file), json: () => Promise.resolve(read(file)) });
      }) as unknown as typeof fetch;
      globalThis.setTimeout = ((run: () => void, ms: number) => real.setTimeout(run, ms / 100)) as unknown as typeof setTimeout;
      Object.defineProperty(globalThis, 'caches', {
        configurable: true,
        value: { match: (url: string) => Promise.resolve(stored && url === '/data/outlines.json' ? { json: () => Promise.resolve(read('outlines.json')) } : undefined) },
      });
      let heard = 0;
      const stop = watchOutlines(() => (heard += 1));
      const load = async (id: string): Promise<string> => {
        asked.length = 0;
        await loadOutline(id);
        return asked.join();
      };
      try {
        assertEqual(outlineOf('FRA'), undefined, 'not loaded yet');
        assertEqual(await load('FRA'), 'outlines/FRA.json,outlines.json', 'both are tried');
        assertEqual(outlineOf('FRA'), null, 'and neither can be had');

        answers = /^outlines\//;
        assertEqual(await load('CYP'), 'outlines/CYP.json', 'its own file is enough');
        assert(outlineOf('CYP')!.counted, 'Cyprus');
        assertEqual(await load('CYP'), '', 'and is asked for once');

        Object.defineProperty(navigator, 'serviceWorker', { value: { controller: {} }, configurable: true });
        assertEqual(await load('ISL'), 'outlines.json,outlines/ISL.json', 'with the offline copy in charge the one file comes first, and its own after that');
        assert(outlineOf('ISL'), 'Iceland');
        delete (navigator as { serviceWorker?: unknown }).serviceWorker;

        stalls = /NZL/;
        stored = true;
        assertEqual(await load('NZL'), 'outlines/NZL.json', 'its own file never comes; the offline copy, not in charge yet, has the other');
        assert(outlineOf('NZL'), 'New Zealand');
        assertEqual(await load('SMR'), '', 'and from then on no connection is needed');
        assert(outlineOf('SMR')!.near.includes('ITA'), 'San Marino');
        await load('FRA');
        assert(outlineOf('FRA')!.near.includes('BEL'), 'France, which couldn’t be had at first');
        assertEqual(heard, 6, 'the screens hear of each');
      } finally {
        stop();
        globalThis.fetch = real.fetch;
        globalThis.setTimeout = real.setTimeout;
        if (real.caches) Object.defineProperty(globalThis, 'caches', real.caches);
        else delete (globalThis as { caches?: unknown }).caches;
      }
    },
  },
];
