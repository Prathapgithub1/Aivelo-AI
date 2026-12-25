import { DEFAULT_DEEPGRAM_INDIAN_VOICES } from '@aivelo/shared';
import { createLogger, type Logger } from '@aivelo/logger';

export { DEFAULT_DEEPGRAM_INDIAN_VOICES };

export interface DeepgramTtsRequest {
  text: string;
  voiceId: string;
}

export interface DeepgramTtsResult {
  audioBuffer: Buffer;
  contentType: string;
  durationSeconds: number;
}

export interface DeepgramWordTiming {
  word: string;
  startSeconds: number;
  endSeconds: number;
}

export interface DeepgramProvider {
  synthesizeSpeech(input: DeepgramTtsRequest): Promise<DeepgramTtsResult>;
  transcribeWithWordTimings(
    audioBuffer: Buffer,
    options?: { language?: 'en' | 'hi' | 'te' },
  ): Promise<DeepgramWordTiming[]>;
}

export class DeepgramProviderError extends Error {
  public readonly code: 'PROVIDER_UNAVAILABLE' | 'RATE_LIMITED' | 'VALIDATION_ERROR';
  public readonly retryable: boolean;

  constructor(
    code: 'PROVIDER_UNAVAILABLE' | 'RATE_LIMITED' | 'VALIDATION_ERROR',
    message: string,
    retryable: boolean,
  ) {
    super(message);
    this.name = 'DeepgramProviderError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface HttpDeepgramProviderOptions {
  apiKey?: string;
  baseUrl?: string;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  fetchImpl?: typeof fetch;
  logger?: Logger;
}

const DEFAULT_BASE_URL = 'https://api.deepgram.com';
const DEFAULT_TIMEOUT_MS = 20_000;
const DEFAULT_MAX_RETRIES = 1;
const DEFAULT_RETRY_DELAY_MS = 500;
const MAX_TTS_CHARS = 2_000;

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class HttpDeepgramProvider implements DeepgramProvider {
  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly retryDelayMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: Logger;

  constructor(options: HttpDeepgramProviderOptions = {}) {
    this.apiKey = options.apiKey?.trim() ?? '';
    this.baseUrl = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, '');
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    this.maxRetries = options.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.retryDelayMs = options.retryDelayMs ?? DEFAULT_RETRY_DELAY_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.logger = options.logger ?? createLogger({ service: '@aivelo/api:deepgram' });
  }

