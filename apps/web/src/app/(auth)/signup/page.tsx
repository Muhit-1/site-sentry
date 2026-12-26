'use client';

import { registerSchema } from '@sitesentry/shared';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState, type FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui';
import { ApiError } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { safeNext } from '@/lib/safe-next';

function SignupForm() {
  const router = useRouter();
  const params = useSearchParams();
  const next = safeNext(params.get('next'));
  const { status, register } = useAuth();

  const [form, setForm] = useState({ name: '', workspaceName: '', email: params.get('email') ?? '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status === 'authenticated') router.replace(next);
  }, [status, next, router]);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');

    // Check in the browser first so mistakes show up instantly. The API checks again.
    const parsed = registerSchema.safeParse({ ...form, name: form.name || undefined });
    if (!parsed.success) {
      const found: Record<string, string> = {};
      for (const issue of parsed.error.issues) found[issue.path.join('.')] ??= issue.message;
      setErrors(found);
      return;
    }

    setBusy(true);
    setErrors({});
    try {
      await register(parsed.data);
      router.replace(next);
    } catch (err) {
      if (err instanceof ApiError) {
        setErrors(err.fields ?? {});
        setFormError(err.message);
      } else {
        setFormError('Could not reach SiteSentry. Check your connection and try again.');
      }
      setBusy(false);
    }
  }

  return (
    <div className="anim-up">
      <h1 className="font-display text-4xl font-semibold tracking-[-0.035em]">Create your account</h1>
      <p className="mt-2 text-ink-soft">Add your first website in about two minutes.</p>

      <form onSubmit={onSubmit} noValidate className="mt-8 flex flex-col gap-5">
        {formError ? <Alert>{formError}</Alert> : null}
        <TextField
          label="Your name"
          autoComplete="name"
          value={form.name}
          onChange={set('name')}
          error={errors.name}
          hint="Optional. Shown to your team."
        />
        <TextField
          label="Workspace name"
          autoComplete="organization"
          placeholder="My Agency"
          value={form.workspaceName}
          onChange={set('workspaceName')}
          error={errors.workspaceName}
          hint="A company or project. You can invite people later."
          required
        />
        <TextField
          label="Email"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={form.email}
          onChange={set('email')}
          error={errors.email}
          required
        />
        <TextField
          label="Password"
          type="password"
          autoComplete="new-password"
          value={form.password}
          onChange={set('password')}
          error={errors.password}
          hint="At least 10 characters."
          required
        />
        <Button type="submit" loading={busy}>
          Create account
        </Button>
      </form>

      <p className="mt-6 text-[15px] text-ink-soft">
        Already have an account?{' '}
        <Link href="/login" className="font-semibold text-ink underline underline-offset-4">
          Log in
        </Link>
      </p>
    </div>
  );
}

export default function SignupPage() {
  return (
    <Suspense>
      <SignupForm />
    </Suspense>
  );
}
