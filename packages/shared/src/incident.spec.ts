import { describe, expect, it } from 'vitest';
import { formatDuration, incidentCommentSchema, incidentListQuerySchema, isUnresolved, MAX_COMMENT_LENGTH } from './incident.js';

describe('formatDuration', () => {
  it.each([
    [0, '0 s'],
    [40_000, '40 s'],
    [59_400, '59 s'],
    [60_000, '1 min'],
    [5 * 60_000, '5 min'],
    [59 * 60_000, '59 min'],
    [60 * 60_000, '1 h'],
    [130 * 60_000, '2 h 10 min'],
    [26 * 60 * 60_000, '26 h'],
  ])('%i ms reads as %s', (ms, text) => {
    expect(formatDuration(ms)).toBe(text);
  });

  it('never goes negative when clocks disagree a little', () => {
    expect(formatDuration(-5_000)).toBe('0 s');
  });
});

describe('incident input', () => {
  it('trims comments and rejects empty or oversized ones', () => {
    expect(incidentCommentSchema.parse({ body: '  hello  ' }).body).toBe('hello');
    expect(incidentCommentSchema.safeParse({ body: '   ' }).success).toBe(false);
    expect(incidentCommentSchema.safeParse({ body: 'x'.repeat(MAX_COMMENT_LENGTH) }).success).toBe(true);
    expect(incidentCommentSchema.safeParse({ body: 'x'.repeat(MAX_COMMENT_LENGTH + 1) }).success).toBe(false);
  });

  it('defaults the list to everything, 50 at a time, and limits the page size', () => {
    expect(incidentListQuerySchema.parse({})).toEqual({ status: 'all', limit: 50 });
    expect(incidentListQuerySchema.parse({ status: 'open', limit: '10' })).toMatchObject({ status: 'open', limit: 10 });
    expect(incidentListQuerySchema.safeParse({ limit: '500' }).success).toBe(false);
    expect(incidentListQuerySchema.safeParse({ status: 'sideways' }).success).toBe(false);
    expect(incidentListQuerySchema.safeParse({ monitorId: 'nope' }).success).toBe(false);
  });

  it('treats open and acknowledged incidents as unresolved', () => {
    expect(isUnresolved('OPEN')).toBe(true);
    expect(isUnresolved('ACKNOWLEDGED')).toBe(true);
    expect(isUnresolved('RESOLVED')).toBe(false);
  });
});
