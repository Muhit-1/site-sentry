import { z } from 'zod';
import { emailSchema, passwordSchema } from './auth.js';
import type { Role } from './roles.js';

/** Roles that can be given to someone. There is exactly one owner, set when the workspace is made. */
export const ASSIGNABLE_ROLES = ['admin', 'member', 'viewer'] as const;
export type AssignableRole = (typeof ASSIGNABLE_ROLES)[number];

export const ROLE_LABEL: Record<Role, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
  viewer: 'Viewer',
};

export const ROLE_DESCRIPTION: Record<Role, string> = {
  owner: 'Everything, including the workspace itself and who is an admin.',
  admin: 'Manages monitors, alerts, status pages and members.',
  member: 'Sees everything, acknowledges incidents and comments.',
  viewer: 'Sees everything and changes nothing.',
};

/** Invitations stop working after this many days. */
export const INVITE_TTL_DAYS = 7;

export const workspacePatchSchema = z.object({
  name: z.string().trim().min(2, 'Use at least 2 characters').max(60, 'Use at most 60 characters'),
});
export type WorkspacePatch = z.infer<typeof workspacePatchSchema>;

export const memberRoleSchema = z.object({ role: z.enum(ASSIGNABLE_ROLES) });
export type MemberRoleInput = z.infer<typeof memberRoleSchema>;

export const inviteInputSchema = z.object({
  email: emailSchema,
  role: z.enum(ASSIGNABLE_ROLES).default('member'),
});
export type InviteInput = z.infer<typeof inviteInputSchema>;

export const profilePatchSchema = z.object({
  name: z.string().trim().min(1, 'Enter your name').max(80, 'Use at most 80 characters'),
});
export type ProfilePatch = z.infer<typeof profilePatchSchema>;

export const passwordChangeSchema = z
  .object({
    currentPassword: z.string().min(1, 'Enter your current password').max(128),
    newPassword: passwordSchema,
  })
  .refine((v) => v.currentPassword !== v.newPassword, {
    message: 'Choose a password you have not been using',
    path: ['newPassword'],
  });
export type PasswordChangeInput = z.infer<typeof passwordChangeSchema>;

export interface InviteView {
  id: string;
  email: string;
  role: AssignableRole;
  invitedByName: string | null;
  expiresAt: string;
  createdAt: string;
}

/** What the person who got the link sees before accepting. */
export interface InvitePreview {
  workspaceName: string;
  invitedByName: string | null;
  email: string;
  role: AssignableRole;
  /** Why it cannot be accepted, or null when it can. */
  problem: 'expired' | 'used' | null;
}

export interface InviteAccepted {
  workspaceId: string;
}

/**
 * May `actor` set `target`'s role (to `next`, when given) or remove them? The owner manages
 * everyone else. Admins manage members and viewers but cannot make admins. Nobody changes their
 * own role here.
 */
export function canManageMember(actor: Role, target: Role, next?: AssignableRole): boolean {
  if (target === 'owner') return false;
  if (actor === 'owner') return true;
  if (actor === 'admin') return target !== 'admin' && (next === undefined || next !== 'admin');
  return false;
}

/** May `actor` invite someone as `role`? */
export function canInviteAs(actor: Role, role: AssignableRole): boolean {
  if (actor === 'owner') return true;
  return actor === 'admin' && role !== 'admin';
}
