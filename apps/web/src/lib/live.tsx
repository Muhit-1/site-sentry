'use client';

import { LIVE_PATH, type LiveEvent, type LiveEventType } from '@sitesentry/shared';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { getAccessToken, refreshSession } from './api';

export type LiveStatus = 'connecting' | 'live' | 'offline';

interface LiveContext {
  status: LiveStatus;
  subscribe(types: readonly LiveEventType[], fn: (e: LiveEvent) => void): () => void;
}

const Context = createContext<LiveContext | null>(null);

/**
 * One live connection per tab, for the workspace on screen. Pages subscribe to the kinds of change
 * they show and reload when one arrives. If the connection drops, pages keep polling as before.
 */
export function LiveProvider({ workspaceId, children }: { workspaceId: string; children: ReactNode }) {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const listeners = useRef(new Set<{ types: readonly LiveEventType[]; fn: (e: LiveEvent) => void }>());
  const [value] = useState<Omit<LiveContext, 'status'>>(() => ({
    subscribe(types, fn) {
      const entry = { types, fn };
      listeners.current.add(entry);
      return () => listeners.current.delete(entry);
    },
  }));

  useEffect(() => {
    let denials = 0;
    const socket: Socket = io({
      path: LIVE_PATH,
      addTrailingSlash: false,
      // A function, so every reconnect sends the newest access token.
      auth: (cb) => cb({ token: getAccessToken(), workspaceId }),
      reconnectionDelay: 2000,
      reconnectionDelayMax: 30_000,
    });
    socket.on('ready', () => {
      denials = 0;
      setStatus('live');
    });
    socket.on('denied', () => {
      setStatus('offline');
      // Usually an expired access token: get a new one and try again, but not forever.
      if (++denials <= 3) void refreshSession().then((s) => s && socket.connect());
    });
    socket.on('disconnect', () => setStatus('offline'));
    socket.io.on('reconnect_attempt', () => setStatus('connecting'));
    socket.on('live', (event: LiveEvent) => {
      for (const l of listeners.current) if (l.types.includes(event.type)) l.fn(event);
    });
    return () => {
      socket.disconnect();
    };
  }, [workspaceId]);

  return <Context.Provider value={{ status, ...value }}>{children}</Context.Provider>;
}

export function useLiveStatus(): LiveStatus | null {
  return useContext(Context)?.status ?? null;
}

/** Calls `fn` (at most every 400 ms) when one of `types` arrives. A no-op outside the app shell. */
export function useLiveEvents(types: readonly LiveEventType[] | undefined, fn: () => void): void {
  const ctx = useContext(Context);
  const latest = useRef(fn);
  latest.current = fn;
  const key = types?.join(',') ?? '';

  useEffect(() => {
    if (!ctx || !key) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = ctx.subscribe(key.split(',') as LiveEventType[], () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        latest.current();
      }, 400);
    });
    return () => {
      off();
      if (timer) clearTimeout(timer);
    };
  }, [ctx, key]);
}
