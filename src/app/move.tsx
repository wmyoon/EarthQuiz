// Geofusion → EarthQuiz (docs/RENAME-EARTHQUIZ.md, section 5). Progress lives in localStorage, which
// belongs to one site, so earthquiz.org can't read what geofusion.pages.dev saved. The old address,
// opened normally, hands it over in the new address's fragment (#move=…), which is never sent to a
// server; the new address imports it and cleans the address. Remove this file and its two uses in
// main.tsx when the old address becomes a plain redirect (3 months after the rename).
import { useEffect, useRef, useState } from 'react';
import { exportFileName, exportProgress, importProgress, loadStore, parseProgressFile, ProgressStore, STORE_KEY } from '../store/progress';
import { levelFromXp } from '../engine/levels';
import { Logo } from '../ui/AppShell';

export const OLD_HOST = 'geofusion.pages.dev';
export const NEW_ORIGIN = 'https://earthquiz.org';
/** Written on the old address once progress has moved: later visits go straight to the new one. */
export const MOVED_KEY = 'geofusion-moved';
const PREFIX = '#move=';
/** Above this the address may be too long for some browsers: the file is offered instead. */
export const MAX_MOVE_CHARS = 400_000;

/** Only the old production address: staging. and pr-<n>. previews are left alone. */
export const isOldHost = (host = window.location.hostname): boolean => host === OLD_HOST;

const toBase64Url = (bytes: Uint8Array): string => {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (text: string): Uint8Array => {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
};
const pipe = async (bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> =>
  new Uint8Array(await new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream)).arrayBuffer());

/** The exported file as "g.<gzip, base64url>", or "j.<base64url>" where the browser can't gzip. */
export const encodeMove = async (text: string): Promise<string> => {
  const bytes = new TextEncoder().encode(text);
  if (typeof CompressionStream === 'function') return `g.${toBase64Url(await pipe(bytes, new CompressionStream('gzip')))}`;
  return `j.${toBase64Url(bytes)}`;
};

/** Back to the exported file's text; throws if the data is damaged. */
export const decodeMove = async (data: string): Promise<string> => {
  const [kind, body] = [data.slice(0, 2), data.slice(2)];
  const bytes = fromBase64Url(body);
  if (kind === 'j.') return new TextDecoder().decode(bytes);
  if (kind === 'g.' && typeof DecompressionStream === 'function') return new TextDecoder().decode(await pipe(bytes, new DecompressionStream('gzip')));
  throw new Error('unknown move data');
};

/** Anything worth keeping: rounds, XP, Dailies or a streak. */
export const hasProgress = (store: ProgressStore): boolean =>
  (store.xp ?? 0) > 0 ||
  (store.history?.length ?? 0) > 0 ||
  Object.keys(store.dailies ?? {}).length > 0 ||
  store.scopes.world.roundsPlayed > 0 ||
  store.scopes.china.roundsPlayed > 0 ||
  (store.streak?.days ?? 0) > 0;

const storedProgress = (): boolean => {
  try {
    if (localStorage.getItem(STORE_KEY) === null) return false;
  } catch {
    return false;
  }
  return hasProgress(loadStore());
};

const goToNewAddress = (hash = window.location.hash): void => {
  window.location.replace(`${NEW_ORIGIN}/${hash}`);
};

/**
 * On the old address: true when this page should go straight to the new one (nothing to move, or moved
 * already), keeping a shared link's screen. Call before rendering anything.
 */
export const redirectFromOldHost = (): boolean => {
  let moved = false;
  try {
    moved = localStorage.getItem(MOVED_KEY) !== null;
  } catch {
    // no storage: nothing to move
  }
  if (moved || !storedProgress()) {
    goToNewAddress();
    return true;
  }
  return false;
};

