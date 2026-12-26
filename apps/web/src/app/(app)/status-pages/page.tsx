'use client';

import { MAX_STATUS_PAGES, slugSchema, type StatusPageListItem, type StatusPageView } from '@sitesentry/shared';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { Alert, Button, TextField } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { timeAgo } from '@/lib/monitor-ui';
import { useNow } from '@/lib/use-now';
import { useQuery } from '@/lib/use-query';

/** Turns a title into a suggested address: "Acme Shop" → "acme-shop". */
const suggestSlug = (title: string) =>
  title
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

function NewPageForm({ onCreated }: { onCreated: (page: StatusPageView) => void }) {
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugTouched, setSlugTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = 'Give the page a title';
    const parsed = slugSchema.safeParse(slug);
    if (!parsed.success) next.slug = parsed.error.issues[0]?.message ?? 'Choose an address';
    setErrors(next);
    setFormError(null);
    if (Object.keys(next).length > 0) return;
    setBusy(true);
    try {
      onCreated(await api<StatusPageView>('/status-pages', { method: 'POST', body: { title, slug } }));
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setFormError(err instanceof ApiError ? err.message : 'Could not reach SiteSentry. Check your connection.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-4 grid gap-4 rounded-card border border-line bg-surface p-6 md:grid-cols-[1fr_1fr_auto] md:items-start">
      <TextField
        label="Title"
        placeholder="Acme status"
        value={title}
        error={errors.title}
        onChange={(e) => {
          setTitle(e.target.value);
          if (!slugTouched) setSlug(suggestSlug(e.target.value));
        }}
      />
      <TextField
        label="Address"
        hint={`/status/${slug || 'your-address'}`}
        placeholder="acme"
        value={slug}
        error={errors.slug}
        onChange={(e) => {
          setSlugTouched(true);
          setSlug(e.target.value.toLowerCase());
        }}
      />
      <Button type="submit" loading={busy} className="md:mt-7">
        Create page
      </Button>
      {formError && !errors.slug && !errors.title ? (
        <div className="md:col-span-3">
          <Alert>{formError}</Alert>
        </div>
      ) : null}
    </form>
  );
}

export default function StatusPagesPage() {
  const canManage = useCan('admin');
  const pages = useQuery<StatusPageListItem[]>('/status-pages');
  const router = useRouter();
  const now = useNow();
  const full = (pages.data?.length ?? 0) >= MAX_STATUS_PAGES;

  return (
    <div className="anim-up">
      <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">Status pages</h1>
      <p className="m-0 mt-1 max-w-2xl text-ink-soft">
        A public page that tells your customers what is working, without them having to ask. Visitors see the names you
        choose and whether each part is up, never your addresses or error details.
      </p>

      {pages.error && !pages.data ? (
        <div className="mt-6 flex flex-col items-start gap-3">
          <Alert>{pages.error}</Alert>
          <Button variant="outline" onClick={() => void pages.refresh()}>
            Try again
          </Button>
        </div>
      ) : null}
      {pages.loading && !pages.data && !pages.error ? (
        <div className="mt-8 h-28 animate-pulse rounded-card bg-sunk" aria-busy="true" />
      ) : null}

      {pages.data ? (
        pages.data.length === 0 ? (
          <div className="mt-8 rounded-card border border-dashed border-line bg-surface px-8 py-10">
            <h2 className="m-0 font-display text-2xl font-semibold tracking-[-0.03em]">No status pages yet</h2>
            <p className="m-0 mt-2 max-w-md text-ink-soft">
              {canManage
                ? 'Create one below, choose the monitors it shows, then publish it and share the link.'
                : 'Ask an admin to create one.'}
            </p>
          </div>
        ) : (
          <ul className="m-0 mt-8 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
            {pages.data.map((p) => (
              <li key={p.id} className="border-t border-line-soft first:border-t-0">
                <Link
                  href={`/status-pages/${p.id}`}
                  className="flex flex-col gap-2 px-6 py-4 text-ink no-underline hover:bg-sunk/60 md:flex-row md:items-center md:justify-between"
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold">{p.title}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${
                          p.published ? 'bg-mint/25 text-forest' : 'bg-sunk text-label'
                        }`}
                      >
                        {p.published ? 'Published' : 'Draft'}
                      </span>
                    </span>
                    <span className="mt-0.5 block font-mono text-xs text-label">/status/{p.slug}</span>
                  </span>
                  <span className="text-sm text-ink-soft">
                    {p.monitorCount === 1 ? '1 monitor' : `${p.monitorCount} monitors`} · changed {timeAgo(p.updatedAt, now)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )
      ) : null}

      {canManage && pages.data ? (
        <section aria-labelledby="new-h" className="mt-12">
          <h2 id="new-h" className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
            New status page
          </h2>
          {full ? (
            <p className="m-0 mt-2 text-ink-soft">
              You have {MAX_STATUS_PAGES} pages, the most a workspace can have. Delete one to make another.
            </p>
          ) : (
            <NewPageForm onCreated={(page) => router.push(`/status-pages/${page.id}`)} />
          )}
        </section>
      ) : null}
      {!canManage && pages.data ? (
        <p className="m-0 mt-8 text-sm text-label">Only admins and owners can create or change status pages.</p>
      ) : null}
    </div>
  );
}
