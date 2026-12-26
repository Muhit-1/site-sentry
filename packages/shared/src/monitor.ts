import { z } from 'zod';
import { FAILURES_TO_DOWN, SUCCESSES_TO_UP, type MonitorState } from './monitor-state.js';

/** How often a monitor can be checked: 1, 5 or 15 minutes. */
export const INTERVALS_SEC = [60, 300, 900] as const;
/** A site that answers but takes this long is shown as slow. */
export const SLOW_MS = 2000;

const urlSchema = z
  .string()
  .trim()
  .max(2048, 'This address is too long')
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === 'http:' || url.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'Enter a full address that starts with http:// or https://, like https://example.com');

export const monitorInputSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the monitor a name').max(80, 'Use 80 characters or fewer'),
    url: urlSchema,
    method: z.enum(['GET', 'HEAD']).default('GET'),
    intervalSec: z
      .number()
      .refine((n): n is (typeof INTERVALS_SEC)[number] => (INTERVALS_SEC as readonly number[]).includes(n), 'Choose 1, 5 or 15 minutes')
      .default(60),
    timeoutMs: z.number().int().min(1000, 'Use at least 1 second').max(10000, 'Use 10 seconds or less').default(10000),
    /** null means any successful response (2xx). */
    expectedStatus: z.number().int().min(100).max(599).nullable().default(null),
    /** Text that must appear in the page. null means no check. */
    keyword: z.string().trim().max(200, 'Use 200 characters or fewer').nullable().default(null),
  })
  .refine((m) => !(m.keyword && m.method === 'HEAD'), {
    message: 'A HEAD request has no page to search. Use GET to check for a keyword.',
    path: ['keyword'],
  });

export type MonitorInput = z.infer<typeof monitorInputSchema>;
/** What the form sends: defaults are optional. */
export type MonitorFormInput = z.input<typeof monitorInputSchema>;

export const monitorPatchSchema = z
  .object({
    name: z.string().trim().min(1).max(80),
    url: urlSchema,
    method: z.enum(['GET', 'HEAD']),
    intervalSec: z.number().refine((n) => (INTERVALS_SEC as readonly number[]).includes(n), 'Choose 1, 5 or 15 minutes'),
    timeoutMs: z.number().int().min(1000).max(10000),
    expectedStatus: z.number().int().min(100).max(599).nullable(),
    keyword: z.string().trim().max(200).nullable(),
  })
  .partial();
export type MonitorPatch = z.infer<typeof monitorPatchSchema>;

export const resultRangeSchema = z.enum(['1h', '24h', '7d', '30d']);
export type ResultRange = z.infer<typeof resultRangeSchema>;

// ---- What the API returns ---------------------------------------------------

export interface MonitorView {
  id: string;
  name: string;
  url: string;
  method: 'GET' | 'HEAD';
  intervalSec: number;
  timeoutMs: number;
  expectedStatus: number | null;
  keyword: string | null;
  paused: boolean;
  state: MonitorState;
  lastCheckedAt: string | null;
  lastLatencyMs: number | null;
  lastStatusCode: number | null;
  lastError: string | null;
  stateChangedAt: string;
  createdAt: string;
  /** When the site's SSL certificate expires, from the latest HTTPS check. */
  sslExpiresAt: string | null;
  sslIssuer: string | null;
  /** When the domain registration expires, looked up about once a day. */
  domainExpiresAt: string | null;
  /** Set while a planned maintenance window covers this monitor. */
  maintenanceUntil: string | null;
}

export interface MonitorListItem extends MonitorView {
  /** Share of checks that passed, 0 to 100. null before the first check. */
  uptime24h: number | null;
  uptime30d: number | null;
  /** Average response time per 5 minutes over the last hour. null where every check failed. */
  spark: (number | null)[];
  slow: boolean;
}

export interface ResultPoint {
  t: string;
  latencyMs: number | null;
  failed: number;
  total: number;
}

export interface CheckRow {
  time: string;
  ok: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  error: string | null;
}

export interface CheckOutcome {
  ok: boolean;
  statusCode: number | null;
  latencyMs: number | null;
  dnsMs: number | null;
  connectMs: number | null;
  tlsMs: number | null;
  error: string | null;
  finalUrl: string | null;
  /** The certificate the server presented, for HTTPS checks that got that far. */
  cert?: { expiresAt: string; issuer: string | null } | null;
}

// ---- The state machine ------------------------------------------------------

export interface StateSnapshot {
  state: MonitorState;
  failCount: number;
  successCount: number;
}

export interface StateStep extends StateSnapshot {
  /** Set when the state changed on this check. */
  changed: { from: MonitorState; to: MonitorState } | null;
}

/**
 * Applies one check result. UP, then SUSPECT on the first failure, then DOWN after
 * FAILURES_TO_DOWN failures in a row. A DOWN monitor goes to RECOVERING on its first success and
 * back to UP after SUCCESSES_TO_UP in a row. PAUSED and MAINTENANCE never change here.
 */
export function applyCheck(current: StateSnapshot, ok: boolean): StateStep {
  const { state } = current;
  if (state === 'PAUSED' || state === 'MAINTENANCE') return { ...current, changed: null };

  let next: StateSnapshot;
  switch (state) {
    case 'UP':
      next = ok ? { state: 'UP', failCount: 0, successCount: 0 } : { state: 'SUSPECT', failCount: 1, successCount: 0 };
      break;
    case 'SUSPECT': {
      if (ok) {
        next = { state: 'UP', failCount: 0, successCount: 0 };
      } else {
        const failCount = current.failCount + 1;
        next = { state: failCount >= FAILURES_TO_DOWN ? 'DOWN' : 'SUSPECT', failCount, successCount: 0 };
      }
      break;
    }
    case 'DOWN':
      next = ok
        ? SUCCESSES_TO_UP <= 1
          ? { state: 'UP', failCount: 0, successCount: 0 }
          : { state: 'RECOVERING', failCount: 0, successCount: 1 }
        : { state: 'DOWN', failCount: current.failCount + 1, successCount: 0 };
      break;
    case 'RECOVERING': {
      if (!ok) {
        next = { state: 'DOWN', failCount: 1, successCount: 0 };
      } else {
        const successCount = current.successCount + 1;
        next =
          successCount >= SUCCESSES_TO_UP
            ? { state: 'UP', failCount: 0, successCount: 0 }
            : { state: 'RECOVERING', failCount: 0, successCount };
      }
      break;
    }
    default:
      next = current;
  }
  return { ...next, changed: next.state === state ? null : { from: state, to: next.state } };
}
