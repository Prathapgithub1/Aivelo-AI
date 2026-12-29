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

export const ideaDraftContentSchema = z
  .object({
    topic: z
      .string()
      .max(INPUT_LIMITS.TOPIC_MAX, `Topic must be ${INPUT_LIMITS.TOPIC_MAX} characters or fewer.`),
    audienceContext: z
      .string()
      .max(
        INPUT_LIMITS.AUDIENCE_CONTEXT_MAX,
        `Audience context must be ${INPUT_LIMITS.AUDIENCE_CONTEXT_MAX} characters or fewer.`,
      ),
    referenceNotes: z
      .string()
      .max(
        INPUT_LIMITS.REFERENCE_NOTES_MAX,
        `Reference notes must be ${INPUT_LIMITS.REFERENCE_NOTES_MAX} characters or fewer.`,
      ),
    voicePresetId: voicePresetIdSchema.nullable(),
  })
  .strict();

export const saveIdeaDraftSchema = ideaDraftContentSchema
  .extend({
    expectedRevision: z.number().int().min(0),
  })
  .strict();

export const brainstormRequestSchema = z
  .object({
    interest: z
      .string()
      .trim()
      .min(1, 'Describe a topic or area of interest to brainstorm.')
      .max(
        INPUT_LIMITS.TOPIC_MAX,
        `Interest must be ${INPUT_LIMITS.TOPIC_MAX} characters or fewer.`,
      ),
    audienceContext: z
      .string()
      .trim()
      .max(
        INPUT_LIMITS.AUDIENCE_CONTEXT_MAX,
        `Audience context must be ${INPUT_LIMITS.AUDIENCE_CONTEXT_MAX} characters or fewer.`,
      )
      .optional(),
  })
  .strict();

export const brainstormSuggestionSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    angle: z.string().trim().min(1).max(400),
    takeaway: z.string().trim().min(1).max(400),
  })
  .strict();

export const brainstormSuggestionsPayloadSchema = z
  .object({
    suggestions: z.array(brainstormSuggestionSchema).min(3).max(5),
  })
  .strict();

export const operationIdParamsSchema = z.object({
  operationId: z.string().trim().min(1, 'Operation ID is required.'),
});

export const visualPatternSchema = z.enum([
  'TITLE_HOOK',
  'LABELED_DIAGRAM',
  'PROCESS_FLOW',
  'COMPARISON',
  'TIMELINE',
  'CHART',
  'STEP_SEQUENCE',
  'TAKEAWAY',
]);

export const storyboardSceneVisualSchema = z
  .object({
    pattern: visualPatternSchema,
    description: z.string().trim().min(1).max(500),
    parameters: z
      .record(z.union([z.string(), z.number(), z.boolean()]))
      .default({}),
  })
  .strict();

export const storyboardSceneSchema = z
  .object({
    sceneId: z.string().trim().min(1).max(40),
    order: z.number().int().min(1).max(20),
    heading: z.string().trim().min(1).max(120),
    narration: z.string().trim().min(1).max(1200),
    estimatedDurationSeconds: z.number().int().min(3).max(30),
    visual: storyboardSceneVisualSchema,
    animationCues: z.array(z.string().trim().min(1).max(200)).max(6).default([]),
  })
  .strict();

export const storyboardContentSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    learningObjective: z.string().trim().min(1).max(400),
    scenes: z.array(storyboardSceneSchema).min(4).max(12),
  })
  .strict();

export const storyboardRevisionContentSchema = storyboardContentSchema
  .extend({
    changeSummary: z.string().trim().min(1).max(300),
  })
  .strict();

export const createStoryboardRequestSchema = z
  .object({
    topic: z
      .string()
      .trim()
      .min(1, 'Video topic is required to create a storyboard.')
      .max(INPUT_LIMITS.TOPIC_MAX),
    audienceContext: z.string().trim().max(INPUT_LIMITS.AUDIENCE_CONTEXT_MAX).optional(),
    referenceNotes: z.string().trim().max(INPUT_LIMITS.REFERENCE_NOTES_MAX).optional(),
    voicePresetId: voicePresetIdSchema,
  })
  .strict();

