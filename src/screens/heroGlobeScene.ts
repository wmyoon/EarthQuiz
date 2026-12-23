// The Play screen's 3D globe, drawn with three.js directly (no react-globe.gl / globe.gl / three-globe),
// so Home loads only the parts of three.js it uses. It draws what the library drew for this globe, with
// the same numbers: a Phong ocean sphere under the library's two lights, the shared land mesh, the
// library's atmosphere shader, and the marked place as a short cylinder with rings spreading from it.
// The camera works as the library's did: a point of view of lat/lng/altitude, eased moves, and an idle
// spin with OrbitControls' damping. Only what Home uses is here: no dragging, zooming or hover.
import {
  AmbientLight,
  BackSide,
  BufferGeometry,
  CircleGeometry,
  PlaneGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  FrontSide,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  PerspectiveCamera,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  Spherical,
  Vector3,
  WebGLRenderer,
} from 'three';
import type { LandBuffers } from '../surfaces/landBuild';
import type { ScoreBand } from '../engine/scoring';
import { LAND_ALTITUDE, LandLayer } from '../surfaces/landMesh';
import { Point } from '../types';

/** three-globe's radius (the land mesh is built in these units). */
const R = 100;
/** Camera distance as the library's altitude: 1.75 globe radii above the surface. */
export const ALTITUDE = 1.75;
/** How much the camera sees from top to bottom, in degrees (the library's). */
export const FIELD_OF_VIEW = 50;
/**
 * Home's globe, lit as the Earth is now, stands closer: its disc is 95% of the picture's width, the size of the drawn
 * stand-in's (HeroGlobe.tsx), so the rim drawn round both fits both. tan(asin(1 / 2.469)) / tan(25°) = 0.95, with
 * 25° half of FIELD_OF_VIEW.
 */
export const LIT_ALTITUDE = 1.469;
/** How much of the night's colour is laid over the land and sea where the sun is down (.hero-night has the same). */
const NIGHT_OPACITY = 0.42;
const ATMOSPHERE_ALTITUDE = 0.14;
const SPIN_SPEED = 0.35; // OrbitControls.autoRotateSpeed
const DAMPING = 0.1; // globe.gl's OrbitControls.dampingFactor
const RING_MAX_DEG = 3.5;
const RING_SPEED_DEG_S = 1.6;
const RING_PERIOD_MS = 1400;
const RING_ALTITUDE = 1.5e-3;
const POINT_RADIUS_DEG = 0.5;
const POINT_ALTITUDE = 0.01;
const POINT_GROW_MS = 1000;
/**
 * A marked place of the day (Home, after the Daily): a flat disc lying on the globe, with an edge round it. In globe
 * radii. In the middle of the picture it is as large as the drawn stand-in's (4.5% of the disc's radius there; this
 * camera makes the near side 1.5 times larger than a flat drawing does), and a fifth of it is edge, as on board P16.
 */
const PLACE_RADIUS = 0.03;
const PLACE_EDGE = 0.2;
/** A Miss's cross, as parts of the mark's radius: each bar's length, and its width (the edge's own). */
const PLACE_CROSS = 1;

export type HeroColours = {
  ocean: string;
  land: string;
  context: string;
  line: string;
  atmosphere: string;
  ring: string;
  lit: string;
  night: string;
  /** A day's place, by the band of its answer: the mark's own colour and its edge's. */
  marks: Record<ScoreBand, { fill: string; edge: string }>;
};

const toXyz = (lat: number, lng: number, altitude = 0): Vector3 => {
  const phi = ((90 - lat) * Math.PI) / 180;
  const theta = ((90 - lng) * Math.PI) / 180;
  const r = R * (1 + altitude);
  return new Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta));
};
const toLatLng = ({ x, y, z }: Vector3): { lat: number; lng: number; altitude: number } => {
  const r = Math.hypot(x, y, z);
  const phi = Math.acos(y / r);
  const theta = Math.atan2(z, x);
  return { lat: 90 - (phi * 180) / Math.PI, lng: 90 - (theta * 180) / Math.PI - (theta < -Math.PI / 2 ? 360 : 0), altitude: r / R - 1 };
};

const cubicInOut = (t: number): number => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const quadInOut = (t: number): number => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

