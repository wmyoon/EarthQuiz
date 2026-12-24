// How the 3D globes zoom (src/surfaces/globeCamera.ts), checked against three.js's own camera. Run by scripts/run-tests.ts.
import type { GlobeMethods } from 'react-globe.gl';
import { PerspectiveCamera, Vector3 } from 'three';
import { closestAltitude, fillWindow, followFinger, heightOf, MAX_ALTITUDE, MIN_ALTITUDE, placeAt, showBoth, turnedTo, View, wholeGlobeAltitude } from '../../src/surfaces/globeCamera.ts';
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

/** What the library keeps of a globe in a window of this size, once the window is filled (fillWindow). */
const inWindow = (clientWidth: number, clientHeight: number, view: View) => {
  const camera = new PerspectiveCamera(50, clientWidth / clientHeight, 0.01, 100);
  camera.position.copy(position(view, view.altitude));
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld();
  const controls = { rotateSpeed: 0, dampingFactor: 0, addEventListener: () => undefined, removeEventListener: () => undefined };
  const globe = { camera: () => camera, controls: () => controls, renderer: () => ({ domElement: { clientWidth, clientHeight } }), pointOfView: () => view };
  fillWindow(globe as unknown as GlobeMethods);
  return { camera, controls, globe: globe as unknown as GlobeMethods };
};

export const globeCameraTests: TestCase[] = [
  {
    // The picture stopped at a square: on a tall phone the land ended in a hard line, an empty strip above it (24 Dec 2026).
    name: 'Globe: a window higher than it is wide shows more above and below, with the globe as big and as quick under a finger',
    run: () => {
      const view = { lat: 20, lng: 10, altitude: 1.6 };
      const inPx = (place: Point, width: number, height: number): Vector3 =>
        position(place).project(inWindow(width, height, view).camera).multiply(new Vector3(width / 2, height / 2, 1));
      for (const [width, height] of [[366, 461], [366, 641], [320, 657], [456, 1163]]) {
        for (const place of [{ lat: 20, lng: 10 }, { lat: -3, lng: 23 }, { lat: 60, lng: 25 }, { lat: 15, lng: -20 }]) {
          const [here, square] = [inPx(place, width, height), inPx(place, width, width)];
          assert(Math.hypot(here.x - square.x, here.y - square.y) < 1e-6, `${place.lat}, ${place.lng} in ${width}×${height} is where it is in a square`);
        }
        // How far a drag of a pixel turns it, as three's controls reckon it.
        for (const altitude of [0.2, 0.7, 1.6]) {
          const turn = (high: number): number => {
            const { globe, controls } = inWindow(width, high, { ...view, altitude });
            followFinger(globe);
            return (2 * Math.PI * controls.rotateSpeed) / high;
          };
          assert(Math.abs(turn(height) / turn(width) - 1) < 1e-9, `a drag at ${altitude} in ${width}×${height} turns it as far as in a square`);
          // Close in, by as much as the ground under the finger moves.
          if (altitude === 0.2) assert(Math.abs(turn(height) / ((2 * EDGE * altitude) / width) - 1) < 1e-9, 'and the ground keeps pace with the finger');
        }
      }
      const { camera } = inWindow(456, 300, view);
      assert(Math.abs(camera.fov - 50) < 1e-9, 'a window wider than it is high is the library’s own');
    },
  },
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
    // The pin stands 32 px up from its place, and lost its head on a small phone when it was north of the answer; and of
    // DR Congo only the north was above the card (24 Dec 2026).
    name: 'Globe: after an answer the whole pin and the whole right place are in view above the card, or the place alone is asked for',
    run: () => {
      let [same, back, part, alone] = [0, 0, 0, 0];
      // The window's height, its shorter side, and what the card leaves in view: an iPhone SE's, then taller phones'.
      for (const [frame, side, seen] of [[345, 345, 134], [345, 345, 159], [345, 345, 181], [461, 366, 297], [641, 366, 477], [657, 320, 493]]) {
        const inView = Math.max(0.4, seen / frame); // as Globe3D has it
        const lift = (1 - inView) / 2;
        for (const pin of [{ lat: 58, lng: 29 }, { lat: 49, lng: 20 }, { lat: 20, lng: 10 }, { lat: -40, lng: 25 }, { lat: -25, lng: 20 }, { lat: -15, lng: -60 }]) {
          // Where Egypt, South Africa, Kazakhstan, Mali, DR Congo and Chile are, a small place, and one from pole to pole, near enough.
          for (const [lat, lng, south, north] of [[26, 30, 22, 32], [-29, 24, -35, -22], [48, 67, 41, 55], [17, -4, 10, 25], [-3, 23, -13, 5], [-24, -69, -54, -18], [57, 31, 56, 58], [0, 20, -70, 70]]) {
            const place = { lat, lng, south, north };
            const apart = Math.hypot(pin.lat - place.lat, pin.lng - place.lng);
            const view = { lat: (pin.lat + place.lat) / 2, lng: (pin.lng + place.lng) / 2, altitude: Math.min(MAX_ALTITUDE, Math.max(0.3, (apart * Math.max(1, 0.6 / inView)) / 28)), lift };
            for (const point of [pin, place]) assert(Math.abs(heightOf(point, view) - inPicture(point, view, 1).y / 2) < 1e-9, 'the height three.js draws it at');
            const shown = showBoth(pin, place, view, { frame, side, seen, head: 32 });
            if (!shown) {
              alone += 1;
              assert(seen < 200 && apart > 25, `${seen} px of view is enough for places ${apart.toFixed(0)}° apart`);
              continue;
            }
            assert(shown.altitude >= view.altitude && shown.altitude <= MAX_ALTITUDE, 'never closer, nor further than the globe goes');
            // From the window's top, in px, once the picture has slid up.
            const down = (point: Point): number => (0.5 - shown.lift) * frame - (inPicture(point, shown, 1).y / 2) * side;
            const [tip, right] = [pin, place].map(down);
            const where = `the pin at ${tip.toFixed(0)} and the place at ${right.toFixed(0)}, of ${seen} px in view`;
            assert(tip - 32 >= 5.9 && tip <= seen - 5.9, `the whole pin: ${where}`);
            assert(right >= 11.9 && right <= seen - 11.9, `the place: ${where}`);
            const ends = [north, south].map((end) => down({ lat: end, lng }));
            if (ends.every((end) => end >= 3.9 && end <= seen - 3.9)) {
              if (shown === view) same += 1;
              else back += 1;
            } else {
              part += 1;
              assert(north - south > 100 || (seen < 200 && (apart > 25 || north - south > 20)), `all of the place, from ${south}° to ${north}°, ${ends.map(Math.round).join(' to ')} of ${seen} px in view`);
            }
          }
        }
      }
      assert(same > 10 && back > 10 && part > 3 && alone > 5, `all four come up: ${same} as they were, ${back} from further back, ${part} the place's middle, ${alone} the place alone`);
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
