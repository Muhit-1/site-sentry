import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { z } from 'zod';

/** Injection token for the validated environment. */
export const ENV = Symbol('ENV');

const bool = z
  .enum(['true', 'false'])
  .default('false')
  .transform((v) => v === 'true');

const boolDefaultTrue = z
  .enum(['true', 'false'])
  .default('true')
  .transform((v) => v === 'true');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_HOST: z.string().default('127.0.0.1'),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  APP_URL: z.string().url().default('http://localhost:3000'),

  DATABASE_URL: z.string().min(1, 'DATABASE_URL is required'),
  REDIS_URL: z.string().min(1, 'REDIS_URL is required'),

  JWT_ACCESS_SECRET: z.string().min(32).default('dev-access-secret-change-me-0000000000'),
  JWT_REFRESH_SECRET: z.string().min(32).default('dev-refresh-secret-change-me-000000000'),
  ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, 'ENCRYPTION_KEY must be 64 hex characters')
    .default('0'.repeat(64)),

  SMTP_HOST: z.string().default('127.0.0.1'),
  SMTP_PORT: z.coerce.number().int().default(1025),
  SMTP_USER: z.string().default(''),
  SMTP_PASSWORD: z.string().default(''),
  SMTP_FROM: z.string().default('SiteSentry <alerts@localhost>'),

  TELEGRAM_BOT_TOKEN: z.string().default(''),

  AI_PROVIDER: z.enum(['anthropic', 'gemini', 'none']).default('none'),
  ANTHROPIC_API_KEY: z.string().default(''),
  GEMINI_API_KEY: z.string().default(''),
  AI_DAILY_LIMIT_USD: z.coerce.number().default(0.5),

  DEMO_ENABLED: bool,
  DEMO_PASSWORD: z.string().default(''),

  // --- Checks ---
  /** Run the check worker inside this process. Turn off to run a separate worker. */
  RUN_WORKER: boolDefaultTrue,
  /**
   * Let monitors reach private, loopback and link-local addresses and any port. Only for local
   * development. Never turn this on for a server that other people can add monitors to.
   */
  ALLOW_PRIVATE_TARGETS: bool,
  /** Exact host names that skip the private-address block, such as the built-in demo target. */
  INTERNAL_ALLOWED_HOSTS: z.string().default(''),
  MAX_MONITORS_PER_WORKSPACE: z.coerce.number().int().min(1).default(50),
  /** Where domain registration dates are looked up (RDAP). The domain name is added at the end. */
  RDAP_URL: z.string().url().default('https://rdap.org/domain/'),
});

export type Env = z.infer<typeof envSchema>;

export function parseEnv(source: Record<string, string | undefined> = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  const env = result.data;
  if (env.NODE_ENV === 'production') {
    if (env.ALLOW_PRIVATE_TARGETS) {
      throw new Error('Refusing to start in production with ALLOW_PRIVATE_TARGETS=true');
    }
    const weak = [
      env.JWT_ACCESS_SECRET.startsWith('dev-') && 'JWT_ACCESS_SECRET',
      env.JWT_REFRESH_SECRET.startsWith('dev-') && 'JWT_REFRESH_SECRET',
      /^0+$/.test(env.ENCRYPTION_KEY) && 'ENCRYPTION_KEY',
    ].filter(Boolean);
    if (weak.length > 0) {
      throw new Error(`Refusing to start in production with default secrets: ${weak.join(', ')}`);
    }
  }
  return env;
}

/**
 * Loads the repository-level .env file (if there is one) into process.env.
 * Real environment variables always win over the file.
 */
export function loadDotEnv(startDir: string = process.cwd()): string | null {
  for (const rel of ['.', '..', '../..', '../../..']) {
    const file = resolve(startDir, rel, '.env');
    if (existsSync(file)) {
      process.loadEnvFile(file);
      return file;
    }
  }
  return null;
}
