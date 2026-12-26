import type { MonitorListItem, MonitorView } from '@sitesentry/shared';

/** What a status looks like. Always a shape plus a word, never colour alone. */
export type Tone = 'up' | 'warn' | 'down' | 'quiet';
export type Shape = 'circle' | 'triangle' | 'square' | 'pause' | 'ring';

export interface StatusLook {
  label: string;
  tone: Tone;
  shape: Shape;
}

export function statusOf(m: Pick<MonitorView, 'state' | 'lastCheckedAt'> & { slow?: boolean }): StatusLook {
  if (m.state === 'PAUSED') return { label: 'Paused', tone: 'quiet', shape: 'pause' };
  if (m.state === 'MAINTENANCE') return { label: 'Maintenance', tone: 'quiet', shape: 'ring' };
  if (!m.lastCheckedAt) return { label: 'Waiting for first check', tone: 'quiet', shape: 'ring' };
  switch (m.state) {
    case 'DOWN':
      return { label: 'Down', tone: 'down', shape: 'square' };
    case 'SUSPECT':
      return { label: 'Failing', tone: 'warn', shape: 'triangle' };
    case 'RECOVERING':
      return { label: 'Recovering', tone: 'warn', shape: 'triangle' };
    default:
      return m.slow ? { label: 'Slow', tone: 'warn', shape: 'triangle' } : { label: 'Up', tone: 'up', shape: 'circle' };
  }
}

export const TONE_TEXT: Record<Tone, string> = {
  up: 'text-ink',
  warn: 'text-warn',
  down: 'text-down',
  quiet: 'text-label',
};

export const TONE_STROKE: Record<Tone, string> = {
  up: '#12322a',
  warn: '#7a5200',
  down: '#b23a1f',
  quiet: '#3f5a50',
};

/** A monitor that deserves attention: not up, or up but slow. Paused ones are on purpose. */
export function needsAttention(m: MonitorListItem): boolean {
  return m.state === 'DOWN' || m.state === 'SUSPECT' || m.state === 'RECOVERING' || (m.state === 'UP' && m.slow);
}

export function formatMs(ms: number | null): string {
  if (ms === null) return '–';
  return ms >= 1000 ? `${(ms / 1000).toFixed(ms >= 10000 ? 0 : 1)} s` : `${ms} ms`;
}

export function formatPercent(value: number | null): string {
  if (value === null) return '–';
  return `${value % 1 === 0 ? value.toFixed(0) : value.toFixed(2).replace(/0$/, '')}%`;
}

export function formatInterval(sec: number): string {
  return sec % 60 === 0 ? `${sec / 60} min` : `${sec} s`;
}

const UNITS: [number, string][] = [
  [86_400, 'd'],
  [3_600, 'h'],
  [60, 'min'],
];

/** "12 s ago", "5 min ago", "3 h ago". */
export function timeAgo(iso: string | null, now = Date.now()): string {
  if (!iso) return 'never';
  const sec = Math.max(0, Math.round((now - new Date(iso).getTime()) / 1000));
  if (sec < 5) return 'just now';
  if (sec < 60) return `${sec} s ago`;
  for (const [size, unit] of UNITS) {
    if (sec >= size) return `${Math.floor(sec / size)} ${unit} ago`;
  }
  return `${sec} s ago`;
}

/** The host and path without the scheme, for compact display. */
export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname === '/' ? '' : u.pathname;
    return `${u.host}${path}${u.search}`;
  } catch {
    return url;
  }
}

/** Turns twelve 5-minute averages into an SVG path. Gaps (null) start a new segment. */
export function sparkPath(values: (number | null)[], width = 80, height = 24, pad = 2): string {
  const known = values.filter((v): v is number => v !== null);
  if (known.length === 0) return '';
  const max = Math.max(...known, 1);
  const min = Math.min(...known);
  const span = Math.max(max - min, max * 0.25, 1);
  const step = values.length > 1 ? width / (values.length - 1) : 0;
  let path = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) {
      pen = false;
      return;
    }
    const x = (i * step).toFixed(1);
    const y = (height - pad - ((v - min) / span) * (height - pad * 2)).toFixed(1);
    // A lone point has no line to draw, so give it a zero-length segment: with round caps it is a dot.
    const alone = !pen && values[i + 1] == null;
    path += `${pen ? 'L' : 'M'}${x} ${y}${alone ? ' h0' : ''} `;
    pen = true;
  });
  return path.trim();
}
