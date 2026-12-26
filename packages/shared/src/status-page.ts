import { z } from 'zod';
import type { PublicMaintenance } from './maintenance.js';
import type { MonitorState } from './monitor-state.js';

/** How many status pages one workspace may have. */
export const MAX_STATUS_PAGES = 3;
/** How many monitors one status page may show. */
export const MAX_PAGE_MONITORS = 50;
/** How many days of history the public page shows as bars. */
export const STATUS_HISTORY_DAYS = 90;

/** Addresses that would be confusing or clash with pages of our own. */
export const RESERVED_SLUGS = ['new', 'admin', 'api', 'app', 'demo', 'status', 'login', 'signup', 'www'] as const;

export const slugSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Use at least 3 characters')
  .max(40, 'Use 40 characters or fewer')
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use lowercase letters, numbers and single dashes, like my-shop')
  .refine((s) => !(RESERVED_SLUGS as readonly string[]).includes(s), 'That address is reserved. Choose another.');

const titleSchema = z.string().trim().min(1, 'Give the page a title').max(80, 'Use 80 characters or fewer');
const descriptionSchema = z.string().trim().max(300, 'Use 300 characters or fewer').nullable();

export const statusPageInputSchema = z.object({
  title: titleSchema,
  slug: slugSchema,
  description: descriptionSchema.default(null),
});
export type StatusPageInput = z.infer<typeof statusPageInputSchema>;
export type StatusPageFormInput = z.input<typeof statusPageInputSchema>;

export const statusPagePatchSchema = z
  .object({ title: titleSchema, slug: slugSchema, description: descriptionSchema, published: z.boolean() })
  .partial();
export type StatusPagePatch = z.infer<typeof statusPagePatchSchema>;

/** The monitors a page shows, in the order given. Replaces the whole list. */
export const statusPageMonitorsSchema = z.object({
  monitors: z
    .array(
      z.object({
        monitorId: z.string().uuid(),
        /** The name visitors see. null shows the monitor's own name. */
        displayName: z.string().trim().max(80, 'Use 80 characters or fewer').nullable().default(null),
      }),
    )
    .max(MAX_PAGE_MONITORS, `A page can show up to ${MAX_PAGE_MONITORS} monitors`)
    .refine((list) => new Set(list.map((m) => m.monitorId)).size === list.length, 'Each monitor can appear only once'),
});
export type StatusPageMonitorsInput = z.infer<typeof statusPageMonitorsSchema>;

export const NOTICE_KINDS = ['INVESTIGATING', 'IDENTIFIED', 'MONITORING', 'RESOLVED', 'MAINTENANCE'] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export const NOTICE_LABEL: Record<NoticeKind, string> = {
  INVESTIGATING: 'Investigating',
  IDENTIFIED: 'Cause found',
  MONITORING: 'Fix in place, watching',
  RESOLVED: 'Resolved',
  MAINTENANCE: 'Planned maintenance',
};

export const noticeInputSchema = z.object({
  kind: z.enum(NOTICE_KINDS),
  title: z.string().trim().min(1, 'Give the update a title').max(120, 'Use 120 characters or fewer'),
  body: z.string().trim().min(1, 'Say what is happening').max(2000, 'Use 2000 characters or fewer'),
});
export type NoticeInput = z.infer<typeof noticeInputSchema>;

// ---- What the API returns to the workspace ---------------------------------

export interface StatusPageListItem {
  id: string;
  slug: string;
  title: string;
  published: boolean;
  monitorCount: number;
  updatedAt: string;
}

export interface StatusPageMonitorView {
  monitorId: string;
  /** The monitor's own name, for the editor. */
  monitorName: string;
  displayName: string | null;
}

export interface NoticeView {
  id: string;
  kind: NoticeKind;
  title: string;
  body: string;
  createdAt: string;
}

export interface StatusPageView extends Omit<StatusPageListItem, 'monitorCount'> {
  description: string | null;
  monitors: StatusPageMonitorView[];
  notices: NoticeView[];
  createdAt: string;
}

// ---- What anyone on the internet sees -------------------------------------

/**
 * What a visitor is told about one part of the service. It never says why a check failed:
 * error text can contain internal addresses.
 */
export type PublicState = 'operational' | 'degraded' | 'outage' | 'maintenance' | 'unknown';

export const PUBLIC_STATE_LABEL: Record<PublicState, string> = {
  operational: 'Working',
  degraded: 'Having problems',
  outage: 'Down',
  maintenance: 'Under maintenance',
  unknown: 'No data yet',
};

export interface PublicDay {
  /** YYYY-MM-DD, in UTC. */
  date: string;
  /** Share of checks that passed that day, 0 to 100. null when there were no checks. */
  uptime: number | null;
  /** Outages that started that day. */
  incidents: number;
}

export interface PublicComponent {
  name: string;
  state: PublicState;
  uptime90d: number | null;
  days: PublicDay[];
}

export interface PublicIncident {
  name: string;
  ongoing: boolean;
  startedAt: string;
  resolvedAt: string | null;
}

export interface PublicStatusPage {
  title: string;
  description: string | null;
  overall: PublicState;
  components: PublicComponent[];
  incidents: PublicIncident[];
  notices: NoticeView[];
  /** Planned work that is happening now or starts in the next 14 days. */
  maintenance: PublicMaintenance[];
  generatedAt: string;
}

/** Maps a monitor's internal state to what a visitor is told. */
export function publicState(state: MonitorState, lastCheckedAt: string | Date | null): PublicState {
  if (state === 'PAUSED' || state === 'MAINTENANCE') return 'maintenance';
  if (lastCheckedAt === null) return 'unknown';
  if (state === 'DOWN') return 'outage';
  if (state === 'SUSPECT' || state === 'RECOVERING') return 'degraded';
  return 'operational';
}

/** One headline for the whole page: the worst thing that is happening. */
export function overallState(states: PublicState[]): PublicState {
  if (states.length === 0) return 'unknown';
  if (states.includes('outage')) return 'outage';
  if (states.includes('degraded')) return 'degraded';
  // Planned work is worth saying up front, even when the other services are fine.
  if (states.includes('maintenance')) return 'maintenance';
  return states.includes('operational') ? 'operational' : 'unknown';
}

export const OVERALL_HEADLINE: Record<PublicState, string> = {
  operational: 'Everything is working',
  degraded: 'Some things are having problems',
  outage: 'Something is down',
  maintenance: 'Planned maintenance in progress',
  unknown: 'No data yet',
};

/** The last `days` UTC dates, oldest first, as YYYY-MM-DD. */
export function lastUtcDays(days: number, now = new Date()): string[] {
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: days }, (_, i) => new Date(today - (days - 1 - i) * 86_400_000).toISOString().slice(0, 10));
}
