import Link from 'next/link';
import { LogoMark } from '@/components/logo';
import { StatusChip } from './status-chip';

const GITHUB = 'https://github.com/Muhit-1';
/** Set NEXT_PUBLIC_PORTFOLIO_URL to show the Portfolio button. It is hidden until then. */
const PORTFOLIO = process.env.NEXT_PUBLIC_PORTFOLIO_URL;

const LINK = 'link-u self-start text-forest-link';
const HEADING = 'mb-1 font-mono text-[11px] text-forest-label';

export function SiteFooter() {
  return (
    <footer className="bg-forest-deep text-[15px] text-forest-soft">
      <div className="mx-auto max-w-[1240px] px-6 pb-8 pt-20 sm:px-8">
        <div className="reveal flex flex-wrap gap-x-10 gap-y-12">
          <div className="flex flex-[2_1_320px] flex-col gap-[18px]">
            <span className="flex items-center gap-3 font-display text-2xl font-bold tracking-[-0.02em] text-forest-text">
              <LogoMark size={44} />
              SiteSentry
            </span>
            <p className="m-0 max-w-[360px]">
              Website and server monitoring that sends one clear alert, keeps a public status page and suggests where
              to look.
            </p>
            <StatusChip />
          </div>

          <nav aria-label="Product" className="flex flex-[1_1_150px] flex-col gap-2.5">
            <span className={HEADING}>Product</span>
            <a className={LINK} href="#demo">
              Live demo
            </a>
            <a className={LINK} href="#how">
              How it works
            </a>
            <Link className={LINK} href="/signup">
              Sign up
            </Link>
          </nav>

          <nav aria-label="Resources" className="flex flex-[1_1_150px] flex-col gap-2.5">
            <span className={HEADING}>Resources</span>
            <a className={LINK} href="https://github.com/Muhit-1/site-sentry">
              Source on GitHub
            </a>
            <Link className={LINK} href="/login">
              Log in
            </Link>
          </nav>
        </div>

        <div className="reveal mt-16 flex flex-wrap items-end justify-between gap-6 border-t border-forest-rule pt-8">
          <p className="m-0 font-display text-[clamp(26px,3vw,40px)] font-semibold leading-[1.1] tracking-[-0.03em] text-forest-text">
            Designed and built by
            <br />
            <a href={GITHUB} className="border-b-2 border-forest-line text-mint no-underline hover:border-mint">
              Muhit Rahman Kayeem
            </a>
          </p>
          <div className="flex flex-wrap gap-3">
            <a
              href={GITHUB}
              className="btn-lift inline-flex min-h-11 items-center gap-2 rounded-full border border-forest-line px-[18px] text-sm text-forest-text no-underline"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
                <path
                  d="M8 1.5 A6.5 6.5 0 0 0 5.9 14.2 V12 C4 12.4 3.6 11 3.6 11 M10.1 14.2 V11.6 A1.8 1.8 0 0 0 9.6 10.2 C11.6 10 13 9.2 13 6.8 A3 3 0 0 0 12.2 4.7 A2.7 2.7 0 0 0 12.1 2.6 S11.4 2.4 9.9 3.4 A8 8 0 0 0 6.1 3.4 C4.6 2.4 3.9 2.6 3.9 2.6 A2.7 2.7 0 0 0 3.8 4.7 A3 3 0 0 0 3 6.8 C3 9.2 4.4 10 6.4 10.2 A1.8 1.8 0 0 0 5.9 11.6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
              GitHub
            </a>
            {PORTFOLIO ? (
              <a
                href={PORTFOLIO}
                className="btn-lift group inline-flex min-h-11 items-center gap-2 rounded-full bg-ground px-[18px] text-sm font-semibold text-forest-deep no-underline"
              >
                Portfolio{' '}
                <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
                  →
                </span>
              </a>
            ) : null}
          </div>
        </div>

        <div className="mt-10 flex flex-wrap justify-between gap-4 font-mono text-[11px] text-forest-label">
          <span>© 2026 SiteSentry (working name)</span>
          <span>Demo login: demo@example.com · read only</span>
          <a className="link-u text-forest-label" href="#top">
            Back to top ↑
          </a>
        </div>
      </div>
    </footer>
  );
}
