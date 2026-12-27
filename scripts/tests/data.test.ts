// The shipped data files (public/data/): globe set, border graph, facts, capital points, winding, lakes, the outlines
// of Macau and China's four cities, the globe land mesh.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import '../../src/surfaces/workerWindow.ts';
import fs from 'node:fs';
import { buildLandBuffers, GLOBE_RADIUS, landParts, toMessage, sliceLandBuffers } from '../../src/surfaces/landBuild.ts';
import { decodeGlobe, GlobeFile } from '../../src/data/globe.ts';
import { buildGraph, shortestRoutes } from '../../src/data/graph.ts';
import { placeFacts } from '../../src/engine/facts.ts';
import { rewindForD3 } from '../../src/surfaces/winding.ts';
import { distanceToGeometryKm, haversineDistanceKm, isPointInsideGeometry } from '../../src/lib/geo.ts';
// @ts-expect-error d3-geo ships without types here; it is the library three-globe triangulates with
import { geoArea } from 'd3-geo';
// @ts-expect-error plain .mjs build script without types
import { findCrossings } from '../simplify-registries.mjs';
import { shortEnglishName } from '../../src/lib/strings.ts';
import { TestCase, assertEqual, assert, readData, realWorld, realChina, globeFile, graphFile, factsFile, gzipKb } from './harness.ts';

