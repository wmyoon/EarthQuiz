// Each game's difficulties, side by side (src/engine/difficulty.ts), and the one each game is at on each map
// (src/store/difficulty.ts): WM's design of 28 Dec 2026. Run by scripts/run-tests.ts. (The windows' words are in
// pages.test.ts, on the public How to play page, which is drawn from them.)
import { DIFFICULTY, DIFFICULTY_GAMES, difficultiesOf, difficultyName } from '../../src/engine/difficulty.ts';
import { flightBestKey, flightBestKeyBefore } from '../../src/engine/flight.ts';
import { REGION_IDS } from '../../src/engine/pinpoint.ts';
import { historyNote } from '../../src/engine/results.ts';
import { marksBestKey } from '../../src/engine/scoring.ts';
import { characterLevel, choiceLevel, difficultyOf, flightLevel, outlineLevel, pinpointRegion, pinpointTier, pinpointTierIn, setDifficulty, setPinpointRegion } from '../../src/store/difficulty.ts';
import { loadHistory, loadSettings, recordBest, type HistoryEntry, saveSettings } from '../../src/store/progress.ts';
import { hasSavedRun, savedRunLevel, writeSavedChoice, writeSavedRun } from '../../src/store/savedRuns.ts';
import { newRunId, publishRun } from '../../src/store/sharedRun.ts';
import { TestCase, assert, assertEqual, memoryStorage } from './harness.ts';

const MAPS = ['world', 'china'] as const;
/** The regions on each map's Passport: every one but the whole map. */
const REGION_ROWS = { world: REGION_IDS.world.slice(1), china: REGION_IDS.china.slice(1) };
const names = (game: (typeof DIFFICULTY_GAMES)[number], scope: (typeof MAPS)[number]): string => difficultiesOf(game, scope).map((option) => option.name).join();
const lines = (game: (typeof DIFFICULTY_GAMES)[number], scope: (typeof MAPS)[number]): string => difficultiesOf(game, scope).map((option) => option.line ?? '(none)').join(' | ');

/** This tab's storage, for the rounds left under way; put back afterwards. */
const withTab = (run: () => void): void => {
  const data = new Map<string, string>();
  const inTab = globalThis as unknown as { sessionStorage?: Storage };
  const before = inTab.sessionStorage;
  inTab.sessionStorage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  } as unknown as Storage;
  try {
    run();
  } finally {
    if (before) inTab.sessionStorage = before;
    else delete inTab.sessionStorage;
  }
};

