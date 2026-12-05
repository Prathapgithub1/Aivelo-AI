import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.enum(['ok', 'degraded', 'error']),
  service: z.string(),
  timestamp: z.string(),
  uptimeSeconds: z.number(),
  checks: z
    .object({
      database: z.enum(['connected', 'disconnected', 'unconfigured']),
    })
    .optional(),
});

export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string().optional(),
    details: z.unknown().optional(),
  }),
});