export const dataTests: TestCase[] = [
  {
    name: 'Macau has a detailed OSM land outline (about 33 km², 9 pieces) and keeps the map shape; the data note credits OSM',
    run: () => {
      const macau = realChina.units.find((u) => u.code === 'CN-MO')!;
      const outline = macau.outlineGeometry;
      assert(outline?.type === 'MultiPolygon', 'Macau has its own outline');
      const polygons = outline!.coordinates as number[][][][];
      assert(polygons.length >= 5, `peninsula, Taipa–Cotai–Coloane, Zone A, airport, port islands: ${polygons.length}`);
      const k = Math.cos((22.15 * Math.PI) / 180) * 111.32 ** 2;
      const ringKm2 = (r: number[][]) => Math.abs(r.reduce((s, [x0, y0], i) => { const [x1, y1] = r[(i + 1) % r.length]; return s + x0 * y1 - x1 * y0; }, 0) / 2) * k;
      const km2 = polygons.reduce((s, p) => s + ringKm2(p[0]) - p.slice(1).reduce((h, r) => h + ringKm2(r), 0), 0);
      assert(km2 > 30 && km2 < 40, `land area ${km2.toFixed(1)} km²`);
      assert(polygons.flat(2).length > 500, 'far more detail than the 67-point map shape');
      assertEqual(macau.geometry.type, 'Polygon', 'the China map keeps its shared-border shape');
      assert(/OpenStreetMap contributors/.test(realChina.dataNote), 'ODbL credit in the data note');
    },
  },
  {
    name: 'Beijing, Tianjin, Shanghai and Hong Kong have accurate outlines, their neighbours fit beside them, and the map keeps its shapes',
    run: () => {
      const unit = (id: string) => realChina.units.find((u) => u.id === id)!;
      assertEqual(
        realChina.units.filter((u) => u.outlineGeometry).map((u) => u.id).sort().join(),
        'CN-BJ,CN-HE,CN-HK,CN-JS,CN-MO,CN-SH,CN-TJ,CN-ZJ',
        'these and no others',
      );
      const inside = (id: string, lat: number, lng: number): boolean => isPointInsideGeometry({ lat, lng }, unit(id).outlineGeometry!);
      // Shanghai isn't cut up by the Huangpu any more; its airport at Pudong and the new port land at Nanhui are in it.
      assert(inside('CN-SH', 31.2397, 121.4925), 'Shanghai: the Huangpu at the Bund');
      assert(inside('CN-SH', 31.1434, 121.8052) && inside('CN-SH', 30.9, 121.93), 'Shanghai: Pudong airport and Lingang');
      assert(inside('CN-TJ', 39.0, 117.75), 'Tianjin: the port');
      assert(inside('CN-HK', 22.3247, 113.915), "Hong Kong: the airport's third runway");
      assert(inside('CN-BJ', 40.4319, 116.5704) && inside('CN-BJ', 39.9042, 116.4074), 'Beijing: the Great Wall at Mutianyu and the centre');
      // Sanhe, the piece of Hebei between Beijing and Tianjin.
      assert(inside('CN-HE', 39.98, 117.07) && !inside('CN-BJ', 39.98, 117.07) && !inside('CN-TJ', 39.98, 117.07), 'Sanhe is Hebei');
      // Beside each other, with no gap and no overlap: a grid of points round the cities, each in exactly one place.
      for (const [ids, [west, south, east, north]] of [
        [['CN-BJ', 'CN-TJ', 'CN-HE'], [115.6, 39.5, 117.4, 40.9]],
        [['CN-SH', 'CN-JS', 'CN-ZJ'], [120.95, 31.06, 121.3, 31.4]], // north of the river the map has as water
      ] as Array<[string[], number[]]>) {
        for (let i = 0; i < 60; i += 1) {
          for (let j = 0; j < 60; j += 1) {
            const lng = west + ((east - west) * (i + 0.37)) / 60;
            const lat = south + ((north - south) * (j + 0.41)) / 60;
            assertEqual(ids.filter((id) => inside(id, lat, lng)).length, 1, `${ids.join()} at ${lat.toFixed(3)}, ${lng.toFixed(3)}`);
          }
        }
      }
      assert(gzipKb('prc-province-registry.min.json') <= 175, `China's map: ${gzipKb('prc-province-registry.min.json')} kB gzip > 175`);
    },
  },
  {
    name: 'Globe set: every quizzable place decodes, rings close, no self-intersections, within the size budget',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const globe = decodeGlobe(globeFile(registry.scope));
        for (const unit of registry.units) assert(globe.units.has(unit.id), `${registry.scope}: no globe shape for ${unit.id}`);
        const shapes = [...globe.units.values(), ...globe.contextLand.map((c) => c.geometry)].map((geometry) => ({ geometry }));
        for (const { geometry } of shapes) {
          const polys = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
          for (const ring of polys.flat()) {
            assert(ring.length >= 4 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1], 'closed ring');
          }
        }
        assertEqual(findCrossings(shapes).length, 0, `${registry.scope}: self-intersections`);
      }
      assert(gzipKb('world-globe.json') <= 180, `world globe ${gzipKb('world-globe.json')} kB gzip > 180`);
      assert(gzipKb('world-facts.json') <= 30, `world facts ${gzipKb('world-facts.json')} kB gzip > 30`);
    },
  },
  {
    name: 'Globe set draws Antarctica as land (not quizzed, not on the flat map)',
    run: () => {
      const globe = decodeGlobe(globeFile('world'));
      const ata = globe.contextLand.find((c) => c.name === 'Antarctica');
      assert(ata, 'Antarctica is in the globe set');
      const pts = (ata!.geometry.coordinates as number[][][][]).flat(2);
      assert(Math.min(...pts.map((p) => p[1])) <= -89.9, 'it reaches the South Pole');
      assert(Math.max(...pts.map((p) => p[1])) >= -64, 'and the Antarctic Peninsula');
      assert(!realWorld.units.some((u) => u.id === 'ATA'), 'not a quiz place');
      assert(!(realWorld.contextLand ?? []).some((c) => c.name === 'Antarctica'), 'not on the flat map (it would stretch its bounds)');
    },
  },
  {
    name: 'Globe set keeps shared borders identical (France and Spain share the same vertices)',
    run: () => {
      const globe = decodeGlobe(globeFile('world'));
      const keys = (id: string) => {
        const g = globe.units.get(id)!;
        const polys = g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]);
        return new Set(polys.flat(2).map((p) => `${p[0]},${p[1]}`));
      };
      const fra = keys('FRA');
      const shared = [...keys('ESP')].filter((k) => fra.has(k));
      assert(shared.length >= 5, `expected a shared border, got ${shared.length} common vertices`);
    },
  },
  {
    name: 'Border graph: real neighbours, manual bridge/tunnel links, routes skip context land',
    run: () => {
      const world = buildGraph(graphFile('world'));
      const ids = (id: string) => world.neighbours(id).map((e) => e.b).sort().join(' ');
      assertEqual(ids('PRT'), 'ESP', 'Portugal');
      assert(ids('RUS').split(' ').length === 14, `Russia has 14 neighbours, got ${ids('RUS')}`);
      assert(world.neighbours('GBR').some((e) => e.b === 'FRA' && e.kind === 'tunnel'), 'Channel Tunnel');
      assertEqual(shortestRoutes(world, 'PRT', 'FRA').map((r) => r.join('>')).join('|'), 'ESP', 'Portugal to France');
      assertEqual(shortestRoutes(world, 'GBR', 'BEL').map((r) => r.join('>')).join('|'), 'FRA', 'UK to Belgium via the tunnel');
      assertEqual(shortestRoutes(world, 'JPN', 'KOR').length, 0, 'no overland route to an island');
      for (const route of shortestRoutes(world, 'MAR', 'SEN')) assert(route.every((id) => !id.startsWith('ctx:')), 'context land never named');
      const china = buildGraph(graphFile('china'));
      assertEqual(china.neighbours('CN-GS').length, 6, 'Gansu has 6 neighbours');
      assert(china.neighbours('CN-HK').some((e) => e.b === 'CN-MO' && e.kind === 'bridge'), 'HZMB bridge');
      assertEqual(china.neighbours('CN-TW').length, 0, 'Taiwan unchanged: no edges');
      // Botswana–Zambia (Kazungula, ~150 m): a real land border too short for the shapes to share.
      assert(world.neighbours('BWA').some((e) => e.b === 'ZMB' && e.kind === 'land'), 'Botswana borders Zambia');
      assert(world.neighbours('ZMB').some((e) => e.b === 'BWA' && e.kind === 'land'), 'Zambia borders Botswana');
    },
  },
  {
    name: 'Facts: ids and figures match the registry; 44 landlocked countries; every fact has a source',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const facts = factsFile(registry.scope);
        const byId = new Map(facts.units.map((u) => [u.id, u]));
        assertEqual(facts.units.length, registry.units.length, `${registry.scope}: count`);
        const names = new Map(registry.units.map((u) => [u.id, shortEnglishName(u.name)]));
        for (const unit of registry.units) {
          const f = byId.get(unit.id);
          assert(Boolean(f), `${unit.id} missing`);
          assertEqual(f!.population.value, unit.population.value, `${unit.id} population`);
          assertEqual(f!.area.value, unit.areaKm2.value, `${unit.id} area`);
          for (const fact of placeFacts(f!, facts, (id) => names.get(id) ?? id)) {
            assert(fact.text.length > 0 && fact.source.length > 0, `${unit.id}: fact without a source`);
            assert(!/ctx:/.test(fact.text), `${unit.id}: context land named in "${fact.text}"`);
          }
        }
      }
      const world = factsFile('world');
      assertEqual(world.units.filter((u) => u.landlocked).length, 44, 'landlocked count');
      assertEqual(world.units.find((u) => u.id === 'LSO')!.enclaveOf, 'ZAF', 'Lesotho');
      const kaz = placeFacts(world.units.find((u) => u.id === 'KAZ')!, world).map((f) => f.text).join(' ');
      assert(kaz.includes('largest landlocked'), kaz);
      const bwa = placeFacts(world.units.find((u) => u.id === 'BWA')!, world, (id) => ({ ZMB: 'Zambia' })[id] ?? id).find((f) => f.text.startsWith('Borders'))!;
      assert(bwa.text.includes('Zambia') && bwa.source.includes('Kazungula'), `Botswana: ${bwa.text} (${bwa.source})`);
      const taiwan = placeFacts(factsFile('china').units.find((u) => u.id === 'CN-TW')!, factsFile('china')).map((f) => f.text).join(' ');
      assert(!/border/i.test(taiwan), `no new statements about Taiwan's borders: ${taiwan}`);
    },
  },
  {
    name: 'Globe winding: after rewinding, no shape is drawn as its complement (d3 spherical area < hemisphere)',
    run: () => {
      for (const scope of ['world', 'china']) {
        const globe = decodeGlobe(globeFile(scope));
        let complementsBefore = 0;
        for (const geometry of [...globe.units.values(), ...globe.contextLand.map((c) => c.geometry)]) {
          if (geoArea(geometry) > 2 * Math.PI) complementsBefore += 1;
          const area = geoArea(rewindForD3(geometry));
          assert(area < 2 * Math.PI, `${scope}: a shape still covers more than a hemisphere after rewinding`);
        }
        if (scope === 'world') assert(complementsBefore > 0, 'the raw data has inverted rings (the bug this guards)');
      }
    },
  },
  {
    name: 'Major lakes are water: Victoria, the Great Lakes, Tanganyika; lake borders aren\'t land borders; Uganda stays landlocked',
    run: () => {
      // WM, 7 Dec 2026: "Check the land borders of Uganda because it includes Lake Victoria".
      const onLand = (lat: number, lng: number) => realWorld.units.filter((u) => isPointInsideGeometry({ lat, lng }, u.geometry)).map((u) => u.id);
      for (const [name, lat, lng] of [['Lake Victoria (Uganda side)', 0.0, 33.0], ['Lake Victoria (Tanzania side)', -1.5, 32.8], ['Lake Superior', 47.7, -87.5], ['Lake Tanganyika', -6.0, 29.6], ['Lake Malawi', -12.0, 34.6], ['Lake Baikal', 53.5, 108.0], ['Lago Titicaca', -15.8, -69.4]] as const)
        assertEqual(onLand(lat, lng).join(','), '', `${name} is water`);
      assertEqual(onLand(0.35, 32.58).join(','), 'UGA', 'Kampala is still in Uganda');
      const graph = graphFile('world');
      const edge = (a: string, b: string) => graph.edges.find((e) => e.kind === 'land' && ((e.a === a && e.b === b) || (e.a === b && e.b === a)));
      assert((edge('TZA', 'UGA')?.borderKm ?? 0) > 50 && (edge('TZA', 'UGA')?.borderKm ?? 999) < 250, `Uganda–Tanzania is the land stretch west of the lake: ${edge('TZA', 'UGA')?.borderKm} km`);
      assertEqual(edge('COD', 'TZA'), undefined, 'DR Congo and Tanzania meet only in Lake Tanganyika');
      const facts = readData('world-facts.json') as { units: Array<{ id: string; landlocked?: boolean }> };
      for (const id of ['UGA', 'MWI', 'BDI', 'ZMB', 'BOL', 'ETH', 'KGZ']) assert(facts.units.find((u) => u.id === id)?.landlocked === true, `${id} is landlocked (lake shores aren't coast)`);
      assert(facts.units.find((u) => u.id === 'TZA')?.landlocked === false, 'Tanzania has a coast');
    },
  },
  {
    name: 'The globe land is one mesh: every place has its own vertices, all on the globe, with borders on the globe too',
    run: () => {
      const shapes = decodeGlobe(JSON.parse(fs.readFileSync('public/data/world-globe.json', 'utf8')) as GlobeFile);
      const parts = landParts(shapes);
      const land = buildLandBuffers(parts, 4);
      const vertices = land.positions.length / 3;
      let covered = 0;
      for (const list of land.ranges.values()) for (const [, count] of list) covered += count;
      assertEqual(covered, vertices, 'the ranges cover every vertex once');
      for (const id of shapes.units.keys()) assert(land.ranges.has(id), `${id} has vertices`);
      assertEqual(land.contextIds.size, shapes.contextLand.length, 'context land is marked');
      assert(land.index.length % 3 === 0 && land.index.every((i) => i < vertices), 'indices are triangles of real vertices');
      const onGlobe = (xyz: Float32Array): boolean => {
        for (let i = 0; i < xyz.length; i += 3) if (Math.abs(Math.hypot(xyz[i], xyz[i + 1], xyz[i + 2]) - GLOBE_RADIUS) > 0.01) return false;
        return true;
      };
      assert(onGlobe(land.positions), 'caps lie on the globe');
      // P-02: places cut from the built world are exactly what building them alone gives.
      const ids = new Set(['FRA', 'IDN', 'FJI', 'RUS', 'CHL']);
      const alone = buildLandBuffers(parts.filter((part) => ids.has(part.id)), 4);
      const cut = sliceLandBuffers(land, parts, ids, 4);
      assert(cut.positions.length === alone.positions.length && cut.positions.every((v, i) => v === alone.positions[i]), 'same vertices');
      assert(cut.index.length === alone.index.length && cut.index.every((v, i) => v === alone.index[i]), 'same triangles');
      assert(cut.lines.length === alone.lines.length && cut.lines.every((v, i) => v === alone.lines[i]), 'same borders');
      assertEqual(JSON.stringify([...cut.ranges]), JSON.stringify([...alone.ranges]), 'same ranges');
      assert(land.lines.length % 6 === 0 && onGlobe(land.lines), 'border segments lie on the globe');
      // One draw call instead of one per island: the world has over a thousand separate polygons.
      assert(parts.length > 1000, `${parts.length} polygons`);
      const message = toMessage(land);
      assertEqual(message.ranges.length, land.ranges.size, 'ranges survive the trip from the worker');
    },
  },
  {
    name: "Facts: every place's capital has a point, in its own place, the capital the game shows (Capital Flight)",
    run: () => {
      const points = new Map<string, { lat: number; lng: number }>();
      for (const registry of [realWorld, realChina]) {
        const facts = new Map(factsFile(registry.scope).units.map((place) => [place.id, place]));
        for (const unit of registry.units) {
          const point = facts.get(unit.id)?.capitalPoint;
          assert(point && Number.isFinite(point.lat) && Number.isFinite(point.lng), `${unit.id}: no capital point`);
          // A capital on the coast can fall just outside the map's simplified shape (Monaco, Nicosia: about 1 km).
          const offKm = isPointInsideGeometry(point, unit.geometry) ? 0 : distanceToGeometryKm(point, unit.geometry);
          assert(offKm < 5, `${unit.id}: ${unit.capitalPrimary} is ${offKm.toFixed(1)} km outside ${unit.name}`);
          points.set(unit.id, point);
        }
      }
      const km = (a: string, b: string): number => Math.round(haversineDistanceKm(points.get(a)!, points.get(b)!));
      const near = (a: string, b: string, expected: number): void => {
        const actual = km(a, b);
        assert(Math.abs(actual - expected) <= expected * 0.005, `${a} to ${b}: ${actual} km, expected about ${expected}`);
      };
      // The main capital, not a second one or the one before it moved.
      near('ZAF', 'EGY', 6208); // Pretoria, not Cape Town
      near('GNQ', 'CMR', 265); // Ciudad de la Paz, not Malabo
      near('BDI', 'RWA', 166); // Gitega, not Bujumbura
      // Distances WM checked in the sample questions (21 Dec 2026).
      near('FRA', 'JPN', 9714);
      near('NZL', 'ESP', 19852);
      near('PER', 'USA', 5665);
      near('CN-BJ', 'CN-XJ', 2412);
      near('CN-SN', 'CN-TW', 1596);
      assert(km('CN-HK', 'CN-MO') > 50 && km('CN-HK', 'CN-MO') < 80, 'Hong Kong and Macau are two cities');
      assert(gzipKb('world-facts.json') <= 30, `world facts ${gzipKb('world-facts.json')} kB gzip > 30`);
    },
  },
];
