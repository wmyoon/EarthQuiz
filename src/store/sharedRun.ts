// One run, shared by every tab that has it (Gate 2, R9-2).
//
// Silhouette, Hot & Cold, Bigger or Smaller and Characters keep their resume copy in sessionStorage, which
// the browser copies into a duplicated tab. Reveal an answer in one copy, then score it in the other:
// a free right answer. So every run has an id and a version, and each change is also published to
// localStorage under that id. Before acting, a screen adopts any newer version of its run (another tab
// moved on), and the action stops there: what one tab revealed can't be answered in another.
export type Versioned = { runId: string; v: number; /** Set by latestRun: the run was dropped from storage (R10-2). */ gone?: boolean };

const PREFIX = 'geofusion-run:';
const INDEX = 'geofusion-runs';
const KEEP = 30;
/** Creation time of the newest run dropped from storage: anything this old and missing is over. */
const FLOOR = 'geofusion-run-floor';

const createdAt = (runId: string): number => parseInt(runId.split('-')[0], 36) || 0;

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
    let floor = Number(localStorage.getItem(FLOOR)) || 0;
    for (const old of index.splice(0, Math.max(0, index.length - KEEP))) {
      localStorage.removeItem(PREFIX + old);
      floor = Math.max(floor, createdAt(old));
    }
    localStorage.setItem(FLOOR, String(floor));
    localStorage.setItem(INDEX, JSON.stringify(index));
  } catch {
    // Storage full or blocked: tabs just aren't kept in step.
  }
};

/** The newest known state of this run: another tab's, if it has moved further. */
export const latestRun = <T extends Versioned>(state: T): T => {
  const shared = read<T>(state.runId);
  if (shared) return shared.v > state.v ? shared : state;
  // Dropped from storage (other games pushed it out): its newest state is unknown, so the run is over;
  // otherwise a stale copy could replay what another tab revealed (Gate 2, R10-2).
  let floor = 0;
  try {
    floor = Number(localStorage.getItem(FLOOR)) || 0;
  } catch {
    return state;
  }
  return createdAt(state.runId) <= floor ? { ...state, v: state.v + 1, gone: true } : state;
};

/** The next version of a run's state, published for other tabs. */
export const advanceRun = <T extends Versioned>(state: T, change: Partial<Omit<T, 'runId' | 'v'>>): T => {
  const next = { ...state, ...change, v: state.v + 1 } as T;
  publishRun(next);
  return next;
};

/** A run's shared state as stored (or null). For callers that merge rather than version (Classic). */
export const readSharedRun = <T,>(runId: string): T | null => {
  try {
    return JSON.parse(localStorage.getItem(PREFIX + runId) ?? 'null') as T | null;
  } catch {
    return null;
  }
};

/** Whether a run was pushed out of storage by later games (so it can't be continued). */
export const runGone = (runId: string): boolean => {
  try {
    if (localStorage.getItem(PREFIX + runId)) return false;
    return createdAt(runId) <= (Number(localStorage.getItem(FLOOR)) || 0);
  } catch {
    return false;
  }
};
