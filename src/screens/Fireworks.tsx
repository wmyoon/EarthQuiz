// A correct answer in the warm-up on Home's globe (WM, 23 Dec 2026): fireworks out of the place that was asked for, over
// the whole screen. They take no touches and nothing waits for them, and there are none with reduced motion. Drawn on
// a canvas, by the clock, and only while there is one in the air.
import { useEffect, useRef } from 'react';
import { prefersReducedMotion } from '../surfaces/capability';
import { token } from '../ui/theme';

/** How many go up, and ms between them. */
const ROCKETS = 7;
const EVERY_MS = 190;
/** ms: until the first, so the eye has left the button; and from the ground to the burst. */
const FIRST_MS = 120;
const RISE_MS = 430;
const SPARKS = 36;
/** A burst's sparks leave in three rings: how fast, in globe sides a second. */
const RINGS = [0.92, 0.6, 0.34];
/** How quickly a spark loses its speed (a second), and how it falls (px a second, each second). */
const DRAG = 2.6;
const FALL = 70;

type Rocket = { start: number; lean: number; reach: number; colour: string; second: string };
type Spark = { x: number; y: number; vx: number; vy: number; age: number; life: number; colour: string };
type Spot = { x: number; y: number };

/** They fan out from the place, left and right in turn, each to burst well clear of it. */
const launch = (now: number, size: number, colours: string[]): Rocket[] =>
  Array.from({ length: ROCKETS }, (_, i) => ({
    start: now + FIRST_MS + i * EVERY_MS,
    lean: (i % 2 ? 1 : -1) * (0.15 + 0.85 * ((i * 0.37) % 1)) * 1.05,
    reach: size * (0.27 + 0.16 * ((i * 0.61) % 1)),
    colour: colours[(i + 1) % colours.length],
    second: colours[(i + (i % 2 ? 2 : 4)) % colours.length],
  }));

/** Where a rocket is, `p` of the way (0 to 1) from the place it left to its burst. */
const along = ({ lean, reach }: Rocket, from: Spot, p: number): Spot => {
  const e = 1 - (1 - p) * (1 - p);
  return { x: from.x + Math.sin(lean) * reach * e, y: from.y - Math.cos(lean) * reach * e + 14 * p * p };
};

const burst = (rocket: Rocket, { x, y }: Spot, size: number): Spark[] =>
  Array.from({ length: SPARKS }, (_, i) => {
    const angle = (i / SPARKS) * Math.PI * 2 + rocket.lean;
    const v = size * RINGS[i % RINGS.length] * (0.9 + 0.2 * Math.random());
    return { x, y, vx: Math.cos(angle) * v, vy: Math.sin(angle) * v, age: 0, life: 0.75 + 0.35 * Math.random(), colour: i % 3 === 1 ? rocket.second : rocket.colour };
  });

/**
 * `burstOf`: a new number sets them off. `from`: where the place is on the screen now (the globe is still turning to it
 * as the first go up). `size`: the globe's side, in px, which they are sized by.
 */
export const Fireworks = ({ burstOf, from }: { burstOf: number; from: () => (Spot & { size: number }) | null }) => {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const latest = useRef(from);
  latest.current = from;
  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext('2d');
    const place = latest.current();
    if (!burstOf || !element || !context || !place || prefersReducedMotion()) return undefined;
    const { size } = place;
    const box = element.getBoundingClientRect();
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    element.width = Math.round(box.width * dpr);
    element.height = Math.round(box.height * dpr);
    let rockets = launch(performance.now(), size, ['--spark-1', '--spark-2', '--spark-3', '--spark-4'].map((name) => token(name, '#e9b200')));
    let sparks: Spark[] = [];
    let before = performance.now();
    let frame = 0;
    const clear = (): void => {
      context.setTransform(dpr, 0, 0, dpr, 0, 0);
      context.clearRect(0, 0, box.width, box.height);
    };
    const draw = (): void => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - before) / 1000);
      before = now;
      clear();
      context.lineCap = 'round';
      const seen = latest.current();
      const ground = seen ? { x: seen.x - box.left, y: seen.y - box.top } : null;
      rockets = rockets.filter((rocket) => {
        const p = (now - rocket.start) / RISE_MS;
        if (p < 0) return true;
        if (!ground) return false;
        if (p >= 1) {
          sparks.push(...burst(rocket, along(rocket, ground, 1), size));
          return false;
        }
        const head = along(rocket, ground, p);
        const tail = along(rocket, ground, Math.max(0, p - 0.3));
        context.globalAlpha = 1;
        context.strokeStyle = rocket.colour;
        context.lineWidth = 3;
        context.beginPath();
        context.moveTo(tail.x, tail.y);
        context.lineTo(head.x, head.y);
        context.stroke();
        return true;
      });
      const slow = Math.exp(-DRAG * dt);
      for (const spark of sparks) {
        spark.age += dt;
        spark.vx *= slow;
        spark.vy = spark.vy * slow + FALL * dt;
        spark.x += spark.vx * dt;
        spark.y += spark.vy * dt;
        const left = 1 - spark.age / spark.life;
        if (left <= 0) continue;
        context.globalAlpha = Math.min(1, left * 1.8);
        context.strokeStyle = spark.colour;
        context.lineWidth = 1.4 + 2.4 * left;
        context.beginPath();
        context.moveTo(spark.x - spark.vx * 0.09, spark.y - spark.vy * 0.09);
        context.lineTo(spark.x, spark.y);
        context.stroke();
      }
      sparks = sparks.filter((spark) => spark.age < spark.life);
      if (rockets.length || sparks.length) {
        frame = requestAnimationFrame(draw);
        return;
      }
      clear();
      element.removeAttribute('data-lit');
    };
    element.setAttribute('data-lit', ''); // for the browser tests
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      clear();
      element.removeAttribute('data-lit');
    };
  }, [burstOf]);
  return <canvas className="warm-sky" ref={canvas} aria-hidden="true" />;
};
