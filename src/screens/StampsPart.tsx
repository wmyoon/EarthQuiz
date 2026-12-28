// Every stamp of the map on show, on Results (WM, 28 Dec 2026: version A of the mock-ups): one row, the newest first, that
// scrolls sideways under the finger. The last one in view is cut off, on every phone's width, to say that the row goes on.
// Their names come with the map's list of places, which the app has already asked for: until it is here the row's room is
// kept, so nothing under it moves.
import { useEffect, useMemo, useState } from 'react';
import { type Passport, stampedIds, stampsNewestFirst } from '../engine/passport';
import { loadRegistry } from '../lib/registry';
import { shortEnglishName } from '../lib/strings';
import type { GeoRegistryBundle, GeoScope } from '../types';
import { Postmark, tiltOf } from '../ui/Postmark';

export const StampsPart = ({ title, scope, passport }: { title: string; scope: GeoScope; passport: Passport }) => {
  const [registry, setRegistry] = useState<GeoRegistryBundle | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    loadRegistry(scope)
      .then((bundle) => alive && setRegistry(bundle))
      .catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope]);
  const count = useMemo(() => stampedIds(passport, scope).size, [passport, scope]);
  const stamps = useMemo(() => {
    const names = new Map(registry?.units.map((u) => [u.id, shortEnglishName(u.name)]));
    return registry ? stampsNewestFirst(passport, scope, (id) => names.get(id) ?? id) : [];
  }, [passport, scope, registry]);

  return (
    <section className="results-card results-part" aria-labelledby="results-stamps">
      <div className="results-card-head">
        <h2 id="results-stamps">{title}</h2>
        <span className="stamps-count">{registry ? `${count} of ${registry.units.length}` : count}</span>
      </div>
      {!count ? (
        <p className="meta stamps-none">A stamp takes two correct answers: two kinds, two days.</p>
      ) : failed ? (
        <p className="meta">Couldn’t load the maps. Check the connection and reload.</p>
      ) : (
        <div className="stamp-row" role="group" aria-label="Stamps, newest first" tabIndex={0}>
          <ul>
            {stamps.map((s, i) => (
              <li key={s.id}>
                <Postmark name={s.name} day={s.day} tilt={tiltOf(i)} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
