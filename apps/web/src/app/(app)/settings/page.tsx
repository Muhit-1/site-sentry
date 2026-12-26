'use client';

import {
  ASSIGNABLE_ROLES,
  ROLE_DESCRIPTION,
  ROLE_LABEL,
  canInviteAs,
  canManageMember,
  type AssignableRole,
  type InviteView,
  type MemberView,
  type Session,
} from '@sitesentry/shared';
import { useState, type FormEvent } from 'react';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { Alert, Button, TextField } from '@/components/ui';
import { ApiError, api, setSession } from '@/lib/api';
import { useAuth, useCan } from '@/lib/auth';
import { formatWhen } from '@/lib/incident-ui';
import { useQuery } from '@/lib/use-query';

const SELECT =
  'min-h-12 w-full rounded-panel border border-line bg-surface px-4 py-3 text-base outline-none focus:border-ink';
const messageOf = (err: unknown): string =>
  err instanceof ApiError ? err.message : 'Could not reach SiteSentry. Check your connection.';

type Notice = { tone: 'success' | 'error'; text: string } | null;

function Section({ id, title, intro, children }: { id: string; title: string; intro?: string; children: React.ReactNode }) {
  return (
    <section aria-labelledby={id} className="mt-12 first:mt-10">
      <h2 id={id} className="m-0 font-display text-2xl font-semibold tracking-[-0.025em]">
        {title}
      </h2>
      {intro ? <p className="m-0 mt-1 max-w-2xl text-ink-soft">{intro}</p> : null}
      <div className="mt-4">{children}</div>
    </section>
  );
}

function ProfileForm({ isDemo }: { isDemo: boolean }) {
  const { session } = useAuth();
  const [name, setName] = useState(session?.user.name ?? '');
  const [error, setError] = useState<string | undefined>();
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    setDone(false);
    try {
      setSession(await api<Session>('/auth/me', { method: 'PATCH', body: { name } }));
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields?.name ?? err.message) : messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6 md:flex-row md:items-start">
      <div className="flex-1">
        <TextField label="Your name" value={name} error={error} disabled={isDemo} onChange={(e) => setName(e.target.value)} hint={session?.user.email} />
      </div>
      <Button type="submit" variant="outline" loading={busy} disabled={isDemo} className="md:mt-7">
        Save name
      </Button>
      {done ? <span className="self-center text-sm text-ink-soft md:mt-7" role="status">Saved.</span> : null}
    </form>
  );
}

function PasswordForm({ isDemo }: { isDemo: boolean }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setNotice(null);
    try {
      setSession(await api<Session>('/auth/password', { method: 'POST', body: { currentPassword: current, newPassword: next } }));
      setCurrent('');
      setNext('');
      setNotice({ tone: 'success', text: 'Password changed. Every other device was signed out.' });
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      else setNotice({ tone: 'error', text: messageOf(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="mt-4 grid gap-4 rounded-card border border-line bg-surface p-6 md:grid-cols-[1fr_1fr_auto] md:items-start">
      <TextField
        label="Current password"
        type="password"
        autoComplete="current-password"
        value={current}
        error={errors.currentPassword}
        disabled={isDemo}
        onChange={(e) => setCurrent(e.target.value)}
      />
      <TextField
        label="New password"
        type="password"
        autoComplete="new-password"
        hint="At least 10 characters."
        value={next}
        error={errors.newPassword}
        disabled={isDemo}
        onChange={(e) => setNext(e.target.value)}
      />
      <Button type="submit" variant="outline" loading={busy} disabled={isDemo} className="md:mt-7">
        Change password
      </Button>
      {notice ? (
        <div className="md:col-span-3">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      ) : null}
    </form>
  );
}

function WorkspaceName({ canManage, isDemo }: { canManage: boolean; isDemo: boolean }) {
  const { workspace, reload } = useAuth();
  const [name, setName] = useState(workspace?.name ?? '');
  const [error, setError] = useState<string | undefined>();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const editable = canManage && !isDemo;

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    setDone(false);
    try {
      await api('/workspace', { method: 'PATCH', body: { name } });
      await reload();
      setDone(true);
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields?.name ?? err.message) : messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-4 rounded-card border border-line bg-surface p-6 md:flex-row md:items-start">
      <div className="flex-1">
        <TextField
          label="Workspace name"
          value={name}
          error={error}
          disabled={!editable}
          onChange={(e) => setName(e.target.value)}
          hint={workspace ? `Your role: ${ROLE_LABEL[workspace.role]}. ${ROLE_DESCRIPTION[workspace.role]}` : undefined}
        />
      </div>
      {editable ? (
        <Button type="submit" variant="outline" loading={busy} className="md:mt-7">
          Save name
        </Button>
      ) : null}
      {done ? <span className="self-center text-sm text-ink-soft md:mt-7" role="status">Saved.</span> : null}
    </form>
  );
}

function InviteForm({ onSent }: { onSent: (email: string) => void }) {
  const { workspace } = useAuth();
  const roles = ASSIGNABLE_ROLES.filter((r) => workspace && canInviteAs(workspace.role, r));
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AssignableRole>('member');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setError(null);
    try {
      const invite = await api<InviteView>('/workspace/invites', { method: 'POST', body: { email, role } });
      setEmail('');
      onSent(invite.email);
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setError(messageOf(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} noValidate className="grid gap-4 border-t border-line px-6 py-5 md:grid-cols-[1fr_200px_auto] md:items-start">
      <TextField label="Email address" type="email" placeholder="teammate@example.com" value={email} error={errors.email} onChange={(e) => setEmail(e.target.value)} />
      <div className="flex flex-col gap-1.5">
        <label htmlFor="invite-role" className="text-sm font-semibold">
          Role
        </label>
        <select id="invite-role" className={SELECT} value={role} onChange={(e) => setRole(e.target.value as AssignableRole)}>
          {roles.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABEL[r]}
            </option>
          ))}
        </select>
      </div>
      <Button type="submit" loading={busy} className="md:mt-7">
        Send invitation
      </Button>
      <p className="m-0 text-sm text-label md:col-span-3">{ROLE_DESCRIPTION[role]}</p>
      {error && !errors.email ? (
        <div className="md:col-span-3">
          <Alert>{error}</Alert>
        </div>
      ) : null}
    </form>
  );
}

