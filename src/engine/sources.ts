// Where a population or an area comes from, and when it is of: the line under an answer (WM, 2 Jan 2027: the question
// has no date, the answer names its source), and the lines of sources on the public pages.
import type { GeoUnitRecord, QuizDimension } from '../types';

/** China's populations: who counted them, in full for a page and short for an answer. Every one is for the end of 2025. */
const NBS_PEOPLE = { full: 'National Bureau of Statistics (NBS), China Statistical Yearbook 2026', short: 'NBS Yearbook 2026' };
const PEOPLE: Record<string, { full: string; short: string }> = {
  'CN-HK': { full: 'Hong Kong Census and Statistics Department', short: 'Hong Kong C&SD' },
  'CN-MO': { full: 'Macau Statistics and Census Service (DSEC)', short: 'Macau DSEC' },
  'CN-TW': { full: 'Ministry of the Interior, Taiwan', short: 'Ministry of the Interior, Taiwan' },
};
/** China's areas that aren't from the NBS yearbook. A source that gives no date has none here. */
const AREAS: Record<string, string> = {
  'CN-GS': 'State Council boundary survey',
  'CN-JS': 'Jiangsu Statistical Yearbook 2024',
  'CN-HK': 'Hong Kong Government',
  'CN-MO': 'Macau DSEC, 2024',
  'CN-TW': 'Ministry of the Interior, Taiwan',
};

const isChina = (unit: GeoUnitRecord): boolean => unit.id.startsWith('CN-');
/** "2024", or "end of 2025" for a year's last day. */
const when = (refDate: string): string => (refDate.endsWith('-12-31') ? `end of ${refDate.slice(0, 4)}` : refDate.slice(0, 4));

/** "NBS Yearbook 2026, end of 2025", "World Bank, 2024"; null for a question that asks for no figure. */
export const figureSource = (dimension: QuizDimension, unit: GeoUnitRecord): string | null => {
  if (dimension === 'population') return `${isChina(unit) ? (PEOPLE[unit.id] ?? NBS_PEOPLE).short : 'World Bank'}, ${when(unit.population.refDate)}`;
  if (dimension !== 'area') return null;
  if (isChina(unit)) return AREAS[unit.id] ?? 'NBS Yearbook 2024';
  // Kosovo's was put in by hand, and its source isn't in the data files (scripts/manual-overrides.json).
  return `${unit.areaKm2.source?.startsWith('CIA') || unit.id === 'XKX' ? 'CIA World Factbook' : 'World Bank'}, ${when(unit.areaKm2.refDate)}`;
};

/** China's populations on a public page: one place's, or all of them. */
export const chinaPeopleSource = (unit?: GeoUnitRecord): string =>
  unit
    ? `${(PEOPLE[unit.id] ?? NBS_PEOPLE).full}, end of 2025`
    : `${NBS_PEOPLE.full}, rounded to the nearest 10,000; ${Object.values(PEOPLE).map(({ full }) => full).join('; ')}. All are for the end of 2025`;
