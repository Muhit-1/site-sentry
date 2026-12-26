'use client';

import type { IncidentFilter, IncidentListItem } from '@sitesentry/shared';
import Link from 'next/link';
import { useState } from 'react';
import { StatusBadge } from '@/components/status-badge';
import { Alert, Button } from '@/components/ui';
import { incidentDuration, incidentLook, isOpenish } from '@/lib/incident-ui';
import { shortUrl, timeAgo } from '@/lib/monitor-ui';
import { useNow } from '@/lib/use-now';
import { useQuery } from '@/lib/use-query';

const FILTERS: { id: IncidentFilter; label: string }[] = [
  { id: 'open', label: 'Open' },
  { id: 'resolved', label: 'Resolved' },
  { id: 'all', label: 'All' },
];

export default function IncidentsPage() {
  const [filter, setFilter] = useState<IncidentFilter>('open');
  const now = useNow();
  const { data, error, loading, refresh } = useQuery<IncidentListItem[]>(`/incidents?status=${filter}`, 30_000, ['incident.changed']);
  const openNow = useQuery<IncidentListItem[]>('/incidents?status=open&limit=200', 30_000, ['incident.changed']).data?.length;

  return (
    <div className="anim-up">
      <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">Incidents</h1>
      <p className="m-0 mt-1 text-ink-soft">
        An incident opens when a monitor fails three checks in a row. It closes by itself when the site is back.
      </p>

      <div role="group" aria-label="Show" className="mt-8 flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            aria-pressed={filter === f.id}
            onClick={() => setFilter(f.id)}
            className={`min-h-11 cursor-pointer rounded-full border-[1.5px] px-5 text-[15px] font-semibold transition-colors ${
              filter === f.id ? 'border-ink bg-ink text-ground' : 'border-line bg-surface text-ink hover:border-ink'
            }`}
          >
            {f.label}
            {f.id === 'open' && openNow ? <span className="ml-2 font-mono text-xs">{openNow}</span> : null}
          </button>
        ))}
      </div>

      {error && !data ? (
        <div className="mt-8 flex flex-col items-start gap-3">
          <Alert>{error}</Alert>
          <Button variant="outline" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      ) : null}

      {loading && !data && !error ? <div className="mt-6 h-40 animate-pulse rounded-card bg-sunk" aria-busy="true" /> : null}

      {error && data ? (
        <div className="mt-6">
          <Alert tone="info">Could not refresh just now, so this may be out of date. {error}</Alert>
        </div>
      ) : null}

      {data ? (
        data.length === 0 ? (
          <Empty filter={filter} />
        ) : (
          <ul className="m-0 mt-6 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
            {data.map((i) => (
              <li key={i.id} className="border-t border-line-soft first:border-t-0">
                <Link
                  href={`/incidents/${i.id}`}
                  className="flex flex-col gap-2 px-6 py-4 text-ink no-underline transition-colors hover:bg-sunk/60 md:grid md:grid-cols-[150px_minmax(0,1fr)_150px] md:items-center md:gap-6"
                >
                  <StatusBadge look={incidentLook(i.status)} />
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{i.monitorName}</div>
                    <div className="truncate text-sm text-ink-soft">{i.cause ?? shortUrl(i.monitorUrl)}</div>
                  </div>
                  <div className="font-mono text-xs text-label md:text-right">
                    <div>{timeAgo(i.openedAt, now)}</div>
                    <div>
                      {isOpenish(i.status) ? 'down for ' : 'lasted '}
                      {incidentDuration(i, now)}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </div>
  );
}

function Empty({ filter }: { filter: IncidentFilter }) {
  const text =
    filter === 'open'
      ? { title: 'No open incidents', body: 'Every monitor is up. When one fails three checks in a row, it shows here.' }
      : filter === 'resolved'
        ? { title: 'No resolved incidents yet', body: 'Finished incidents are kept here so you can look back at them.' }
        : { title: 'No incidents yet', body: 'Nothing has gone down so far.' };
  return (
    <div className="mt-6 flex flex-col items-start gap-3 rounded-card border border-dashed border-line bg-surface px-8 py-12">
      <svg width="56" height="24" viewBox="0 0 56 24" aria-hidden="true">
        <path d="M0 12 H56" fill="none" stroke="#12322a" strokeWidth="2" strokeLinecap="round" />
      </svg>
      <h2 className="m-0 font-display text-3xl font-semibold tracking-[-0.03em]">{text.title}</h2>
      <p className="m-0 max-w-md text-ink-soft">{text.body}</p>
      <Link href="/dashboard" className="link-u text-[15px] font-semibold">
        Back to monitors
      </Link>
    </div>
  );
}
