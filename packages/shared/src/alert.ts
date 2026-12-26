import { z } from 'zod';
import type { Role } from './roles.js';

export const ALERT_KINDS = ['INCIDENT_OPENED', 'INCIDENT_RESOLVED'] as const;
export type AlertKind = (typeof ALERT_KINDS)[number];

export const DELIVERY_STATUSES = ['PENDING', 'SENT', 'FAILED', 'SKIPPED'] as const;
export type DeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** How many times a failed alert is tried before it is given up on and shown as failed. */
export const ALERT_ATTEMPTS = 5;

export const alertChannelInputSchema = z.object({
  name: z.string().trim().min(1, 'Give the channel a name').max(60, 'Use 60 characters or fewer'),
  /** The teammate who receives the email. Must belong to the workspace. */
  userId: z.string().uuid('Choose someone from this workspace'),
});
export type AlertChannelInput = z.infer<typeof alertChannelInputSchema>;

export const alertChannelPatchSchema = z
  .object({
    name: z.string().trim().min(1, 'Give the channel a name').max(60, 'Use 60 characters or fewer'),
    enabled: z.boolean(),
  })
  .partial();
export type AlertChannelPatch = z.infer<typeof alertChannelPatchSchema>;

export interface AlertChannelView {
  id: string;
  type: 'EMAIL';
  name: string;
  enabled: boolean;
  userId: string | null;
  recipientName: string | null;
  recipientEmail: string | null;
  /** False until the recipient has confirmed their email address. Alerts are held back until then. */
  recipientVerified: boolean;
  createdAt: string;
}

export interface AlertDeliveryView {
  id: string;
  channelName: string;
  kind: AlertKind;
  status: DeliveryStatus;
  attempts: number;
  lastError: string | null;
  incidentId: string;
  monitorName: string;
  createdAt: string;
  sentAt: string | null;
}

export interface MemberView {
  userId: string;
  name: string | null;
  email: string;
  role: Role;
  emailVerified: boolean;
}

export interface TestAlertResult {
  sentTo: string;
}
