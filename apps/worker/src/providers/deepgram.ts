import { createLogger, type Logger } from '@aivelo/logger';
import { DEFAULT_DEEPGRAM_INDIAN_VOICES, type VoicePresetId } from '@aivelo/shared';

export interface WorkerDeepgramTtsResult {
  audioBuffer: Buffer;
  contentType: string;
  voiceModelId: string;
}

export interface WorkerDeepgramWordTiming {
  word: string;
  startSeconds: number;
  endSeconds: number;
}

export interface WorkerDeepgramSttResult {
  words: WorkerDeepgramWordTiming[];
  durationSeconds: number;
  transcript: string;
}

export class WorkerDeepgramError extends Error {
  public readonly code: 'PROVIDER_UNAVAILABLE' | 'RATE_LIMITED' | 'VALIDATION_ERROR';
  public readonly retryable: boolean;

  constructor(
    code: 'PROVIDER_UNAVAILABLE' | 'RATE_LIMITED' | 'VALIDATION_ERROR',
    message: string,
    retryable: boolean,
  ) {
    super(message);
    this.name = 'WorkerDeepgramError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface WorkerDeepgramClientOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  logger?: Logger;
  env?: NodeJS.ProcessEnv;
}

const DEFAULT_BASE_URL = 'https://api.deepgram.com';
const DEFAULT_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_RETRIES = 2;
const DEFAULT_RETRY_DELAY_MS = 600;
const MAX_TTS_CHARS = 2_000;

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function resolveDeepgramVoiceModelId(
  voicePresetId: VoicePresetId,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const envMap: Record<VoicePresetId, string | undefined> = {
    voice_indian_english_male: env.DEEPGRAM_VOICE_ID_INDIAN_ENGLISH_MALE,
    voice_indian_english_female: env.DEEPGRAM_VOICE_ID_INDIAN_ENGLISH_FEMALE,
    voice_hindi_male: env.DEEPGRAM_VOICE_ID_HINDI_MALE,
    voice_hindi_female: env.DEEPGRAM_VOICE_ID_HINDI_FEMALE,
    voice_telugu_male: env.DEEPGRAM_VOICE_ID_TELUGU_MALE,
    voice_telugu_female: env.DEEPGRAM_VOICE_ID_TELUGU_FEMALE,
  };
  return envMap[voicePresetId]?.trim() || DEFAULT_DEEPGRAM_INDIAN_VOICES[voicePresetId];
}

export class WorkerDeepgramClient {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Logger;
  private readonly env: NodeJS.ProcessEnv;

  constructor(options: WorkerDeepgramClientOptions = {}) {
    this.env = options.env ?? process.env;
    this.apiKey =
      options.apiKey?.trim() ||
      this.env.DEEPGRAM_API_KEY?.trim() ||
      this.env.Deepgram_API_KEY?.trim() ||
      '';
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.logger = options.logger ?? createLogger({ service: '@aivelo/worker:deepgram' });
  }

