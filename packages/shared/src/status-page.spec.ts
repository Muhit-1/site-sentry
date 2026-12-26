import { describe, expect, it } from 'vitest';
import {
  lastUtcDays,
  overallState,
  publicState,
  slugSchema,
  statusPageMonitorsSchema,
} from './status-page.js';

describe('slugSchema', () => {
  it('accepts simple addresses and lowercases them', () => {
    expect(slugSchema.parse('My-Shop')).toBe('my-shop');
    expect(slugSchema.parse('shop2')).toBe('shop2');
  });
  it('rejects bad shapes and reserved words', () => {
    for (const bad of ['ab', '-shop', 'shop-', 'my--shop', 'my shop', 'shöp', 'api', 'demo', 'a'.repeat(41)]) {
      expect(slugSchema.safeParse(bad).success, bad).toBe(false);
    }
  });
});

describe('statusPageMonitorsSchema', () => {
  const id = '0192f3a0-0000-7000-8000-000000000001';
  it('rejects the same monitor twice', () => {
    expect(statusPageMonitorsSchema.safeParse({ monitors: [{ monitorId: id }, { monitorId: id }] }).success).toBe(false);
  });
  it('defaults the display name to null', () => {
    expect(statusPageMonitorsSchema.parse({ monitors: [{ monitorId: id }] }).monitors[0]!.displayName).toBeNull();
  });
});

describe('publicState', () => {
  const at = new Date();
  it('maps internal states to what visitors see', () => {
    expect(publicState('UP', at)).toBe('operational');
    expect(publicState('SUSPECT', at)).toBe('degraded');
    expect(publicState('RECOVERING', at)).toBe('degraded');
    expect(publicState('DOWN', at)).toBe('outage');
    expect(publicState('PAUSED', at)).toBe('maintenance');
    expect(publicState('MAINTENANCE', null)).toBe('maintenance');
  });
  it('says there is no data before the first check', () => {
    expect(publicState('UP', null)).toBe('unknown');
  });
});

describe('overallState', () => {
  it('reports the worst state', () => {
    expect(overallState(['operational', 'degraded', 'outage'])).toBe('outage');
    expect(overallState(['operational', 'degraded'])).toBe('degraded');
    expect(overallState(['operational', 'maintenance'])).toBe('operational');
    expect(overallState(['maintenance', 'maintenance'])).toBe('maintenance');
    expect(overallState(['unknown', 'operational'])).toBe('operational');
    expect(overallState([])).toBe('unknown');
  });
});

describe('lastUtcDays', () => {
  it('lists days oldest first and ends today in UTC', () => {
    const days = lastUtcDays(3, new Date('2026-03-01T23:30:00Z'));
    expect(days).toEqual(['2026-02-27', '2026-02-28', '2026-03-01']);
  });
});
