import { describe, expect, it, vi } from 'vitest';
import { GenerationStage, VisualPattern } from '@aivelo/shared';
import { VideoGenerationProcessor } from '../processors/interfaces.js';
import { WorkerDeepgramClient } from '../providers/deepgram.js';
import { buildCaptionCues } from './captions.js';
import { buildPreparedSceneManifest } from './prepare-scenes.js';
import { normalizeForTts } from './pronunciation.js';
import { reconcileTranscriptToScript } from './reconcile-transcript.js';
import { buildTimelineManifest } from './timeline.js';

describe('Feature 11 — Deepgram TTS, STT Timing, Captions & Timeline', () => {
  it('normalizes acronyms and symbols for TTS without mutating original script', () => {
    const original = 'In DSA, API latency is O(log n) & 95% faster → instant results.';
    const normalized = normalizeForTts(original);
    expect(normalized).toContain('D S A');
    expect(normalized).toContain('A P I');
    expect(normalized).toContain('order of log n');
    expect(normalized).toContain('and 95 percent');
    expect(normalized).toContain('to instant results');
    expect(original).toContain('DSA');
  });

  it('builds a validated PreparedSceneManifest from approved scenes', () => {
    const manifest = buildPreparedSceneManifest({
      storyboardVersionId: 'sbv_1',
      storyboardVersion: 1,
      title: 'Binary Search',
      language: 'en',
      voicePresetId: 'voice_indian_english_male',
      scenes: [
        {
          sceneId: 'sc_1',
          order: 1,
          heading: 'Hook',
          narration: 'In DSA, Binary Search cuts work in half.',
          estimatedDurationSeconds: 10,
          visual: {
            pattern: VisualPattern.TITLE_HOOK,
            description: 'Title card with array',
            parameters: {},
          },
          animationCues: ['Reveal title', 'Highlight midpoint'],
        },
      ],
    });

    expect(manifest.scenes).toHaveLength(1);
    expect(manifest.scenes[0]?.narrationText).toBe('In DSA, Binary Search cuts work in half.');
    expect(manifest.scenes[0]?.pronunciationText).toContain('D S A');
    expect(manifest.totalWords).toBe(8);
  });

  it('reconciles STT split acronyms and flags material mismatches without changing script', () => {
    const script = 'Learn DSA with Hippocampus memory.';
    const { timedWords, mismatches } = reconcileTranscriptToScript(script, [
      { word: 'Learn', startSeconds: 0.1, endSeconds: 0.4 },
      { word: 'D', startSeconds: 0.45, endSeconds: 0.55 },
      { word: 'S', startSeconds: 0.56, endSeconds: 0.65 },
      { word: 'A', startSeconds: 0.66, endSeconds: 0.8 },
      { word: 'with', startSeconds: 0.85, endSeconds: 1.0 },
      { word: 'hippocampus', startSeconds: 1.05, endSeconds: 1.5 },
      { word: 'memories.', startSeconds: 1.55, endSeconds: 1.9 },
    ]);

    expect(timedWords[1]?.word).toBe('DSA');
    expect(timedWords[1]?.matched).toBe(true);
    expect(timedWords[1]?.startSeconds).toBe(0.45);
    expect(timedWords[1]?.endSeconds).toBe(0.8);
    expect(timedWords[3]?.word).toBe('Hippocampus');
    expect(timedWords[4]?.word).toBe('memory.');
    expect(mismatches).toEqual([
      {
        expected: 'memory.',
        recognized: 'memories.',
        startSeconds: 1.55,
        endSeconds: 1.9,
      },
    ]);
  });

  it('groups timed words into max 2-line non-overlapping caption cues and builds 60-90s timeline', () => {
    const manifest = buildPreparedSceneManifest({
      storyboardVersionId: 'sbv_1',
      storyboardVersion: 1,
      title: 'Binary Search',
      language: 'en',
      voicePresetId: 'voice_indian_english_female',
      scenes: [
        {
          sceneId: 'sc_1',
          order: 1,
          heading: 'Intro',
          narration: 'Binary search finds targets fast in sorted arrays every single time.',
          estimatedDurationSeconds: 35,
          visual: { pattern: VisualPattern.TITLE_HOOK, description: 'Intro', parameters: {} },
          animationCues: ['Fade in', 'Pulse pointer'],
        },
        {
          sceneId: 'sc_2',
          order: 2,
          heading: 'Summary',
          narration: 'Always check the middle element first and cut the remaining search space.',
          estimatedDurationSeconds: 35,
          visual: { pattern: VisualPattern.TAKEAWAY, description: 'Outro', parameters: {} },
          animationCues: ['Show takeaway'],
        },
      ],
    });

    const words = manifest.scenes.flatMap((s) => s.narrationText.split(/\s+/));
    const timedWords = words.map((word, i) => ({
      word,
      spokenWord: word,
      startSeconds: Number((i * 3).toFixed(2)),
      endSeconds: Number((i * 3 + 2.5).toFixed(2)),
      matched: true,
    }));

    const captions = buildCaptionCues(
      timedWords,
      manifest.scenes.map((s) => ({ sceneNumber: s.sceneNumber, wordCount: s.wordCount })),
    );

    expect(captions.length).toBeGreaterThan(1);
    for (const cue of captions) {
      expect(cue.lines.length).toBeLessThanOrEqual(2);
      for (const line of cue.lines) {
        expect(line.length).toBeLessThanOrEqual(34);
      }
    }

    const timeline = buildTimelineManifest({
      manifest,
      timedWords,
      captions,
      mismatches: [],
      measuredDurationSeconds: 72,
    });

    expect(timeline.durationSeconds).toBe(72);
    expect(timeline.withinTargetRange).toBe(true);
    expect(timeline.scenes).toHaveLength(2);
    expect(timeline.scenes[0]?.transition).toBe('fade');
    expect(timeline.scenes[1]?.endSeconds).toBe(72);
  });

  it('runs PREPARING_SCENES, CREATING_NARRATION, and TIMING_CAPTIONS via mocked Deepgram TTS/STT', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(Buffer.from('fake-mp3-audio'), {
          status: 200,
          headers: { 'content-type': 'audio/mpeg' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            metadata: { duration: 65 },
            results: {
              channels: [
                {
                  alternatives: [
                    {
                      transcript: 'Hello world',
                      words: [
                        { word: 'Hello', start: 0.1, end: 0.5 },
                        { word: 'world.', start: 0.6, end: 1.0 },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const deepgramClient = new WorkerDeepgramClient({
      apiKey: 'test-dg-key',
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryDelayMs: 1,
    });

    const emitted: Array<{ eventType: string; stage?: string; safeMetadata?: Record<string, unknown> }> = [];
    const processor = new VideoGenerationProcessor({
      deepgramClient,
      loadManifest: async () =>
        buildPreparedSceneManifest({
          storyboardVersionId: 'sbv_1',
          storyboardVersion: 1,
          title: 'Test',
          language: 'en',
          voicePresetId: 'voice_indian_english_male',
          scenes: [
            {
              sceneId: 'sc_1',
              order: 1,
              heading: 'Hook',
              narration: 'Hello world.',
              estimatedDurationSeconds: 65,
              visual: { pattern: VisualPattern.TITLE_HOOK, description: 'Hook', parameters: {} },
              animationCues: ['Fade in'],
            },
          ],
        }),
    });

    await processor.process({
      id: 'job_1',
      type: 'video_generation',
      operationId: 'job_1',
      projectId: 'prj_1',
      ownerId: 'usr_1',
      attempt: 1,
      payload: {
        storyboardVersionId: 'sbv_1',
        emitEvent: async (ev) => {
          emitted.push({ eventType: ev.eventType, stage: ev.stage, safeMetadata: ev.safeMetadata });
        },
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(emitted.some((e) => e.stage === GenerationStage.CREATING_NARRATION && e.eventType === 'STAGE_COMPLETED')).toBe(true);
    const timingDone = emitted.find(
      (e) => e.stage === GenerationStage.TIMING_CAPTIONS && e.eventType === 'STAGE_COMPLETED',
    );
    expect(timingDone?.safeMetadata?.durationSeconds).toBe(65);
    expect(timingDone?.safeMetadata?.captionCount).toBe(1);
    expect(emitted[emitted.length - 1]?.eventType).toBe('JOB_SUCCEEDED');
    expect(String(fetchMock.mock.calls[1]?.[0])).toContain('model=nova-3');
  });

  it('matches expanded O(log n) and percentage tokens without false mismatches and preserves non-English scripts', () => {
    const { timedWords, mismatches } = reconcileTranscriptToScript(
      'Binary search takes O(log n) and saves 95% time.',
      [
        { word: 'Binary', startSeconds: 0.1, endSeconds: 0.4 },
        { word: 'search', startSeconds: 0.45, endSeconds: 0.7 },
        { word: 'takes', startSeconds: 0.75, endSeconds: 0.95 },
        { word: 'order', startSeconds: 1.0, endSeconds: 1.2 },
        { word: 'of', startSeconds: 1.21, endSeconds: 1.3 },
        { word: 'log', startSeconds: 1.31, endSeconds: 1.5 },
        { word: 'n', startSeconds: 1.51, endSeconds: 1.65 },
        { word: 'and', startSeconds: 1.7, endSeconds: 1.85 },
        { word: 'saves', startSeconds: 1.9, endSeconds: 2.1 },
        { word: '95', startSeconds: 2.15, endSeconds: 2.4 },
        { word: 'percent', startSeconds: 2.45, endSeconds: 2.7 },
        { word: 'time.', startSeconds: 2.75, endSeconds: 3.0 },
      ],
    );

    expect(mismatches).toEqual([]);
    expect(timedWords.every((w) => w.matched)).toBe(true);

    const telugu = 'ఈ వీడియోలో 95% వేగం గురించి తెలుసుకుందాం.';
    expect(normalizeForTts(telugu, 'te')).toBe(telugu);
  });

  it('honors cancellation inside TIMING_CAPTIONS fallback TTS loop when retrying after narration', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(Buffer.from('mp3'), {
        status: 200,
        headers: { 'content-type': 'audio/mpeg' },
      }),
    );
    const deepgramClient = new WorkerDeepgramClient({
      apiKey: 'test-dg-key',
      fetchImpl: fetchMock as unknown as typeof fetch,
      retryDelayMs: 1,
    });
    const isCancelRequested = vi
      .fn()
      .mockResolvedValueOnce(false) // loop top: PREPARING_SCENES (skipped)
      .mockResolvedValueOnce(false) // loop top: CREATING_NARRATION (skipped)
      .mockResolvedValueOnce(false) // loop top: TIMING_CAPTIONS
      .mockResolvedValueOnce(false) // before scene 1 fallback TTS
      .mockResolvedValueOnce(true); // before scene 2 fallback TTS -> abort!

    const events: string[] = [];
    const processor = new VideoGenerationProcessor({
      deepgramClient,
      loadManifest: async () =>
        buildPreparedSceneManifest({
          storyboardVersionId: 'sbv_1',
          storyboardVersion: 1,
          title: 'Cancel Test',
          language: 'hi',
          voicePresetId: 'voice_hindi_male',
          scenes: [
            {
              sceneId: 's1',
              order: 1,
              heading: 'One',
              narration: 'First scene narration.',
              estimatedDurationSeconds: 10,
              visual: { pattern: VisualPattern.TITLE_HOOK, description: 'One', parameters: {} },
              animationCues: [],
            },
            {
              sceneId: 's2',
              order: 2,
              heading: 'Two',
              narration: 'Second scene narration.',
              estimatedDurationSeconds: 10,
              visual: { pattern: VisualPattern.TAKEAWAY, description: 'Two', parameters: {} },
              animationCues: [],
            },
          ],
        }),
    });

    await processor.process({
      id: 'job_retry',
      type: 'video_generation',
      operationId: 'job_retry',
      projectId: 'prj_1',
      ownerId: 'usr_1',
      attempt: 2,
      payload: {
        storyboardVersionId: 'sbv_1',
        completedStages: [GenerationStage.PREPARING_SCENES, GenerationStage.CREATING_NARRATION],
        isCancelRequested,
        emitEvent: async (ev) => {
          events.push(ev.eventType);
        },
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(events.at(-1)).toBe('JOB_CANCELLED');
  });

  it('never overflows 34 chars per line even when total cue length is under 68 chars, and prevents rapid-word overlaps', () => {
    const words = [
      'understanding',
      'algorithmic',
      'complexity',
      'means',
      'checking',
      'every',
      'operation',
    ];
    const timedWords = words.map((word, idx) => ({
      word,
      spokenWord: word,
      startSeconds: Number((idx * 0.04).toFixed(3)),
      endSeconds: Number((idx * 0.04 + 0.03).toFixed(3)),
      matched: true,
    }));

    const cues = buildCaptionCues(timedWords, [{ sceneNumber: 1, wordCount: words.length }]);
    expect(cues.length).toBeGreaterThan(1);
    for (let i = 0; i < cues.length; i += 1) {
      const cue = cues[i]!;
      expect(cue.lines.length).toBeLessThanOrEqual(2);
      for (const line of cue.lines) {
        expect(line.length).toBeLessThanOrEqual(34);
      }
      const next = cues[i + 1];
      if (next) {
        expect(cue.endSeconds).toBeLessThanOrEqual(next.startSeconds);
      }
    }
  });

  it('splits oversized single tokens (>34 chars) and resolves identical-timestamp overlaps', () => {
    const cues = buildCaptionCues(
      [
        {
          word: 'superlonghyphenatedcompoundidentifiername',
          spokenWord: 'superlonghyphenatedcompoundidentifiername',
          startSeconds: 1.0,
          endSeconds: 1.05,
          matched: true,
        },
        {
          word: 'next.',
          spokenWord: 'next.',
          startSeconds: 1.0,
          endSeconds: 1.2,
          matched: true,
        },
        {
          word: 'second',
          spokenWord: 'second',
          startSeconds: 1.0,
          endSeconds: 1.3,
          matched: true,
        },
      ],
      [
        { sceneNumber: 1, wordCount: 2 },
        { sceneNumber: 2, wordCount: 1 },
      ],
    );

    expect(cues.length).toBe(2);
    for (const cue of cues) {
      expect(cue.lines.length).toBeLessThanOrEqual(2);
      for (const line of cue.lines) {
        expect(line.length).toBeLessThanOrEqual(34);
      }
      expect(cue.endSeconds).toBeGreaterThan(cue.startSeconds);
    }
    expect(cues[0]!.endSeconds).toBeLessThanOrEqual(cues[1]!.startSeconds);
  });

  it('clamps caption cues that overshoot measuredDurationSeconds in buildTimelineManifest', () => {
    const manifest = buildPreparedSceneManifest({
      projectId: 'prj_clamp',
      storyboardVersionId: 'sbv_clamp',
      version: 1,
      title: 'Clamp Test',
      language: 'en',
      voicePresetId: 'voice_indian_english_male',
      scenes: [
        {
          sceneId: 's1',
          sceneNumber: 1,
          heading: 'Hook',
          narration: 'Hello world.',
          estimatedDurationSeconds: 65,
          visual: { pattern: VisualPattern.TITLE_HOOK, description: 'Hook', parameters: {} },
          animationCues: ['Fade in'],
        },
      ],
    });

    const timeline = buildTimelineManifest({
      manifest,
      timedWords: [
        { word: 'Hello', spokenWord: 'Hello', startSeconds: 65.0, endSeconds: 66.0, matched: true },
        { word: 'world.', spokenWord: 'world.', startSeconds: 66.1, endSeconds: 68.67, matched: true },
      ],
      captions: [
        {
          index: 1,
          lines: ['Hello world.'],
          text: 'Hello world.',
          startSeconds: 65.0,
          endSeconds: 68.67,
          sceneNumber: 1,
        },
      ],
      mismatches: [],
      measuredDurationSeconds: 66.87,
    });

    expect(timeline.durationSeconds).toBe(66.87);
    expect(timeline.captions[0]!.endSeconds).toBeLessThanOrEqual(66.87);
  });
});
