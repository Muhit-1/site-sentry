'use client';

import { MAX_COMMENT_LENGTH, type IncidentDetail } from '@sitesentry/shared';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { StatusBadge, StatusMark } from '@/components/status-badge';
import { Alert, Button, Spinner } from '@/components/ui';
import { ApiError, api } from '@/lib/api';
import { useCan } from '@/lib/auth';
import { EVENT_LOOK, formatWhen, incidentDuration, incidentLook, isOpenish } from '@/lib/incident-ui';
import { TONE_STROKE, shortUrl, statusOf } from '@/lib/monitor-ui';
import { useNow } from '@/lib/use-now';
import { useQuery } from '@/lib/use-query';

export default function IncidentPage() {
  const { id } = useParams<{ id: string }>();
  const canRespond = useCan('member');
  const now = useNow();
  const incident = useQuery<IncidentDetail>(`/incidents/${id}`, 30_000, ['incident.changed', 'monitor.changed']);

  const [acking, setAcking] = useState(false);
  const [ackError, setAckError] = useState('');

  const i = incident.data;

  async function acknowledge() {
    setAcking(true);
    setAckError('');
    try {
      await api<IncidentDetail>(`/incidents/${id}/acknowledge`, { method: 'POST' });
      await incident.refresh();
    } catch (err) {
      setAckError(err instanceof ApiError ? err.message : 'Could not acknowledge. Try again.');
      await incident.refresh();
    } finally {
      setAcking(false);
    }
  }

  if (incident.loading && !i) {
    return (
      <p className="flex items-center gap-2 text-ink-soft" role="status">
        <Spinner /> Loading incident
      </p>
    );
  }
  if (!i) {
    return (
      <div className="flex max-w-xl flex-col items-start gap-4">
        <h1 className="m-0 font-display text-3xl font-semibold tracking-[-0.03em]">Incident not found</h1>
        <Alert>{incident.error ?? 'This incident does not exist, or you do not have access to it.'}</Alert>
        <Link href="/incidents" className="font-semibold underline underline-offset-4">
          Back to incidents
        </Link>
      </div>
    );
  }

  const look = incidentLook(i.status);
  const unresolved = isOpenish(i.status);
  const siteLook = statusOf({ state: i.monitorState, lastCheckedAt: i.openedAt });

  return (
    <div className="anim-up">
      <Link href="/incidents" className="link-u text-sm text-ink-soft">
        ← All incidents
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <h1 className="m-0 break-words font-display text-4xl font-semibold tracking-[-0.035em]">{i.monitorName}</h1>
          <p className="m-0 mt-1 break-all font-mono text-xs text-label">{shortUrl(i.monitorUrl)}</p>
          <p className="m-0 mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <StatusBadge look={look} className="text-lg" />
            <span className="text-[15px] text-ink-soft">
              {unresolved ? `down for ${incidentDuration(i, now)}` : `lasted ${incidentDuration(i)}`}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap gap-3">
          {canRespond && i.status === 'OPEN' ? (
            <Button loading={acking} onClick={() => void acknowledge()}>
              Acknowledge
            </Button>
          ) : null}
          <Link
            href={`/monitors/${i.monitorId}`}
            className="btn-lift inline-flex min-h-12 items-center rounded-full border-[1.5px] border-ink px-6 text-[15px] font-semibold text-ink no-underline"
          >
            View monitor
          </Link>
        </div>
      </div>

      {ackError ? (
        <div className="mt-6">
          <Alert>{ackError}</Alert>
        </div>
      ) : null}
      {incident.error ? (
        <div className="mt-6">
          <Alert tone="info">Could not refresh just now, so this may be out of date. {incident.error}</Alert>
        </div>
      ) : null}

      {i.cause ? (
        <div className="mt-6 rounded-card border border-down/30 bg-down/5 px-6 py-4">
          <p className="m-0 font-mono text-[11px] text-label">Why it went down</p>
          <p className="m-0 mt-1 text-[17px] font-medium text-down">{i.cause}</p>
        </div>
      ) : null}

      <dl className="m-0 mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Fact label="Opened" value={formatWhen(i.openedAt)} />
        <Fact
          label="Acknowledged"
          value={i.acknowledgedAt ? formatWhen(i.acknowledgedAt) : 'Not yet'}
          note={i.acknowledgedByName ? `by ${i.acknowledgedByName}` : undefined}
        />
        <Fact label="Resolved" value={i.resolvedAt ? formatWhen(i.resolvedAt) : 'Still open'} />
        <div className="rounded-card border border-line bg-surface px-5 py-4">
          <dt className="font-mono text-[11px] text-label">The site right now</dt>
          <dd className="m-0 mt-2">
            <StatusBadge look={siteLook} className="text-lg" />
          </dd>
        </div>
      </dl>

      <section aria-labelledby="timeline-title" className="mt-6 rounded-card border border-line bg-surface p-6">
        <h2 id="timeline-title" className="m-0 font-display text-xl font-semibold tracking-[-0.02em]">
          Timeline
        </h2>
        <ol className="m-0 mt-5 list-none p-0">
          {i.events.map((e, index) => {
            const ev = EVENT_LOOK[e.type];
            const last = index === i.events.length - 1;
            return (
              <li key={e.id} className="relative flex gap-4 pb-6 last:pb-0">
                {!last ? <span aria-hidden="true" className="absolute left-[7px] top-6 h-[calc(100%-1.25rem)] w-px bg-line" /> : null}
                <span className="mt-1.5 shrink-0">
                  <StatusMark shape={ev.shape} color={TONE_STROKE[ev.tone]} size={15} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="m-0 flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
                    <span className="font-semibold">{ev.label}</span>
                    {e.userName ? <span className="text-sm text-ink-soft">{e.userName}</span> : null}
                    <time dateTime={e.createdAt} className="font-mono text-[11px] text-label">
                      {formatWhen(e.createdAt)}
                    </time>
                  </p>
                  {e.message ? (
                    <p
                      className={`m-0 mt-1 whitespace-pre-wrap break-words text-[15px] ${
                        e.type === 'COMMENT' ? 'rounded-panel border border-line-soft bg-ground px-4 py-3 text-ink' : 'text-ink-soft'
                      }`}
                    >
                      {e.message}
                    </p>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ol>

        {canRespond ? (
          <CommentForm incidentId={i.id} onPosted={() => void incident.refresh()} />
        ) : (
          <p className="m-0 mt-6 border-t border-line-soft pt-4 text-sm text-label">
            You have read-only access, so you cannot acknowledge or comment.
          </p>
        )}
      </section>
    </div>
  );
}

function Fact({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-card border border-line bg-surface px-5 py-4">
      <dt className="font-mono text-[11px] text-label">{label}</dt>
      <dd className="m-0 mt-1 font-display text-xl font-semibold tracking-[-0.02em]">{value}</dd>
      {note ? <p className="m-0 text-sm text-ink-soft">{note}</p> : null}
    </div>
  );
}

function CommentForm({ incidentId, onPosted }: { incidentId: string; onPosted: () => void }) {
  const [body, setBody] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (body.trim() === '') {
      setError('Write a comment first');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await api(`/incidents/${incidentId}/comments`, { method: 'POST', body: { body } });
      setBody('');
      onPosted();
    } catch (err) {
      setError(err instanceof ApiError ? (err.fields?.body ?? err.message) : 'Could not post the comment. Try again.');
    } finally {
      setBusy(false);
    }
  }

  const left = MAX_COMMENT_LENGTH - body.length;
  return (
    <form onSubmit={submit} noValidate className="mt-6 flex flex-col gap-3 border-t border-line-soft pt-5">
      <label htmlFor="comment" className="text-sm font-semibold">
        Add a comment
      </label>
      <textarea
        id="comment"
        rows={3}
        value={body}
        maxLength={MAX_COMMENT_LENGTH}
        onChange={(e) => setBody(e.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? 'comment-error' : undefined}
        placeholder="What did you find, or what are you trying?"
        className={`w-full resize-y rounded-panel border bg-surface px-4 py-3 text-base outline-none focus:border-ink ${error ? 'border-down' : 'border-line'}`}
      />
      {error ? (
        <p id="comment-error" className="m-0 flex items-center gap-1.5 text-sm text-down">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <rect x="1" y="1" width="10" height="10" fill="currentColor" />
          </svg>
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button type="submit" loading={busy} disabled={body.trim() === ''}>
          Post comment
        </Button>
        {left < 200 ? <span className="font-mono text-xs text-label">{left} characters left</span> : null}
      </div>
    </form>
  );
}
