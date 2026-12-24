// Staying usable when something goes wrong (B1, B6): a screen that fails to load after a deploy, and
// progress that can't be saved on this device.
import { Component, ErrorInfo, ReactNode, useEffect, useState } from 'react';
import { hasNewerStore, hasSaveFailed, onSaveFailure } from '../store/progress';
import { noteProblem } from '../beta/noticed';
import { recordError } from '../beta/records';

const RELOAD_KEY = 'geofusion-reloaded-at';
/** A second automatic reload within this time means reloading doesn't help: show the message instead. */
const RELOAD_GUARD_MS = 10_000;

let leftAt = -Infinity;

/**
 * Leaves the app for another page. Leaving cancels any screen file still loading, which looks like a
 * failed one: reloading for it would stop the tab from leaving, so for a few seconds nothing reloads.
 */
export const leaveFor = (url: string): void => {
  leftAt = Date.now();
  window.location.replace(url);
};

/**
 * The device says it has no connection. Without the offline copy (before it's stored, in private browsing, or
 * after the kill switch: docs/OFFLINE-PLAN.md), a reload then shows the browser's own "not connected" page
 * instead of EarthQuiz, so nothing here reloads while this is true. (`onLine` can say true with no real
 * connection; it is never false while connected.)
 */
export const isOffline = (): boolean => typeof navigator !== 'undefined' && navigator.onLine === false;

/** Before asking about the files: going Back takes a few milliseconds, and then there's nothing to ask. */
const SETTLE_MS = 250;
const ASK_EVERY_MS = 500;
/** If nothing turns out to be missing by then, a screen still waiting shows the message and its Reload button. */
const GIVE_UP_MS = 5_000;

const wait = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Safari's words for a missing file are also its words for one cut off because the tab is leaving (by the
 * address bar, a bookmark, Back). Any other message means the file was answered, with something else in its
 * place, or comes from a browser that doesn't cut files off until the tab has left.
 */
const maybeCutOff = (error: unknown): boolean =>
  /^Importing a module script failed|Unable to preload CSS/i.test(String((error as Error)?.message ?? error));

/** This version's files: the one the error names, if it does, and every one the page has asked for. */
const ownFiles = (error: unknown): string[] => {
  const named = String((error as Error)?.message ?? error).match(/\/assets\/[\w.-]+/)?.[0];
  const asked = performance.getEntriesByType('resource').map((entry) => new URL(entry.name));
  const own = asked.filter((url) => url.origin === window.location.origin && /^\/assets\/.+\.(js|css)$/.test(url.pathname));
  return [...new Set([...(named ? [named] : []), ...own.map((url) => url.pathname)])];
};

/** True if the server no longer has this file (a 404, or a page in its place), null if it doesn't answer. */
const isGone = (file: string): Promise<boolean | null> =>
  // HEAD and no-store: the server itself answers, never the browser's copy or the offline one.
  fetch(file, { method: 'HEAD', cache: 'no-store', redirect: 'manual' }).then(
    (response) => !response.ok || /html/i.test(response.headers.get('content-type') ?? ''),
    () => null,
  );

/** Whether any of this version's files is gone. Asks again while there's no answer, until time is up. */
const anyFileGone = async (error: unknown): Promise<boolean> => {
  const end = Date.now() + GIVE_UP_MS;
  await wait(SETTLE_MS);
  while (Date.now() < end && !isOffline()) {
    const gone = await Promise.all(ownFiles(error).map(isGone));
    if (gone.includes(true)) return true;
    if (!gone.includes(null)) return false;
    await wait(ASK_EVERY_MS);
  }
  return false;
};

/** Notes the time of an automatic reload. False if it can't, and then nothing may reload: it could loop. */
const noteReload = (): boolean => {
  try {
    sessionStorage.setItem(RELOAD_KEY, String(Date.now()));
    noteProblem('reload');
    return true;
  } catch {
    return false;
  }
};

/** Finding out whether to reload. Never resolves; rejects if the page is still here and won't be reloaded. */
let deciding: Promise<never> | null = null;

/**
 * Reloads if a file is really missing, and otherwise leaves the tab alone, as it's leaving: a reload would
 * stop it. iPhone Safari gives no other sign of leaving. It has no `beforeunload`, `pagehide` comes only once
 * the next site has answered, and until then the page carries on as usual (checked in the iOS 18.4 simulator).
 */
const reloadIfGone = async (error: unknown): Promise<never> => {
  const givenUp = wait(GIVE_UP_MS);
  if ((await Promise.race([anyFileGone(error), givenUp])) && noteReload()) {
    window.location.reload();
    return new Promise<never>(() => undefined);
  }
  await givenUp;
  throw new Error('Importing a module script failed, and reloading would not help');
};

