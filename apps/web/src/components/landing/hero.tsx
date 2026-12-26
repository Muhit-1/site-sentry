import Link from 'next/link';
import { anim, EASE_WIPE } from '@/lib/motion';

/** The title lands line by line, then the red pulse underlines "customers." and points down. */
export function Hero() {
  return (
    <section className="mx-auto flex max-w-[1240px] flex-wrap items-end gap-12 px-6 pb-[72px] pt-16 sm:px-8 sm:pt-[88px]">
      <h1 className="m-0 min-w-0 flex-[999_1_640px] font-display text-[clamp(44px,7.6vw,116px)] font-semibold leading-[0.96] tracking-[-0.048em]">
        <span className="block overflow-hidden pb-[0.04em]">
          <span className="block" style={anim('ss-mask', 0.9, 0.1)}>
            Hear it from us,
          </span>
        </span>
        <span className="block overflow-hidden pb-[0.04em]">
          <span className="block" style={anim('ss-mask', 0.9, 0.22)}>
            not from your
          </span>
        </span>
        <span className="block overflow-hidden pb-[0.22em]">
          <span className="relative inline-block text-label" style={anim('ss-mask', 0.9, 0.34)}>
            customers.
            <svg
              viewBox="0 0 400 24"
              preserveAspectRatio="none"
              aria-hidden="true"
              className="absolute bottom-[-0.2em] left-0 h-[0.24em] w-full overflow-visible"
              style={anim('ss-wipe', 1, 1, EASE_WIPE)}
            >
              <path
                d="M0 12 H230 L246 2 L262 22 L278 12 H400"
                fill="none"
                stroke="#b23a1f"
                strokeWidth="3"
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            </svg>
          </span>
        </span>
      </h1>

      <div className="flex flex-[1_1_320px] flex-col gap-6">
        <p className="m-0 text-lg text-ink-soft" style={anim('ss-up', 0.7, 0.9)}>
          SiteSentry checks your websites and servers every minute. When something breaks, it opens one incident,
          alerts the right person once, and suggests what to check first.
        </p>
        <div className="flex flex-wrap gap-3" style={anim('ss-up', 0.7, 1.05)}>
          <a
            href="#demo"
            className="btn-lift group inline-flex min-h-12 items-center gap-2.5 rounded-full bg-ink px-6 text-base font-semibold text-ground no-underline"
          >
            Try the demo{' '}
            <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
              →
            </span>
          </a>
          <Link
            href="/signup"
            className="btn-lift inline-flex min-h-12 items-center rounded-full border-[1.5px] border-ink px-6 text-base font-semibold text-ink no-underline"
          >
            Sign up
          </Link>
        </div>
        <p className="m-0 font-mono text-[11px] text-label" style={anim('ss-fade', 0.6, 1.25)}>
          Demo login: demo@example.com · read only
        </p>
      </div>
    </section>
  );
}
