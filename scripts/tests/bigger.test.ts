// Bigger or Smaller (src/engine/bigger.ts): pairs, carry-over, fairness.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { askFor, biggerPool, Carry, firstPair, MAX_STAY, MIN_RATIO, metricValue, nextInChain, nextPair, Pair, winner } from '../../src/engine/bigger.ts';
import { sizeComparison } from '../../src/engine/facts.ts';
import { shortChineseName, shortEnglishName } from '../../src/lib/strings.ts';
import { TestCase, assertEqual, assert, realWorld, realChina } from './harness.ts';

export const biggerTests: TestCase[] = [
  {
    name: 'Bigger or Smaller: never a near-tie, the winner carries over, no micro-states (World)',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const pool = biggerPool(registry.scope, registry.units);
        let carry: (typeof pool)[number] | undefined;
        let kept = 0;
        for (let i = 0; i < 300; i += 1) {
          const pair = nextPair(pool, 1000 + i, carry);
          const va = metricValue(pair.a, pair.metric);
          const vb = metricValue(pair.b, pair.metric);
          assert(pair.a.id !== pair.b.id, 'two different places');
          assert(Math.max(va, vb) / Math.min(va, vb) >= MIN_RATIO, `near-tie ${pair.a.id}/${pair.b.id}`);
          if (carry && (pair.a.id === carry.id || pair.b.id === carry.id)) kept += 1;
          carry = winner(pair);
        }
        // The winner stays on, except when it can't take the coin's side (then the pair starts afresh).
        assert(kept / 299 > 0.6, `${registry.scope}: winner stays on in ${kept} of 299`);
      }
      const world = biggerPool('world', realWorld.units).map((u) => u.id);
      assert(!world.includes('MCO') && !world.includes('NRU'), 'micro-states left out');
    },
  },
  {
    name: 'Gate 2 R2-3: Bigger or Smaller never dead-ends once every place is used',
    run: () => {
      const pool = biggerPool('china', realChina.units);
      const used = new Set(pool.map((u) => u.id));
      for (let seed = 1; seed <= 30; seed += 1) {
        const carry = pool[seed % pool.length];
        const pair = nextPair(pool, seed, carry, used);
        // The carried place stays on unless it can't go either way (then the pair starts afresh, R7-4).
        assert(pair.a.id !== pair.b.id, 'a fair pair');
        const va = metricValue(pair.a, pair.metric);
        const vb = metricValue(pair.b, pair.metric);
        assert(Math.max(va, vb) / Math.min(va, vb) >= MIN_RATIO, 'no near-tie');
      }
    },
  },
  {
    name: 'Gate 2 R5-1: picking the carried place in Bigger or Smaller wins about half the time',
    run: () => {
      for (const [scope, units] of [['world', realWorld.units], ['china', realChina.units]] as const) {
        const pool = biggerPool(scope, units);
        let wins = 0;
        let shown = 0;
        const n = 4000;
        for (let seed = 1; seed <= n; seed += 1) {
          const carry = pool[(seed * 7) % pool.length];
          const pair = nextPair(pool, seed, carry);
          if (pair.a.id !== carry.id && pair.b.id !== carry.id) continue; // started afresh
          shown += 1;
          if (winner(pair).id === carry.id) wins += 1;
        }
        const rate = wins / shown;
        assert(rate > 0.45 && rate < 0.55, `${scope}: carried place wins ${(rate * 100).toFixed(1)}%`);
        // R6-1: in a long chain, the carried place wins about half the time whether or not the metric
        // repeats, so "pick it when the metric repeats" can't beat chance. R7-4: and "always pick the
        // carried place" is at chance (within 1.5 points).
        const tally = { same: [0, 0], switched: [0, 0] };
        let carry = pool[3];
        let lastMetric: string | null = null;
        for (let seed = 1; seed <= 2 * n; seed += 1) {
          const pair = nextPair(pool, seed * 17, carry);
          if (lastMetric && (pair.a.id === carry.id || pair.b.id === carry.id)) {
            const t = pair.metric === lastMetric ? tally.same : tally.switched;
            t[0] += winner(pair).id === carry.id ? 1 : 0;
            t[1] += 1;
          }
          lastMetric = pair.metric;
          carry = winner(pair);
        }
        for (const [k, [w, c]] of Object.entries(tally)) {
          assert(w / c > 0.44 && w / c < 0.56, `${scope}: metric ${k}, carried wins ${((w / c) * 100).toFixed(1)}%`);
        }
        const chainRate = (tally.same[0] + tally.switched[0]) / (tally.same[1] + tally.switched[1]);
        assert(Math.abs(chainRate - 0.5) < 0.015, `${scope}: chain carry wins ${(chainRate * 100).toFixed(1)}%`);
        // R9-1 / R10-1: along chains played as the app plays them, the shorter name wins half the time
        // in every cell of (English, Chinese) name lengths, not just overall. Every third country is plenty for
        // the World: a fresh pair compares every place with every other, so all 175 took over a minute.
        const some = scope === 'world' ? pool.filter((_, i) => i % 3 === 0) : pool;
        const cells: Record<string, [number, number]> = {};
        let c3: (typeof pool)[number] | undefined;
        let usedNow = new Set<string>();
        for (let step = 1; step <= 12000; step += 1) {
          const pair = nextPair(some, 99 + step * 7919, c3, usedNow);
          const ka = `${shortEnglishName(pair.a.name).length}|${[...shortChineseName(pair.a.nameLocal ?? '')].length}`;
          const kb = `${shortEnglishName(pair.b.name).length}|${[...shortChineseName(pair.b.nameLocal ?? '')].length}`;
          if (ka !== kb) {
            const [lo] = ka < kb ? [pair.a, pair.b] : [pair.b, pair.a];
            const key = ka < kb ? `${ka}/${kb}` : `${kb}/${ka}`;
            cells[key] = cells[key] ?? [0, 0];
            cells[key][0] += winner(pair).id === lo.id ? 1 : 0;
            cells[key][1] += 1;
          }
          // A chain of random length (a coin-flip player), so carried and fresh pairs both occur.
          if (step % 3 === 0) {
            c3 = undefined;
            usedNow = new Set();
          } else {
            c3 = winner(pair);
            usedNow = new Set([...usedNow, pair.a.id, pair.b.id]);
          }
        }
        const checked = Object.entries(cells).filter(([, [, count]]) => count > 300);
        assert(checked.length >= 8, `${scope}: only ${checked.length} name-length cells with enough pairs`);
        for (const [key, [w, count]] of checked) {
          // Within four standard errors of half: 11 points at 300 pairs, 5 at 1,500. Unbalanced names are 20 or more out.
          assert(Math.abs(w / count - 0.5) < 2 / Math.sqrt(count), `${scope}: names ${key}, first wins ${((w / count) * 100).toFixed(1)}% of ${count}`);
        }
      }
    },
  },
  {
    name: 'Gate 2 R5-4: "a little" only within about 20% (Anhui vs Guangdong)',
    run: () => {
      const fake = (id: string, area: number) => ({ id, name: id, area: { value: area } }) as never;
      const facts = { scope: 'china', units: [fake('CN-GD', 180_013), fake('CN-AH', 139_879)] } as never;
      const text = sizeComparison(fake('CN-AH', 139_879), facts)?.text ?? '';
      assert(!text.includes('a little') && text.includes('20% smaller'), text);
      const phrase = (ratio: number) => sizeComparison(fake('X', 100_000 * ratio), { scope: 'china', units: [fake('CN-GD', 100_000)] } as never)?.text ?? '';
      assert(phrase(1.57).includes('60% larger'), phrase(1.57));
      assert(phrase(1.74).includes('70% larger'), phrase(1.74));
      assert(phrase(1.8).includes('twice'), phrase(1.8));
      assert(phrase(0.64).includes('40% smaller'), phrase(0.64));
      assert(phrase(0.5).includes('half'), phrase(0.5));
      assert(phrase(1.46).includes('50% larger') && phrase(1.5).includes('50% larger'), 'no jump at 1.5');
    },
  },
  {
    name: 'Bigger or Smaller E3 (3f): alternating question, stay cap, ratio band; knowledge-free strategies stay at 50%',
    run: () => {
      for (const reg of [realWorld, realChina]) {
        const pool = biggerPool(reg.scope, reg.units);
        const hits: Record<string, [number, number]> = { carried: [0, 0], newcomer: [0, 0], left: [0, 0], shorterName: [0, 0], asked: [0, 0] };
        const tally = (key: string, right: boolean) => {
          hits[key][0] += right ? 1 : 0;
          hits[key][1] += 1;
        };
        let pairs = 0;
        let wide = 0;
        for (let run = 0; run < 240; run += 1) {
          let pair: Pair = firstPair(pool, 7 + run * 7919);
          let carry: Carry = null;
          const used = new Set([pair.a.id, pair.b.id]);
          for (let chain = 0; chain < 25; chain += 1) {
            assertEqual(pair.ask, askFor(chain), 'the question asks for the bigger one');
            assertEqual(pair.ask, 'more', 'always more');
            const va = metricValue(pair.a, pair.metric);
            const vb = metricValue(pair.b, pair.metric);
            const ratio = Math.max(va, vb) / Math.min(va, vb);
            assert(ratio >= MIN_RATIO, `near-tie ${pair.a.id}/${pair.b.id}`);
            if (ratio >= 5) wide += 1;
            pairs += 1;
            const answer = winner(pair).id;
            if (carry) {
              assert(carry.stay <= MAX_STAY, 'stay cap');
              tally('carried', answer === carry.id);
              tally('newcomer', answer !== carry.id);
            }
            tally('left', answer === pair.a.id);
            const [la, lb] = [shortEnglishName(pair.a.name).length, shortEnglishName(pair.b.name).length];
            if (la !== lb) tally('shorterName', answer === (la < lb ? pair.a.id : pair.b.id));
            // "Pick the bigger-sounding one when asked for more": the first-listed when asked "more".
            tally('asked', answer === (pair.ask === 'more' ? pair.a.id : pair.b.id));
            const step = nextInChain(pool, 11 + run * 104729 + chain * 31, pair, carry, chain + 1, used);
            pair = step.pair;
            carry = step.carry;
            used.add(pair.a.id).add(pair.b.id);
          }
        }
        for (const [key, [hit, n]] of Object.entries(hits)) {
          const rate = hit / n;
          assert(n > 1000, `${reg.scope} ${key}: sample ${n}`);
          assert(Math.abs(rate - 0.5) < 0.03, `${reg.scope} ${key}: ${(rate * 100).toFixed(1)}% over ${n}`);
        }
        const wideShare = wide / pairs;
        assert(wideShare < (reg.scope === 'world' ? 0.02 : 0.08), `${reg.scope}: ${(wideShare * 100).toFixed(1)}% of pairs 5× or more apart`);
      }
    },
  },
];