export const difficultyTests: TestCase[] = [
  {
    name: 'Difficulty: every game’s are Easy, Normal and Hard, in that order, and each says what it asks in the words WM approved (28 Dec 2026)',
    run: () => {
      assertEqual(DIFFICULTY, 'Difficulty', 'the one word over every list: a level is the player’s XP level only');
      assertEqual(DIFFICULTY_GAMES.join(), 'pinpoint,choice,flight,characters,silhouette', 'the games that have any');
      // Pinpoint: three on each map.
      assertEqual(names('pinpoint', 'world'), 'Easy,Normal,Hard', 'Pinpoint, World');
      assertEqual(lines('pinpoint', 'world'), '125 countries, each over 3 million people. | All 212 countries and territories. | No borders: the 159 joined to another.', 'what each asks');
      assertEqual(names('pinpoint', 'china'), 'Easy,Normal,Hard', 'Pinpoint, China');
      assertEqual(lines('pinpoint', 'china'), 'In English: Jilin. | In Chinese, in full: 吉林省. | In Chinese, in full (吉林省) or short (吉).', 'how each names a place');
      // Quick Pick: the whole World only. China has its clock and no choice.
      assertEqual(names('choice', 'world'), 'Easy,Normal,Hard', 'Quick Pick, World');
      assertEqual(lines('choice', 'world'), '125 countries. Untimed. | 125 countries. 10 seconds each. | 175 countries. 10 seconds each.', 'WM’s lines');
      assertEqual(difficultiesOf('choice', 'china').length, 0, 'Quick Pick, China: none');
      // Capital Flight: three in the World; China's two are its Easy and Normal, with the lines of their questions.
      assertEqual(names('flight', 'world'), 'Easy,Normal,Hard', 'Capital Flight, World');
      assertEqual(lines('flight', 'world'), 'One capital is furthest by a long way. | (none) | One capital is only just furthest.', 'Normal has no line');
      assertEqual(names('flight', 'china'), 'Easy,Normal', 'Capital Flight, China: no Hard');
      assertEqual(lines('flight', 'china'), '(none) | One capital is only just furthest.', 'only just furthest is Normal there');
      // Characters and Silhouette have two: Normal and Hard.
      assertEqual(names('characters', 'china'), 'Normal,Hard', 'Characters');
      assertEqual(lines('characters', 'china'), 'In full: 吉林省. | One character: 吉.', 'Characters: what each asks');
      assertEqual(difficultiesOf('characters', 'world').length, 0, 'Characters is China’s alone');
      for (const scope of MAPS) {
        assertEqual(names('silhouette', scope), 'Normal,Hard', `Silhouette, ${scope}`);
        assertEqual(lines('silhouette', scope), 'North is at the top. | Rotated by a random amount.', `Silhouette, ${scope}: what each asks`);
      }
      // No game calls one by what it asks any more, and none is Extreme yet.
      for (const game of DIFFICULTY_GAMES) {
        for (const scope of MAPS) {
          for (const { name, code } of difficultiesOf(game, scope)) {
            assert(['Easy', 'Normal', 'Hard'].includes(name), `${game}, ${scope}: "${name}"`);
            assertEqual(difficultyName(game, scope, code), name, `${game}, ${scope}: ${code} by its code`);
          }
        }
      }
      // A code is each game's own: the same one may be called differently from one game, or one map, to the next.
      assertEqual(difficultyName('pinpoint', 'world', 'hard'), 'Normal', 'Pinpoint’s `hard` in the World');
      assertEqual(difficultyName('pinpoint', 'china', 'hard'), 'Hard', 'and in China');
      assertEqual(difficultyName('choice', 'world', 'easy'), 'Normal', 'Quick Pick’s `easy`');
      assertEqual(difficultyName('flight', 'china', 'medium'), 'Easy', 'Capital Flight’s `medium` in China');
      assertEqual(difficultyName('pinpoint', 'world', 'medium'), undefined, 'All but the smallest is not one of Pinpoint’s any more');
      assertEqual(difficultyName('flight', 'china', 'easy'), undefined, 'nor has China Capital Flight’s `easy`');
    },
  },
  {
    name: 'Difficulty: a new player starts at each game’s first, and each map keeps its own (WM, 28 Dec 2026)',
    run: () => {
      memoryStorage();
      const at = (scope: (typeof MAPS)[number]): string => DIFFICULTY_GAMES.filter((game) => difficultiesOf(game, scope).length).map((game) => `${game}:${difficultyOf(game, scope)}`).join();
      assertEqual(at('world'), 'pinpoint:easy,choice:untimed,flight:easy,silhouette:upright', 'World, new: Quick Pick at Easy, with no clock');
      assertEqual(at('china'), 'pinpoint:easy,flight:medium,characters:easy,silhouette:upright', 'China, new');
      // Set on one map, each stays as it was on the other.
      setDifficulty('pinpoint', 'world', 'borderless');
      setDifficulty('flight', 'world', 'hard');
      setDifficulty('silhouette', 'world', 'rotated');
      assertEqual(at('world'), 'pinpoint:borderless,choice:untimed,flight:hard,silhouette:rotated', 'World, set');
      assertEqual(at('china'), 'pinpoint:easy,flight:medium,characters:easy,silhouette:upright', 'China, untouched');
      setDifficulty('pinpoint', 'china', 'medium');
      setDifficulty('flight', 'china', 'hard');
      setDifficulty('silhouette', 'china', 'rotated');
      setDifficulty('silhouette', 'world', 'upright');
      setDifficulty('characters', 'china', 'advanced');
      setDifficulty('choice', 'world', 'medium');
      assertEqual(at('world'), 'pinpoint:borderless,choice:medium,flight:hard,silhouette:upright', 'World, after China was set');
      assertEqual(at('china'), 'pinpoint:medium,flight:hard,characters:advanced,silhouette:rotated', 'China, set');
      assertEqual(JSON.stringify(loadSettings().flightLevel), '{"world":"hard","china":"hard"}', 'both maps’ are kept, neither over the other');
      assertEqual(JSON.stringify(loadSettings().outlineLevels), '{"world":"upright","china":"rotated"}', 'Silhouette’s too');
      // A code the game hasn't got on that map is not kept.
      setDifficulty('flight', 'china', 'easy');
      setDifficulty('pinpoint', 'china', 'borderless');
      setDifficulty('pinpoint', 'world', 'medium');
      setDifficulty('choice', 'china', 'untimed');
      assertEqual(`${flightLevel('china')},${pinpointTier('china')},${pinpointTier('world')}`, 'hard,medium,borderless', 'as they were');
    },
  },
  {
    name: 'Difficulty: someone who played before goes on where they were: Silhouette on both maps, Pinpoint’s retired one at Normal, Quick Pick by its bests',
    run: () => {
      // Silhouette had one for both maps until 28 Dec 2026: a player at Rotated starts at Hard on both, then each is its own.
      memoryStorage();
      saveSettings({ outlineLevel: 'rotated' });
      assertEqual(`${outlineLevel('world')},${outlineLevel('china')}`, 'rotated,rotated', 'Silhouette: Hard on both');
      setDifficulty('silhouette', 'china', 'upright');
      assertEqual(`${outlineLevel('world')},${outlineLevel('china')}`, 'rotated,upright', 'then each its own');
      // Pinpoint's "All but the smallest" left it: its players go on at Normal, and China's `medium` is its Normal still.
      memoryStorage();
      saveSettings({ pinTier: { world: 'medium', china: 'medium' } });
      assertEqual(`${pinpointTier('world')},${pinpointTier('china')}`, 'hard,medium', 'Pinpoint');
      // Quick Pick kept its level only once Play was pressed in its window. With none kept, a best says where they were.
      memoryStorage();
      assertEqual(choiceLevel(), 'untimed', 'never played: Easy');
      recordBest(marksBestKey('nameit:world:all:easy'), 60);
      assertEqual(choiceLevel(), 'easy', 'a best at Well-known: Normal, the same countries against the clock');
      memoryStorage();
      recordBest(marksBestKey('nameit:world:all'), 60);
      assertEqual(choiceLevel(), 'medium', 'a best from before there was a choice: Hard, whose countries it asked');
      memoryStorage();
      recordBest('nameit:world:all', 30_000);
      assertEqual(choiceLevel(), 'medium', 'and one in points, from before the marks');
      saveSettings({ nameLevel: 'untimed' });
      assertEqual(choiceLevel(), 'untimed', 'what was chosen stands over any best');
      assertEqual(characterLevel(), 'easy', 'Characters: Normal');
      // Capital Flight: a best from before there were levels to choose says its middle one; bests made with the globe
      // in view say the game was played, and are not the bests shown now.
      memoryStorage();
      assertEqual(flightLevel('world'), 'easy', 'never played: Easy');
      recordBest(flightBestKeyBefore('world', 'medium'), 70);
      assertEqual(flightLevel('world'), 'medium', 'played before the choice: Normal');
      assertEqual(loadSettings().flightLevel, undefined, 'nothing is kept until it is chosen');
      assert(flightBestKey('world', 'medium') !== flightBestKeyBefore('world', 'medium'), 'bests start afresh with the hidden globe');
    },
  },
  {
    name: 'Difficulty: a round left under way is at the one it was begun at, which its row on Games says; Capital Flight’s row says Resume too',
    run: () => {
      memoryStorage();
      withTab(() => {
        for (const scope of MAPS) assertEqual(savedRunLevel('flight', scope), null, 'nothing under way');
        const flight = { runId: newRunId(), v: 0, scope: 'world', level: 'hard', questions: [{}, {}, {}, {}, {}], picks: ['A', null, null, null, null], index: 1 };
        publishRun(flight);
        writeSavedRun('flight', flight);
        assert(hasSavedRun('flight', 'world'), 'Capital Flight’s round is offered on its row');
        assert(!hasSavedRun('flight', 'china'), 'not on the other map’s');
        assertEqual(savedRunLevel('flight', 'world'), 'hard', 'at the difficulty it was begun at');
        assertEqual(savedRunLevel('flight', 'china'), null, 'the other map has none');
        const outlines = { runId: newRunId(), v: 0, scope: 'china', level: 'rotated', items: [{ done: true }, {}] };
        publishRun(outlines);
        writeSavedRun('silhouette', outlines);
        assertEqual(savedRunLevel('silhouette', 'china'), 'rotated', 'Silhouette');
        const older = { runId: newRunId(), v: 0, scope: 'world', items: [{}, {}] };
        publishRun(older);
        writeSavedRun('silhouette', older);
        assertEqual(savedRunLevel('silhouette', 'world'), 'upright', 'a Silhouette round from before there were two');
        const names = { runId: newRunId(), v: 0, level: 'advanced', items: [{}, {}], index: 0 };
        publishRun(names);
        writeSavedRun('characters', names);
        assertEqual(savedRunLevel('characters', 'china'), 'advanced', 'Characters');
        // Quick Pick: the whole World's rounds have one; a round of one region, and China's, have none.
        const choice = { scope: 'world' as const, region: 'all', level: 'untimed' as const, roundId: 'r', round: [{ unitId: 'FRA', options: [] }, { unitId: 'PER', options: [] }], index: 0, picks: [], times: [] };
        writeSavedChoice(choice);
        assertEqual(savedRunLevel('choice', 'world'), 'untimed', 'Quick Pick, Easy');
        writeSavedChoice({ ...choice, level: undefined });
        assertEqual(savedRunLevel('choice', 'world'), 'medium', 'one from before there was a choice asked what Hard does');
        writeSavedChoice({ ...choice, region: 'europe', level: undefined });
        assertEqual(savedRunLevel('choice', 'world'), null, 'one region: no difficulty');
        assertEqual(savedRunLevel('bigger', 'world'), null, 'Size Off has none');
      });
    },
  },
  {
    name: 'Difficulty: the list of rounds names a Pinpoint round’s as it is called today, whatever name it was recorded under',
    run: () => {
      const row = (scope: 'world' | 'china', more: Partial<HistoryEntry>): string => historyNote({ at: '', scope, mode: 'pinpoint', score: 0, xp: 0, ...more });
      // Since 28 Dec 2026: the code, and the region alone as the note.
      assertEqual(row('world', { level: 'easy' }), 'Easy', 'Easy');
      assertEqual(row('world', { level: 'hard' }), 'Normal', 'the World’s `hard` is Normal');
      assertEqual(row('world', { level: 'borderless', note: 'Africa' }), 'Hard · Africa', 'with its region');
      assertEqual(row('china', { level: 'medium' }), 'Normal', 'China');
      assertEqual(row('china', { level: 'hard', note: 'Northeast' }), 'Hard · Northeast', 'China, one region');
      // 23 to 28 Dec 2026: by what each asked.
      assertEqual(row('world', { note: 'Well-known' }), 'Easy', 'Well-known');
      assertEqual(row('world', { note: 'All' }), 'Normal', 'All');
      assertEqual(row('world', { note: 'Borders hidden · Europe' }), 'Hard · Europe', 'Borders hidden, one region');
      assertEqual(row('world', { note: 'No borders' }), 'Hard', 'its first name');
      assertEqual(row('china', { note: 'English' }), 'Easy', 'China: English');
      assertEqual(row('china', { note: 'Chinese · Northeast' }), 'Normal · Northeast', 'China: Chinese');
      assertEqual(row('china', { note: 'Short names' }), 'Hard', 'China: Short names');
      // All but the smallest is no longer a difficulty: a round played at it keeps that name, under any it had.
      for (const was of ['All but the smallest', 'Most']) assertEqual(row('world', { note: was }), 'All but the smallest', was);
      assertEqual(row('world', { note: 'All but the smallest · Asia' }), 'All but the smallest · Asia', 'with its region');
      // Before 23 Dec 2026 they were Easy, Normal and Hard already, and the World's Hard was every country: Normal now.
      assertEqual(row('world', { note: 'Easy' }), 'Easy', 'the first Easy');
      assertEqual(row('world', { note: 'Normal' }), 'All but the smallest', 'the first Normal was the middle one');
      assertEqual(row('world', { note: 'Hard · Oceania' }), 'Normal · Oceania', 'the first Hard was every country');
      assertEqual(row('china', { note: 'Hard' }), 'Hard', 'China’s were as they are again');
      assertEqual(row('world', { note: 'toString' }), 'toString', 'a note that is none of them is shown as it came');
      assertEqual(row('world', {}), '', 'and none at all');
    },
  },
  {
    name: 'Difficulty: the store keeps a Pinpoint round’s code in the list of rounds, and Silhouette’s and Quick Pick’s new settings, and drops what isn’t one',
    run: () => {
      memoryStorage();
      const store = {
        version: 3,
        scopes: {},
        settings: { nameLevel: 'untimed', outlineLevels: { world: 'rotated', china: 'sideways' }, outlineLevel: 'upright', flightLevel: { china: 'hard', world: 'extreme' } },
        history: [
          { at: '2026-12-28T10:00:00.000Z', scope: 'world', mode: 'pinpoint', score: 20000, xp: 8, level: 'borderless', note: 'Africa' },
          { at: '2026-12-28T11:00:00.000Z', scope: 'world', mode: 'pinpoint', score: 20000, xp: 8, level: '<b>hard</b>' },
        ],
      };
      localStorage.setItem('geofusion-v3', JSON.stringify(store));
      const settings = loadSettings();
      assertEqual(settings.nameLevel, 'untimed', 'Quick Pick’s Easy');
      assertEqual(JSON.stringify(settings.outlineLevels), '{"world":"rotated"}', 'Silhouette’s, for each map, and only what is one');
      assertEqual(settings.outlineLevel, 'upright', 'the one both maps shared is still read');
      assertEqual(JSON.stringify(settings.flightLevel), '{"china":"hard"}', 'Capital Flight’s');
      assertEqual(loadHistory().map((entry) => entry.level ?? '(none)').join(), 'borderless,(none)', 'a round’s code, and nothing that isn’t a code');
    },
  },
  {
    name: 'Pinpoint’s region is kept as its difficulty is, each map its own; one that hasn’t got a new difficulty gives way to the whole map',
    run: () => {
      memoryStorage();
      assertEqual(`${pinpointRegion('world')},${pinpointRegion('china')}`, 'all,all', 'the whole map, until one is chosen');
      setPinpointRegion('world', 'europe');
      setPinpointRegion('china', 'hk-macau-taiwan');
      assertEqual(`${pinpointRegion('world')},${pinpointRegion('china')}`, 'europe,hk-macau-taiwan', 'each map keeps its own');
      assertEqual(JSON.stringify(loadSettings().pinRegion), '{"world":"europe","china":"hk-macau-taiwan"}', 'in the settings');
      // Not a region of that map, or not a region at all: left unkept.
      for (const [scope, region] of [['world', 'west'], ['china', 'europe'], ['world', 'seven-seas-open-ocean'], ['world', 'Europe'], ['china', '']] as const) setPinpointRegion(scope, region);
      assertEqual(`${pinpointRegion('world')},${pinpointRegion('china')}`, 'europe,hk-macau-taiwan', 'as they were');
      // The whole map again.
      setPinpointRegion('world', 'all');
      assertEqual(pinpointRegion('world'), 'all', 'the whole world');
      // Oceania has no Hard. Kept at Normal, it gives way to the whole world when the difficulty goes to Hard (in the
      // Passport, at another region), and for good: back at Normal it is the whole world still, as the lists said.
      setDifficulty('pinpoint', 'world', 'hard');
      setPinpointRegion('world', 'oceania');
      assertEqual(pinpointRegion('world'), 'oceania', 'Oceania at Normal');
      setDifficulty('pinpoint', 'world', 'easy');
      assertEqual(pinpointRegion('world'), 'oceania', 'and at Easy, which it has');
      setDifficulty('pinpoint', 'world', 'borderless');
      assertEqual(`${pinpointRegion('world')},${loadSettings().pinRegion?.world}`, 'all,all', 'at Hard: the whole world');
      setDifficulty('pinpoint', 'world', 'hard');
      assertEqual(pinpointRegion('world'), 'all', 'and still, back at Normal');
      assertEqual(pinpointRegion('china'), 'hk-macau-taiwan', 'the other map’s is its own');
      // At Hard it can't be chosen: what was kept stays.
      setPinpointRegion('world', 'africa');
      setDifficulty('pinpoint', 'world', 'borderless');
      setPinpointRegion('world', 'oceania');
      assertEqual(pinpointRegion('world'), 'africa', 'not chosen at Hard');
      // Something else in the file, from another version or by hand: read as the whole map, never thrown.
      saveSettings({ pinRegion: { world: 'atlantis' } });
      assertEqual(pinpointRegion('world'), 'all', 'an unknown region');
      saveSettings({ pinRegion: { world: 'oceania' } });
      assertEqual(pinpointRegion('world'), 'all', 'one the difficulty kept hasn’t got');
      saveSettings({ pinRegion: { world: 'atlantis' } });
      saveSettings({ pinRegion: { world: 'A B', china: 7 } } as never);
      assertEqual(JSON.stringify(loadSettings().pinRegion), '{"world":"atlantis","china":"hk-macau-taiwan"}', 'what is not an id is not kept');
    },
  },
  {
    name: 'Pinpoint from the Passport: a region is played at the player’s own difficulty, or the nearest below that it has; its list has its own counts',
    run: () => {
      memoryStorage();
      const names = (scope: (typeof MAPS)[number], region: string): string => difficultiesOf('pinpoint', scope, region).map((option) => `${option.name}: ${option.line}`).join(' | ');
      assertEqual(pinpointTierIn('world', 'europe'), 'easy', 'a new player: Easy');
      for (const [own, europe, oceania] of [['easy', 'easy', 'easy'], ['hard', 'hard', 'hard'], ['borderless', 'borderless', 'hard']] as const) {
        setDifficulty('pinpoint', 'world', own);
        assertEqual(`${pinpointTierIn('world', 'europe')},${pinpointTierIn('world', 'oceania')}`, `${europe},${oceania}`, `a player at ${own}`);
      }
      // (Asked for a region the map hasn't got, it says the player's own: nothing is played there.)
      assertEqual(pinpointTierIn('world', 'atlantis'), 'borderless', 'no such region');
      setDifficulty('pinpoint', 'china', 'hard');
      assertEqual(REGION_ROWS.china.map((region) => pinpointTierIn('china', region)).join(), 'hard,hard,hard,hard,hard,hard', 'China: every region has every difficulty');
      // The list beside Play, and Games' own while a region is kept there: the region's counts, and only what it has.
      assertEqual(names('world', 'europe'), 'Easy: 28 countries, each over 3 million people. | Normal: All 46 countries and territories. | Hard: No borders: the 42 joined to another.', 'Europe');
      assertEqual(names('world', 'south-america'), 'Easy: 10 countries, each over 3 million people. | Normal: All 12 countries. | Hard: No borders: the 12 joined to another.', 'South America has no territory');
      assertEqual(names('world', 'oceania'), 'Easy: 3 countries, each over 3 million people. | Normal: All 19 countries and territories.', 'Oceania has no Hard');
      assertEqual(names('china', 'west'), names('china', 'all'), 'China’s say how a place is named, the same in every region');
      // The whole map's are as they were before a region could be kept.
      assertEqual(names('world', 'all'), 'Easy: 125 countries, each over 3 million people. | Normal: All 212 countries and territories. | Hard: No borders: the 159 joined to another.', 'the whole World');
      assertEqual(difficultiesOf('pinpoint', 'world').map((option) => option.code).join(), 'easy,hard,borderless', 'and with no region named');
    },
  },
];
