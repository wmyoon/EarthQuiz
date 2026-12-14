// Study after a round (src/engine/study.ts).
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { placeToStudy } from '../../src/engine/study.ts';
import { TestCase, assertEqual } from './harness.ts';

export const studyTests: TestCase[] = [
  {
    name: 'Study after a round opens the place you did worst on (the earliest on a tie), not the first place',
    run: () => {
      const items = [{ id: 'FRA', score: 5000 }, { id: 'BMU', score: 0 }, { id: 'JPN', score: 0 }, { id: 'PER', score: 2400 }];
      assertEqual(placeToStudy(items, (i) => i.id, (i) => i.score), 'BMU', 'lowest score, earliest on a tie');
      assertEqual(placeToStudy([{ id: 'FRA', score: 5000 }, { id: 'DEU', score: 5000 }], (i) => i.id, (i) => i.score), 'FRA', 'all right: the first');
      assertEqual(placeToStudy([] as { id: string }[], (i) => i.id, () => 0), undefined, 'empty round');
    },
  },
];
