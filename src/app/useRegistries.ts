// The map data for the App screen: loads only the scope being played (the other loads the first time
// it's chosen), and fetches the globe chunk in idle time once the World data is in.
import { useCallback, useEffect, useRef, useState } from 'react';
import { loadRegistry } from '../lib/registry';
import { MAP_GAMES, mapChoice } from '../store/progress';
import { chooseSurface, preloadGlobe } from '../surfaces/capability';
import type { GeoRegistryBundle, GeoScope } from '../types';

export const useRegistries = (selectedScope: GeoScope) => {
  const [registries, setRegistries] = useState<Partial<Record<GeoScope, GeoRegistryBundle>>>({});
  const [loadError, setLoadError] = useState<Partial<Record<GeoScope, boolean>>>({});

  // Load only the scope being played; the other one loads the first time it's selected.
  const inFlight = useRef(new Set<GeoScope>());
  const ensureRegistry = useCallback(
    (scope: GeoScope) => {
      if (registries[scope] || inFlight.current.has(scope)) {
        return;
      }
      inFlight.current.add(scope);
      setLoadError((previous) => ({ ...previous, [scope]: false }));
      loadRegistry(scope)
        .then((bundle) => setRegistries((previous) => ({ ...previous, [scope]: bundle })))
        .catch(() => setLoadError((previous) => ({ ...previous, [scope]: true })))
        .finally(() => inFlight.current.delete(scope));
    },
    [registries],
  );

  useEffect(() => {
    ensureRegistry(selectedScope);
  }, [ensureRegistry, selectedScope]);

  // Fetch the globe chunk in idle time once the World data is in, so the first map question doesn't wait.
  useEffect(() => {
    // Unless every game has chosen the flat map.
    if (!registries.world || MAP_GAMES.every((game) => chooseSurface('world', mapChoice(game)).kind !== 'globe')) {
      return undefined;
    }
    if ('requestIdleCallback' in window) {
      const id = window.requestIdleCallback(() => void preloadGlobe());
      return () => window.cancelIdleCallback(id);
    }
    const id = globalThis.setTimeout(() => void preloadGlobe(), 2000);
    return () => globalThis.clearTimeout(id);
  }, [registries.world]);

  // The other scope is not prefetched: China's data (~274 KB gz) loads only when 中国 is chosen.

  return { registries, loadError, ensureRegistry };
};
