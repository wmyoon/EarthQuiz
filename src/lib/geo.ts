import { Point, RegionGeometry } from '../types';
import { lambertAzimuthal } from './projection';

type LonLat = [number, number];

type Ring = LonLat[];

export const EARTH_RADIUS_KM = 6371;

const forEachRing = (geometry: RegionGeometry, onRing: (ring: Ring) => void): void => {
  if (geometry.type === 'Polygon') {
    (geometry.coordinates as number[][][]).forEach((ring) => onRing(ring as Ring));
    return;
  }

  (geometry.coordinates as number[][][][]).forEach((polygon) => {
    polygon.forEach((ring) => onRing(ring as Ring));
  });
};

export const projectEquirectangular = (
  point: LonLat,
  width: number,
  height: number,
): { x: number; y: number } => {
  const [lng, lat] = point;
  return {
    x: ((lng + 180) / 360) * width,
    y: ((90 - lat) / 180) * height,
  };
};

export const inverseProjectEquirectangular = (
  x: number,
  y: number,
  width: number,
  height: number,
): Point => ({
  lng: (x / width) * 360 - 180,
  lat: 90 - (y / height) * 180,
});

export const geometryToWorldPath = (geometry: RegionGeometry, width: number, height: number): string => {
  let path = '';

  forEachRing(geometry, (ring) => {
    ring.forEach(([lng, lat], index) => {
      const { x, y } = projectEquirectangular([lng, lat], width, height);
      path += `${index === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)} `;
    });
    path += 'Z ';
  });

  return path.trim();
};

export const geometryBounds = (geometry: RegionGeometry): { minLng: number; maxLng: number; minLat: number; maxLat: number } => {
  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  forEachRing(geometry, (ring) => {
    ring.forEach(([lng, lat]) => {
      minLng = Math.min(minLng, lng);
      maxLng = Math.max(maxLng, lng);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    });
  });

  return { minLng, maxLng, minLat, maxLat };
};

/** The box of a place's largest part: far-off islands don't count, nor a piece across 180°. */
export const mainPartBounds = (geometry: RegionGeometry): ReturnType<typeof geometryBounds> => {
  const parts = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  const boxes = parts.map((coordinates) => geometryBounds({ type: 'Polygon', coordinates }));
  const size = (box: (typeof boxes)[number]): number => (box.maxLng - box.minLng) * (box.maxLat - box.minLat);
  return boxes.reduce((a, b) => (size(b) > size(a) ? b : a));
};

export const geometriesBounds = (geometries: RegionGeometry[]): { minLng: number; maxLng: number; minLat: number; maxLat: number } => {
  let minLng = Number.POSITIVE_INFINITY;
  let maxLng = Number.NEGATIVE_INFINITY;
  let minLat = Number.POSITIVE_INFINITY;
  let maxLat = Number.NEGATIVE_INFINITY;

  geometries.forEach((geometry) => {
    const bounds = geometryBounds(geometry);
    minLng = Math.min(minLng, bounds.minLng);
    maxLng = Math.max(maxLng, bounds.maxLng);
    minLat = Math.min(minLat, bounds.minLat);
    maxLat = Math.max(maxLat, bounds.maxLat);
  });

  return { minLng, maxLng, minLat, maxLat };
};

const shouldWrapLongitudeFit = (geometry: RegionGeometry): boolean => {
  const raw = geometryBounds(geometry);
  const rawSpan = raw.maxLng - raw.minLng;

  let wrappedMin = Number.POSITIVE_INFINITY;
  let wrappedMax = Number.NEGATIVE_INFINITY;

  forEachRing(geometry, (ring) => {
    ring.forEach(([lng]) => {
      const normalized = lng < 0 ? lng + 360 : lng;
      wrappedMin = Math.min(wrappedMin, normalized);
      wrappedMax = Math.max(wrappedMax, normalized);
    });
  });

  const wrappedSpan = wrappedMax - wrappedMin;
  return wrappedSpan + 1e-6 < rawSpan;
};

const normalizeLongitude = (lng: number, wrap: boolean): number => (wrap && lng < 0 ? lng + 360 : lng);

