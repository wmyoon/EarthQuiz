// Staying usable when something goes wrong (B1, B6): a screen that fails to load after a deploy, and
// progress that can't be saved on this device.
import { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import { hasNewerStore, hasSaveFailed, onSaveFailure } from '../store/progress';
import { recordError } from '../beta/records';

const RELOAD_KEY = 'geofusion-reloaded-at';
/** A second automatic reload within this time means reloading doesn't help: show the message instead. */
const RELOAD_GUARD_MS = 10_000;

let leftAt = -Infinity;

/**
 * Leaves EarthQuiz for another site. Leaving cancels any screen file still loading, which looks like a
 * failed one: reloading for it would stop the tab from leaving, so for a few seconds nothing reloads.
 */
export const leaveFor = (url: string): void => {
  leftAt = Date.now();
  window.location.replace(url);
};

/**
 * Reloads the page once, to pick up the files of a new deploy. Returns false (and does nothing) if the
 * page already reloaded itself in the last few seconds, or if it can't keep track, so it can never loop.
 * While the tab is leaving for another site it does nothing either, and there's nothing to recover.
 */
export const reloadOnce = (): boolean => {
  if (Date.now() - leftAt < RELOAD_GUARD_MS) return true;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
  } catch {
    return false;
  }
  window.location.reload();
  return true;
};

/** A screen's code file failed to load (Chrome, Safari and Firefox wordings), e.g. removed by a deploy. */
export const isChunkError = (error: unknown): boolean =>
  /dynamically imported module|Importing a module script failed|module script|Unable to preload/i.test(
    String((error as Error)?.message ?? error),
  );

type BoundaryProps = { children: ReactNode; resetKey?: string };
type BoundaryState = { error: unknown; resetKey?: string };

/**
 * Catches a screen that fails to render or load, so the page never goes blank. A failed code file
 * reloads the page once (a deploy replaced it); otherwise, or if that didn't help, it shows a short
 * message and a Reload button. Changing `resetKey` (the route) tries again.
 */
export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null, resetKey: this.props.resetKey };

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error ?? new Error('Unknown error') };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    return props.resetKey !== state.resetKey ? { error: null, resetKey: props.resetKey } : null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Screen failed', error, info.componentStack);
    // Beta: an error report (message and screen only), for joined testers.
    recordError(error);
    if (isChunkError(error)) reloadOnce();
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    return (
      <main className="app-shell">
        <section className="card" role="alert">
          <h1>This screen didn’t load</h1>
          <p>EarthQuiz may have just been updated. Reload to carry on; your progress is kept.</p>
          <button type="button" className="button primary" onClick={() => window.location.reload()}>
            Reload
          </button>
        </section>
      </main>
    );
  }
}

/** A one-time, dismissible note the first time progress can't be saved in this visit (B6). */
const failed = (): boolean => hasSaveFailed() || hasNewerStore();

export const SaveNote = () => {
  const [show, setShow] = useState(failed);
  useEffect(() => {
    // A save may have failed while the first screen rendered, before this listened.
    if (failed()) {
      setShow(true);
      return undefined;
    }
    return onSaveFailure(() => setShow(true));
  }, []);
  if (!show) return null;
  // Progress saved by a newer version in another tab (COR-1): nothing is saved here until a reload.
  if (hasNewerStore()) {
    return (
      <div className="notice save-note" role="status">
        <span>EarthQuiz has been updated. Reload to carry on; nothing is saved until you do.</span>{' '}
        <button type="button" className="mini-button" onClick={() => window.location.reload()}>
          Reload
        </button>
      </div>
    );
  }
  return (
    <div className="notice save-note" role="status">
      <span>Progress couldn’t be saved on this device.</span>{' '}
      <button type="button" className="mini-button" onClick={() => setShow(false)}>
        Dismiss
      </button>
    </div>
  );
};
