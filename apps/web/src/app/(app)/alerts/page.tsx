'use client';

import type { AlertChannelView, AlertDeliveryView, MemberView, TestAlertResult } from '@sitesentry/shared';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { StatusBadge } from '@/components/status-badge';
import { Alert, Button, TextField } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { alertHeadline, deliveryLook } from '@/lib/alert-ui';
import { useCan } from '@/lib/auth';
import { timeAgo } from '@/lib/monitor-ui';
import { useNow } from '@/lib/use-now';
import { useQuery } from '@/lib/use-query';

const SELECT =
  'min-h-12 w-full rounded-panel border border-line bg-surface px-4 py-3 text-base outline-none focus:border-ink';

const messageOf = (err: unknown): string =>
  err instanceof ApiError ? err.message : 'Could not reach SiteSentry. Check your connection.';

export default function AlertsPage() {
  const canManage = useCan('admin');
  const channels = useQuery<AlertChannelView[]>('/alerts/channels', 20_000);
  const deliveries = useQuery<AlertDeliveryView[]>('/alerts/deliveries?limit=15', 15_000, ['incident.changed']);
  const members = useQuery<MemberView[]>('/workspace/members');
  const now = useNow();

  /** What the last action on a channel said, shown at the top so it is seen. */
  const [notice, setNotice] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toDelete, setToDelete] = useState<AlertChannelView | null>(null);

  async function run(channel: AlertChannelView, work: () => Promise<string | void>) {
    setBusyId(channel.id);
    setNotice(null);
    try {
      const text = await work();
      if (text) setNotice({ tone: 'success', text });
      await channels.refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: messageOf(err) });
    } finally {
      setBusyId(null);
    }
  }

  const toggle = (c: AlertChannelView) =>
    run(c, async () => {
      await api(`/alerts/channels/${c.id}`, { method: 'PATCH', body: { enabled: !c.enabled } });
      return c.enabled ? `"${c.name}" is off. It will not send anything.` : `"${c.name}" is on.`;
    });

  const sendTest = (c: AlertChannelView) =>
    run(c, async () => {
      const res = await api<TestAlertResult>(`/alerts/channels/${c.id}/test`, { method: 'POST' });
      return `Test email sent to ${res.sentTo}. Check that inbox.`;
    });

  async function confirmDelete() {
    if (!toDelete) return;
    const target = toDelete;
    await run(target, async () => {
      await api(`/alerts/channels/${target.id}`, { method: 'DELETE' });
      return `"${target.name}" was deleted.`;
    });
    setToDelete(null); // closed either way, so a failure message is not hidden behind the dialog
  }

  return (
    <div className="anim-up">
      <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">Alerts</h1>
      <p className="m-0 mt-1 max-w-2xl text-ink-soft">
        SiteSentry emails you when a monitor goes down and again when it is back. You get one email for each, never a
        stream of them.
      </p>

      {notice ? (
        <div className="mt-6">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      ) : null}

      <section aria-labelledby="channels-h" className="mt-10">
        <h2 id="channels-h" className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
          Who gets alerts
        </h2>

        {channels.error && !channels.data ? (
          <div className="mt-4 flex flex-col items-start gap-3">
            <Alert>{channels.error}</Alert>
            <Button variant="outline" onClick={() => void channels.refresh()}>
              Try again
            </Button>
          </div>
        ) : null}
        {channels.loading && !channels.data && !channels.error ? (
          <div className="mt-4 h-28 animate-pulse rounded-card bg-sunk" aria-busy="true" />
        ) : null}

        {channels.data ? (
          channels.data.length === 0 ? (
            <div className="mt-4 rounded-card border border-dashed border-line bg-surface px-8 py-10">
              <h3 className="m-0 font-display text-2xl font-semibold tracking-[-0.03em]">No one is set to get alerts</h3>
              <p className="m-0 mt-2 max-w-md text-ink-soft">
                Until you add someone, a site can go down without a word.
                {canManage ? ' Add a teammate below.' : ' Ask an admin to add someone.'}
              </p>
            </div>
          ) : (
            <ul className="m-0 mt-4 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
              {channels.data.map((c) => (
                <li
                  key={c.id}
                  className="flex flex-col gap-3 border-t border-line-soft px-6 py-4 first:border-t-0 md:flex-row md:items-center md:justify-between md:gap-6"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-semibold">{c.name}</span>
                      <span
                        className={`rounded-full px-2.5 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide ${
                          c.enabled ? 'bg-mint/25 text-forest' : 'bg-sunk text-label'
                        }`}
                      >
                        {c.enabled ? 'On' : 'Off'}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-sm text-ink-soft">
                      Email to {c.recipientName ? `${c.recipientName}, ` : ''}
                      {c.recipientEmail}
                    </div>
                    {!c.recipientVerified ? (
                      <div className="mt-1 text-sm text-warn" role="note">
                        This address is not confirmed yet, so nothing is sent to it. Confirm it from the email we sent
                        at sign-up.
                      </div>
                    ) : null}
                  </div>

                  {canManage ? (
                    <div className="flex flex-wrap gap-2 md:shrink-0 md:flex-nowrap">
                      <Button variant="outline" className="min-h-11 px-4" loading={busyId === c.id} onClick={() => void sendTest(c)}>
                        Send a test
                      </Button>
                      <Button variant="outline" className="min-h-11 px-4" disabled={busyId === c.id} onClick={() => void toggle(c)}>
                        {c.enabled ? 'Turn off' : 'Turn on'}
                      </Button>
                      <Button variant="ghost" className="min-h-11 px-4 text-down" disabled={busyId === c.id} onClick={() => setToDelete(c)}>
                        Delete
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )
        ) : null}

        {canManage ? (
          <AddChannel
            members={members.data}
            membersError={members.error}
            onAdded={async (name) => {
              setNotice({ tone: 'success', text: `"${name}" was added.` });
              await channels.refresh();
            }}
          />
        ) : channels.data ? (
          <p className="m-0 mt-4 text-sm text-label">Only admins and owners can change who gets alerts.</p>
        ) : null}
      </section>

      <section aria-labelledby="recent-h" className="mt-12">
        <h2 id="recent-h" className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
          Recent alerts
        </h2>

        {deliveries.error && !deliveries.data ? (
          <div className="mt-4">
            <Alert>{deliveries.error}</Alert>
          </div>
        ) : null}

        {deliveries.data ? (
          deliveries.data.length === 0 ? (
            <div className="mt-4 rounded-card border border-dashed border-line bg-surface px-8 py-10">
              <h3 className="m-0 font-display text-2xl font-semibold tracking-[-0.03em]">Nothing sent yet</h3>
              <p className="m-0 mt-2 max-w-md text-ink-soft">
                Every alert is listed here with what happened to it. They appear when a{' '}
                <Link href="/dashboard" className="link-u font-semibold">
                  monitor
                </Link>{' '}
                goes down.
              </p>
            </div>
          ) : (
            <ul className="m-0 mt-4 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
              {deliveries.data.map((d) => (
                <li
                  key={d.id}
                  className="flex flex-col gap-2 border-t border-line-soft px-6 py-4 first:border-t-0 md:grid md:grid-cols-[130px_minmax(0,1fr)_130px] md:items-start md:gap-6"
                >
                  <StatusBadge look={deliveryLook(d.status)} />
                  <div className="min-w-0">
                    <Link href={`/incidents/${d.incidentId}`} className="link-u font-semibold">
                      {alertHeadline(d)}
                    </Link>
                    <div className="text-sm text-ink-soft">To {d.channelName}</div>
                    {d.lastError ? (
                      <div className={`mt-1 text-sm ${d.status === 'FAILED' ? 'text-down' : 'text-ink-soft'}`}>
                        {d.status === 'FAILED' ? 'Could not be sent: ' : ''}
                        {d.lastError}
                        {d.status === 'PENDING' ? ' Trying again shortly.' : ''}
                      </div>
                    ) : null}
                  </div>
                  <div className="font-mono text-xs text-label md:text-right">{timeAgo(d.createdAt, now)}</div>
                </li>
              ))}
            </ul>
          )
        ) : null}
      </section>

      <ConfirmDialog
        open={toDelete !== null}
        title="Delete this alert channel?"
        confirmLabel="Delete channel"
        busy={toDelete !== null && busyId === toDelete.id}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setToDelete(null)}
      >
        {toDelete ? (
          <>
            {toDelete.recipientEmail} will stop getting alerts from "{toDelete.name}". Its past alerts are removed from the list.
          </>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

function AddChannel({
  members,
  membersError,
  onAdded,
}: {
  members: MemberView[] | null;
  membersError: string | null;
  onAdded: (name: string) => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [userId, setUserId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErrors({});
    setFormError('');
    setSaving(true);
    try {
      await api('/alerts/channels', { method: 'POST', body: { name, userId } });
      const added = name;
      setName('');
      setUserId('');
      await onAdded(added);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setFormError(messageOf(err));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="mt-6 rounded-card border border-line bg-surface p-6" aria-labelledby="add-h">
      <h3 id="add-h" className="m-0 font-display text-xl font-semibold tracking-[-0.02em]">
        Add someone
      </h3>
      <p className="m-0 mt-1 text-sm text-ink-soft">Alerts go to a person in this workspace, at the email address on their account.</p>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <TextField
          label="Name"
          value={name}
          maxLength={60}
          placeholder="On call"
          onChange={(e) => setName(e.target.value)}
          error={errors.name}
        />
        <div className="flex flex-col gap-1.5">
          <label htmlFor="alert-person" className="text-sm font-semibold">
            Send to
          </label>
          <select
            id="alert-person"
            className={SELECT}
            value={userId}
            onChange={(e) => setUserId(e.target.value)}
            aria-invalid={errors.userId ? true : undefined}
            aria-describedby={errors.userId ? 'alert-person-error' : undefined}
          >
            <option value="">Choose a person</option>
            {members?.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name ? `${m.name} (${m.email})` : m.email}
              </option>
            ))}
          </select>
          {errors.userId ? (
            <p id="alert-person-error" className="text-sm text-down">
              {errors.userId}
            </p>
          ) : membersError && !members ? (
            <p className="text-sm text-down">{membersError}</p>
          ) : null}
        </div>
      </div>

      {formError ? (
        <div className="mt-4">
          <Alert>{formError}</Alert>
        </div>
      ) : null}

      <div className="mt-5">
        <Button type="submit" loading={saving}>
          Add to alerts
        </Button>
      </div>
    </form>
  );
}
