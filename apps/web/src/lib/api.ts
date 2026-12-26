import type { Session } from '@sitesentry/shared';

const BASE = '/api/v1';

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields?: Record<string, string>,
    readonly retryAfterSec?: number,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<Session | null> | null = null;
const listeners = new Set<(s: Session | null) => void>();

export const getAccessToken = (): string | null => accessToken;

let activeWorkspaceId: string | null = null;
/** The workspace every request is made for, sent as X-Workspace-Id. Set by the auth provider. */
export function setActiveWorkspace(id: string | null): void {
  activeWorkspaceId = id;
}

/** True when the server left its "you have a session" flag, so a silent refresh can succeed. */
export const hasSessionHint = (): boolean =>
  typeof document !== 'undefined' && /(?:^|;\s*)ss_session=1(?:;|$)/.test(document.cookie);

/** Called whenever the session changes without the user asking (a silent refresh, or being signed out). */
export function onSessionChange(fn: (s: Session | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setSession(session: Session | null): void {
  accessToken = session?.accessToken ?? null;
  listeners.forEach((fn) => fn(session));
}

async function parse<T>(res: Response): Promise<T> {
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  const body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  if (res.ok) return body as T;
  throw new ApiError(
    typeof body.message === 'string' ? body.message : 'Something went wrong. Try again.',
    res.status,
    body.fields as Record<string, string> | undefined,
    typeof body.retryAfterSec === 'number' ? body.retryAfterSec : undefined,
  );
}

/**
 * Trades the refresh cookie for a new access token. Calls made at the same time share one request,
 * so React's double effects and parallel fetches never rotate the cookie twice.
 */
export function refreshSession(): Promise<Session | null> {
  refreshing ??= (async () => {
    try {
      const res = await fetch(`${BASE}/auth/refresh`, { method: 'POST', credentials: 'same-origin' });
      const session = await parse<Session>(res);
      setSession(session);
      return session;
    } catch {
      setSession(null);
      return null;
    } finally {
      refreshing = null;
    }
  })();
  return refreshing;
}

interface Options {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  /** Send the access token. Default true. */
  auth?: boolean;
  workspaceId?: string;
  signal?: AbortSignal;
}

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  const { method = 'GET', body, auth = true, signal } = options;
  const workspaceId = options.workspaceId ?? (auth ? activeWorkspaceId : null);

  const send = (): Promise<Response> =>
    fetch(`${BASE}${path}`, {
      method,
      signal,
      credentials: 'same-origin',
      headers: {
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
        ...(auth && accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        ...(workspaceId ? { 'X-Workspace-Id': workspaceId } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });

  let res = await send();
  if (res.status === 401 && auth && accessToken) {
    // The access token probably expired. Refresh once and retry.
    const session = await refreshSession();
    if (session) res = await send();
  }
  return parse<T>(res);
}
