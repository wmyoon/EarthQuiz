// Made-up player names for the beta leaderboard: "Amber Heron 27". Shared by the app (to suggest one)
// and the server (to check that a name of kind 'madeup' really is one). Plain words only.

export const NAME_ADJECTIVES = [
  'Amber', 'Azure', 'Bold', 'Brisk', 'Bright', 'Calm', 'Clever', 'Coral', 'Crimson', 'Daring',
  'Eager', 'Gentle', 'Golden', 'Hardy', 'Indigo', 'Jade', 'Keen', 'Lively', 'Lucky', 'Merry',
  'Misty', 'Nimble', 'Noble', 'Olive', 'Plucky', 'Quick', 'Quiet', 'Rapid', 'Rosy', 'Ruby',
  'Sandy', 'Silver', 'Steady', 'Sunny', 'Swift', 'Tidy', 'Velvet', 'Wandering', 'Witty', 'Zesty',
] as const;

export const NAME_ANIMALS = [
  'Albatross', 'Badger', 'Bison', 'Crane', 'Dingo', 'Dolphin', 'Eagle', 'Falcon', 'Fox', 'Gazelle',
  'Gecko', 'Heron', 'Ibex', 'Jaguar', 'Kestrel', 'Koala', 'Lemur', 'Lynx', 'Marmot', 'Narwhal',
  'Ocelot', 'Orca', 'Otter', 'Owl', 'Panda', 'Pelican', 'Puffin', 'Quokka', 'Raven', 'Robin',
  'Salmon', 'Seal', 'Sparrow', 'Stork', 'Tapir', 'Tiger', 'Toucan', 'Walrus', 'Yak', 'Zebra',
] as const;

const pick = <T>(list: readonly T[], random: () => number): T => list[Math.floor(random() * list.length)];

/** The longest name of the player's own; made-up ones can be longer ("Wandering Albatross 99" is 22). */
export const OWN_NAME_MAX = 20;

/** NFKC, trimmed, inner runs of spaces collapsed: how the server stores a name. */
export const normaliseName = (raw: string): string => raw.normalize('NFKC').trim().replace(/\s+/g, ' ');

/** A fresh made-up name. Pass a seeded random for tests. */
export const madeUpName = (random: () => number = Math.random): string =>
  `${pick(NAME_ADJECTIVES, random)} ${pick(NAME_ANIMALS, random)} ${10 + Math.floor(random() * 90)}`;

/** True when `name` is exactly adjective + animal + a number from 10 to 99, from the lists above. */
export const isMadeUpName = (name: string): boolean => {
  const match = /^([A-Z][a-z]+) ([A-Z][a-z]+) ([1-9][0-9])$/.exec(name);
  return (
    !!match &&
    (NAME_ADJECTIVES as readonly string[]).includes(match[1]) &&
    (NAME_ANIMALS as readonly string[]).includes(match[2])
  );
};
