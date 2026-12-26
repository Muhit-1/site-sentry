'use client';

import type { LoginInput, RegisterInput, Session, WorkspaceSummary } from '@sitesentry/shared';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, hasSessionHint, onSessionChange, refreshSession, setActiveWorkspace, setSession } from './api';
import { hasRole, type Role } from '@sitesentry/shared';

type Status = 'loading' | 'authenticated' | 'anonymous';

interface AuthState {
  status: Status;
  session: Session | null;
  /** The workspace the user is looking at: the one they last picked, or their first. */
  workspace: WorkspaceSummary | null;
  /** Switch to another workspace the user belongs to. Reloads the app on the dashboard. */
  switchWorkspace(id: string): void;
  login(input: LoginInput): Promise<void>;
  register(input: RegisterInput): Promise<void>;
  logout(): Promise<void>;
  /** Re-read the user and workspaces, for example after confirming an email. */
  reload(): Promise<void>;
}

const Context = createContext<AuthState | null>(null);
const PICKED = 'ss_workspace';

function picked(session: Session | null): WorkspaceSummary | null {
  if (!session) return null;
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(PICKED);
  } catch {
    // Storage blocked: use the first workspace.
  }
  return session.workspaces.find((w) => w.id === saved) ?? session.workspaces[0] ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setLocal] = useState<Session | null>(null);
  const [status, setStatus] = useState<Status>('loading');

  useEffect(() => {
    const off = onSessionChange((s) => {
      setActiveWorkspace(picked(s)?.id ?? null);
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

  const switchWorkspace = useCallback((id: string) => {
    try {
      localStorage.setItem(PICKED, id);
    } catch {
      // Storage blocked: the switch lasts until the page reloads.
    }
    setActiveWorkspace(id);
    window.location.assign('/dashboard');
  }, []);

  const value = useMemo<AuthState>(
    () => ({ status, session, workspace: picked(session), switchWorkspace, login, register, logout, reload }),
    [status, session, switchWorkspace, login, register, logout, reload],
  );
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(Context);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

/** True when the user's role in the current workspace is at least `minimum`. */
export function useCan(minimum: Role): boolean {
  const { workspace } = useAuth();
  return workspace ? hasRole(workspace.role, minimum) : false;
}
