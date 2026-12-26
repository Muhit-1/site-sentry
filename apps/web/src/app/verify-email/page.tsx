'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { Wordmark } from '@/components/logo';
import { Alert, Spinner } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

type State = { kind: 'working' } | { kind: 'done' } | { kind: 'failed'; message: string };

/**
 * One request per token, even if React runs the effect twice (dev strict mode) or the user
 * reloads. A confirmation link works once, so a second request would wrongly report failure.
 */
const attempts = new Map<string, Promise<void>>();
function confirmOnce(token: string): Promise<void> {
  let attempt = attempts.get(token);
  if (!attempt) {
    attempt = api<void>('/auth/verify-email', { method: 'POST', body: { token }, auth: false });
    attempts.set(token, attempt);
  }
  return attempt;
}

function Verify() {
  const token = useSearchParams().get('token');
  const { status, reload } = useAuth();
  const [state, setState] = useState<State>(
    token ? { kind: 'working' } : { kind: 'failed', message: 'This link is missing its confirmation code.' },
  );

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    confirmOnce(token)
      .then(() => !cancelled && setState({ kind: 'done' }))
      .catch((err: unknown) => {
        if (cancelled) return;
        setState({
          kind: 'failed',
          message: err instanceof ApiError ? err.message : 'Could not confirm your email. Try again.',
        });
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // If they are logged in, refresh so the "confirm your email" banner disappears.
  useEffect(() => {
    if (state.kind === 'done' && status === 'authenticated') void reload();
  }, [state.kind, status, reload]);

  return (
    <main className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-8 px-6 py-12">
      <Wordmark />
      <div className="anim-up flex flex-col gap-4">
        {state.kind === 'working' ? (
          <>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.03em]">Confirming your email</h1>
            <p className="flex items-center gap-2 text-ink-soft">
              <Spinner /> One moment.
            </p>
          </>
        ) : null}
        {state.kind === 'done' ? (
          <>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.03em]">Email confirmed</h1>
            <Alert tone="success">Thanks. Your address is confirmed.</Alert>
            <Link
              href="/dashboard"
              className="btn-lift inline-flex min-h-12 items-center justify-center self-start rounded-full bg-ink px-6 text-[15px] font-semibold text-ground no-underline"
            >
              Go to your dashboard
            </Link>
          </>
        ) : null}
        {state.kind === 'failed' ? (
          <>
            <h1 className="font-display text-3xl font-semibold tracking-[-0.03em]">We could not confirm your email</h1>
            <Alert>{state.message}</Alert>
            <Link href="/dashboard" className="font-semibold text-ink underline underline-offset-4">
              Log in and request a new link
            </Link>
          </>
        ) : null}
      </div>
    </main>
  );
}

export default function VerifyEmailPage() {
  return (
    <Suspense>
      <Verify />
    </Suspense>
  );
}
