import { regionOptions, Tier, TIER_LABEL, TIER_RULE, TIERS } from '../engine/pinpoint';
import { HINT_PENALTY_POINTS } from '../engine/questions';
import { ROUND_MAX, scopeDiagonalKm } from '../engine/scoring';
import type { SavedRound } from '../store/round';
import type { GeoScope, GeoUnitRecord } from '../types';
import { SheetButton } from '../ui/Sheet';
import type { Route } from './router';
import { formatScore } from './roundHelpers';

type Props = {
  scope: GeoScope;
  units: GeoUnitRecord[];
  tier: Tier;
  /** A region id from regionOptions, or 'all'. */
  region: string;
  /** Best score with this difficulty and region. */
  best: number | null;
  /** A round with this setup left unfinished, offered first. */
  saved: SavedRound | null;
  onResume: () => void;
  onStart: () => void;
  onNavigate: (route: Route) => void;
};

/** Pinpoint's intro: difficulty, region, best score, and Play (or Resume). Changing the setup navigates. */
export const PinpointIntro = ({ scope, units, tier, region, best, saved, onResume, onStart, onNavigate }: Props) => (
  <>
    <h2>Drop a pin on each place</h2>
    <SheetButton label="How scoring works" title="How Pinpoint is scored">
      <p>
        {scope === 'world' ? 'Turn the globe' : 'Use the map'} and drop a pin on the named place. Up to{' '}
        {formatScore(ROUND_MAX)} points each: full marks anywhere inside the border, then less the further away the pin
        lands (it halves about every {formatScore((scopeDiagonalKm(units) * Math.LN2) / 10)} km). Untimed. A
        hint costs {formatScore(HINT_PENALTY_POINTS)}.
      </p>
    </SheetButton>
    <fieldset className="setup-group">
      <legend>Difficulty</legend>
      <div className="setup-options">
        {TIERS.map((option) => (
          <button
            key={option}
            type="button"
            className={option === tier ? 'mode-button active' : 'mode-button'}
            aria-pressed={option === tier}
            onClick={() => onNavigate({ name: 'pinpoint', scope, tier: option, region })}
          >
            {TIER_LABEL[option]}
          </button>
        ))}
      </div>
      <p className="setup-help">{TIER_RULE[scope][tier]}</p>
    </fieldset>
    <label className="setup-group">
      <span className="setup-label">Region</span>
      <select value={region} onChange={(event) => onNavigate({ name: 'pinpoint', scope, tier, region: event.target.value })}>
        {regionOptions(scope, units, tier).map((option) => (
          <option key={option.id} value={option.id} disabled={!option.playable}>
            {option.label} ({option.count}
            {option.playable ? '' : ', too few to play'})
          </option>
        ))}
      </select>
    </label>
    {best !== null ? <p className="meta">Your best with this setup: {formatScore(best)}</p> : null}
    <div className="actions-row">
      {saved ? (
        <button type="button" className="button primary" onClick={() => onResume()}>
          Resume (Q{saved.index + 1} of {saved.questions.length})
        </button>
      ) : null}
      <button type="button" className={saved ? 'button secondary' : 'button primary'} onClick={onStart}>
        {saved ? 'Start a new round' : 'Play'}
      </button>
    </div>
  </>
);