// three-globe's atmosphere (a glow on the inside of a slightly larger sphere), unchanged.
const GLOW_VERTEX = `
uniform float hollowRadius;
varying vec3 vVertexWorldPosition;
varying vec3 vVertexNormal;
varying float vCameraDistanceToObjCenter;
varying float vVertexAngularDistanceToHollowRadius;
void main() {
  vVertexNormal = normalize(normalMatrix * normal);
  vVertexWorldPosition = (modelMatrix * vec4(position, 1.0)).xyz;
  vec4 objCenterViewPosition = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
  vCameraDistanceToObjCenter = length(objCenterViewPosition);
  float edgeAngle = atan(hollowRadius / vCameraDistanceToObjCenter);
  float vertexAngle = acos(dot(normalize(modelViewMatrix * vec4(position, 1.0)), normalize(objCenterViewPosition)));
  vVertexAngularDistanceToHollowRadius = vertexAngle - edgeAngle;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const GLOW_FRAGMENT = `
uniform vec3 color;
uniform float coefficient;
uniform float power;
uniform float hollowRadius;
varying vec3 vVertexNormal;
varying vec3 vVertexWorldPosition;
varying float vCameraDistanceToObjCenter;
varying float vVertexAngularDistanceToHollowRadius;
void main() {
  if (vCameraDistanceToObjCenter < hollowRadius) discard;
  if (vVertexAngularDistanceToHollowRadius < 0.0) discard;
  vec3 worldCameraToVertex = vVertexWorldPosition - cameraPosition;
  vec3 viewCameraToVertex = normalize((viewMatrix * vec4(worldCameraToVertex, 0.0)).xyz);
  float intensity = pow(coefficient + dot(vVertexNormal, viewCameraToVertex), power);
  gl_FragColor = vec4(color, intensity);
}`;

// The night side: a shell over the land, dark where the sun is down. The edge is soft, as dusk is: full night once the
// sun is about seven degrees under the horizon, none from three degrees above it.
const NIGHT_VERTEX = `
varying vec3 vOut;
void main() {
  vOut = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const NIGHT_FRAGMENT = `
uniform vec3 sun;
uniform vec3 color;
uniform float opacity;
varying vec3 vOut;
void main() {
  float up = dot(normalize(vOut), sun);
  gl_FragColor = vec4(color, opacity * (1.0 - smoothstep(-0.12, 0.05, up)));
}`;

/** A unit circle as a line, starting at the top (three-globe's CircleLineGeometry). */
const circleLine = (segments: number): BufferGeometry => {
  const points: Vector3[] = [];
  for (let i = 0; i <= segments; i += 1) {
    const theta = (i / segments - 0.25) * Math.PI * 2;
    points.push(new Vector3(Math.cos(theta), Math.sin(theta), 0));
  }
  return new BufferGeometry().setFromPoints(points);
};

type Pov = { lat: number; lng: number; altitude: number };
type Marker = { lat: number; lng: number; alt: number; r: number };

export class HeroGlobeScene {
  readonly canvas: HTMLCanvasElement;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, 0.05, R * 500 * 2.5);
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly land: LandLayer;
  private frame = 0;
  private running = false;
  /** Asked to run (shown, tab visible). The loop itself rests while nothing moves (audit P-05, 13 Dec 2026). */
  private wanted = false;
  private last = 0;
  private spin = true;
  private spinDelta = 0;
  private readonly spherical = new Spherical();
  private move: { from: Pov; to: Pov; start: number; ms: number } | null = null;
  // The marked place.
  private readonly markerGroup = new Group();
  private readonly pointMesh: Mesh;
  private readonly ringGroup = new Group();
  private readonly ringGeometry = circleLine(64);
  private readonly ringMaterial: LineBasicMaterial;
  private rings: Array<{ line: Line; born: number }> = [];
  private nextRing = 0;
  private marker: Marker | null = null;
  private markerMove: { from: Marker; to: Marker; start: number } | null = null;
  /** Where the night shell is told the sun is (Home's lit globe only). */
  private readonly sunAt: Vector3 | null = null;
  // The day's places.
  private readonly placeGroup = new Group();
  private readonly placeGeometry = new CircleGeometry(1, 40);
  private readonly placeBar = new PlaneGeometry(1, 1);
  private readonly placeMaterials: Record<ScoreBand, { fill: MeshBasicMaterial; edge: MeshBasicMaterial }>;

  /** `lit`: Home's globe, with a night side placed by `setSun` and no glow round it (a rim is drawn there instead). */
  constructor(land: LandBuffers, private readonly colours: HeroColours, lit = false) {
    this.renderer = new WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.setClearColor(new Color('#000000'), 0);
    this.canvas = this.renderer.domElement;
    this.canvas.style.display = 'block';

    // globe.gl's lights.
    this.scene.add(new AmbientLight(0xcccccc, Math.PI), new DirectionalLight(0xffffff, 0.6 * Math.PI));

    const sphere = new SphereGeometry(R, 90, 45); // three-globe's globeCurvatureResolution 4°
    const oceanMaterial = new MeshPhongMaterial({ color: colours.ocean, shininess: 4 });
    this.scene.add(new Mesh(sphere, oceanMaterial));

    if (!lit) {
      const glowGeometry = new SphereGeometry(R * (1 + ATMOSPHERE_ALTITUDE), 90, 45);
      const glowMaterial = new ShaderMaterial({
        depthWrite: false,
        transparent: true,
        side: BackSide,
        vertexShader: GLOW_VERTEX,
        fragmentShader: GLOW_FRAGMENT,
        uniforms: {
          coefficient: { value: 0.1 },
          color: { value: new Color(colours.atmosphere) },
          power: { value: 3.5 },
          hollowRadius: { value: R },
        },
      });
      this.scene.add(new Mesh(glowGeometry, glowMaterial));
      this.disposables.push(glowGeometry, glowMaterial);
    }

    this.land = new LandLayer(land, () => colours.land, colours.line);
    this.scene.add(this.land.group);

    if (lit) {
      // At the land's own height, so its edge is the globe's edge. Only the faces towards the camera are drawn, and
      // drawn last without asking what is in front: that is the half of the globe in view, and nothing can flicker.
      this.sunAt = new Vector3(0, 0, 1);
      const nightGeometry = new SphereGeometry(R * (1 + LAND_ALTITUDE), 90, 45);
      const nightMaterial = new ShaderMaterial({
        depthTest: false,
        depthWrite: false,
        transparent: true,
        side: FrontSide,
        vertexShader: NIGHT_VERTEX,
        fragmentShader: NIGHT_FRAGMENT,
        uniforms: { sun: { value: this.sunAt }, color: { value: new Color(colours.night) }, opacity: { value: NIGHT_OPACITY } },
      });
      const night = new Mesh(nightGeometry, nightMaterial);
      night.renderOrder = 10;
      this.scene.add(night);
      this.disposables.push(nightGeometry, nightMaterial);
    }

    // The marked place: a short cylinder standing on the surface (three-globe's point).
    const pointGeometry = new CylinderGeometry(1, 1, 1, 12);
    pointGeometry.applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2));
    pointGeometry.applyMatrix4(new Matrix4().makeTranslation(0, 0, -0.5));
    const pointMaterial = new MeshLambertMaterial({ color: colours.ring });
    this.pointMesh = new Mesh(pointGeometry, pointMaterial);
    this.ringMaterial = new LineBasicMaterial({ color: colours.ring });
    this.markerGroup.add(this.pointMesh);
    this.scene.add(this.markerGroup, this.ringGroup);
    this.markerGroup.visible = false;
    this.ringGroup.visible = false;

    // The day's places: unlit, so each is the palette's own colour by day and by night, and drawn after the night
    // without asking what is in front. Only the side of a disc that faces out is drawn, which is to say only while
    // its place is on the half of the globe in view.
    const flat = { transparent: true, depthTest: false, depthWrite: false, side: FrontSide } as const;
    const pair = (band: ScoreBand): { fill: MeshBasicMaterial; edge: MeshBasicMaterial } => ({
      fill: new MeshBasicMaterial({ color: colours.marks[band].fill, ...flat }),
      edge: new MeshBasicMaterial({ color: colours.marks[band].edge, ...flat }),
    });
    this.placeMaterials = { great: pair('great'), good: pair('good'), close: pair('close'), miss: pair('miss') };
    this.scene.add(this.placeGroup);

    this.disposables.push(this.renderer, sphere, oceanMaterial, this.land, pointGeometry, pointMaterial, this.ringGeometry, this.ringMaterial, this.placeGeometry, this.placeBar);
    for (const { fill, edge } of Object.values(this.placeMaterials)) this.disposables.push(fill, edge);
  }

  setSize(size: number): void {
    this.renderer.setSize(size, size);
    this.camera.aspect = 1;
    this.camera.updateProjectionMatrix();
    this.render();
  }

  recolour(highlight: ReadonlySet<string>): void {
    const { context, lit, land } = this.colours;
    this.land.recolour((id, isContext) => (isContext ? context : highlight.has(id) ? lit : land));
    this.wake();
  }

  /** Where the camera looks from, as the library's pointOfView (eased over `ms`, cubic in-out). */
  pointOfView(to: Pov, ms: number): void {
    if (!ms) {
      this.move = null;
      this.place(to);
      this.wake();
      return;
    }
    const from = toLatLng(this.camera.position);
    // Never turn more than 180° of longitude.
    while (from.lng - to.lng > 180) from.lng -= 360;
    while (from.lng - to.lng < -180) from.lng += 360;
    this.move = { from, to, start: performance.now(), ms };
    this.wake();
  }

  setSpin(on: boolean): void {
    this.spin = on;
    this.wake();
  }

  /** The place the sun is over now: the night side is the half of the globe turned away from it. */
  setSun(point: Point): void {
    if (!this.sunAt) return;
    this.sunAt.copy(toXyz(point.lat, point.lng)).normalize();
    this.wake();
  }

  /**
   * The day's places (Home, after the Daily): a mark on each in its answer's band's colour, in the order given, a
   * later one over an earlier. A Miss is empty and has its square's cross, north up.
   */
  setPlaces(points: ReadonlyArray<Point & { band: ScoreBand }>): void {
    this.placeGroup.clear();
    points.forEach((point, i) => {
      const at = toXyz(point.lat, point.lng, LAND_ALTITUDE);
      const out = at.clone().multiplyScalar(2);
      const { fill, edge } = this.placeMaterials[point.band];
      const parts: Array<[MeshBasicMaterial, number]> = [
        [edge, PLACE_RADIUS * (1 + PLACE_EDGE / 2)],
        [fill, PLACE_RADIUS * (1 - PLACE_EDGE / 2)],
      ];
      parts.forEach(([material, radius], part) => {
        const disc = new Mesh(this.placeGeometry, material);
        disc.position.copy(at);
        disc.lookAt(out);
        disc.scale.setScalar(R * radius);
        // After the night (10), and each place whole before the next.
        disc.renderOrder = 11 + i * 3 + part;
        this.placeGroup.add(disc);
      });
      if (point.band !== 'miss') return;
      for (const turn of [Math.PI / 4, -Math.PI / 4]) {
        const bar = new Mesh(this.placeBar, edge);
        bar.position.copy(at);
        bar.lookAt(out);
        bar.rotateZ(turn);
        bar.scale.set(R * PLACE_RADIUS * PLACE_CROSS, R * PLACE_RADIUS * PLACE_EDGE, 1);
        bar.renderOrder = 11 + i * 3 + 2;
        this.placeGroup.add(bar);
      }
    });
    this.wake();
  }

  setMarker(point: Point | null): void {
    if (!point) {
      this.marker = null;
      this.markerMove = null;
      this.markerGroup.visible = false;
      this.ringGroup.visible = false;
      for (const ring of this.rings) this.ringGroup.remove(ring.line);
      this.rings = [];
      this.wake();
      return;
    }
    const to: Marker = { lat: point.lat, lng: point.lng, alt: POINT_ALTITUDE, r: POINT_RADIUS_DEG };
    // A new point grows out of the ground; a moved one glides (three-globe's 1 s transition).
    const from = this.marker ?? { ...to, alt: -1e-3 };
    this.marker = to;
    this.markerMove = { from, to, start: performance.now() };
    this.markerGroup.visible = true;
    this.ringGroup.visible = true;
    this.ringGroup.position.copy(toXyz(to.lat, to.lng, RING_ALTITUDE));
    this.ringGroup.lookAt(0, 0, 0);
    this.placeMarker(from);
    this.wake();
  }

  /** The place under a point of the canvas (CSS px), or null off the globe. */
  pick(x: number, y: number, width: number, height: number): Point | null {
    const ndc = new Vector3((x / width) * 2 - 1, -(y / height) * 2 + 1, 0.5);
    const origin = this.camera.position;
    const dir = ndc.unproject(this.camera).sub(origin).normalize();
    const b = origin.dot(dir);
    const c = origin.lengthSq() - R * R;
    const disc = b * b - c;
    if (disc < 0) return null;
    const hit = origin.clone().addScaledVector(dir, -b - Math.sqrt(disc));
    const { lat, lng } = toLatLng(hit);
    return { lat, lng };
  }

  start(): void {
    this.wanted = true;
    this.wake();
  }

  stop(): void {
    this.wanted = false;
    this.running = false;
    cancelAnimationFrame(this.frame);
  }

  /** Nothing turning, moving, growing or spreading: the picture won't change until something is asked. */
  private idle(): boolean {
    return !this.spin && !this.move && !this.marker && !this.markerMove && Math.abs(this.spinDelta) <= 1e-9 && !this.rings.length;
  }

  /** Runs the loop (if wanted) until the globe is still again: a still globe isn't drawn 60 times a second. */
  private wake(): void {
    if (!this.wanted || this.running) return;
    this.running = true;
    this.last = performance.now();
    const loop = (): void => {
      // performance.now(), as the library's timers read, rather than the frame's timestamp.
      this.step(performance.now());
      this.render();
      if (this.idle()) {
        this.running = false;
        return;
      }
      this.frame = requestAnimationFrame(loop);
    };
    this.frame = requestAnimationFrame(loop);
  }

  dispose(): void {
    this.stop();
    for (const ring of this.rings) this.ringGroup.remove(ring.line);
    for (const item of this.disposables) item.dispose();
    this.renderer.forceContextLoss();
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private place(pov: Pov): void {
    this.camera.position.copy(toXyz(pov.lat, pov.lng, pov.altitude));
    this.camera.lookAt(0, 0, 0);
  }

  private placeMarker(m: Marker): void {
    this.pointMesh.position.copy(toXyz(m.lat, m.lng));
    this.pointMesh.lookAt(0, 0, 0);
    const pxPerDeg = (2 * Math.PI * R) / 360;
    this.pointMesh.scale.x = this.pointMesh.scale.y = Math.min(30, m.r) * pxPerDeg;
    this.pointMesh.scale.z = Math.max(m.alt * R, 0.1);
  }

  private step(now: number): void {
    const dt = Math.min(1, (now - this.last) / 1000);
    this.last = now;

    // An eased move to a new point of view.
    if (this.move) {
      const { from, to, start, ms } = this.move;
      const t = Math.min(1, (now - start) / ms);
      const e = cubicInOut(t);
      this.place({ lat: from.lat + (to.lat - from.lat) * e, lng: from.lng + (to.lng - from.lng) * e, altitude: from.altitude + (to.altitude - from.altitude) * e });
      if (t >= 1) this.move = null;
    }

    // The idle spin, as OrbitControls turns it (autoRotate with damping, around the polar axis).
    if (this.spin) this.spinDelta -= ((2 * Math.PI) / 60) * SPIN_SPEED * dt;
    if (Math.abs(this.spinDelta) > 1e-9) {
      this.spherical.setFromVector3(this.camera.position);
      this.spherical.theta += this.spinDelta * DAMPING;
      this.spherical.makeSafe();
      this.camera.position.setFromSpherical(this.spherical);
      this.camera.lookAt(0, 0, 0);
      this.spinDelta *= 1 - DAMPING;
    }

    // The marked place: the point grows in, rings spread from it.
    if (this.markerMove) {
      const { from, to, start } = this.markerMove;
      const t = Math.min(1, (now - start) / POINT_GROW_MS);
      const e = quadInOut(t);
      this.placeMarker({ lat: from.lat + (to.lat - from.lat) * e, lng: from.lng + (to.lng - from.lng) * e, alt: from.alt + (to.alt - from.alt) * e, r: from.r + (to.r - from.r) * e });
      if (t >= 1) this.markerMove = null;
    }
    if (this.marker) {
      if (now >= this.nextRing) {
        this.nextRing = now + RING_PERIOD_MS;
        const line = new Line(this.ringGeometry, this.ringMaterial);
        this.ringGroup.add(line);
        this.rings.push({ line, born: now });
      }
      const life = (RING_MAX_DEG / RING_SPEED_DEG_S) * 1000;
      const curveR = R * (1 + RING_ALTITUDE);
      this.rings = this.rings.filter(({ line, born }) => {
        const t = (now - born) / life;
        if (t >= 1) {
          this.ringGroup.remove(line);
          return false;
        }
        const angle = (t * RING_MAX_DEG * Math.PI) / 180;
        line.scale.x = line.scale.y = curveR * Math.sin(angle);
        line.position.z = curveR * (1 - Math.cos(angle));
        return true;
      });
    }
  }
}
