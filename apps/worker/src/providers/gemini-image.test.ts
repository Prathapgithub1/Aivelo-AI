import { describe, expect, it, vi } from 'vitest';
import { VisualPattern } from '@aivelo/shared';
import {
  GeminiIllustrationProvider,
  enrichManifestWithIllustrations,
} from './gemini-image.js';

describe('GeminiIllustrationProvider & enrichManifestWithIllustrations', () => {
  it('extracts base64 inlineData image from Gemini response', async () => {
    const fetchMock = vi.fn(async () => {
      return new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    inlineData: {
                      mimeType: 'image/png',
                      data: 'iVBORw0KGgoAAAANSUhEUg==',
                    },
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      );
    });

    const provider = new GeminiIllustrationProvider('test-key', {
      model: 'gemini-2.5-flash-image',
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await provider.generateIllustration({
      topicTitle: 'The Life Cycle of a Butterfly',
      sceneTitle: 'Opening Hook',
      visualDescription: 'Monarch butterfly over pink garden flowers',
      visualPattern: VisualPattern.TITLE_HOOK,
    });

    expect(result).toBe('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('returns null gracefully when Gemini image generation fails', async () => {
    const fetchMock = vi.fn(async () => new Response('quota exceeded', { status: 429 }));
    const provider = new GeminiIllustrationProvider('test-key', {
      fetchImpl: fetchMock as unknown as typeof fetch,
    });

    const result = await provider.generateIllustration({
      topicTitle: 'Topic',
      sceneTitle: 'Scene',
      visualDescription: 'Desc',
      visualPattern: VisualPattern.TITLE_HOOK,
    });

    expect(result).toBeNull();
  });

  it('enriches manifest scenes without failing on null illustrations', async () => {
    const manifest = {
      storyboardVersionId: 'sb_1',
      storyboardVersion: 1,
      title: 'Life Cycle of a Butterfly',
      language: 'en' as const,
      voicePresetId: 'voice_indian_english_male' as const,
      totalWords: 4,
      estimatedDurationSeconds: 60,
      scenes: [
        {
          sceneNumber: 1,
          title: 'The Life Cycle of a Butterfly',
          visualPattern: VisualPattern.TITLE_HOOK,
          narrationText: 'Watch how a caterpillar transforms.',
          pronunciationText: 'Watch how a caterpillar transforms.',
          visualDescription: 'Butterfly in a sunny garden',
          animationCues: ['Zoom in'],
          targetDurationSeconds: 10,
          wordCount: 4,
        },
      ],
    };

    const enriched = await enrichManifestWithIllustrations(manifest, {
      generateIllustration: async () => 'data:image/png;base64,AAAA',
    });

    expect(enriched.scenes[0]?.illustrationDataUri).toBe('data:image/png;base64,AAAA');
  });
});
