import Link from 'next/link';

/** The 3D Pulse S tile. Decorative when it sits next to the wordmark. */
export function LogoMark({ size = 32, className = '' }: { size?: number; className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/logo.svg"
      alt=""
      width={size}
      height={Math.round(size * 1.094)}
      className={className}
      aria-hidden="true"
    />
  );
}

export function Wordmark({
  href = '/',
  tone = 'dark',
  size = 30,
}: {
  href?: string;
  tone?: 'dark' | 'light';
  size?: number;
}) {
  return (
    <Link
      href={href}
      className={`inline-flex items-center gap-2.5 font-display text-[21px] font-bold tracking-[-0.02em] no-underline ${
        tone === 'light' ? 'text-forest-text' : 'text-ink'
      }`}
      aria-label="SiteSentry home"
    >
      <LogoMark size={size} />
      SiteSentry
    </Link>
  );
}
