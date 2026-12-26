'use client';

import {
  INTERVALS_SEC,
  type CheckRow,
  type IncidentListItem,
  type MonitorListItem,
  type ResultPoint,
  type ResultRange,
} from '@sitesentry/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { ResponseChart } from '@/components/response-chart';
import { StatusBadge, StatusMark } from '@/components/status-badge';
import { Alert, Button, Spinner } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { expiryNotes, type ExpiryNote } from '@/lib/expiry-ui';
import { formatWhen } from '@/lib/incident-ui';
import {
  TONE_STROKE,
  TONE_TEXT,
  formatInterval,
  formatMs,
  formatPercent,
  statusOf,
  timeAgo,
} from '@/lib/monitor-ui';
import { useNow } from '@/lib/use-now';
import { useQuery } from '@/lib/use-query';

const RANGES: { id: ResultRange; label: string }[] = [
  { id: '1h', label: '1 hour' },
  { id: '24h', label: '24 hours' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
];

export default function MonitorDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const canManage = useCan('admin');
  const now = useNow();

  const [range, setRange] = useState<ResultRange>('24h');
  const [busy, setBusy] = useState<'check' | 'pause' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [actionError, setActionError] = useState('');

  const monitor = useQuery<MonitorListItem>(`/monitors/${id}`, 30_000, [
    'monitor.checked',
    'monitor.changed',
    'incident.changed',
  ]);
  const results = useQuery<ResultPoint[]>(
    `/monitors/${id}/results?range=${range}`,
    60_000,
    ['monitor.checked'],
  );
  const checks = useQuery<CheckRow[]>(
    `/monitors/${id}/checks?limit=15`,
    30_000,
    ['monitor.checked'],
  );
  const openIncident = useQuery<IncidentListItem[]>(
    `/incidents?monitorId=${id}&status=open&limit=1`,
    30_000,
    ['incident.changed'],
  ).data?.[0];

  const m = monitor.data;

  async function run(kind: 'check' | 'pause', fn: () => Promise<unknown>) {
    setBusy(kind);
    setActionError('');
    try {
      await fn();
      await Promise.all([
        monitor.refresh(),
        results.refresh(),
        checks.refresh(),
      ]);
    } catch (err) {
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Something went wrong. Try again.',
      );
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    setBusy('delete');
    try {
      await api<void>(`/monitors/${id}`, { method: 'DELETE' });
      router.replace('/dashboard');
    } catch (err) {
      setConfirmDelete(false);
      setActionError(
        err instanceof ApiError
          ? err.message
          : 'Could not delete the monitor. Try again.',
      );
      setBusy(null);
    }
  }

  if (monitor.loading && !m) {
    return (
      <p className="flex items-center gap-2 text-ink-soft" role="status">
        <Spinner /> Loading monitor
      </p>
    );
  }
  if (!m) {
    return (
      <div className="flex max-w-xl flex-col items-start gap-4">
        <h1 className="m-0 font-display text-3xl font-semibold tracking-[-0.03em]">
          Monitor not found
        </h1>
        <Alert>
          {monitor.error ??
            'This monitor does not exist, or you do not have access to it.'}
        </Alert>
        <Link
          href="/dashboard"
          className="font-semibold underline underline-offset-4"
        >
          Back to all monitors
        </Link>
      </div>
    );
  }

  const look = statusOf(m);

  return (
    <div className="anim-up">
      <Link href="/dashboard" className="link-u text-sm text-ink-soft">
        ← All monitors
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <h1 className="m-0 break-words font-display text-4xl font-semibold tracking-[-0.035em]">
            {m.name}
          </h1>
          <p className="m-0 mt-1 break-all font-mono text-xs text-label">
            {m.method} · {m.url}
          </p>
          <p className="m-0 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusBadge look={look} className="text-lg" />
            <span className="text-[15px] text-ink-soft">
              {m.state === 'PAUSED'
                ? 'Checks are stopped'
                : `since ${timeAgo(m.stateChangedAt, now)}`}
            </span>
          </p>
        </div>

        {canManage ? (
          <div className="flex flex-wrap gap-3">
            <Button
              variant="outline"
              loading={busy === 'check'}
              disabled={busy !== null || m.paused}
              onClick={() =>
                void run('check', () =>
                  api(`/monitors/${id}/check-now`, { method: 'POST' }),
                )
              }
            >
              Check now
            </Button>
            <Button
              variant="outline"
              loading={busy === 'pause'}
              disabled={busy !== null}
              onClick={() =>
                void run('pause', () =>
                  api(`/monitors/${id}/${m.paused ? 'resume' : 'pause'}`, {
                    method: 'POST',
                  }),
                )
              }
            >
              {m.paused ? 'Resume' : 'Pause'}
            </Button>
            <Link
              href={`/monitors/${id}/edit`}
              className="btn-lift inline-flex min-h-12 items-center rounded-full border-[1.5px] border-ink px-6 text-[15px] font-semibold text-ink no-underline"
            >
              Edit
            </Link>
            <Button
              variant="ghost"
              className="text-down"
              disabled={busy !== null}
              onClick={() => setConfirmDelete(true)}
            >
              Delete
            </Button>
          </div>
        ) : null}
      </div>

      {openIncident ? (
        <Link
          href={`/incidents/${openIncident.id}`}
          className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-card border border-down/40 bg-down/5 px-6 py-4 text-ink no-underline transition-colors hover:bg-down/10"
        >
          <span className="flex items-center gap-3 font-semibold">
            <StatusMark shape="square" color="#b23a1f" size={14} />
            There is an open incident for this monitor
          </span>
          <span className="text-[15px] font-semibold underline underline-offset-4">
            View incident
          </span>
        </Link>
      ) : null}

      {m.maintenanceUntil ? (
        <div className="mt-6">
          <Alert tone="info">
            <span className="font-semibold">
              Planned maintenance until {formatWhen(m.maintenanceUntil)}.
            </span>{' '}
            Checks still run, but failures open no incident and send no alert.{' '}
            <Link href="/maintenance">See maintenance</Link>
          </Alert>
        </div>
      ) : null}

      {actionError ? (
        <div className="mt-6">
          <Alert>{actionError}</Alert>
        </div>
      ) : null}
      {monitor.error ? (
        <div className="mt-6">
          <Alert tone="info">
            Could not refresh just now, so this may be out of date.{' '}
            {monitor.error}
          </Alert>
        </div>
      ) : null}
      {m.lastError &&
      (m.state === 'DOWN' ||
        m.state === 'SUSPECT' ||
        m.state === 'RECOVERING') ? (
        <div className="mt-6">
          <Alert>
            <span className="font-semibold">Last check failed:</span>{' '}
            {m.lastError}
          </Alert>
        </div>
      ) : null}

      <dl className="m-0 mt-8 grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Stat
          label="Response"
          value={formatMs(m.lastLatencyMs)}
          note={m.lastStatusCode ? `status ${m.lastStatusCode}` : undefined}
        />
        <Stat label="Uptime, 24 hours" value={formatPercent(m.uptime24h)} />
        <Stat label="Uptime, 30 days" value={formatPercent(m.uptime30d)} />
        <Stat label="Last check" value={timeAgo(m.lastCheckedAt, now)} />
        <Stat
          label="Checks every"
          value={formatInterval(
            INTERVALS_SEC.includes(m.intervalSec as never)
              ? m.intervalSec
              : m.intervalSec,
          )}
        />
      </dl>

      <dl className="m-0 mt-3 grid gap-3 md:grid-cols-2">
        <ExpiryStat
          label="SSL certificate"
          note={expiryNotes(m, now).find((n) => n.kind === 'ssl')}
          detail={m.sslIssuer ? `Issued by ${m.sslIssuer}` : undefined}
          empty={
            m.url.startsWith('https:')
              ? 'Read on the next HTTPS check.'
              : 'Not used: this address is plain HTTP.'
          }
        />
        <ExpiryStat
          label="Domain registration"
          note={expiryNotes(m, now).find((n) => n.kind === 'domain')}
          empty="Looked up about once a day. Some registries do not publish a date."
        />
      </dl>

      <section
        aria-labelledby="chart-title"
        className="mt-6 rounded-card border border-line bg-surface p-6"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h2
            id="chart-title"
            className="m-0 font-display text-xl font-semibold tracking-[-0.02em]"
          >
            Response time
          </h2>
          <div
            role="group"
            aria-label="Time range"
            className="flex flex-wrap gap-1.5"
          >
            {RANGES.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={range === r.id}
                onClick={() => setRange(r.id)}
                className={`min-h-10 cursor-pointer rounded-full border-[1.5px] px-4 text-sm font-semibold transition-colors ${
                  range === r.id
                    ? 'border-ink bg-ink text-ground'
                    : 'border-line text-ink hover:border-ink'
                }`}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
        {results.loading && !results.data ? (
          <div
            className="h-[260px] animate-pulse rounded-panel bg-sunk"
            aria-busy="true"
          />
        ) : results.error && !results.data ? (
          <Alert>{results.error}</Alert>
        ) : (
          <ResponseChart points={results.data ?? []} range={range} />
        )}
        <p className="m-0 mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 font-mono text-[11px] text-label">
          <span className="inline-flex items-center gap-2">
            <svg width="18" height="8" viewBox="0 0 18 8" aria-hidden="true">
              <path d="M0 4 H18" stroke="#12322a" strokeWidth="2" />
            </svg>
            Average response
          </span>
          <span className="inline-flex items-center gap-2">
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
              <path d="M1 1 L9 9 M9 1 L1 9" stroke="#b23a1f" strokeWidth="2" />
            </svg>
            Failed checks
          </span>
        </p>
      </section>

      <section
        aria-labelledby="checks-title"
        className="mt-6 overflow-hidden rounded-card border border-line bg-surface"
      >
        <h2
          id="checks-title"
          className="m-0 border-b border-line px-6 py-4 font-display text-xl font-semibold tracking-[-0.02em]"
        >
          Recent checks
        </h2>
        {checks.data && checks.data.length > 0 ? (
          <ul className="m-0 list-none p-0">
            {checks.data.map((c) => (
              <li
                key={c.time}
                className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-t border-line-soft px-6 py-3 text-[15px] first:border-t-0"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <StatusBadge
                    look={
                      c.ok
                        ? { label: 'Passed', tone: 'up', shape: 'circle' }
                        : { label: 'Failed', tone: 'down', shape: 'square' }
                    }
                  />
                  <span className="font-mono text-xs text-label">
                    {new Date(c.time).toLocaleTimeString()}
                  </span>
                </span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-4 font-mono text-[13px]">
                  {c.statusCode !== null ? (
                    <span>status {c.statusCode}</span>
                  ) : null}
                  <span>{formatMs(c.latencyMs)}</span>
                </span>
                {c.error ? (
                  <span className="basis-full text-sm text-down">
                    {c.error}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        ) : checks.loading ? (
          <div
            className="m-6 h-24 animate-pulse rounded-panel bg-sunk"
            aria-busy="true"
          />
        ) : (
          <p className="m-0 px-6 py-8 text-ink-soft">
            No checks yet. The first one runs within a minute
            {canManage ? ', or select Check now' : ''}.
          </p>
        )}
      </section>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this monitor?"
        confirmLabel="Delete monitor"
        busy={busy === 'delete'}
        onConfirm={() => void remove()}
        onCancel={() => setConfirmDelete(false)}
      >
        <p className="m-0">
          <span className="font-semibold text-ink">{m.name}</span> will be
          deleted, along with its check history and its incidents. This cannot
          be undone.
        </p>
      </ConfirmDialog>
    </div>
  );
}

function ExpiryStat({
  label,
  note,
  detail,
  empty,
}: {
  label: string;
  note?: ExpiryNote;
  detail?: string;
  empty: string;
}) {
  return (
    <div className="rounded-card border border-line bg-surface px-5 py-4">
      <dt className="font-mono text-[11px] text-label">{label}</dt>
      {note ? (
        <dd className="m-0 mt-1">
          <span
            className={`inline-flex items-center gap-2 font-display text-xl font-semibold tracking-[-0.02em] ${TONE_TEXT[note.tone]}`}
          >
            <StatusMark
              shape={
                note.tone === 'up'
                  ? 'circle'
                  : note.tone === 'warn'
                    ? 'triangle'
                    : 'square'
              }
              color={TONE_STROKE[note.tone]}
            />
            {note.days < 0 ? `Expired ${note.when}` : `Expires ${note.when}`}
          </span>
          {detail ? (
            <span className="block font-mono text-[11px] text-label">
              {detail}
            </span>
          ) : null}
        </dd>
      ) : (
        <dd className="m-0 mt-1 text-sm text-ink-soft">{empty}</dd>
      )}
    </div>
  );
}

function Stat({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note?: string;
}) {
  return (
    <div className="rounded-card border border-line bg-surface px-5 py-4">
      <dt className="font-mono text-[11px] text-label">{label}</dt>
      <dd className="m-0 mt-1 font-display text-2xl font-semibold tracking-[-0.02em]">
        {value}
      </dd>
      {note ? (
        <p className="m-0 font-mono text-[11px] text-label">{note}</p>
      ) : null}
    </div>
  );
}
