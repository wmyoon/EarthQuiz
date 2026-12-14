// Characters (src/engine/characters.ts).
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { buildCharacterRound, characterScore } from '../../src/engine/characters.ts';
import { CHINA_ABBREVIATIONS } from '../../src/data/china-abbreviations.ts';
import { TestCase, assertEqual, assert, realChina } from './harness.ts';

export const charactersTests: TestCase[] = [
  {
    name: 'Characters: ten map questions, by name (Easy) or 简称 (Advanced); 5,000 / 2,500 / 0',
    run: () => {
      const ids = new Set(realChina.units.map((u) => u.id));
      for (const [id, a] of Object.entries(CHINA_ABBREVIATIONS)) {
        assert(ids.has(id), `${id} is a China unit`);
        assert(a.names.length > 0 && a.names.every((n) => [...n.char].length === 1 && n.pinyin), `${id} one character, with pinyin`);
      }
      assertEqual(Object.keys(CHINA_ABBREVIATIONS).length, 34, 'every division');
      const chars = Object.values(CHINA_ABBREVIATIONS).flatMap((a) => a.names.map((n) => n.char));
      assertEqual(new Set(chars).size, chars.length, 'no 简称 belongs to two places');
      const asked = new Set<string>();
      for (let seed = 1; seed <= 400; seed += 1) {
        for (const level of ['easy', 'advanced'] as const) {
          const round = buildCharacterRound(realChina.units, seed, level);
          assertEqual(round.length, 10, 'ten questions');
          assertEqual(new Set(round.map((q) => q.unitId)).size, 10, 'distinct places');
          assert(!round.some((q) => q.unitId === 'CN-MO'), 'no Macau');
          for (const q of round) {
            if (level === 'easy') assert(q.char === undefined, 'Easy never asks a 简称');
            else {
              assert(CHINA_ABBREVIATIONS[q.unitId].names.some((n) => n.char === q.char), 'Advanced asks the place’s own 简称');
              asked.add(q.char!);
            }
          }
        }
      }
      assertEqual(asked.size, chars.length - 1, 'Advanced asks every 简称 but Macau’s, variants included');
      assertEqual(characterScore(1, true), 5000, 'first try');
      assertEqual(characterScore(2, true), 2500, 'second try');
      assertEqual(characterScore(2, false), 0, 'missed');
    },
  },
];
