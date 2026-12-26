import type { IncidentEventType, IncidentListItem, IncidentStatus } from '@sitesentry/shared';
import { formatDuration } from '@sitesentry/shared';
import type { Shape, StatusLook, Tone } from './monitor-ui';

/** Status is always a shape plus a word, same as monitors. */
export function incidentLook(status: IncidentStatus): StatusLook {
  switch (status) {
    case 'OPEN':
      return { label: 'Open', tone: 'down', shape: 'square' };
    case 'ACKNOWLEDGED':
      return { label: 'Acknowledged', tone: 'warn', shape: 'triangle' };
    default:
      return { label: 'Resolved', tone: 'up', shape: 'circle' };
  }
}

export interface EventLook {
  label: string;
  tone: Tone;
  shape: Shape;
}

export const EVENT_LOOK: Record<IncidentEventType, EventLook> = {
  OPENED: { label: 'Incident opened', tone: 'down', shape: 'square' },
  FAILING_AGAIN: { label: 'Failing again', tone: 'down', shape: 'square' },
  RECOVERING: { label: 'Recovering', tone: 'warn', shape: 'triangle' },
  ACKNOWLEDGED: { label: 'Acknowledged', tone: 'warn', shape: 'ring' },
  COMMENT: { label: 'Comment', tone: 'quiet', shape: 'ring' },
  RESOLVED: { label: 'Resolved', tone: 'up', shape: 'circle' },
};

/** How long an incident has lasted, or is lasting. */
export function incidentDuration(incident: Pick<IncidentListItem, 'openedAt' | 'resolvedAt'>, now = Date.now()): string {
  const end = incident.resolvedAt ? new Date(incident.resolvedAt).getTime() : now;
  return formatDuration(end - new Date(incident.openedAt).getTime());
}

export const isOpenish = (status: IncidentStatus): boolean => status !== 'RESOLVED';

/** "Oct 3, 14:05": a time with its date, for timelines. */
export function formatWhen(iso: string): string {
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
