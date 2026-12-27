// Facts about a place, for Learn and the public pages. Every line is computed from the data files and names its
// source; nothing is made up. Context land (disputed or non-quizzable territory) is never named.
import { FactsFile, PlaceFacts } from '../data/facts';
import { formatNumber, shortEnglishName } from '../lib/strings';

export type Fact = { text: string; source: string };

/** Familiar yardsticks for size comparisons, largest first. Only places present in the data are used. */
const WORLD_YARDSTICKS = ['RUS', 'USA', 'AUS', 'IND', 'EGY', 'FRA', 'JPN', 'DEU', 'GBR', 'NZL', 'NLD', 'CHE', 'LUX', 'SGP', 'MLT'];
const CHINA_YARDSTICKS = ['CN-XJ', 'CN-SC', 'CN-GD', 'CN-ZJ', 'CN-HI', 'CN-BJ', 'CN-SH', 'CN-HK', 'CN-MO'];

export const listNames = (names: string[]): string =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;

const areaSource = (place: PlaceFacts, scope: FactsFile['scope']): string =>
  place.area.source ??
  (scope === 'world' ? 'World Bank WDI surface area (AG.SRF.TOTL.K2), corrected from the CIA World Factbook where that series is wrong' : 'Registry area figure');

const bordersSource = (scope: FactsFile['scope']): string =>
  scope === 'world'
    ? 'Shared borders in Natural Earth Admin 0 (de facto boundaries)'
    : 'Shared borders in World Bank Official Boundaries, Admin 1';

const populationSource = (place: PlaceFacts, scope: FactsFile['scope']): string =>
  place.population.source ?? (scope === 'world' ? 'World Bank WDI population (SP.POP.TOTL)' : 'Registry population figure');

/** "About the size of the UK", "about 3 times the size of France", "about a quarter the size of Japan". */
export const sizeComparison = (place: PlaceFacts, facts: FactsFile): Fact | null => {
  const byId = new Map(facts.units.map((unit) => [unit.id, unit]));
  const yardsticks = (facts.scope === 'world' ? WORLD_YARDSTICKS : CHINA_YARDSTICKS)
    .map((id) => byId.get(id))
    .filter((unit): unit is PlaceFacts => Boolean(unit) && unit!.id !== place.id);
  if (!yardsticks.length || !(place.area.value > 0)) return null;
  // Closest yardstick on a log scale.
  const best = yardsticks.reduce((a, b) =>
    Math.abs(Math.log(place.area.value / a.area.value)) <= Math.abs(Math.log(place.area.value / b.area.value)) ? a : b,
  );
  const ratio = place.area.value / best.area.value;
  const refName = best.id === 'GBR' ? 'the UK' : best.id === 'USA' ? 'the US' : best.id === 'NLD' ? 'the Netherlands' : shortEnglishName(best.name);
  // Bands (Gate 2, R5-4 and R6-3): "a little" within ~20%, then rounded percentages up to 75% larger or
  // 43% smaller, then "twice" / "half" and multiples. 1.57× is "about 60% larger", not "about twice".
  const pct = (x: number): number => Math.round(x * 10) * 10;
  let phrase: string;
  if (ratio >= 0.9 && ratio <= 1.1) phrase = `about the size of ${refName}`;
  else if (ratio > 1.1 && ratio <= 1.2) phrase = `a little larger than ${refName}`;
  else if (ratio < 0.9 && ratio >= 0.8) phrase = `a little smaller than ${refName}`;
  else if (ratio > 1.2 && ratio < 1.75) phrase = `about ${pct(ratio - 1)}% larger than ${refName}`;
  else if (ratio < 0.8 && ratio > 0.57) phrase = `about ${pct(1 - ratio)}% smaller than ${refName}`;
  else if (ratio >= 1.75) phrase = `about ${ratio < 2.5 ? 'twice' : `${Math.round(ratio)} times`} the size of ${refName}`;
  else {
    const fraction = 1 / ratio;
    phrase =
      fraction < 2.5 ? `about half the size of ${refName}` : fraction < 3.5 ? `about a third the size of ${refName}` : fraction < 4.5 ? `about a quarter the size of ${refName}` : `about 1/${Math.round(fraction)} the size of ${refName}`;
  }
  return { text: `${formatNumber(place.area.value)} km², ${phrase}.`, source: areaSource(place, facts.scope) };
};

export const placeFacts = (place: PlaceFacts, facts: FactsFile, nameOf: (id: string) => string = (id) => id): Fact[] => {
  const out: Fact[] = [];
  const graphSource = bordersSource(facts.scope);
  out.push({ text: `Capital: ${place.capital}.`, source: facts.scope === 'world' ? 'World Bank country list (capital), with display corrections in world-aliases.ts' : 'Registry capital' });

  const land = place.neighbours.filter((n) => n.kind === 'land' && !n.id.startsWith('ctx:'));
  const links = place.neighbours.filter((n) => n.kind !== 'land');
  const unitWord = facts.scope === 'world' ? 'country' : 'province-level division';
  if (place.enclaveOf) {
    out.push({ text: `Entirely surrounded by ${nameOf(place.enclaveOf)}.`, source: graphSource });
  } else if (land.length) {
    const byHand = land.filter((n) => n.source);
    out.push({
      text: `Borders ${listNames(land.map((n) => nameOf(n.id)))}.`,
      source: byHand.length
        ? `${graphSource}; the very short border with ${listNames(byHand.map((n) => nameOf(n.id)))} is added by hand (${byHand[0].source})`
        : graphSource,
    });
  } else if (facts.scope === 'world' && !place.neighbours.some((n) => n.id.startsWith('ctx:'))) {
    // World only: in the China scope this line would only ever describe Hainan and Taiwan, and the
    // neutrality rule is not to add new statements about Taiwan's status.
    const link = links[0];
    out.push({
      text: link
        ? `No land border with another ${unitWord}; the ${link.via} links it to ${nameOf(link.id)}.`
        : `Shares no land border with another ${unitWord}.`,
      source: graphSource,
    });
  }

  if (place.landlocked) {
    const largest = facts.units.filter((u) => u.landlocked).every((u) => u.area.value <= place.area.value);
    out.push({
      text: largest ? 'The largest landlocked country in the world.' : 'Landlocked: no coast on the open sea.',
      source: place.landlockedSource ?? graphSource,
    });
  }

  const sameRegion = facts.units.filter((u) => u.region === place.region);
  if (sameRegion.length >= 5 && sameRegion.every((u) => u.population.value <= place.population.value)) {
    // China's groups are the data's four regions, not the traditional 华东/华南… areas, so say "region".
    const where = facts.scope === 'china' ? `the ${place.region} region` : place.region;
    out.push({ text: `The most populous ${unitWord} in ${where}.`, source: populationSource(place, facts.scope) });
  }

  const size = sizeComparison(place, facts);
  if (size) out.push(size);
  return out;
};
