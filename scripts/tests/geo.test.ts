// Map geometry (src/lib/projection.ts, src/lib/geo.ts, src/surfaces/describe.ts, src/lib/smallPlaces.ts): projections, outlines, pin descriptions.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { evaluateLocationQuestion } from '../../src/engine/questions.ts';
import { orthographic, orthographicInvert, chinaAlbers, equalEarth, lambertAzimuthal } from '../../src/lib/projection.ts';
import { closeEnoughToSmallPlace, FINGER_PX, isSmallPlace, mainlandPlaceAt, markerRing, markersFor, markersOverLand, MIN_MARKER_KM, NEAR_KM, ON_A_MAINLAND, scopeMarkers, smallPlaceAt } from '../../src/lib/smallPlaces.ts';
import { groundKmPerPixel, MIN_ALTITUDE } from '../../src/surfaces/globeCamera.ts';
import { unitAtPoint } from '../../src/engine/questions.ts';
import { describePosition } from '../../src/surfaces/describe.ts';
import { distanceToGeometryKm, haversineDistanceKm, geometryToFittedPath, mainPartBounds, outlinePolygons } from '../../src/lib/geo.ts';
import { shortEnglishName } from '../../src/lib/strings.ts';
import { TestCase, assertEqual, assert, factsFile, readData, realWorld, realChina } from './harness.ts';

