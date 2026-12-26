'use client';

import type { LoginInput, RegisterInput, Session, WorkspaceSummary } from '@sitesentry/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, hasSessionHint, onSessionChange, refreshSession, setSession } from './api';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthState {
  status: Status;
  session: Session | null;
  /** The workspace the user is looking at (their first one for now). */
  workspace: WorkspaceSummary | null;
  login(input: LoginInput): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>;
  /** Re-read the user and workspaces, for example after confirming an email. */
  reload(): Promise<void>;
}

const Context = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setLocal] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>('loading');

  useEffect(() => {
    const off = onSessionChange((s) => {
      setLocal(s);
      setStatus(s ? 'authenticated' : 'anonymous');
    });
    // Visitors without a session make no request at all, so the console stays clean.
    if (hasSessionHint()) void refreshSession();
    else setSession(null);
    return off;
  }, []);

  const login = useCallback(async (input: LoginInput) => {
    setSession(await api<Session>('/auth/login', { method: 'POST', body: input, auth: false }));
  }, []);

  const register = useCallback(async (input: RegisterInput) => {
    setSession(await api<Session>('/auth/register', { method: 'POST', body: input, auth: false }));
  }, []);

  const logout = useCallback(async () => {
    try {
      await api<void>('/auth/logout', { method: 'POST', auth: false });
    } finally {
      setSession(null);
    }
  }, []);

  const reload = useCallback(async () => {
    setSession(await api<Session>('/auth/me'));
  }, []);

  const value = useMemo<AuthState>(
    () => ({ status, session, workspace: session?.workspaces[0] ?? null, login, register, logout, reload }),
    [status, session, login, register, logout, reload],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
