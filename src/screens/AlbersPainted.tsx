// China on its Albers equal-area map (lib/projection.ts), with places painted by colour: Hot & Cold's China
// surface. Decorative; the guess list carries the same information in text.
import { useEffect, useMemo, useState } from 'react';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { chinaAlbers } from '../lib/projection';
import { RegionGeometry } from '../types';

let shapes: Promise<GlobeShapes> | null = null;
const W = 360;

export const AlbersPainted = ({ fills, targetId }: { fills: Map<string, string>; targetId?: string }) => {
  const [data, setData] = useState<GlobeShapes | null>(null);
  useEffect(() => {
    let alive = true;
    (shapes ??= loadGlobe('china')).then((s) => alive && setData(s)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const drawn = useMemo(() => {
    if (!data) return null;
    const pts: Array<[number, number]> = [];
    for (const g of data.units.values()) {
      const polys = g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]);
      for (const ring of polys.flat()) for (const [lng, lat] of ring) pts.push(chinaAlbers.forward(lng, lat));
    }
    const minX = Math.min(...pts.map((p) => p[0]));
    const maxX = Math.max(...pts.map((p) => p[0]));
    const minY = Math.min(...pts.map((p) => p[1]));
    const maxY = Math.max(...pts.map((p) => p[1]));
    const scale = (W - 8) / (maxX - minX);
    const H = Math.round((maxY - minY) * scale + 8);
    const path = (g: RegionGeometry): string =>
      (g.type === 'Polygon' ? [g.coordinates as number[][][]] : (g.coordinates as number[][][][]))
        .flat()
        .map(
          (ring) =>
            ring
              .map(([lng, lat], i) => {
                const [x, y] = chinaAlbers.forward(lng, lat);
                return `${i ? 'L' : 'M'}${(4 + (x - minX) * scale).toFixed(1)} ${(4 + (maxY - y) * scale).toFixed(1)}`;
              })
              .join('') + 'Z',
        )
        .join('');
    return { H, items: [...data.units.entries()].map(([id, g]) => ({ id, d: path(g) })) };
  }, [data]);
  if (!drawn) return <div className="painted-map placeholder" />;
  return (
    <svg className="painted-map" viewBox={`0 0 ${W} ${drawn.H}`} aria-hidden="true" focusable="false">
      {drawn.items.map((item) => (
        <path
          key={item.id}
          d={item.d}
          className={item.id === targetId ? 'mini-target' : fills.has(item.id) ? 'painted' : 'hero-land'}
          fill={item.id !== targetId ? fills.get(item.id) : undefined}
        />
      ))}
    </svg>
  );
};
