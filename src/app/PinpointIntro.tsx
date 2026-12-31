import { useEffect, useRef, useState } from 'react';
import { TERRITORIES } from '../engine/flight';
import { pinpointPool, REGION_OFF, regionName, regionOptions, Tier, TIER_LABEL, tierLine, tiersFor } from '../engine/pinpoint';
import type { GeoScope, GeoUnitRecord } from '../types';
import { LevelChoice } from '../ui/LevelChoice';
import { focusAfterRegions, RegionDialog, RegionRow } from '../ui/RegionChoice';
import type { Route } from './router';

type Props = {
  scope: GeoScope;
  units: GeoUnitRecord[];
  tier: Tier;
  /** One region, or 'all'. Chosen here too, in a list its row opens (WM, 30 Dec 2026). */
  region: string;
  onNavigate: (route: Route) => void;
};

// A change of difficulty or of region opens the new round's own screen, which is drawn afresh with its window. What
// has to outlast that is kept here, outside the screen.
/** A change is under way: the next screen's window stays up, even with "Skip this screen next time" ticked. */
let changing = false;
/** The list of regions was open when its region changed: it is open again over the next screen's window. */
let listing = false;
/** The keyboard opened that list, not a finger or a mouse: where the focus goes with it (ui/RegionChoice). */
let keyed = false;
/** What the player has chosen in the window since it opened, for Play to keep (App.tsx, playFromIntro). */
const chosen = { tier: false, region: false };
export const setupChanging = (): boolean => changing;
export const setupChanged = (): void => {
  changing = false;
};
export const setupChosen = (): { tier: boolean; region: boolean } => ({ ...chosen });
/** The window is opened, or put away: nothing is chosen in it yet, or any more. */
export const setupFresh = (): void => {
  listing = false;
  keyed = false;
  chosen.tier = false;
  chosen.region = false;
};

/**
 * Pinpoint's difficulties, in the window before a round (WM, 13 Dec 2026): which countries, or how China's places are
 * named. Under them its region, on one row that opens a list (WM, 30 Dec 2026). A change of either navigates, so the
 * round drawn behind the window is always the one Play begins.
 */
export const PinpointSetup = ({ scope, units, tier, region, onNavigate }: Props) => {
  const territories = scope === 'world' && pinpointPool(scope, units, 'hard', region).some((unit) => TERRITORIES.has(unit.id));
  const row = useRef<HTMLButtonElement | null>(null);
  // The list, when it was open over the last screen's window: opened a moment after this window, so that it is the one on top.
  const [choosing, setChoosing] = useState<false | 'opened' | 'again'>(false);
  useEffect(() => {
    if (listing) setChoosing('again');
  }, []);
  return (
    <>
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
          chosen.tier = true;
          onNavigate({ name: 'pinpoint', scope, tier: next, region });
        }}
      />
      <RegionRow
        value={regionName(region, scope)}
        buttonRef={row}
        onOpen={(byKeyboard) => {
          listing = true;
          keyed = byKeyboard;
          setChoosing('opened');
        }}
      />
      {choosing ? (
        <RegionDialog
          game="Pinpoint"
          options={regionOptions(scope, units, tier).map((option) => ({ id: option.id, label: regionName(option.id, scope, true), playable: option.playable }))}
          value={region}
          off={REGION_OFF}
          onChosen={choosing === 'again' && keyed}
          onChange={(next) => {
            if (next === region) return;
            changing = true;
            chosen.region = true;
            onNavigate({ name: 'pinpoint', scope, tier, region: next });
          }}
          onClose={() => {
            listing = false;
            setChoosing(false);
            focusAfterRegions(row.current, keyed);
          }}
        />
      ) : null}
    </>
  );
};
