import { z } from 'zod';

const webEnvSchema = z.object({
  PARCEL_API_URL: z.string().url().default('http://localhost:5000/api/v1'),
});

export const webEnv = webEnvSchema.parse({
  PARCEL_API_URL: process.env.PARCEL_API_URL || 'http://localhost:5000/api/v1',
});
