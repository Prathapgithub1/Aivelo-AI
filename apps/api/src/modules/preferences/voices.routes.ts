import { ObjectId, type Db } from 'mongodb';
import {
  CURATED_VOICE_PRESETS,
  type UserPreferencesDto,
  type VoicePresetDto,
  voicePresetParamsSchema,
} from '@aivelo/shared';
import { Router, type Router as ExpressRouter } from 'express';
import { apiEnv } from '../../config/env.js';
import { AppError } from '../../middleware/error-handler.js';
import { createRequireAuth, type RequireAuthOptions } from '../../middleware/require-auth.js';
import { validateParams } from '../../middleware/validate.js';
import { sendData } from '../../utils/api-response.js';

export interface UserPreferencesRepository {
  updatePreferences(params: {
    userId: string;
    defaultVoicePresetId?: string | null;
    timezone: string;
  }): Promise<UserPreferencesDto | null>;
}

/**
 * Persists user preferences directly on Better Auth's `user` collection
 * (single-pattern decision recorded in docs/AUTHENTICATION.md).
 */
export class MongoUserPreferencesRepository implements UserPreferencesRepository {
  constructor(private readonly db: Db) {}

  async updatePreferences(params: {
    userId: string;
    defaultVoicePresetId?: string | null;
    timezone: string;
  }): Promise<UserPreferencesDto | null> {
    const userCol = this.db.collection('user');
    const idCandidates: Record<string, unknown>[] = [{ id: params.userId }];
    if (ObjectId.isValid(params.userId)) {
      idCandidates.unshift({ _id: new ObjectId(params.userId) });
    }

    const fieldsToSet: Record<string, unknown> = {
      timezone: params.timezone,
      updatedAt: new Date(),
    };
    if (params.defaultVoicePresetId !== undefined) {
      fieldsToSet.defaultVoicePresetId = params.defaultVoicePresetId;
    }

    const updated = await userCol.findOneAndUpdate(
      { $or: idCandidates },
      { $set: fieldsToSet },
      { returnDocument: 'after' },
    );

    if (!updated) {
      return null;
    }

    return {
      defaultVoicePresetId:
        typeof updated.defaultVoicePresetId === 'string' ? updated.defaultVoicePresetId : null,
      timezone: typeof updated.timezone === 'string' ? updated.timezone : params.timezone,
    };
  }
}

export function getConfiguredVoicePresets(): VoicePresetDto[] {
  return CURATED_VOICE_PRESETS.map((preset) => {
    const configuredProviderId =
      preset.id === 'voice_indian_english_male'
        ? apiEnv.DEEPGRAM_VOICE_ID_INDIAN_MALE?.trim()
        : apiEnv.DEEPGRAM_VOICE_ID_INDIAN_FEMALE?.trim();

    return {
      id: preset.id,
      label: preset.label,
      language: preset.language,
      accent: preset.accent,
      gender: preset.gender,
      // Preview is marked available only once a verified voice ID is configured server-side.
      previewAvailable: Boolean(configuredProviderId),
    };
  });
}

export interface CreateVoicesRouterOptions extends RequireAuthOptions {
  presetsProvider?: () => VoicePresetDto[];
}

export function createVoicesRouter(options: CreateVoicesRouterOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();
  const requireAuthMiddleware = createRequireAuth(options);
  const getPresets = options.presetsProvider ?? getConfiguredVoicePresets;

  router.get('/voice-presets', requireAuthMiddleware, (_req, res) => {
    sendData(res, 200, getPresets());
  });

  router.get(
    '/voice-presets/:presetId/preview',
    requireAuthMiddleware,
    validateParams(voicePresetParamsSchema),
    (req, res, next) => {
      const { presetId } = req.params as { presetId: string };
      const preset = getPresets().find((item) => item.id === presetId);

      if (!preset) {
        next(new AppError(404, 'RESOURCE_NOT_FOUND', 'Voice preset not found.'));
        return;
      }

      if (!preset.previewAvailable) {
        next(
          new AppError(
            404,
            'RESOURCE_NOT_FOUND',
            'Voice preview sample is not configured yet. Audition Deepgram voices first.',
          ),
        );
        return;
      }

      sendData(res, 200, {
        presetId: preset.id,
        label: preset.label,
        previewAvailable: true,
        audioUrl: null,
        message: 'Verified voice configured; preview sample synthesis will be wired in Feature 11.',
      });
    },
  );

  return router;
}

export const voicesRouter: ExpressRouter = createVoicesRouter();
