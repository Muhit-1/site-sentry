/** Days before an expiry date when SiteSentry warns: two weeks, one week and the day before. */
export const EXPIRY_WARN_DAYS = [14, 7, 1] as const;

const DAY_MS = 86_400_000;

/** Whole days left until `iso`, rounded down. Negative once it has passed. */
export function daysUntil(iso: string | Date, now = Date.now()): number {
  return Math.floor((new Date(iso).getTime() - now) / DAY_MS);
}

/**
 * Which warning is due for something expiring in `days`: the tightest threshold it has crossed, or
 * null when it is further away than the first one. An expired date counts as the last warning.
 */
export function expiryStage(days: number): number | null {
  let stage: number | null = null;
  for (const t of EXPIRY_WARN_DAYS) if (days <= t) stage = t;
  return stage;
}

/** "in 12 days", "tomorrow", "today", "3 days ago". */
export function describeDaysLeft(days: number): string {
  if (days > 1) return `in ${days} days`;
  if (days === 1) return 'tomorrow';
  if (days === 0) return 'today';
  return days === -1 ? 'yesterday' : `${-days} days ago`;
}

/** Common two-part endings where the name people register sits one level deeper (shop.co.uk). */
const TWO_PART_SUFFIXES = new Set([
  'co.uk', 'org.uk', 'me.uk', 'ac.uk', 'gov.uk', 'ltd.uk', 'plc.uk',
  'com.au', 'net.au', 'org.au', 'co.nz', 'org.nz', 'co.jp', 'ne.jp', 'or.jp',
  'com.br', 'com.mx', 'com.ar', 'com.tr', 'com.sg', 'com.my', 'com.hk', 'com.tw', 'com.cn',
  'co.in', 'net.in', 'org.in', 'com.bd', 'net.bd', 'org.bd', 'com.pk', 'co.za', 'co.kr', 'co.id', 'com.ng',
]);

/**
 * The domain someone registered, from a host name: shop.example.co.uk → example.co.uk. Returns null
 * for IP addresses and names without a dot, which have no registration to look up.
 */
export function registrableDomain(hostname: string): string | null {
  const host = hostname.toLowerCase().replace(/\.$/, '');
  if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return null;
  const labels = host.split('.');
  if (labels.some((l) => !/^[a-z0-9-]{1,63}$/.test(l))) return null;
  const lastTwo = labels.slice(-2).join('.');
  const take = TWO_PART_SUFFIXES.has(lastTwo) ? 3 : 2;
  return labels.length >= take ? labels.slice(-take).join('.') : null;
}
