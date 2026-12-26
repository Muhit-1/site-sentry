'use client';

import type { MonitorInput, MonitorListItem } from '@sitesentry/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { MonitorForm } from '@/components/monitor-form';
import { api } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';

export default function NewMonitorPage() {
  const router = useRouter();
  const { workspace } = useAuth();
  const canManage = useCan('admin');

  // A viewer or member has nothing to do here.
  useEffect(() => {
    if (workspace && !canManage) router.replace('/dashboard');
  }, [workspace, canManage, router]);

  if (!canManage) return null;

  return (
    <div className="anim-up mx-auto max-w-xl">
      <Link href="/dashboard" className="link-u text-sm text-ink-soft">
        ← All monitors
      </Link>
      <h1 className="mb-2 mt-4 font-display text-4xl font-semibold tracking-[-0.035em]">Add a monitor</h1>
      <p className="mb-8 mt-0 text-ink-soft">
        Enter an address and choose how often to check it. Use Test now to see the result before you save.
      </p>
      <MonitorForm
        submitLabel="Save monitor"
        onCancel={() => router.push('/dashboard')}
        onSubmit={async (input: MonitorInput) => {
          const created = await api<MonitorListItem>('/monitors', { method: 'POST', body: input });
          router.push(`/monitors/${created.id}`);
        }}
      />
    </div>
  );
}
