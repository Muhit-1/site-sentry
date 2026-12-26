import {
  NOTICE_LABEL,
  OVERALL_HEADLINE,
  formatDuration,
  type PublicStatusPage,
} from '@sitesentry/shared';
import type { Metadata } from 'next';
import { headers } from 'next/headers';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { LogoMark } from '@/components/logo';
import { StatusBadge, StatusMark } from '@/components/status-badge';
import { UptimeBars } from '@/components/uptime-bars';
import { TONE_STROKE } from '@/lib/monitor-ui';
import { publicLook } from '@/lib/status-page-ui';
import { AutoRefresh } from './auto-refresh';

const API = process.env.API_INTERNAL_URL ?? 'http://127.0.0.1:4000';

type Params = { params: Promise<{ slug: string }> };

async function load(slug: string): Promise<PublicStatusPage | null> {
  const h = await headers();
  const forwarded = h.get('x-forwarded-for') ?? h.get('x-real-ip') ?? '';
  const res = await fetch(
    `${API}/api/v1/public/status/${encodeURIComponent(slug)}`,
    {
      cache: 'no-store',
      headers: forwarded ? { 'x-forwarded-for': forwarded } : {},
    },
  );
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Status page request failed with ${res.status}`);
  return (await res.json()) as PublicStatusPage;
}

export async function generateMetadata({ params }: Params): Promise<Metadata> {
  const { slug } = await params;
  const page = await load(slug).catch(() => null);
  if (!page) return { title: 'Status page not found' };
  return {
    title: { absolute: `${page.title}: ${OVERALL_HEADLINE[page.overall]}` },
    description: page.description ?? `Live status of ${page.title}.`,
  };
}

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'UTC',
  }) + ' UTC';

export default async function PublicStatus({ params }: Params) {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) notFound();

  const look = publicLook(page.overall);
  const banner =
    page.overall === 'outage'
      ? 'bg-down text-white'
      : page.overall === 'degraded'
        ? 'bg-[#f3e2bd] text-ink'
        : 'bg-forest text-forest-text';

  return (
    <div className="min-h-screen bg-ground">
      <AutoRefresh everyMs={60_000} />
      <main className="mx-auto max-w-[880px] px-6 pt-14 pb-10">
        <header className="anim-up">
          <h1 className="m-0 font-display text-[clamp(2rem,5vw,3rem)] font-semibold leading-[1.05] tracking-[-0.035em]">
            {page.title}
          </h1>
          {page.description ? (
            <p className="m-0 mt-2 max-w-xl text-lg text-ink-soft">
              {page.description}
            </p>
          ) : null}
        </header>

        <section
          aria-live="polite"
          className={`anim-up mt-8 flex items-center gap-4 rounded-card px-6 py-5 ${banner}`}
          style={{ animationDelay: '80ms' }}
        >
          <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/90">
            <StatusMark
              shape={look.shape}
              color={TONE_STROKE[look.tone]}
              size={16}
            />
          </span>
          <div>
            <h2 className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
              {OVERALL_HEADLINE[page.overall]}
            </h2>
            <p className="m-0 mt-0.5 text-sm opacity-80">
              Checked every minute. Updated {when(page.generatedAt)}.
            </p>
          </div>
        </section>

        {(page.maintenance ?? []).length > 0 ? (
          <section
            aria-labelledby="maint-h"
            className="anim-up mt-10"
            style={{ animationDelay: '110ms' }}
          >
            <h2
              id="maint-h"
              className="m-0 font-display text-xl font-semibold tracking-[-0.02em]"
            >
              Planned maintenance
            </h2>
            <ol className="m-0 mt-4 list-none space-y-3 p-0">
              {page.maintenance.map((w) => (
                <li
                  key={`${w.title}-${w.startsAt}`}
                  className="rounded-card border border-line bg-surface px-6 py-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span className="flex items-center gap-2 font-semibold">
                      <StatusMark
                        shape={w.active ? 'triangle' : 'ring'}
                        color={w.active ? '#7a5200' : '#1f6b50'}
                      />
                      {w.title}
                    </span>
                    <span className="font-mono text-[11px] font-semibold uppercase tracking-wide text-label">
                      {w.active ? 'Underway' : 'Scheduled'}
                    </span>
                  </div>
                  <p className="m-0 mt-1 font-mono text-xs text-label">
                    {when(w.startsAt)} → {when(w.endsAt)}
                  </p>
                  {w.services.length > 0 ? (
                    <p className="m-0 mt-2 text-ink-soft">
                      Affects {w.services.join(', ')}.
                    </p>
                  ) : null}
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        {page.notices.length > 0 ? (
          <section
            aria-labelledby="updates-h"
            className="anim-up mt-10"
            style={{ animationDelay: '140ms' }}
          >
            <h2
              id="updates-h"
              className="m-0 font-display text-xl font-semibold tracking-[-0.02em]"
            >
              Updates from the team
            </h2>
            <ol className="m-0 mt-4 list-none space-y-3 p-0">
              {page.notices.map((n) => (
                <li
                  key={n.id}
                  className="rounded-card border border-line bg-surface px-6 py-4"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                    <span className="font-semibold">{n.title}</span>
                    <span className="font-mono text-xs text-label">
                      {when(n.createdAt)}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-label">
                    {NOTICE_LABEL[n.kind]}
                  </div>
                  <p className="m-0 mt-2 whitespace-pre-line text-ink-soft">
                    {n.body}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        ) : null}

        <section
          aria-labelledby="services-h"
          className="anim-up mt-10"
          style={{ animationDelay: '200ms' }}
        >
          <div className="flex items-baseline justify-between gap-4">
            <h2
              id="services-h"
              className="m-0 font-display text-xl font-semibold tracking-[-0.02em]"
            >
              Services
            </h2>
            <span className="font-mono text-xs text-label">
              Last <span className="sm:hidden">30</span>
              <span className="max-sm:hidden">90</span> days
            </span>
          </div>
          {page.components.length === 0 ? (
            <p className="mt-4 rounded-card border border-dashed border-line bg-surface px-6 py-8 text-ink-soft">
              Nothing is listed on this page yet.
            </p>
          ) : (
            <ul className="m-0 mt-4 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
              {page.components.map((c) => (
                <li
                  key={c.name}
                  className="border-t border-line-soft px-6 py-5 first:border-t-0"
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
                    <span className="font-semibold">{c.name}</span>
                    <span className="flex items-center gap-4 text-sm">
                      <span className="font-mono text-xs text-label">
                        {c.uptime90d === null
                          ? 'No data yet'
                          : `${c.uptime90d}% uptime`}
                      </span>
                      <StatusBadge look={publicLook(c.state)} />
                    </span>
                  </div>
                  <UptimeBars days={c.days} label={c.name} />
                  <div
                    className="mt-1.5 flex justify-between font-mono text-[11px] text-label"
                    aria-hidden="true"
                  >
                    <span>
                      <span className="sm:hidden">30 days ago</span>
                      <span className="max-sm:hidden">90 days ago</span>
                    </span>
                    <span>Today</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          <p className="m-0 mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-label">
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-2 rounded-[2px] bg-mint" />{' '}
              Good day
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-2 rounded-[2px] bg-[#d9a43a]" />{' '}
              Some failed checks
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-3 w-2 rounded-[2px] bg-down" />{' '}
              Many failed checks
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block size-[5px] bg-down" /> An outage
              started that day
            </span>
            <span>Days are in UTC.</span>
          </p>
        </section>

        <section
          aria-labelledby="history-h"
          className="anim-up mt-10"
          style={{ animationDelay: '260ms' }}
        >
          <h2
            id="history-h"
            className="m-0 font-display text-xl font-semibold tracking-[-0.02em]"
          >
            Past 14 days
          </h2>
          {page.incidents.length === 0 ? (
            <p className="m-0 mt-3 text-ink-soft">
              No outages in the past 14 days.
            </p>
          ) : (
            <ul className="m-0 mt-4 list-none space-y-2 p-0">
              {page.incidents.map((i) => (
                <li
                  key={`${i.name}-${i.startedAt}`}
                  className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-panel border border-line bg-surface px-5 py-3"
                >
                  <span className="flex items-center gap-2.5">
                    <StatusMark
                      shape={i.ongoing ? 'square' : 'circle'}
                      color={TONE_STROKE[i.ongoing ? 'down' : 'up']}
                    />
                    <span className="font-medium">
                      {i.name} {i.ongoing ? 'is down' : 'was down'}
                    </span>
                  </span>
                  <span className="font-mono text-xs text-label">
                    {when(i.startedAt)}
                    {i.resolvedAt
                      ? ` · lasted ${formatDuration(new Date(i.resolvedAt).getTime() - new Date(i.startedAt).getTime())}`
                      : ' · ongoing'}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </main>

      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-[880px] flex-wrap items-center justify-between gap-3 px-6 py-6 text-sm text-label">
          <span>This page refreshes by itself every minute.</span>
          <Link
            href="/"
            className="inline-flex items-center gap-2 font-medium text-ink no-underline"
          >
            <LogoMark size={20} />
            Powered by SiteSentry
          </Link>
        </div>
      </footer>
    </div>
  );
}
