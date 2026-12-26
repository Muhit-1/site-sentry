'use client';

import {
  NOTICE_KINDS,
  NOTICE_LABEL,
  type MonitorListItem,
  type NoticeKind,
  type NoticeView,
  type StatusPageView,
} from '@sitesentry/shared';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { StatusBadge } from '@/components/status-badge';
import { Alert, Button, TextField } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { formatWhen } from '@/lib/incident-ui';
import { statusOf } from '@/lib/monitor-ui';
import { useQuery } from '@/lib/use-query';

const FIELD =
  'min-h-12 w-full rounded-panel border border-line bg-surface px-4 py-3 text-base outline-none focus:border-ink';
const messageOf = (err: unknown): string =>
  err instanceof ApiError ? err.message : 'Could not reach SiteSentry. Check your connection.';

type Notice = { tone: 'success' | 'error'; text: string } | null;
interface Row {
  monitorId: string;
  displayName: string;
}

function DetailsForm({ page, canManage, onSaved }: { page: StatusPageView; canManage: boolean; onSaved: (p: StatusPageView, msg: string) => void }) {
  const [title, setTitle] = useState(page.title);
  const [slug, setSlug] = useState(page.slug);
  const [description, setDescription] = useState(page.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      const saved = await api<StatusPageView>(`/status-pages/${page.id}`, {
        method: 'PATCH',
        body: { title, slug, description: description.trim() || null },
      });
      onSaved(saved, 'Details saved.');
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="mt-4 grid gap-4 rounded-card border border-line bg-surface p-6">
      <div className="grid gap-4 md:grid-cols-2">
        <TextField label="Title" value={title} error={errors.title} disabled={!canManage} onChange={(e) => setTitle(e.target.value)} />
        <TextField
          label="Address"
          value={slug}
          hint={`/status/${slug}`}
          error={errors.slug}
          disabled={!canManage}
          onChange={(e) => setSlug(e.target.value.toLowerCase())}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="page-description" className="text-sm font-semibold">
          Description <span className="font-normal text-label">(optional)</span>
        </label>
        <textarea
          id="page-description"
          rows={2}
          maxLength={300}
          value={description}
          disabled={!canManage}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Live status of the Acme shop and its checkout."
          className={FIELD}
        />
        {errors.description ? <p className="text-sm text-down">{errors.description}</p> : null}
      </div>
      {error ? <Alert>{error}</Alert> : null}
      {canManage ? (
        <div>
          <Button type="submit" variant="outline" loading={busy}>
            Save details
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function MonitorPicker({
  page,
  monitors,
  canManage,
  onSaved,
}: {
  page: StatusPageView;
  monitors: MonitorListItem[];
  canManage: boolean;
  onSaved: (p: StatusPageView, msg: string) => void;
}) {
  const [rows, setRows] = useState<Row[]>(() => page.monitors.map((m) => ({ monitorId: m.monitorId, displayName: m.displayName ?? '' })));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const byId = useMemo(() => new Map(monitors.map((m) => [m.id, m])), [monitors]);
  const chosen = new Set(rows.map((r) => r.monitorId));
  const others = monitors.filter((m) => !chosen.has(m.id));
  const dirty =
    JSON.stringify(rows) !== JSON.stringify(page.monitors.map((m) => ({ monitorId: m.monitorId, displayName: m.displayName ?? '' })));

  const move = (i: number, by: -1 | 1) =>
    setRows((list) => {
      const next = [...list];
      const [item] = next.splice(i, 1);
      next.splice(i + by, 0, item!);
      return next;
    });

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const saved = await api<StatusPageView>(`/status-pages/${page.id}/monitors`, {
        method: 'PUT',
        body: { monitors: rows.map((r) => ({ monitorId: r.monitorId, displayName: r.displayName.trim() || null })) },
      });
      onSaved(saved, 'Monitors saved. The public page shows them now.');
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-card border border-line bg-surface">
      {rows.length === 0 ? (
        <p className="m-0 px-6 py-6 text-ink-soft">
          The page shows nothing yet. {canManage ? 'Add monitors from the list below.' : ''}
        </p>
      ) : (
        <ol className="m-0 list-none p-0">
          {rows.map((r, i) => {
            const m = byId.get(r.monitorId);
            return (
              <li key={r.monitorId} className="flex flex-col gap-3 border-t border-line-soft px-6 py-4 first:border-t-0 md:flex-row md:items-center">
                <span className="w-6 font-mono text-sm text-label">{i + 1}</span>
                <span className="min-w-0 md:w-56">
                  <span className="block truncate font-semibold">{m?.name ?? 'Deleted monitor'}</span>
                  {m ? <StatusBadge look={statusOf(m)} className="text-sm" /> : null}
                </span>
                <label className="flex flex-1 flex-col gap-1 text-sm">
                  <span className="font-semibold">Name visitors see</span>
                  <input
                    className={FIELD}
                    value={r.displayName}
                    placeholder={m?.name ?? ''}
                    maxLength={80}
                    disabled={!canManage}
                    onChange={(e) =>
                      setRows((list) => list.map((x) => (x.monitorId === r.monitorId ? { ...x, displayName: e.target.value } : x)))
                    }
                  />
                </label>
                {canManage ? (
                  <span className="flex gap-1">
                    <Button type="button" variant="ghost" className="px-3" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move ${m?.name ?? 'monitor'} up`}>
                      ↑
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      className="px-3"
                      disabled={i === rows.length - 1}
                      onClick={() => move(i, 1)}
                      aria-label={`Move ${m?.name ?? 'monitor'} down`}
                    >
                      ↓
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setRows((list) => list.filter((x) => x.monitorId !== r.monitorId))}
                    >
                      Remove
                    </Button>
                  </span>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {canManage ? (
        <div className="border-t border-line px-6 py-4">
          {others.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold">Add:</span>
              {others.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setRows((list) => [...list, { monitorId: m.id, displayName: '' }])}
                  className="min-h-10 cursor-pointer rounded-full border border-line bg-ground px-4 text-sm font-medium hover:border-ink"
                >
                  + {m.name}
                </button>
              ))}
            </div>
          ) : (
            <p className="m-0 text-sm text-label">
              {monitors.length === 0 ? (
                <>
                  You have no monitors yet. <Link href="/monitors/new">Add one</Link> first.
                </>
              ) : (
                'Every monitor is on this page.'
              )}
            </p>
          )}
          {error ? (
            <div className="mt-3">
              <Alert>{error}</Alert>
            </div>
          ) : null}
          <div className="mt-4 flex items-center gap-3">
            <Button type="button" loading={busy} disabled={!dirty} onClick={() => void save()}>
              Save monitors
            </Button>
            {dirty ? <span className="text-sm text-warn">You have changes that are not saved.</span> : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function NoticeForm({ pageId, onPosted }: { pageId: string; onPosted: (msg: string) => void }) {
  const [kind, setKind] = useState<NoticeKind>('INVESTIGATING');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function post(e: FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!title.trim()) next.title = 'Give the update a title';
    if (!body.trim()) next.body = 'Say what is happening';
    setErrors(next);
    setError(null);
    if (Object.keys(next).length) return;
    setBusy(true);
    try {
      await api<NoticeView>(`/status-pages/${pageId}/notices`, { method: 'POST', body: { kind, title, body } });
      setTitle('');
      setBody('');
      onPosted('Update posted. Visitors see it now.');
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={post} noValidate className="grid gap-4 border-t border-line px-6 py-5">
      <div className="grid gap-4 md:grid-cols-[220px_1fr]">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="notice-kind" className="text-sm font-semibold">
            Stage
          </label>
          <select id="notice-kind" className={FIELD} value={kind} onChange={(e) => setKind(e.target.value as NoticeKind)}>
            {NOTICE_KINDS.map((k) => (
              <option key={k} value={k}>
                {NOTICE_LABEL[k]}
              </option>
            ))}
          </select>
        </div>
        <TextField label="Title" value={title} error={errors.title} placeholder="Checkout is slow" onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor="notice-body" className="text-sm font-semibold">
          What visitors should know
        </label>
        <textarea
          id="notice-body"
          rows={3}
          maxLength={2000}
          value={body}
          aria-invalid={errors.body ? true : undefined}
          onChange={(e) => setBody(e.target.value)}
          placeholder="Some payments are taking longer than usual. We are on it and will update this page."
          className={`${FIELD} ${errors.body ? 'border-down' : ''}`}
        />
        {errors.body ? <p className="text-sm text-down">{errors.body}</p> : null}
      </div>
      {error ? <Alert>{error}</Alert> : null}
      <div>
        <Button type="submit" variant="outline" loading={busy}>
          Post update
        </Button>
      </div>
    </form>
  );
}

export default function StatusPageEditor() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const canManage = useCan('admin');
  const page = useQuery<StatusPageView>(`/status-pages/${id}`);
  const monitors = useQuery<MonitorListItem[]>('/monitors', 30_000);
  const [current, setCurrent] = useState<StatusPageView | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [noticeToDelete, setNoticeToDelete] = useState<NoticeView | null>(null);

  useEffect(() => {
    if (page.data) setCurrent(page.data);
  }, [page.data]);

  const saved = (p: StatusPageView, text: string) => {
    setCurrent(p);
    setNotice({ tone: 'success', text });
  };

  async function togglePublished() {
    if (!current) return;
    setBusy('publish');
    setNotice(null);
    try {
      const next = await api<StatusPageView>(`/status-pages/${current.id}`, { method: 'PATCH', body: { published: !current.published } });
      saved(next, next.published ? 'Published. Anyone with the link can see it now.' : 'Unpublished. The link now shows "not found".');
    } catch (err) {
      setNotice({ tone: 'error', text: messageOf(err) });
    } finally {
      setBusy(null);
    }
  }

  async function removePage() {
    if (!current) return;
    setBusy('delete');
    try {
      await api(`/status-pages/${current.id}`, { method: 'DELETE' });
      router.replace('/status-pages');
    } catch (err) {
      setNotice({ tone: 'error', text: messageOf(err) });
      setConfirmDelete(false);
      setBusy(null);
    }
  }

  async function removeNotice() {
    if (!current || !noticeToDelete) return;
    setBusy('notice');
    try {
      await api(`/status-pages/${current.id}/notices/${noticeToDelete.id}`, { method: 'DELETE' });
      await page.refresh();
      setNotice({ tone: 'success', text: 'Update removed.' });
    } catch (err) {
      setNotice({ tone: 'error', text: messageOf(err) });
    } finally {
      setNoticeToDelete(null);
      setBusy(null);
    }
  }

  if (page.error && !current) {
    return (
      <div className="flex flex-col items-start gap-3">
        <Link href="/status-pages" className="link-u text-sm text-ink-soft">
          ← Status pages
        </Link>
        <Alert>{page.error}</Alert>
      </div>
    );
  }
  if (!current) return <div className="h-60 animate-pulse rounded-card bg-sunk" aria-busy="true" />;

  return (
    <div className="anim-up">
      <Link href="/status-pages" className="link-u text-sm text-ink-soft">
        ← Status pages
      </Link>
      <div className="mt-3 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">{current.title}</h1>
            <span
              className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${
                current.published ? 'bg-mint/25 text-forest' : 'bg-sunk text-label'
              }`}
            >
              {current.published ? 'Published' : 'Draft'}
            </span>
          </div>
          <p className="m-0 mt-1 font-mono text-sm text-label">/status/{current.slug}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {current.published ? (
            <a href={`/status/${current.slug}`} target="_blank" rel="noreferrer" className="no-underline">
              <Button type="button" variant="outline">
                Open public page ↗
              </Button>
            </a>
          ) : null}
          {canManage ? (
            <Button type="button" loading={busy === 'publish'} onClick={() => void togglePublished()}>
              {current.published ? 'Unpublish' : 'Publish'}
            </Button>
          ) : null}
        </div>
      </div>

      {notice ? (
        <div className="mt-6">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      ) : null}
      {!canManage ? <p className="m-0 mt-6 text-sm text-label">Only admins and owners can change this page.</p> : null}

      <section aria-labelledby="details-h" className="mt-10">
        <h2 id="details-h" className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
          Details
        </h2>
        <DetailsForm key={current.updatedAt} page={current} canManage={canManage} onSaved={saved} />
      </section>

      <section aria-labelledby="monitors-h" className="mt-10">
        <h2 id="monitors-h" className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
          What the page shows
        </h2>
        <p className="m-0 mt-1 text-ink-soft">Choose the monitors, their order and the names visitors see.</p>
        {monitors.data ? (
          <MonitorPicker key={current.updatedAt} page={current} monitors={monitors.data} canManage={canManage} onSaved={saved} />
        ) : (
          <div className="mt-4 h-24 animate-pulse rounded-card bg-sunk" aria-busy="true" />
        )}
      </section>

      <section aria-labelledby="updates-h" className="mt-10">
        <h2 id="updates-h" className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
          Updates for visitors
        </h2>
        <p className="m-0 mt-1 text-ink-soft">Tell customers what you know while you fix it. Plain text.</p>
        <div className="mt-4 rounded-card border border-line bg-surface">
          {current.notices.length === 0 ? (
            <p className="m-0 px-6 py-5 text-ink-soft">No updates posted.</p>
          ) : (
            <ul className="m-0 list-none p-0">
              {current.notices.map((n) => (
                <li key={n.id} className="flex flex-col gap-2 border-t border-line-soft px-6 py-4 first:border-t-0 md:flex-row md:justify-between">
                  <div className="min-w-0">
                    <div className="font-semibold">{n.title}</div>
                    <div className="font-mono text-[11px] font-semibold uppercase tracking-wide text-label">
                      {NOTICE_LABEL[n.kind]} · {formatWhen(n.createdAt)}
                    </div>
                    <p className="m-0 mt-1 whitespace-pre-line text-sm text-ink-soft">{n.body}</p>
                  </div>
                  {canManage ? (
                    <Button type="button" variant="ghost" className="self-start" onClick={() => setNoticeToDelete(n)}>
                      Remove
                    </Button>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {canManage ? (
            <NoticeForm
              pageId={current.id}
              onPosted={(text) => {
                setNotice({ tone: 'success', text });
                void page.refresh();
              }}
            />
          ) : null}
        </div>
      </section>

      {canManage ? (
        <section aria-labelledby="danger-h" className="mt-12 rounded-card border border-down/30 px-6 py-5">
          <h2 id="danger-h" className="m-0 font-display text-xl font-semibold tracking-[-0.02em]">
            Delete this page
          </h2>
          <p className="m-0 mt-1 text-sm text-ink-soft">The link stops working and the address becomes free for anyone.</p>
          <Button type="button" variant="danger" className="mt-4" onClick={() => setConfirmDelete(true)}>
            Delete page
          </Button>
        </section>
      ) : null}

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete "${current.title}"?`}
        confirmLabel="Delete page"
        busy={busy === 'delete'}
        onConfirm={() => void removePage()}
        onCancel={() => setConfirmDelete(false)}
      >
        Visitors to /status/{current.slug} will see “not found”. This cannot be undone.
      </ConfirmDialog>
      <ConfirmDialog
        open={noticeToDelete !== null}
        title="Remove this update?"
        confirmLabel="Remove update"
        busy={busy === 'notice'}
        onConfirm={() => void removeNotice()}
        onCancel={() => setNoticeToDelete(null)}
      >
        “{noticeToDelete?.title}” will disappear from the public page.
      </ConfirmDialog>
    </div>
  );
}
