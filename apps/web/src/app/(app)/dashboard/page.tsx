'use client';

import type { MonitorListItem } from '@sitesentry/shared';
import Link from 'next/link';
import { Sparkline } from '@/components/sparkline';
import { StatusBadge, StatusMark } from '@/components/status-badge';
import { Alert, Button } from '@/components/ui';
import { VerifyBanner } from '@/components/verify-banner';
import { useAuth, useCan } from '@/lib/auth';
import { expiringSoon } from '@/lib/expiry-ui';
import {
  formatMs,
  formatPercent,
  needsAttention,
  shortUrl,
  statusOf,
  timeAgo,
} from '@/lib/monitor-ui';
import { useNow } from '@/lib/use-now';
import { useQuery } from '@/lib/use-query';

const GRID =
  'md:grid md:grid-cols-[minmax(0,2.2fr)_minmax(0,1.4fr)_88px_84px_110px] md:items-center md:gap-4';

export default function DashboardPage() {
  const { workspace } = useAuth();
  const canManage = useCan('admin');
  const { data, error, loading, refresh } = useQuery<MonitorListItem[]>(
    '/monitors',
    60_000,
    ['monitor.checked', 'monitor.changed', 'incident.changed'],
  );
  const now = useNow();

  return (
    <div className="anim-up">
      <VerifyBanner />

      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">
            Monitors
          </h1>
          <p className="m-0 mt-1 text-ink-soft">
            {workspace?.name}
            {workspace?.isDemo
              ? ' · you can look around, but not change anything'
              : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Link
            href="/maintenance"
            className="link-u text-[15px] font-semibold text-ink no-underline"
          >
            Maintenance
          </Link>
          {canManage ? (
            <Link
              href="/monitors/new"
              className="btn-lift inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-ground no-underline"
            >
              <span aria-hidden="true">+</span> Add monitor
            </Link>
          ) : null}
        </div>
      </div>

      {error && !data ? (
        <div className="mt-8 flex flex-col items-start gap-3">
          <Alert>{error}</Alert>
          <Button variant="outline" onClick={() => void refresh()}>
            Try again
          </Button>
        </div>
      ) : null}

      {loading && !data && !error ? <Skeleton /> : null}

      {data ? (
        data.length === 0 ? (
          <EmptyState canManage={canManage} />
        ) : (
          <>
            <Summary monitors={data} />
            <ExpiryNotice monitors={data} now={now} />
            {error ? (
              <div className="mt-4">
                <Alert tone="info">
                  Could not refresh just now, so this may be out of date.{' '}
                  {error}
                </Alert>
              </div>
            ) : null}
            <section
              aria-label="Monitors"
              className="mt-6 overflow-hidden rounded-card border border-line bg-surface"
            >
              <div
                aria-hidden="true"
                className={`hidden border-b border-line px-6 py-3 font-mono text-[11px] text-label ${GRID}`}
              >
                <span>Monitor</span>
                <span>Status</span>
                <span>Last hour</span>
                <span className="text-right">Response</span>
                <span className="whitespace-nowrap text-right">
                  Uptime, 24 h
                </span>
              </div>
              <ul className="m-0 list-none p-0">
                {data.map((m) => (
                  <li
                    key={m.id}
                    className="border-t border-line-soft first:border-t-0"
                  >
                    <MonitorRow monitor={m} now={now} />
                  </li>
                ))}
              </ul>
            </section>
          </>
        )
      ) : null}
    </div>
  );
}

function Summary({ monitors }: { monitors: MonitorListItem[] }) {
  const attention = monitors.filter(needsAttention);
  const down = monitors.filter((m) => m.state === 'DOWN').length;
  const paused = monitors.filter((m) => m.state === 'PAUSED').length;
  const maintenance = monitors.filter((m) => m.state === 'MAINTENANCE').length;
  const running = monitors.length - paused - maintenance;
  const allGood = attention.length === 0;

  return (
    <div
      role="status"
      className={`mt-8 flex flex-wrap items-center justify-between gap-4 rounded-card border px-6 py-5 ${
        allGood
          ? 'border-line bg-surface'
          : down > 0
            ? 'border-down/40 bg-down/5'
            : 'border-warn/40 bg-warn/5'
      }`}
    >
      <p className="m-0 flex items-center gap-3 font-display text-2xl font-semibold tracking-[-0.02em]">
        {allGood ? (
          <StatusMark shape="circle" color="#12322a" size={16} />
        ) : down > 0 ? (
          <StatusMark shape="square" color="#b23a1f" size={16} />
        ) : (
          <StatusMark shape="triangle" color="#7a5200" size={16} />
        )}
        {running === 0
          ? maintenance > 0
            ? 'All running monitors are under maintenance'
            : 'All monitors are paused'
          : allGood
            ? running === 1
              ? 'Your monitor is up'
              : `All ${running} monitors are up`
            : `${attention.length} of ${running} monitor${running === 1 ? '' : 's'} need${attention.length === 1 ? 's' : ''} attention`}
      </p>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <dl className="m-0 flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs text-label">
          <Count
            label="up"
            value={monitors.filter((m) => m.state === 'UP' && !m.slow).length}
          />
          <Count label="down" value={down} />
          {maintenance > 0 ? (
            <Count label="maintenance" value={maintenance} />
          ) : null}
          <Count label="paused" value={paused} />
        </dl>
        {down > 0 ? (
          <Link href="/incidents" className="link-u text-[15px] font-semibold">
            See incidents
          </Link>
        ) : null}
      </div>
    </div>
  );
}

function Count({ label, value }: { label: string; value: number }) {
  return (
    <div className="flex items-baseline gap-1.5">
      <dd className="m-0 text-base font-semibold text-ink">{value}</dd>
      <dt>{label}</dt>
    </div>
  );
}

function MonitorRow({
  monitor: m,
  now,
}: {
  monitor: MonitorListItem;
  now: number;
}) {
  const look = statusOf(m);
  return (
    <Link
      href={`/monitors/${m.id}`}
      className={`flex flex-col gap-3 px-6 py-4 text-ink no-underline transition-colors hover:bg-sunk/60 ${GRID}`}
    >
      <div className="min-w-0">
        <div className="truncate font-semibold">{m.name}</div>
        <div className="truncate font-mono text-[11px] text-label">
          {shortUrl(m.url)}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge look={look} />
        {m.lastCheckedAt ? (
          <span className="font-mono text-[11px] text-label md:hidden">
            {timeAgo(m.lastCheckedAt, now)}
          </span>
        ) : null}
      </div>
      <div className="hidden md:block">
        <Sparkline values={m.spark} tone={look.tone} />
      </div>
      <div className="flex gap-6 font-mono text-[13px] md:contents">
        <span className="md:text-right">
          <span className="mr-1.5 text-label md:hidden">Response</span>
          {formatMs(m.lastLatencyMs)}
        </span>
        <span className="md:text-right">
          <span className="mr-1.5 text-label md:hidden">Uptime</span>
          {formatPercent(m.uptime24h)}
        </span>
      </div>
    </Link>
  );
}

function EmptyState({ canManage }: { canManage: boolean }) {
  return (
    <div className="mt-10 flex flex-col items-start gap-4 rounded-card border border-dashed border-line bg-surface px-8 py-12">
      <svg width="56" height="24" viewBox="0 0 56 24" aria-hidden="true">
        <path
          d="M0 14 H18 L22 10 L27 20 L32 4 L36 14 H56"
          fill="none"
          stroke="#12322a"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <h2 className="m-0 font-display text-3xl font-semibold tracking-[-0.03em]">
        No monitors yet
      </h2>
      <p className="m-0 max-w-md text-ink-soft">
        {canManage
          ? 'Add a website and SiteSentry will check it every minute, open an incident if it goes down, and tell you once.'
          : 'Ask an admin of this workspace to add the first website to monitor.'}
      </p>
      {canManage ? (
        <Link
          href="/monitors/new"
          className="btn-lift inline-flex min-h-12 items-center gap-2 rounded-full bg-ink px-6 text-[15px] font-semibold text-ground no-underline"
        >
          Add your first monitor
        </Link>
      ) : null}
    </div>
  );
}

function Skeleton() {
  return (
    <div
      className="mt-8 flex flex-col gap-3"
      aria-busy="true"
      aria-label="Loading monitors"
    >
      <div className="h-[76px] animate-pulse rounded-card bg-sunk" />
      <div className="h-[220px] animate-pulse rounded-card bg-sunk" />
    </div>
  );
}

/** Certificates and domains that run out within two weeks, or already have. */
function ExpiryNotice({
  monitors,
  now,
}: {
  monitors: MonitorListItem[];
  now: number;
}) {
  const items = monitors.flatMap((m) =>
    expiringSoon(m, now).map((n) => ({ m, n })),
  );
  if (items.length === 0) return null;
  items.sort((a, b) => a.n.days - b.n.days);
  return (
    <section
      aria-label="Expiring soon"
      className="mt-4 rounded-card border border-warn/40 bg-warn/5 px-6 py-4"
    >
      <p className="m-0 flex items-center gap-2 font-semibold">
        <StatusMark shape="triangle" color="#7a5200" />
        Renew soon
      </p>
      <ul className="m-0 mt-2 list-none space-y-1 p-0 text-[15px]">
        {items.map(({ m, n }) => (
          <li key={`${m.id}-${n.kind}`}>
            <Link href={`/monitors/${m.id}`} className="font-semibold">
              {m.name}
            </Link>
            <span className="text-ink-soft">
              : {n.label.toLowerCase()} {n.days < 0 ? 'expired' : 'expires'}{' '}
              {n.when}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