export const geoTests: TestCase[] = [
  {
    name: 'How far north and south a place reaches is its largest part’s, without far-off land',
    run: () => {
      const reach = (id: string): number[] => {
        const { minLat, maxLat } = mainPartBounds(realWorld.units.find((unit) => unit.id === id)!.geometry);
        return [Math.round(minLat), Math.round(maxLat)];
      };
      assertEqual(reach('COD').join(' to '), '-13 to 5', 'DR Congo');
      assertEqual(reach('FRA').join(' to '), '42 to 51', 'France, without French Guiana');
      assertEqual(reach('USA').join(' to '), '25 to 49', 'the USA, without Alaska and Hawaii');
    },
  },
  {
    name: 'Projections round-trip and preserve area (Equal Earth, Albers)',
    run: () => {
      for (const proj of [equalEarth, chinaAlbers]) {
        for (const [lng, lat] of [[105, 35], [73.5, 39], [134, 53], [-120, 60], [20, -30]]) {
          const [x, y] = proj.forward(lng, lat);
          const back = proj.inverse(x, y);
          assert(back !== null && Math.abs(back[0] - lng) < 1e-9 && Math.abs(back[1] - lat) < 1e-9, `round trip ${lng},${lat}`);
        }
        const cell = (lat: number): number => {
          const [x0, y0] = proj.forward(100, lat);
          const [x1] = proj.forward(100.01, lat);
          const [, y2] = proj.forward(100, lat + 0.01);
          return (Math.abs(x1 - x0) * Math.abs(y2 - y0)) / Math.cos(((lat + 0.005) * Math.PI) / 180);
        };
        assert(Math.abs(cell(60) / cell(10) - 1) < 1e-3, 'equal-area');
      }
    },
  },
  {
    name: 'Outline previews keep true proportions (no east-west stretch at high latitude)',
    run: () => {
      // A 1 degree by 1 degree square at 60N is twice as tall as it is wide on the ground.
      const square = { type: 'Polygon' as const, coordinates: [[[10, 60], [11, 60], [11, 61], [10, 61], [10, 60]]] };
      const nums = geometryToFittedPath(square, 400, 400, 0).match(/-?\d+(\.\d+)?/g)!.map(Number);
      const xs = nums.filter((_, i) => i % 2 === 0);
      const ys = nums.filter((_, i) => i % 2 === 1);
      const ratio = (Math.max(...xs) - Math.min(...xs)) / (Math.max(...ys) - Math.min(...ys));
      assert(Math.abs(ratio - 0.5) < 0.03, `expected width/height ~0.5, got ${ratio.toFixed(3)}`);
      const laea = lambertAzimuthal(0, 0);
      assert(Math.abs(laea(0, 0)[0]) < 1e-12, 'centre maps to origin');
    },
  },
  {
    name: 'Outline previews keep nearby islands and drop distant overseas territory',
    run: () => {
      const box = (x: number, y: number, s: number) => [[[x, y], [x + s, y], [x + s, y + s], [x, y + s], [x, y]]];
      // The far territory is 15% of the main part, as French Guiana is of France.
      const g = { type: 'MultiPolygon' as const, coordinates: [box(0, 50, 5), box(5.2, 50, 1), box(60, 0, 1.5)] };
      assertEqual(outlinePolygons(g).length, 2, 'main + near island, not the far territory');
    },
  },
  {
    name: 'Outline previews keep a big part far away: Malaysia shows the peninsula and Borneo',
    run: () => {
      const world = readData('country-registry.min.json');
      const parts = (iso3: string) => {
        const u = world.countries.find((c: { iso3: string }) => c.iso3 === iso3);
        return outlinePolygons(u.geometry).map((p: number[][][]) => p[0][0]);
      };
      const mys = parts('MYS');
      assert(mys.some(([lng]) => lng < 105), 'the peninsula (west of 105°E) is in the outline');
      assert(mys.some(([lng]) => lng > 109), 'Borneo (east of 109°E) is in the outline');
      assert(parts('FRA').every(([lng]) => lng > -20), 'France still drops French Guiana');
      assertEqual(parts('SYC').length < world.countries.find((c: { iso3: string }) => c.iso3 === 'SYC').geometry.coordinates.length, true, 'remote atolls stay out');
    },
  },
  {
    name: 'Gate 1 F1: pin and reticle announcements never name a place (position and land/sea only)',
    run: () => {
      const context = realWorld.contextLand?.map((c) => c.geometry);
      const names = realWorld.units.flatMap((u) => [u.name, shortEnglishName(u.name)]).map((n) => n.toLowerCase()).filter((n) => n.length > 3);
      for (let lat = -50; lat <= 70; lat += 7) {
        for (let lng = -170; lng <= 170; lng += 11) {
          const text = describePosition({ lat, lng }, realWorld.units, context).toLowerCase();
          const leaked = names.find((n) => text.includes(n));
          assert(!leaked, `"${text}" names ${leaked}`);
        }
      }
      assert(describePosition({ lat: 48.86, lng: 2.35 }, realWorld.units, context).endsWith('on land'), 'Paris on land');
      assert(describePosition({ lat: 0, lng: -30 }, realWorld.units, context).endsWith('at sea'), 'Atlantic at sea');
    },
  },
  {
    name: 'Gate 1 F4: a pin on context land (disputed or non-quizzable) is described without its name',
    run: () => {
      const morocco = realWorld.units.find((u) => u.id === 'MAR')!;
      // Inside the context-land strip only (the data's Morocco shape covers the western part: see the
      // Gate 1 report, decision needed).
      const westernSahara = { lat: 26.5, lng: -11 };
      const r = evaluateLocationQuestion(morocco, westernSahara, false, { scope: 'world', units: realWorld.units, contextLand: realWorld.contextLand });
      assert(r !== null && r.guessLabel.startsWith('An area outside this quiz'), `got ${r?.guessLabel}`);
      for (const land of realWorld.contextLand ?? []) assert(!r!.guessLabel.includes(land.name), `names ${land.name}`);
    },
  },
  {
    name: 'Phase 3c: tapping the static hero globe inverts the orthographic projection',
    run: () => {
      for (const [lng0, lat0] of [[15, 22], [104, 33], [-100, -40]]) {
        const fwd = orthographic(lng0, lat0);
        const inv = orthographicInvert(lng0, lat0);
        for (const [lng, lat] of [[lng0 + 30, lat0 - 10], [lng0 - 50, lat0 + 20], [lng0, lat0]]) {
          const [x, y, visible] = fwd(lng, lat);
          assert(visible, 'front side');
          const back = inv(x, y)!;
          assert(Math.abs(back[1] - lat) < 1e-6 && Math.abs(((back[0] - lng + 540) % 360) - 180) < 1e-6, `round trip ${lng},${lat}`);
        }
      }
      assertEqual(orthographicInvert(0, 0)(1.2, 0), null, 'off the disc');
    },
  },
  {
    name: 'Small places: a circle around each island group; the land itself is unchanged',
    run: () => {
      const unit = (id: string) => realWorld.units.find((u) => u.id === id)!;
      const mdv = unit('MDV');
      assert(isSmallPlace(mdv) && !isSmallPlace(unit('FRA')), 'the Maldives is small, France is not');
      const [ring] = markersFor(mdv);
      assertEqual(markersFor(mdv).length, 1, 'the Maldives is one archipelago');
      // Every island is inside its circle.
      const islands = (mdv.geometry.coordinates as number[][][][]).flatMap((p) => p[0]);
      assert(islands.every(([lng, lat]) => haversineDistanceKm(ring.center, { lat, lng }) < ring.radiusKm), 'all islands inside');
      assertEqual(markersFor(unit('MCO'))[0].radiusKm, MIN_MARKER_KM, 'Monaco gets the smallest circle');
      // Kiribati straddles the 180° meridian: several circles, none spanning the ocean.
      const kir = markersFor(unit('KIR'));
      assert(kir.length >= 3 && kir.every((m) => m.radiusKm < 700), `Kiribati: ${kir.map((m) => Math.round(m.radiusKm)).join('/')}`);
      const pts = markerRing(kir[0]);
      assert(pts.every((p) => Math.abs(haversineDistanceKm(kir[0].center, p) - kir[0].radiusKm) < 1), 'the ring is a true circle');
      assertEqual(markersFor(unit('FRA')).length, 0, 'no circles for large places');
      const all = scopeMarkers(realWorld.units);
      assert(new Set(all.map((m) => m.id)).size >= 35, 'every small place in the World is marked');
      assert(!closeEnoughToSmallPlace(unit('FRA'), 5), 'large places keep their exact border');
      assert(closeEnoughToSmallPlace(mdv, NEAR_KM) && !closeEnoughToSmallPlace(mdv, NEAR_KM + 1), 'the near rule');
    },
  },
  {
    name: 'The small places on a larger one’s land, whose circles a map without borders leaves out, are the ones the map’s facts give (WM, 24 Dec 2026)',
    run: () => {
      const small = new Set(realWorld.units.filter(isSmallPlace).map((unit) => unit.id));
      const joined = factsFile('world').units.filter(({ id, neighbours }) => small.has(id) && neighbours.some((other) => other.kind === 'land' && !small.has(other.id)));
      assertEqual(joined.map(({ id }) => id).sort().join(), [...ON_A_MAINLAND].sort().join(), 'the same');
    },
  },
  {
    name: 'Learn: a tap anywhere in a small place’s circle picks it; in overlaps, the nearest land (WM, 14 Dec 2026)',
    run: () => {
      const units = realWorld.units;
      const unit = (id: string) => units.find((u) => u.id === id)!;
      // Every circle's centre and a point just inside its edge pick its own place (the open sea of Tuvalu,
      // the Maldives, Kiribati… included), or, where circles overlap, a place whose land is no farther.
      for (const marker of scopeMarkers(units)) {
        const own = unit(marker.id);
        const [edge] = markerRing({ ...marker, radiusKm: marker.radiusKm * 0.9 }, 4);
        for (const point of [marker.center, edge]) {
          const picked = smallPlaceAt(point, units);
          assert(picked !== null, `${marker.id}: a tap in its circle picks something`);
          const nearer = distanceToGeometryKm(point, picked!.geometry) <= distanceToGeometryKm(point, own.geometry);
          assert(picked!.id === marker.id || nearer, `${marker.id}: picked ${picked!.id}`);
        }
      }
      // Monaco and Nauru, whose land is far under a pixel, by their centres.
      assertEqual(smallPlaceAt(markersFor(unit('MCO'))[0].center, units)?.id, 'MCO', 'Monaco');
      assertEqual(smallPlaceAt(markersFor(unit('NRU'))[0].center, units)?.id, 'NRU', 'Nauru');
      // Open ocean, far from any circle, picks nothing.
      assertEqual(smallPlaceAt({ lat: -40, lng: -120 }, units), null, 'the open Pacific');
      // Hong Kong and Macau's circles overlap over the Pearl River estuary: the nearest land wins.
      const china = realChina.units;
      const hk = china.find((u) => u.id === 'CN-HK')!;
      const mo = china.find((u) => u.id === 'CN-MO')!;
      const [hkRing] = markersFor(hk);
      const [moRing] = markersFor(mo);
      let checked = 0;
      for (let dy = -40; dy <= 40; dy += 2) {
        for (let dx = -40; dx <= 40; dx += 2) {
          const p = { lat: (hkRing.center.lat + moRing.center.lat) / 2 + dy * 0.01, lng: (hkRing.center.lng + moRing.center.lng) / 2 + dx * 0.01 };
          if (haversineDistanceKm(hkRing.center, p) > hkRing.radiusKm || haversineDistanceKm(moRing.center, p) > moRing.radiusKm) continue;
          const nearest = distanceToGeometryKm(p, hk.geometry) < distanceToGeometryKm(p, mo.geometry) ? 'CN-HK' : 'CN-MO';
          assertEqual(smallPlaceAt(p, china)?.id, nearest, `overlap at ${p.lat.toFixed(2)},${p.lng.toFixed(2)}`);
          checked += 1;
        }
      }
      assert(checked > 50, `the overlap was sampled (${checked} points)`);
    },
  },
  {
    name: 'The circles drawn over land: under each point of each, the place a tap there would land on; kept, not worked out again (WM, 28 Dec 2026)',
    run: () => {
      // The quick way (it asks only the land near a circle) against the tap's own, on every point the maps draw: the
      // globe's 73 to a circle and the flat map's 49, the world and China.
      for (const [scope, units] of [['world', realWorld.units], ['china', realChina.units]] as const) {
        for (const steps of [72, 48]) {
          const circles = markersOverLand(units, steps);
          const markers = scopeMarkers(units);
          assertEqual(circles.map((circle) => circle.id).join(), markers.map((marker) => marker.id).join(), `${scope}: every circle, in the scope's order`);
          circles.forEach((circle, index) => {
            const ring = markerRing(markers[index], steps);
            assertEqual(JSON.stringify(circle.ring), JSON.stringify(ring), `${scope} ${circle.id}: the ring that is drawn`);
            const slow = ring.map((point) => unitAtPoint(point, units)?.id ?? null);
            assertEqual(circle.over.join(), slow.join(), `${scope} ${circle.id}, ${steps} steps: what its points are over`);
          });
          assert(markersOverLand(units, steps) === circles, `${scope}, ${steps} steps: kept`);
        }
      }
      const over = (id: string): Array<string | null> => markersOverLand(realWorld.units).find((circle) => circle.id === id)!.over;
      // Andorra's and Liechtenstein's are on land all the way round, and never on their own: those two had no circle to be seen.
      assertEqual([...new Set(over('AND'))].sort().join(), 'ESP,FRA', 'Andorra’s circle');
      assertEqual([...new Set(over('LIE'))].sort().join(), 'AUT,CHE', 'Liechtenstein’s circle');
      // Monaco's and San Marino's are part on the sea; Nauru's is all sea.
      for (const id of ['MCO', 'SMR']) assert(over(id).includes(null) && over(id).some(Boolean), `${id}: land and sea`);
      assert(over('NRU').every((place) => place === null), 'Nauru’s circle is on the sea');
      // Some lie across ±180°, where a longitude has two names: those were compared above like the rest.
      const across = markersOverLand(realWorld.units).filter((circle) => Math.max(...circle.ring.map((point) => point.lng)) - Math.min(...circle.ring.map((point) => point.lng)) > 180);
      assert(across.length > 0, 'a circle lies across ±180°');
      // China: Hong Kong's and Macau's run over Guangdong.
      assert(markersOverLand(realChina.units).every((circle) => circle.over.includes('CN-GD')), 'Hong Kong’s and Macau’s circles run over Guangdong');
    },
  },
  {
    name: 'Learn: a tap on the land round Andorra, Liechtenstein, Monaco or San Marino picks it inside its circle, and a fingertip’s reach beyond, never the whole neighbour (WM, 27 Dec 2026)',
    run: () => {
      const units = realWorld.units;
      const unit = (id: string) => units.find((u) => u.id === id)!;
      const around = (id: string, share: number) => markerRing({ ...markersFor(unit(id))[0], radiusKm: markersFor(unit(id))[0].radiusKm * share }, 8);
      for (const id of ON_A_MAINLAND) {
        const [marker] = markersFor(unit(id));
        // In the circle, whatever the tap landed on: nearly all of it is the neighbour's land, and none of it the place's own.
        const inside = [marker.center, ...around(id, 0.9)];
        assert(inside.some((point) => unitAtPoint(point, units)?.id !== id), `${id}: taps in its circle land on a neighbour`);
        for (const point of inside) assertEqual(mainlandPlaceAt(point, units)?.id, id, `${id}: in its circle`);
        // Half a circle further out: only a fingertip that reaches so far, and a mouse or a key never.
        for (const point of around(id, 1.5)) {
          assertEqual(mainlandPlaceAt(point, units), null, `${id}: outside its circle, with no fingertip`);
          assertEqual(mainlandPlaceAt(point, units, marker.radiusKm), null, `${id}: a fingertip no wider than the circle`);
          assertEqual(mainlandPlaceAt(point, units, marker.radiusKm * 1.6)?.id, id, `${id}: a fingertip that reaches`);
        }
        // Zoomed far out a fingertip covers a thousand km. The place still ends within two circles.
        for (const point of around(id, 2)) assertEqual(mainlandPlaceAt(point, units, 1000), null, `${id}: two circles out`);
      }
      // Zurich and Innsbruck stay Swiss and Austrian at every zoom.
      assertEqual(mainlandPlaceAt({ lat: 47.37, lng: 8.54 }, units, 5000), null, 'Zurich');
      assertEqual(mainlandPlaceAt({ lat: 47.27, lng: 11.39 }, units, 5000), null, 'Innsbruck');
      // An island's circle keeps to the sea: Johor, inside Singapore's, is Malaysia.
      const [singapore] = markersFor(unit('SGP'));
      const johor = { lat: singapore.center.lat + 0.25, lng: singapore.center.lng };
      assert(haversineDistanceKm(singapore.center, johor) < singapore.radiusKm && unitAtPoint(johor, units)?.id === 'MYS', 'Johor is in Singapore’s circle');
      assertEqual(mainlandPlaceAt(johor, units, 1000), null, 'and stays Malaysia');
      // China has no such place: Hong Kong and Macau have the sea beside them.
      for (const place of realChina.units.filter(isSmallPlace)) assertEqual(mainlandPlaceAt(markersFor(place)[0].center, realChina.units, 1000), null, place.id);
    },
  },
  {
    name: 'Learn: what a fingertip covers on the globe follows its zoom; at the closest, about a small place’s circle',
    run: () => {
      // Learn's globe on a phone: some 350 px high, seeing 50° from top to foot.
      const closest = groundKmPerPixel(MIN_ALTITUDE, 50, 350) * FINGER_PX;
      assert(closest > MIN_MARKER_KM && closest < MIN_MARKER_KM * 1.25, `at the closest zoom half a fingertip is ${closest.toFixed(1)} km`);
      assert(Math.abs(groundKmPerPixel(MIN_ALTITUDE * 2, 50, 350) / groundKmPerPixel(MIN_ALTITUDE, 50, 350) - 2) < 1e-9, 'twice as high, twice the ground');
      assert(Math.abs(groundKmPerPixel(1, 50, 700) / groundKmPerPixel(1, 50, 350) - 0.5) < 1e-9, 'a window twice as high, half the ground to a pixel');
      assertEqual(groundKmPerPixel(1, 50, 0), 0, 'no window yet');
    },
  },
];
