import { useEffect, useState } from 'react';
import { msg, type MessageRef } from '@repox/i18n';
import { ApiError } from './api';

export type Resource<T> = { state: 'loading'; data: T | null } | { state: 'ready'; data: T } | { state: 'failed'; data: null; error: MessageRef };

export const errorRef = (error: unknown): MessageRef => (error instanceof ApiError ? error.ref : msg('error.internal'));

/** Loads when `key` changes and keeps the previous value on screen meanwhile. A null key loads nothing. */
export function useResource<T>(key: string | null, load: (signal: AbortSignal) => Promise<T>): Resource<T> {
  const [resource, setResource] = useState<Resource<T>>({ state: 'loading', data: null });
  useEffect(() => {
    if (key === null) return;
    const controller = new AbortController();
    setResource((previous) => ({ state: 'loading', data: previous.data }));
    load(controller.signal).then(
      (data) => { if (!controller.signal.aborted) setResource({ state: 'ready', data }); },
      (error: unknown) => { if (!controller.signal.aborted) setResource({ state: 'failed', data: null, error: errorRef(error) }); },
    );
    return () => controller.abort();
    // `load` is a fresh closure on every render; `key` identifies the request.
  }, [key]);
  return resource;
}

export function useStored<T extends string>(key: string, initial: T, valid: (value: string | null) => value is T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => {
    const stored = localStorage.getItem(key);
    return valid(stored) ? stored : initial;
  });
  return [value, (next) => { localStorage.setItem(key, next); setValue(next); }];
}
