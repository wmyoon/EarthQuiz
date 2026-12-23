// What the warm-up draws over Home's globe (HeroGlobe.tsx): the place that is chosen, in gold, and the place asked for,
// in claret, each over the night as well as the day. One drawing for both globes, flat and 3D: it asks the globe that is
// there how it is seen (lib/globeLens.ts), so its edges lie on that globe's own. It is drawn again in the same picture
// as the globe turns, and only then.
import { MutableRefObject, useCallback, useLayoutEffect, useRef } from 'react';
import type { GlobeShapes } from '../data/globe';
import type { Painted } from '../engine/warmUp';
import { GlobeLens, putter, ringsOnBall } from '../lib/globeLens';
import { token } from '../ui/theme';

/** The disc's radius as a share of the globe's box: 95% of it across, on either globe (HeroGlobe.tsx, heroGlobeScene.ts). */
export const DISC = 0.475;
/** px: the line round the place asked for, and round the one chosen. */
const FOUND_EDGE = 1.5;
const CHOSEN_EDGE = 1;

type Props = {
  /** The globe's side, in px. */
  size: number;
  shapes: GlobeShapes;
  painted: Painted;
  /** How the globe is seen now; null while there is none. */
  lens: () => GlobeLens | null;
  /** Set to what draws it again: the globe calls it for each picture it turns in. */
  again: MutableRefObject<(() => void) | null>;
};

export const GlobePaint = ({ size, shapes, painted, lens, again }: Props) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  /** The outlines asked for so far, on the ball: as the flat globe has them, and as the 3D one has. */
  const rings = useRef(new Map<string, Float32Array[]>());
  const latest = useRef({ painted, lens });
  latest.current = { painted, lens };

  const draw = useCallback((): void => {
    const context = canvas.current?.getContext('2d');
    if (!canvas.current || !context) return;
    const { found, lit } = latest.current.painted;
    const seen = latest.current.lens();
    const dpr = canvas.current.width / size;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, canvas.current.width, canvas.current.height);
    if (!seen || (!found && !lit)) return;
    context.setTransform(dpr, 0, 0, dpr, (size / 2) * dpr, (size / 2) * dpr);
    context.save();
    context.beginPath();
    context.arc(0, 0, DISC * size, 0, Math.PI * 2);
    context.clip();
    context.lineJoin = 'round';
    const put = putter(seen);
    // The 3D globe's land follows the flat map's straight edges; the flat globe's goes straight from point to point.
    const split = Number.isFinite(seen.eye);
    const at: number[] = [0, 0];
    const fill = (id: string, colour: string, edge: string, width: number): void => {
      const key = `${id} ${split}`;
      let outline = rings.current.get(key);
      if (!outline) {
        const shape = shapes.units.get(id);
        if (!shape) return;
        outline = ringsOnBall(shape, split);
        rings.current.set(key, outline);
      }
      context.beginPath();
      for (const ring of outline) {
        const points: number[] = [];
        let front = false;
        for (let i = 0; i < ring.length; i += 3) {
          if (put(ring[i], ring[i + 1], ring[i + 2], at, 0)) front = true;
          points.push(at[0], at[1]);
        }
        if (!front) continue; // all of it is behind the globe
        context.moveTo(points[0], points[1]);
        for (let i = 2; i < points.length; i += 2) context.lineTo(points[i], points[i + 1]);
        context.closePath();
      }
      context.fillStyle = colour;
      context.fill('evenodd');
      context.strokeStyle = edge;
      context.lineWidth = width;
      context.stroke();
    };
    if (lit) fill(lit, token('--color-globe-chosen', '#e9b200'), token('--color-land-line', 'rgba(29,43,58,0.85)'), CHOSEN_EDGE);
    if (found) fill(found, token('--color-globe-found', '#990f3d'), token('--color-globe-found-edge', '#f2dfce'), FOUND_EDGE);
    context.restore();
  }, [size, shapes]);

  useLayoutEffect(() => {
    const element = canvas.current;
    if (!element) return undefined;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.round(size * dpr);
    element.height = Math.round(size * dpr);
    again.current = draw;
    draw();
    return () => {
      if (again.current === draw) again.current = null;
    };
  }, [again, draw, size]);
  useLayoutEffect(draw, [draw, painted]);

  return <canvas className="hero-paint" ref={canvas} aria-hidden="true" />;
};
