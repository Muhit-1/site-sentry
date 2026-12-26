import Link from 'next/link';
import { Wordmark } from '@/components/logo';

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-8 px-6">
      <Wordmark size={40} />
      <h1 className="font-display text-5xl font-semibold tracking-[-0.04em]">Hear it from us, not from your customers.</h1>
      <div className="flex gap-3">
        <Link href="/signup" className="inline-flex min-h-12 items-center rounded-full bg-ink px-6 font-semibold text-ground no-underline">
          Sign up
        </Link>
        <Link href="/login" className="inline-flex min-h-12 items-center rounded-full border-[1.5px] border-ink px-6 font-semibold no-underline">
          Log in
        </Link>
      </div>
    </main>
  );
}
