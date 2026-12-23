// Where the sun is, and what Home's globe shows of it (src/lib/sun.ts). Run by scripts/run-tests.ts.
import { orthographic } from '../../src/lib/projection.ts';
import { daylightView, nightPath, subsolar } from '../../src/lib/sun.ts';
import { FIELD_OF_VIEW, LIT_ALTITUDE } from '../../src/screens/heroGlobeScene.ts';
import { TestCase, assert } from './harness.ts';

const RAD = Math.PI / 180;
const near = (actual: number, expected: number, within: number, what: string): void =>
  assert(Math.abs(actual - expected) <= within, `${what}: ${actual.toFixed(2)}, expected ${expected} (within ${within})`);
/** The sun's height over a place, as the cosine of the angle between them: above zero is day. */
const sunUp = (sun: { lat: number; lng: number }, lng: number, lat: number): number =>
  Math.sin(sun.lat * RAD) * Math.sin(lat * RAD) + Math.cos(sun.lat * RAD) * Math.cos(lat * RAD) * Math.cos((sun.lng - lng) * RAD);
/** The points of a drawn path, and the area they enclose. */
const points = (d: string): Array<[number, number]> => [...d.matchAll(/[ML](-?[\d.]+) (-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const area = (d: string): number => {
  const p = points(d);
  let sum = 0;
  for (let i = 0; i < p.length; i += 1) sum += p[i][0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * p[i][1];
  return Math.abs(sum) / 2;
};

export const sunTests: TestCase[] = [
  {
    name: 'The sun: overhead at the tropics on the solstices and at the equator on the equinoxes; noon follows the clock, put right by the equation of time',
    run: () => {
      near(subsolar(new Date('2026-12-21T20:50:00Z')).lat, -23.44, 0.15, 'December solstice');
      near(subsolar(new Date('2026-06-21T08:25:00Z')).lat, 23.44, 0.15, 'June solstice');
      // Half a degree is the short series' worst, at the equinoxes, when the sun crosses 0.4° of latitude a day: a
      // pixel and a half on the largest globe.
      near(subsolar(new Date('2026-03-20T14:46:00Z')).lat, 0, 0.5, 'March equinox');
      near(subsolar(new Date('2026-09-23T00:05:00Z')).lat, 0, 0.5, 'September equinox');
      // At 12:00 UTC the sun is over Greenwich, but for the minutes it runs fast or slow: none in mid April, 16 fast
      // in early November (4° further west), 14 slow in mid February (3.5° further east).
      near(subsolar(new Date('2026-04-15T12:00:00Z')).lng, 0, 0.3, '15 April, noon');
      near(subsolar(new Date('2026-11-03T12:00:00Z')).lng, -4.1, 0.3, '3 November, noon');
      near(subsolar(new Date('2026-02-11T12:00:00Z')).lng, 3.55, 0.3, '11 February, noon');
      // It goes west 15° an hour, and the answer stays between -180 and 180.
      near(subsolar(new Date('2026-04-15T18:00:00Z')).lng, -90, 0.3, '18:00');
      near(subsolar(new Date('2026-04-15T06:00:00Z')).lng, 90, 0.3, '06:00');
      for (let hour = 0; hour < 24; hour += 1) {
        const { lng, lat } = subsolar(new Date(Date.UTC(2027, 0, 1, hour, 30)));
        assert(lng >= -180 && lng <= 180 && Math.abs(lat) < 23.5, `1 January, ${hour}:30: ${lng}, ${lat}`);
      }
    },
  },
  {
    name: 'Home’s opening view (WM, 23 Dec 2026): the middle of it is in daylight at every hour of the year, and it is never the open Pacific',
    run: () => {
      for (const month of [0, 2, 5, 8, 11]) {
        for (let quarter = 0; quarter < 96; quarter += 1) {
          const at = new Date(Date.UTC(2027, month, 21, 0, quarter * 15));
          const sun = subsolar(at);
          const [lng, lat] = daylightView(sun, 22);
          assert(lat === 22 && lng >= -180 && lng <= 180, `${at.toISOString()}: ${lng}, ${lat}`);
          // The sun is at least 15° up at the middle of the picture, and far higher at most hours.
          assert(sunUp(sun, lng, lat) > 0.25, `${at.toISOString()}: the middle of the view (${lng.toFixed(0)}°) is not in daylight`);
          const east = (lng + 360) % 360;
          assert(!(east > 140 && east < 250), `${at.toISOString()}: the view is of the open Pacific (${lng.toFixed(0)}°)`);
        }
      }
      // Dusk is at its eastern side: 35° east of the middle of the view, on the equator, the sun is going down.
      const sun = subsolar(new Date('2026-03-20T12:00:00Z'));
      const [lng] = daylightView(sun, 0);
      near(sunUp(sun, lng + 35, 0), 0, 0.02, 'the line of dusk');
    },
  },
  {
    name: 'The drawn globe’s night side: nothing with the sun in front, the whole disc with it behind, half with it at the rim',
    run: () => {
      const SIZE = 320;
      const R = 152;
      const disc = Math.PI * R * R;
      const project = orthographic(15, 22);
      near(area(nightPath(project, { lng: 15, lat: 22 }, SIZE, R)) / disc, 0, 0.01, 'sun straight in front');
      near(area(nightPath(project, { lng: -165, lat: -22 }, SIZE, R)) / disc, 1, 0.01, 'sun straight behind');
      near(area(nightPath(project, { lng: 105, lat: 0 }, SIZE, R)) / disc, 0.5, 0.01, 'sun at the eastern rim');
      // Seen from over the equator with the sun 60° to the east: the night is the western rim, as far in as half way
      // to the middle, a quarter of the disc. Every point of it is on the disc.
      const d = nightPath(orthographic(15, 0), { lng: 75, lat: 0 }, SIZE, R);
      assert(d.startsWith('M') && d.endsWith('Z'), 'a closed path');
      for (const [x, y] of points(d)) assert(Math.hypot(x - SIZE / 2, y - SIZE / 2) <= R + 0.2, `off the disc: ${x}, ${y}`);
      near(area(d) / disc, 0.25, 0.01, 'sun 60° to the east');
      const xs = points(d).map(([x]) => x);
      near(Math.min(...xs), SIZE / 2 - R, 0.2, 'the night reaches the western rim');
      near(Math.max(...xs), SIZE / 2, 0.2, 'and no further east than the poles');
      const mid = points(d).filter(([, y]) => Math.abs(y - SIZE / 2) < 0.2).map(([x]) => x);
      near(Math.max(...mid), SIZE / 2 - R / 2, 0.5, 'on the equator, half way from the rim to the middle');
      // Drawn past the rim for a drawing that blurs it (HeroGlobe.tsx): the rim side is that much further out, and
      // the line between day and night has not moved.
      const wide = nightPath(orthographic(15, 0), { lng: 75, lat: 0 }, SIZE, R, 1.25);
      near(Math.min(...points(wide).map(([x]) => x)), SIZE / 2 - R * 1.25, 0.2, 'the rim side, a quarter further out');
      const wideMid = points(wide).filter(([, y]) => Math.abs(y - SIZE / 2) < 0.2).map(([x]) => x);
      near(Math.max(...wideMid), SIZE / 2 - R / 2, 0.5, 'the line between day and night, where it was');
    },
  },
  {
    name: 'Home’s 3D globe stands where its disc is 95% of the picture across, the size of the drawn stand-in’s, so one rim fits both',
    run: () => {
      near(Math.tan(Math.asin(1 / (1 + LIT_ALTITUDE))) / Math.tan((FIELD_OF_VIEW / 2) * RAD), 152 / 160, 0.002, 'the disc, as a share of the picture');
    },
  },
];