/** The old address's only screen when there is progress to move. */
export const MoveAway = () => {
  const [state, setState] = useState<'ready' | 'moving' | 'too-big' | 'failed'>('ready');
  const store = loadStore();
  const level = levelFromXp(store.xp ?? 0).level;

  const move = async (): Promise<void> => {
    setState('moving');
    try {
      const data = await encodeMove(exportProgress());
      if (data.length > MAX_MOVE_CHARS) {
        setState('too-big');
        return;
      }
      localStorage.setItem(MOVED_KEY, new Date().toISOString().slice(0, 10));
      window.location.assign(`${NEW_ORIGIN}/${PREFIX}${data}`);
    } catch {
      setState('failed');
    }
  };

  const download = (): void => {
    const url = URL.createObjectURL(new Blob([exportProgress()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = exportFileName();
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <main className="app-shell move-screen">
      <section className="card move-card" aria-labelledby="move-heading">
        <Logo />
        <h1 id="move-heading">Geofusion is now EarthQuiz</h1>
        <p>
          Same game, new name and address: <strong>earthquiz.org</strong>. Your progress (level {level}) is saved in this browser, so
          bring it with you in one tap.
        </p>
        <button type="button" className="button primary" onClick={() => void move()} disabled={state === 'moving'}>
          {state === 'moving' ? 'Moving…' : 'Move my progress to earthquiz.org'}
        </button>
        {state === 'too-big' || state === 'failed' ? (
          <p role="alert">
            {state === 'too-big' ? 'There’s too much to move in one tap.' : 'That didn’t work.'} Download your progress file below, then open
            EarthQuiz, start Classic, and choose Import under Your progress.
          </p>
        ) : null}
        <p className="move-small">
          <button type="button" className="text-button" onClick={download}>
            Download my progress file
          </button>{' '}
          ·{' '}
          <a href={`${NEW_ORIGIN}/`}>Continue without moving</a>
        </p>
        <p className="move-small">
          Added Geofusion to your Home Screen? Open this address in Safari, tap Move, then add EarthQuiz to your Home Screen again.
        </p>
      </section>
    </main>
  );
};

/** The move data in this page's address, if any. Read once at start, before anything else. */
export const takeMoveData = (): string | null => {
  const hash = window.location.hash;
  if (!hash.startsWith(PREFIX)) return null;
  // Out of the address bar, history and bookmarks at once.
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#/`);
  return hash.slice(PREFIX.length);
};

type Arrival = { kind: 'done'; level: number } | { kind: 'ask'; text: string; level: number } | { kind: 'failed' } | null;

/** On the new address: imports moved progress, asking first if this browser already has some. */
export const MoveArrival = ({ data }: { data: string }) => {
  const [arrival, setArrival] = useState<Arrival>(null);
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    void (async () => {
      try {
        const text = await decodeMove(data);
        const parsed = parseProgressFile(text);
        if (!parsed.ok) throw new Error(parsed.error);
        const level = levelFromXp(parsed.store.xp ?? 0).level;
        if (storedProgress()) {
          setArrival({ kind: 'ask', text, level });
          return;
        }
        importProgress(text);
        setArrival({ kind: 'done', level });
        window.dispatchEvent(new StorageEvent('storage', { key: STORE_KEY }));
      } catch {
        setArrival({ kind: 'failed' });
      }
    })();
  }, [data]);

  if (!arrival) return null;
  if (arrival.kind === 'ask') {
    return (
      <div className="move-note" role="dialog" aria-modal="false" aria-labelledby="move-ask">
        <p id="move-ask">
          <strong>Progress from Geofusion (level {arrival.level}) is ready to move in,</strong> but this browser already has EarthQuiz progress.
        </p>
        <div className="move-actions">
          <button
            type="button"
            className="button primary"
            onClick={() => {
              importProgress(arrival.text);
              setArrival({ kind: 'done', level: arrival.level });
              window.location.reload();
            }}
          >
            Replace with Geofusion’s
          </button>
          <button type="button" className="button secondary" onClick={() => setArrival(null)}>
            Keep this one
          </button>
        </div>
      </div>
    );
  }
  return (
    <div className="move-note" role="status">
      <p>
        {arrival.kind === 'done'
          ? `Your progress moved from Geofusion: level ${arrival.level}. Welcome to EarthQuiz.`
          : 'Your progress couldn’t be moved. On the old address, download your progress file, then Import it here.'}
      </p>
      <button type="button" className="text-button" onClick={() => setArrival(null)}>
        Close
      </button>
    </div>
  );
};
