import { z } from 'zod';

const webEnvSchema = z.object({
  PARCEL_API_URL: z.string().url().default('http://localhost:5000/api/v1'),
  PARCEL_IDLE_TIMEOUT_SECONDS: z.coerce.number().int().positive().default(1800),
});

export const webEnv = webEnvSchema.parse({
  PARCEL_API_URL: process.env.PARCEL_API_URL || 'http://localhost:5000/api/v1',
  PARCEL_IDLE_TIMEOUT_SECONDS: process.env.PARCEL_IDLE_TIMEOUT_SECONDS || 1800,
});

/**
 * Derive the API origin used by Better Auth client (/api/auth/*) from PARCEL_API_URL.
 */
export const authServerBaseUrl = new URL(webEnv.PARCEL_API_URL).origin;