export const updateStoryboardDraftSchema = z
  .object({
    expectedRevision: z.number().int().min(1),
    title: z.string().trim().min(1).max(120).optional(),
    learningObjective: z.string().trim().min(1).max(400).optional(),
    scenes: z.array(storyboardSceneSchema).min(4).max(12).optional(),
  })
  .strict();

export const reviseStoryboardRequestSchema = z
  .object({
    request: z.string().trim().min(1, 'Describe what you would like to improve.').max(2000),
    sceneId: z.string().trim().min(1).max(40).optional(),
  })
  .strict();

export const approveStoryboardRequestSchema = z
  .object({
    approved: z.literal(true),
    expectedRevision: z.number().int().min(1),
  })
  .strict();

export const storyboardVersionParamsSchema = z.object({
  projectId: z.string().trim().min(1, 'Project ID is required.'),
  versionId: z.string().trim().min(1, 'Storyboard version ID is required.'),
});

export const generationJobIdParamsSchema = z.object({
  jobId: z.string().trim().min(1, 'Generation job ID is required.'),
});

export const createGenerationJobSchema = z
  .object({
    storyboardVersionId: z.string().trim().min(1, 'Storyboard version ID is required.'),
  })
  .strict();

export const generationStageSchema = z.enum([
  'PREPARING_SCENES',
  'CREATING_NARRATION',
  'TIMING_CAPTIONS',
  'RENDERING_VIDEO',
  'VALIDATING_OUTPUT',
]);

export const generationJobStatusSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'CANCEL_REQUESTED',
  'CANCELLED',
  'SUCCEEDED',
  'FAILED',
]);

export const workerJobEventTypeSchema = z.enum([
  'HEARTBEAT',
  'STAGE_STARTED',
  'STAGE_COMPLETED',
  'JOB_SUCCEEDED',
  'JOB_FAILED',
  'JOB_CANCELLED',
]);

export const workerJobEventSchema = z
  .object({
    eventId: z.string().trim().min(1).max(120),
    claimId: z.string().trim().min(1).max(120),
    eventType: workerJobEventTypeSchema,
    stage: generationStageSchema.optional(),
    error: z
      .object({
        code: z.string().trim().min(1).max(60),
        message: z.string().trim().min(1).max(400),
        retryable: z.boolean(),
      })
      .strict()
      .optional(),
    safeMetadata: z
      .record(z.union([z.string(), z.number(), z.boolean(), z.null()]))
      .optional(),
  })
  .strict();

export const videoVersionIdParamsSchema = z.object({
  projectId: z.string().trim().min(1, 'Project ID is required.'),
  videoVersionId: z.string().trim().min(1, 'Video version ID is required.'),
});

export const assetIdParamsSchema = z.object({
  assetId: z.string().trim().min(1, 'Asset ID is required.'),
});

export const approveVideoVersionSchema = z
  .object({
    approved: z.literal(true),
  })
  .strict();

