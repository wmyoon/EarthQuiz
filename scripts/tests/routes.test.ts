// Routes (src/app/router.ts) and where the site opens (src/app/frontDoor.ts): retired modes, Home, Results and Learn
// addresses, links that start a game.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { frontDoor } from '../../src/app/frontDoor.ts';
import { parseHash, routeHash } from '../../src/app/router.ts';
import { TestCase, assert, assertEqual } from './harness.ts';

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
    name: 'Home, the screen with the globe (WM, 22 Dec 2026): #/home and #/home/china round-trip; #/ and #/china are still Games',
    run: () => {
      assertEqual(JSON.stringify(parseHash('#/home')), JSON.stringify({ name: 'front', scope: 'world' }), 'world');
      assertEqual(JSON.stringify(parseHash('#/home/china')), JSON.stringify({ name: 'front', scope: 'china' }), 'china');
      assertEqual(JSON.stringify(parseHash('#/home/bogus')), JSON.stringify({ name: 'front', scope: 'world' }), 'unknown part ignored');
      for (const hash of ['#/home', '#/home/china', '#/', '#/china']) assertEqual(routeHash(parseHash(hash)), hash, hash);
      assertEqual(parseHash('#/').name, 'home', 'the bare address is Games');
      assertEqual(parseHash('#/china').name, 'home', 'and so is 中国’s');
    },
  },
  {
    name: 'Where the site opens (WM, 22 Dec 2026): the bare address is Home until a first Daily is finished here; any link, #/ included, opens what it names',
    run: () => {
      assertEqual(frontDoor('', true), '#/home', 'a new player, the bare address');
      assertEqual(frontDoor('#', true), '#/home', 'a bare #');
      assertEqual(frontDoor('', false), null, 'a Daily finished: Games, the address left alone');
      for (const hash of ['#/', '#/china', '#/home', '#/learn/world', '#/daily/world', '#/settings/world', '#/about/world', '#/beta']) {
        assertEqual(frontDoor(hash, true), null, `${hash} for a new player`);
        assertEqual(frontDoor(hash, false), null, hash);
      }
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
  {
    name: 'Links that start a game: every one is read, and its address without the start part opens the same game',
    run: () => {
      // How src/Root.tsx shows the sign-up window first to someone new who opens one of these links.
      const games = ['classic/world', 'daily/world/2026-12-01', 'pinpoint/world/easy/all', 'silhouette/china', 'bigger/world', 'characters', 'choice/world/all', 'review/world'];
      for (const game of games) {
        for (const [part, start] of [['play', 'new'], ['resume', 'resume']]) {
          if (part === 'resume' && (game.startsWith('choice') || game.startsWith('review'))) continue; // nothing to resume
          const route = parseHash(`#/${game}/${part}`);
          assert('start' in route && route.start === start, `${game}/${part} starts`);
          assertEqual(routeHash(route), `#/${game}/${part}`, 'round-trips');
          assertEqual(routeHash({ ...route, start: undefined }), `#/${game}`, 'without the start part');
        }
      }
    },
  },
];
