'use client';

import Link from 'next/link';
import { Wordmark } from '@/components/logo';
import { useAuth } from '@/lib/auth';

const NAV = [
  { href: '#demo', label: 'Live demo' },
  { href: '#how', label: 'How it works' },
  { href: 'https://github.com/Muhit-1/site-sentry', label: 'Source' },
];

const PRIMARY =
  'btn-lift inline-flex min-h-11 items-center gap-2 rounded-full bg-ink px-5 text-[15px] font-semibold text-ground no-underline';

export function SiteHeader() {
  const { status } = useAuth();
  const signedIn = status === 'authenticated';

  return (
    <header className="anim-fade border-b border-line-soft">
      <div className="mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-4 px-6 py-5 sm:px-8">
        <Wordmark />

        <nav aria-label="Main" className="order-3 flex w-full flex-wrap gap-x-7 gap-y-2 text-[15px] sm:order-none sm:w-auto">
          {NAV.map((item) => (
            <a key={item.href} href={item.href} className="link-u text-ink">
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex items-center gap-5">
          {signedIn ? (
            <Link href="/dashboard" className={PRIMARY}>
              Open dashboard <span aria-hidden="true">→</span>
            </Link>
          ) : (
            <>
              <Link href="/login" className="link-u text-[15px] text-ink">
                Log in
              </Link>
              <a href="#demo" className={`${PRIMARY} group`}>
                Try the demo{' '}
                <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
                  →
                </span>
              </a>
            </>
          )}
        </div>
      </div>
    </header>
  );
}
