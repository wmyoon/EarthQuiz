// Map projections. Raw longitude/latitude must never be drawn as x/y: a degree of longitude shrinks
// with latitude (cos φ), so plotting degrees directly stretches shapes east–west (Norway 2.4×).
//
// - World map: Equal Earth (Šavrič, Patterson & Jenny 2018), an equal-area pseudocylindrical projection.
// - China map: Albers equal-area conic with standard parallels 25°N / 47°N, central meridian 105°E,
//   the conventional projection for maps of China.
// - Outline previews: Lambert azimuthal equal-area centred on the shape, so every outline is shown
//   with its true proportions wherever it is on the globe.
//
// Forward functions take degrees and return unitless planar coordinates with y pointing NORTH;
// callers flip y for SVG.

export type Projection = {
  forward: (lng: number, lat: number) => [number, number];
  inverse: (x: number, y: number) => [number, number] | null;
};

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

// --- Equal Earth -------------------------------------------------------------------------------
const A1 = 1.340264;
const A2 = -0.081106;
const A3 = 0.000893;
const A4 = 0.003796;
const M = Math.sqrt(3) / 2;

export const equalEarth: Projection = {
  forward: (lng, lat) => {
    const lambda = lng * RAD;
    const theta = Math.asin(M * Math.sin(lat * RAD));
    const t2 = theta * theta;
    const t6 = t2 * t2 * t2;
    const x = (lambda * Math.cos(theta)) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)));
    const y = theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2));
    return [x, y];
  },
  inverse: (x, y) => {
    let theta = y;
    for (let i = 0; i < 12; i += 1) {
      const t2 = theta * theta;
      const t6 = t2 * t2 * t2;
      const fy = theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2)) - y;
      const fpy = A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2);
      const delta = fy / fpy;
      theta -= delta;
      if (Math.abs(delta) < 1e-12) break;
    }
    const t2 = theta * theta;
    const t6 = t2 * t2 * t2;
    const lambda = (M * x * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2))) / Math.cos(theta);
    const s = Math.sin(theta) / M;
    if (Math.abs(lambda) > Math.PI + 1e-9 || Math.abs(s) > 1) {
      return null; // outside the map's outline
    }
    return [lambda * DEG, Math.asin(s) * DEG];
  },
};

// --- Albers equal-area conic -------------------------------------------------------------------
export const albers = (lng0: number, lat1: number, lat2: number, lat0 = 0): Projection => {
  const n = (Math.sin(lat1 * RAD) + Math.sin(lat2 * RAD)) / 2;
  const c = Math.cos(lat1 * RAD) ** 2 + 2 * n * Math.sin(lat1 * RAD);
  const rho0 = Math.sqrt(c - 2 * n * Math.sin(lat0 * RAD)) / n;
  return {
    forward: (lng, lat) => {
      const rho = Math.sqrt(c - 2 * n * Math.sin(lat * RAD)) / n;
      const theta = n * (lng - lng0) * RAD;
      return [rho * Math.sin(theta), rho0 - rho * Math.cos(theta)];
    },
    inverse: (x, y) => {
      const dy = rho0 - y;
      const rho = Math.sign(n) * Math.sqrt(x * x + dy * dy);
      const theta = Math.atan2(x * Math.sign(n), dy * Math.sign(n));
      const s = (c - rho * rho * n * n) / (2 * n);
      if (Math.abs(s) > 1) {
        return null;
      }
      return [lng0 + (theta / n) * DEG, Math.asin(s) * DEG];
    },
  };
};

export const chinaAlbers = albers(105, 25, 47);

// --- Lambert azimuthal equal-area (forward only; used for static outline previews) ----------------
export const lambertAzimuthal = (lng0: number, lat0: number): Projection['forward'] => {
  const sin0 = Math.sin(lat0 * RAD);
  const cos0 = Math.cos(lat0 * RAD);
  return (lng, lat) => {
    const dl = (lng - lng0) * RAD;
    const sinP = Math.sin(lat * RAD);
    const cosP = Math.cos(lat * RAD);
    const cosC = sin0 * sinP + cos0 * cosP * Math.cos(dl);
    const k = Math.sqrt(2 / Math.max(1e-12, 1 + cosC));
    return [k * cosP * Math.sin(dl), k * (cos0 * sinP - sin0 * cosP * Math.cos(dl))];
  };
};

// --- Orthographic (the globe seen from space; used for the static globe on the home screen) --------
/**
 * Returns [x, y, visible]: x/y on the unit disc (y north), `visible` false for the far hemisphere.
 * Not equal-area: only for showing the globe, never for measuring or picking.
 */
/**
 * Inverse of `orthographic`: a point on the unit disc (x right, y up) back to [lng, lat], or null
 * off the globe. Used to turn a tap on the static hero globe into a place (Phase 3c).
 */
export const orthographicInvert = (lng0: number, lat0: number): ((x: number, y: number) => [number, number] | null) => {
  const sin0 = Math.sin(lat0 * RAD);
  const cos0 = Math.cos(lat0 * RAD);
  return (x, y) => {
    const rho = Math.hypot(x, y);
    if (rho > 1) return null;
    if (rho === 0) return [lng0, lat0];
    const c = Math.asin(rho);
    const sinC = Math.sin(c);
    const cosC = Math.cos(c);
    const lat = Math.asin(cosC * sin0 + (y * sinC * cos0) / rho) / RAD;
    let lng = lng0 + Math.atan2(x * sinC, rho * cosC * cos0 - y * sinC * sin0) / RAD;
    lng = ((((lng + 180) % 360) + 360) % 360) - 180;
    return [lng, lat];
  };
};

export const orthographic = (lng0: number, lat0: number): ((lng: number, lat: number) => [number, number, boolean]) => {
  const sin0 = Math.sin(lat0 * RAD);
  const cos0 = Math.cos(lat0 * RAD);
  return (lng, lat) => {
    const dl = (lng - lng0) * RAD;
    const sinP = Math.sin(lat * RAD);
    const cosP = Math.cos(lat * RAD);
    const cosC = sin0 * sinP + cos0 * cosP * Math.cos(dl);
    return [cosP * Math.sin(dl), cos0 * sinP - sin0 * cosP * Math.cos(dl), cosC >= 0];
  };
};

/**
 * SVG path for a shape on an orthographic globe `size` px across with radius `r`: far-side rings are dropped and
 * points just over the horizon pulled onto the rim, so a ring crossing it stays closed. Points closer than
 * `minStep` px to the last are skipped. Shared by the Home and mini globes (audit M-01, 13 Dec 2026).
 */
export const orthographicPath = (
  geometry: { type: string; coordinates: unknown },
  project: (lng: number, lat: number) => [number, number, boolean],
  size: number,
  r: number,
  minStep = 0,
): string => {
  const polygons = geometry.type === 'Polygon' ? [geometry.coordinates as number[][][]] : (geometry.coordinates as number[][][][]);
  let d = '';
  for (const ring of polygons.flat()) {
    const points = ring.map(([lng, lat]) => project(lng, lat));
    if (!points.some(([, , visible]) => visible)) continue;
    let lastX = NaN;
    let lastY = NaN;
    let part = '';
    for (const [x0, y0, visible] of points) {
      const n = visible ? 1 : Math.hypot(x0, y0) || 1;
      const x = size / 2 + (r * x0) / n;
      const y = size / 2 - (r * y0) / n;
      if (Math.abs(x - lastX) < minStep && Math.abs(y - lastY) < minStep) continue;
      part += `${part ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
      lastX = x;
      lastY = y;
    }
    d += `${part}Z`;
  }
  return d;
};
