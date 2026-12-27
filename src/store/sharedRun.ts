// One run, shared by every tab that has it (Gate 2, R9-2).
//
// Silhouette, Size Off, Characters and Capital Flight keep their resume copy in sessionStorage, which
// the browser copies into a duplicated tab. Reveal an answer in one copy, then score it in the other:
// a free right answer. So every run has an id and a version, and each change is also published to
// localStorage under that id. Before acting, a screen adopts any newer version of its run (another tab
// moved on), and the action stops there: what one tab revealed can't be answered in another.
export type Versioned = {
  runId: string;
  v: number;
  /** Set by latestRun: the run was dropped from storage (R10-2). */
  gone?: boolean;
  /** Set by a screen when the run is over (scored, given up, chain ended): such runs go first (R13-1). */
  finished?: boolean;
};

const PREFIX = 'geofusion-run:';
const INDEX = 'geofusion-runs';
/** Runs kept in all; past this, the oldest finished run is dropped first. */
const KEEP = 30;
/** Runs still in progress are only dropped past this many (oldest first), so a round isn't lost (R13-1). */
const KEEP_OPEN = 60;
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
    const over = (id: string): boolean => {
      const stored = readSharedRun<Record<string, unknown>>(id);
      return !stored || stored.finished === true || stored.done === true || stored.recorded === true;
    };
    while (index.length > KEEP) {
      // Oldest finished run first; a run in progress only once there are too many of them.
      let drop = index.slice(0, -1).findIndex(over);
      if (drop < 0) {
        if (index.length <= KEEP_OPEN) break;
        drop = 0;
      }
      const [old] = index.splice(drop, 1);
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
  let floor: number;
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

/** A run's shared state as stored (or null). For callers that merge, not version (Classic, Pinpoint, Review). */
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
