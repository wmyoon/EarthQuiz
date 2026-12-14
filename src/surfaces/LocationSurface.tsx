// Picks the surface for a location question: the 3D globe where it helps and the device can run it,
// otherwise the flat map. Either way the round sees the same props and the same scores.
import { Component, lazy, ReactNode, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { MapGame, mapChoice, saveMapChoice } from '../store/progress';
import { chooseSurface, clearGlobeUnfit, markGlobeUnfit } from './capability';
import { Map2D } from './Map2D';
import { FALLBACK_MESSAGE, FallbackReason, SurfaceProps } from './types';
import { untilReloaded } from '../ui/Recovery';

const Globe3D = lazy(() => import('./Globe3D').then(untilReloaded));

/** A WebGL context failure or a failed chunk download must never break the round. */
class GlobeBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  componentDidCatch(): void {
    this.props.onError();
  }
  render(): ReactNode {
    return this.state.failed ? null : this.props.children;
  }
}

/** `game`: whose globe / flat map choice this is (each game keeps its own, WM 9 Dec 2026). */
export const LocationSurface = ({ game, ...props }: SurfaceProps & { game: MapGame }) => {
  const [choice, setChoice] = useState(() => chooseSurface(props.scope, mapChoice(game)));
  const [lastScope, setLastScope] = useState(props.scope);
  if (lastScope !== props.scope) {
    setLastScope(props.scope);
    setChoice(chooseSurface(props.scope, mapChoice(game)));
  }

  // If the globe is swapped out while it has keyboard focus (e.g. the frame-rate check fires
  // mid-question), focus follows to the flat map instead of falling back to <body>.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const refocus = useRef(false);
  const fallBack = useCallback((reason: FallbackReason) => {
    if (reason === 'user') saveMapChoice(game, 'flat');
    markGlobeUnfit(reason);
    refocus.current = Boolean(wrapRef.current?.contains(document.activeElement));
    setChoice({ kind: 'map2d', reason });
  }, [game]);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    wrapRef.current?.querySelector<HTMLElement>('.world-map, [tabindex="0"]')?.focus({ preventScroll: true });
  }, [choice]);

  const useGlobe = (): void => {
    saveMapChoice(game, 'auto');
    clearGlobeUnfit();
    setChoice(chooseSurface(props.scope, 'auto'));
  };

  if (choice.kind === 'globe') {
    return (
      <div className="location-surface" ref={wrapRef}>
        <GlobeBoundary onError={() => fallBack('error')}>
          <Suspense fallback={<div className="globe-surface globe-placeholder"><p className="globe-loading">Loading the globe…</p></div>}>
            <Globe3D {...props} onFallback={fallBack} />
          </Suspense>
        </GlobeBoundary>
      </div>
    );
  }

  // Only offer the globe back when the player chose the flat map themselves (or it was too slow);
  // never re-offer it against a reduced-motion preference or a missing WebGL.
  const canOfferGlobe = props.scope === 'world' && (choice.reason === 'user' || choice.reason === 'slow');
  return (
    <div className="location-surface" ref={wrapRef}>
      <Map2D {...props} />
      {choice.reason && props.scope === 'world' ? (
        <p className="surface-note">
          {FALLBACK_MESSAGE[choice.reason]}{' '}
          {canOfferGlobe ? (
            <button type="button" className="mini-button" onClick={useGlobe}>
              Use the globe
            </button>
          ) : null}
        </p>
      ) : null}
    </div>
  );
};
