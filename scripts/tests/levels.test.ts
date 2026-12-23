// XP and levels (src/engine/levels.ts): Daily and practice XP, chain records, streak freezes.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { currentDayStreak, extendStreak, migrateLegacy, legacyXp } from '../../src/store/progress.ts';
import { answersXp, answersXpNote, chainRecordXp, chainXp, convertOldXp, coveredDays, dailyXp, dailyXpNote, levelFromXp, levelStep, practiceXp, replayStreak, reviewXp, reviewXpNote, streakMultiplier, xpForScore, xpToReach } from '../../src/engine/levels.ts';
import { TestCase, assertEqual, assert } from './harness.ts';

export const levelsTests: TestCase[] = [
  {
    name: 'XP and levels: Daily XP with a weekly streak multiplier up to ×2, practice by answer, linear level steps',
    run: () => {
      assertEqual(xpForScore(25_000), 250, 'old rule kept for converting past play');
      assertEqual(streakMultiplier(0), 1, 'no streak');
      assertEqual(streakMultiplier(6), 1, 'under a week');
      assertEqual(streakMultiplier(7), 1.25, 'a week');
      assertEqual(streakMultiplier(14), 1.5, 'two weeks');
      assertEqual(streakMultiplier(27), 1.75, 'the day before four weeks');
      assertEqual(streakMultiplier(28), 2, 'four weeks');
      assertEqual(streakMultiplier(365), 2, 'a year: capped at ×2 (WM, 11 Dec 2026)');
      assertEqual(dailyXp(17_500, 365), 2075, 'a 70% Daily after a year');
      assertEqual(dailyXp(15_000, 1), 975, 'typical Daily, day 1');
      assertEqual(dailyXp(25_000, 7), 1531, 'perfect Daily at a week');
      assertEqual(dailyXp(-5, 0), 600, 'never below the completion XP');
      const day = Array.from({ length: 35 }).reduce<{ xps: number[]; earned: number }>((acc) => {
        const r = practiceXp(18, acc.earned);
        return { xps: [...acc.xps, r.xp], earned: r.earnedToday };
      }, { xps: [], earned: 0 });
      assertEqual(day.xps.slice(0, 33).every((xp) => xp === 18), true, 'practice: full rate up to 600 XP (33 rounds of 18)');
      assertEqual(day.xps.slice(33).join(), '9,5', 'practice: past 600 XP a day, a quarter');
      assertEqual(practiceXp(0, 0).xp, 0, 'a round that earned nothing pays nothing');
      // Practice pays by answer (WM, 11 Dec 2026), by its medal since 22 Dec: gold 4, silver 2, bronze 1, none 0.
      assertEqual(answersXp([5000, 4000, 3999, 2500, 2499, 1500, 1499, 500, 0]), 4 + 4 + 2 + 2 + 1 + 1, 'each medal, at its edges');
      assertEqual(answersXp([5000, 5000, 5000, 5000, 5000]), 20, 'five great');
      assertEqual(answersXp([1500, 600, 0, 0, 0]), 1, 'one bronze, a 1 and three misses');
      assertEqual(answersXp([]), 0, 'no answers');
      assertEqual(chainXp(0) + chainXp(1), 4, 'Size Off: 4 a link');
      assertEqual(chainXp(10), 40, 'ten in a row');
      assertEqual(reviewXp(1), reviewXp(50_000), 'Review: flat, whatever the score');
      assertEqual(reviewXp(1), 18, 'Review: 18');
      assertEqual(reviewXp(0), 0, 'Review: nothing for no points');
      assertEqual(levelStep(1), 125, 'first step');
      assertEqual(levelStep(2), 975, '+850');
      for (let l = 2; l < 40; l += 1) assertEqual(levelStep(l) - levelStep(l - 1), 850, `linear at ${l}`);
      assertEqual(xpToReach(20), 147_725, 'level 20');
      assertEqual(levelFromXp(0).level, 1, 'start');
      assertEqual(levelFromXp(124).level, 1, 'just below');
      assertEqual(levelFromXp(125).level, 2, 'level 2');
      assertEqual(JSON.stringify(levelFromXp(125 + 975)), JSON.stringify({ level: 3, into: 0, needed: levelStep(3), progress: 0 }), 'level 3 exactly');
      // Level costs before the ×2 cap: stored XP, kept as it is, never buys a lower level than it did.
      for (let xp = 0; xp <= 3_000_000; xp += 997) {
        let before = 1;
        for (let rest = xp; rest >= 380 + 2580 * (before - 1); before += 1) rest -= 380 + 2580 * (before - 1);
        assert(levelFromXp(xp).level >= before, `no level lost at ${xp} XP`);
      }
      // Old XP keeps its level and progress: 200 + 230 + 132 (half of level 3's 264) was level 3, halfway.
      const converted = levelFromXp(convertOldXp(200 + 230 + 132));
      assertEqual(converted.level, 3, 'same level');
      assert(Math.abs(converted.progress - 0.5) < 0.001, 'same progress');
      assertEqual(convertOldXp(0), 0, 'nothing stays nothing');
      const store = migrateLegacy(() => null);
      store.scopes.world.dimensions.location.totalScore = 12_345;
      store.scopes.china.dimensions.capital.totalScore = 5_000;
      assertEqual(legacyXp(store.scopes), 123 + 50, 'existing play becomes XP');
    },
  },
  {
    name: 'Chain records earn 5 × n² XP per new link; an avid player reaches level 50 in about a year (WM, 9 Dec 2026)',
    run: () => {
      assertEqual(chainRecordXp(null, 0), 0, 'no chain, no record');
      assertEqual(chainRecordXp(null, 1), 5, 'first link');
      assertEqual(chainRecordXp(null, 10), 1925, 'first record of 10');
      assertEqual(chainRecordXp(10, 10), 0, 'equalling the record earns nothing');
      assertEqual(chainRecordXp(12, 9), 0, 'below the record earns nothing');
      assertEqual(chainRecordXp(20, 21), 2205, 'one more link at 21');
      assertEqual(chainRecordXp(30, 31), 4805, 'one more link at 31');
      assertEqual(chainRecordXp(10, 12), 5 * (121 + 144), 'two links');
      // One Daily a day at 70% with an unbroken streak, 30 practice rounds a day, and chain records in
      // both scopes growing to 30 over the year: level 50 within a few weeks of a year.
      let xp = 0;
      let reached = 0;
      let best = 0;
      for (let d = 1; d <= 400 && !reached; d += 1) {
        xp += dailyXp(17_500, d);
        let earned = 0;
        for (let r = 0; r < 30; r += 1) {
          const p = practiceXp(answersXp([4500, 4500, 4500, 3000, 1000]), earned); // a 70% round: 15 XP
          xp += p.xp;
          earned = p.earnedToday;
        }
        const next = Math.floor(Math.min(30, 8 + 6 * Math.log2(d)));
        xp += 2 * chainRecordXp(d === 1 ? null : best, next);
        best = next;
        if (levelFromXp(xp).level >= 50) reached = d;
      }
      assert(reached >= 350 && reached <= 380, `level 50 on day ${reached}`);
    },
  },
  {
    name: 'Streak freezes: one per 7 days (max 2); a missed day is covered automatically; too many missed days reset',
    run: () => {
      const day = (n: number) => new Date(Date.UTC(2026, 11, 1) + n * 86_400_000).toISOString().slice(0, 10);
      let s: ReturnType<typeof extendStreak> | undefined;
      for (let i = 0; i < 7; i += 1) s = extendStreak(s, day(i));
      assertEqual(s!.days, 7, 'a week');
      assertEqual(s!.freezes, 1, 'earned a freeze');
      assertEqual(currentDayStreak(s, day(8)), 7, 'still alive after one missed day (freeze in hand)');
      s = extendStreak(s, day(8)); // missed day(7): the freeze covers it
      assertEqual(s.days, 8, 'continued');
      assertEqual(s.freezes, 0, 'freeze used');
      assertEqual(currentDayStreak(s, day(10)), 0, 'no freeze left: two missed days end it');
      assertEqual(extendStreak(s, day(10)).days, 1, 'and it restarts');
      let long: ReturnType<typeof extendStreak> | undefined;
      for (let i = 0; i < 28; i += 1) long = extendStreak(long, day(i));
      assertEqual(long!.freezes, 2, 'never more than two');
      assertEqual(extendStreak(long, day(30)).days, 29, 'two missed days, two freezes');
      assertEqual(extendStreak(long, day(5)).days, 28, 'an older day never rewrites it');
      // N12 (round 5): finishing out of order gives the same streak and freezes as in order.
      const run = { days: 5, lastDay: day(-1), freezes: 0 };
      assertEqual(JSON.stringify(replayStreak(run, [day(1), day(0)])), JSON.stringify(replayStreak(run, [day(0), day(1)])), 'order-independent');
      assertEqual(replayStreak(run, [day(1), day(0)]).days, 7, 'a 5-day run is kept (7, not 2)');
      const frozen = { days: 10, lastDay: day(-1), freezes: 1 };
      assertEqual(JSON.stringify(replayStreak(frozen, [day(1), day(0)])), JSON.stringify({ days: 12, lastDay: day(1), freezes: 1 }), 'freeze not burned');
      // N12: yesterday's Daily (started before midnight) finished after today's joins the run.
      const todayFirst = extendStreak(undefined, day(1));
      assertEqual(extendStreak(todayFirst, day(0)).days, 2, 'the day before the run joins it');
      assertEqual(extendStreak(todayFirst, day(0)).lastDay, day(1), 'last day unchanged');
    },
  },
  {
    name: 'Streak freezes: the missed days one is covering before the next play; none once the streak has ended',
    run: () => {
      const one = { days: 7, lastDay: '2026-12-19', freezes: 1 };
      assertEqual(coveredDays(one, '2026-12-19').join(), '', 'played today');
      assertEqual(coveredDays(one, '2026-12-20').join(), '', 'nothing missed yet');
      assertEqual(coveredDays(one, '2026-12-21').join(), '2026-12-20', 'yesterday');
      assertEqual(coveredDays(one, '2026-12-22').join(), '', 'too many missed');
      assertEqual(coveredDays({ ...one, freezes: 2 }, '2026-12-22').join(), '2026-12-20,2026-12-21', 'two');
      assertEqual(coveredDays(undefined, '2026-12-22').join(), '', 'no streak');
      const ended = extendStreak(one, '2026-12-22');
      assertEqual(JSON.stringify(ended), JSON.stringify({ days: 1, lastDay: '2026-12-22', freezes: 1 }), 'a streak that ends keeps its freeze');
    },
  },
  {
    name: 'Where a round’s XP came from: the parts add up to the XP paid',
    run: () => {
      assertEqual(dailyXpNote(14_508, 1), '600 for playing the Daily + 363 for your score', 'the mockup');
      assertEqual(dailyXpNote(14_508, 7), '600 for playing + 363 for your score + 240 for your streak', 'a streak');
      assertEqual(dailyXpNote(0, 1), '600 for playing the Daily', 'no score');
      for (let score = 0; score <= 25_000; score += 37) {
        for (const streak of [0, 1, 6, 7, 14, 21, 28, 400]) {
          const sum = [...dailyXpNote(score, streak).matchAll(/([\d,]+) for/g)].reduce((total, m) => total + Number(m[1].replace(/,/g, '')), 0);
          assertEqual(sum, dailyXp(score, streak), `Daily ${score}, streak ${streak}`);
        }
      }
      assertEqual(answersXpNote([5000, 4200, 4000, 2500, 100], 14), '12 for 3 gold answers + 2 for 1 silver', 'Classic');
      assertEqual(answersXpNote([4000, 1600, 1600], 6), '4 for 1 gold answer + 2 for 2 bronze', 'one gold');
      assertEqual(answersXpNote([0, 499, 1499], 0), 'Answers that win a medal earn XP.', 'nothing earned: a 2 has no medal');
      assertEqual(answersXpNote([5000, 5000], 2), '8 for 2 gold answers, less after 600 practice XP in a day', 'past the day’s limit');
      assertEqual(reviewXpNote(9000, 18), '18 for a Review, whatever the score', 'Review');
      assertEqual(reviewXpNote(0, 0), 'A Review that scores earns XP.', 'Review with no points');
    },
  },
];
