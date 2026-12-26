// Picks the surface for a location question: the 3D globe where it helps and the device can run it,
// otherwise the flat map. Either way the round sees the same props and the same scores.
import { Component, lazy, ReactNode, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { noteLoad, noteProblem } from '../beta/noticed';
import { noteMapUsed } from '../beta/records';
import { MapGame, mapChoice, saveMapChoice } from '../store/progress';
import { chooseSurface, clearGlobeUnfit, markGlobeUnfit, usesCoarsePointer } from './capability';
import { Map2D } from './Map2D';
import { MapKind, MapOptions } from './MapOptions';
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

/**
 * `game`: whose globe / flat map choice this is (each game keeps its own, WM 9 Dec 2026). `onMapKind`: told which of the
 * two is on show, and again when that changes, for whoever describes it (Pinpoint's how to play).
 */
export const LocationSurface = ({ game, onMapKind, ...props }: SurfaceProps & { game: MapGame; onMapKind?: (map: MapKind) => void }) => {
  const { scope, reveal, browse = false } = props;
  const [choice, setChoice] = useState(() => chooseSurface(scope, mapChoice(game)));
  const [lastScope, setLastScope] = useState(scope);
  if (lastScope !== scope) {
    setLastScope(scope);
    setChoice(chooseSurface(scope, mapChoice(game)));
  }
  // How a place is chosen on the globe. In a round a touch screen always has the crosshair.
  const [crosshair, setCrosshair] = useState(() => !browse && usesCoarsePointer());

  // If the globe is swapped out while it has keyboard focus (e.g. the frame-rate check fires
  // mid-question), focus follows to the flat map instead of falling back to <body>.
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const refocus = useRef(false);
  const fallBack = useCallback((reason: FallbackReason) => {
    if (reason === 'user') saveMapChoice(game, 'flat');
    else if (reason !== 'reduced-motion') noteProblem(`globe-${reason}`);
    markGlobeUnfit(reason);
    refocus.current = Boolean(wrapRef.current?.querySelector('.globe-surface')?.contains(document.activeElement));
    setChoice({ kind: 'map2d', reason });
  }, [game]);
  useEffect(() => {
    if (!refocus.current) return;
    refocus.current = false;
    wrapRef.current?.querySelector<HTMLElement>('.world-map, [tabindex="0"]')?.focus({ preventScroll: true });
  }, [choice]);

  const onMap = (map: MapKind): void => {
    if (map === 'flat') fallBack('user');
    else if (choice.kind !== 'globe') {
      saveMapChoice(game, 'auto');
      clearGlobeUnfit();
      setChoice(chooseSurface(scope, 'auto'));
    }
  };

  const onGlobe = choice.kind === 'globe';
  useEffect(() => {
    onMapKind?.(onGlobe ? 'globe' : 'flat');
  }, [onGlobe, onMapKind]);
  // Beta: which map a game's places are found on, and how long the globe takes to come (nothing unless joined).
  useEffect(() => {
    if (!browse) noteMapUsed(onGlobe ? 'globe' : 'flat');
  }, [browse, onGlobe]);
  const noGlobe = choice.kind === 'map2d' && scope === 'world' && (choice.reason === 'no-webgl' || choice.reason === 'low-power') ? choice.reason : null;
  useEffect(() => {
    if (noGlobe) noteProblem(`globe-${noGlobe}`);
  }, [noGlobe]);
  const askedAt = useRef(0);
  useEffect(() => {
    askedAt.current = performance.now();
  }, []);
  const { onReady } = props;
  const onGlobeReady = useCallback(() => {
    noteLoad('globe', performance.now() - askedAt.current);
    onReady?.();
  }, [onReady]);

  // Map options only where there is something to choose: never the globe against a reduced-motion preference or a
  // missing WebGL, and China has one map. There, as after a slow globe, the note says why the flat map is showing.
  const hasOptions = scope === 'world' && (onGlobe || choice.reason === 'user' || choice.reason === 'slow');
  const note = scope === 'world' && choice.reason && choice.reason !== 'user' ? FALLBACK_MESSAGE[choice.reason] : undefined;

  return (
    <div className="location-surface" ref={wrapRef}>
      {/* Not once the answer is in: it could cover the pin. Learn's map stays in use while it shows a place. */}
      {hasOptions && (!reveal || browse) ? (
        <MapOptions map={onGlobe ? 'globe' : 'flat'} onMap={onMap} crosshair={crosshair} onCrosshair={setCrosshair} browse={browse} />
      ) : null}
      {onGlobe ? (
        <GlobeBoundary onError={() => fallBack('error')}>
          <Suspense fallback={<div className="globe-surface globe-placeholder"><p className="globe-loading">Loading the globe…</p></div>}>
            <Globe3D {...props} onReady={onGlobeReady} crosshair={crosshair} onFallback={fallBack} />
          </Suspense>
        </GlobeBoundary>
      ) : (
        <>
          <Map2D {...props} hasNote={Boolean(note)} />
          {note ? <p className="surface-note">{note}</p> : null}
          {/* In a round: the room the card has left under the map, measured so the map can take it (fitScreen.ts). */}
          {props.browse ? null : <div className="map-slack" />}
        </>
      )}
    </div>
  );
};
