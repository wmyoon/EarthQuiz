import { useEffect, useMemo, useState } from 'react';
import { hasShape, shapeOf, useOutlines } from '../app/useOutlines';
import { askedFor } from '../data/outlines';
import { GeoScope, GeoUnitRecord, RegionGeometry } from '../types';
import { fittedScene, geometryToFittedPath, outlineExtent, turnedFit } from '../lib/geo';

type OutlinePreviewProps = {
  /** Undefined while it's on its way: the frame is there, at its full size, and soon says so. */
  geometry?: RegionGeometry;
  label?: string;
  compact?: boolean;
  /** The part of it that is the place, for an island drawn whole: the rest is grey (Cyprus; Sint Maarten and Saint Martin). */
  counted?: RegionGeometry;
  /**
   * Places drawn around the shape as outlines only, in one shared frame (Silhouette's neighbour
   * clues). Never named: no title, label or id on them.
   */
  around?: RegionGeometry[];
  /**
   * The most room it may take, in pixels. The frame is then only as wide and as tall as the shape, so there is no
   * empty space beside Chile or above Indonesia (Learn's card; WM, 16 Dec 2026).
   */
  within?: Size;
  /** With `within`: the shape whose proportions the frame has until the geometry comes. */
  standIn?: RegionGeometry;
  /**
   * Opt-in (Silhouette): the shape keeps its place in the middle of the frame when places are drawn `around` it, and
   * the scene pulls back by scaling, eased, and never so far that the shape is under 45% of its size alone.
   */
  steady?: boolean;
  /** Opt-in (Silhouette): the shape was named, so it is outlined in the "correct" colour. */
  solved?: boolean;
  /**
   * Opt-in (Silhouette, Rotated): the shape, and what is drawn around it, lie turned this many degrees clockwise, as
   * large as the frame then lets them be.
   */
  turn?: number;
  /** With `turn` and `steady`: it is over, and they turn back upright. */
  righted?: boolean;
};
type Size = { width: number; height: number };

const NONE: RegionGeometry[] = [];
const VIEWBOX: Size = { width: 280, height: 220 };
/** Room for the line round a shape that fills its frame. */
const LINE_ROOM = 1;
/** "Loading…" needs about this much width. */
const LOADING_WIDTH = 64;
/** A steady shape's smallest size among its neighbours, as a share of its size alone. */
const STEADY_FLOOR = 0.45;

/** The largest frame within `most` that has the shape's own proportions. */
const frameOf = (geometry: RegionGeometry, most: Size): Size => {
  const { width, height } = outlineExtent(geometry);
  const scale = Math.min((most.width - LINE_ROOM * 2) / width, (most.height - LINE_ROOM * 2) / height);
  return { width: Math.ceil(width * scale) + LINE_ROOM * 2, height: Math.ceil(height * scale) + LINE_ROOM * 2 };
};

