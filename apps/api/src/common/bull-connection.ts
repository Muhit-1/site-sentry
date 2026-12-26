import type { ConnectionOptions } from 'bullmq';

/** BullMQ wants its own connection settings (it needs blocking commands), so parse the URL. */
export function bullConnection(redisUrl: string): ConnectionOptions {
  const url = new URL(redisUrl);
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username ? decodeURIComponent(url.username) : undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    ...(url.protocol === 'rediss:' ? { tls: {} } : {}),
    maxRetriesPerRequest: null,
  };
}

/** Every queue shares this prefix, so one Redis can hold more than one SiteSentry environment. */
export const QUEUE_PREFIX = 'ss';