/**
 * Reloads the page once, to pick up the files of a new deploy, for this `error` from loading a screen. Returns
 * false (and does nothing) if the page already reloaded itself in the last few seconds, or if it can't keep
 * track, so it can never loop. If the file may only have been cut off by the tab leaving, it first finds out
 * (reloadIfGone). While the tab is leaving the app through leaveFor it does nothing either, and
 * there's nothing to recover.
 */
export const reloadOnce = (error?: unknown): boolean => {
  if (Date.now() - leftAt < RELOAD_GUARD_MS) return true;
  if (isOffline()) return false; // the error boundary says so, with Reload once reconnected
  const cutOff = maybeCutOff(error);
  if (cutOff && deciding) return true;
  try {
    const last = Number(sessionStorage.getItem(RELOAD_KEY)) || 0;
    if (Date.now() - last < RELOAD_GUARD_MS) return false;
  } catch {
    return false;
  }
  if (cutOff) {
    deciding = reloadIfGone(error);
    // Screens waiting for it hear of it through untilReloaded; with none waiting there's nobody to tell.
    deciding.catch(() => (deciding = null));
    return true;
  }
  if (!noteReload()) return false;
  window.location.reload();
  return true;
};

/**
 * For a screen's import(). When its file fails to load, main.tsx reloads the page and cancels the
 * error, and the import then gives undefined instead of the screen. Wait (Loading… stays up) for the
 * reload rather than reading from undefined, which threw a TypeError just before the page went. If there
 * turns out to be no reload, this fails too, and the error boundary shows its message.
 */
export const untilReloaded = <M,>(module: M | undefined): M | Promise<M> =>
  module ?? deciding ?? new Promise<M>(() => undefined);

/** A screen's code file failed to load (Chrome, Safari and Firefox wordings), e.g. removed by a deploy. */
export const isChunkError = (error: unknown): boolean =>
  /dynamically imported module|Importing a module script failed|module script|Unable to preload/i.test(
    String((error as Error)?.message ?? error),
  );

type BoundaryProps = { children: ReactNode; resetKey?: string };
/** `failedOffline`: the screen failed while the device was offline, so the reason was the connection, not a deploy. */
type BoundaryState = { error: unknown; resetKey?: string; offline: boolean; failedOffline: boolean };

/**
 * Catches a screen that fails to render or load, so the page never goes blank. A failed code file
 * reloads the page once (a deploy replaced it); otherwise, or if that didn't help, it shows a short
 * message and a Reload button. Changing `resetKey` (the route) tries again.
 */
export class ErrorBoundary extends Component<BoundaryProps, BoundaryState> {
  state: BoundaryState = { error: null, resetKey: this.props.resetKey, offline: isOffline(), failedOffline: false };

  private readonly connectionChanged = (): void => this.setState({ offline: isOffline() });

  componentDidMount(): void {
    window.addEventListener('online', this.connectionChanged);
    window.addEventListener('offline', this.connectionChanged);
  }

  componentWillUnmount(): void {
    window.removeEventListener('online', this.connectionChanged);
    window.removeEventListener('offline', this.connectionChanged);
  }

  static getDerivedStateFromError(error: unknown): Partial<BoundaryState> {
    return { error: error ?? new Error('Unknown error'), offline: isOffline(), failedOffline: isOffline() };
  }

  static getDerivedStateFromProps(props: BoundaryProps, state: BoundaryState): Partial<BoundaryState> | null {
    return props.resetKey !== state.resetKey ? { error: null, resetKey: props.resetKey } : null;
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error('Screen failed', error, info.componentStack);
    // Beta: an error report (message and screen only), for joined testers.
    recordError(error);
    if (isChunkError(error)) reloadOnce(error);
  }

  render(): ReactNode {
    if (!this.state.error) return this.props.children;
    // Offline: no Reload (it would show the browser's error page). Reload appears by itself once reconnected.
    if (this.state.offline) {
      return (
        <main className="app-shell">
          <section className="card" role="alert">
            <h1>You’re offline</h1>
            <p>This screen isn’t stored on this device yet. Reconnect to load it; your progress is kept.</p>
          </section>
        </main>
      );
    }
    if (this.state.failedOffline) {
      return (
        <main className="app-shell">
          <section className="card" role="alert">
            <h1>You’re back online</h1>
            <p>Reload to load this screen; your progress is kept.</p>
            <button type="button" className="button primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          </section>
        </main>
      );
    }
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
