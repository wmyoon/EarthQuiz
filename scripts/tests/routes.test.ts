// Routes (src/app/router.ts): retired modes, Results and Learn addresses.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { parseHash, routeHash } from '../../src/app/router.ts';
import { TestCase, assertEqual } from './harness.ts';

export const routesTests: TestCase[] = [
  {
    name: 'Phase 3a: retired modes (Hot & Cold, Sprint) send old links to Home in the same scope, with a note',
    run: () => {
      assertEqual(JSON.stringify(parseHash('#/hotcold/china/play')), JSON.stringify({ name: 'home', scope: 'china', retired: 'Hot & Cold' }), 'hotcold china');
      assertEqual(JSON.stringify(parseHash('#/sprint/world/europe')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Find them all, fast' }), 'sprint');
      assertEqual(JSON.stringify(parseHash('#/hotcold')), JSON.stringify({ name: 'home', scope: 'world', retired: 'Hot & Cold' }), 'no scope');
      assertEqual(parseHash('#/silhouette/world').name, 'silhouette', 'other modes untouched');
    },
  },
  {
    name: 'Results route: #/results/<scope>[/level|/streak] round-trips',
    run: () => {
      assertEqual(JSON.stringify(parseHash('#/results/world/level')), JSON.stringify({ name: 'results', scope: 'world', focus: 'level' }), 'level');
      assertEqual(JSON.stringify(parseHash('#/results/china')), JSON.stringify({ name: 'results', scope: 'china' }), 'no focus');
      assertEqual(JSON.stringify(parseHash('#/results/world/bogus')), JSON.stringify({ name: 'results', scope: 'world' }), 'unknown part ignored');
      for (const hash of ['#/results/world', '#/results/china/streak', '#/results/world/level']) assertEqual(routeHash(parseHash(hash)), hash, hash);
    },
  },
  {
    name: 'Tables live in Learn (WM, 8 Dec 2026): #/learn/<scope>/tables round-trips; a bare #/tables link lands there',
    run: () => {
      for (const hash of ['#/learn/world/tables', '#/learn/china/tables', '#/learn/world/FRA', '#/learn/china']) assertEqual(routeHash(parseHash(hash)), hash, hash);
      assertEqual(routeHash(parseHash('#/tables')), '#/learn/world/tables', 'bare');
      assertEqual(routeHash(parseHash('#/tables/china')), '#/learn/china/tables', 'scoped');
    },
  },
];
