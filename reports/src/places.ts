// The places' names, by their ids: the totals hold ids only (server/api/totals.ts). They come from the files the game
// itself reads, so a place is called here what it is called there.
import china from '../../public/data/china-facts.json';
import world from '../../public/data/world-facts.json';
import { CHINA_ABBREVIATIONS } from '../../src/data/china-abbreviations';
import { WORLD_ALIASES } from '../../src/data/world-aliases';
import { capitalsOf } from '../../src/engine/capitals';
import type { GeoUnitRecord } from '../../src/types';

/** A figure and when it is of: the world's by `year`, China's by `refDate` ('2020-11-01'). */
type Figure = { value: number; year?: number; refDate?: string };
type Unit = { id: string; name: string; nameLocal?: string; capital: string; population: Figure; area: Figure };
const UNITS = new Map<string, Unit>([...world.units, ...china.units].map((unit: Unit) => [unit.id, unit]));

/** A place this site doesn't know is shown by its id. */
export const placeName = (id: string): string => UNITS.get(id)?.name ?? id;

/**
 * The cities the game marks right as a place's capital, the one it shows first. The file's own capital isn't always
 * that one: the game corrects some as it loads them (Kyiv for Kiev, Gitega for Bujumbura; `worldNames` in
 * src/lib/registry.ts, which is too much of the game to carry here, so its one line is repeated and a test holds the
 * two together), and takes a second capital too (Tel Aviv, Cape Town).
 */
const capitals = (unit: Unit): string[] =>
  // Only these three are read (src/engine/capitals.ts); the other spellings a city is found by aren't cities to show.
  capitalsOf({ id: unit.id, capitalPrimary: WORLD_ALIASES[unit.id]?.capital ?? unit.capital, capitalAliases: [] as string[] } as GeoUnitRecord).map((city) => city.label);

/**
 * What the game holds as the answer to a kind of question about a place, for reading beside a mistake someone reported
 * in it: the capital and any other city that is right, the figure and its year, or the name in Chinese with its short
 * names (Characters asks either, and a report doesn't say which level it was). '' for a question answered on the map
 * (an outline, a location), and for a place or a kind this site doesn't know.
 */
export const placeFact = (id: string, asking: string): string => {
  const unit = UNITS.get(id);
  if (!unit) return '';
  const figure = (f: Figure, of: string): string => {
    const year = f.year ?? f.refDate?.slice(0, 4);
    return `${f.value.toLocaleString('en-GB')}${of}${year ? ` (${year})` : ''}`;
  };
  if (asking === 'capital') {
    const [shown, ...also] = capitals(unit);
    return also.length ? `${shown}; also right: ${also.join(', ')}` : shown;
  }
  if (asking === 'population') return figure(unit.population, ' people');
  if (asking === 'area') return figure(unit.area, ' km²');
  if (asking !== 'chineseName' || !unit.nameLocal) return '';
  const short = CHINA_ABBREVIATIONS[id]?.names.map((name) => name.char) ?? [];
  return short.length ? `${unit.nameLocal}; short name ${short.join(' or ')}` : unit.nameLocal;
};
