// Loading something from the beta's API for a screen: loading, an error in plain words, or the answer.
import { useEffect, useRef, useState } from 'react';
import { errorMessage } from '../api/client';

export type Load<T> = { state: 'loading' } | { state: 'error'; message: string } | { state: 'ok'; data: T };

/** Loads once per `key` (null: nothing to load). Returns the state and a retry. */
export const useLoad = <T>(key: string | null, load: () => Promise<T>): [Load<T>, () => void] => {
  const [result, setResult] = useState<Load<T>>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const loadRef = useRef(load);
  loadRef.current = load;
  useEffect(() => {
    if (key === null) return undefined;
    let live = true;
    setResult({ state: 'loading' });
    loadRef
      .current()
      .then((data) => live && setResult({ state: 'ok', data }))
      .catch((error: unknown) => live && setResult({ state: 'error', message: errorMessage(error) }));
    return () => {
      live = false;
    };
  }, [key, attempt]);
  return [result, () => setAttempt((n) => n + 1)];
};
