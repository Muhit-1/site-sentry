import type { AlertDeliveryView, AlertKind, DeliveryStatus } from '@sitesentry/shared';
import type { StatusLook } from './monitor-ui';

/** Every delivery status is a shape plus a word, like monitors and incidents. */
export function deliveryLook(status: DeliveryStatus): StatusLook {
  switch (status) {
    case 'SENT':
      return { label: 'Sent', tone: 'up', shape: 'circle' };
    case 'PENDING':
      return { label: 'Sending', tone: 'quiet', shape: 'ring' };
    case 'SKIPPED':
      return { label: 'Held back', tone: 'warn', shape: 'triangle' };
    default:
      return { label: 'Failed', tone: 'down', shape: 'square' };
  }
}

export const KIND_LABEL: Record<AlertKind, string> = {
  INCIDENT_OPENED: 'went down',
  INCIDENT_RESOLVED: 'came back up',
};

/** "Shop went down", the sentence an alert is about. */
export const alertHeadline = (d: Pick<AlertDeliveryView, 'monitorName' | 'kind'>): string =>
  `${d.monitorName} ${KIND_LABEL[d.kind]}`;
