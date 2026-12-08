import type { GeoScope } from '../types';
import { otherScope, scopeLabel } from './roundHelpers';

type Props = {
  scope: GeoScope;
  /** The data didn't load: offer Try again. */
  failed: boolean;
  /** The other scope's data is here: offer to go back to it. */
  otherLoaded: boolean;
  onRetry: () => void;
  onSwitch: () => void;
};

/** While a scope's map data loads (or after it failed to). */
export const LoadingScreen = ({ scope, failed, otherLoaded, onRetry, onSwitch }: Props) => (
  <main className="app-shell">
    <section className="card center-card" aria-live="polite">
      <p className="eyebrow">Geo Fusion Quiz</p>
      <h1>{failed ? 'Couldn’t load the maps' : `Loading ${scopeLabel(scope)}…`}</h1>
      {failed ? (
        <button type="button" className="button primary" onClick={onRetry}>
          Try again
        </button>
      ) : (
        <div className="loading-bar" role="progressbar" aria-label="Loading map data" />
      )}
      {otherLoaded ? (
        <button type="button" className="button secondary" onClick={onSwitch}>
          Back to {scopeLabel(otherScope(scope))}
        </button>
      ) : null}
    </section>
  </main>
);
