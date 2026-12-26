import type { ReactNode } from 'react';
import { Wordmark } from '@/components/logo';

/** Split screen: a calm forest panel that tells the story, and the form on the right. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      <aside className="relative hidden flex-1 overflow-hidden bg-forest px-12 py-10 text-forest-text lg:flex lg:flex-col lg:justify-between">
        <div className="anim-fade">
          <Wordmark href="/" tone="light" size={34} />
        </div>

        <div className="max-w-[30rem]">
          <p className="anim-up font-display text-[clamp(2.25rem,3.6vw,3.5rem)] font-semibold leading-[1] tracking-[-0.04em]" style={{ animationDelay: '0.2s' }}>
            Hear it from us, not from your customers.
          </p>
          <svg
            viewBox="0 0 400 60"
            className="mt-10 h-14 w-full"
            fill="none"
            aria-hidden="true"
            style={{ animation: 'ss-wipe 2s cubic-bezier(.45,0,.25,1) .6s both' }}
          >
            <path
              d="M0 34 H110 L124 30 L136 38 L150 32 H210 L222 8 L236 52 L252 34 H290 L304 30 L316 38 L330 32 H400"
              stroke="#eef0ea"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              vectorEffect="non-scaling-stroke"
            />
            <path d="M222 8 L236 52" stroke="#ff9b7a" strokeWidth="2" vectorEffect="non-scaling-stroke" />
          </svg>
          <ul className="anim-up mt-8 flex flex-col gap-3 text-[15px] text-forest-soft" style={{ animationDelay: '0.9s' }}>
            <li className="flex gap-3">
              <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-mint" />
              Checks every minute, and three failures in a row open one incident.
            </li>
            <li className="flex gap-3">
              <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-mint" />
              One alert to the right person, not a flood.
            </li>
            <li className="flex gap-3">
              <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 rounded-full bg-mint" />
              A public status page that tells customers the truth.
            </li>
          </ul>
        </div>

        <p className="font-mono text-[11px] text-forest-label">Website and server monitoring</p>
      </aside>

      <main className="flex flex-1 flex-col px-6 py-8 sm:px-12 lg:max-w-[40rem] lg:px-16">
        <div className="mb-10 lg:hidden">
          <Wordmark href="/" />
        </div>
        <div className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center">{children}</div>
      </main>
    </div>
  );
}
