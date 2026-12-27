// The accurate outlines (data/outlines.ts) in the screens that draw a place on its own: Silhouette, Size Off, the quiz
// and Learn. They are the World's only: China's provinces are drawn as the map has
// them, or by their `outlineGeometry` in the same file (Macau, Beijing, Tianjin, Shanghai, Hong Kong and the provinces round them).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { loadFacts } from '../data/facts';
import { keepOutlines, loadOutline, outlineOf, PlaceOutline, watchOutlines } from '../data/outlines';
import { lightUnitsFromFacts, loadRegistry } from '../lib/registry';
import type { GeoRegistryBundle, GeoScope, GeoUnitRecord } from '../types';

/** Loads outlines that will be wanted soon, so that they're there when they are drawn. */
export const prefetchOutlines = (scope: GeoScope, ids: string[]): void => {
  if (scope === 'world') ids.forEach((id) => void loadOutline(id));
};

/**
 * The accurate outline of each of these places: undefined until it comes, null if it can't be had (a province's never
 * can). The same array until one of them changes.
 */
export const useOutlines = (scope: GeoScope, ids: string[]): Array<PlaceOutline | null | undefined> => {
  const key = ids.join();
  const now = (): Array<PlaceOutline | null | undefined> => (key ? key.split(',') : []).map((id) => (scope === 'world' ? outlineOf(id) : null));
  const state = useSyncExternalStore(watchOutlines, () => now().map((outline) => (outline ? 'here' : String(outline))).join());
  useEffect(() => {
    const ask = (): void => prefetchOutlines(scope, key ? key.split(',') : []);
    ask();
    window.addEventListener('online', ask); // the connection is back: one that couldn't be had is tried again
    return () => window.removeEventListener('online', ask);
  }, [scope, key]);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `state` is what `now` reads
  return useMemo(now, [scope, key, state]);
};

/** False for a place from the facts file, whose shape is only in its outline. */
export const hasShape = (unit: GeoUnitRecord): boolean => unit.geometry.coordinates.length > 0;

/** What to draw for a place: its accurate outline, nothing until that comes, or the map's shape if it can't be had. */
export const shapeOf = (unit: GeoUnitRecord, outline: PlaceOutline | null | undefined): Pick<PlaceOutline, 'geometry' | 'counted' | 'wholeFigures'> | undefined =>
  outline ?? (outline === null && hasShape(unit) ? { geometry: unit.outlineGeometry ?? unit.geometry } : undefined);

/**
 * The places of a game that draws outlines and no map (Silhouette, Size Off). The World's begins from their names and
 * figures, as each outline is a small file of its own. The maps, over ten times the size, are loaded only if an outline
 * it needs is `missing`: then its shape comes from there. China's shapes are in its map. `failed` if the maps were
 * needed and couldn't be had; there may still be a `registry`, without shapes.
 */
export const usePlaces = (scope: GeoScope, missing: boolean): { registry: Pick<GeoRegistryBundle, 'units'> | null; failed: boolean } => {
  const [registry, setRegistry] = useState<Pick<GeoRegistryBundle, 'units'> | null>(null);
  const [failed, setFailed] = useState(false);
  const [maps, setMaps] = useState(false);
  if (missing && !maps) setMaps(true); // and they stay, for the outlines after it
  useEffect(() => (scope === 'world' ? keepOutlines() : undefined), [scope]);
  const fromMaps = maps || scope === 'china';
  useEffect(() => {
    let alive = true;
    const places = fromMaps
      ? loadRegistry(scope)
      : loadFacts(scope)
          .then((file) => ({ units: lightUnitsFromFacts(file) }))
          .catch(() => loadRegistry(scope));
    places.then((found) => alive && setRegistry(found)).catch(() => alive && setFailed(true));
    return () => {
      alive = false;
    };
  }, [scope, fromMaps]);
  return { registry, failed };
};
