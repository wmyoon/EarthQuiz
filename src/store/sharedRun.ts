// One run, shared by every tab that has it (Gate 2, R9-2).
//
// Silhouette, Hot & Cold, Bigger or Smaller and Characters keep their resume copy in sessionStorage, which
// the browser copies into a duplicated tab. Reveal an answer in one copy, then score it in the other:
// a free right answer. So every run has an id and a version, and each change is also published to
// localStorage under that id. Before acting, a screen adopts any newer version of its run (another tab
// moved on), and the action stops there: what one tab revealed can't be answered in another.
export type Versioned = { runId: string; v: number };

const PREFIX = 'geofusion-run:';
const INDEX = 'geofusion-runs';
const KEEP = 12;

export const newRunId = (): string => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

const read = <T extends Versioned>(runId: string): T | null => {
  try {
    const value = JSON.parse(localStorage.getItem(PREFIX + runId) ?? 'null') as T | null;
    return value && value.runId === runId && Number.isFinite(value.v) ? value : null;
  } catch {
    return null;
  }
};

/** Publishes a run's state for other tabs (newest runs kept, older ones dropped). */
export const publishRun = <T extends Versioned>(state: T): void => {
  try {
    localStorage.setItem(PREFIX + state.runId, JSON.stringify(state));
    const index = (JSON.parse(localStorage.getItem(INDEX) ?? '[]') as string[]).filter((id) => id !== state.runId);
    index.push(state.runId);
    for (const old of index.splice(0, Math.max(0, index.length - KEEP))) localStorage.removeItem(PREFIX + old);
    localStorage.setItem(INDEX, JSON.stringify(index));
  } catch {
    // Storage full or blocked: tabs just aren't kept in step.
  }
};

/** The newest known state of this run: another tab's, if it has moved further. */
export const latestRun = <T extends Versioned>(state: T): T => {
  const shared = read<T>(state.runId);
  return shared && shared.v > state.v ? shared : state;
};

/** The next version of a run's state, published for other tabs. */
export const advanceRun = <T extends Versioned>(state: T, change: Partial<Omit<T, 'runId' | 'v'>>): T => {
  const next = { ...state, ...change, v: state.v + 1 } as T;
  publishRun(next);
  return next;
};