const sinusoidalAreaKm2 = (ring: Ring): number => {
  let sum = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const xi = ((ring[i][0] * Math.PI) / 180) * Math.cos((ring[i][1] * Math.PI) / 180);
    const xj = ((ring[j][0] * Math.PI) / 180) * Math.cos((ring[j][1] * Math.PI) / 180);
    sum += (xj + xi) * (((ring[j][1] - ring[i][1]) * Math.PI) / 180);
  }
  return Math.abs(sum / 2) * EARTH_RADIUS_KM * EARTH_RADIUS_KM;
};

type Box = { minLng: number; maxLng: number; minLat: number; maxLat: number };

const ringBox = (ring: Ring): Box => {
  const box = { minLng: Infinity, maxLng: -Infinity, minLat: Infinity, maxLat: -Infinity };
  ring.forEach(([lng, lat]) => {
    box.minLng = Math.min(box.minLng, lng);
    box.maxLng = Math.max(box.maxLng, lng);
    box.minLat = Math.min(box.minLat, lat);
    box.maxLat = Math.max(box.maxLat, lat);
  });
  return box;
};

/** Gap between two boxes in km (0 if they overlap); longitudes compared across the antimeridian too. */
const boxGapKm = (a: Box, b: Box): number => {
  const lngGap = (shift: number): number => Math.max(0, a.minLng - (b.maxLng + shift), b.minLng + shift - a.maxLng);
  const dLng = Math.min(lngGap(0), lngGap(360), lngGap(-360));
  const dLat = Math.max(0, a.minLat - b.maxLat, b.minLat - a.maxLat);
  const midLat = ((Math.max(a.minLat, b.minLat) + Math.min(a.maxLat, b.maxLat)) / 2) * (Math.PI / 180);
  return Math.hypot(dLng * Math.cos(midLat), dLat) * 111.195;
};

const boxDiagKm = (box: Box): number =>
  Math.hypot((box.maxLng - box.minLng) * Math.cos((((box.minLat + box.maxLat) / 2) * Math.PI) / 180), box.maxLat - box.minLat) *
  111.195;

/**
 * The polygons that make up a shape's recognisable outline: the largest polygon plus every island
 * group that chains to it within a quarter of the growing group's size (Japan keeps Hokkaido, Kyushu
 * and Shikoku; the UK keeps Northern Ireland; Indonesia keeps its arc; France drops French Guiana).
 * A big part far away is kept too: at least a quarter of the largest and over 10,000 km² (Malaysia's
 * peninsula, 600 km across the South China Sea from Borneo). Remote atolls stay out: they're small.
 * Specks below 0.05% of the largest polygon are left out (they'd render as sub-pixel dust).
 * An accurate outline has its islands chosen already, by the same rule (scripts/build-outlines.py).
 */
const BIG_PART_KM2 = 10_000;

export const outlinePolygons = (geometry: RegionGeometry): number[][][][] => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  if (polygons.length <= 1 || geometry.settled) {
    return polygons;
  }

  const items = polygons.map((polygon) => ({ polygon, area: sinusoidalAreaKm2(polygon[0] as Ring), box: ringBox(polygon[0] as Ring) }));
  items.sort((a, b) => b.area - a.area);
  const minArea = items[0].area * 0.0005;
  const bigArea = Math.max(items[0].area * 0.25, BIG_PART_KM2);
  const chosen = [items[0]];
  const pending = items.slice(1).filter((item) => item.area >= minArea);
  const groupBox = { ...items[0].box };

  let added = true;
  while (added) {
    added = false;
    const reach = Math.max(150, boxDiagKm(groupBox) * 0.25);
    for (let i = 0; i < pending.length; i += 1) {
      if (pending[i].area >= bigArea || chosen.some((c) => boxGapKm(c.box, pending[i].box) <= reach)) {
        const [item] = pending.splice(i, 1);
        chosen.push(item);
        groupBox.minLng = Math.min(groupBox.minLng, item.box.minLng);
        groupBox.maxLng = Math.max(groupBox.maxLng, item.box.maxLng);
        groupBox.minLat = Math.min(groupBox.minLat, item.box.minLat);
        groupBox.maxLat = Math.max(groupBox.maxLat, item.box.maxLat);
        added = true;
        i -= 1;
      }
    }
  }

  return chosen.map((item) => item.polygon);
};

