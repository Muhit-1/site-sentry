import { describe, expect, it } from 'vitest';
import { hasRole } from './roles.js';

describe('hasRole', () => {
  it('lets a higher role act as a lower one', () => {
    expect(hasRole('owner', 'viewer')).toBe(true);
    expect(hasRole('admin', 'member')).toBe(true);
  });

  it('blocks a lower role from a higher one', () => {
    expect(hasRole('viewer', 'member')).toBe(false);
    expect(hasRole('member', 'admin')).toBe(false);
  });

  it('allows the same role', () => {
    expect(hasRole('admin', 'admin')).toBe(true);
  });
});
