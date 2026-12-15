// The surface contract. A surface is where the player picks a place (a 3D globe or a flat map); modes
// and rounds never know which one is showing.
//
// The brief describes it imperatively as `pick(): Promise<LatLng>` and `reveal(guess, target, score)`.
// In React the same contract is declarative:
//   pick   -> the surface reports picks through `onGuess`; the round owns `guess` (so resume, the
//             double-tap guard and Submit work the same everywhere);
//   reveal -> the round sets `reveal` once the answer is scored, and the surface plays its reveal.
import { GeoScope, GeoUnitRecord, Point, RegionGeometry } from '../types';
import { ROUND_MAX } from '../engine/scoring';

/**
 * A right answer (the pin inside the place: full marks) needs no pin or line to the answer on reveal:
 * the place lights up where you tapped (WM, 7 Dec 2026).
 */
export const showGuessOnReveal = (reveal: { score: number } | null, browse = false): boolean => !reveal || browse || reveal.score < ROUND_MAX;

export type SurfaceReveal = {
  target: GeoUnitRecord;
  /** Where the camera flies and the ring bursts: a point inside the target. */
  targetPoint: Point;
  score: number;
};

export type SurfaceProps = {
  scope: GeoScope;
  /** Detailed units: used only for screen-reader naming and the 2D map, never for drawing hints. */
  units: GeoUnitRecord[];
  contextGeometries?: RegionGeometry[];
  guess: Point | null;
  /**
   * `via: 'pointer'` is an answer in one tap: the globe's "Answer in one tap", or a mouse click on it (the round
   * submits it at once, WM 7 Dec 2026; kept as the quick way for players who know the game, 15 Dec 2026). A pin dropped at the crosshair, tapped on the flat map or moved by keys is left
   * for the player to send.
   */
  onGuess: (point: Point, via?: 'pointer' | 'keyboard') => void;
  /** Null until the answer is scored. Surfaces must not show anything about the target before then. */
  reveal: SurfaceReveal | null;
  /** The surface's own Submit, and Enter on it, once a pin is placed. */
  onSubmitRequest?: () => void;
  ariaLabel: string;
  /** Screen-reader text describing where the pin is. */
  pinDescription?: string;
  helpText?: string;
  /**
   * Learn mode: picking stays live while `reveal` highlights the chosen place, no pin is drawn, and
   * taps select directly (no crosshair by default).
   */
  browse?: boolean;
  /**
   * How a pin goes down right now: 'crosshair' (turn the globe under it, then press Drop pin; taps on the
   * globe do nothing) or 'tap'. The page's "place a pin first" message names the right action from it.
   */
  onPinMethod?: (method: PinMethod) => void;
  /** The most height the drawing may take (Phase 4: Learn fits the map to the space between its panels). */
  maxHeight?: number;
};

export type PinMethod = 'crosshair' | 'tap';

export type FallbackReason = 'no-webgl' | 'low-power' | 'reduced-motion' | 'slow' | 'error' | 'user';

export const FALLBACK_MESSAGE: Record<FallbackReason, string> = {
  'no-webgl': 'This browser can’t draw the 3D globe, so you’re on the flat map.',
  'low-power': 'Using the flat map to save battery on this device.',
  'reduced-motion': 'Using the flat map because your device asks for reduced motion.',
  slow: 'The globe was running slowly here, so you’re on the flat map.',
  error: 'The globe couldn’t load, so you’re on the flat map.',
  user: 'Using the flat map.',
};
