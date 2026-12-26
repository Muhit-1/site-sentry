'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { LiveEventType } from '@sitesentry/shared';
import { ApiError, api } from './api';
import { useLiveEvents } from './live';

export interface Query<T> {
  data: T | null;
  /** A message to show, set when the last load failed. Old data stays visible. */
  error: string | null;
  /** True until the first result (or error) arrives. */
  loading: boolean;
  /** Load again now, keeping what is on screen. */
  refresh: () => Promise<void>;
}

/**
 * Loads `path` from the API and reloads it every `everyMs` while the tab is visible. A failed
 * reload keeps the old data on screen and shows a message, so a short network blip never blanks
 * the page. Pass `null` to wait (for example until an id is known).
 */
export function useQuery<T>(path: string | null, everyMs = 0, live?: readonly LiveEventType[]): Query<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(path !== null);
  const latest = useRef(0);

  const load = useCallback(async () => {
    if (path === null) return;
    const ticket = ++latest.current;
    try {
      const result = await api<T>(path);
      if (ticket !== latest.current) return; // a newer request already answered
      setData(result);
      setError(null);
    } catch (err) {
      if (ticket !== latest.current) return;
      setError(err instanceof ApiError ? err.message : 'Could not reach SiteSentry. Check your connection.');
    } finally {
      if (ticket === latest.current) setLoading(false);
    }
  }, [path]);

  useEffect(() => {
    setData(null);
    setError(null);
    setLoading(path !== null);
    void load();
    if (!everyMs) return;
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') void load();
    }, everyMs);
    const onVisible = () => document.visibilityState === 'visible' && void load();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      latest.current++; // ignore anything still in flight
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [path, everyMs, load]);

  // Reload as soon as the server says something relevant changed.
  useLiveEvents(path === null ? undefined : live, () => void load());

  return { data, error, loading, refresh: load };
}
