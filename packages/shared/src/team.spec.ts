import { describe, expect, it } from 'vitest';
import { canInviteAs, canManageMember, passwordChangeSchema } from './team.js';

describe('canManageMember', () => {
  it('lets the owner manage everyone but the owner', () => {
    expect(canManageMember('owner', 'admin', 'viewer')).toBe(true);
    expect(canManageMember('owner', 'viewer', 'admin')).toBe(true);
    expect(canManageMember('owner', 'owner')).toBe(false);
  });
  it('lets admins manage members and viewers, but never make or touch admins', () => {
    expect(canManageMember('admin', 'member', 'viewer')).toBe(true);
    expect(canManageMember('admin', 'viewer')).toBe(true);
    expect(canManageMember('admin', 'member', 'admin')).toBe(false);
    expect(canManageMember('admin', 'admin', 'member')).toBe(false);
    expect(canManageMember('admin', 'owner')).toBe(false);
  });
  it('gives members and viewers no say', () => {
    expect(canManageMember('member', 'viewer', 'member')).toBe(false);
    expect(canManageMember('viewer', 'viewer')).toBe(false);
  });
});

describe('canInviteAs', () => {
  it('follows the same rules as role changes', () => {
    expect(canInviteAs('owner', 'admin')).toBe(true);
    expect(canInviteAs('admin', 'member')).toBe(true);
    expect(canInviteAs('admin', 'admin')).toBe(false);
    expect(canInviteAs('member', 'viewer')).toBe(false);
  });
});

describe('passwordChangeSchema', () => {
  it('refuses reusing the current password', () => {
    expect(passwordChangeSchema.safeParse({ currentPassword: 'same-password-1', newPassword: 'same-password-1' }).success).toBe(false);
    expect(passwordChangeSchema.safeParse({ currentPassword: 'old-password-1', newPassword: 'new-password-22' }).success).toBe(true);
  });
});
