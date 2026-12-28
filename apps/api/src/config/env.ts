import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(currentDir, '../../../../.env');
const apiEnvPath = path.resolve(currentDir, '../../.env');

dotenv.config({ path: rootEnvPath });
dotenv.config({ path: apiEnvPath, override: true });

const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(5000),
  API_BASE_PATH: z.string().default('/api/v1'),
  MONGODB_URI: z.string().trim().min(1).optional(),
  BETTER_AUTH_SECRET: z.string().trim().min(1).optional(),
  BETTER_AUTH_URL: z.string().url().optional(),
  AIVELO_ALLOWED_EMAILS: z.string().optional(),
  WEB_ORIGIN: z.string().default('http://localhost:3000'),
  GEMINI_API_KEY: z.string().optional(),
  GEMINI_MODEL: z.string().optional(),
  DEEPGRAM_API_KEY: z.string().optional(),
  DEEPGRAM_TTS_MODEL: z.string().optional(),
  DEEPGRAM_STT_MODEL: z.string().optional(),
  DEEPGRAM_VOICE_ID_INDIAN_MALE: z.string().optional(),
  DEEPGRAM_VOICE_ID_INDIAN_FEMALE: z.string().optional(),
  DEEPGRAM_VOICE_ID_HINDI_MALE: z.string().optional(),
  DEEPGRAM_VOICE_ID_HINDI_FEMALE: z.string().optional(),
  DEEPGRAM_VOICE_ID_TELUGU_MALE: z.string().optional(),
  DEEPGRAM_VOICE_ID_TELUGU_FEMALE: z.string().optional(),
  AWS_REGION: z.string().optional(),
  AWS_ACCESS_KEY_ID: z.string().optional(),
  AWS_SECRET_ACCESS_KEY: z.string().optional(),
  AWS_S3_BUCKET: z.string().optional(),
  WORKER_SERVICE_SECRET: z.string().optional(),
  WORKER_ARTIFACTS_DIR: z.string().optional(),
  META_APP_ID: z.string().optional(),
  META_APP_SECRET: z.string().optional(),
  META_REDIRECT_URI: z.string().url().optional(),
  INSTAGRAM_CLIENT_ID: z.string().optional(),
  INSTAGRAM_CLIENT_SECRET: z.string().optional(),
  INSTAGRAM_REDIRECT_URI: z.string().url().optional(),
  INSTAGRAM_ALLOW_DEV_TUNNEL_CALLBACK: z.enum(['true', 'false']).optional(),
  META_OAUTH_MODE: z.enum(['instagram_login', 'facebook_login']).default('instagram_login'),
  META_GRAPH_API_VERSION: z.string().default('v22.0'),
  TOKEN_ENCRYPTION_KEY: z.string().optional(),
  META_TOKEN_ENCRYPTION_KEY: z.string().optional(),
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export function loadApiEnv(raw: NodeJS.ProcessEnv = process.env): ApiEnv {
  return apiEnvSchema.parse({
    ...raw,
    // Support existing mixed-case Deepgram_API_KEY in .env without modifying the user's file.
    DEEPGRAM_API_KEY: raw.DEEPGRAM_API_KEY?.trim() || raw.Deepgram_API_KEY?.trim() || undefined,
    TOKEN_ENCRYPTION_KEY:
      raw.TOKEN_ENCRYPTION_KEY?.trim() || raw.META_TOKEN_ENCRYPTION_KEY?.trim() || undefined,
    META_APP_ID: raw.INSTAGRAM_CLIENT_ID?.trim() || raw.META_APP_ID?.trim() || undefined,
    META_APP_SECRET:
      raw.INSTAGRAM_CLIENT_SECRET?.trim() || raw.META_APP_SECRET?.trim() || undefined,
    META_REDIRECT_URI:
      raw.INSTAGRAM_REDIRECT_URI?.trim() || raw.META_REDIRECT_URI?.trim() || undefined,
  });
}

export function parseWebOrigins(raw: string = apiEnv.WEB_ORIGIN): string[] {
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}

export function validateAuthStartupEnv(env: ApiEnv = apiEnv): void {
  const secret = env.BETTER_AUTH_SECRET?.trim() ?? '';
  if (!secret) {
    throw new Error(
      'Missing required environment variable: BETTER_AUTH_SECRET. Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'base64url\'))"',
    );
  }

  if (secret.length < 32) {
    throw new Error(
      'BETTER_AUTH_SECRET must be at least 32 characters long for secure session signing.',
    );
  }

  if (env.NODE_ENV === 'production') {
    if (!env.BETTER_AUTH_URL) {
      throw new Error('Missing required environment variable in production: BETTER_AUTH_URL.');
    }

    if (!env.AIVELO_ALLOWED_EMAILS?.trim()) {
      throw new Error(
        'Missing required environment variable in production: AIVELO_ALLOWED_EMAILS.',
      );
    }

    const metaConfigured = Boolean(
      env.META_APP_ID?.trim() ||
        env.META_APP_SECRET?.trim() ||
        env.INSTAGRAM_CLIENT_ID?.trim() ||
        env.INSTAGRAM_CLIENT_SECRET?.trim(),
    );
    if (metaConfigured && !env.TOKEN_ENCRYPTION_KEY?.trim()) {
      throw new Error(
        'Missing required environment variable in production: TOKEN_ENCRYPTION_KEY (required when Meta/Instagram OAuth is configured).',
      );
    }
  }
}

export const apiEnv = loadApiEnv();
