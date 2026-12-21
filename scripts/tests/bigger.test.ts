// Bigger or Smaller (src/engine/bigger.ts): pairs, carry-over, fairness.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { askFor, biggerPool, Carry, firstPair, freshPair, isProvince, LEVEL_UP, levelUpFor, MAX_STAY, MIN_RATIO, metricValue, nextInChain, nextPair, Pair, populationFloor, rivalPool, STAGES, stageAt, startsStage, winner } from '../../src/engine/bigger.ts';
import { chainWindow } from '../../src/ui/ChainBar.tsx';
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
            const band = STAGES[stageAt(chain) - 1][pair.metric];
            assert(ratio >= (pair.metric === 'population' ? Math.max(band.min, populationFloor(pair.a, pair.b)) : band.min) && ratio <= 5, `outside every window ${pair.a.id}/${pair.b.id}`);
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
  {
    name: 'Size Off ladder: five stages, both ends close in; the fairness floor is never crossed',
    run: () => {
      assertEqual([0, 4, 5, 10, 11, 16, 17, 23, 24, 60].map((chain) => stageAt(chain)).join(), '1,1,2,2,3,3,4,4,5,5', 'stages by link');
      // Level 2 opens one stage wider, and closes in as far as stage 4 by a chain of 42.
      assertEqual([24, 32, 33, 41, 42, 90].map((chain) => stageAt(chain, 24)).join(), '2,2,3,3,4,4', 'level 2 stages');
      assert(startsStage(5) && startsStage(24) && !startsStage(6) && !startsStage(0) && startsStage(24, 24) && startsStage(33, 24), 'where a stage starts');
      const ratioOf = (pair: Pair): number => {
        const [va, vb] = [metricValue(pair.a, pair.metric), metricValue(pair.b, pair.metric)];
        return Math.max(va, vb) / Math.min(va, vb);
      };
      // Every stage has pairs in its own window, for both scopes and both questions (pairs counted, not sampled).
      for (const registry of [realWorld, realChina]) {
        const pool = biggerPool(registry.scope, registry.units);
        STAGES.forEach((stage, at) => {
          for (const metric of ['population', 'area'] as const) {
            let count = 0;
            for (let i = 0; i < pool.length; i += 1) {
              for (let k = i + 1; k < pool.length; k += 1) {
                const ratio = ratioOf({ a: pool[i], b: pool[k], metric });
                const min = metric === 'population' ? Math.max(stage.population.min, populationFloor(pool[i], pool[k])) : stage.area.min;
                if (ratio >= min && ratio <= stage[metric].max) count += 1;
              }
            }
            assert(count >= 40, `${registry.scope} stage ${at + 1} ${metric}: ${count} pairs`);
          }
        });
        // Played: a first pair, then fresh pairs at each chain length, stay in the stage's window.
        for (let seed = 1; seed <= 400; seed += 1) {
          const chain = seed % 40;
          const pair = freshPair(pool, seed * 7919, chain);
          const band = STAGES[stageAt(chain) - 1][pair.metric];
          const ratio = ratioOf(pair);
          assert(ratio <= band.max + 1e-9 && ratio >= band.min, `${registry.scope} chain ${chain}: ${pair.a.id}/${pair.b.id} at ${ratio.toFixed(3)}`);
          if (pair.metric === 'population') assert(ratio >= populationFloor(pair.a, pair.b), `inside the margin of error: ${pair.a.id}/${pair.b.id}`);
        }
      }
      const [province, country] = [realChina.units[0], realWorld.units[0]];
      assertEqual([populationFloor(province, realChina.units[1]), populationFloor(country, realWorld.units[1]), populationFloor(province, country)].join(), '1.1,1.15,1.2', 'floors: 10%, 15%, 20%');
      // A stage with nothing left steps back one stage at a time; it doesn't open wide. Here: stage 5, with only
      // two places unused, 1.6× apart on both questions, which is stage 2's window.
      const fake = (id: string, size: number) => ({ ...realWorld.units[0], id, name: id, population: { value: size, refDate: '2024' }, areaKm2: { value: size, refDate: '2024' } });
      // (A cell needs a pair that goes each way to be balanced, so three places, not in order of size.)
      const few = [fake('BBB', 1600), fake('AAA', 1000), fake('EEE', 2560), fake('CCC', 90_000), fake('DDD', 9_000_000)];
      for (let seed = 1; seed <= 40; seed += 1) {
        const pair = freshPair(few, seed, 30, new Set(['CCC', 'DDD']));
        assert(![pair.a.id, pair.b.id].some((id) => id === 'CCC' || id === 'DDD'), 'an unused pair, from a wider window');
      }
    },
  },
  {
    name: 'Size Off level 2 (China): a province against a country of 10,000 km² or more; the province wins half the time on each question',
    run: () => {
      const provinces = biggerPool('china', realChina.units);
      const rivals = rivalPool(realWorld.units);
      assertEqual(rivals.length, 163, 'the 164 countries of 10,000 km² or more, less China');
      assert(rivals.every((unit) => unit.areaKm2.value >= 10_000 && unit.id !== 'CHN'), 'no small country, and not China');
      assertEqual(levelUpFor('china', LEVEL_UP - 1, rivals), undefined, 'not before a chain of 24');
      assertEqual(levelUpFor('china', LEVEL_UP, rivals), LEVEL_UP, 'at a chain of 24');
      assertEqual(levelUpFor('china', LEVEL_UP, undefined), undefined, 'not without the countries');
      assertEqual(levelUpFor('world', 80, rivals), undefined, 'China only');
      assertEqual(levelUpFor('china', 40, rivals, 26), 26, 'once begun, it stays');
      const wins: Record<string, [number, number]> = { population: [0, 0], area: [0, 0], carried: [0, 0], longerName: [0, 0] };
      const seen = new Set<string>();
      for (let run = 0; run < 150; run += 1) {
        const state = { rivals, levelUp: LEVEL_UP };
        let pair = freshPair(provinces, 5 + run * 7919, LEVEL_UP, new Set(), state);
        let carry: Carry = null;
        const used = new Set([pair.a.id, pair.b.id]);
        const countries = new Set<string>();
        for (let chain = LEVEL_UP; chain < LEVEL_UP + 40; chain += 1) {
          const province = isProvince(pair.a) ? pair.a : pair.b;
          const country = isProvince(pair.a) ? pair.b : pair.a;
          assert(isProvince(province) && !isProvince(country), `one of each: ${pair.a.id}/${pair.b.id}`);
          const ratio = Math.max(metricValue(pair.a, pair.metric), metricValue(pair.b, pair.metric)) / Math.min(metricValue(pair.a, pair.metric), metricValue(pair.b, pair.metric));
          const band = STAGES[stageAt(chain, LEVEL_UP) - 1][pair.metric];
          assert(ratio >= band.min && ratio <= 3, `chain ${chain}: ${pair.a.id}/${pair.b.id} at ${ratio.toFixed(2)}`);
          if (pair.metric === 'population') assert(ratio >= 1.2, 'four years apart: at least 20%');
          const answer = winner(pair).id;
          wins[pair.metric][0] += answer === province.id ? 1 : 0;
          wins[pair.metric][1] += 1;
          if (carry) {
            wins.carried[0] += answer === carry.id ? 1 : 0;
            wins.carried[1] += 1;
          }
          const [lp, lc] = [shortEnglishName(province.name).length, shortEnglishName(country.name).length];
          if (lp !== lc) {
            wins.longerName[0] += answer === (lp > lc ? province.id : country.id) ? 1 : 0;
            wins.longerName[1] += 1;
          }
          // A country doesn't come back in a chain (a province may: there are 34 of them).
          if (carry?.id !== country.id) assert(!countries.has(country.id), `${country.id} came back`);
          countries.add(country.id);
          seen.add(`${province.id}/${country.id}`);
          const step = nextInChain(provinces, 13 + run * 104729 + chain * 31, pair, carry, chain + 1, used, state);
          pair = step.pair;
          carry = step.carry;
          used.add(pair.a.id).add(pair.b.id);
        }
      }
      for (const [key, [hit, n]] of Object.entries(wins)) {
        assert(n > 1000, `${key}: sample ${n}`);
        assert(Math.abs(hit / n - 0.5) < 0.03, `level 2 ${key}: ${((hit / n) * 100).toFixed(1)}% over ${n}`);
      }
      assert(seen.size > 1200, `only ${seen.size} different pairs`);
    },
  },
  {
    name: 'Size Off: the places of a pair left unanswered do not come back in that chain',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const pool = biggerPool(registry.scope, registry.units);
        const barred = new Set([pool[0].id, pool[1].id, pool[2].id, pool[3].id]);
        let pair = freshPair(pool, 99, 6, new Set(), { barred });
        let carry: Carry = null;
        const used = new Set<string>();
        for (let chain = 6; chain < 60; chain += 1) {
          assert(!barred.has(pair.a.id) && !barred.has(pair.b.id), `${registry.scope}: a barred place came back at ${chain}`);
          used.add(pair.a.id).add(pair.b.id);
          ({ pair, carry } = nextInChain(pool, 3 + chain * 7919, pair, carry, chain + 1, used, { barred }));
        }
      }
      // With every place barred but two that can't make a pair, the chain still goes on.
      const pool = biggerPool('china', realChina.units);
      const pair = freshPair(pool, 1, 3, new Set(), { barred: new Set(pool.slice(1).map((unit) => unit.id)) });
      assert(pair.a.id !== pair.b.id, 'a pair all the same');
    },
  },
  {
    name: 'Size Off chain row: the latest links of a long chain, the newest always among them',
    run: () => {
      assertEqual(JSON.stringify(chainWindow(5, 9)), '{"first":1,"last":9}', 'short: all of it, as far as the best');
      assertEqual(JSON.stringify(chainWindow(0, 0)), '{"first":1,"last":1}', 'nothing yet: one link to make');
      for (const [chain, best] of [[27, 31], [14, 12], [40, 12], [100, 250], [3, 60]]) {
        const { first, last } = chainWindow(chain, best);
        assert(last - first + 1 <= 11 && first >= 1 && last <= Math.max(chain, best), `${chain},${best}: ${first} to ${last}`);
        assert(chain >= first - 1 && chain <= last, `${chain},${best}: the newest link is drawn`);
      }
    },
  },
];
