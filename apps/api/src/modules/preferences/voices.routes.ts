import { ObjectId, type Db } from 'mongodb';
import {
  CURATED_VOICE_PRESETS,
  type UserPreferencesDto,
  type VoicePresetDto,
  type VoicePresetId,
  voicePresetParamsSchema,
} from '@aivelo/shared';
import { Router, type Router as ExpressRouter } from 'express';
import { apiEnv } from '../../config/env.js';
import { AppError } from '../../middleware/error-handler.js';
import { createRequireAuth, type RequireAuthOptions } from '../../middleware/require-auth.js';
import { validateParams } from '../../middleware/validate.js';
import { sendData } from '../../utils/api-response.js';
import {
  DEFAULT_DEEPGRAM_INDIAN_VOICES,
  DeepgramProviderError,
  HttpDeepgramProvider,
  type DeepgramProvider,
} from '../providers/deepgram/index.js';

export interface UserPreferencesRepository {
  updatePreferences(params: {
    userId: string;
    defaultVoicePresetId?: string | null;
    timezone: string;
  }): Promise<UserPreferencesDto | null>;
}

function parseObjectId(raw: string): ObjectId | null {
  if (!ObjectId.isValid(raw)) {
    return null;
  }
  const parsed = new ObjectId(raw);
  return parsed.toHexString() === raw.toLowerCase() ? parsed : null;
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
    const parsedId = parseObjectId(params.userId);
    if (parsedId) {
      idCandidates.unshift({ _id: parsedId });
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

const PREVIEW_SAMPLE_SCRIPTS: Record<VoicePresetId, string> = {
  voice_indian_english_male:
    "Hi! I'm your Aivelo narrator. Let's turn complex ideas into clear, engaging sixty-second educational videos.",
  voice_indian_english_female:
    "Hi! I'm your Aivelo narrator. Together, let's bring every idea to life with clear storytelling and warm narration.",
  voice_hindi_male:
    'नमस्ते! मैं आपका आइवेलो नैरेटर हूँ। आइए हर जटिल विषय को सरल और रोचक शैक्षिक वीडियो में बदलते हैं।',
  voice_hindi_female:
    'नमस्ते! मैं आपकी आइवेलो नैरेटर हूँ। चलिए हर विचार को स्पष्ट कहानी और शानदार आवाज़ के साथ समझते हैं।',
  voice_telugu_male:
    'నమస్కారం! నేను మీ ఐవెలో నెరేటర్. ప్రతి క్లిష్టమైన విషయాన్ని సులభంగా అర్థమయ్యే విద్యా వీడియోగా మారుద్దాం.',
  voice_telugu_female:
    'నమస్కారం! నేను మీ ఐవెలో నెరేటర్. ప్రతి ఆలోచనను స్పష్టమైన కథనంతో అందంగా వివరించేందుకు నేను సిద్ధంగా ఉన్నాను.',
};

const PREVIEW_CACHE_TTL_MS = 60 * 60 * 1000;

interface CachedPreview {
  voiceId: string;
  audioBuffer: Buffer;
  contentType: string;
  cachedAt: number;
}

export function resolveDeepgramVoiceId(presetId: VoicePresetId): string {
  switch (presetId) {
    case 'voice_indian_english_male':
      return (
        apiEnv.DEEPGRAM_VOICE_ID_INDIAN_MALE?.trim() ||
        DEFAULT_DEEPGRAM_INDIAN_VOICES.voice_indian_english_male
      );
    case 'voice_indian_english_female':
      return (
        apiEnv.DEEPGRAM_VOICE_ID_INDIAN_FEMALE?.trim() ||
        DEFAULT_DEEPGRAM_INDIAN_VOICES.voice_indian_english_female
      );
    case 'voice_hindi_male':
      return (
        apiEnv.DEEPGRAM_VOICE_ID_HINDI_MALE?.trim() ||
        DEFAULT_DEEPGRAM_INDIAN_VOICES.voice_hindi_male
      );
    case 'voice_hindi_female':
      return (
        apiEnv.DEEPGRAM_VOICE_ID_HINDI_FEMALE?.trim() ||
        DEFAULT_DEEPGRAM_INDIAN_VOICES.voice_hindi_female
      );
    case 'voice_telugu_male':
      return (
        apiEnv.DEEPGRAM_VOICE_ID_TELUGU_MALE?.trim() ||
        DEFAULT_DEEPGRAM_INDIAN_VOICES.voice_telugu_male
      );
    case 'voice_telugu_female':
      return (
        apiEnv.DEEPGRAM_VOICE_ID_TELUGU_FEMALE?.trim() ||
        DEFAULT_DEEPGRAM_INDIAN_VOICES.voice_telugu_female
      );
  }
}

export function getConfiguredVoicePresets(): VoicePresetDto[] {
  const hasApiKey = Boolean(apiEnv.DEEPGRAM_API_KEY?.trim());
  return CURATED_VOICE_PRESETS.map((preset) => ({
    id: preset.id,
    label: preset.label,
    language: preset.language,
    accent: preset.accent,
    gender: preset.gender,
    // Available whenever Deepgram credentials are configured (uses verified Flux Indian English defaults).
    previewAvailable: hasApiKey,
  }));
}

interface SynthesizedPreview {
  audioBuffer: Buffer;
  contentType: string;
}

function parseSingleByteRange(
  rangeHeader: string,
  totalLength: number,
): { start: number; end: number } | 'unsatisfiable' | null {
  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader.trim());
  if (!match) {
    return null;
  }
  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) {
    return 'unsatisfiable';
  }
  if (!rawStart && rawEnd) {
    const suffixLength = Number(rawEnd);
    if (!Number.isInteger(suffixLength) || suffixLength <= 0) {
      return 'unsatisfiable';
    }
    return {
      start: Math.max(0, totalLength - suffixLength),
      end: totalLength - 1,
    };
  }
  const start = Number(rawStart);
  const end = rawEnd ? Number(rawEnd) : totalLength - 1;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    start >= totalLength ||
    end < start
  ) {
    return 'unsatisfiable';
  }
  return {
    start,
    end: Math.min(end, totalLength - 1),
  };
}

