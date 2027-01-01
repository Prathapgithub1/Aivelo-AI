import type { Logger } from '@aivelo/logger';
import type { PreparedSceneDto, PreparedSceneManifestDto } from '@aivelo/shared';

export interface SceneIllustrationRequest {
  topicTitle: string;
  sceneTitle: string;
  visualDescription: string;
  visualPattern: string;
}

export interface SceneIllustrationProvider {
  generateIllustration(input: SceneIllustrationRequest): Promise<string | null>;
}

const DEFAULT_IMAGE_MODELS = ['gemini-2.5-flash-image', 'gemini-2.0-flash-exp-image-generation'] as const;

export class GeminiIllustrationProvider implements SceneIllustrationProvider {
  private readonly models: readonly string[];
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly apiKey: string,
    options?: {
      model?: string;
      timeoutMs?: number;
      fetchImpl?: typeof fetch;
    },
  ) {
    this.models = options?.model?.trim()
      ? [options.model.trim().replace(/^models\//, '')]
      : DEFAULT_IMAGE_MODELS;
    this.timeoutMs = options?.timeoutMs ?? 20_000;
    this.fetchImpl = options?.fetchImpl ?? fetch;
  }

  async generateIllustration(input: SceneIllustrationRequest): Promise<string | null> {
    if (!this.apiKey.trim()) return null;

    const prompt = [
      `Create a vibrant, rich 2D editorial educational illustration in 9:16 vertical composition for a short video.`,
      `Topic: "${input.topicTitle}".`,
      `Scene: "${input.sceneTitle}".`,
      `Visual concept: ${input.visualDescription}.`,
      `Style: painterly/editorial vector-inspired educational artwork, soft depth-of-field background, clear focal subject, warm natural lighting.`,
      `CRITICAL: Do NOT include any text, letters, words, numbers, watermarks, or labels anywhere in the image.`,
    ].join(' ');

    for (const model of this.models) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(this.apiKey)}`;
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: controller.signal,
          body: JSON.stringify({
            contents: [{ role: 'user', parts: [{ text: prompt }] }],
            generationConfig: {
              responseModalities: ['IMAGE'],
            },
          }),
        });

        if (!res.ok) {
          continue;
        }

        const payload = (await res.json()) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{
                inlineData?: { mimeType?: string; data?: string };
                inline_data?: { mime_type?: string; data?: string };
              }>;
            };
          }>;
        };

        const parts = payload.candidates?.[0]?.content?.parts ?? [];
        for (const part of parts) {
          const inline = part.inlineData ?? part.inline_data;
          const b64 = inline?.data?.trim();
          if (b64) {
            const mimeType =
              (part.inlineData?.mimeType || part.inline_data?.mime_type || 'image/png').trim();
            return `data:${mimeType};base64,${b64}`;
          }
        }
      } catch {
        // Try next model or fall back gracefully
      } finally {
        clearTimeout(timer);
      }
    }

    return null;
  }
}

/**
 * Generates clean text-free Gemini illustrations for scenes (bounded concurrency)
 * without failing the render job if image generation is unavailable.
 */
export async function enrichManifestWithIllustrations(
  manifest: PreparedSceneManifestDto,
  provider: SceneIllustrationProvider | null,
  logger?: Logger,
  maxConcurrent = 2,
): Promise<PreparedSceneManifestDto> {
  if (!provider || manifest.scenes.length === 0) {
    return manifest;
  }

  const enrichedScenes: PreparedSceneDto[] = [...manifest.scenes];
  let cursor = 0;

  const runWorker = async () => {
    while (cursor < enrichedScenes.length) {
      const idx = cursor;
      cursor += 1;
      const scene = enrichedScenes[idx]!;
      if (scene.illustrationDataUri) continue;

      try {
        const dataUri = await provider.generateIllustration({
          topicTitle: manifest.title,
          sceneTitle: scene.title,
          visualDescription: scene.visualDescription,
          visualPattern: scene.visualPattern,
        });
        if (dataUri) {
          enrichedScenes[idx] = { ...scene, illustrationDataUri: dataUri };
        }
      } catch (err) {
        logger?.warn({ err, sceneNumber: scene.sceneNumber }, 'Scene illustration skipped.');
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(maxConcurrent, enrichedScenes.length) }, () => runWorker()),
  );

  return {
    ...manifest,
    scenes: enrichedScenes,
  };
}
