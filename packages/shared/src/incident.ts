import { z } from 'zod';
import type { MonitorState } from './monitor-state.js';

export const INCIDENT_STATUSES = ['OPEN', 'ACKNOWLEDGED', 'RESOLVED'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];

export const INCIDENT_EVENT_TYPES = ['OPENED', 'RECOVERING', 'FAILING_AGAIN', 'ACKNOWLEDGED', 'COMMENT', 'RESOLVED'] as const;
export type IncidentEventType = (typeof INCIDENT_EVENT_TYPES)[number];

/** Which incidents a list shows: still unresolved, finished, or both. */
export const incidentFilterSchema = z.enum(['open', 'resolved', 'all']);
export type IncidentFilter = z.infer<typeof incidentFilterSchema>;

export const incidentListQuerySchema = z.object({
  status: incidentFilterSchema.default('all'),
  monitorId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
export type IncidentListQuery = z.infer<typeof incidentListQuerySchema>;

export const MAX_COMMENT_LENGTH = 2000;

export const incidentCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, 'Write a comment first')
    .max(MAX_COMMENT_LENGTH, `Use ${MAX_COMMENT_LENGTH} characters or fewer`),
});
export type IncidentCommentInput = z.infer<typeof incidentCommentSchema>;

export interface IncidentListItem {
  id: string;
  monitorId: string;
  monitorName: string;
  monitorUrl: string;
  status: IncidentStatus;
  cause: string | null;
  openedAt: string;
  acknowledgedAt: string | null;
  acknowledgedByName: string | null;
  resolvedAt: string | null;
}

export interface IncidentEventView {
  id: string;
  type: IncidentEventType;
  message: string | null;
  /** Who did it, or null when the system did. */
  userName: string | null;
  createdAt: string;
}

export interface IncidentDetail extends IncidentListItem {
  /** The monitor's state right now, so the page can say whether it is still down. */
  monitorState: MonitorState;
  events: IncidentEventView[];
}

export const isUnresolved = (status: IncidentStatus): boolean => status !== 'RESOLVED';

/** "40 s", "5 min", "2 h 10 min": how long something lasted, in words a person would say. */
export function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.round(sec / 60);
  if (min < 60) return `${min} min`;
  const hours = Math.floor(min / 60);
  const rest = min % 60;
  return rest === 0 ? `${hours} h` : `${hours} h ${rest} min`;
}
