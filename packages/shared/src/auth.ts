import { z } from 'zod';
import { roleSchema } from './roles.js';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Email is too long')
  .pipe(z.email('Enter a valid email address'));

export const passwordSchema = z
  .string()
  .min(10, 'Use at least 10 characters')
  .max(128, 'Use at most 128 characters');

export const registerSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
  name: z.string().trim().min(1, 'Enter your name').max(80).optional(),
  workspaceName: z
    .string()
    .trim()
    .min(2, 'Name your workspace with at least 2 characters')
    .max(60, 'Use at most 60 characters'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password').max(128),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const verifyEmailSchema = z.object({
  token: z.string().min(20).max(200),
});
export type VerifyEmailInput = z.infer<typeof verifyEmailSchema>;

export const authUserSchema = z.object({
  id: z.string(),
  email: z.string(),
  name: z.string().nullable(),
  emailVerified: z.boolean(),
});
export type AuthUser = z.infer<typeof authUserSchema>;

export const workspaceSummarySchema = z.object({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  role: roleSchema,
  isDemo: z.boolean(),
});
export type WorkspaceSummary = z.infer<typeof workspaceSummarySchema>;

/** Returned by register, login, refresh and GET /auth/me. */
export const sessionSchema = z.object({
  accessToken: z.string(),
  /** Seconds until the access token expires. */
  expiresIn: z.number(),
  user: authUserSchema,
  workspaces: z.array(workspaceSummarySchema),
});
export type Session = z.infer<typeof sessionSchema>;

export const demoCredentialsSchema = z.object({
  email: z.string(),
  password: z.string(),
});
export type DemoCredentials = z.infer<typeof demoCredentialsSchema>;

/** Shape of every error body the API returns. */
export const apiErrorSchema = z.object({
  statusCode: z.number(),
  message: z.string(),
  /** Per-field messages for validation errors. */
  fields: z.record(z.string(), z.string()).optional(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;
