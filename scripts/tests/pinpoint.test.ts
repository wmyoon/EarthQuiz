// Pinpoint (src/engine/pinpoint.ts): tiers, rounds, regions.
// Run by scripts/run-tests.ts (moved there from run-tests.ts itself, MNT-1).
import { CHINA_ABBREVIATIONS } from '../../src/data/china-abbreviations.ts';
import { TERRITORIES } from '../../src/engine/flight.ts';
import { inRegion, isTier, pinpointPool, playableRegion, regionOptions, regionsOf, buildPinpointRound, chineseAsk, inTier, pinpointBestKey, Tier, TIER_LABEL, tierIn, tierLine, TIERS, tiersFor, pinpointAim, nameItAim, countOf, WORLD_TIER_COUNT, MIN_POOL, REGION_IDS, REGION_OFF, REGION_TIER_COUNT, REGIONS_WITH_TERRITORIES, regionHasTier, regionName, regionTierLine, regionTiers } from '../../src/engine/pinpoint.ts';
import { mulberry32 } from '../../src/lib/random.ts';
import { parseHash, routeHash } from '../../src/app/router.ts';
import { TestCase, assertEqual, assert, factsFile, realWorld, realChina } from './harness.ts';

export const pinpointTests: TestCase[] = [
  {
    name: 'Pinpoint tiers nest (easy ⊂ medium ⊂ hard); micro-states only on Hard; Hong Kong, Macau, Taiwan in their own China group',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const ids = (tier: 'easy' | 'medium' | 'hard') => new Set(pinpointPool(registry.scope, registry.units, tier, 'all').map((u) => u.id));
        const [easy, medium, hard] = [ids('easy'), ids('medium'), ids('hard')];
        assert([...easy].every((id) => medium.has(id)) && [...medium].every((id) => hard.has(id)), `${registry.scope}: tiers nest`);
        assertEqual(hard.size, registry.units.length, `${registry.scope}: hard is everything`);
      }
      assertEqual(pinpointPool('world', realWorld.units, 'easy', 'all').length, 125, 'world easy');
      assertEqual(pinpointPool('world', realWorld.units, 'medium', 'all').length, 175, 'world medium');
      for (const micro of ['MCO', 'SMR', 'NRU', 'TUV', 'LIE']) {
        const unit = realWorld.units.find((u) => u.id === micro)!;
        assert(!inTier(unit, 'world', 'medium') && inTier(unit, 'world', 'hard'), `${micro} only on Hard`);
      }
      const china = regionOptions('china', realChina.units, 'hard');
      const separate = china.find((r) => r.id === 'hk-macau-taiwan');
      assertEqual(separate?.count, 3, 'own group of 3');
      const east = pinpointPool('china', realChina.units, 'hard', 'east').map((u) => u.id);
      assert(!east.some((id) => ['CN-HK', 'CN-MO', 'CN-TW'].includes(id)), 'not in East');
      assertEqual(china.find((r) => r.id === 'northeast')?.playable, true, 'a 3-place region is playable');
    },
  },
  {
    name: 'Pinpoint rounds: five location questions on different places inside the chosen tier and region; small regions give shorter rounds',
    run: () => {
      const round = buildPinpointRound('world', realWorld.units, 'easy', 'africa', 12345, new Set(), {});
      assertEqual(round.length, 5, 'five');
      assert(round.every((q) => q.dimension === 'location'), 'location only');
      assertEqual(new Set(round.map((q) => q.unit.id)).size, 5, 'distinct');
      assert(round.every((q) => q.unit.regionHint === 'Africa' && inTier(q.unit, 'world', 'easy')), 'in tier and region');
      // China: every tier is all 34. English asks in English, Chinese by full Chinese name, Short names by that or a 简称 (WM, 11 Dec 2026).
      for (const tier of ['easy', 'medium', 'hard'] as const) {
        assertEqual(pinpointPool('china', realChina.units, tier, 'all').length, 34, `China ${tier} is all 34`);
        const larger = pinpointPool('china', realChina.units, tier, 'larger');
        assert(larger.length > 5 && larger.length < 34 && larger.every((u) => u.areaKm2.value >= 100_000), 'Larger only: 100,000 km² or more');
        assertEqual(larger.length, realChina.units.filter((u) => u.areaKm2.value >= 100_000).length, 'and all of those');
        assertEqual(regionOptions('china', realChina.units, tier)[1].id, 'larger', 'in the region list');
        const kinds = new Set<string>();
        for (let seed = 1; seed <= 60; seed += 1) {
          for (const q of buildPinpointRound('china', realChina.units, tier, 'all', seed, new Set(), {})) {
            const short = CHINA_ABBREVIATIONS[q.unit.id].names.some((n) => n.char === q.askedAs);
            assert(q.askedAs === undefined || short || q.askedAs === q.unit.nameLocal, 'asked by its own name');
            kinds.add(q.askedAs === undefined ? 'english' : short ? 'short' : 'name');
          }
        }
        assertEqual([...kinds].sort().join(), { easy: 'english', medium: 'name', hard: 'name,short' }[tier], `China ${tier} asks by`);
      }
      const sichuan = realChina.units.find((u) => u.id === 'CN-SC')!;
      const ways = new Set(Array.from({ length: 200 }, (_, i) => chineseAsk(sichuan, 'hard', mulberry32(i))));
      assertEqual([...ways].sort().join(), ['四川省', '川', '蜀'].sort().join(), 'both 简称 and the name');
      assert(buildPinpointRound('world', realWorld.units, 'hard', 'all', 1, new Set(), {}).every((q) => q.askedAs === undefined), 'World Hard unchanged');
      const worldRegions = regionOptions('world', realWorld.units, 'hard');
      assert(!worldRegions.some((r) => r.id === 'larger'), 'Larger only is for China');
      assert(!worldRegions.some((r) => /ocean isl/i.test(r.label)), 'no open-ocean islands in the region list');
      assertEqual(worldRegions[0].count, realWorld.units.length, 'but they stay in the whole world');
      assertEqual(pinpointBestKey('world', 'hard', 'all'), 'pinpoint:world:hard:all', 'World bests kept');
      assertEqual(pinpointBestKey('china', 'easy', 'east'), 'pinpoint:china:hard:east', 'the old Hard is the new Easy');
      assertEqual(pinpointBestKey('china', 'easy', 'larger'), 'pinpoint:china:easy:all', 'the old Easy is Larger only');
      assertEqual(buildPinpointRound('china', realChina.units, 'hard', 'northeast', 1, new Set(), {}).length, 3, 'Northeast has 3');
      assertEqual(buildPinpointRound('world', realWorld.units, 'easy', 'oceania', 1, new Set(), {}).length, 3, 'Oceania Easy has 3');
    },
  },
  {
    name: 'Pinpoint’s difficulties are Easy, Normal and Hard on each map; each one’s line says what it asks, and counts what is really asked (WM, 28 Dec 2026)',
    run: () => {
      const levels = (scope: 'world' | 'china') => TIERS[scope].map((tier) => TIER_LABEL[scope][tier]).join();
      assertEqual(levels('world'), 'Easy,Normal,Hard', 'World');
      assertEqual(levels('china'), 'Easy,Normal,Hard', 'China');
      // The codes are older than the names, and were not changed with them.
      assertEqual(TIERS.world.join(), 'easy,hard,borderless', 'the World’s codes: its Normal is `hard`, its Hard `borderless`');
      assertEqual(TIERS.china.join(), 'easy,medium,hard', 'China’s codes');
      // All but the smallest is no longer one of Pinpoint's: its players go on at Normal, and its name is kept for the rounds played at it.
      assertEqual(tierIn('world', 'medium'), 'hard', 'the World’s `medium` opens Normal');
      assertEqual(tierIn('china', 'medium'), 'medium', 'China’s is its Normal still');
      assertEqual(TIER_LABEL.world.medium, 'All but the smallest', 'a round played at it keeps the name');
      assert(isTier('medium') && isTier('borderless') && !isTier('extreme'), 'an address with any of the four codes is still read');
      // The Games page lists them without the map: its counts are the map's.
      for (const tier of ['easy', 'medium', 'hard', 'borderless'] as const) {
        assertEqual(WORLD_TIER_COUNT[tier], pinpointPool('world', realWorld.units, tier, 'all').length, `the whole World’s count at ${tier}`);
      }
      const says = (tier: Tier, region: string) =>
        tierLine(
          'world',
          tier,
          (option) => pinpointPool('world', realWorld.units, option, region).length,
          pinpointPool('world', realWorld.units, 'hard', region).some((unit) => TERRITORIES.has(unit.id)),
        );
      assertEqual(says('easy', 'all'), '125 countries, each over 3 million people.', 'Easy');
      // 212 is more countries than there are: the line says what else is counted (WM, 26 Dec 2026).
      assertEqual(says('hard', 'all'), 'All 212 countries and territories.', 'Normal');
      assertEqual(says('borderless', 'all'), 'No borders: the 159 joined to another.', 'Hard');
      // One region, from the Passport or a public page's link: its own counts.
      assertEqual(says('easy', 'oceania'), '3 countries, each over 3 million people.', 'Oceania');
      assertEqual(says('hard', 'south-america'), 'All 12 countries.', 'no territory among them');
      assertEqual(says('hard', 'asia'), 'All 47 countries.', 'nor in Asia');
      assertEqual(says('hard', 'europe'), 'All 46 countries and territories.', 'Europe has the Faroe Islands and the Isle of Man');
      assertEqual(says('borderless', 'africa'), 'No borders: the 48 joined to another.', 'Africa, without its islands');
      // What each line claims of its countries holds.
      for (const region of ['all', 'oceania', 'europe']) {
        assert(pinpointPool('world', realWorld.units, 'easy', region).every((u) => u.population.value > 3_000_000), `${region}: over 3 million people`);
        assert(pinpointPool('world', realWorld.units, 'medium', region).every((u) => u.areaKm2.value > 1000), `${region}: over 1,000 km²`);
      }
      assertEqual(TIERS.china.map((tier) => tierLine('china', tier, () => 34)).join(' | '), 'In English: Jilin. | In Chinese, in full: 吉林省. | In Chinese, in full (吉林省) or short (吉).', 'China');
    },
  },
  {
    name: 'Borders hidden asks the countries joined to another by land, a bridge or a tunnel, and no other; a region with too few of them hasn’t got it (WM, 24 Dec 2026)',
    run: () => {
      const asked = pinpointPool('world', realWorld.units, 'borderless', 'all').map((unit) => unit.id);
      const ours = new Set(realWorld.units.map(({ id }) => id));
      const joined = factsFile('world').units.filter(({ neighbours }) => neighbours.some((other) => ours.has(other.id))).map(({ id }) => id);
      assertEqual(asked.sort().join(), joined.sort().join(), 'the same places');
      assertEqual(asked.length, 159, 'as many as WM was told');
      const has = (id: string) => asked.includes(id);
      assert(['GBR', 'HTI', 'PNG', 'SXM', 'MCO'].every(has), 'an island two countries share, and the smallest on a mainland');
      assert(['SGP', 'BHR'].every(has), 'Singapore and Bahrain, over their bridges');
      assert(!['CUB', 'CYP', 'JPN', 'AUS'].some(has), 'not Cuba or Cyprus, which border only bases and a buffer zone, nor any other island country');
      const regions = regionOptions('world', realWorld.units, 'hard').map(({ id }) => id);
      const without = regions.filter((region) => !tiersFor('world', realWorld.units, region).includes('borderless'));
      assertEqual(without.join(), 'oceania', 'only Papua New Guinea is joined to another there');
      assertEqual(tiersFor('world', realWorld.units, 'oceania').join(), 'easy,hard', 'Oceania’s difficulties: Easy and Normal');
      assertEqual(playableRegion('world', realWorld.units, 'borderless', 'oceania'), 'all', 'a link to it there plays the whole world');
    },
  },
  {
    name: 'Borders hidden is the World’s alone: it keeps a best of its own, and China’s links and rounds use a level China has (WM, 24 Dec 2026)',
    run: () => {
      assertEqual(pinpointBestKey('world', 'borderless', 'all'), 'pinpoint:world:borderless:all', 'its own best');
      const link = '#/pinpoint/world/borderless/all';
      assertEqual(routeHash(parseHash(link)), link, 'its link');
      assertEqual((['easy', 'hard', 'borderless'] as const).map((tier) => tierIn('world', tier)).join(), 'easy,hard,borderless', 'the World has them all');
      assertEqual((['easy', 'hard', 'borderless'] as const).map((tier) => tierIn('china', tier)).join(), 'easy,hard,easy', 'China hasn’t: its first instead');
    },
  },
  {
    name: 'What a game is for is its window’s title, and a round of one region says so there, as the region isn’t chosen in the window (WM, 23 and 26 Dec 2026)',
    run: () => {
      const aims = (['all', 'africa', 'north-america'] as const).map((region) => pinpointAim('world', region));
      assertEqual(aims.join('. '), 'Find countries on the globe. Find countries in Africa. Find countries in North America', 'World');
      assertEqual(pinpointAim('china', 'all'), 'Find provinces on the map', 'China');
      // The World is on a globe, unless the device or the player has it on the flat map; a region's title doesn't say.
      assertEqual(pinpointAim('world', 'all', true), 'Find countries on the map', 'the World on its flat map');
      assertEqual(pinpointAim('world', 'africa', true), 'Find countries in Africa', 'a region on the flat map');
      assertEqual(pinpointAim('china', 'northeast'), 'Find places in the Northeast region', 'one of its regions');
      assertEqual(pinpointAim('china', 'hk-macau-taiwan'), 'Find places in Hong Kong, Macau and Taiwan', 'not called provinces');
      assertEqual(pinpointAim('china', 'larger'), 'Find the larger provinces', 'an old link');
      assertEqual(nameItAim('world', 'europe'), 'Name countries in Europe', 'Quick Pick');
      assertEqual(nameItAim('world', 'all'), 'Name countries on the map', 'Quick Pick, the whole World');
      assertEqual(nameItAim('china', 'all'), 'Name provinces on the map', 'Quick Pick, China');
      // The line under it counts the round, in the same words.
      assertEqual(countOf(5, 'world'), 'Five countries', 'a World round');
      assertEqual(countOf(3, 'china', 'hk-macau-taiwan'), 'Three places', 'a small region');
      assertEqual(countOf(1, 'china', 'larger'), 'One province', 'one alone');
    },
  },
  {
    name: 'Gate 2 R4-3: China regions follow the NBS four-region scheme (Anhui is Central)',
    run: () => {
      const central = realChina.units.filter((u) => u.regionHint === 'Central').map((u) => u.id).sort();
      assertEqual(central.join(), ['CN-AH', 'CN-HA', 'CN-HB', 'CN-HN', 'CN-JX', 'CN-SX'].join(), 'Central');
    },
  },
  {
    name: 'World regions: Russia is in both Europe and Asia; everything else in one',
    run: () => {
      const rus = realWorld.units.find((u) => u.id === 'RUS')!;
      assertEqual(regionsOf(rus, 'world').join(), 'europe,asia', 'Russia');
      assert(inRegion(rus, 'world', 'asia') && inRegion(rus, 'world', 'europe'), 'in both');
      assert(pinpointPool('world', realWorld.units, 'easy', 'asia').some((u) => u.id === 'RUS'), 'Pinpoint Asia includes Russia');
      assert(pinpointPool('world', realWorld.units, 'easy', 'europe').some((u) => u.id === 'RUS'), 'Pinpoint Europe still includes Russia');
      const options = regionOptions('world', realWorld.units, 'hard');
      const total = options.find((o) => o.id === 'all')!.count;
      const sum = options.filter((o) => o.id !== 'all').reduce((s, o) => s + o.count, 0);
      const ocean = realWorld.units.filter((u) => regionsOf(u, 'world').includes('seven-seas-open-ocean')).length; // not a choice
      assertEqual(sum + ocean, total + 1, 'region counts add up to the whole world plus Russia counted twice');
      const others = realWorld.units.filter((u) => u.id !== 'RUS' && regionsOf(u, 'world').length !== 1);
      assertEqual(others.length, 0, 'no other place is in two regions');
      const chn = realChina.units[0];
      assertEqual(regionsOf(chn, 'china').length, 1, 'China divisions: one group each');
    },
  },
  {
    name: 'Pinpoint’s regions, as Games and the Passport list them without the map: the ids, the counts and the territories are the map’s own',
    run: () => {
      for (const registry of [realWorld, realChina]) {
        const scope = registry.scope;
        // The list is the one a round's window makes from the map, at the difficulty that asks every place.
        const fullest = scope === 'world' ? 'hard' : 'easy';
        assertEqual(REGION_IDS[scope].join(), regionOptions(scope, registry.units, fullest).map((option) => option.id).join(), `${scope}: the regions, in the list’s order`);
        for (const region of REGION_IDS[scope]) {
          // What can be played where, and each difficulty's line, are what the window works out from the map.
          assertEqual(regionTiers(scope, region).join(), tiersFor(scope, registry.units, region).join(), `${scope}, ${region}: its difficulties`);
          const territories = scope === 'world' && pinpointPool(scope, registry.units, 'hard', region).some((unit) => TERRITORIES.has(unit.id));
          for (const tier of TIERS[scope]) {
            const count = pinpointPool(scope, registry.units, tier, region).length;
            if (scope === 'world') assertEqual(REGION_TIER_COUNT[region]?.[tier], count, `${region} at ${tier}: its count`);
            assertEqual(regionHasTier(scope, region, tier), count >= MIN_POOL, `${scope}, ${region} at ${tier}: whether it makes a round`);
            assertEqual(regionTierLine(scope, region, tier), tierLine(scope, tier, (option) => pinpointPool(scope, registry.units, option, region).length, territories), `${scope}, ${region} at ${tier}: its line`);
          }
          if (scope === 'world') assertEqual(REGIONS_WITH_TERRITORIES.has(region), territories, `${region}: whether it has a territory`);
          // Every row of the list says what the window's own list says.
          assertEqual(regionName(region, scope, true), regionOptions(scope, registry.units, fullest).find((option) => option.id === region)!.label, `${scope}, ${region}: its row`);
        }
      }
      // One region lacks one difficulty, and the list says which it has: the words are true only while that is so.
      const lacking = (['world', 'china'] as const).flatMap((scope) => REGION_IDS[scope].flatMap((region) => TIERS[scope].filter((tier) => !regionHasTier(scope, region, tier)).map((tier) => `${scope}:${region}:${tier}`)));
      assertEqual(lacking.join(), 'world:oceania:borderless', 'only Oceania, at the World’s Hard');
      assertEqual(REGION_OFF, 'Easy and Normal only', 'what its row says there');
      assertEqual(regionTiers('world', 'oceania').map((tier) => TIER_LABEL.world[tier]).join(), 'Easy,Normal', 'and it is so');
      // The names: the whole map has one where a region is chosen; the row at the list's end is the short one.
      assertEqual(`${regionName('all', 'world')} / ${regionName('all', 'china')}`, 'Whole world / All of China', 'the whole map');
      assertEqual(`${regionName('larger', 'china')} / ${regionName('larger', 'china', true)}`, 'Larger only / Larger only, 100,000 km² or more', 'China’s larger divisions, short and in the list');
      assertEqual(`${regionName('north-america', 'world')} / ${regionName('west', 'china')} / ${regionName('hk-macau-taiwan', 'china')}`, 'North America / West region / Hong Kong, Macau and Taiwan', 'a region');
      // Nothing that isn't one of the map's regions, or one of its difficulties, can be played.
      assert(!regionHasTier('world', 'west', 'easy') && !regionHasTier('china', 'europe', 'easy') && !regionHasTier('world', 'seven-seas-open-ocean', 'hard'), 'another map’s region, or one that is not a choice');
      assert(!regionHasTier('china', 'west', 'borderless') && !regionHasTier('world', 'europe', 'medium'), 'a difficulty the map hasn’t got');
      assertEqual(regionTiers('world', 'atlantis').length, 0, 'an unknown region has none');
      // Games' line, while a region is kept: the window's title, as a sentence.
      assertEqual(`${pinpointAim('world', 'europe')}. ${pinpointAim('china', 'west')}. ${pinpointAim('china', 'larger')}. ${pinpointAim('china', 'hk-macau-taiwan')}.`, 'Find countries in Europe. Find places in the West region. Find the larger provinces. Find places in Hong Kong, Macau and Taiwan.', 'the lines');
    },
  },
];
