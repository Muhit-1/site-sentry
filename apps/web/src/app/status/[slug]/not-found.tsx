import Link from 'next/link';
import { Wordmark } from '@/components/logo';

export default function StatusNotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-start justify-center gap-4 px-6">
      <Wordmark />
      <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">There is no status page here</h1>
      <p className="m-0 text-ink-soft">
        Check the address. If the page was just made, its owner may not have published it yet.
      </p>
      <Link href="/" className="link-u font-semibold text-ink">
        Go to SiteSentry
      </Link>
    </main>
  );
}
