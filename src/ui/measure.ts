// The player's choice of metric or imperial (Settings), for the screens that show a distance or an area.
import { useSyncExternalStore } from 'react';
import type { Measure } from '../lib/measure';
import { loadSettings, onSettingsChange, saveSettings, STORE_KEY } from '../store/progress';

// Read once and kept, like the sound switch (ui/sound.ts), until it's changed here, in another tab or by an import.
let chosen: Measure | null = null;
const current = (): Measure => (chosen ??= loadSettings().measure ?? 'metric');

const listeners = new Set<() => void>();
const changed = (): void => {
  chosen = null;
  listeners.forEach((listener) => listener());
};
if (typeof window !== 'undefined') {
  onSettingsChange(changed);
  window.addEventListener('storage', (event) => {
    if (event.key === null || event.key === STORE_KEY) changed();
  });
}
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export const useMeasure = (): Measure => useSyncExternalStore(subscribe, current, () => 'metric');

export const setMeasure = (measure: Measure): void => {
  saveSettings({ measure });
  // Kept even if saving failed, so the switch still works for this visit.
  chosen = measure;
  listeners.forEach((listener) => listener());
};