export interface CreateVoicesRouterOptions extends RequireAuthOptions {
  presetsProvider?: () => VoicePresetDto[];
  deepgramProvider?: DeepgramProvider;
  voiceIdResolver?: (presetId: VoicePresetId) => string;
}

export function createVoicesRouter(options: CreateVoicesRouterOptions = {}): ExpressRouter {
  const router: ExpressRouter = Router();
  const requireAuthMiddleware = createRequireAuth(options);
  const getPresets = options.presetsProvider ?? getConfiguredVoicePresets;
  const resolveVoiceId = options.voiceIdResolver ?? resolveDeepgramVoiceId;
  const previewCache = new Map<string, CachedPreview>();
  const inFlightPreviews = new Map<string, Promise<SynthesizedPreview>>();

  const getProvider = (): DeepgramProvider =>
    options.deepgramProvider ??
    new HttpDeepgramProvider({
      apiKey: apiEnv.DEEPGRAM_API_KEY,
    });

  router.get('/voice-presets', requireAuthMiddleware, (_req, res) => {
    sendData(res, 200, getPresets());
  });

  router.get(
    '/voice-presets/:presetId/preview',
    requireAuthMiddleware,
    validateParams(voicePresetParamsSchema),
    async (req, res, next) => {
      try {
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
              'Voice preview sample is not configured yet. Add DEEPGRAM_API_KEY in .env.',
            ),
          );
          return;
        }

        const voiceId = resolveVoiceId(preset.id);
        const cached = previewCache.get(preset.id);
        let audioBuffer: Buffer;
        let contentType: string;

        if (
          cached &&
          cached.voiceId === voiceId &&
          Date.now() - cached.cachedAt < PREVIEW_CACHE_TTL_MS
        ) {
          audioBuffer = cached.audioBuffer;
          contentType = cached.contentType;
        } else {
          const inFlightKey = `${preset.id}:${voiceId}`;
          let pending = inFlightPreviews.get(inFlightKey);
          if (!pending) {
            pending = (async (): Promise<SynthesizedPreview> => {
              const synthesized = await getProvider().synthesizeSpeech({
                text: PREVIEW_SAMPLE_SCRIPTS[preset.id],
                voiceId,
              });
              const mediaType = synthesized.contentType.split(';')[0]?.trim().toLowerCase() ?? '';
              if (!mediaType.startsWith('audio/')) {
                throw new DeepgramProviderError(
                  'PROVIDER_UNAVAILABLE',
                  'Voice synthesis returned an unexpected non-audio response.',
                  false,
                );
              }
              previewCache.set(preset.id, {
                voiceId,
                audioBuffer: synthesized.audioBuffer,
                contentType: synthesized.contentType,
                cachedAt: Date.now(),
              });
              return {
                audioBuffer: synthesized.audioBuffer,
                contentType: synthesized.contentType,
              };
            })().finally(() => {
              inFlightPreviews.delete(inFlightKey);
            });
            inFlightPreviews.set(inFlightKey, pending);
          }

          const resolved = await pending;
          audioBuffer = resolved.audioBuffer;
          contentType = resolved.contentType;
        }

        // Allow cross-origin <audio> playback from the frontend dev/prod origin (overrides helmet same-origin).
        res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'private, max-age=3600');
        res.setHeader('Accept-Ranges', 'bytes');

        const rangeHeader = req.headers.range;
        if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
          const parsedRange = parseSingleByteRange(rangeHeader, audioBuffer.byteLength);
          if (parsedRange === 'unsatisfiable') {
            res.setHeader('Content-Range', `bytes */${audioBuffer.byteLength}`);
            res.status(416).end();
            return;
          }
          if (parsedRange) {
            const slice = audioBuffer.subarray(parsedRange.start, parsedRange.end + 1);
            res.setHeader(
              'Content-Range',
              `bytes ${parsedRange.start}-${parsedRange.end}/${audioBuffer.byteLength}`,
            );
            res.setHeader('Content-Length', String(slice.byteLength));
            res.status(206).send(slice);
            return;
          }
        }

        res.setHeader('Content-Length', String(audioBuffer.byteLength));
        res.status(200).send(audioBuffer);
      } catch (error) {
        if (error instanceof DeepgramProviderError) {
          const status = error.code === 'RATE_LIMITED' ? 429 : error.code === 'VALIDATION_ERROR' ? 400 : 503;
          next(new AppError(status, error.code, error.message));
          return;
        }
        next(error);
      }
    },
  );

  return router;
}

export const voicesRouter: ExpressRouter = createVoicesRouter();