/**
 * SVG path of a shape's outline in its true proportions: Lambert azimuthal equal-area centred on the
 * shape, scaled uniformly to fit the box (y flipped for SVG).
 */
/** Projects an outline (Lambert azimuthal equal-area, centred on the shape) without scaling it. */
const projectOutline = (geometry: RegionGeometry) => {
  const polygons = outlinePolygons(geometry);
  const preview: RegionGeometry = { type: 'MultiPolygon', coordinates: polygons };
  const wrap = shouldWrapLongitudeFit(preview);

  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  forEachRing(preview, (ring) => {
    ring.forEach(([lng, lat]) => {
      const x = normalizeLongitude(lng, wrap);
      minLng = Math.min(minLng, x);
      maxLng = Math.max(maxLng, x);
      minLat = Math.min(minLat, lat);
      maxLat = Math.max(maxLat, lat);
    });
  });

  const centreLng = (minLng + maxLng) / 2;
  const project = lambertAzimuthal(centreLng > 180 ? centreLng - 360 : centreLng, (minLat + maxLat) / 2);
  const projected: Array<Array<[number, number]>> = [];
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  forEachRing(preview, (ring) => {
    const pts = ring.map(([lng, lat]) => {
      const [x, y] = project(lng, lat);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      return [x, y] as [number, number];
    });
    projected.push(pts);
  });
  return { project, projected, minX, maxX, minY, maxY, width: Math.max(1e-12, maxX - minX), height: Math.max(1e-12, maxY - minY) };
};

/** An outline's projected width and height (radians on the unit sphere): its proportions. */
export const outlineExtent = (geometry: RegionGeometry): { width: number; height: number } => {
  const { width, height } = projectOutline(geometry);
  return { width, height };
};

/** The larger side of an outline's projected extent (radians on the unit sphere): used to share one scale. */
export const outlineSpan = (geometry: RegionGeometry): number => {
  const { width, height } = outlineExtent(geometry);
  return Math.max(width, height);
};

type XY = [number, number];
type Extent = Pick<ReturnType<typeof projectOutline>, 'minX' | 'maxX' | 'minY' | 'maxY' | 'width' | 'height'>;

/** Projected points (y up) as they lie once their picture is turned `turn` degrees clockwise. */
const turner = (turn: number): ((point: XY) => XY) => {
  const cos = Math.cos((turn * Math.PI) / 180);
  const sin = Math.sin((turn * Math.PI) / 180);
  return ([x, y]) => [x * cos + y * sin, y * cos - x * sin];
};

/** The extent of an outline's projected rings once turned. */
const turnedExtent = (rings: XY[][], turned: (point: XY) => XY): Extent => {
  let [minX, maxX, minY, maxY] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const ring of rings) {
    for (const point of ring) {
      const [x, y] = turned(point);
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
  }
  return { minX, maxX, minY, maxY, width: Math.max(1e-12, maxX - minX), height: Math.max(1e-12, maxY - minY) };
};

const middleOf = ({ minX, maxX, minY, maxY }: Extent): XY => [(minX + maxX) / 2, (minY + maxY) / 2];
/** The scale at which an extent fills a frame, less its padding. */
const fillOf = ({ width, height }: Extent, frameWidth: number, frameHeight: number, padding: number): number =>
  Math.min((frameWidth - padding * 2) / width, (frameHeight - padding * 2) / height);

/**
 * How an outline drawn upright to fill a frame (geometryToFittedPath, fittedScene) lies in that frame once turned `turn`
 * degrees clockwise (Silhouette, Rotated): `size` is the scale that makes it fill the frame again, and `x` and `y` bring
 * its middle back to the frame's, in the frame's units before that scale. As a transform about the frame's middle:
 * scale(size) translate(x, y) rotate(turn).
 */
export const turnedFit = (geometry: RegionGeometry, turn: number, width: number, height: number, padding = 16): { size: number; x: number; y: number } => {
  const up = projectOutline(geometry);
  const turned = turner(turn);
  const lying = turnedExtent(up.projected, turned);
  const fill = fillOf(up, width, height, padding);
  const [fromX, fromY] = turned(middleOf(up));
  const [toX, toY] = middleOf(lying);
  return { size: fillOf(lying, width, height, padding) / fill, x: (fromX - toX) * fill, y: (toY - fromY) * fill };
};

