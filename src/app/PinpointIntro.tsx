import { PINPOINT_ROUND, regionOptions, Tier, TIER_LABEL, TIER_RULE, TIERS } from '../engine/pinpoint';
import '../screens/results.css';
import { HINT_PENALTY_POINTS } from '../engine/questions';
import { ROUND_MAX, scopeDiagonalKm } from '../engine/scoring';
import type { SavedRound } from '../store/round';
import type { GeoScope, GeoUnitRecord } from '../types';
import { SheetButton } from '../ui/Sheet';
import { SkipStart } from '../ui/StartScreen';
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

/** How Pinpoint is scored: behind "How it works" on its start screen and the ? in its round bar. */
export const PinpointHelp = ({ scope, units }: { scope: GeoScope; units: GeoUnitRecord[] }) => (
  <p>
    {scope === 'world' ? 'Turn the globe' : 'Use the map'} and drop a pin on the named place. Up to{' '}
    {formatScore(ROUND_MAX)} points each: full marks anywhere inside the border, then less the further away the pin
    lands (it halves about every {formatScore((scopeDiagonalKm(units) * Math.LN2) / 10)} km). Untimed. A
    hint costs {formatScore(HINT_PENALTY_POINTS)}.
  </p>
);

/**
 * Pinpoint's intro, laid out like Results (WM, 9 Dec 2026): a display title, then a card each for difficulty,
 * region and this setup's figures, each under a small red label, then Play (or Resume). Changing the setup
 * navigates.
 */
export const PinpointIntro = ({ scope, units, tier, region, best, saved, onResume, onStart, onNavigate }: Props) => {
  const regions = regionOptions(scope, units, tier);
  const chosen = regions.find((option) => option.id === region) ?? regions[0];
  return (
    <div className="pinpoint-intro">
      <header className="pinpoint-intro-head">
        <h2 className="pinpoint-intro-title">Drop a pin on each place</h2>
        <SheetButton label="How it works" title="How Pinpoint is scored" help="pinpoint">
          <PinpointHelp scope={scope} units={units} />
        </SheetButton>
      </header>

      <section className="results-card" aria-labelledby="pinpoint-difficulty">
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
              onClick={() => onNavigate({ name: 'pinpoint', scope, tier: option, region })}
            >
              {TIER_LABEL[option]}
            </button>
          ))}
        </div>
        <p className="setup-help">{TIER_RULE[scope][tier]}</p>
      </section>

      <section className="results-card" aria-labelledby="pinpoint-region">
        <h3 id="pinpoint-region" className="results-label">
          <label htmlFor="pinpoint-region-select">Region</label>
        </h3>
        <select
          id="pinpoint-region-select"
          className="pinpoint-region-select"
          value={region}
          onChange={(event) => onNavigate({ name: 'pinpoint', scope, tier, region: event.target.value })}
        >
          {regions.map((option) => (
            <option key={option.id} value={option.id} disabled={!option.playable}>
              {option.label} ({option.count}
              {option.playable ? '' : ', too few to play'})
            </option>
          ))}
        </select>
        {/* This setup's figures, as tiles like Results' (under the region: they change with it). */}
        <dl className="results-stats" aria-label="This setup">
          <div>
            <dt>Your best</dt>
            <dd>{best !== null ? formatScore(best) : '—'}</dd>
          </div>
          <div>
            <dt>Places</dt>
            <dd>{chosen ? chosen.count : '—'}</dd>
          </div>
          <div>
            <dt>Questions</dt>
            <dd>{Math.min(PINPOINT_ROUND, chosen?.count ?? PINPOINT_ROUND)}</dd>
          </div>
        </dl>
      </section>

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
      <SkipStart game="pinpoint" />
    </div>
  );
};
