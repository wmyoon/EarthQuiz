// Where the sun is, for Home's globe: lit as the Earth is at that moment (WM, 22 Dec 2026).
import type { Point } from '../types';

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;

/**
 * The place the sun is straight above at a moment. From the short series NOAA gives for the sun's declination and
 * the equation of time: right to half a degree at worst, which on a globe a few hundred pixels wide is a pixel or two.
 */
export const subsolar = (at: Date): Point => {
  const days = (at.getTime() - Date.UTC(at.getUTCFullYear(), 0, 1)) / DAY_MS; // since 1 January, 00:00 UTC
  const g = ((2 * Math.PI) / 365) * (days - 0.5);
  const declination =
    0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g);
  /** Minutes by which the sun runs ahead of the clock. */
  const ahead = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const utcHours = (((at.getTime() % DAY_MS) + DAY_MS) % DAY_MS) / 3_600_000;
  // Noon by the sun is where the clock, put right by those minutes, reads twelve.
  const lng = 15 * (12 - utcHours - ahead / 60);
  return { lat: declination / RAD, lng: ((((lng + 180) % 360) + 360) % 360) - 180 };
};

/** How far east of the sun the opening view looks: the line of dusk is then about a third of the way in from the right. */
const EAST_OF_SUN = 55;

/** The open Pacific, as degrees east: from 140° east round to 110° west. A view centred there is mostly water. */
const PACIFIC: [number, number] = [140, 250];
/** So for those hours the view is of East Asia and Australia instead, in their morning. */
const WEST_OF_PACIFIC = 135;

/**
 * A view of the globe with the day in it, at this latitude: most of it daylight, and dusk coming on at its eastern
 * side. A fixed view would be all night for half of every day. It never opens on the open Pacific.
 */
export const daylightView = (sun: Point, lat: number): [number, number] => {
  const east = (((sun.lng + EAST_OF_SUN) % 360) + 360) % 360;
  const lng = east > PACIFIC[0] && east < PACIFIC[1] ? WEST_OF_PACIFIC : east;
  return [lng > 180 ? lng - 360 : lng, lat];
};

/**
 * The part of a drawn globe's disc where the sun is down, as an SVG path: the half of the rim that faces away from
 * the sun, closed by the line between day and night (half an ellipse, flatter the more the sun is in front).
 * `project` is the drawing's own orthographic projection; the disc has radius `r` at the middle of a `size` square.
 * `past` (1 or more) draws the rim side that many radii out: a drawing that blurs the shape and then cuts it to the
 * disc keeps the night at full strength right to the rim that way, and only the line between day and night is soft.
 */
export const nightPath = (project: (lng: number, lat: number) => [number, number, boolean], sun: Point, size: number, r: number, past = 1): string => {
  const [xs, ys, front] = project(sun.lng, sun.lat);
  const zs = (front ? 1 : -1) * Math.sqrt(Math.max(0, 1 - xs * xs - ys * ys));
  const towards = Math.atan2(ys, xs);
  const STEPS = 48;
  const points: Array<[number, number]> = [];
  for (let i = 0; i <= STEPS; i += 1) {
    const angle = towards + Math.PI / 2 + (Math.PI * i) / STEPS;
    points.push([past * Math.cos(angle), past * Math.sin(angle)]);
  }
  const along: [number, number] = [-Math.sin(towards), Math.cos(towards)];
  const across: [number, number] = [Math.cos(towards), Math.sin(towards)];
  for (let i = STEPS; i >= 0; i -= 1) {
    const phi = (Math.PI * i) / STEPS;
    const a = Math.cos(phi);
    const b = -Math.sin(phi) * zs;
    points.push([a * along[0] + b * across[0], a * along[1] + b * across[1]]);
  }
  return `${points.map(([x, y], i) => `${i ? 'L' : 'M'}${(size / 2 + r * x).toFixed(1)} ${(size / 2 - r * y).toFixed(1)}`).join('')}Z`;
};
