'use client';

import { ROLE_DESCRIPTION, ROLE_LABEL, type InviteAccepted, type InvitePreview } from '@sitesentry/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Wordmark } from '@/components/logo';
import { Alert, Button, Spinner, buttonClass } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const { status, session, logout, switchWorkspace, reload } = useAuth();
  const [invite, setInvite] = useState<InvitePreview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<InvitePreview>(`/invites/${encodeURIComponent(token)}`, { auth: false })
      .then(setInvite)
      .catch((err) =>
        setLoadError(
          err instanceof ApiError && err.status === 404
            ? 'This invitation link does not work. It may have been cancelled or replaced by a newer one.'
            : err instanceof ApiError
              ? err.message
              : 'Could not reach SiteSentry. Check your connection.',
        ),
      );
  }, [token]);

  const here = `/invite/${token}`;
  const signedInAs = session?.user.email ?? null;
  const rightAccount = invite && signedInAs === invite.email;

  async function accept() {
    setBusy(true);
    setError(null);
    try {
      const res = await api<InviteAccepted>(`/invites/${encodeURIComponent(token)}/accept`, { method: 'POST' });
      await reload();
      switchWorkspace(res.workspaceId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not reach SiteSentry. Check your connection.');
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-lg flex-col justify-center gap-6 px-6 py-16">
      <Wordmark />
      {loadError ? (
        <>
          <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">Invitation not found</h1>
          <Alert>{loadError}</Alert>
          <p className="m-0 text-ink-soft">Ask the person who invited you to send a new one.</p>
        </>
      ) : !invite || status === 'loading' ? (
        <div className="flex items-center gap-2 text-ink-soft" role="status">
          <Spinner /> Opening your invitation
        </div>
      ) : (
        <div className="anim-up">
          <h1 className="m-0 font-display text-4xl font-semibold leading-tight tracking-[-0.035em]">Join {invite.workspaceName}</h1>
          <p className="m-0 mt-3 text-lg text-ink-soft">
            {invite.invitedByName ?? 'Someone'} invited <strong className="text-ink">{invite.email}</strong> to join as{' '}
            {ROLE_LABEL[invite.role].toLowerCase()}.
          </p>
          <p className="m-0 mt-2 text-sm text-label">{ROLE_DESCRIPTION[invite.role]}</p>

          <div className="mt-8 flex flex-col items-start gap-4">
            {invite.problem === 'expired' ? (
              <Alert>This invitation has expired. Ask for a new one.</Alert>
            ) : invite.problem === 'used' ? (
              <>
                <Alert tone="info">This invitation has already been used.</Alert>
                <Link href="/dashboard" className="link-u font-semibold text-ink">
                  Go to your dashboard
                </Link>
              </>
            ) : status === 'anonymous' ? (
              <>
                <p className="m-0 text-ink-soft">Log in or create an account with {invite.email} to accept.</p>
                <div className="flex flex-wrap gap-3">
                  <Link href={`/signup?next=${encodeURIComponent(here)}&email=${encodeURIComponent(invite.email)}`} className={buttonClass()}>
                    Create an account
                  </Link>
                  <Link href={`/login?next=${encodeURIComponent(here)}`} className={buttonClass('outline')}>
                    Log in
                  </Link>
                </div>
              </>
            ) : rightAccount ? (
              <Button type="button" loading={busy} onClick={() => void accept()}>
                Accept and join {invite.workspaceName}
              </Button>
            ) : (
              <>
                <Alert>
                  You are logged in as {signedInAs}, but this invitation is for {invite.email}.
                </Alert>
                <Button type="button" variant="outline" onClick={() => void logout()}>
                  Log out and switch account
                </Button>
              </>
            )}
            {error ? <Alert>{error}</Alert> : null}
          </div>
        </div>
      )}
    </main>
  );
}
