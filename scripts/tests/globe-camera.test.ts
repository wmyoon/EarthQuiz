// How the 3D globes zoom (src/surfaces/globeCamera.ts), checked against three.js's own camera. Run by scripts/run-tests.ts.
import { PerspectiveCamera, Vector3 } from 'three';
import { closestAltitude, heightOf, MAX_ALTITUDE, MIN_ALTITUDE, placeAt, showBoth, turnedTo, View, wholeGlobeAltitude } from '../../src/surfaces/globeCamera.ts';
import { Point } from '../../src/types.ts';
import { TestCase, assert } from './harness.ts';

const RAD = Math.PI / 180;
const EDGE = Math.tan(25 * RAD); // the globes' camera sees 50° from top to bottom

/** Where three-globe has a place, with the globe's radius as 1. */
const position = ({ lat, lng }: Point, altitude = 0): Vector3 =>
  new Vector3().setFromSphericalCoords(1 + altitude, (90 - lat) * RAD, lng * RAD);
/** Where a place is in the picture, from its middle to its edges: -1 to 1. */
const inPicture = (place: Point, view: View, aspect: number): Vector3 => {
  const camera = new PerspectiveCamera(50, aspect, 0.01, 100);
  camera.position.copy(position(view, view.altitude));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  return position(place).project(camera);
};

export const globeCameraTests: TestCase[] = [
  {
    name: 'Globe: zooming keeps the place under the fingers there',
    run: () => {
      const aspect = 366 / 174;
      let checked = 0;
      for (const [lat, lng] of [[0, 0], [45, 10], [-35, 150], [20, 179], [70, -100], [-80, 40], [86, 0]]) {
        for (const [across, up] of [[0, 0], [0.2, 0.1], [-0.3, 0.5], [0.1, -0.7], [0.35, 0], [0, 0.75]]) {
          const [x, y] = [across * EDGE * aspect, up * EDGE];
          let view: View = { lat, lng, altitude: 1.8 };
          const place = placeAt(x, y, view);
          assert(place, `${across}, ${up} is on the globe`);
          // In, and out again. As the camera moves, so does the view it moves from.
          for (const altitude of [1.5, 1.1, 0.7, 0.4, 0.2, 0.1, 0.06, 0.15, 0.6, 1.8]) {
            const next: View | null = turnedTo(place, x, y, { ...view, altitude });
            assert(next, 'still on the globe');
            view = next;
            if (Math.abs(view.lat) === 89) continue; // it stops short of the pole, and the place slips a little
            const at = inPicture(place, view, aspect);
            assert(Math.hypot(at.x - across, at.y - up) < 1e-6, `from ${lat}, ${lng} the place at ${across}, ${up} went to ${at.x.toFixed(3)}, ${at.y.toFixed(3)} at altitude ${altitude}`);
            checked += 1;
          }
          if (Math.abs(view.lat) !== 89) assert(Math.abs(view.lat - lat) < 1e-6 && Math.abs(Math.cos((view.lng - lng) * RAD) - 1) < 1e-9, 'out again, the view is the one it began with');
        }
      }
      assert(checked > 350, `${checked} views checked`);
    },
  },
  {
    name: 'Globe: a pinch beside the globe has no place to keep',
    run: () => {
      assert(placeAt(0.9 * EDGE * 2, 0, { lat: 10, lng: 20, altitude: 1.8 }) === null, 'off the globe');
      assert(turnedTo({ lat: 0, lng: 0 }, 0.9 * EDGE * 2, 0, { lat: 10, lng: 20, altitude: 1.8 }) === null, 'and nowhere to turn it to');
    },
  },
  {
    // The pin stands 32 px up from its place, and lost its head on a small phone when it was north of the answer (24 Dec 2026).
    name: 'Globe: after an answer the whole pin and the right place are in view above the card, or the place alone is asked for',
    run: () => {
      let [same, back, alone] = [0, 0, 0];
      // The window, the globe's picture in it, and what the card leaves in view: an iPhone SE's, then taller phones'.
      for (const [frame, picture, seen] of [[345, 344, 112], [345, 344, 134], [345, 344, 156], [461, 366, 250], [641, 366, 430]]) {
        const inView = Math.max(0.4, seen / frame); // as Globe3D has it
        const lift = (1 - inView) / 2;
        for (const pin of [{ lat: 58, lng: 29 }, { lat: 49, lng: 20 }, { lat: 20, lng: 10 }, { lat: -40, lng: 25 }]) {
          for (const place of [{ lat: 26, lng: 30 }, { lat: -29, lng: 24 }, { lat: 48, lng: 67 }, { lat: 15, lng: -5 }, { lat: 57, lng: 31 }]) {
            const apart = Math.hypot(pin.lat - place.lat, pin.lng - place.lng);
            const view = { lat: (pin.lat + place.lat) / 2, lng: (pin.lng + place.lng) / 2, altitude: Math.min(MAX_ALTITUDE, Math.max(0.3, (apart * Math.max(1, 0.6 / inView)) / 28)), lift };
            for (const point of [pin, place]) assert(Math.abs(heightOf(point, view) - inPicture(point, view, 1).y / 2) < 1e-9, 'the height three.js draws it at');
            const shown = showBoth(pin, place, view, { frame, picture, seen, head: 32 });
            if (!shown) {
              alone += 1;
              assert(seen < 200 && apart > 25, `${seen} px of view is enough for places ${apart.toFixed(0)}° apart`);
              continue;
            }
            if (shown === view) same += 1;
            else back += 1;
            assert(shown.altitude >= view.altitude && shown.altitude <= MAX_ALTITUDE, 'never closer, nor further than the globe goes');
            // From the window's top, in px, once the picture has slid up.
            const [tip, right] = [pin, place].map((point) => frame / 2 - (shown.lift + inPicture(point, shown, 1).y / 2) * picture);
            const where = `the pin at ${tip.toFixed(0)} and the place at ${right.toFixed(0)}, of ${seen} px in view`;
            assert(tip - 32 >= 5.9 && tip <= seen - 5.9, `the whole pin: ${where}`);
            assert(right >= 11.9 && right <= seen - 11.9, `the place: ${where}`);
          }
        }
      }
      assert(same > 10 && back > 10 && alone > 10, `all three come up: ${same} as they were, ${back} from further back, ${alone} the place alone`);
    },
  },
  {
    name: 'Globe: at its smallest the whole globe shows, as big as the window allows',
    run: () => {
      for (const [width, height] of [[366, 174], [351, 120], [400, 400], [456, 520], [456, 900]]) {
        const altitude = wholeGlobeAltitude(width, height);
        // The globe's edge, as a share of the window's shorter side: the tangent from the camera.
        const share = (Math.tan(Math.asin(1 / (1 + altitude))) / EDGE) * (height / Math.min(width, height));
        assert(Math.abs(share - 0.82) < 0.001, `${width}×${height}: ${share.toFixed(3)} of it`);
        assert(closestAltitude(height) <= MIN_ALTITUDE && closestAltitude(height) < altitude, 'and it can be zoomed in');
      }
    },
  },
];
