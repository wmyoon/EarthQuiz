// Sprint (src/engine/sprint.ts): timing and region frames.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { formatTime, sprintFrame, sprintOrder, sprintPool, sprintRegions, sprintTime } from '../../src/engine/sprint.ts';
import { TestCase, assertEqual, assert, realWorld, realChina } from './harness.ts';

export const sprintTests: TestCase[] = [
  {
    name: 'Sprint: time = clock + 5 s a miss; regions need 5+ places; no micro-states; each place asked once',
    run: () => {
      assertEqual(sprintTime(61_000, 2), 71_000, 'penalties');
      assertEqual(formatTime(71_000), '1:11.0', 'format');
      assertEqual(formatTime(5_250), '0:05.3', 'tenths');
      const world = sprintRegions('world', realWorld.units);
      assert(world.find((r) => r.id === 'europe')?.playable === true, 'Europe playable');
      assert(world.filter((r) => r.id !== 'all').every((r) => r.playable === r.count >= 5), 'rule');
      const europe = sprintPool('world', realWorld.units, 'europe').map((u) => u.id);
      assert(!europe.includes('MCO') && !europe.includes('SMR') && europe.includes('FRA'), 'no micro-states');
      const order = sprintOrder(sprintPool('china', realChina.units, 'all'), 7);
      assertEqual(new Set(order).size, 33, 'every China division once, except Macau');
      assert(!sprintPool('china', realChina.units, 'all').some((u) => u.id === 'CN-MO'), 'no Macau');
    },
  },
  {
    name: 'Gate 2 R2-2: a Sprint region is framed on its core, with part of every place inside',
    run: () => {
      const box = (geoms: Array<{ coordinates: unknown }>) => {
        const pts = geoms.flatMap((g) => (g.coordinates as number[][][])[0]);
        return { w: Math.min(...pts.map((p) => p[0])), e: Math.max(...pts.map((p) => p[0])), s: Math.min(...pts.map((p) => p[1])), n: Math.max(...pts.map((p) => p[1])) };
      };
      for (const r of sprintRegions('world', realWorld.units).filter((x) => x.id !== 'all' && x.playable)) {
        const pool = sprintPool('world', realWorld.units, r.id);
        const b = box(sprintFrame(pool));
        for (const u of pool) {
          const verts = (u.geometry.type === 'Polygon' ? [u.geometry.coordinates as number[][][]] : (u.geometry.coordinates as number[][][][])).flat(2);
          const inside = (p: number[]) => p[0] >= b.w - 1e-9 && p[0] <= b.e + 1e-9 && p[1] >= b.s - 1e-9 && p[1] <= b.n + 1e-9;
          assert(verts.some(inside) || inside([u.labelPoint.lng, u.labelPoint.lat]), `${r.id}: part of ${u.id} inside the frame`);
        }
      }
      const europe = box(sprintFrame(sprintPool('world', realWorld.units, 'europe')));
      assert(europe.s > 30 && europe.e < 75, `Europe frame has no French Guiana or Pacific Russia (${JSON.stringify(europe)})`);
      const oceaniaPool = sprintPool('world', realWorld.units, 'oceania');
      assert(!oceaniaPool.some((u) => u.id === 'WSM'), 'Samoa (over the date line) left out');
      assert(oceaniaPool.length >= 5, 'Oceania still playable');
      const oceania = box(sprintFrame(oceaniaPool));
      assert(oceania.e - oceania.w < 90, `Oceania frame doesn't span the world (${JSON.stringify(oceania)})`);
    },
  },
];