  async synthesizeSpeech(input: DeepgramTtsRequest): Promise<DeepgramTtsResult> {
    if (!this.apiKey) {
      throw new DeepgramProviderError(
        'PROVIDER_UNAVAILABLE',
        'Deepgram voice synthesis is not configured on this server.',
        false,
      );
    }

    const text = input.text.trim();
    if (!text) {
      throw new DeepgramProviderError('VALIDATION_ERROR', 'Speech text cannot be empty.', false);
    }
    if (text.length > MAX_TTS_CHARS) {
      throw new DeepgramProviderError(
        'VALIDATION_ERROR',
        `Speech text exceeds ${MAX_TTS_CHARS} character limit.`,
        false,
      );
    }

    const voiceId = input.voiceId.trim();
    if (!voiceId) {
      throw new DeepgramProviderError('VALIDATION_ERROR', 'Voice model ID is required.', false);
    }

    // Flux TTS voices (flux-*) use /v2/speak; Aura voices (aura-*) use /v1/speak.
    const speakPath = voiceId.startsWith('flux-') ? '/v2/speak' : '/v1/speak';
    const url = `${this.baseUrl}${speakPath}?model=${encodeURIComponent(voiceId)}&encoding=mp3`;
    const body = JSON.stringify({ text });

    let lastError: DeepgramProviderError | null = null;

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
          const sanitizedDetail = rawErrText.replace(/\s+/g, ' ').trim().slice(0, 200);

          if (response.status === 429) {
            this.logger.warn(
              { status: response.status, voiceId, attempt, detail: sanitizedDetail || undefined },
              'Deepgram TTS rate limited.',
            );
            lastError = new DeepgramProviderError(
              'RATE_LIMITED',
              'Voice preview is temporarily rate limited. Please try again shortly.',
              true,
            );
          } else if (isRetryableStatus(response.status)) {
            this.logger.warn(
              { status: response.status, voiceId, attempt, detail: sanitizedDetail || undefined },
              'Deepgram TTS transient error.',
            );
            lastError = new DeepgramProviderError(
              'PROVIDER_UNAVAILABLE',
              'Voice synthesis is temporarily unavailable. Please try again.',
              true,
            );
          } else {
            this.logger.error(
              { status: response.status, voiceId, detail: sanitizedDetail || undefined },
              'Deepgram TTS non-retryable error.',
            );
            throw new DeepgramProviderError(
              'PROVIDER_UNAVAILABLE',
              'Voice synthesis could not be completed by Deepgram.',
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
          this.logger.error(
            { voiceId, contentType: rawContentType },
            'Deepgram TTS returned non-audio content type.',
          );
          throw new DeepgramProviderError(
            'PROVIDER_UNAVAILABLE',
            'Voice synthesis returned an unexpected non-audio response.',
            false,
          );
        }

        const arrayBuf = await response.arrayBuffer();
        const audioBuffer = Buffer.from(arrayBuf);
        if (audioBuffer.byteLength === 0) {
          throw new DeepgramProviderError(
            'PROVIDER_UNAVAILABLE',
            'Voice synthesis returned empty audio.',
            true,
          );
        }

        const contentType = rawContentType;
        // Rough estimate only for preview metadata; authoritative duration comes from STT/ffprobe in Feature 11.
        const estimatedWords = text.split(/\s+/).filter(Boolean).length;
        const durationSeconds = Math.max(1, Number((estimatedWords / 2.6).toFixed(1)));

        return {
          audioBuffer,
          contentType,
          durationSeconds,
        };
      } catch (error) {
        if (error instanceof DeepgramProviderError) {
          if (!error.retryable || attempt >= this.maxRetries) {
            throw error;
          }
          lastError = error;
        } else {
          const isAbort = error instanceof Error && error.name === 'AbortError';
          lastError = new DeepgramProviderError(
            'PROVIDER_UNAVAILABLE',
            isAbort
              ? 'Voice preview request timed out. Please try again.'
              : 'Could not reach the Deepgram voice service.',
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

    throw (
      lastError ??
      new DeepgramProviderError('PROVIDER_UNAVAILABLE', 'Voice synthesis failed.', true)
    );
  }

  async transcribeWithWordTimings(
    audioBuffer: Buffer,
    options?: { language?: 'en' | 'hi' | 'te' },
  ): Promise<DeepgramWordTiming[]> {
    if (!this.apiKey) {
      throw new DeepgramProviderError(
        'PROVIDER_UNAVAILABLE',
        'Deepgram speech-to-text is not configured on this server.',
        false,
      );
    }

    if (!audioBuffer || audioBuffer.byteLength === 0) {
      throw new DeepgramProviderError(
        'VALIDATION_ERROR',
        'Audio buffer cannot be empty for transcription.',
        false,
      );
    }

    const langParam = options?.language ? `&language=${encodeURIComponent(options.language)}` : '';
    const url = `${this.baseUrl}/v1/listen?model=nova-3&smart_format=true&punctuate=true${langParam}`;

    let lastError: DeepgramProviderError | null = null;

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
          const sanitizedDetail = rawErrText.replace(/\s+/g, ' ').trim().slice(0, 200);

          if (response.status === 429) {
            this.logger.warn(
              { status: response.status, attempt, detail: sanitizedDetail || undefined },
              'Deepgram STT rate limited.',
            );
            lastError = new DeepgramProviderError(
              'RATE_LIMITED',
              'Speech timing analysis is temporarily rate limited.',
              true,
            );
          } else if (isRetryableStatus(response.status)) {
            this.logger.warn(
              { status: response.status, attempt, detail: sanitizedDetail || undefined },
              'Deepgram STT transient error.',
            );
            lastError = new DeepgramProviderError(
              'PROVIDER_UNAVAILABLE',
              'Speech timing analysis is temporarily unavailable.',
              true,
            );
          } else {
            this.logger.error(
              { status: response.status, detail: sanitizedDetail || undefined },
              'Deepgram STT non-retryable error.',
            );
            throw new DeepgramProviderError(
              'PROVIDER_UNAVAILABLE',
              'Speech timing analysis could not be completed by Deepgram.',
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
          results?: {
            channels?: Array<{
              alternatives?: Array<{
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

        const rawWords = payload.results?.channels?.[0]?.alternatives?.[0]?.words ?? [];
        const timings: DeepgramWordTiming[] = [];

        for (const item of rawWords) {
          const text = (item.punctuated_word || item.word || '').trim();
          const startSeconds = Number(item.start ?? 0);
          const endSeconds = Number(item.end ?? startSeconds);
          if (!text || !Number.isFinite(startSeconds) || !Number.isFinite(endSeconds)) {
            continue;
          }
          timings.push({
            word: text,
            startSeconds: Math.max(0, startSeconds),
            endSeconds: Math.max(startSeconds, endSeconds),
          });
        }

        if (timings.length === 0) {
          throw new DeepgramProviderError(
            'PROVIDER_UNAVAILABLE',
            'Deepgram STT returned no word-level timings.',
            false,
          );
        }

        return timings;
      } catch (error) {
        if (error instanceof DeepgramProviderError) {
          if (!error.retryable || attempt >= this.maxRetries) {
            throw error;
          }
          lastError = error;
        } else {
          const isAbort = error instanceof Error && error.name === 'AbortError';
          lastError = new DeepgramProviderError(
            'PROVIDER_UNAVAILABLE',
            isAbort
              ? 'Speech timing request timed out.'
              : 'Could not reach the Deepgram speech-to-text service.',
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

    throw (
      lastError ??
      new DeepgramProviderError('PROVIDER_UNAVAILABLE', 'Speech timing analysis failed.', true)
    );
  }
}
