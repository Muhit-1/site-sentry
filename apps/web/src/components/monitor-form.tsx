'use client';

import { INTERVALS_SEC, monitorInputSchema, type CheckOutcome, type MonitorInput, type MonitorView } from '@sitesentry/shared';
import { useId, useState, type FormEvent } from 'react';
import { ApiError, api } from '@/lib/api';
import { formatInterval, formatMs } from '@/lib/monitor-ui';
import { Alert, Button, TextField } from './ui';

interface Props {
  initial?: MonitorView;
  submitLabel: string;
  onSubmit: (input: MonitorInput) => Promise<void>;
  onCancel: () => void;
}

const SELECT =
  'min-h-12 w-full rounded-panel border border-line bg-surface px-4 py-3 text-base outline-none focus:border-ink';

export function MonitorForm({ initial, submitLabel, onSubmit, onCancel }: Props) {
  const intervalName = useId();
  const [name, setName] = useState(initial?.name ?? '');
  const [url, setUrl] = useState(initial?.url ?? '');
  const [intervalSec, setIntervalSec] = useState<number>(initial?.intervalSec ?? 60);
  const [method, setMethod] = useState<'GET' | 'HEAD'>(initial?.method ?? 'GET');
  const [statusMode, setStatusMode] = useState<'any' | 'custom'>(initial?.expectedStatus ? 'custom' : 'any');
  const [expectedStatus, setExpectedStatus] = useState(String(initial?.expectedStatus ?? '200'));
  const [keyword, setKeyword] = useState(initial?.keyword ?? '');
  const [timeoutSec, setTimeoutSec] = useState(String((initial?.timeoutMs ?? 10000) / 1000));

  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<CheckOutcome | null>(null);

  const advancedChanged =
    method !== 'GET' || statusMode !== 'any' || keyword !== '' || timeoutSec !== '10';

  /** Turns the form into a monitor, or shows what is wrong. */
  function build(): MonitorInput | null {
    const parsed = monitorInputSchema.safeParse({
      name,
      url,
      method,
      intervalSec,
      timeoutMs: Math.round(Number(timeoutSec) * 1000),
      expectedStatus: statusMode === 'custom' ? Number(expectedStatus) : null,
      keyword: keyword.trim() === '' ? null : keyword,
    });
    if (parsed.success) {
      setErrors({});
      return parsed.data;
    }
    const found: Record<string, string> = {};
    for (const issue of parsed.error.issues) found[issue.path.join('.')] ??= issue.message;
    setErrors(found);
    return null;
  }

  function showApiError(err: unknown) {
    if (err instanceof ApiError) {
      setErrors(err.fields ?? {});
      setFormError(err.fields ? '' : err.message);
    } else {
      setFormError('Could not reach SiteSentry. Check your connection and try again.');
    }
  }

  async function testNow() {
    setFormError('');
    setResult(null);
    const input = build();
    if (!input) return;
    setTesting(true);
    try {
      setResult(await api<CheckOutcome>('/monitors/test', { method: 'POST', body: input }));
    } catch (err) {
      showApiError(err);
    } finally {
      setTesting(false);
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setResult(null);
    const input = build();
    if (!input) return;
    setSaving(true);
    try {
      await onSubmit(input);
    } catch (err) {
      showApiError(err);
      setSaving(false);
    }
  }

  return (
    // A test result describes the values that were tested, so it goes away when any of them change.
    <form onSubmit={submit} onChange={() => setResult(null)} noValidate className="flex flex-col gap-6">
      {formError ? <Alert>{formError}</Alert> : null}

      <TextField
        label="Name"
        placeholder="Company website"
        value={name}
        onChange={(e) => setName(e.target.value)}
        error={errors.name}
        hint="Shown in alerts and on your status page."
        maxLength={80}
        required
      />
      <TextField
        label="Address to check"
        type="url"
        inputMode="url"
        placeholder="https://example.com"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        error={errors.url}
        hint="The full address, starting with http:// or https://."
        autoCapitalize="none"
        spellCheck={false}
        required
      />

      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 p-0 text-sm font-semibold">Check every</legend>
        <div className="flex flex-wrap gap-2">
          {INTERVALS_SEC.map((sec) => (
            <label
              key={sec}
              className={`inline-flex min-h-12 cursor-pointer items-center rounded-full border-[1.5px] px-5 text-[15px] font-semibold transition-colors has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-down ${
                intervalSec === sec ? 'border-ink bg-ink text-ground' : 'border-line bg-surface text-ink hover:border-ink'
              }`}
            >
              <input
                type="radio"
                name={intervalName}
                value={sec}
                checked={intervalSec === sec}
                onChange={() => setIntervalSec(sec)}
                className="sr-only"
              />
              {formatInterval(sec)}
            </label>
          ))}
        </div>
        {errors.intervalSec ? <p className="text-sm text-down">{errors.intervalSec}</p> : null}
      </fieldset>

      <details className="group rounded-panel border border-line bg-surface" open={advancedChanged || undefined}>
        <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-[15px] font-semibold">
          Advanced options
          <span aria-hidden="true" className="text-label transition-transform group-open:rotate-180">
            ▾
          </span>
        </summary>
        <div className="flex flex-col gap-5 border-t border-line p-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="method" className="text-sm font-semibold">
              Request type
            </label>
            <select id="method" className={SELECT} value={method} onChange={(e) => setMethod(e.target.value as 'GET' | 'HEAD')}>
              <option value="GET">GET: loads the page (needed to look for a keyword)</option>
              <option value="HEAD">HEAD: only asks if the page is there (lighter)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="status" className="text-sm font-semibold">
              Counts as up when the status is
            </label>
            <div className="flex flex-wrap gap-3">
              <select
                id="status"
                className={`${SELECT} sm:max-w-xs`}
                value={statusMode}
                onChange={(e) => setStatusMode(e.target.value as 'any' | 'custom')}
              >
                <option value="any">Any success (2xx)</option>
                <option value="custom">An exact code</option>
              </select>
              {statusMode === 'custom' ? (
                <input
                  aria-label="Exact status code"
                  inputMode="numeric"
                  className={`${SELECT} sm:max-w-[8rem]`}
                  value={expectedStatus}
                  onChange={(e) => setExpectedStatus(e.target.value)}
                />
              ) : null}
            </div>
            {errors.expectedStatus ? <p className="text-sm text-down">{errors.expectedStatus}</p> : null}
          </div>

          <TextField
            label="Text that must be on the page"
            placeholder="Add to cart"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            error={errors.keyword}
            hint="Optional. The check fails if this text is missing, even when the page loads."
            maxLength={200}
          />

          <TextField
            label="Give up after (seconds)"
            inputMode="numeric"
            value={timeoutSec}
            onChange={(e) => setTimeoutSec(e.target.value)}
            error={errors.timeoutMs}
            hint="Between 1 and 10 seconds."
          />
        </div>
      </details>

      {result ? <TestResult result={result} /> : null}

      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button type="submit" loading={saving} disabled={testing}>
          {submitLabel}
        </Button>
        <Button type="button" variant="outline" loading={testing} disabled={saving} onClick={() => void testNow()}>
          Test now
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={saving}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TestResult({ result }: { result: CheckOutcome }) {
  const parts = [
    result.dnsMs !== null && `DNS ${formatMs(result.dnsMs)}`,
    result.connectMs !== null && `connect ${formatMs(result.connectMs)}`,
    result.tlsMs !== null && `TLS ${formatMs(result.tlsMs)}`,
  ].filter(Boolean);

  return (
    <div
      role="status"
      className={`rounded-panel border px-4 py-3 ${result.ok ? 'border-forest/30 bg-mint/15' : 'border-down/40 bg-down/5'}`}
    >
      <p className="m-0 flex items-center gap-2 font-semibold">
        {result.ok ? (
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <circle cx="6" cy="6" r="5" fill="#12322a" />
          </svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <rect x="1" y="1" width="10" height="10" fill="#b23a1f" />
          </svg>
        )}
        {result.ok ? 'Reachable' : 'The check failed'}
        {result.statusCode !== null ? <span className="font-mono text-sm font-normal text-label">· status {result.statusCode}</span> : null}
        {result.latencyMs !== null ? <span className="font-mono text-sm font-normal text-label">· {formatMs(result.latencyMs)}</span> : null}
      </p>
      {result.error ? <p className="m-0 mt-1 text-[15px] text-down">{result.error}</p> : null}
      {parts.length > 0 ? <p className="m-0 mt-1 font-mono text-xs text-label">{parts.join(' · ')}</p> : null}
      {result.finalUrl && result.ok ? <p className="m-0 mt-1 break-all font-mono text-xs text-label">{result.finalUrl}</p> : null}
    </div>
  );
}