  async synthesizeSpeech(input: {
    text: string;
    voicePresetId: VoicePresetId;
  }): Promise<WorkerDeepgramTtsResult> {
    if (!this.apiKey) {
      throw new WorkerDeepgramError(
        'PROVIDER_UNAVAILABLE',
        'Deepgram API key is not configured for worker narration synthesis.',
        false,
      );
    }

    const text = input.text.trim();
    if (!text) {
      throw new WorkerDeepgramError('VALIDATION_ERROR', 'Narration text cannot be empty.', false);
    }
    if (text.length > MAX_TTS_CHARS) {
      throw new WorkerDeepgramError(
        'VALIDATION_ERROR',
        `Narration chunk exceeds ${MAX_TTS_CHARS} character limit.`,
        false,
      );
    }

    const voiceModelId = resolveDeepgramVoiceModelId(input.voicePresetId, this.env);
    const speakPath = voiceModelId.startsWith('flux-') ? '/v2/speak' : '/v1/speak';
    const url = `${this.baseUrl}${speakPath}?model=${encodeURIComponent(voiceModelId)}&encoding=mp3`;
    const body = JSON.stringify({ text });

    let lastError: WorkerDeepgramError | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            Authorization: `Token ${this.apiKey}`,
            'Content-Type': 'application/json',
          },
          body,
          signal: controller.signal,
        });

        if (!response.ok) {
          const rawErrText = await response.text().catch(() => '');
          const detail = rawErrText.replace(/\s+/g, ' ').trim().slice(0, 200);
          if (response.status === 429) {
            lastError = new WorkerDeepgramError(
              'RATE_LIMITED',
              'Deepgram TTS is temporarily rate limited.',
              true,
            );
          } else if (isRetryableStatus(response.status)) {
            lastError = new WorkerDeepgramError(
              'PROVIDER_UNAVAILABLE',
              'Deepgram TTS encountered a transient error.',
              true,
            );
          } else {
            this.logger.error(
              { status: response.status, voiceModelId, detail: detail || undefined },
              'Deepgram TTS non-retryable error.',
            );
            throw new WorkerDeepgramError(
              'PROVIDER_UNAVAILABLE',
              'Deepgram TTS synthesis failed.',
              false,
            );
          }

          if (attempt < this.maxRetries) {
            await sleep(this.retryDelayMs * (attempt + 1));
            continue;
          }
          throw lastError;
        }

        const rawContentType = (response.headers.get('content-type') || 'audio/mpeg').trim();
        const mediaType = rawContentType.split(';')[0]?.trim().toLowerCase() ?? '';
        if (!mediaType.startsWith('audio/')) {
          throw new WorkerDeepgramError(
            'PROVIDER_UNAVAILABLE',
            'Deepgram TTS returned an unexpected non-audio response.',
            false,
          );
        }

        const audioBuffer = Buffer.from(await response.arrayBuffer());
        if (audioBuffer.byteLength === 0) {
          throw new WorkerDeepgramError(
            'PROVIDER_UNAVAILABLE',
            'Deepgram TTS returned empty audio.',
            true,
          );
        }

        return { audioBuffer, contentType: rawContentType, voiceModelId };
      } catch (error) {
        if (error instanceof WorkerDeepgramError) {
          if (!error.retryable || attempt >= this.maxRetries) {
            throw error;
          }
          lastError = error;
        } else {
          const isAbort = error instanceof Error && error.name === 'AbortError';
          lastError = new WorkerDeepgramError(
            'PROVIDER_UNAVAILABLE',
            isAbort ? 'Deepgram TTS request timed out.' : 'Could not reach Deepgram TTS.',
            true,
          );
          if (attempt >= this.maxRetries) {
            throw lastError;
          }
        }
        await sleep(this.retryDelayMs * (attempt + 1));
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError ?? new WorkerDeepgramError('PROVIDER_UNAVAILABLE', 'Deepgram TTS failed.', true);
  }

  async transcribeWithWordTimings(
    audioBuffer: Buffer,
    options?: { language?: 'en' | 'hi' | 'te' },
  ): Promise<WorkerDeepgramSttResult> {
    if (!this.apiKey) {
      throw new WorkerDeepgramError(
        'PROVIDER_UNAVAILABLE',
        'Deepgram API key is not configured for worker speech-to-text.',
        false,
      );
    }

    if (!audioBuffer || audioBuffer.byteLength === 0) {
      throw new WorkerDeepgramError('VALIDATION_ERROR', 'Audio buffer cannot be empty.', false);
    }

    const langParam = options?.language ? `&language=${encodeURIComponent(options.language)}` : '';
    const url = `${this.baseUrl}/v1/listen?model=nova-3&smart_format=true&punctuate=true${langParam}`;

    let lastError: WorkerDeepgramError | null = null;

    for (let attempt = 0; attempt <= this.maxRetries; attempt += 1) {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), this.timeoutMs);

      try {
        const response = await this.fetchImpl(url, {
          method: 'POST',
          headers: {
            Authorization: `Token ${this.apiKey}`,
            'Content-Type': 'audio/mpeg',
          },
          body: new Uint8Array(audioBuffer),
          signal: controller.signal,
        });

        if (!response.ok) {
          const rawErrText = await response.text().catch(() => '');
          const detail = rawErrText.replace(/\s+/g, ' ').trim().slice(0, 200);
          if (response.status === 429) {
            lastError = new WorkerDeepgramError(
              'RATE_LIMITED',
              'Deepgram STT is temporarily rate limited.',
              true,
            );
          } else if (isRetryableStatus(response.status)) {
            lastError = new WorkerDeepgramError(
              'PROVIDER_UNAVAILABLE',
              'Deepgram STT encountered a transient error.',
              true,
            );
          } else {
            this.logger.error(
              { status: response.status, detail: detail || undefined },
              'Deepgram STT non-retryable error.',
            );
            throw new WorkerDeepgramError(
              'PROVIDER_UNAVAILABLE',
              'Deepgram STT transcription failed.',
              false,
            );
          }

          if (attempt < this.maxRetries) {
            await sleep(this.retryDelayMs * (attempt + 1));
            continue;
          }
          throw lastError;
        }

        const payload = (await response.json()) as {
          metadata?: { duration?: number };
          results?: {
            channels?: Array<{
              alternatives?: Array<{
                transcript?: string;
                words?: Array<{
                  word?: string;
                  punctuated_word?: string;
                  start?: number;
                  end?: number;
                }>;
              }>;
            }>;
          };
        };

        const alt = payload.results?.channels?.[0]?.alternatives?.[0];
        const rawWords = alt?.words ?? [];
        const words: WorkerDeepgramWordTiming[] = [];

        for (const item of rawWords) {
          const word = (item.punctuated_word || item.word || '').trim();
          const startSeconds = Number(item.start ?? 0);
          const endSeconds = Number(item.end ?? startSeconds);
          if (!word || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) {
            continue;
          }
          words.push({
            word,
            startSeconds: Math.max(0, startSeconds),
            endSeconds: Math.max(startSeconds, endSeconds),
          });
        }

        if (words.length === 0) {
          throw new WorkerDeepgramError(
            'PROVIDER_UNAVAILABLE',
            'Deepgram STT returned no word-level timings.',
            false,
          );
        }

        const lastEnd = words[words.length - 1]?.endSeconds ?? 0;
        const metadataDuration = Number(payload.metadata?.duration ?? 0);
        const durationSeconds =
          Number.isFinite(metadataDuration) && metadataDuration > 0
            ? metadataDuration
            : Math.max(0.1, lastEnd);

        return {
          words,
          durationSeconds,
          transcript: (alt?.transcript ?? words.map((w) => w.word).join(' ')).trim(),
        };
      } catch (error) {
        if (error instanceof WorkerDeepgramError) {
          if (!error.retryable || attempt >= this.maxRetries) {
            throw error;
          }
          lastError = error;
        } else {
          const isAbort = error instanceof Error && error.name === 'AbortError';
          lastError = new WorkerDeepgramError(
            'PROVIDER_UNAVAILABLE',
            isAbort ? 'Deepgram STT request timed out.' : 'Could not reach Deepgram STT.',
            true,
          );
          if (attempt >= this.maxRetries) {
            throw lastError;
          }
        }
        await sleep(this.retryDelayMs * (attempt + 1));
      } finally {
        clearTimeout(timeout);
      }
    }

    throw lastError ?? new WorkerDeepgramError('PROVIDER_UNAVAILABLE', 'Deepgram STT failed.', true);
  }
}
