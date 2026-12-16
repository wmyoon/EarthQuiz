// All the land on a 3D globe as one mesh and all the borders as one set of lines.
//
// three-globe's polygon layer makes a mesh and an outline for every polygon: ~1,360 islands and
// mainlands, so ~2,700 draw calls a frame (5,400 with the invisible sides it also drew). One mesh and
// one line set draw the same picture in two calls. The land is built off the main thread (landLoader.ts), once
// per page load and once more, sharper, for questions, and shared by every globe (Play, questions, Passport);
// each globe only gets its own colours.
import { RefObject, useEffect } from 'react';
import type { GlobeMethods } from 'react-globe.gl';
import { BufferAttribute, BufferGeometry, Color, DoubleSide, Group, LineBasicMaterial, LineSegments, Mesh, MeshBasicMaterial, Object3D } from 'three';
import type { LandBuffers } from './landBuild';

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

/** A globe's land: one mesh, one line set, its own colours. Recolouring rewrites only the colours. */
export class LandLayer {
  readonly group = new Group();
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
    this.geometry.computeBoundingSphere();
    const mesh = new Mesh(this.geometry, this.meshMaterial);
    mesh.scale.setScalar(1 + altitude);

    this.lineGeometry = new BufferGeometry();
    this.lineGeometry.setAttribute('position', new BufferAttribute(buffers.lines, 3));
    this.lineGeometry.computeBoundingSphere();
    const { color, alpha } = parseColour(lineColour);
    this.lineMaterial.color.copy(color);
    this.lineMaterial.transparent = alpha < 1;
    this.lineMaterial.opacity = alpha;
    const lines = new LineSegments(this.lineGeometry, this.lineMaterial);
    // Just above the caps, as three-globe drew its outlines.
    lines.scale.setScalar(1 + altitude + 1e-4);

    // Taps go to the globe underneath (same place to within a few hundred metres), as they did when the
    // polygons were part of three-globe; and the pointer never has to test every triangle.
    mesh.raycast = () => undefined;
    lines.raycast = () => undefined;
    this.group.add(mesh, lines);
    this.recolour(colourOf);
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
