// How a 3D globe moves under a finger, and how near its camera goes. Altitudes are in globe radii above the ground.
import type { GlobeMethods } from 'react-globe.gl';
import type { PerspectiveCamera } from 'three';

/** As close as the question globe can be zoomed in. */
export const MIN_ALTITUDE = 0.12;

/**
 * Close in, the ground follows the finger: the library turns the globe about twice as far as the finger goes, which
 * suits spinning the whole world but overshoots when a country fills the view (WM, 16 Dec 2026: movement at full
 * zoom was unreliable). Exact from FOLLOW_BELOW down, the library's own from SPIN_ABOVE up, blended between.
 */
const FOLLOW_BELOW = 0.35;
const SPIN_ABOVE = 1.1;
const SPIN = 0.3; // the library's rotateSpeed per unit of altitude
const followAt = (altitude: number): number => Math.min(1, Math.max(0, (SPIN_ABOVE - altitude) / (SPIN_ABOVE - FOLLOW_BELOW)));

/** Makes a drag on this globe do that. Returns the way to undo it. */
export const followFinger = (globe: GlobeMethods): (() => void) => {
  const controls = globe.controls();
  // How fast a drag turns the globe, after the library has set its own.
  const fov = (globe.camera() as PerspectiveCamera).fov;
  const setSpeed = (): void => {
    const { altitude } = globe.pointOfView();
    const follow = followAt(altitude);
    // At this speed the ground at the centre keeps pace with the finger.
    const exact = Math.tan((fov * Math.PI) / 360) / Math.PI;
    controls.rotateSpeed = altitude * (SPIN + (exact - SPIN) * follow);
    controls.dampingFactor = 0.1 + 0.1 * follow; // and less glide
  };
  controls.addEventListener('change', setSpeed);
  setSpeed();
  // Away from the equator a degree of longitude is a shorter distance, so a sideways drag turns further. A private
  // method of three's: if a version renames it, sideways drags there are just slower.
  const turnable = controls as unknown as { _rotateLeft?: (angle: number) => void };
  const rotateLeft = turnable._rotateLeft;
  if (rotateLeft) {
    turnable._rotateLeft = (angle) => {
      const { lat, altitude } = globe.pointOfView();
      const stretch = 1 / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      rotateLeft.call(controls, angle * (1 + (stretch - 1) * followAt(altitude)));
    };
  }
  return () => {
    controls.removeEventListener('change', setSpeed);
    if (rotateLeft) turnable._rotateLeft = rotateLeft;
  };
};