/**
 * SVG path of an outline in a width×height box. By default it is scaled to fill the box; pass `scale`
 * (pixels per projected unit) to draw several outlines at true relative size (Bigger or Smaller). Pass
 * `part` to draw only that part of the shape, at the size and in the place it has in the whole (Cyprus).
 */
export const geometryToFittedPath = (
  geometry: RegionGeometry,
  width: number,
  height: number,
  padding = 16,
  scale?: number,
  part?: RegionGeometry,
): string => {
  const { project, projected: whole, minX, maxY, width: dataWidth, height: dataHeight } = projectOutline(geometry);
  const projected = part ? outlinePolygons(part).flatMap((polygon) => polygon.map((ring) => ring.map(([lng, lat]) => project(lng, lat)))) : whole;
  const fit = scale ?? Math.min((width - padding * 2) / dataWidth, (height - padding * 2) / dataHeight);
  const xOffset = (width - dataWidth * fit) / 2;
  const yOffset = (height - dataHeight * fit) / 2;

  return projected
    .map(
      (ring) =>
        ring
          .map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${(xOffset + (x - minX) * fit).toFixed(2)} ${(yOffset + (maxY - y) * fit).toFixed(2)}`)
          .join(' ') + ' Z',
    )
    .join(' ');
};

/**
 * A shape and the places around it in one frame, in the shape's own projection (Silhouette's neighbour
 * clues). The frame grows to take in the others, but past `maxZoomOut` times the shape's own extent
 * only as far as each one's nearest part (and a little of it beyond): a huge neighbour (Russia beside
 * Estonia) runs off the edge instead of shrinking the shape to a dot, while a small island's neighbours
 * across the sea (Tuvalu's, Bermuda's) are always in view (WM, 7 Dec 2026). When the shape ends up
 * too small to see, `marker` rings it. Paths beyond the frame are left for the SVG viewport to clip.
 */
export const fittedScene = (
  target: RegionGeometry,
  others: RegionGeometry[],
  width: number,
  height: number,
  padding = 16,
  maxZoomOut = 4,
  /**
   * Opt-in (Silhouette's steady stage): the shape is drawn where and as large as it is alone, in the middle of the
   * frame, and `zoom` says how far the whole scene must then be scaled about the frame's middle to take the others
   * in. It is never below `steady.floor` (a big neighbour runs off the edge instead), unless a neighbour would then
   * be out of sight altogether (an island's, across the sea). `turn`: the scene is shown turned so many degrees
   * clockwise. The paths are upright all the same, and the zoom is what the scene needs as it then lies, on top of the
   * shape's own `size` (turnedFit).
   */
  steady?: { floor: number; turn?: number },
): { target: string; others: string[]; marker?: { cx: number; cy: number; r: number }; zoom?: number } => {
  const upright = projectOutline(target);
  const turned = steady?.turn ? turner(steady.turn) : null;
  const base = turned ? { ...upright, ...turnedExtent(upright.projected, turned) } : upright;
  // Neighbours keep all their parts: the near one may be a far-flung part (French Guiana beside
  // Suriname, Martinique beside Dominica), and the frame clips the rest.
  const projectParts = (geometry: RegionGeometry): Array<Array<Array<[number, number]>>> =>
    (geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][])).map((polygon) =>
      polygon.map((ring) => ring.map(([lng, lat]) => upright.project(lng, lat) as [number, number])),
    );
  const drawn = others.map(projectParts);
  const parts = turned ? drawn.map((shape) => shape.map((polygon) => polygon.map((ring) => ring.map(turned)))) : drawn;
  const rings = parts.map((shape) => shape.flat());
  let { minX, maxX, minY, maxY } = base;
  for (const shape of rings) {
    for (const ring of shape) {
      for (const [x, y] of ring) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const cx = (base.minX + base.maxX) / 2;
  const cy = (base.minY + base.maxY) / 2;
  // How far the frame must reach for each neighbour: to its nearest sizeable part (Fiji's main islands,
  // not its outlying Rotuma), or its nearest part if it has none (Kiribati's atolls); 1.4 times that,
  // to show some of it rather than an edge.
  const reach = parts.map((shape) => {
    let nearest = Infinity;
    let nearestSizeable = Infinity;
    for (const polygon of shape) {
      let d = Infinity;
      for (const [x, y] of polygon[0] ?? []) d = Math.min(d, Math.max(Math.abs(x - cx), Math.abs(y - cy)));
      nearest = Math.min(nearest, d);
      if (Math.abs(ringArea(polygon[0] ?? [])) >= SIZEABLE_PART) nearestSizeable = Math.min(nearestSizeable, d);
    }
    const d = Number.isFinite(nearestSizeable) ? nearestSizeable : nearest;
    return Number.isFinite(d) ? d * NEAREST_MARGIN : 0;
  });
  const half = Math.max((Math.max(base.width, base.height) * maxZoomOut) / 2, ...reach);
  minX = Math.max(minX, cx - half);
  maxX = Math.min(maxX, cx + half);
  minY = Math.max(minY, cy - half);
  maxY = Math.min(maxY, cy + half);
  if (steady) {
    const solo = fillOf(base, width, height, padding);
    // The shape stays in the middle, so the frame reaches as far on each side as the farther one needs.
    const all = Math.min((width - padding * 2) / (2 * Math.max(cx - minX, maxX - cx, 1e-12)), (height - padding * 2) / (2 * Math.max(cy - minY, maxY - cy, 1e-12)));
    // The scale at which each neighbour's nearest part is just inside the frame, with the margin `reach` gives it.
    const seen = Math.min(...reach.filter((r) => r > 0).map((r) => Math.min(width - padding * 2, height - padding * 2) / (2 * r)), Infinity);
    const fit = Math.min(solo, Math.max(all, Math.min(solo * steady.floor, seen)));
    const [upX, upY] = middleOf(upright);
    const fill = fillOf(upright, width, height, padding);
    const path = (shape: Array<Array<[number, number]>>): string =>
      shape
        .map(
          (ring) =>
            ring.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${(width / 2 + (x - upX) * fill).toFixed(2)} ${(height / 2 - (y - upY) * fill).toFixed(2)}`).join(' ') + ' Z',
        )
        .join(' ');
    const landSide = Math.sqrt(base.projected.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0)) * fit;
    const marker =
      landSide < MARKER_BELOW ? { cx: width / 2, cy: height / 2, r: Math.max(MARKER_RADIUS, (Math.max(base.width, base.height) * fit * Math.SQRT2) / 2 + 4) } : undefined;
    return { target: path(upright.projected), others: drawn.map((shape) => path(shape.flat())), zoom: fit / solo, ...(marker ? { marker } : {}) };
  }
  const dataWidth = Math.max(1e-12, maxX - minX);
  const dataHeight = Math.max(1e-12, maxY - minY);
  const fit = Math.min((width - padding * 2) / dataWidth, (height - padding * 2) / dataHeight);
  const xOffset = (width - dataWidth * fit) / 2;
  const yOffset = (height - dataHeight * fit) / 2;
  const toPath = (shape: Array<Array<[number, number]>>): string =>
    shape
      .map(
        (ring) =>
          ring.map(([x, y], index) => `${index === 0 ? 'M' : 'L'}${(xOffset + (x - minX) * fit).toFixed(2)} ${(yOffset + (maxY - y) * fit).toFixed(2)}`).join(' ') +
          ' Z',
      )
      .join(' ');
  // A shape whose land would be a speck among its neighbours (a small island, or atolls scattered over a
  // wide sea: Tuvalu, French Polynesia) is ringed, the ring taking in all of it.
  const shown = Math.max(base.width, base.height) * fit;
  const landSide = Math.sqrt(base.projected.reduce((sum, ring) => sum + Math.abs(ringArea(ring)), 0)) * fit;
  const marker =
    landSide < MARKER_BELOW ? { cx: xOffset + (cx - minX) * fit, cy: yOffset + (maxY - cy) * fit, r: Math.max(MARKER_RADIUS, (shown * Math.SQRT2) / 2 + 4) } : undefined;
  return { target: toPath(base.projected), others: rings.map(toPath), ...(marker ? { marker } : {}) };
};
const ringArea = (ring: Array<[number, number]>): number => {
  let a = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return a / 2;
};
const NEAREST_MARGIN = 1.4;
/** 500 km², in the projection's units (radians on the unit sphere, squared). */
const SIZEABLE_PART = 500 / (6371 * 6371);
const MARKER_BELOW = 8;
const MARKER_RADIUS = 9;

