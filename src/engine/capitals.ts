// The cities a capital is picked from (WM, 17 Dec 2026), as countries are for an outline. A place with more than one right
// city has a line for each (WM: accept both). Every other name in the data is a spelling or an old name: it finds the
// city's line and isn't one itself.
import { equalsAlias } from '../lib/strings';
import type { GeoUnitRecord } from '../types';

/** A city's names: the one in the list, then others that find it. */
type Names = readonly [string, ...string[]];

/** Right as well as the capital shown: a second capital, or the one before it moved. The data (data/world-aliases.ts) is
 * what marks them right; here is which of its names are cities of their own. */
const SECOND_CAPITALS: Record<string, readonly Names[]> = {
  BDI: [['Bujumbura']],
  BEN: [['Cotonou']],
  BOL: [['Sucre']],
  GNQ: [['Malabo']],
  ISR: [['Tel Aviv', 'Tel Aviv-Yafo', 'Tel Aviv-Jaffa']],
  LKA: [['Sri Jayawardenepura Kotte', 'Kotte']],
  MYS: [['Putrajaya']],
  NLD: [['The Hague']],
  PLW: [['Koror']],
  SWZ: [['Lobamba']],
  ZAF: [['Cape Town'], ['Bloemfontein']],
};

/** Famous cities that are no capital, by the place they're in. With capitals alone the list would give the mistake away:
 * look for Sydney, find no match, and it can't be Sydney. */
const NOT_CAPITALS: Record<string, readonly Names[]> = {
  ARE: [['Dubai']],
  AUS: [['Melbourne'], ['Sydney']],
  BLZ: [['Belize City']],
  BOL: [['Santa Cruz', 'Santa Cruz de la Sierra']],
  BRA: [['Rio de Janeiro'], ['São Paulo']],
  CAN: [['Montreal'], ['Toronto'], ['Vancouver']],
  CHE: [['Geneva', 'Genève'], ['Zurich']],
  CHN: [['Shanghai']],
  CIV: [['Abidjan']],
  CMR: [['Douala']],
  DEU: [['Frankfurt', 'Frankfurt am Main']],
  ECU: [['Guayaquil']],
  EGY: [['Alexandria']],
  ESP: [['Barcelona']],
  IND: [['Mumbai', 'Bombay']],
  ITA: [['Milan', 'Milano']],
  JPN: [['Osaka']],
  KAZ: [['Almaty', 'Alma-Ata']],
  KEN: [['Mombasa']],
  MAR: [['Casablanca'], ['Marrakesh', 'Marrakech']],
  MMR: [['Yangon', 'Rangoon']],
  NGA: [['Lagos']],
  NZL: [['Auckland']],
  PAK: [['Karachi']],
  RUS: [['Saint Petersburg', 'St Petersburg', 'Leningrad']],
  SAU: [['Jeddah', 'Jiddah']],
  SYR: [['Aleppo']],
  TUR: [['Istanbul', 'Constantinople']],
  TZA: [['Dar es Salaam']],
  USA: [['Los Angeles'], ['New York', 'New York City']],
  VNM: [['Ho Chi Minh City', 'Saigon']],
  ZAF: [['Johannesburg']],
  // China's map: by its Chinese name too, as its capitals are.
  'CN-FJ': [['Xiamen', 'Amoy', '厦门']],
  'CN-GD': [['Shenzhen', '深圳']],
  'CN-GX': [['Guilin', 'Kweilin', '桂林']],
  'CN-HA': [['Luoyang', '洛阳']],
  'CN-HI': [['Sanya', '三亚']],
  'CN-JS': [['Suzhou', '苏州']],
  'CN-LN': [['Dalian', '大连']],
  'CN-NM': [['Baotou', '包头']],
  'CN-SD': [['Qingdao', 'Tsingtao', '青岛']],
  'CN-ZJ': [['Ningbo', '宁波']],
};

export type City = { label: string; keys: string[] };

const cityOf = ([label, ...keys]: Names): City => ({ label, keys });

/** The cities that are right for a place, its capital first. */
export const capitalsOf = (unit: GeoUnitRecord): City[] => {
  const second = (SECOND_CAPITALS[unit.id] ?? []).map(cityOf);
  const theirs = second.flatMap(({ label, keys }) => [label, ...keys]);
  return [{ label: unit.capitalPrimary, keys: unit.capitalAliases.filter((name) => !equalsAlias(name, theirs)) }, ...second];
};

const CHINESE_ONLY = /^\p{Script=Han}+$/u;

/** A capital's own name in Chinese: 长春 for Changchun, never 吉林, its province's. */
export const chineseCapital = (unit: GeoUnitRecord): string | undefined => unit.capitalAliases.find((name) => CHINESE_ONLY.test(name));

/** The famous cities in a place that are not its capital. */
export const otherCitiesOf = (unit: GeoUnitRecord): City[] => (NOT_CAPITALS[unit.id] ?? []).map(cityOf);

/** Every city to pick from on a map, A to Z. */
export const cityList = (units: GeoUnitRecord[]): City[] =>
  units.flatMap((unit) => [...capitalsOf(unit), ...otherCitiesOf(unit)]).sort((a, b) => a.label.localeCompare(b.label));

/** The city of these that goes by a name, as it stands in the list. */
export const cityNamed = (name: string, cities: City[]): string | undefined =>
  cities.find(({ label, keys }) => equalsAlias(name, [label, ...keys]))?.label;
