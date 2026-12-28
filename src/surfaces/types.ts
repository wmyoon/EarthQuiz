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
  /** The answer's own, before a hint's cost: a right answer is one with or without a hint. */
  score: number;
};

/** A capital on Learn's map. `name` marks the chosen place's own: drawn larger, and named. */
export type CapitalDot = { id: string; point: Point; name?: string };

export type SurfaceProps = {
  scope: GeoScope;
  /** Detailed units: for screen-reader naming, the small places' circles and the 2D map, never for drawing hints. */
  units: GeoUnitRecord[];
  contextGeometries?: RegionGeometry[];
  /**
   * Pinpoint's Borders hidden (WM, 24 Dec 2026): until the answer is in, the map is only land and sea. No borders, no
   * grey for land that isn't asked about (it would show where that ends), and no circle round a small place on a larger
   * one's land. All of them are back with the answer, to learn from.
   */
  borderless?: boolean;
  guess: Point | null;
  /**
   * Places the pin, or moves it. A tap or click on a map never answers: Submit sends it (WM, 15 Dec 2026: no
   * single-tap answers; a slip cost the question). The globe's Drop pin does, once the pin has landed, and moving
   * the globe before then calls it off (WM, 16 Dec 2026).
   * `fingerKm`, for a tap or click: how much ground half a fingertip (FINGER_PX) covers there at the map's zoom. Learn
   * reads it to tell a tap meant for a country too small to hit (lib/smallPlaces.ts); a round takes the point as it is.
   */
  onGuess: (point: Point, fingerKm?: number) => void;
  /** Null until the answer is scored. Surfaces must not show anything about the target before then. */
  reveal: SurfaceReveal | null;
  /** The surface's own Submit, and Enter on it, once a pin is placed. */
  onSubmitRequest?: () => void;
  /** In a round: the surface can take a pin (the globe has arrived, or the flat map is drawn). The answer's time runs from then. */
  onReady?: () => void;
  /** True just after a question appears, when a press is the second half of a double tap on Next. */
  ignoreTap?: () => boolean;
  /** In a round: the Skip button beside it. */
  onSkip?: () => void;
  /**
   * In a round: where the surface draws its own buttons (Skip, and Drop pin or Submit): the foot of the question,
   * the one place every question has its button (board A3 of the Daily audit; WM, 23 Dec 2026). They stay the
   * surface's own, since Drop pin is the globe's to carry out. Nothing is drawn there once the answer is in.
   */
  actionsHost?: HTMLElement | null;
  ariaLabel: string;
  /** Screen-reader text describing where the pin is. */
  pinDescription?: string;
  /** Learn: what the flat map's foot says. (The globe's help is in MapOptions.) */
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
  /** Learn: capitals to mark (WM, 21 Dec 2026). The chosen place's last, so it is drawn on top. */
  capitals?: CapitalDot[];
};

export type PinMethod = 'crosshair' | 'tap';

export type FallbackReason = 'no-webgl' | 'low-power' | 'reduced-motion' | 'slow' | 'error' | 'user';

/** Why the flat map is showing, where the player didn't choose it. */
export const FALLBACK_MESSAGE: Record<Exclude<FallbackReason, 'user'>, string> = {
  'no-webgl': 'This browser can’t draw the 3D globe, so you’re on the flat map.',
  'low-power': 'Using the flat map to save battery on this device.',
  'reduced-motion': 'Using the flat map because your device asks for reduced motion.',
  slow: 'The globe was running slowly here, so you’re on the flat map. Map options can bring it back.',
  error: 'The globe couldn’t load, so you’re on the flat map.',
};
