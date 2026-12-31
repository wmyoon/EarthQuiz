// Saved progress (src/store/progress.ts): migration, files, streaks, XP once, settings, the parsed-store cache, saving failures, COR-1, PERF-2.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { utcDay } from '../../src/engine/daily.ts';
import { currentDayStreak, exportProgress, extendStreak, legacyStreak, migrateLegacy, parseProgressFile, STORE_VERSION, awardPracticeXp, loadDayStreak, loadStore, pendingYesterdayDaily, recordDaily, saveDailyProgress, saveProgress, applyRoundToProgress, createEmptyProgress, loadCards, recordScoredRound, loadSettings, mapChoice, saveMapChoice, saveSettings, DAILY_DETAIL_DAYS, loadResultsData, loadXp, onSaveFailure, pruneDailies, STORE_KEY, storeParseCount, sanitizeCard, sanitizeSavedDaily, savingIsStopped, resumeSavingForTests, hasNewerStore, inOneWrite, loadBest } from '../../src/store/progress.ts';
import { combinedHistory } from '../../src/engine/results.ts';
import { scoreRound } from '../../src/app/scoreRound.ts';
import { marksBestKey } from '../../src/engine/scoring.ts';
import type { RoundQuestion } from '../../src/engine/picker.ts';
import { TestCase, assertEqual, assert, memoryStorage } from './harness.ts';

// Wave 2 reliability: the parsed-store cache (D4b), the save-failure note (B6) and pruning old Dailies (D4c).
const heavyDailies = (days: number, today: string): Record<string, unknown> => {
  const out: Record<string, unknown> = {};
  const base = Date.parse(`${today}T00:00:00Z`);
  for (let i = 0; i < days; i++) {
    const day = new Date(base - i * 86_400_000).toISOString().slice(0, 10);
    for (const scope of ['world', 'china'] as const) {
      const scores = [5000, 4250, 3000, 1500, 0].map((n) => Math.max(0, n - (i % 7) * 100));
      out[`${scope}:${day}`] = {
        scope, day, number: days - i, dimensions: ['outline', 'capital', 'area', 'population', 'location'], unitIds: ['A', 'B', 'C', 'D', 'E'],
        scores, max: 25000, completedAt: `${day}T08:10:00.000Z`,
        results: scores.map((score) => ({ dimension: 'capital', rawScore: score, finalScore: score, hintUsed: false, isCorrect: score > 0, guessLabel: 'Guess', answerLabel: 'Answer', feedback: 'A sentence of feedback about the answer.', detail: 'A longer explanation of how the score was worked out, kept for the summary.' })),
      };
    }
  }
  return out;
};

