// Picks the surface for a location question: the 3D globe where it helps and the device can run it,
// otherwise the flat map. Either way the round sees the same props and the same scores.
import { Component, lazy, ReactNode, Suspense, useCallback, useState } from 'react';
import { loadSettings, saveSettings } from '../store/progress';
import { chooseSurface } from './capability';
import { Map2D } from './Map2D';
import { FALLBACK_MESSAGE, FallbackReason, SurfaceProps } from './types';

const Globe3D = lazy(() => import('./Globe3D'));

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

export const LocationSurface = (props: SurfaceProps) => {
  const [choice, setChoice] = useState(() => chooseSurface(props.scope, loadSettings().surface));
  const [lastScope, setLastScope] = useState(props.scope);
  if (lastScope !== props.scope) {
    setLastScope(props.scope);
    setChoice(chooseSurface(props.scope, loadSettings().surface));
  }

  const fallBack = useCallback((reason: FallbackReason) => {
    if (reason === 'user') saveSettings({ surface: 'flat' });
    setChoice({ kind: 'map2d', reason });
  }, []);

  const useGlobe = (): void => {
    saveSettings({ surface: 'auto' });
    setChoice(chooseSurface(props.scope, 'auto'));
  };

  if (choice.kind === 'globe') {
    return (
      <GlobeBoundary onError={() => fallBack('error')}>
        <Suspense fallback={<div className="globe-surface globe-placeholder"><p className="globe-loading">Loading the globe…</p></div>}>
          <Globe3D {...props} onFallback={fallBack} />
        </Suspense>
      </GlobeBoundary>
    );
  }

  // Only offer the globe back when the player chose the flat map themselves (or it was too slow);
  // never re-offer it against a reduced-motion preference or a missing WebGL.
  const canOfferGlobe = props.scope === 'world' && (choice.reason === 'user' || choice.reason === 'slow');
  return (
    <>
      <Map2D {...props} />
      {choice.reason && props.scope === 'world' ? (
        <p className="surface-note">
          {FALLBACK_MESSAGE[choice.reason]}{' '}
          {canOfferGlobe ? (
            <button type="button" className="text-button" onClick={useGlobe}>
              Use the globe
            </button>
          ) : null}
        </p>
      ) : null}
    </>
  );
};
