'use client';

import {
  maintenanceInputSchema,
  type MaintenancePhase,
  type MaintenanceView,
  type MonitorListItem,
} from '@sitesentry/shared';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { StatusMark } from '@/components/status-badge';
import { Alert, Button, Spinner, TextField } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { formatWhen } from '@/lib/incident-ui';
import { useQuery } from '@/lib/use-query';

const PHASE_LOOK: Record<
  MaintenancePhase,
  { label: string; shape: 'ring' | 'triangle' | 'circle'; color: string }
> = {
  active: { label: 'Happening now', shape: 'triangle', color: '#7a5200' },
  upcoming: { label: 'Planned', shape: 'ring', color: '#1f6b50' },
  finished: { label: 'Finished', shape: 'circle', color: '#6b7a73' },
};

/** A value for <input type="datetime-local"> in the visitor's own time zone. */
function localInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function nextHour(offsetHours: number): Date {
  const d = new Date();
  d.setMinutes(0, 0, 0);
  d.setHours(d.getHours() + 1 + offsetHours);
  return d;
}

function PlanForm({
  monitors,
  onCreated,
}: {
  monitors: MonitorListItem[];
  onCreated: () => void;
}) {
  const [title, setTitle] = useState('');
  const [startsAt, setStartsAt] = useState(localInput(nextHour(0)));
  const [endsAt, setEndsAt] = useState(localInput(nextHour(1)));
  const [chosen, setChosen] = useState<string[]>([]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toIso = (local: string) => (local ? new Date(local).toISOString() : '');

  async function submit(e: FormEvent) {
    e.preventDefault();
    const body = {
      title,
      startsAt: toIso(startsAt),
      endsAt: toIso(endsAt),
      monitorIds: chosen,
    };
    const parsed = maintenanceInputSchema.safeParse(body);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues)
        next[String(issue.path[0])] ??= issue.message;
      setErrors(next);
      return;
    }
    setErrors({});
    setFormError(null);
    setBusy(true);
    try {
      await api('/maintenance', { method: 'POST', body });
      setTitle('');
      setChosen([]);
      onCreated();
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setFormError(
        err instanceof ApiError
          ? err.message
          : 'Could not reach SiteSentry. Check your connection.',
      );
    } finally {
      setBusy(false);
    }
  }

  const toggle = (id: string) =>
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  return (
    <form
      onSubmit={submit}
      noValidate
      className="mt-4 grid gap-5 rounded-card border border-line bg-surface p-6"
    >
      <TextField
        label="What is the work?"
        placeholder="Database upgrade"
        value={title}
        error={errors.title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label="Starts"
          type="datetime-local"
          value={startsAt}
          error={errors.startsAt}
          onChange={(e) => setStartsAt(e.target.value)}
        />
        <TextField
          label="Ends"
          type="datetime-local"
          value={endsAt}
          error={errors.endsAt}
          onChange={(e) => setEndsAt(e.target.value)}
        />
      </div>
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <legend className="mb-2 text-[15px] font-semibold">
          Monitors affected
        </legend>
        {monitors.length === 0 ? (
          <p className="m-0 text-ink-soft">
            Add a monitor first. <Link href="/monitors/new">Add monitor</Link>
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {monitors.map((m) => {
              const on = chosen.includes(m.id);
              return (
                <label
                  key={m.id}
                  className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-[1.5px] px-4 text-[15px] transition-colors ${
                    on
                      ? 'border-ink bg-ink text-ground'
                      : 'border-line bg-ground text-ink hover:border-ink'
                  }`}
                >
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={on}
                    onChange={() => toggle(m.id)}
                  />
                  <span aria-hidden="true">{on ? '✓' : '+'}</span>
                  {m.name}
                </label>
              );
            })}
          </div>
        )}
        {errors.monitorIds ? (
          <p className="m-0 mt-2 text-sm font-semibold text-down">
            {errors.monitorIds}
          </p>
        ) : null}
      </fieldset>
      <p className="m-0 text-sm text-ink-soft">
        Times are in your time zone. During the window checks keep running, but
        failures open no incident and send no alert. Status pages that show
        these monitors say the work is planned or underway.
      </p>
      {formError ? <Alert>{formError}</Alert> : null}
      <div>
        <Button type="submit" loading={busy}>
          Plan maintenance
        </Button>
      </div>
    </form>
  );
}

export default function MaintenancePage() {
  const canManage = useCan('admin');
  const windows = useQuery<MaintenanceView[]>('/maintenance', 60_000, [
    'monitor.changed',
  ]);
  const monitors = useQuery<MonitorListItem[]>(
    canManage ? '/monitors' : null,
    0,
  );
  const [planning, setPlanning] = useState(false);
  const [removing, setRemoving] = useState<MaintenanceView | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function remove() {
    if (!removing) return;
    setBusy(true);
    setError(null);
    try {
      await api(`/maintenance/${removing.id}`, { method: 'DELETE' });
      setRemoving(null);
      await windows.refresh();
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Could not reach SiteSentry. Check your connection.',
      );
      setRemoving(null);
    } finally {
      setBusy(false);
    }
  }

  const list = windows.data ?? [];
  const current = list
    .filter((w) => w.phase !== 'finished')
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const past = list.filter((w) => w.phase === 'finished');

  return (
    <div className="anim-up">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">
            Maintenance
          </h1>
          <p className="m-0 mt-1 max-w-2xl text-ink-soft">
            Plan work ahead, so expected downtime does not page anyone.
          </p>
        </div>
        {canManage && !planning ? (
          <Button onClick={() => setPlanning(true)}>+ Plan maintenance</Button>
        ) : null}
      </div>

      {planning && canManage ? (
        monitors.data ? (
          <PlanForm
            monitors={monitors.data}
            onCreated={() => {
              setPlanning(false);
              void windows.refresh();
            }}
          />
        ) : (
          <div className="mt-6">
            <Spinner />
          </div>
        )
      ) : null}
      {!canManage ? (
        <p className="mt-4 text-ink-soft">
          Only admins and owners plan maintenance. You can see what is planned.
        </p>
      ) : null}

      {error ? (
        <div className="mt-6">
          <Alert>{error}</Alert>
        </div>
      ) : null}
      {windows.error && !windows.data ? (
        <div className="mt-6">
          <Alert>{windows.error}</Alert>
        </div>
      ) : null}
      {windows.loading && !windows.data ? (
        <div className="mt-8">
          <Spinner />
        </div>
      ) : null}

      {windows.data ? (
        <>
          <WindowList
            title="Planned and underway"
            windows={current}
            canManage={canManage}
            onRemove={setRemoving}
            empty="Nothing planned."
          />
          {past.length > 0 ? (
            <WindowList
              title="Finished in the last 30 days"
              windows={past}
              canManage={false}
              onRemove={setRemoving}
            />
          ) : null}
        </>
      ) : null}

      <ConfirmDialog
        open={removing !== null}
        title={
          removing?.phase === 'active'
            ? 'End this maintenance now?'
            : 'Cancel this maintenance?'
        }
        confirmLabel={
          removing?.phase === 'active' ? 'End now' : 'Cancel maintenance'
        }
        busy={busy}
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      >
        {removing?.phase === 'active'
          ? 'Monitors go back to normal checking straight away. If a site is still failing, an incident opens and alerts go out.'
          : 'The window is removed and nobody is told about it.'}
      </ConfirmDialog>
    </div>
  );
}

function WindowList({
  title,
  windows,
  canManage,
  onRemove,
  empty,
}: {
  title: string;
  windows: MaintenanceView[];
  canManage: boolean;
  onRemove: (w: MaintenanceView) => void;
  empty?: string;
}) {
  return (
    <section className="mt-8">
      <h2 className="m-0 font-display text-xl font-semibold tracking-[-0.02em]">
        {title}
      </h2>
      {windows.length === 0 ? (
        <p className="m-0 mt-3 text-ink-soft">{empty}</p>
      ) : (
        <ul className="m-0 mt-3 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
          {windows.map((w) => {
            const look = PHASE_LOOK[w.phase];
            return (
              <li
                key={w.id}
                className="flex flex-wrap items-start justify-between gap-4 border-t border-line-soft px-6 py-4 first:border-t-0"
              >
                <div className="min-w-0">
                  <p className="m-0 flex items-center gap-2 font-semibold">
                    <StatusMark
                      shape={look.shape}
                      color={look.color}
                      size={12}
                    />
                    <span className="font-mono text-[11px] font-normal text-label">
                      {look.label}
                    </span>
                    <span className="truncate">{w.title}</span>
                  </p>
                  <p className="m-0 mt-1 text-[15px] text-ink-soft">
                    {formatWhen(w.startsAt)} → {formatWhen(w.endsAt)}
                  </p>
                  <p className="m-0 mt-1 text-sm text-ink-soft">
                    {w.monitors.map((m, i) => (
                      <span key={m.id}>
                        {i > 0 ? ', ' : ''}
                        <Link href={`/monitors/${m.id}`}>{m.name}</Link>
                      </span>
                    ))}
                    {w.createdByName ? (
                      <span className="text-label">
                        {' '}
                        · planned by {w.createdByName}
                      </span>
                    ) : null}
                  </p>
                </div>
                {canManage ? (
                  <Button
                    variant="ghost"
                    className="text-down"
                    onClick={() => onRemove(w)}
                  >
                    {w.phase === 'active' ? 'End now' : 'Cancel'}
                  </Button>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