/**
 * A local map: shapes in a Lambert azimuthal projection centred on `centre`, framed `halfSpan` (radians
 * on the unit sphere, ~6,371 km per radian) either side of it in the shorter direction. Shapes beyond
 * the frame are dropped; the SVG viewport clips the rest. Returns one path per shape (empty if unseen),
 * plus a projector for markers.
 */
export const localScene = (
  centre: Point,
  halfSpan: number,
  shapes: RegionGeometry[],
  width: number,
  height: number,
): { paths: string[]; toScreen: (point: Point) => [number, number] } => {
  const project = lambertAzimuthal(centre.lng, centre.lat);
  const scale = Math.min(width, height) / (2 * halfSpan);
  const toXY = (lng: number, lat: number): [number, number] => {
    const [x, y] = project(lng, lat);
    return [width / 2 + x * scale, height / 2 - y * scale];
  };
  const rad = Math.PI / 180;
  const sin0 = Math.sin(centre.lat * rad);
  const cos0 = Math.cos(centre.lat * rad);
  /** Cosine of the angular distance from the centre (negative: on the far hemisphere). */
  const cosC = (lng: number, lat: number): number =>
    sin0 * Math.sin(lat * rad) + cos0 * Math.cos(lat * rad) * Math.cos((lng - centre.lng) * rad);
  const RIM = Math.SQRT2; // Lambert radius of the 90° circle, far beyond any frame (halfSpan ≤ 0.9)
  const margin = Math.max(width, height);
  const paths = shapes.map((geometry) => {
    const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
    let d = '';
    for (const ring of polygons.flat()) {
      // Far-hemisphere rings can't reach the frame, and near the antipode the projection turns them
      // inside out (a reversed ring that cancels the land fill: Gate 3, R1-1). Drop those; for rings
      // that cross the 90° circle, pull the far points onto it, so the ring stays closed and the right
      // way round.
      const near = ring.map(([lng, lat]) => cosC(lng, lat));
      if (near.every((c) => c < 0)) continue;
      const pts = ring.map(([lng, lat], i): [number, number] => {
        if (near[i] >= 0) return toXY(lng, lat);
        const [x, y] = project(lng, lat);
        const n = Math.hypot(x, y) || 1;
        return [width / 2 + (x / n) * RIM * scale, height / 2 - (y / n) * RIM * scale];
      });
      // Skip rings wholly off the frame (cheap test on their box).
      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      for (const [x, y] of pts) {
        minX = Math.min(minX, x);
        maxX = Math.max(maxX, x);
        minY = Math.min(minY, y);
        maxY = Math.max(maxY, y);
      }
      if (maxX < 0 || minX > width || maxY < 0 || minY > height || maxX - minX > margin * 40) continue;
      d += pts.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join('') + 'Z';
    }
    return d;
  });
  return { paths, toScreen: (point) => toXY(point.lng, point.lat) };
};

