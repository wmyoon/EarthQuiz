// All the land on a 3D globe as one mesh and all the borders as one set of lines.
//
// three-globe's polygon layer makes a mesh and an outline for every polygon: ~1,360 islands and
// mainlands, so ~2,700 draw calls a frame (5,400 with the invisible sides it also drew). One mesh and
// one line set draw the same picture in a few dozen at most. The land is built off the main thread (landLoader.ts),
// once per page load and once more, sharper, for questions and close-ups, and shared by every globe (Home, questions,
// Passport, Capital Flight); each globe only gets its own colours.
import { RefObject, useEffect } from 'react';
import type { GlobeMethods } from 'react-globe.gl';
import { BufferAttribute, BufferGeometry, Camera, Color, DoubleSide, Frustum, LineBasicMaterial, LineSegments, LOD, Matrix4, Mesh, MeshBasicMaterial, Object3D, Sphere, Vector3 } from 'three';
import { GLOBE_RADIUS, LandBuffers, TILE, TILE_COUNT, TILES_IN_ROW } from './landBuild';

/** Land sits this far above the ocean (fraction of the radius), as with polygonAltitude before. */
export const LAND_ALTITUDE = 0.004;
/** A place lifted out of the map (an answer, a stamped country). */
export const RAISED_ALTITUDE = 0.012;

/** rgba()/hex → linear RGB for vertex colours, and the alpha. */
const parseColour = (css: string): { color: Color; alpha: number } => {
  const rgba = css.match(/^rgba?\(([^)]+)\)$/);
  if (rgba) {
    const [r, g, b, a = '1'] = rgba[1].split(',').map((v) => v.trim());
    return { color: new Color(`rgb(${r}, ${g}, ${b})`), alpha: Number(a) };
  }
  return { color: new Color(css), alpha: 1 };
};

export type ColourOf = (id: string, context: boolean) => string;

/** How far a tile's land can be from its middle, in radians: the corners, and 3° for a triangle that hangs over the edge. */
const TILE_REACH = ((TILE * Math.SQRT1_2 + 3) * Math.PI) / 180;
/** A ball round each tile's land, with room for a raised answer. */
const TILE_BALLS = Array.from({ length: TILE_COUNT }, (_, tile) => {
  const fromPole = 180 - (Math.floor(tile / TILES_IN_ROW) + 0.5) * TILE;
  const lng = ((tile % TILES_IN_ROW) + 0.5) * TILE - 180;
  const middle = new Vector3().setFromSphericalCoords(GLOBE_RADIUS, (fromPole * Math.PI) / 180, (lng * Math.PI) / 180);
  return new Sphere(middle, GLOBE_RADIUS * (TILE_REACH + 0.02));
});
/** Round any layer: the tiles say what is in the picture. Measured point by point, it took half the time a layer takes. */
const WHOLE_GLOBE = new Sphere(new Vector3(), GLOBE_RADIUS);
/** The sea's lowest points: it is a ball of flat pieces. */
const SEA_RADIUS = GLOBE_RADIUS * 0.998;

/** A globe's land: one mesh, one line set, its own colours. Recolouring rewrites only the colours. */
export class LandLayer {
  /** An LOD, because three.js lets one choose what to draw just before each frame, and tells it where the camera is. */
  readonly group = new LOD();
  private readonly colours: Float32Array;
  private readonly geometry: BufferGeometry;
  private readonly lineGeometry: BufferGeometry;
  private readonly meshMaterial = new MeshBasicMaterial({ side: DoubleSide, vertexColors: true });
  private readonly lineMaterial = new LineBasicMaterial();
  /** The rise in progress, so dispose can stop it (audit C-11, 13 Dec 2026). */
  private raiseFrame = 0;

  constructor(
    private readonly buffers: LandBuffers,
    colourOf: ColourOf,
    lineColour: string,
    altitude = LAND_ALTITUDE,
  ) {
    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(buffers.positions, 3));
    this.geometry.setIndex(new BufferAttribute(buffers.index, 1));
    this.colours = new Float32Array(buffers.positions.length);
    this.geometry.setAttribute('color', new BufferAttribute(this.colours, 3));
    this.geometry.boundingSphere = WHOLE_GLOBE;
    const mesh = new Mesh(this.geometry, [this.meshMaterial]); // in a list, so that only the chosen runs are drawn
    mesh.scale.setScalar(1 + altitude);

    this.lineGeometry = new BufferGeometry();
    this.lineGeometry.setAttribute('position', new BufferAttribute(buffers.lines, 3));
    this.lineGeometry.boundingSphere = WHOLE_GLOBE;
    const { color, alpha } = parseColour(lineColour);
    this.lineMaterial.color.copy(color);
    this.lineMaterial.transparent = alpha < 1;
    this.lineMaterial.opacity = alpha;
    const lines = new LineSegments(this.lineGeometry, [this.lineMaterial]);
    // Just above the caps, as three-globe drew its outlines.
    lines.scale.setScalar(1 + altitude + 1e-4);

