'use client';

import { useState } from 'react';
import { Alert, Button } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/** Shown until the user confirms their email address. */
export function VerifyBanner() {
  const { session } = useAuth();
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');

  if (!session || session.user.emailVerified) return null;

  async function resend() {
    setState('sending');
    setError('');
    try {
      await api<void>('/auth/resend-verification', { method: 'POST' });
      setState('sent');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send the email. Try again.');
      setState('idle');
    }
  }

  return (
    <div className="mb-8 flex flex-wrap items-center justify-between gap-4 rounded-card border border-warn/40 bg-warn/5 px-5 py-4">
      <div className="flex items-start gap-3">
        <svg width="16" height="16" viewBox="0 0 13 12" className="mt-1 shrink-0 text-warn" aria-hidden="true">
          <path d="M6.5 1 L12 11 L1 11 Z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
        </svg>
        <div>
          <p className="font-semibold">Confirm your email address</p>
          <p className="text-[15px] text-ink-soft">
            We sent a link to <span className="font-medium">{session.user.email}</span>. Alerts need a confirmed address.
          </p>
          {error ? <div className="mt-2"><Alert>{error}</Alert></div> : null}
        </div>
      </div>
      {state === 'sent' ? (
        <p className="text-[15px] font-medium">Sent. Check your inbox.</p>
      ) : (
        <Button variant="outline" loading={state === 'sending'} onClick={() => void resend()}>
          Send the link again
        </Button>
      )}
    </div>
  );
}
