import { TERRITORIES } from '../engine/flight';
import { pinpointPool, Tier, TIER_LABEL, tierLine, tiersFor } from '../engine/pinpoint';
import type { GeoScope, GeoUnitRecord } from '../types';
import { LevelChoice } from '../ui/LevelChoice';
import type { Route } from './router';

type Props = {
  scope: GeoScope;
  units: GeoUnitRecord[];
  tier: Tier;
  /** One region (from the Passport or a public page's link), or 'all'. It is not chosen here (WM, 23 Dec 2026). */
  region: string;
  onNavigate: (route: Route) => void;
};

/** A change of difficulty opens the new round's own screen: its window stays up, even with "Skip this screen next time" ticked. */
let changing = false;
export const setupChanging = (): boolean => changing;
export const setupChanged = (): void => {
  changing = false;
};

/**
 * Pinpoint's difficulties, in the window before a round (WM, 13 Dec 2026): which countries, or how China's places are
 * named. A change navigates, so the round drawn behind the window is always the one Play begins.
 */
export const PinpointSetup = ({ scope, units, tier, region, onNavigate }: Props) => {
  const territories = scope === 'world' && pinpointPool(scope, units, 'hard', region).some((unit) => TERRITORIES.has(unit.id));
  return (
    <LevelChoice
      value={tier}
      options={tiersFor(scope, units, region).map((option) => [
        option,
        TIER_LABEL[scope][option],
        tierLine(scope, option, (counted) => pinpointPool(scope, units, counted, region).length, territories),
      ])}
      onChange={(next) => {
        if (next === tier) return;
        changing = true;
        onNavigate({ name: 'pinpoint', scope, tier: next, region });
      }}
    />
  );
};
