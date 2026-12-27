// A painted 3D globe (lazy chunk): places filled with given colours, the camera flying to a focus place.
// Passport paints stamped places with it. The player can turn and zoom it; it takes no answers. Places are painted
// on the map, not lifted off it: zoomed in, a lifted one stood beside its own spot.
import { useEffect } from 'react';
import Globe from 'react-globe.gl';
import { wholeGlobeAltitude } from '../surfaces/globeCamera';
import { useShownGlobe } from '../surfaces/useShownGlobe';
import { Point } from '../types';

const PaintedGlobe3D = ({
  fills,
  focus,
  width,
  height,
}: {
  fills: Map<string, string>;
  focus: Point | null;
  /** The window's, which the canvas fills, so a globe that is zoomed in has no edge of its own. */
  width: number;
  height: number;
}) => {
  // It opens as small as it gets: whole, in the middle of its window.
  const whole = wholeGlobeAltitude(width, height);
  const { ref, globe, land, colours, reduced } = useShownGlobe({ width, height, whole });
  useEffect(() => land?.recolour((id, context) => fills.get(id) ?? (context ? colours.context : colours.land)), [land, fills, colours]);
  useEffect(() => {
    if (focus && ref.current) ref.current.pointOfView({ lat: focus.lat, lng: focus.lng, altitude: whole }, reduced ? 0 : 900);
  }, [ref, focus, reduced, whole]);
  return <Globe ref={ref} {...globe} />;
};

export default PaintedGlobe3D;
