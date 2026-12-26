'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import type { IncidentListItem } from '@sitesentry/shared';
import { Wordmark } from '@/components/logo';
import { Spinner } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { LiveProvider, useLiveStatus } from '@/lib/live';
import { useQuery } from '@/lib/use-query';

/** Pages that exist. Each page adds itself here when it is built. */
const NAV = [
  { href: '/dashboard', label: 'Dashboard' },
  { href: '/incidents', label: 'Incidents' },
  { href: '/alerts', label: 'Alerts' },
  { href: '/status-pages', label: 'Status pages' },
];

/** How many incidents are open right now, for the badge on the Incidents link. */
function useOpenIncidentCount(): number {
  const { data } = useQuery<IncidentListItem[]>(
    '/incidents?status=open&limit=200',
    60_000,
    ['incident.changed'],
  );
  return data?.length ?? 0;
}

/** Only mounted once signed in, so it never asks for incidents before there is a workspace. */
function MainNav({ pathname }: { pathname: string }) {
  const openIncidents = useOpenIncidentCount();
  return (
    <nav
      aria-label="Main"
      className="order-3 flex w-full gap-1 overflow-x-auto sm:order-none sm:w-auto"
    >
      {NAV.map((item) => {
        const active =
          pathname === item.href || pathname.startsWith(`${item.href}/`);
        const count = item.href === '/incidents' ? openIncidents : 0;
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? 'page' : undefined}
            aria-label={count > 0 ? `${item.label}, ${count} open` : undefined}
            className={`inline-flex shrink-0 items-center gap-2 rounded-full px-3.5 py-2 text-[15px] font-medium no-underline transition-colors ${
              active ? 'bg-ink text-ground' : 'text-ink-soft hover:bg-sunk'
            }`}
          >
            {item.label}
            {count > 0 ? (
              <span
                aria-hidden="true"
                className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 font-mono text-[11px] font-semibold ${
                  active ? 'bg-ground text-down' : 'bg-down text-white'
                }`}
              >
                {count}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}

/** A small dot that says whether pages update by themselves right now. */
function LiveDot() {
  const status = useLiveStatus();
  if (!status) return null;
  const label =
    status === 'live'
      ? 'Live'
      : status === 'connecting'
        ? 'Connecting'
        : 'Updates every minute';
  return (
    <span
      className="hidden items-center gap-1.5 font-mono text-[11px] uppercase tracking-wide text-label xl:inline-flex"
      title={
        status === 'live'
          ? 'Changes appear as they happen.'
          : 'The live connection is down. Pages still refresh on their own.'
      }
      role="status"
    >
      <span
        className={`inline-block size-2 rounded-full ${status === 'live' ? 'bg-mint anim-pulse' : status === 'connecting' ? 'bg-line' : 'border border-label'}`}
      />
      {label}
    </span>
  );
}

export default function AppLayout({ children }: { children: ReactNode }) {
  const { status, session, workspace, switchWorkspace, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (status === 'anonymous')
      router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [status, pathname, router]);

  if (status !== 'authenticated' || !session) {
    return (
      <div
        className="flex min-h-screen items-center justify-center gap-2 text-ink-soft"
        role="status"
      >
        <Spinner /> Loading your workspace
      </div>
    );
  }

  if (!workspace) {
    return (
      <div
        className="flex min-h-screen items-center justify-center text-ink-soft"
        role="status"
      >
        You are not in any workspace yet. Ask for an invitation, or create an
        account with a workspace of your own.
      </div>
    );
  }

  return (
    <LiveProvider workspaceId={workspace.id}>
      <div className="flex min-h-screen flex-col">
        <header className="border-b border-line bg-ground">
          <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-x-6 gap-y-3 px-6 py-3">
            <div className="flex items-center gap-4">
              <Wordmark href="/dashboard" size={28} />
              {workspace && session.workspaces.length > 1 ? (
                <label className="hidden items-center gap-2 rounded-full border border-line bg-surface py-1 pr-1 pl-3 text-sm sm:inline-flex">
                  <span className="sr-only">Workspace</span>
                  <select
                    value={workspace.id}
                    onChange={(e) => switchWorkspace(e.target.value)}
                    className="max-w-[12rem] cursor-pointer truncate bg-transparent pr-1 outline-none"
                  >
                    {session.workspaces.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.name}
                        {w.isDemo ? ' (read only)' : ''}
                      </option>
                    ))}
                  </select>
                </label>
              ) : workspace ? (
                <span className="hidden items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-sm sm:inline-flex">
                  {workspace.name}
                  {workspace.isDemo ? (
                    <span className="font-mono text-[10px] uppercase tracking-wide text-label">
                      read only
                    </span>
                  ) : null}
                </span>
              ) : null}
            </div>

            <MainNav pathname={pathname} />

            <div className="flex items-center gap-3 text-sm">
              <LiveDot />
              <span className="hidden max-w-[14rem] truncate text-ink-soft xl:inline">
                {session.user.email}
              </span>
              <Link
                href="/settings"
                aria-current={
                  pathname.startsWith('/settings') ? 'page' : undefined
                }
                className={`inline-flex min-h-11 items-center rounded-full px-3.5 font-medium no-underline ${
                  pathname.startsWith('/settings')
                    ? 'bg-ink text-ground'
                    : 'text-ink-soft hover:bg-sunk'
                }`}
              >
                Settings
              </Link>
              <button
                type="button"
                onClick={() =>
                  void logout().then(() => router.replace('/login'))
                }
                className="min-h-11 cursor-pointer rounded-full border-[1.5px] border-ink px-4 font-semibold hover:bg-sunk"
              >
                Log out
              </button>
            </div>
          </div>
        </header>
        <main className="mx-auto w-full max-w-[1240px] flex-1 px-6 py-10">
          {children}
        </main>
      </div>
    </LiveProvider>
  );
}