export const haversineDistanceKm = (a: Point, b: Point): number => {
  const toRadians = (value: number): number => (value * Math.PI) / 180;

  const dLat = toRadians(b.lat - a.lat);
  const dLng = toRadians(b.lng - a.lng);
  const lat1 = toRadians(a.lat);
  const lat2 = toRadians(b.lat);

  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));

  return EARTH_RADIUS_KM * c;
};

const pointOnSegment = (
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  epsilon = 1e-9,
): boolean => {
  const cross = (py - y1) * (x2 - x1) - (px - x1) * (y2 - y1);
  if (Math.abs(cross) > epsilon) {
    return false;
  }

  const dot = (px - x1) * (px - x2) + (py - y1) * (py - y2);
  return dot <= epsilon;
};

const ringContainsPoint = (
  ring: Ring,
  pointLng: number,
  pointLat: number,
  mapLng: (lng: number) => number,
): boolean => {
  if (ring.length < 3) {
    return false;
  }

  let inside = false;

  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const x1 = mapLng(ring[j][0]);
    const y1 = ring[j][1];
    const x2 = mapLng(ring[i][0]);
    const y2 = ring[i][1];

    if (pointOnSegment(pointLng, pointLat, x1, y1, x2, y2)) {
      return true;
    }

    const crossesRay = (y1 > pointLat) !== (y2 > pointLat);
    if (!crossesRay) {
      continue;
    }

    const xIntersect = ((x2 - x1) * (pointLat - y1)) / (y2 - y1) + x1;
    if (pointLng < xIntersect) {
      inside = !inside;
    }
  }

  return inside;
};