export const OutlinePreview = ({ geometry, label = 'Outline shape', compact = false, counted, around = NONE, within, standIn, steady = false, solved = false, turn = 0, righted = false }: OutlinePreviewProps) => {
  const proportions = geometry ?? standIn;
  const frame = useMemo(() => (within ? (proportions ? frameOf(proportions, within) : within) : VIEWBOX), [within, proportions]);
  const padding = within ? LINE_ROOM : 18;
  const lies = righted ? 0 : turn;
  const scene = useMemo((): ReturnType<typeof fittedScene> => {
    if (!geometry) return { target: '', others: [] };
    const others = counted ? [...around, counted] : around;
    return others.length
      ? fittedScene(geometry, others, frame.width, frame.height, padding, undefined, steady ? { floor: STEADY_FLOOR, turn: lies } : undefined)
      : { target: geometryToFittedPath(geometry, frame.width, frame.height, padding), others: [] };
  }, [geometry, counted, around, frame, padding, steady, lies]);
  const fit = useMemo(() => (geometry && lies ? turnedFit(geometry, lies, frame.width, frame.height, padding) : null), [geometry, lies, frame, padding]);
  const moved = steady || turn !== 0;
  return (
    <figure className={`outline-preview${compact ? ' compact' : ''}${steady ? ' steady' : ''}${turn ? ' turned' : ''}${turn && righted ? ' righted' : ''}`}>
      <svg
        // Steady: the shape's first picture is there at once, not eased into from the empty frame.
        key={steady && geometry ? 'drawn' : 'frame'}
        viewBox={`0 0 ${frame.width} ${frame.height}`}
        // Each shape is scaled, and turned, about the frame's middle, where the mystery shape is. CSS does it, and eases
        // the change where it's steady (Reduce Motion doesn't).
        style={{
          ...(within ? { width: frame.width } : null),
          ...(moved ? { ['--zoom' as string]: scene.zoom ?? 1, ['--middle' as string]: `${frame.width / 2}px ${frame.height / 2}px` } : null),
          ...(fit ? { ['--turn' as string]: `${lies}deg`, ['--size' as string]: fit.size, ['--shift' as string]: `${fit.x}px, ${fit.y}px` } : null),
        }}
        role="img"
        aria-label={geometry ? label : 'Loading…'}
      >
        {scene.others.slice(0, around.length).map((d, i) => (
          <path key={i} d={d} className="outline-around" fill="none" stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" />
        ))}
        <path
          d={scene.target}
          className={solved ? 'outline-shape solved' : undefined}
          fill={counted ? 'var(--color-context-land)' : 'currentColor'}
          stroke="currentColor"
          strokeWidth={1.2}
          vectorEffect="non-scaling-stroke"
        />
        {counted ? <path d={scene.others[around.length]} fill="currentColor" stroke="currentColor" strokeWidth={1.2} vectorEffect="non-scaling-stroke" /> : null}
        {'marker' in scene && scene.marker ? (
          <circle className="outline-marker" cx={scene.marker.cx} cy={scene.marker.cy} r={scene.marker.r} fill="none" strokeWidth={2} vectorEffect="non-scaling-stroke" />
        ) : null}
        {geometry || frame.width < LOADING_WIDTH ? null : (
          <text className="outline-loading" x={frame.width / 2} y={frame.height / 2}>
            Loading…
          </text>
        )}
      </svg>
    </figure>
  );
};

/** How long a place waits for its accurate outline where the map's shape is in already. */
const WAIT_MS = 3000;

/** One place's outline in the quiz and Learn, which have the maps too: their shape is drawn if the accurate one can't be had or is slow. */
type PlaceOutlineProps = {
  scope: GeoScope;
  unit: GeoUnitRecord;
  label: string;
  compact?: boolean;
  within?: Size;
  /** The shape is on screen: where it is the question, the answer's time runs from then. */
  onShown?: () => void;
};

export const PlaceOutline = ({ scope, unit, label, compact, within, onShown }: PlaceOutlineProps) => {
  const [outline] = useOutlines(scope, [unit.id]);
  const waiting = outline === undefined;
  const [late, setLate] = useState<string | null>(null);
  useEffect(() => {
    if (!waiting) return undefined;
    const timer = window.setTimeout(() => setLate(unit.id), WAIT_MS - askedFor(unit.id)); // a round asks for its outlines at its start
    return () => window.clearTimeout(timer);
  }, [waiting, unit.id]);
  const shape = shapeOf(unit, waiting && late === unit.id ? null : outline);
  const drawn = Boolean(shape);
  useEffect(() => {
    if (drawn) onShown?.();
  }, [drawn, unit.id, onShown]);
  return (
    <OutlinePreview
      geometry={shape?.geometry}
      counted={shape?.counted}
      label={label}
      compact={compact}
      within={within}
      standIn={hasShape(unit) ? (unit.outlineGeometry ?? unit.geometry) : undefined}
    />
  );
};
