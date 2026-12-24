import { z } from 'zod';
import {
  API_CONFIG,
  CURATED_VOICE_PRESET_IDS,
  INPUT_LIMITS,
  isValidIanaTimezone,
} from '../constants/index.js';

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

export const projectDashboardStatusSchema = z.enum([
  'DRAFT',
  'GENERATING',
  'READY',
  'SCHEDULED',
  'PUBLISHED',
  'NEEDS_ATTENTION',
]);

export const createProjectSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Project title is required.')
      .max(
        INPUT_LIMITS.PROJECT_TITLE_MAX,
        `Project title must be ${INPUT_LIMITS.PROJECT_TITLE_MAX} characters or fewer.`,
      ),
  })
  .strict();

export const updateProjectSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(1, 'Project title is required.')
      .max(
        INPUT_LIMITS.PROJECT_TITLE_MAX,
        `Project title must be ${INPUT_LIMITS.PROJECT_TITLE_MAX} characters or fewer.`,
      ),
  })
  .strict();

export const projectIdParamsSchema = z.object({
  projectId: z.string().trim().min(1, 'Project ID is required.'),
});

export const listProjectsQuerySchema = z.object({
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(API_CONFIG.MAX_PAGE_LIMIT)
    .default(API_CONFIG.DEFAULT_PAGE_LIMIT),
  cursor: z.string().trim().min(1).optional(),
  status: projectDashboardStatusSchema.optional(),
});

export const voicePresetIdSchema = z.enum(CURATED_VOICE_PRESET_IDS);

export const updatePreferencesSchema = z
  .object({
    defaultVoicePresetId: voicePresetIdSchema.nullable().optional(),
    timezone: z
      .string()
      .trim()
      .min(1, 'Timezone is required.')
      .refine((tz) => isValidIanaTimezone(tz), {
        message: 'Must be a valid IANA timezone (e.g. Asia/Kolkata).',
      }),
  })
  .strict();

export const voicePresetParamsSchema = z.object({
  presetId: z.string().trim().min(1, 'Voice preset ID is required.'),
});