const polygonContainsPoint = (
  polygon: number[][][],
  pointLng: number,
  pointLat: number,
  mapLng: (lng: number) => number,
): boolean => {
  const rings = polygon as Ring[];
  if (rings.length === 0) {
    return false;
  }

  if (!ringContainsPoint(rings[0], pointLng, pointLat, mapLng)) {
    return false;
  }

  for (let i = 1; i < rings.length; i += 1) {
    if (ringContainsPoint(rings[i], pointLng, pointLat, mapLng)) {
      return false;
    }
  }

  return true;
};

/** True if an outer-ring edge jumps more than 180° of longitude, i.e. the ring is drawn across ±180°. */
const crossesAntimeridian = (polygon: number[][][]): boolean => {
  const ring = polygon[0] ?? [];
  for (let i = 1; i < ring.length; i += 1) {
    if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) {
      return true;
    }
  }
  return false;
};

/**
 * Points along the shortest route over the globe from `a` to `b` (a great circle), `steps` + 1 of them, both ends
 * included: a flight's line (Capital Flight's reveal).
 */
export const greatCirclePoints = (a: Point, b: Point, steps = 48): Point[] => {
  const rad = Math.PI / 180;
  const toXyz = ({ lat, lng }: Point): [number, number, number] => [
    Math.cos(lat * rad) * Math.cos(lng * rad),
    Math.cos(lat * rad) * Math.sin(lng * rad),
    Math.sin(lat * rad),
  ];
  const [p, q] = [toXyz(a), toXyz(b)];
  const angle = Math.acos(Math.max(-1, Math.min(1, p[0] * q[0] + p[1] * q[1] + p[2] * q[2])));
  if (angle < 1e-9) return [a, b];
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const [wa, wb] = [Math.sin((1 - t) * angle) / Math.sin(angle), Math.sin(t * angle) / Math.sin(angle)];
    const [x, y, z] = [0, 1, 2].map((k) => wa * p[k] + wb * q[k]);
    return { lat: Math.atan2(z, Math.hypot(x, y)) / rad, lng: Math.atan2(y, x) / rad };
  });
};

/** Halfway along the shortest route from `a` to `b`. */
export const midpointOf = (a: Point, b: Point): Point => {
  const points = greatCirclePoints(a, b, 2);
  return points[Math.floor(points.length / 2)];
};

export const isPointInsideGeometry = (point: Point, geometry: RegionGeometry): boolean => {
  const polygons =
    geometry.type === 'Polygon'
      ? [geometry.coordinates as number[][][]]
      : (geometry.coordinates as number[][][][]);

  const transforms: Array<(lng: number) => number> = [
    (lng) => lng,
    (lng) => (lng < 0 ? lng + 360 : lng),
    (lng) => (lng > 0 ? lng - 360 : lng),
  ];

  for (const [index, transform] of transforms.entries()) {
    const base = transform(point.lng);
    const pointLngCandidates = [base, base + 360, base - 360];

    for (const polygon of polygons) {
      // The ±360 re-mappings exist only for rings that cross the antimeridian. Applied to a ring that
      // straddles the prime meridian (Mali, France, the UK…) they tear it into a band around the whole
      // globe, which used to put a pin in Thailand "inside" Mali.
      if (index > 0 && !crossesAntimeridian(polygon)) {
        continue;
      }
      for (const pointLng of pointLngCandidates) {
        if (polygonContainsPoint(polygon, pointLng, point.lat, transform)) {
          return true;
        }
      }
    }
  }

  return false;
};

// Backward-compatible export used by older modules.
export const isPointInsideCountryGeometry = isPointInsideGeometry;

const toPlanarKm = (lng: number, lat: number, refLatRad: number): { x: number; y: number } => ({
  x: (lng * Math.PI * EARTH_RADIUS_KM * Math.cos(refLatRad)) / 180,
  y: (lat * Math.PI * EARTH_RADIUS_KM) / 180,
});

