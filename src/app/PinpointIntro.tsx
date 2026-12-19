import { regionOptions, Tier, TIER_LABEL, TIER_RULE, TIERS } from '../engine/pinpoint';
import { areaLimit, inMeasure } from '../lib/measure';
import '../screens/results.css';
import type { GeoScope, GeoUnitRecord } from '../types';
import { useMeasure } from '../ui/measure';
import type { Route } from './router';

type Props = {
  scope: GeoScope;
  units: GeoUnitRecord[];
  tier: Tier;
  /** A region id from regionOptions, or 'all'. */
  region: string;
  onNavigate: (route: Route) => void;
};

/** A change of setup opens the new round's own screen: its window stays up, even with "Skip this screen next time" ticked. */
let changing = false;
export const setupChanging = (): boolean => changing;
export const setupChanged = (): void => {
  changing = false;
};

/**
 * Pinpoint's setup, in the window before a round (WM, 13 Dec 2026): how hard, and where. Changing either
 * navigates, so the round drawn behind the window is always the one Play begins.
 */
export const PinpointSetup = ({ scope, units, tier, region, onNavigate }: Props) => {
  const regions = regionOptions(scope, units, tier);
  const measure = useMeasure();
  const change = (next: { tier?: Tier; region?: string }): void => {
    if ((next.tier ?? tier) === tier && (next.region ?? region) === region) return;
    changing = true;
    onNavigate({ name: 'pinpoint', scope, tier, region, ...next });
  };
  return (
    <section className="intro-setup" aria-label="Setup">
      <h3 id="pinpoint-difficulty" className="results-label">
        Difficulty
      </h3>
      <div className="setup-options segmented" role="group" aria-labelledby="pinpoint-difficulty">
        {TIERS.map((option) => (
          <button
            key={option}
            type="button"
            className={option === tier ? 'mode-button active' : 'mode-button'}
            aria-pressed={option === tier}
            onClick={() => change({ tier: option })}
          >
            {TIER_LABEL[option]}
          </button>
        ))}
      </div>
      <p className="setup-help">{inMeasure(TIER_RULE[scope][tier], measure, areaLimit)}</p>
      <h3 className="results-label">
        <label htmlFor="pinpoint-region-select">Region</label>
      </h3>
      <select
        id="pinpoint-region-select"
        className="pinpoint-region-select"
        value={region}
        onChange={(event) => change({ region: event.target.value })}
      >
        {regions.map((option) => (
          <option key={option.id} value={option.id} disabled={!option.playable}>
            {inMeasure(option.label, measure, areaLimit)} ({option.count}
            {option.playable ? '' : ', too few to play'})
          </option>
        ))}
      </select>
    </section>
  );
};
