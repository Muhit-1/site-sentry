'use client';

import type { MonitorInput, MonitorListItem } from '@sitesentry/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { MonitorForm } from '@/components/monitor-form';
import { Alert, Spinner } from '@/components/ui';
import { api } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { useQuery } from '@/lib/use-query';

export default function EditMonitorPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { workspace } = useAuth();
  const canManage = useCan('admin');
  const { data, error, loading } = useQuery<MonitorListItem>(`/monitors/${id}`);

  useEffect(() => {
    if (workspace && !canManage) router.replace(`/monitors/${id}`);
  }, [workspace, canManage, id, router]);

  if (!canManage) return null;

  return (
    <div className="anim-up mx-auto max-w-xl">
      <Link href={`/monitors/${id}`} className="link-u text-sm text-ink-soft">
        ← Back to monitor
      </Link>
      <h1 className="mb-8 mt-4 font-display text-4xl font-semibold tracking-[-0.035em]">Edit monitor</h1>

      {loading ? (
        <p className="flex items-center gap-2 text-ink-soft" role="status">
          <Spinner /> Loading
        </p>
      ) : null}
      {error && !data ? <Alert>{error}</Alert> : null}
      {data ? (
        <MonitorForm
          initial={data}
          submitLabel="Save changes"
          onCancel={() => router.push(`/monitors/${id}`)}
          onSubmit={async (input: MonitorInput) => {
            await api<MonitorListItem>(`/monitors/${id}`, { method: 'PATCH', body: input });
            router.push(`/monitors/${id}`);
          }}
        />
      ) : null}
    </div>
  );
}