/** A difference in longitude, the short way round: −180 to 180. */
const wrapLng = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

/**
 * Longitudes are taken relative to the point, the short way round, so a border just across the antimeridian is
 * near, not the whole world away (audit C-01, 13 Dec 2026: a pin 0.05° from Tuvalu, across ±180°, measured
 * 39,160 km). The segment's far end follows its near end, so a segment that itself crosses ±180° stays short.
 */
const distanceToSegmentKm = (point: Point, a: LonLat, b: LonLat): number => {
  const refLatRad = (point.lat * Math.PI) / 180;

  const aLng = wrapLng(a[0] - point.lng);
  const bLng = aLng + wrapLng(b[0] - a[0]);
  const p = toPlanarKm(0, point.lat, refLatRad);
  const p1 = toPlanarKm(aLng, a[1], refLatRad);
  const p2 = toPlanarKm(bLng, b[1], refLatRad);

  const dx = p2.x - p1.x;
  const dy = p2.y - p1.y;

  if (Math.abs(dx) < 1e-12 && Math.abs(dy) < 1e-12) {
    const ddx = p.x - p1.x;
    const ddy = p.y - p1.y;
    return Math.sqrt(ddx * ddx + ddy * ddy);
  }

  const t = Math.max(0, Math.min(1, ((p.x - p1.x) * dx + (p.y - p1.y) * dy) / (dx * dx + dy * dy)));
  const projX = p1.x + t * dx;
  const projY = p1.y + t * dy;

  const ddx = p.x - projX;
  const ddy = p.y - projY;
  return Math.sqrt(ddx * ddx + ddy * ddy);
};

export const distanceToGeometryKm = (point: Point, geometry: RegionGeometry): number => {
  let minDistance = Number.POSITIVE_INFINITY;

  forEachRing(geometry, (ring) => {
    if (ring.length === 0) {
      return;
    }

    for (let i = 0; i < ring.length; i += 1) {
      const a = ring[i];
      const b = ring[(i + 1) % ring.length];
      if (!a || !b) {
        continue;
      }

      const distance = distanceToSegmentKm(point, a, b);
      minDistance = Math.min(minDistance, distance);
    }
  });

  return Number.isFinite(minDistance) ? minDistance : Number.POSITIVE_INFINITY;
};

/**
 * A point well inside the shape, for labels and camera targets. Uses the given point when it is
 * already inside; otherwise (crescent shapes such as Gansu, whose centroid lies in Qinghai) a grid
 * search over the largest polygon for the inside point farthest from the border.
 */
export const interiorPoint = (geometry: RegionGeometry, preferred: Point): Point => {
  if (isPointInsideGeometry(preferred, geometry)) {
    return preferred;
  }
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  const largest = polygons.reduce((best, polygon) => (sinusoidalAreaKm2(polygon[0] as Ring) > sinusoidalAreaKm2(best[0] as Ring) ? polygon : best));
  const box = ringBox(largest[0] as Ring);
  const largestGeometry: RegionGeometry = { type: 'Polygon', coordinates: largest };
  const steps = 32;
  let best: Point = preferred;
  let bestDepth = -1;
  for (let i = 1; i < steps; i += 1) {
    for (let j = 1; j < steps; j += 1) {
      const candidate = {
        lng: box.minLng + ((box.maxLng - box.minLng) * i) / steps,
        lat: box.minLat + ((box.maxLat - box.minLat) * j) / steps,
      };
      if (!isPointInsideGeometry(candidate, largestGeometry)) continue;
      const depth = distanceToGeometryKm(candidate, largestGeometry);
      if (depth > bestDepth) {
        bestDepth = depth;
        best = candidate;
      }
    }
  }
  return best;
};

/**
 * China's map games (Quick Pick, Characters) lay the answer card over the map's foot, or its top for a place
 * that reaches the south, so the revealed place stays in view. Decided by how far south the place reaches,
 * not its label point: Tibet's label is at 31° N but it runs down to 27° N, under a foot card.
 */
export const chinaDockAtTop = (geometry: RegionGeometry): boolean => geometryBounds(geometry).minLat < 30;