export const storeTests: TestCase[] = [
  {
    name: 'An imported file: cards with bad numbers and broken Dailies under way are dropped, good ones kept (audit S-01)',
    run: () => {
      const good = { due: '2026-12-20T00:00:00.000Z', stability: 3.2, difficulty: 5, scheduled_days: 7, reps: 2, lapses: 0, learning_steps: 0, state: 2 };
      assertEqual(sanitizeCard(good)?.stability, 3.2, 'good card');
      assertEqual(sanitizeCard({ ...good, learning_steps: undefined })?.learning_steps, 0, 'older card: missing count is 0');
      for (const bad of [{ ...good, stability: Number.NaN }, { ...good, difficulty: Infinity }, { ...good, state: 7 }, { ...good, due: 'soon' }, null]) {
        assertEqual(sanitizeCard(bad), null, JSON.stringify(bad));
      }
      const result = { dimension: 'capital', rawScore: 5000, finalScore: 5000, hintUsed: false, isCorrect: true, guessLabel: 'Paris', answerLabel: 'Paris', feedback: '' };
      const round = { scope: 'world', questions: [{ dimension: 'capital', unitId: 'FRA' }, { dimension: 'capital', unitId: 'DEU' }], index: 1, results: [result], isRetry: false };
      assert(sanitizeSavedDaily(round) !== null, 'good Daily');
      for (const bad of [{ ...round, index: 1.5 }, { ...round, index: -1 }, { ...round, index: 3 }, { ...round, scope: 'mars' }, { ...round, results: [{ ...result, finalScore: 'lots' }] }, { ...round, questions: [] }]) {
        assertEqual(sanitizeSavedDaily(bad), null, JSON.stringify(bad).slice(0, 60));
      }
    },
  },
  {
    name: 'Store v3 migration: v2 per-scope and v1 legacy records are carried over with scores x50',
    run: () => {
      const v2china = {
        roundsPlayed: 3, totalQuestions: 18, bestRoundScore: 80, streakDays: 2, lastPlayedDay: '2026-11-29',
        dimensions: { capital: { attempts: 3, totalScore: 210, bestScore: 100 } },
        units: { 'china:CN-GD': { rounds: 1, totalScore: 75, bestScore: 75, lastScore: 75, lastPlayedAt: '2026-11-29T10:00:00Z' } },
      };
      const v1 = {
        roundsPlayed: 5, totalQuestions: 25, bestRoundScore: 60,
        dimensions: { outline: { attempts: 5, totalScore: 400, bestScore: 100 }, chineseName: { attempts: 1, totalScore: 100, bestScore: 100 } },
        units: { 'world:FRA': { rounds: 1, totalScore: 90, bestScore: 90, lastScore: 90, lastPlayedAt: '2026-11-01T00:00:00Z' }, 'china:CN-BJ': { rounds: 1, totalScore: 10, bestScore: 10, lastScore: 10, lastPlayedAt: 'x' } },
      };
      const store = migrateLegacy((key) => ({ 'geo-fusion-progress-v2-china': v2china, 'geo-fusion-progress-v1': v1 } as Record<string, unknown>)[key] ?? null);
      assertEqual(store.version, STORE_VERSION, 'version');
      assertEqual(store.scopes.china.bestRoundScore, 4000, 'china best x50');
      assertEqual(store.scopes.china.dimensions.capital.totalScore, 10500, 'china dimension x50');
      assertEqual(store.scopes.china.units['china:CN-GD'].lastScore, 3750, 'china unit x50');
      assertEqual(store.scopes.china.streakDays, 2, 'streak kept');
      assertEqual(store.scopes.world.roundsPlayed, 5, 'v1 becomes world');
      assertEqual(store.scopes.world.units['world:FRA'].lastScore, 4500, 'world unit x50');
      assert(!store.scopes.world.units['china:CN-BJ'], 'v1 china units dropped');
      assertEqual(store.scopes.world.dimensions.chineseName.attempts, 0, 'v1 chineseName dropped');
    },
  },
  {
    name: 'Progress file: export -> import round trip; wrong files are rejected without writing',
    run: () => {
      const store = migrateLegacy(() => null);
      store.scopes.world.roundsPlayed = 7;
      const parsed = parseProgressFile(exportProgress(store));
      assert(parsed.ok && parsed.store.scopes.world.roundsPlayed === 7, 'round trip');
      assert(!parseProgressFile('not json').ok, 'bad json');
      assert(!parseProgressFile('{"app":"other","version":3}').ok, 'other app');
      assert(!parseProgressFile('{"app":"geofusion","version":2,"scopes":{}}').ok, 'old version');
      assert(exportProgress(store).includes('"app": "earthquiz"'), 'exported as EarthQuiz');
      const before = JSON.parse(exportProgress(store));
      const old = parseProgressFile(JSON.stringify({ ...before, app: 'geofusion' }));
      assert(old.ok && old.store.scopes.world.roundsPlayed === 7, 'a file from before the rename still imports');
    },
  },
  {
    name: 'Day streak (UTC): consecutive Dailies extend it, a gap resets it, the same day twice changes nothing; old streaks carry over',
    run: () => {
      let streak = extendStreak(undefined, '2026-12-01');
      assertEqual(streak.days, 1, 'first');
      streak = extendStreak(streak, '2026-12-02');
      assertEqual(streak.days, 2, 'next day');
      assertEqual(extendStreak(streak, '2026-12-02').days, 2, 'same day');
      assertEqual(extendStreak(streak, '2026-12-04').days, 1, 'gap resets');
      assertEqual(extendStreak({ days: 5, lastDay: '2026-12-31' }, '2027-01-01').days, 6, 'across a year');
      assertEqual(currentDayStreak(streak, '2026-12-03'), 2, 'alive the next day');
      assertEqual(currentDayStreak(streak, '2026-12-04'), 0, 'gone after a missed day');
      const store = migrateLegacy(() => null);
      store.scopes.world.streakDays = 4;
      store.scopes.world.lastPlayedDay = '2026-11-29';
      store.scopes.china.streakDays = 9;
      store.scopes.china.lastPlayedDay = '2026-11-20';
      assertEqual(JSON.stringify(legacyStreak(store.scopes, '2026-11-30')), JSON.stringify({ days: 4, lastDay: '2026-11-29', freezes: 0 }), 'unbroken legacy streak kept, broken one ignored');
    },
  },
  {
    name: 'Gate 1 N1: a new player\'s first round gives its XP once (not twice)',
    run: () => {
      memoryStorage();
      const progress = applyRoundToProgress(createEmptyProgress(), ['world:FRA'], [{ dimension: 'capital', rawScore: 900, finalScore: 900, hintUsed: false, isCorrect: false, guessLabel: '', answerLabel: '', feedback: '' }]);
      loadStore(); // first load: migration runs now, before any round is saved
      saveProgress('world', progress);
      const { gained, after } = awardPracticeXp(18);
      assertEqual(gained, 18, 'gained');
      assertEqual(after.into, 18, 'bar shows 18, not 36');
      assertEqual(loadStore().xp, 18, 'stored');
    },
  },
  {
    name: 'Gate 1 N2/N5: a Daily started before 00:00 UTC counts for the streak; past Dailies and first Classic rounds start none',
    run: () => {
      const rec = (day: string) => ({ scope: 'world' as const, day, number: 1, dimensions: [], unitIds: [], scores: [5000], max: 5000, completedAt: '' });
      memoryStorage();
      assertEqual(recordDaily(rec('2026-12-01'), '2026-12-01').streak, 1, 'day 1');
      assertEqual(recordDaily(rec('2026-12-02'), '2026-12-03', '2026-12-02').streak, 2, 'started 12-02, finished after midnight');
      // Store end to end: today's finished first, then yesterday's (started before midnight).
      memoryStorage();
      recordDaily(rec('2026-12-01'), '2026-12-01');
      recordDaily(rec('2026-12-03'), '2026-12-03');
      assertEqual(recordDaily(rec('2026-12-02'), '2026-12-03', '2026-12-02').streak, 3, 'out of order still 3');
      memoryStorage();
      assertEqual(recordDaily(rec('2026-11-29'), '2026-11-30').streak, 0, 'a past Daily played today starts no streak');
      memoryStorage();
      assertEqual(recordDaily(rec('2026-12-02'), '2026-12-03', '2026-12-03').streak, 0, 'yesterday\'s Daily started today does not count');
    },
  },
  {
    name: 'Gate 1 N15/N17: yesterday\'s Daily started before midnight is offered and keeps the streak visible until finished',
    run: () => {
      memoryStorage();
      const rec = (day: string) => ({ scope: 'world' as const, day, number: 1, dimensions: [], unitIds: [], scores: [5000], max: 5000, completedAt: '' });
      recordDaily(rec('2026-12-01'), '2026-12-01');
      const q = [0, 1, 2, 3, 4].map((i) => ({ dimension: 'capital' as const, unitId: `U${i}` }));
      // Started 12-03 before midnight, still unfinished on 12-04; nothing finished on 12-03 (no freeze).
      recordDaily(rec('2026-12-02'), '2026-12-02');
      saveDailyProgress('world', '2026-12-03', { scope: 'world', mode: 'daily', day: '2026-12-03', startedDay: '2026-12-03', questions: q, index: 1, results: [], isRetry: false });
      assert(pendingYesterdayDaily('world', '2026-12-04') !== null, 'offered on 12-04');
      assertEqual(pendingYesterdayDaily('world', '2026-12-05'), null, 'not the day after');
      assertEqual(loadDayStreak('2026-12-04'), 2, 'streak still shown while it can be saved');
      saveDailyProgress('world', '2026-12-03', null);
      assertEqual(loadDayStreak('2026-12-04'), 0, 'with no pending Daily and no freeze, the missed day ends it');
    },
  },
  {
    name: 'Map choice: each game keeps its own globe / flat map choice; one game never changes another (WM, 9 Dec 2026)',
    run: () => {
      memoryStorage();
      for (const game of ['classic', 'daily', 'pinpoint', 'review', 'learn'] as const) assertEqual(mapChoice(game), 'auto', `${game}: globe by default`);
      saveMapChoice('pinpoint', 'flat');
      assertEqual(mapChoice('pinpoint'), 'flat', 'Pinpoint keeps the flat map');
      for (const game of ['classic', 'daily', 'review', 'learn'] as const) assertEqual(mapChoice(game), 'auto', `${game} is untouched`);
      saveMapChoice('learn', 'flat');
      saveMapChoice('pinpoint', 'auto');
      assertEqual(mapChoice('pinpoint'), 'auto', 'Pinpoint back to the globe');
      assertEqual(mapChoice('learn'), 'flat', 'Learn still flat');
      saveSettings({ sound: 'off' });
      assertEqual(mapChoice('learn'), 'flat', 'sound leaves map choices alone');
      // Before 9 Dec 2026 one choice served every game: each game starts from it.
      memoryStorage();
      localStorage.setItem('geofusion-v3', JSON.stringify({ version: 3, savedAt: new Date().toISOString(), scopes: { world: {}, china: {} }, settings: { surface: 'flat' } }));
      assertEqual(mapChoice('classic'), 'flat', 'old choice carried to Classic');
      saveMapChoice('pinpoint', 'auto');
      assertEqual(mapChoice('pinpoint'), 'auto', 'then Pinpoint changes alone');
      assertEqual(mapChoice('classic'), 'flat', 'Classic keeps it');
      assertEqual(loadSettings().surface, undefined, 'the old field is gone once saved');
      // Quick Pick's level (WM, 23 Dec 2026): two of them, and anything else is dropped.
      saveSettings({ nameLevel: 'easy' });
      saveSettings({ nameLevel: 'hard' } as never);
      assertEqual(loadSettings().nameLevel, 'easy', 'Quick Pick’s level is kept');
      // Silhouette's (WM, 24 Dec 2026): the same.
      saveSettings({ outlineLevel: 'rotated' });
      saveSettings({ outlineLevel: 'hard' } as never);
      assertEqual(loadSettings().outlineLevel, 'rotated', 'Silhouette’s level is kept');
      // Pinpoint's, one for each map (No borders: WM, 24 Dec 2026).
      for (const pinTier of [{ world: 'borderless' }, { china: 'hard' }, { world: 'hardest' }]) saveSettings({ pinTier } as never);
      assertEqual(JSON.stringify(loadSettings().pinTier), '{"world":"borderless","china":"hard"}', 'Pinpoint’s levels are kept');
      // Its region, one for each map (WM, 30 Dec 2026): an id is kept, and nothing that hasn't the shape of one.
      for (const pinRegion of [{ world: 'north-america' }, { china: 'west' }, { world: 'North America' }, { china: '' }, { world: 3 }, { mars: 'north' }]) saveSettings({ pinRegion } as never);
      assertEqual(JSON.stringify(loadSettings().pinRegion), '{"world":"north-america","china":"west"}', 'Pinpoint’s regions are kept');
      // The windows before a game, and Learn's (WM, 26 Dec 2026): each switched alone, and no other screen has one.
      saveSettings({ skipStart: { learn: true } });
      saveSettings({ skipStart: { classic: true, daily: true } } as never);
      assertEqual(JSON.stringify(loadSettings().skipStart), '{"classic":true,"learn":true}', 'Learn’s window is switched off with the games’');
      saveSettings({ skipStart: { learn: false } });
      assertEqual(JSON.stringify(loadSettings().skipStart), '{"classic":true,"learn":false}', 'and back on alone');
    },
  },
  {
    name: 'D4b: loadStore parses the stored string once, and callers changing their copy never change the cache',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      const before = storeParseCount.value;
      const a = loadStore();
      const b = loadStore();
      loadXp();
      loadCards();
      assertEqual(storeParseCount.value - before, 1, 'one parse for four reads of the same string');
      a.xp = 123456;
      a.scopes.world = createEmptyProgress();
      a.scopes.world.roundsPlayed = 99;
      assertEqual(loadStore().xp, 18, 'cached xp untouched');
      assertEqual(loadStore().scopes.world.roundsPlayed, 0, 'cached scopes untouched');
      assert(b !== loadStore(), 'each read gets its own copy');
      awardPracticeXp(18);
      assertEqual(loadXp(), 36, 'a save is seen by the next read');
    },
  },
  {
    name: 'D4b: another tab writing the store (a storage event) is seen by the next read',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      assertEqual(loadXp(), 18, 'this tab');
      // Another tab saves: the string changes under us (the storage event carries no data we need).
      const other = JSON.parse(localStorage.getItem(STORE_KEY)!);
      other.xp = 4321;
      localStorage.setItem(STORE_KEY, JSON.stringify(other));
      assertEqual(loadXp(), 4321, 'new string, new data');
      assertEqual(loadStore().xp, 4321, 'and cached from then on');
    },
  },
  {
    name: 'B6: a failing save is reported once, and reads still show what is really stored',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      let calls = 0;
      const stop = onSaveFailure(() => (calls += 1));
      const storage = localStorage as Storage;
      const setItem = storage.setItem;
      storage.setItem = () => {
        throw new Error('QuotaExceededError');
      };
      awardPracticeXp(18);
      awardPracticeXp(18);
      saveSettings({ sound: 'off' });
      storage.setItem = setItem;
      stop();
      assertEqual(calls, 1, 'one note for three failed saves');
      assertEqual(loadXp(), 18, 'unsaved XP is not shown as saved');
      assertEqual(loadSettings().sound, undefined, 'unsaved setting not cached');
    },
  },
  {
    name: 'D4c: Dailies older than 60 days drop their per-question details; Results, streak and XP are unchanged',
    run: () => {
      const today = '2026-12-08';
      memoryStorage();
      awardPracticeXp(18);
      const raw = JSON.parse(localStorage.getItem(STORE_KEY)!);
      raw.dailies = heavyDailies(3 * 365, today);
      raw.streakDays = Object.values(raw.dailies as Record<string, { day: string }>).map((d) => d.day).filter((d, i, all) => all.indexOf(d) === i).sort();
      const heavy = JSON.stringify(raw);
      const historyBefore = JSON.stringify(combinedHistory(raw.history ?? [], raw.dailies));
      // Streak and XP never read the Dailies: the same with no Dailies at all.
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...raw, dailies: {} }));
      const streakBefore = loadDayStreak();
      const xpBefore = loadXp();
      const store = { ...raw, dailies: structuredClone(raw.dailies) } as ReturnType<typeof loadStore>;
      assert(pruneDailies(store, today), 'something pruned');
      assert(!pruneDailies(store, today), 'idempotent');
      const cutoff = new Date(Date.parse(`${today}T00:00:00Z`) - DAILY_DETAIL_DAYS * 86_400_000).toISOString().slice(0, 10);
      for (const d of Object.values(store.dailies!)) {
        assertEqual(Boolean(d.results), d.day >= cutoff, `details kept only for recent days (${d.day})`);
        assertEqual(d.scores.length, 5, 'scores kept');
      }
      assertEqual(JSON.stringify(combinedHistory(store.history ?? [], store.dailies ?? {})), historyBefore, 'Results history identical');
      // At load (by the real date): pruned and saved once, then left alone.
      memoryStorage();
      localStorage.setItem(STORE_KEY, heavy);
      const loaded = loadResultsData();
      const after = localStorage.getItem(STORE_KEY)!;
      assert(after.length < heavy.length / 2, `store shrinks (${heavy.length} -> ${after.length})`);
      assertEqual(JSON.stringify(combinedHistory(loaded.history, loaded.dailies)), historyBefore, 'Results history identical after load');
      assertEqual(loadDayStreak(), streakBefore, 'streak identical');
      assertEqual(loadXp(), xpBefore, 'XP identical');
      loadStore();
      assertEqual(localStorage.getItem(STORE_KEY), after, 'no further writes');
    },
  },
  {
    name: 'COR-1: an unreadable geofusion-v3 record is copied aside before anything replaces it',
    run: () => {
      memoryStorage();
      const broken = '{"version":3,"xp":5000,"scopes":{"world":'; // cut off mid-write
      localStorage.setItem(STORE_KEY, broken);
      loadStore();
      awardPracticeXp(18);
      assertEqual(localStorage.getItem('geofusion-v3-unreadable'), broken, 'the unreadable text is kept');
      assertEqual(loadXp(), 18, 'and the app carries on with a fresh store');
      // A second, different unreadable record never replaces the first copy, and is not written over.
      const second = '{"version":3,"xp":7000';
      localStorage.setItem(STORE_KEY, second);
      loadStore();
      awardPracticeXp(18);
      assertEqual(localStorage.getItem('geofusion-v3-unreadable'), broken, 'first copy kept');
      assertEqual(localStorage.getItem(STORE_KEY), second, 'second record left as it was');
      assert(savingIsStopped(), 'nothing is saved in this page');
      resumeSavingForTests();
    },
  },
  {
    name: 'COR-1: a geofusion-v3 record from a newer version is never written over, and the Reload note is shown',
    run: () => {
      memoryStorage();
      const newer = JSON.stringify({ version: STORE_VERSION + 1, savedAt: '2026-12-14T00:00:00.000Z', xp: 5000, scopes: { world: {}, china: {} }, beta: { key: 'k'.repeat(43) } });
      localStorage.setItem(STORE_KEY, newer);
      let notes = 0;
      const stop = onSaveFailure(() => (notes += 1));
      loadStore();
      awardPracticeXp(18);
      saveSettings({ sound: 'off' });
      stop();
      assertEqual(localStorage.getItem(STORE_KEY), newer, 'the newer record is untouched');
      assert(savingIsStopped(), 'nothing is saved in this page');
      assert(hasNewerStore(), 'the page knows a newer version saved this record');
      assertEqual(notes, 1, 'the note is shown once');
      resumeSavingForTests();
    },
  },
  {
    name: 'PERF-2: a finished Daily is saved in one write: a tab closed after the first write keeps all of it or none',
    run: () => {
      memoryStorage();
      const day = utcDay();
      awardPracticeXp(18); // a store exists
      const storage = localStorage as Storage;
      const setItem = storage.setItem;
      let writes = 0;
      // The tab "closes" after its first write of the store: every later write is lost.
      storage.setItem = (key: string, value: string) => {
        if (key === STORE_KEY && ++writes > 1) return;
        setItem.call(storage, key, value);
      };
      const unit = { id: 'FRA', name: 'France' } as unknown as RoundQuestion['unit'];
      const questions: RoundQuestion[] = [{ dimension: 'capital', unit }];
      const results = [{ dimension: 'capital' as const, rawScore: 5000, finalScore: 5000, hintUsed: false, isCorrect: true, guessLabel: 'Paris', answerLabel: 'Paris', feedback: '' }];
      const before = storeParseCount.value;
      scoreRound({ scope: 'world', mode: 'daily', dailyDay: day, dailyNo: 1, pinTier: 'easy', pinRegion: 'all', bestKey: '' }, questions, results, null, day);
      storage.setItem = setItem;
      assertEqual(writes, 1, 'one write of the store');
      assert(storeParseCount.value - before <= 1, `the store is parsed at most once (${storeParseCount.value - before})`);
      const stored = JSON.parse(localStorage.getItem(STORE_KEY)!);
      assertEqual(stored.scopes.world.roundsPlayed, 1, 'stats saved');
      assert(Boolean(stored.dailies?.[`world:${day}`]), 'and the Daily record with them');
      assertEqual(stored.xp > 18, true, 'and its XP');
    },
  },
  {
    name: 'Bests are in marks, under names of their own: the Daily has one, a first round sets it quietly, and the old bests in points are left alone',
    run: () => {
      memoryStorage();
      awardPracticeXp(18); // a store exists
      const old = JSON.parse(localStorage.getItem(STORE_KEY)!);
      localStorage.setItem(STORE_KEY, JSON.stringify({ ...old, bests: { 'classic:world': 21_400 } }));
      const unit = { id: 'FRA', name: 'France' } as unknown as RoundQuestion['unit'];
      const round = (scores: number[]) => ({
        questions: scores.map(() => ({ dimension: 'capital', unit }) as RoundQuestion),
        results: scores.map((score) => ({ dimension: 'capital' as const, rawScore: score, finalScore: score, hintUsed: false, isCorrect: score >= 4000, guessLabel: '', answerLabel: 'Paris', feedback: '' })),
      });
      assertEqual([marksBestKey('classic:world'), marksBestKey('daily:china')].join(' '), 'marks:classic:world marks:daily:china', 'the names');
      const play = (mode: 'daily' | 'classic', scores: number[], day: string) => {
        const { questions, results } = round(scores);
        return scoreRound({ scope: 'world', mode, dailyDay: day, dailyNo: 1, pinTier: 'easy', pinRegion: 'all', bestKey: marksBestKey(`${mode}:world`) }, questions, results, null, day).pinBest;
      };
      // 10 + 8 + 4 + 2 + 0 marks: the best is what the result shows, not the points behind it.
      assertEqual(JSON.stringify(play('daily', [5000, 4499, 2000, 1499, 499], '2026-12-21')), JSON.stringify({ best: 24, isNew: false }), 'a first Daily sets its best quietly');
      assertEqual(loadBest('marks:daily:world'), 24, 'kept in marks');
      assertEqual(JSON.stringify(play('daily', [5000, 0, 0, 0, 0], '2026-12-22')), JSON.stringify({ best: 24, isNew: false }), 'a lower day leaves it');
      assertEqual(JSON.stringify(play('daily', [5000, 5000, 5000, 0, 0], '2026-12-23')), JSON.stringify({ best: 30, isNew: true }), 'a higher day is a new best');
      assertEqual(JSON.stringify(play('classic', [5000, 5000, 0, 0, 0], '2026-12-23')), JSON.stringify({ best: 20, isNew: false }), 'Free Practice has its own, apart from the Daily’s');
      assertEqual([loadBest('marks:daily:world'), loadBest('marks:classic:world'), loadBest('classic:world')].join(' '), '30 20 21400', 'and the old best in points is untouched');
    },
  },
  {
    name: 'PERF-2: Quick Pick / Silhouette rounds (recordScoredRound) are saved in one write; nothing is written if a step throws',
    run: () => {
      memoryStorage();
      awardPracticeXp(18);
      const storage = localStorage as Storage;
      const setItem = storage.setItem;
      let writes = 0;
      storage.setItem = (key: string, value: string) => {
        if (key === STORE_KEY) writes += 1;
        setItem.call(storage, key, value);
      };
      const unit = { id: 'FRA', name: 'France' } as unknown as RoundQuestion['unit'];
      const result = { dimension: 'capital' as const, rawScore: 5000, finalScore: 5000, hintUsed: false, isCorrect: true, guessLabel: 'Paris', answerLabel: 'Paris', feedback: '' };
      recordScoredRound('world', [{ dimension: 'capital', unit }], [result], undefined, { scope: 'world', mode: 'silhouette', score: 5000, max: 5000 });
      assertEqual(writes, 1, 'one write');
      assertEqual(loadStore().scopes.world.roundsPlayed, 1, 'stats saved');
      const saved = localStorage.getItem(STORE_KEY);
      let threw = false;
      try {
        inOneWrite(() => {
          awardPracticeXp(18);
          throw new Error('a step failed');
        });
      } catch {
        threw = true;
      }
      storage.setItem = setItem;
      assert(threw, 'the error is passed on');
      assertEqual(localStorage.getItem(STORE_KEY), saved, 'nothing written');
    },
  },
];
