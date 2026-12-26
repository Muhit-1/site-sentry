import { z } from 'zod';

export const checkResultSchema = z.enum(['up', 'down']);

/** Response of GET /health on the API. */
export const healthSchema = z.object({
  status: z.enum(['ok', 'degraded']),
  version: z.string(),
  uptimeSec: z.number(),
  checks: z.object({
    database: checkResultSchema,
    redis: checkResultSchema,
  }),
});

export type Health = z.infer<typeof healthSchema>;
