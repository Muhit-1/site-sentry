import { EXPIRY_WARN_DAYS, daysUntil, describeDaysLeft, type MonitorView } from '@sitesentry/shared';
import type { Tone } from './monitor-ui';

export interface ExpiryNote {
  kind: 'ssl' | 'domain';
  label: string;
  /** "in 54 days", "tomorrow", "3 days ago". */
  when: string;
  tone: Tone;
  days: number;
}

const toneFor = (days: number): Tone => (days < 0 ? 'down' : days <= EXPIRY_WARN_DAYS[0] ? 'warn' : 'up');

export function expiryNotes(m: Pick<MonitorView, 'sslExpiresAt' | 'domainExpiresAt'>, now = Date.now()): ExpiryNote[] {
  const notes: ExpiryNote[] = [];
  if (m.sslExpiresAt) {
    const days = daysUntil(m.sslExpiresAt, now);
    notes.push({ kind: 'ssl', label: 'SSL certificate', when: describeDaysLeft(days), tone: toneFor(days), days });
  }
  if (m.domainExpiresAt) {
    const days = daysUntil(m.domainExpiresAt, now);
    notes.push({ kind: 'domain', label: 'Domain', when: describeDaysLeft(days), tone: toneFor(days), days });
  }
  return notes;
}

/** Expiry notes that need someone to act: within the first warning, or already past. */
export const expiringSoon = (m: Pick<MonitorView, 'sslExpiresAt' | 'domainExpiresAt'>, now = Date.now()) =>
  expiryNotes(m, now).filter((n) => n.tone !== 'up');