export default function SettingsPage() {
  const { session, workspace, logout } = useAuth();
  const canManage = useCan('admin');
  const isDemo = workspace?.isDemo ?? false;
  const members = useQuery<MemberView[]>('/workspace/members', 30_000);
  const invites = useQuery<InviteView[]>(canManage ? '/workspace/invites' : null, 30_000);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toRemove, setToRemove] = useState<MemberView | null>(null);

  const me = session?.user.id;
  const myRole = workspace?.role ?? 'viewer';

  async function changeRole(m: MemberView, role: AssignableRole) {
    setBusy(m.userId);
    setNotice(null);
    try {
      await api(`/workspace/members/${m.userId}`, { method: 'PATCH', body: { role } });
      setNotice({ tone: 'success', text: `${m.name ?? m.email} is now ${ROLE_LABEL[role].toLowerCase()}.` });
      await members.refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: messageOf(err) });
    } finally {
      setBusy(null);
    }
  }

  async function confirmRemove() {
    if (!toRemove) return;
    const target = toRemove;
    setBusy(target.userId);
    try {
      await api(`/workspace/members/${target.userId}`, { method: 'DELETE' });
      if (target.userId === me) {
        // Left the workspace: start again with a fresh session.
        await logout();
        window.location.assign('/login');
        return;
      }
      setNotice({ tone: 'success', text: `${target.name ?? target.email} was removed from the workspace.` });
      await members.refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: messageOf(err) });
    } finally {
      setToRemove(null);
      setBusy(null);
    }
  }

  async function revoke(invite: InviteView) {
    setBusy(invite.id);
    setNotice(null);
    try {
      await api(`/workspace/invites/${invite.id}`, { method: 'DELETE' });
      setNotice({ tone: 'success', text: `The invitation to ${invite.email} no longer works.` });
      await invites.refresh();
    } catch (err) {
      setNotice({ tone: 'error', text: messageOf(err) });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="anim-up">
      <h1 className="m-0 font-display text-4xl font-semibold tracking-[-0.035em]">Settings</h1>
      <p className="m-0 mt-1 max-w-2xl text-ink-soft">Your account, this workspace and the people in it.</p>

      {notice ? (
        <div className="mt-6">
          <Alert tone={notice.tone}>{notice.text}</Alert>
        </div>
      ) : null}
      {isDemo ? (
        <div className="mt-6">
          <Alert tone="info">This is the shared demo account, so its settings cannot be changed.</Alert>
        </div>
      ) : null}

      <Section id="account-h" title="Your account">
        <ProfileForm isDemo={isDemo} />
        <PasswordForm isDemo={isDemo} />
      </Section>

      <Section id="workspace-h" title="Workspace">
        <WorkspaceName canManage={canManage} isDemo={isDemo} />
      </Section>

      <Section id="members-h" title="Members" intro="Everyone here sees the same monitors and incidents. Roles decide who can change things.">
        {members.error && !members.data ? <Alert>{members.error}</Alert> : null}
        {!members.data && !members.error ? <div className="h-28 animate-pulse rounded-card bg-sunk" aria-busy="true" /> : null}
        {members.data ? (
          <div className="overflow-hidden rounded-card border border-line bg-surface">
            <ul className="m-0 list-none p-0">
              {members.data.map((m) => {
                const self = m.userId === me;
                const manageable = !self && canManageMember(myRole, m.role) && !isDemo;
                const options = ASSIGNABLE_ROLES.filter((r) => canManageMember(myRole, m.role, r));
                return (
                  <li key={m.userId} className="flex flex-col gap-3 border-t border-line-soft px-6 py-4 first:border-t-0 md:flex-row md:items-center md:justify-between">
                    <div className="min-w-0">
                      <div className="font-semibold">
                        {m.name ?? m.email}
                        {self ? <span className="ml-2 font-mono text-[11px] uppercase tracking-wide text-label">you</span> : null}
                      </div>
                      <div className="truncate text-sm text-ink-soft">
                        {m.email}
                        {!m.emailVerified ? <span className="text-warn"> · email not confirmed</span> : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {manageable ? (
                        <label className="flex items-center gap-2 text-sm">
                          <span className="sr-only">Role of {m.name ?? m.email}</span>
                          <select
                            className="min-h-11 cursor-pointer rounded-full border border-line bg-ground px-4 text-sm font-medium"
                            value={m.role}
                            disabled={busy === m.userId}
                            onChange={(e) => void changeRole(m, e.target.value as AssignableRole)}
                          >
                            {options.map((r) => (
                              <option key={r} value={r}>
                                {ROLE_LABEL[r]}
                              </option>
                            ))}
                          </select>
                        </label>
                      ) : (
                        <span className="rounded-full bg-sunk px-3 py-1 font-mono text-[11px] font-semibold uppercase tracking-wide text-label">
                          {ROLE_LABEL[m.role]}
                        </span>
                      )}
                      {manageable ? (
                        <Button type="button" variant="ghost" onClick={() => setToRemove(m)}>
                          Remove
                        </Button>
                      ) : null}
                      {self && m.role !== 'owner' && !isDemo ? (
                        <Button type="button" variant="ghost" onClick={() => setToRemove(m)}>
                          Leave
                        </Button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
            {canManage && !isDemo ? (
              <InviteForm
                onSent={(email) => {
                  setNotice({ tone: 'success', text: `Invitation sent to ${email}. The link works for 7 days.` });
                  void invites.refresh();
                }}
              />
            ) : null}
          </div>
        ) : null}
        {!canManage ? <p className="m-0 mt-3 text-sm text-label">Only admins and owners can invite people or change roles.</p> : null}
      </Section>

      {canManage && invites.data && invites.data.length > 0 ? (
        <Section id="invites-h" title="Waiting to join">
          <ul className="m-0 list-none overflow-hidden rounded-card border border-line bg-surface p-0">
            {invites.data.map((i) => (
              <li key={i.id} className="flex flex-col gap-2 border-t border-line-soft px-6 py-4 first:border-t-0 md:flex-row md:items-center md:justify-between">
                <div>
                  <div className="font-semibold">{i.email}</div>
                  <div className="text-sm text-ink-soft">
                    {ROLE_LABEL[i.role]} · invited by {i.invitedByName ?? 'someone'} · works until {formatWhen(i.expiresAt)}
                  </div>
                </div>
                <Button type="button" variant="ghost" loading={busy === i.id} onClick={() => void revoke(i)}>
                  Cancel invitation
                </Button>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      <ConfirmDialog
        open={toRemove !== null}
        title={toRemove?.userId === me ? 'Leave this workspace?' : `Remove ${toRemove?.name ?? toRemove?.email}?`}
        confirmLabel={toRemove?.userId === me ? 'Leave workspace' : 'Remove'}
        busy={busy !== null && busy === toRemove?.userId}
        onConfirm={() => void confirmRemove()}
        onCancel={() => setToRemove(null)}
      >
        {toRemove?.userId === me
          ? 'You will lose access to its monitors and incidents until someone invites you again.'
          : 'They lose access straight away, and the alert channels that email them here are deleted.'}
      </ConfirmDialog>
    </div>
  );
}
