import { PUBLIC_STATE_LABEL, type PublicDay, type PublicState } from '@sitesentry/shared';
import type { StatusLook } from './monitor-ui';

/** A public state as a shape plus a word, like every other status in the app. */
export function publicLook(state: PublicState): StatusLook {
  const label = PUBLIC_STATE_LABEL[state];
  switch (state) {
    case 'operational':
      return { label, tone: 'up', shape: 'circle' };
    case 'degraded':
      return { label, tone: 'warn', shape: 'triangle' };
    case 'outage':
      return { label, tone: 'down', shape: 'square' };
    default:
      return { label, tone: 'quiet', shape: 'ring' };
  }
}

/** Fill colour of one day's bar. */
export function dayColor(day: PublicDay): string {
  if (day.uptime === null) return 'var(--color-line)';
  if (day.uptime >= 99.5 && day.incidents === 0) return 'var(--color-mint)';
  if (day.uptime >= 95) return '#d9a43a';
  return 'var(--color-down)';
}

/** "12 March", for bar labels. */
export function dayLabel(date: string): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' });
}

export function describeDay(day: PublicDay): string {
  const when = dayLabel(day.date);
  if (day.uptime === null) return `${when}: no checks`;
  const outages = day.incidents === 0 ? 'no outages' : day.incidents === 1 ? '1 outage' : `${day.incidents} outages`;
  return `${when}: ${day.uptime}% of checks passed, ${outages}`;
}
