// The places' names, by their ids: the totals hold ids only (server/api/totals.ts). They come from the files the game
// itself reads, so a place is called here what it is called there.
import china from '../../public/data/china-facts.json';
import world from '../../public/data/world-facts.json';

const NAMES = new Map<string, string>([...world.units, ...china.units].map((unit) => [unit.id, unit.name]));

/** A place this site doesn't know is shown by its id. */
export const placeName = (id: string): string => NAMES.get(id) ?? id;
