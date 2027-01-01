import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(currentDir, '../../../../.env') });
dotenv.config({ path: path.resolve(currentDir, '../../.env'), override: true });

const workerEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z.string().optional(),
  API_BASE_URL: z.string().url().default('http://localhost:5000/api/v1'),
  WORKER_SERVICE_SECRET: z.string().optional(),
  BETTER_AUTH_SECRET: z.string().optional(),
  WORKER_POLL_INTERVAL_MS: z.coerce.number().int().positive().default(2_000),
  WORKER_LEASE_DURATION_MS: z.coerce.number().int().positive().default(180_000),
  WORKER_HEARTBEAT_INTERVAL_MS: z.coerce.number().int().positive().default(15_000),
  WORKER_ARTIFACTS_DIR: z.string().optional(),
  WORKER_STRICT_DURATION: z.enum(['true', 'false']).optional(),
  WORKER_VERIFY_DECODE: z.enum(['true', 'false']).optional(),
  REMOTION_OUTPUT_PRESET: z.enum(['480p', '540p', '720p', '1080p']).optional(),
  REMOTION_X264_PRESET: z
    .enum(['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'])
    .optional(),
  REMOTION_CONCURRENCY: z.coerce.number().int().min(1).max(16).optional(),
  REMOTION_BROWSER_EXECUTABLE: z.string().optional(),
  RENDERER_ENTRY_POINT: z.string().optional(),
  RENDERER_URL: z.string().url().default('http://localhost:5050'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  DEEPGRAM_API_KEY: z.string().optional(),
  AWS_REGION: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_S3_BUCKET: z.string().optional(),
});

export type WorkerEnv = z.infer<typeof workerEnvSchema>;

export function loadWorkerEnv(raw: NodeJS.ProcessEnv = process.env): WorkerEnv {
  return workerEnvSchema.parse({
    ...raw,
    DEEPGRAM_API_KEY: raw.DEEPGRAM_API_KEY?.trim() || raw.Deepgram_API_KEY?.trim() || undefined,
  });
}

export const workerEnv = loadWorkerEnv();
