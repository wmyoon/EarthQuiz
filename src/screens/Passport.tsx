// Passport: every stamped place, painted on the globe (World) or the map (China), and a medal per region
// from the last 10 answers there. The region list carries everything in text; the picture is decorative.
import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Route } from '../app/router';
import { GlobeShapes, loadGlobe } from '../data/globe';
import { MEDAL_WINDOW, MEDALS, regionStandings, stampedIds } from '../engine/passport';
import { loadRegistry } from '../lib/registry';
import { formatNumber, shortEnglishName } from '../lib/strings';
import { hasWebGL, isLowPower, prefersReducedMotion } from '../surfaces/capability';
import { loadPassport, loadSettings } from '../store/progress';
import { GeoRegistryBundle, GeoScope } from '../types';
import { token } from '../ui/theme';
import { AlbersPainted } from './AlbersPainted';
import { MiniGlobe } from './MiniGlobe';
import { SheetButton } from '../ui/Sheet';

const PaintedGlobe3D = lazy(() => import('./PaintedGlobe3D'));
const SIZE = 340;
const MEDAL_LABEL = { gold: 'Gold', silver: 'Silver', bronze: 'Bronze' } as const;

type Props = { scope: GeoScope; onNavigate: (route: Route) => void };

export const Passport = ({ scope }: Props) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  // The globe fills the space between the summary and the region cards (Phase 4: no page scroll).
  const stage = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState(220);
  useLayoutEffect(() => {
    const el = stage.current;
    if (!el) return undefined;
    const measure = (): void => setSize(Math.round(Math.max(120, Math.min(SIZE, el.clientWidth, el.clientHeight))));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  });
  const [shapes, setShapes] = useState<GlobeShapes | null>(null);
  const [failed, setFailed] = useState(false);
  const [passport, setPassport] = useState(() => loadPassport());

  useEffect(() => {
    let alive = true;
    Promise.all([loadRegistry(scope), scope === 'world' ? loadGlobe('world') : Promise.resolve(null)])
      .then(([bundle, s]) => {
        if (!alive) return;
        setRegistry(bundle);
        setShapes(s);
      })
      .catch(() => alive && setFailed(true));
    // Another tab may finish a round while this one is open.
    const onStorage = (): void => setPassport(loadPassport());
    window.addEventListener('storage', onStorage);
    return () => {
      alive = false;
      window.removeEventListener('storage', onStorage);
    };
  }, [scope]);

  const stamped = useMemo(() => stampedIds(passport, scope), [passport, scope]);
  const standings = useMemo(() => (registry ? regionStandings(passport, scope, registry.units) : []), [passport, scope, registry]);
  const fills = useMemo(() => {
    const colour = token('--color-stamp', '#0f5499');
    return new Map([...stamped].map((id) => [id, colour]));
  }, [stamped]);
  const use3d = useMemo(() => scope === 'world' && !prefersReducedMotion() && hasWebGL() && !isLowPower() && loadSettings().surface !== 'flat', [scope]);
  // Face the stamps: the mean of their label points (on a unit vector, so it works across the date line).
  const centre = useMemo(() => {
    const pts = (registry?.units ?? []).filter((u) => stamped.has(u.id)).map((u) => u.labelPoint);
    if (!pts.length) return { lat: 20, lng: 10 };
    const r = Math.PI / 180;
    let x = 0, y = 0, z = 0;
    for (const p of pts) {
      x += Math.cos(p.lat * r) * Math.cos(p.lng * r);
      y += Math.cos(p.lat * r) * Math.sin(p.lng * r);
      z += Math.sin(p.lat * r);
    }
    return { lat: Math.atan2(z, Math.hypot(x, y)) / r, lng: Math.atan2(y, x) / r };
  }, [registry, stamped]);
  const nameOf = (id: string): string => {
    const u = registry?.units.find((x) => x.id === id);
    return u ? shortEnglishName(u.name) : id;
  };
  const unitCount = registry?.units.length ?? 0;
  const medals = standings.filter((s) => s.medal).length;
  const word = scope === 'world' ? 'countries and territories' : 'divisions';

  return (
    <main className="app-shell passport-screen screen-fit">
      <header className="page-head passport-head">
        <h1 className="page-title">{scope === 'world' ? 'World' : 'China'} Passport</h1>
        <p className="meta">
          {stamped.size}
          {unitCount ? ` of ${unitCount}` : ''} stamped · {medals} {medals === 1 ? 'medal' : 'medals'}
        </p>
        <SheetButton label="How stamps work" title="How stamps and medals work">
          <p>
            A place is stamped once you’ve answered it strongly (no hint, and right: the exact answer, or a pin inside or very
            close to the border) in <strong>two different question types on two different days</strong>. Stamps stay.
          </p>
          <p>
            Each region earns a medal from your last {MEDAL_WINDOW} answers there: {MEDALS.map((m) => `${MEDAL_LABEL[m.medal].toLowerCase()} for an average of ${formatNumber(m.min)}+`).join(', ')}.
          </p>
          <p>Play Classic, the Daily, Pinpoint, Review or Silhouette on different days to earn stamps.</p>
        </SheetButton>
      </header>

      {failed ? (
        <p className="card" role="alert">
          Couldn’t load the maps. Check the connection and reload.
        </p>
      ) : !registry ? (
        <p className="card" aria-live="polite">
          Loading…
        </p>
      ) : (
        <>
          <div className="passport-surface" ref={stage}>
            {scope === 'world' ? (
              use3d && shapes ? (
                <Suspense fallback={<MiniGlobe scope="world" centre={centre} size={size} fills={fills} />}>
                  <PaintedGlobe3D shapes={shapes} fills={fills} focus={centre} size={size} />
                </Suspense>
              ) : (
                <MiniGlobe scope="world" centre={centre} size={size} fills={fills} />
              )
            ) : (
              <AlbersPainted fills={fills} />
            )}
            {stamped.size ? (
              <p className="legend" aria-hidden="true">
                <span className="legend-swatch" style={{ background: fills.values().next().value ?? token('--color-stamp', '#0f5499') }} /> stamped
              </p>
            ) : null}
          </div>

          <section aria-labelledby="regions-heading" className="passport-regions-wrap">
            <h2 id="regions-heading" className="sr-only">
              By region
            </h2>
            {/* One card per region, side by side: swipe for the rest (Phase 4). */}
            <ul className="passport-regions" aria-label="Regions: swipe for more">
              {standings.map((s) => {
                const ids = s.ids.filter((id) => stamped.has(id));
                return (
                  // Focusable: each card scrolls inside itself when its stamp list is long (and the row swipes).
                  <li key={s.id} tabIndex={0}>
                    <div className="passport-region-head">
                      <h3>{s.label}</h3>
                      {s.medal ? <span className={`medal medal-${s.medal}`}>{MEDAL_LABEL[s.medal]}</span> : null}
                    </div>
                    <p className="meta">
                      {s.stamps} / {s.places} {word} stamped
                    </p>
                    <p className="meta">
                      {s.medal
                        ? s.average !== null
                          ? `Last ${s.answers} answers average ${formatNumber(Math.round(s.average))}`
                          : ''
                        : s.answers < MEDAL_WINDOW
                          ? `${s.answers} / ${MEDAL_WINDOW} answers for a medal`
                          : `No medal yet${s.average !== null ? ` · average ${formatNumber(Math.round(s.average))}` : ''}`}
                    </p>
                    {ids.length ? <p className="passport-stamps">{ids.map(nameOf).sort().join(', ')}</p> : null}
                  </li>
                );
              })}
            </ul>
          </section>
        </>
      )}
    </main>
  );
};
