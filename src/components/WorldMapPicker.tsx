import { FINGER_PX, markerRing, markersOverLand, ON_A_MAINLAND, scopeMarkers } from '../lib/smallPlaces';
import { haversineDistanceKm } from '../lib/geo';
import { KeyboardEvent, PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { GeoUnitRecord, Point, RegionGeometry } from '../types';
import { chinaAlbers, equalEarth, Projection } from '../lib/projection';
import { appWidth } from '../ui/column';
import { shareInView } from '../surfaces/fitScreen';

/**
 * Projected drawing frame: width is fixed, height follows the projected shape of the data, so the
 * map is never stretched to fit a box (the old degree grid squashed equatorial countries to 61%
 * of their width and stretched Arctic ones 1.8x).
 */
type MapBounds = {
  width: number;
  height: number;
  /** The data's own height inside the frame (the frame may add sea above and below). */
  dataHeight: number;
  project: (point: Point) => { x: number; y: number };
  inverse: (x: number, y: number) => Point | null;
  graticule: string;
};

export type MapProjectionKind = 'world' | 'china';

type WorldMapPickerProps = {
  units: GeoUnitRecord[];
  selectedPoint: Point | null;
  /** `via` says whether a click/tap or the arrow keys placed the pin (Characters answers clicks at once). `fingerKm`,
   *  for a click or tap: how much ground half a fingertip covers there at this zoom (surfaces/types.ts). */
  onSelect: (point: Point, via?: 'pointer' | 'keyboard', fingerKm?: number) => void;
  targetPoint?: Point;
  revealTarget?: boolean;
  highlightUnitId?: string;
  /** Places drawn as already found (the parked Sprint). */
  foundIds?: Set<string>;
  ariaLabel?: string;
  interactive?: boolean;
  helpText?: string;
  showUnitLabels?: boolean;
  unitLabelAccessor?: (unit: GeoUnitRecord) => string | undefined;
  /** Called when Enter is pressed on the focused map (lets keyboard players submit). */
  onSubmitRequest?: () => void;
  /** Screen-reader text describing where the pin currently is. */
  pinDescription?: string;
  /** Geometries to fit the map to (default: the units). The parked Sprint framed a region's core (Gate 2, R2-2). */
  frameGeometries?: RegionGeometry[];
  /** Open showing the whole frame, even on a phone (no 1.4x start crop). */
  fitWhole?: boolean;
  /** Smallest height/width ratio for the frame; pads above and below to reach it (Gate 3, R2-4). */
  minAspect?: number;
  /** How tall the drawing should be (px): the frame gets sea above and below to reach it, and on a phone a
   *  world map opens zoomed so its land fills that height (WM, 7 Dec 2026: “reclaim the wasted space”). It is
   *  never taller: China's fixed shape is letterboxed on a short phone, where it pushed the page past the screen. */
  fillHeight?: number;
  /** Caps the drawing's height; the map letterboxes inside it (taps use the screen transform, so they stay exact). */
  maxHeight?: number;
  /** Sea kept at the foot of the frame (px on screen), with the data drawn above it: room for a button laid over
   *  the map (Characters' Next: WM, 21 Dec 2026). */
  footRoom?: number;
  /** What lies over the foot of the map once the answer is in (a selector in the same card): the answer is
   *  framed in what is left in view above it. */
  coveredBy?: string;
  /** Non-quizzable land drawn for context so the map has no holes. */
  contextGeometries?: RegionGeometry[];
  /** Only land and sea: no borders, grey, or circle on a mainland (Pinpoint's Borders hidden, until answered). On any
   *  other map the small places' circles show on land as well as on the sea, each stretch in a colour that shows on
   *  what is under it: the light line is lost on land, and Andorra's and Liechtenstein's circles are on land all the
   *  way round (Learn: WM, 27 Dec 2026; the rounds: WM, 28 Dec 2026). */
  borderless?: boolean;
  /** Learn: capitals as dots; one with a name is the chosen place's, drawn larger and named (WM, 21 Dec 2026). */
  capitals?: Array<{ id: string; point: Point; name?: string }>;
  /** Equal Earth for the world, Albers conic for China. */
  projection?: MapProjectionKind;
};

type LabelRect = {
  left: number;
  right: number;
  top: number;
  bottom: number;
};

type MapLabelPlacement = {
  unitId: string;
  label: string;
  x: number;
  y: number;
  anchorX: number;
  anchorY: number;
  drawLeader: boolean;
};

const MAP_WIDTH = 720;
const MAX_ZOOM = 24;
const DRAG_THRESHOLD_PX = 6;
const LABEL_FONT_SIZE = 10;
const LABEL_HEIGHT = 16;
const LABEL_MARGIN = 6;
const CJK_CHAR_REGEX = /[\u3400-\u9FFF\uF900-\uFAFF]/;

const clamp = (value: number, min: number, max: number): number => Math.min(max, Math.max(min, value));

type View = { x: number; y: number; w: number; h: number };

const fullView = (mapHeight: number): View => ({ x: 0, y: 0, w: MAP_WIDTH, h: mapHeight });

const clampView = (view: View, mapHeight: number): View => {
  const w = clamp(view.w, MAP_WIDTH / MAX_ZOOM, MAP_WIDTH);
  const h = (w / MAP_WIDTH) * mapHeight;
  return { w, h, x: clamp(view.x, 0, MAP_WIDTH - w), y: clamp(view.y, 0, mapHeight - h) };
};

/** Zoom by `factor` (>1 zooms in) keeping the SVG point (px, py) fixed on screen. */
const zoomAround = (view: View, factor: number, px: number, py: number, mapHeight: number): View => {
  const w = view.w / factor;
  const h = view.h / factor;
  return clampView({ w, h, x: px - ((px - view.x) / view.w) * w, y: py - ((py - view.y) / view.h) * h }, mapHeight);
};

/**
 * The view that shows `size` (drawing units) around a centre, inside the top `share` of the map: the rest is
 * under the answer card. It may run past the map's foot, or be wider than the map, only as far as that needs.
 */
const frameView = (centre: { x: number; y: number }, size: { w: number; h: number }, closest: number, mapHeight: number, share: number): View => {
  const w = Math.min(MAP_WIDTH / share, Math.max(size.w, (size.h / share) * (MAP_WIDTH / mapHeight), closest));
  const h = (w / MAP_WIDTH) * mapHeight;
  return {
    w,
    h,
    x: w > MAP_WIDTH ? (MAP_WIDTH - w) / 2 : clamp(centre.x - w / 2, 0, MAP_WIDTH - w),
    y: clamp(centre.y - (h * share) / 2, 0, Math.max(0, mapHeight - h * share)),
  };
};

const PROJECTIONS: Record<MapProjectionKind, Projection> = { world: equalEarth, china: chinaAlbers };

/** Builds the drawing frame: projects the data extent, pads 2%, fixes width, derives height. */
const buildFrame = (geometries: RegionGeometry[], kind: MapProjectionKind, minAspect = 0, footShare = 0): MapBounds => {
  const proj = PROJECTIONS[kind];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  const visit = (coords: unknown): void => {
    const arr = coords as unknown[];
    if (typeof arr[0] === 'number') {
      const [x, y] = proj.forward(arr[0] as number, arr[1] as number);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      return;
    }
    arr.forEach(visit);
  };
  geometries.forEach((geometry) => visit(geometry.coordinates));
  const padX = (maxX - minX) * 0.02;
  const padY = (maxY - minY) * 0.02;
  minX -= padX;
  maxX += padX;
  minY -= padY;
  maxY += padY;
  const dataSpanY = maxY - minY;
  // A taller frame (more sea and neighbouring land above and below) for a portrait phone screen, and a strip
  // of sea at the foot (`footShare` of the width) that the data is drawn above.
  const foot = footShare * (maxX - minX);
  const extraY = Math.max(minAspect * (maxX - minX), dataSpanY + foot) - dataSpanY;
  if (extraY > 0) {
    const above = (extraY - foot) / 2;
    maxY += above;
    minY -= extraY - above;
  }
  const scale = MAP_WIDTH / (maxX - minX);
  const height = (maxY - minY) * scale;

  const project = (point: Point): { x: number; y: number } => {
    const [x, y] = proj.forward(point.lng, point.lat);
    return { x: (x - minX) * scale, y: (maxY - y) * scale };
  };
  const inverse = (x: number, y: number): Point | null => {
    const result = proj.inverse(x / scale + minX, maxY - y / scale);
    return result ? { lng: result[0], lat: result[1] } : null;
  };

  // Projected graticule (meridians curve in Equal Earth and converge in Albers).
  const step = kind === 'world' ? 30 : 10;
  const [lngMin, lngMax, latMin, latMax] = kind === 'world' ? [-180, 180, -90, 90] : [60, 150, 0, 60];
  const line = (pts: Point[]): string =>
    pts.map((pt, i) => {
      const { x, y } = project(pt);
      return `${i === 0 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join(' ');
  const paths: string[] = [];
  for (let lng = lngMin; lng <= lngMax; lng += step) {
    paths.push(line(Array.from({ length: 37 }, (_, i) => ({ lng, lat: latMin + ((latMax - latMin) * i) / 36 }))));
  }
  for (let lat = latMin + step; lat < latMax; lat += step) {
    paths.push(line(Array.from({ length: 73 }, (_, i) => ({ lat, lng: lngMin + ((lngMax - lngMin) * i) / 72 }))));
  }

  return { width: MAP_WIDTH, height, dataHeight: dataSpanY * scale, project, inverse, graticule: paths.join(' ') };
};

const project = (point: Point, frame: MapBounds): { x: number; y: number } => frame.project(point);

const inverseProject = (x: number, y: number, frame: MapBounds): Point | null => frame.inverse(x, y);

/** The drawn box of a place's largest part, so far-off islands (or a piece across 180°) don't count. */
const mainShapeBox = (geometry: RegionGeometry, frame: MapBounds): { minX: number; maxX: number; minY: number; maxY: number } => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  const boxes = polygons.map(([outer]) => {
    const points = outer.map(([lng, lat]) => frame.project({ lng, lat }));
    const xs = points.map((pt) => pt.x);
    const ys = points.map((pt) => pt.y);
    // reduce, not Math.min(...xs): an outline can have more points than a call can take arguments.
    const least = (values: number[]): number => values.reduce((a, b) => Math.min(a, b), Infinity);
    const most = (values: number[]): number => values.reduce((a, b) => Math.max(a, b), -Infinity);
    return { minX: least(xs), maxX: most(xs), minY: least(ys), maxY: most(ys) };
  });
  const size = (box: (typeof boxes)[number]): number => (box.maxX - box.minX) * (box.maxY - box.minY);
  return boxes.reduce((a, b) => (size(b) > size(a) ? b : a));
};

const estimateLabelWidth = (label: string): number => {
  const width = Array.from(label).reduce((sum, char) => {
    if (CJK_CHAR_REGEX.test(char)) {
      return sum + LABEL_FONT_SIZE * 0.95;
    }

    return sum + LABEL_FONT_SIZE * 0.62;
  }, 0);

  return Math.max(28, width + 12);
};

const labelRect = (x: number, y: number, width: number, height: number): LabelRect => ({
  left: x - width / 2,
  right: x + width / 2,
  top: y - height / 2,
  bottom: y + height / 2,
});

const clampLabelCenter = (x: number, y: number, width: number, height: number, mapHeight: number): { x: number; y: number } => ({
  x: clamp(x, LABEL_MARGIN + width / 2, MAP_WIDTH - LABEL_MARGIN - width / 2),
  y: clamp(y, LABEL_MARGIN + height / 2, mapHeight - LABEL_MARGIN - height / 2),
});

const overlapArea = (left: LabelRect, right: LabelRect): number => {
  const overlapWidth = Math.min(left.right, right.right) - Math.max(left.left, right.left);
  const overlapHeight = Math.min(left.bottom, right.bottom) - Math.max(left.top, right.top);

  if (overlapWidth <= 0 || overlapHeight <= 0) {
    return 0;
  }

  return overlapWidth * overlapHeight;
};

const labelOffsetMultipliers: Array<{ dx: number; dy: number }> = (() => {
  const values: Array<{ dx: number; dy: number }> = [{ dx: 0, dy: 0 }];
  const maxRing = 4;

  for (let ring = 1; ring <= maxRing; ring += 1) {
    for (let dx = -ring; dx <= ring; dx += 1) {
      for (let dy = -ring; dy <= ring; dy += 1) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== ring) {
          continue;
        }

        values.push({ dx, dy });
      }
    }
  }

  return values.sort((left, right) => {
    const leftDistance = Math.abs(left.dx) + Math.abs(left.dy);
    const rightDistance = Math.abs(right.dx) + Math.abs(right.dy);
    return leftDistance - rightDistance;
  });
})();

const resolveLabelPlacements = (
  units: GeoUnitRecord[],
  bounds: MapBounds,
  unitLabelAccessor: (unit: GeoUnitRecord) => string | undefined,
): MapLabelPlacement[] => {
  const requested = units
    .map((unit) => {
      const label = unitLabelAccessor(unit)?.trim() ?? '';
      if (!label) {
        return null;
      }

      const anchor = project(unit.labelPoint, bounds);
      return {
        unitId: unit.id,
        label,
        anchorX: anchor.x,
        anchorY: anchor.y,
        width: estimateLabelWidth(label),
        height: LABEL_HEIGHT,
      };
    })
    .filter(
      (
        item,
      ): item is {
        unitId: string;
        label: string;
        anchorX: number;
        anchorY: number;
        width: number;
        height: number;
      } => Boolean(item),
    )
    .sort((left, right) => right.label.length - left.label.length || left.anchorY - right.anchorY);

  const occupiedRects: LabelRect[] = [];
  const byId = new Map<string, MapLabelPlacement>();

  requested.forEach((item) => {
    const stepX = Math.max(14, item.width * 0.55);
    const stepY = Math.max(12, item.height * 1.2);

    let best: { x: number; y: number; score: number; overlap: number } | null = null;

    for (const { dx, dy } of labelOffsetMultipliers) {
      const candidateX = item.anchorX + dx * stepX;
      const candidateY = item.anchorY + dy * stepY;
      const clamped = clampLabelCenter(candidateX, candidateY, item.width, item.height, bounds.height);
      const rect = labelRect(clamped.x, clamped.y, item.width, item.height);

      const totalOverlap = occupiedRects.reduce((sum, existing) => sum + overlapArea(rect, existing), 0);
      const anchorDistance = Math.hypot(clamped.x - item.anchorX, clamped.y - item.anchorY);
      const clampDistance = Math.hypot(clamped.x - candidateX, clamped.y - candidateY);
      const score = totalOverlap * 1200 + anchorDistance + clampDistance * 6;

      if (!best || score < best.score) {
        best = { x: clamped.x, y: clamped.y, score, overlap: totalOverlap };
      }
    }

    if (!best) {
      return;
    }

    const finalRect = labelRect(best.x, best.y, item.width, item.height);
    occupiedRects.push(finalRect);
    byId.set(item.unitId, {
      unitId: item.unitId,
      label: item.label,
      x: best.x,
      y: best.y,
      anchorX: item.anchorX,
      anchorY: item.anchorY,
      drawLeader: Math.hypot(best.x - item.anchorX, best.y - item.anchorY) >= 10 || best.overlap > 0,
    });
  });

  const unitOrder = new Map(units.map((unit, index) => [unit.id, index]));
  return [...byId.values()].sort(
    (left, right) => (unitOrder.get(left.unitId) ?? 0) - (unitOrder.get(right.unitId) ?? 0),
  );
};

const geometryToPath = (geometry: RegionGeometry, bounds: MapBounds): string => {
  const polygons =
    geometry.type === 'Polygon'
      ? [geometry.coordinates as number[][][]]
      : (geometry.coordinates as number[][][][]);

  let path = '';

  polygons.forEach((polygon) => {
    polygon.forEach((ring) => {
      ring.forEach(([lng, lat], index) => {
        const { x, y } = project({ lng, lat }, bounds);
        path += `${index === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)} `;
      });
      path += 'Z ';
    });
  });

  return path.trim();
};

export const WorldMapPicker = ({
  units,
  selectedPoint,
  onSelect,
  targetPoint,
  revealTarget = false,
  highlightUnitId,
  foundIds,
  ariaLabel = 'Map picker. Tap to place a pin. Arrow keys move the pin.',
  interactive = true,
  helpText = 'Tap map or use arrow keys to place your guess.',
  showUnitLabels = false,
  unitLabelAccessor = (unit) => unit.nameLocal ?? unit.name,
  onSubmitRequest,
  pinDescription,
  contextGeometries,
  borderless = false,
  projection = 'world',
  frameGeometries,
  fitWhole = false,
  minAspect = 0,
  fillHeight,
  maxHeight,
  coveredBy,
  footRoom = 0,
  capitals,
}: WorldMapPickerProps) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  // The drawing's width on screen, measured before the first paint, so a fill height becomes a ratio.
  const [boxWidth, setBoxWidth] = useState(0);
  useLayoutEffect(() => {
    if (!fillHeight && !footRoom) return undefined;
    const measure = (): void => setBoxWidth(wrapRef.current?.clientWidth ?? 0);
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [fillHeight, footRoom]);
  const aspect = fillHeight && boxWidth > 0 ? Math.max(minAspect, Math.min(1, fillHeight / boxWidth)) : minAspect;
  const footShare = footRoom && boxWidth > 0 ? footRoom / boxWidth : 0;

  const bounds = useMemo(
    () => buildFrame(frameGeometries?.length ? frameGeometries : units.map((item) => item.geometry), projection, aspect, footShare),
    [units, projection, frameGeometries, aspect, footShare],
  );
  const MAP_HEIGHT = bounds.height;
  const heightRef = useRef(MAP_HEIGHT);
  heightRef.current = MAP_HEIGHT;

  const mapPaths = useMemo(
    () =>
      units.map((unit) => ({
        unitId: unit.id,
        path: geometryToPath(unit.geometry, bounds),
      })),
    [units, bounds],
  );
  // Circles around the small places (Maldives, Monaco…): every one, every question (lib/smallPlaces.ts).
  const markerPaths = useMemo(() => {
    // Blank land: the islands' circles alone, each one line. Otherwise with the place each point is over.
    const circles: Array<{ id: string; ring: Point[]; over?: Array<string | null> }> = borderless
      ? scopeMarkers(units).filter((marker) => !ON_A_MAINLAND.has(marker.id)).map((marker) => ({ id: marker.id, ring: markerRing(marker, 48) }))
      : markersOverLand(units, 48);
    // `runs`: the same circle in stretches, each with the place it runs over (null: the sea).
    const byUnit = new Map<string, { parts: string[]; runs: Array<{ over: string | null; d: string }> }>();
    for (const { id, ring, over } of circles) {
      const { parts, runs } = byUnit.get(id) ?? { parts: [], runs: [] };
      byUnit.set(id, { parts, runs });
      let previous: { x: number; y: number; at: string; over: string | null } | null = null;
      let open = false; // whether the last stretch can still be drawn on
      ring.forEach((point, index) => {
        const xy = bounds.project(point);
        // To a hundredth: the smallest circle is under one unit across, and to a tenth it was drawn with corners.
        const at = `${xy.x.toFixed(2)} ${xy.y.toFixed(2)}`;
        // A ring across the 180° meridian is split, not drawn as a line across the map.
        const jump = previous && Math.abs(xy.x - previous.x) > MAP_WIDTH / 2;
        parts.push(`${!previous || jump ? 'M' : 'L'}${at}`);
        if (over && previous && !jump) {
          // Each step is drawn as what it starts over.
          let run = open ? runs[runs.length - 1] : undefined;
          if (run?.over !== previous.over) runs.push((run = { over: previous.over, d: `M${previous.at}` }));
          run.d += ` L${at}`;
          open = true;
        } else open = false;
        previous = { ...xy, at, over: over?.[index] ?? null };
      });
    }
    return [...byUnit].map(([unitId, { parts, runs }]) => ({ unitId, d: parts.join(' '), runs }));
  }, [units, bounds, borderless]);
  const contextPaths = useMemo(
    () => (contextGeometries ?? []).map((geometry) => geometryToPath(geometry, bounds)),
    [contextGeometries, bounds],
  );

  const mapLabels = useMemo(
    () =>
      showUnitLabels
        ? resolveLabelPlacements(units, bounds, unitLabelAccessor)
        : [],
    [units, bounds, showUnitLabels, unitLabelAccessor],
  );

  const selectedXY = selectedPoint ? project(selectedPoint, bounds) : null;
  const targetXY = revealTarget && targetPoint ? project(targetPoint, bounds) : null;

  // On phones the true-proportion world map is short (~160 px at 390 px wide), so world questions
  // open zoomed around the map centre: at least 1.4x, and enough for the land to fill a taller frame.
  // The start view is the same for every question (no hint), and Reset still shows the whole world.
  const isNarrow = appWidth() <= 600;
  const DATA_HEIGHT = bounds.dataHeight;
  const startView = useMemo(() => {
    const full = fullView(MAP_HEIGHT);
    if (!(projection === 'world' && interactive && isNarrow && !fitWhole)) return full;
    const factor = Math.max(1.4, MAP_HEIGHT / DATA_HEIGHT);
    return zoomAround(full, factor, MAP_WIDTH / 2, (MAP_HEIGHT - DATA_HEIGHT) / 2 + DATA_HEIGHT * 0.45, MAP_HEIGHT);
  }, [projection, interactive, isNarrow, fitWhole, MAP_HEIGHT, DATA_HEIGHT]);
  const [view, setView] = useState<View>(startView);
  const zoom = MAP_WIDTH / view.w;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{ dragged: boolean; startX: number; startY: number; pinchDist?: number }>({
    dragged: false,
    startX: 0,
    startY: 0,
  });

  // New question (new target / cleared pin) -> back to the start view. Before paint, so a new frame never
  // shows for a moment through the old view.
  useLayoutEffect(() => {
    if (!selectedPoint && !revealTarget) {
      setView(startView);
    }
  }, [selectedPoint, revealTarget, startView]);

  /** The share of the map's height in view above what covers its foot (1: all of it). */
  const inView = (): number => (coveredBy ? shareInView(svgRef.current, coveredBy) : 1);

  // Learn, or a right answer (no pin drawn): the place itself, with about as much again around it, so a
  // big province isn't cut off and a small one isn't lost (WM, 11 Dec 2026; it was six times for every place).
  // Framed again if the map changes height: Learn's does on the first tap, to make room for the details.
  const targetUnit = revealTarget && !selectedPoint ? units.find((unit) => unit.id === highlightUnitId) : undefined;
  useLayoutEffect(() => {
    if (!targetUnit) return;
    const box = mainShapeBox(targetUnit.geometry, bounds);
    const closest = MAP_WIDTH / (projection === 'china' ? 4 : 6);
    const size = { w: (box.maxX - box.minX) * 2.2, h: (box.maxY - box.minY) * 2.2 };
    setView(frameView({ x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 }, size, closest, MAP_HEIGHT, inView()));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `bounds` changes with its height; `targetUnit` is found afresh each render
  }, [targetUnit?.id, MAP_HEIGHT, projection]);

  // After submitting, frame both the guess and the answer so the player sees the gap.
  useEffect(() => {
    if (!revealTarget || !targetPoint || targetUnit) {
      return;
    }

    const t = project(targetPoint, bounds);
    const g = selectedPoint ? project(selectedPoint, bounds) : t;
    const pad = 40;
    const size = { w: Math.abs(t.x - g.x) + pad * 2, h: Math.abs(t.y - g.y) + pad * 2 };
    setView(frameView({ x: (t.x + g.x) / 2, y: (t.y + g.y) / 2 }, size, MAP_WIDTH / 6, MAP_HEIGHT, inView()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [revealTarget, targetPoint?.lat, targetPoint?.lng]);

  const toSvgPoint = (clientX: number, clientY: number): { x: number; y: number } | null => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) {
      return null;
    }

    const point = svg.createSVGPoint();
    point.x = clientX;
    point.y = clientY;
    const local = point.matrixTransform(ctm.inverse());
    return { x: local.x, y: local.y };
  };

  // Native, non-passive wheel listener so the page doesn't scroll while zooming the map.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) {
      return undefined;
    }

    // Plain scrolling still scrolls the page; zoom needs Ctrl/⌘ (also trackpad pinch) or a focused map.
    const onWheel = (event: WheelEvent): void => {
      if (!event.ctrlKey && !event.metaKey && document.activeElement !== svg) {
        return;
      }
      event.preventDefault();
      const p = toSvgPoint(event.clientX, event.clientY);
      if (!p) {
        return;
      }

      const factor = Math.exp(-event.deltaY * 0.0025);
      setView((current) => zoomAround(current, factor, p.x, p.y, heightRef.current));
    };

    svg.addEventListener('wheel', onWheel, { passive: false });
    return () => svg.removeEventListener('wheel', onWheel);
  }, []);

  const onPointerDown = (event: PointerEvent<SVGSVGElement>): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) {
      return;
    }
    event.currentTarget.setPointerCapture(event.pointerId);
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (pointers.current.size === 1) {
      gesture.current = { dragged: false, startX: event.clientX, startY: event.clientY };
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.dragged = true;
    }
  };

  const onPointerMove = (event: PointerEvent<SVGSVGElement>): void => {
    const previous = pointers.current.get(event.pointerId);
    if (!previous || !svgRef.current) {
      return;
    }

    const rect = svgRef.current.getBoundingClientRect();
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = toSvgPoint((a.x + b.x) / 2, (a.y + b.y) / 2);
      if (gesture.current.pinchDist && mid) {
        const factor = dist / gesture.current.pinchDist;
        setView((current) => zoomAround(current, factor, mid.x, mid.y, MAP_HEIGHT));
      }
      gesture.current.pinchDist = dist;
      return;
    }

    if (
      !gesture.current.dragged &&
      Math.hypot(event.clientX - gesture.current.startX, event.clientY - gesture.current.startY) < DRAG_THRESHOLD_PX
    ) {
      return;
    }

    gesture.current.dragged = true;
    const fx = (event.clientX - previous.x) / rect.width;
    const fy = (event.clientY - previous.y) / rect.height;
    setView((current) => clampView({ ...current, x: current.x - fx * current.w, y: current.y - fy * current.h }, MAP_HEIGHT));
  };

  const onPointerUp = (event: PointerEvent<SVGSVGElement>): void => {
    if (!pointers.current.has(event.pointerId)) {
      return;
    }
    const wasSingle = pointers.current.size === 1;
    pointers.current.delete(event.pointerId);
    if (pointers.current.size < 2) {
      gesture.current.pinchDist = undefined;
    }

    if (!interactive || !wasSingle || gesture.current.dragged) {
      return;
    }

    const p = toSvgPoint(event.clientX, event.clientY);
    const point = p ? inverseProject(p.x, p.y, bounds) : null;
    if (point) {
      // What half a fingertip covers here: the ground between this point and one that far to its side.
      const side = toSvgPoint(event.clientX + FINGER_PX, event.clientY);
      const beside = side ? inverseProject(side.x, side.y, bounds) : null;
      onSelect(point, 'pointer', beside ? haversineDistanceKm(point, beside) : undefined); // null = tapped outside the projected globe
    }
  };

  // Zoom on the pin when there is one, so keyboard players can close in on a small place (Gate 2, R3-2).
  const zoomBy = (factor: number): void => {
    const pinXY = selectedPoint && interactive ? project(selectedPoint, bounds) : null;
    setView((current) =>
      zoomAround(current, factor, pinXY ? pinXY.x : current.x + current.w / 2, pinXY ? pinXY.y : current.y + current.h / 2, MAP_HEIGHT),
    );
  };

  const onMapKeyDown = (event: KeyboardEvent<SVGSVGElement>): void => {
    if (event.key === 'Enter' && onSubmitRequest) {
      event.preventDefault();
      onSubmitRequest();
      return;
    }

    if (event.key === '+' || event.key === '=') {
      event.preventDefault();
      zoomBy(1.6);
      return;
    }

    if (event.key === '-' || event.key === '_') {
      event.preventDefault();
      zoomBy(1 / 1.6);
      return;
    }

    if (!interactive || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) {
      return;
    }

    event.preventDefault();
    const start = selectedPoint ? project(selectedPoint, bounds) : { x: view.x + view.w / 2, y: view.y + view.h / 2 };
    // Step is a fraction of the visible map; Shift moves five times further.
    const step = (view.w / 40) * (event.shiftKey ? 5 : 1);
    const next = {
      x: clamp(start.x + (event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0), 0, MAP_WIDTH),
      y: clamp(start.y + (event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0), 0, MAP_HEIGHT),
    };
    const point = inverseProject(next.x, next.y, bounds);
    if (point) {
      onSelect(point, 'keyboard');
    }
    // The view follows the pin, so it never moves off the visible map (Gate 2, R3-2).
    const margin = view.w / 20;
    if (next.x < view.x + margin || next.x > view.x + view.w - margin || next.y < view.y + margin || next.y > view.y + view.h - margin) {
      setView((current) => clampView({ ...current, x: next.x - current.w / 2, y: next.y - current.h / 2 }, MAP_HEIGHT));
    }
  };

  const markerScale = 1 / zoom;

  return (
    <div className="world-map-wrap" ref={wrapRef}>
      <svg
        ref={svgRef}
        className={borderless ? 'world-map borderless' : 'world-map'}
        style={maxHeight ? { height: maxHeight } : fillHeight ? { maxHeight: fillHeight } : undefined}
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        role={interactive ? 'application' : 'img'}
        tabIndex={0}
        aria-label={ariaLabel}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onMapKeyDown}
      >
        <rect x={0} y={0} width={MAP_WIDTH} height={MAP_HEIGHT} className="ocean" />

        <path d={bounds.graticule} className="graticule" fill="none" />

        <g fillRule="evenodd">
          {contextPaths.map((d, index) => (
            <path key={`context-${index}`} d={d} className="context-shape" />
          ))}
          {mapPaths.map((item) => (
            <path
              key={item.unitId}
              d={item.path}
              className={item.unitId === highlightUnitId ? 'country-shape highlight' : foundIds?.has(item.unitId) ? 'country-shape found' : 'country-shape'}
            />
          ))}
        </g>

        {markerPaths.length ? (
          <g aria-hidden="true">
            {markerPaths.map((m) => (
              <g key={m.unitId} className="small-place">
                {m.unitId === highlightUnitId || borderless ? (
                  // The answer's circle takes the answer colour on reveal: a tiny place can't show as a filled shape.
                  <path d={m.d} className={m.unitId === highlightUnitId ? 'small-place-ring highlight' : 'small-place-ring'} fill="none" />
                ) : (
                  m.runs.map((run, index) => (
                    <path
                      key={index}
                      d={run.d}
                      className={!run.over ? 'small-place-ring' : run.over === highlightUnitId ? 'small-place-ring on-target' : 'small-place-ring on-land'}
                      fill="none"
                    />
                  ))
                )}
              </g>
            ))}
          </g>
        ) : null}

        {mapLabels.length > 0 ? (
          <g className="map-label-layer" aria-hidden="true">
            {mapLabels.map((item) =>
              item.drawLeader ? (
                <line
                  key={`leader-${item.unitId}`}
                  x1={item.anchorX}
                  y1={item.anchorY}
                  x2={item.x}
                  y2={item.y}
                  className="map-unit-label-line"
                />
              ) : null,
            )}
            {mapLabels.map((item) => (
              <text
                key={`label-${item.unitId}`}
                x={item.x}
                y={item.y}
                textAnchor="middle"
                dominantBaseline="central"
                className="map-unit-label"
              >
                {item.label}
              </text>
            ))}
          </g>
        ) : null}

        {capitals?.length ? (
          <g className="capital-layer" aria-hidden="true">
            {capitals.map((capital) => {
              const { x, y } = project(capital.point, bounds);
              return (
                <g key={capital.id} className={capital.name ? 'capital-dot chosen' : 'capital-dot'} transform={`translate(${x}, ${y}) scale(${markerScale})`}>
                  <circle r={capital.name ? 8 : 5} />
                  {capital.name ? (
                    <text x={14} y={0} dominantBaseline="central">
                      {capital.name}
                    </text>
                  ) : null}
                </g>
              );
            })}
          </g>
        ) : null}

        {selectedXY && targetXY ? (
          <line
            x1={selectedXY.x}
            y1={selectedXY.y}
            x2={targetXY.x}
            y2={targetXY.y}
            className="guess-line"
          />
        ) : null}

        {selectedXY ? (
          <g className="marker guess-marker" transform={`translate(${selectedXY.x}, ${selectedXY.y}) scale(${markerScale})`}>
            <circle r={11} />
            <circle r={2.2} />
          </g>
        ) : null}

        {targetXY ? (
          <g className="marker target-marker" transform={`translate(${targetXY.x}, ${targetXY.y}) scale(${markerScale})`}>
            <circle r={8} />
            <circle r={2.5} />
          </g>
        ) : null}
      </svg>

      <div className="map-footer">
      <div className="map-controls">
        <button type="button" className="map-zoom" onClick={() => zoomBy(1.6)} aria-label="Zoom in">
          +
        </button>
        <button type="button" className="map-zoom" onClick={() => zoomBy(1 / 1.6)} aria-label="Zoom out" disabled={zoom <= 1.01}>
          −
        </button>
        <button type="button" className="map-zoom wide" onClick={() => setView(fullView(MAP_HEIGHT))} disabled={zoom <= 1.01} aria-label="Reset: show the whole map">
          Reset
        </button>
      </div>

      <p className="map-help">
        {revealTarget ? (
          <>
            {selectedXY ? (
              <>
                <span className="legend-dot guess" aria-hidden="true" /> Your pin
              </>
            ) : null}
            <span className="legend-dot target" aria-hidden="true" /> Answer
          </>
        ) : (
          helpText
        )}
      </p>
      </div>
      {pinDescription ? (
        <p className="sr-only" aria-live="polite">
          {pinDescription}
        </p>
      ) : null}
    </div>
  );
};
