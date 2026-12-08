// The Play screen's still globe, drawn as the 3D globe's first frame looks (Trial A: the still stays
// until the 3D globe has drawn, then the 3D globe takes over without a jump). Same camera as the 3D
// globe (1.75 globe radii above the surface, 50° field of view), so the disc is the same size and
// the land is in the same place; the ocean is shaded as the 3D globe's lights shade it, and the
// atmosphere is the 3D globe's glow, worked out for each distance from the rim.
// All sizes are in the still's viewBox units (VIEW across).

/** The 3D globe's camera: this many globe radii above the surface. */
export const ALTITUDE = 1.75;
export const VIEW = 320;
const RAD = Math.PI / 180;
const D = 1 + ALTITUDE; // camera distance, in globe radii
const K = VIEW / 2 / Math.tan(25 * RAD); // vertical field of view 50°
/** Radius of the globe's disc. */
export const RIM = K / Math.sqrt(D * D - 1);
/** The land sits a little above the ocean (as in the 3D globe). */
const LAND = 1.004;
const ATMOSPHERE = 1.14;
/** Radius of the atmosphere's outer edge. */
export const HALO = K * Math.tan(Math.asin(ATMOSPHERE / D));

export type Project = (lng: number, lat: number, radius?: number) => [x: number, y: number, visible: boolean];

/** Projects onto the still as the 3D camera sees the globe from above (lng0, lat0). Points out of
 *  sight are pulled onto the rim, so a ring crossing it stays closed. */
export const perspective = (lng0: number, lat0: number): Project => {
  const sin0 = Math.sin(lat0 * RAD);
  const cos0 = Math.cos(lat0 * RAD);
  return (lng, lat, radius = LAND) => {
    const dl = (lng - lng0) * RAD;
    const sinP = Math.sin(lat * RAD);
    const cosP = Math.cos(lat * RAD);
    const x = cosP * Math.sin(dl);
    const y = cos0 * sinP - sin0 * cosP * Math.cos(dl);
    const z = sin0 * sinP + cos0 * cosP * Math.cos(dl);
    if (z > 1 / D) {
      const s = K / (D - radius * z);
      return [VIEW / 2 + radius * x * s, VIEW / 2 - radius * y * s, true];
    }
    const n = Math.hypot(x, y) || 1;
    return [VIEW / 2 + (RIM * x) / n, VIEW / 2 - (RIM * y) / n, false];
  };
};

/** The place under a point of the still, or null off the globe. */
export const perspectiveInvert = (lng0: number, lat0: number) => {
  const sin0 = Math.sin(lat0 * RAD);
  const cos0 = Math.cos(lat0 * RAD);
  return (sx: number, sy: number): [number, number] | null => {
    const dx = (sx - VIEW / 2) / K;
    const dy = (VIEW / 2 - sy) / K;
    const len = Math.hypot(dx, dy, 1);
    const [ux, uy, uz] = [dx / len, dy / len, -1 / len];
    // Camera at (0, 0, D) looking down −z; nearest hit on the unit sphere.
    const b = D * uz;
    const disc = b * b - (D * D - 1);
    if (disc < 0) return null;
    const t = -b - Math.sqrt(disc);
    const x = t * ux;
    const y = t * uy;
    const z = D + t * uz;
    const lat = Math.asin(Math.max(-1, Math.min(1, y * cos0 + z * sin0))) / RAD;
    let lng = lng0 + Math.atan2(x, z * cos0 - y * sin0) / RAD;
    lng = ((((lng + 180) % 360) + 360) % 360) - 180;
    return [lng, lat];
  };
};

// ---- colours, as the 3D globe's renderer works them out ----
type Rgb = [number, number, number];
const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number): number => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);
/** #rgb / #rrggbb / rgb() → 0–1 sRGB channels (other forms: null). */
const parse = (css: string): Rgb | null => {
  const hex = css.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join('') : hex[1];
    return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
  }
  const rgb = css.match(/^rgba?\(([^)]+)\)$/);
  if (rgb) return rgb[1].split(',').slice(0, 3).map((v) => Number(v.trim()) / 255) as Rgb;
  return null;
};
const css = ([r, g, b]: Rgb): string => `rgb(${[r, g, b].map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255)).join(' ')})`;

/** The ocean as lit by the 3D globe's lights: ambient 0xcccccc × π and a light from due north
 *  (0.6π), so it is darkest in the south and brightest under the pole. */
const oceanAt = (ocean: Rgb, sinLat: number): string => {
  const ambient = toLinear(0xcc / 255);
  const k = ambient + 0.6 * Math.max(0, sinLat);
  return css(ocean.map((c) => toSrgb(toLinear(c) * k)) as Rgb);
};

/** The atmosphere's colour (its shader writes the colour's linear values as they are) and how
 *  strong it is at each distance from the middle, from the rim out to its edge. */
export const halo = (atmosphereCss: string): { colour: string; stops: Array<[offset: number, opacity: number]> } => {
  const rgb = parse(atmosphereCss) ?? [246 / 255, 201 / 255, 168 / 255];
  const stops: Array<[number, number]> = [];
  for (let i = 0; i <= 12; i += 1) {
    const r = RIM + ((HALO - RIM) * i) / 12;
    const theta = Math.atan(r / K);
    const n = Math.sqrt(Math.max(0, 1 - ((D * Math.sin(theta)) / ATMOSPHERE) ** 2));
    stops.push([r / HALO, Math.min(1, (0.1 + n) ** 3.5)]);
  }
  return { colour: css(rgb.map(toLinear) as Rgb), stops };
};

/** The ocean disc as bands of latitude (5°), each its lit colour: south of the equator is one colour. */
export const oceanBands = (lng0: number, lat0: number, oceanCss: string): Array<{ d: string; fill: string }> => {
  const ocean = parse(oceanCss) ?? [0x1d / 255, 0x2b / 255, 0x3a / 255];
  const project = perspective(lng0, lat0);
  const disc = `M${VIEW / 2 - RIM} ${VIEW / 2}a${RIM} ${RIM} 0 1 0 ${2 * RIM} 0a${RIM} ${RIM} 0 1 0 ${-2 * RIM} 0Z`;
  const bands = [{ d: disc, fill: oceanAt(ocean, 0) }];
  for (let lat = 0; lat < 90; lat += 5) {
    const fill = oceanAt(ocean, Math.sin((lat + 2.5) * RAD));
    let d = '';
    let any = false;
    for (let lng = -180; lng < 180; lng += 3) {
      const [x, y, visible] = project(lng, lat, 1);
      any ||= visible;
      d += `${d ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    }
    if (!any) {
      // Either the whole cap faces away (nothing to draw), or it covers everything in sight.
      if (!project(0, 90, 1)[2]) continue;
      d = disc;
    }
    bands.push({ d: `${d}Z`, fill });
  }
  return bands;
};