    // Taps go to the globe underneath (same place to within a few hundred metres), as they did when the
    // polygons were part of three-globe; and the pointer never has to test every triangle.
    mesh.raycast = () => undefined;
    lines.raycast = () => undefined;
    this.group.add(mesh, lines);
    this.group.update = (camera) => this.chooseTiles(camera);
    this.recolour(colourOf);
  }

  /**
   * Leaves out the tiles nobody can see: those round the far side of the globe and, close in, those outside the picture.
   * The sharper land has over twice the triangles, and drawn whole it more than halved the frame rate where there
   * is no graphics chip, as in the browser tests. Tiles next to each other go in one run, so there are few draw calls.
   */
  private chooseTiles(camera: Camera): void {
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const picture = new Frustum().setFromProjectionMatrix(new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // To the horizon, and a little past it, where land stands up from behind.
    const top = GLOBE_RADIUS * this.group.children[1].scale.x;
    const inSight = Math.acos(SEA_RADIUS / eye.length()) + Math.acos(SEA_RADIUS / top) + TILE_REACH;
    const { index, lines } = this.buffers.tiles;
    this.geometry.clearGroups();
    this.lineGeometry.clearGroups();
    let from = -1;
    const endRun = (to: number): void => {
      if (from >= 0) {
        this.geometry.addGroup(index[from], index[to] - index[from], 0);
        this.lineGeometry.addGroup(lines[from] / 3, (lines[to] - lines[from]) / 3, 0);
      }
      from = -1;
    };
    TILE_BALLS.forEach((ball, tile) => {
      if (index[tile] === index[tile + 1] && lines[tile] === lines[tile + 1]) return; // no land here: a run can go on over it
      if (eye.angleTo(ball.center) > inSight || !picture.intersectsSphere(ball)) endRun(tile);
      else if (from < 0) from = tile;
    });
    endRun(TILE_COUNT);
  }

  recolour(colourOf: ColourOf): void {
    const cache = new Map<string, Color>();
    for (const [id, list] of this.buffers.ranges) {
      const css = colourOf(id, this.buffers.contextIds.has(id));
      let color = cache.get(css);
      if (!color) {
        color = parseColour(css).color;
        cache.set(css, color);
      }
      for (const [start, count] of list) {
        for (let v = start; v < start + count; v += 1) {
          this.colours[v * 3] = color.r;
          this.colours[v * 3 + 1] = color.g;
          this.colours[v * 3 + 2] = color.b;
        }
      }
    }
    (this.geometry.getAttribute('color') as BufferAttribute).needsUpdate = true;
  }

  /** The borders, or none: land from coast to coast. */
  showBorders(show: boolean): void {
    this.group.children[1].visible = show;
  }

  /** Lifts the layer to this altitude, over `ms` (an answer rising out of the map). Begun earlier, it is already part-way. */
  raise(altitude: number, ms: number, start = performance.now()): void {
    const [mesh, lines] = this.group.children;
    const from = mesh.scale.x - 1;
    cancelAnimationFrame(this.raiseFrame);
    let latest = performance.now();
    const step = (now: number): void => {
      latest = Math.max(latest, now); // a frame's own clock can be a little behind, and an answer mustn't sink back
      const t = ms > 0 ? Math.min(1, (latest - start) / ms) : 1;
      const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const alt = from + (altitude - from) * eased;
      mesh.scale.setScalar(1 + alt);
      lines.scale.setScalar(1 + alt + 1e-4);
      if (t < 1) this.raiseFrame = requestAnimationFrame(step);
    };
    step(latest);
  }

  dispose(): void {
    cancelAnimationFrame(this.raiseFrame);
    this.geometry.dispose();
    this.lineGeometry.dispose();
    this.meshMaterial.dispose();
    this.lineMaterial.dispose();
  }
}

/** Adds an object to a react-globe.gl scene once the globe exists, and takes it out on unmount. */
export const useSceneObject = (globeRef: RefObject<GlobeMethods | undefined>, object: Object3D | null): void => {
  useEffect(() => {
    if (!object) return undefined;
    let frame = 0;
    let scene: Object3D | null = null;
    const attach = (): void => {
      const globe = globeRef.current;
      if (!globe) {
        frame = requestAnimationFrame(attach);
        return;
      }
      scene = globe.scene();
      scene.add(object);
    };
    attach();
    return () => {
      cancelAnimationFrame(frame);
      scene?.remove(object);
    };
  }, [globeRef, object]);
};