export const registerVideoArtifactSchema = z
  .object({
    claimId: z.string().trim().min(1).max(120),
    storageProvider: z.enum(['s3', 'local_dev']),
    videoObjectKey: z.string().trim().min(1).max(500),
    videoByteLength: z.number().int().positive(),
    videoSha256: z.string().trim().regex(/^[a-f0-9]{64}$/i, 'SHA-256 checksum must be 64 hex chars.'),
    videoContentType: z.string().trim().min(1).max(100).default('video/mp4'),
    thumbnailObjectKey: z.string().trim().min(1).max(500).nullable().optional(),
    thumbnailByteLength: z.number().int().positive().nullable().optional(),
    thumbnailSha256: z
      .string()
      .trim()
      .regex(/^[a-f0-9]{64}$/i)
      .nullable()
      .optional(),
    narrationObjectKey: z.string().trim().min(1).max(500).nullable().optional(),
    narrationByteLength: z.number().int().positive().nullable().optional(),
    durationSeconds: z.number().positive(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    fps: z.number().positive(),
    videoCodec: z.string().trim().min(1).max(40),
    audioCodec: z.string().trim().max(40).nullable().optional(),
    captionCount: z.number().int().min(0),
    outputValidated: z.boolean(),
    title: z.string().trim().min(1).max(120),
  })
  .strict();

export const publishIntentIdParamsSchema = z.object({
  publishIntentId: z.string().trim().min(1, 'Publish intent ID is required.'),
});

export const createPublishIntentSchema = z
  .object({
    videoVersionId: z.string().trim().min(1, 'Approved video version ID is required.'),
    caption: z.string().trim().max(2200, 'Instagram caption cannot exceed 2,200 characters.'),
  })
  .strict();

export const reconcilePublishIntentSchema = z
  .object({
    claimId: z.string().trim().min(1).max(120),
    status: z.enum(['PUBLISHING', 'PUBLISHED', 'FAILED', 'OUTCOME_UNKNOWN']),
    igContainerId: z.string().trim().min(1).max(120).nullable().optional(),
    igMediaId: z.string().trim().min(1).max(120).nullable().optional(),
    permalink: z.string().url().max(500).nullable().optional(),
    error: z
      .object({
        code: z.string().trim().min(1).max(60),
        message: z.string().trim().min(1).max(400),
        retryable: z.boolean(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();

export const scheduleIdParamsSchema = z.object({
  scheduleId: z.string().trim().min(1, 'Schedule ID is required.'),
});

export const createScheduleSchema = z
  .object({
    videoVersionId: z.string().trim().min(1, 'Approved video version ID is required.'),
    caption: z.string().trim().max(2200, 'Instagram caption cannot exceed 2,200 characters.'),
    scheduledAt: z
      .string()
      .trim()
      .refine((val) => !Number.isNaN(Date.parse(val)), 'scheduledAt must be a valid ISO-8601 date-time.'),
    timezone: z
      .string()
      .trim()
      .min(1, 'Timezone is required.')
      .refine((tz) => isValidIanaTimezone(tz), 'Invalid IANA timezone identifier.'),
  })
  .strict();

export const updateScheduleSchema = z
  .object({
    caption: z
      .string()
      .trim()
      .max(2200, 'Instagram caption cannot exceed 2,200 characters.')
      .optional(),
    scheduledAt: z
      .string()
      .trim()
      .refine((val) => !Number.isNaN(Date.parse(val)), 'scheduledAt must be a valid ISO-8601 date-time.')
      .optional(),
    timezone: z
      .string()
      .trim()
      .min(1, 'Timezone is required.')
      .refine((tz) => isValidIanaTimezone(tz), 'Invalid IANA timezone identifier.')
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.caption !== undefined || data.scheduledAt !== undefined || data.timezone !== undefined,
    { message: 'At least one field (scheduledAt, timezone, or caption) must be provided.' },
  );

export const reconcileScheduleSchema = z
  .object({
    claimId: z.string().trim().min(1).max(120),
    status: z.enum(['PUBLISHING', 'PUBLISHED', 'FAILED', 'OUTCOME_UNKNOWN', 'PAUSED']),
    igContainerId: z.string().trim().min(1).max(120).nullable().optional(),
    igMediaId: z.string().trim().min(1).max(120).nullable().optional(),
    permalink: z.string().url().max(500).nullable().optional(),
    pausedReason: z.string().trim().min(1).max(400).nullable().optional(),
    error: z
      .object({
        code: z.string().trim().min(1).max(60),
        message: z.string().trim().min(1).max(400),
        retryable: z.boolean(),
      })
      .strict()
      .nullable()
      .optional(),
  })
  .strict();
