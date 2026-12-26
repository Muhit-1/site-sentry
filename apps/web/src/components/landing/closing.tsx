export function Closing() {
  return (
    <section className="bg-forest text-forest-text">
      <div className="reveal mx-auto flex max-w-[1240px] flex-wrap items-center justify-between gap-8 px-6 py-[88px] sm:px-8">
        <div>
          <h2 className="m-0 mb-2.5 font-display text-[clamp(32px,4vw,54px)] font-semibold leading-none tracking-[-0.035em]">
            See it break, safely.
          </h2>
          <p className="m-0 text-[17px] text-forest-soft">
            Break a test site yourself. The whole incident takes about a minute.
          </p>
        </div>
        <a
          href="#demo"
          className="btn-lift group inline-flex min-h-[52px] items-center gap-2.5 rounded-full bg-ground px-7 text-base font-semibold text-ink no-underline"
        >
          Try the demo{' '}
          <span aria-hidden="true" className="transition-transform group-hover:translate-x-1">
            →
          </span>
        </a>
      </div>
    </section>
  );
}
