'use client';

import { VerifyBanner } from '@/components/verify-banner';
import { useAuth } from '@/lib/auth';

export default function DashboardPage() {
  const { session, workspace } = useAuth();
  const first = session?.user.name?.split(' ')[0];

  return (
    <div className="anim-up">
      <VerifyBanner />
      <h1 className="font-display text-4xl font-semibold tracking-[-0.035em]">
        {first ? `Welcome, ${first}` : 'Welcome'}
      </h1>
      <p className="mt-2 text-ink-soft">
        You are in <span className="font-semibold text-ink">{workspace?.name}</span>
        {workspace ? <span className="font-mono text-xs text-label"> · {workspace.role}</span> : null}
      </p>
    </div>
  );
}
