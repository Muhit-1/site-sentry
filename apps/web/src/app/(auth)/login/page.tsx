'use client';

import type { DemoCredentials } from '@sitesentry/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useAuth } from '@/lib/auth';

/** Only allow redirects to pages inside this app. */
function safeNext(value: string | null): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/dashboard';
}

function LoginForm() {
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { status, login } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState<'form' | 'demo' | null>(null);
  const [demo, setDemo] = useState<DemoCredentials | null>(null);

  useEffect(() => {
    if (status === 'authenticated') router.replace(next);
  }, [status, next, router]);

  useEffect(() => {
    api<DemoCredentials>('/auth/demo-credentials', { auth: false })
      .then(setDemo)
      .catch(() => setDemo(null));
  }, []);

  async function submit(creds: { email: string; password: string }, kind: 'form' | 'demo') {
    setBusy(kind);
    setErrors({});
    setFormError('');
    try {
      await login(creds);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields ?? {});
        setFormError(err.message);
      } else {
        setFormError('Could not reach SiteSentry. Check your connection and try again.');
      }
      setBusy(null);
    }
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void submit({ email, password }, 'form');
  }

  return (
    <div className="anim-up">
      <h1 className="font-display text-4xl font-semibold tracking-[-0.035em]">Log in</h1>
      <p className="mt-2 text-ink-soft">Welcome back. Pick up where your monitors left off.</p>

      <form onSubmit={onSubmit} noValidate className="mt-8 flex flex-col gap-5">
        {formError ? <Alert>{formError}</Alert> : null}
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={errors.email}
          required
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          error={errors.password}
          required
        />
        <Button type="submit" loading={busy === 'form'} disabled={busy !== null}>
          Log in
        </Button>
      </form>

      <p className="mt-6 text-[15px] text-ink-soft">
        New to SiteSentry?{' '}
        <Link href="/signup" className="font-semibold text-ink underline underline-offset-4">
          Create an account
        </Link>
      </p>

      {demo ? (
        <section aria-labelledby="demo-title" className="mt-10 rounded-card border border-line bg-surface p-5">
          <h2 id="demo-title" className="font-display text-lg font-semibold tracking-[-0.02em]">
            Just looking around?
          </h2>
          <p className="mt-1 text-[15px] text-ink-soft">
            Use the shared demo login. It can see everything and change nothing.
          </p>
          <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-xs">
            <dt className="text-label">Email</dt>
            <dd className="break-all">{demo.email}</dd>
            <dt className="text-label">Password</dt>
            <dd className="break-all">{demo.password}</dd>
          </dl>
          <Button
            variant="outline"
            className="mt-4 w-full"
            loading={busy === 'demo'}
            disabled={busy !== null}
            onClick={() => void submit(demo, 'demo')}
          >
            Open the read-only demo
          </Button>
        </section>
      ) : null}
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
