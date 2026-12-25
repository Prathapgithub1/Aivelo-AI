import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { GenerationStage, VisualPattern, type TimelineManifestDto } from '@aivelo/shared';
import { VideoGenerationProcessor } from '../processors/interfaces.js';
import { WorkerDeepgramClient } from '../providers/deepgram.js';
import { findMediaBinary, resolveCompositorPkgDirName } from './ffmpeg-tools.js';
import { buildPreparedSceneManifest } from './prepare-scenes.js';
import {
  resolveRenderConcurrency,
  resolveRenderDimensions,
  startTempAudioServer,
} from './render-video.js';
import { classifyRevisionAndReuse } from './revision-classifier.js';
import { countVisualChars, validateRenderedVideo, type MediaProbeResult } from './validate-output.js';

const BASE_TIMELINE: TimelineManifestDto = {
  durationSeconds: 70,
  withinTargetRange: true,
  wordCount: 12,
  mismatches: [],
  scenes: [
    {
      sceneNumber: 1,
      title: 'Intro',
      visualPattern: VisualPattern.TITLE_HOOK,
      startSeconds: 0,
      endSeconds: 70,
      durationSeconds: 70,
      transition: 'fade',
      animationCues: [{ cue: 'Fade in', offsetSeconds: 0.2 }],
    },
  ],
  captions: [
    {
      index: 1,
      lines: ['Hello learners,', 'welcome to Aivelo.'],
      text: 'Hello learners,\nwelcome to Aivelo.',
      startSeconds: 0.5,
      endSeconds: 4.5,
      sceneNumber: 1,
    },
  ],
};

const VALID_PROBE: MediaProbeResult = {
  formatName: 'mov,mp4,m4a,3gp,3g2,mj2',
  durationSeconds: 70,
  byteLength: 4_500_000,
  videoCodec: 'h264',
  width: 1080,
  height: 1920,
  fps: 30,
  videoDurationSeconds: 70,
  audioCodec: 'aac',
  audioDurationSeconds: 69.92,
  hasAudio: true,
};

describe('Feature 12 — Remotion Render, Output Validation & Revision Reuse', () => {
  it('validates a compliant 1080x1920 30 FPS H.264/AAC MP4 within 60-90s', async () => {
    const tmpThumb = path.join(os.tmpdir(), `aivelo-thumb-${Date.now()}.png`);
    await fs.writeFile(tmpThumb, Buffer.from('png-bytes'));
    try {
      const res = await validateRenderedVideo('video.mp4', BASE_TIMELINE, {
        thumbnailPath: tmpThumb,
        requireAudio: true,
        strictDuration: true,
        probeMedia: async () => VALID_PROBE,
      });
      expect(res.valid).toBe(true);
      expect(res.checks.every((c) => c.passed)).toBe(true);
    } finally {
      await fs.unlink(tmpThumb).catch(() => undefined);
    }
  });

  it('flags codec, resolution, fps, duration, sync drift, audio, and caption bound failures', async () => {
    const badTimeline: TimelineManifestDto = {
      ...BASE_TIMELINE,
      captions: [
        {
          index: 1,
          lines: ['A very long caption line that definitely exceeds thirty-four characters'],
          text: 'A very long caption line that definitely exceeds thirty-four characters',
          startSeconds: 0,
          endSeconds: 80,
          sceneNumber: 1,
        },
      ],
    };

    const res = await validateRenderedVideo('bad.mp4', badTimeline, {
      requireAudio: true,
      strictDuration: true,
      probeMedia: async () => ({
        ...VALID_PROBE,
        formatName: 'webm',
        videoCodec: 'vp9',
        width: 720,
        height: 1280,
        fps: 24,
        durationSeconds: 45,
        videoDurationSeconds: 45,
        audioDurationSeconds: 46.2,
        hasAudio: false,
        audioCodec: null,
      }),
    });

    expect(res.valid).toBe(false);
    const failed = res.checks.filter((c) => !c.passed).map((c) => c.name);
    expect(failed).toEqual(
      expect.arrayContaining([
        'container_mp4',
        'video_codec_h264',
        'resolution_1080x1920',
        'fps_30',
        'audio_stream_aac',
        'duration_bounds',
        'audio_video_sync',
        'caption_bounds',
      ]),
    );
  });

  it('classifies revisions to reuse narration/captions on visual-only edits', () => {
    const base = buildPreparedSceneManifest({
      storyboardVersionId: 'sbv_1',
      storyboardVersion: 1,
      title: 'Binary Search',
      language: 'en',
      voicePresetId: 'voice_indian_english_male',
      scenes: [
        {
          sceneId: 's1',
          order: 1,
          heading: 'Hook',
          narration: 'Binary search halves the array.',
          estimatedDurationSeconds: 10,
          visual: { pattern: VisualPattern.TITLE_HOOK, description: 'Initial', parameters: {} },
          animationCues: ['Fade in'],
        },
      ],
    });

    expect(classifyRevisionAndReuse(base, base).classification).toBe('NO_CHANGE');

    const visualOnly = {
      ...base,
      scenes: [{ ...base.scenes[0]!, visualPattern: VisualPattern.COMPARISON }],
    };
    const visualDecision = classifyRevisionAndReuse(base, visualOnly);
    expect(visualDecision.classification).toBe('VISUAL_ONLY');
    expect(visualDecision.reuseNarration).toBe(true);
    expect(visualDecision.reuseCaptions).toBe(true);
    expect(visualDecision.reuseTimeline).toBe(true);

    const audioOnly = {
      ...base,
      scenes: [{ ...base.scenes[0]!, narrationText: 'Updated spoken words.' }],
    };
    const audioDecision = classifyRevisionAndReuse(base, audioOnly);
    expect(audioDecision.classification).toBe('AUDIO_ONLY');
    expect(audioDecision.reuseNarration).toBe(false);

    const timingOnly = {
      ...base,
      scenes: [{ ...base.scenes[0]!, targetDurationSeconds: 14 }],
    };
    const timingDecision = classifyRevisionAndReuse(base, timingOnly);
    expect(timingDecision.classification).toBe('TIMING_ONLY');
    expect(timingDecision.reuseNarration).toBe(true);
    expect(timingDecision.reuseTimeline).toBe(false);
  });

  it('runs RENDERING_VIDEO and VALIDATING_OUTPUT stages and fails honestly when validation fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(Buffer.from('mp3-bytes'), {
          status: 200,
          headers: { 'content-type': 'audio/mpeg' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            metadata: { duration: 70 },
            results: {
              channels: [
                {
                  alternatives: [
                    {
                      transcript: 'Hello world.',
                      words: [
                        { word: 'Hello', start: 0.1, end: 0.4 },
                        { word: 'world.', start: 0.5, end: 0.9 },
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

    const videoRenderer = {
      render: vi.fn(async () => ({
        outputPath: '/tmp/prj_1/job_1/video.mp4',
        thumbnailPath: '/tmp/prj_1/job_1/thumbnail.png',
        byteLength: 4_500_000,
        thumbnailByteLength: 120_000,
        durationSeconds: 70,
        width: 1080,
        height: 1920,
        fps: 30,
        videoCodec: 'h264',
        audioCodec: 'aac',
        hasAudio: true,
        format: 'mp4',
        sha256Checksum: 'abc123def456',
      })),
    };

    const validateOutput = vi.fn(async () => ({
      valid: false,
      checkedAt: new Date().toISOString(),
      durationSeconds: 70,
      width: 1080,
      height: 1920,
      fps: 30,
      videoCodec: 'h264',
      audioCodec: 'aac',
      hasAudio: true,
      byteLength: 4_500_000,
      checks: [
        {
          name: 'audio_video_sync',
          passed: false,
          expected: '<= 0.25s drift',
          actual: '0.8s drift',
          message: 'Audio/video drift too large.',
        },
      ],
    }));

    const events: Array<{ eventType: string; stage?: string; error?: { code: string; retryable: boolean } }> = [];
    const processor = new VideoGenerationProcessor({
      deepgramClient: new WorkerDeepgramClient({
        apiKey: 'dg-key',
        fetchImpl: fetchMock as unknown as typeof fetch,
        retryDelayMs: 1,
      }),
      videoRenderer,
      validateOutput,
      loadManifest: async () =>
        buildPreparedSceneManifest({
          storyboardVersionId: 'sbv_1',
          storyboardVersion: 1,
          title: 'Test',
          language: 'en',
          voicePresetId: 'voice_indian_english_male',
          scenes: [
            {
              sceneId: 's1',
              order: 1,
              heading: 'Hook',
              narration: 'Hello world.',
              estimatedDurationSeconds: 70,
              visual: { pattern: VisualPattern.TITLE_HOOK, description: 'Hook', parameters: {} },
              animationCues: [],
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
          events.push({ eventType: ev.eventType, stage: ev.stage, error: ev.error });
        },
      },
    });

    expect(videoRenderer.render).toHaveBeenCalledTimes(1);
    expect(validateOutput).toHaveBeenCalledTimes(1);
    expect(events.some((e) => e.stage === GenerationStage.RENDERING_VIDEO && e.eventType === 'STAGE_COMPLETED')).toBe(true);
    const last = events[events.length - 1];
    expect(last?.eventType).toBe('JOB_FAILED');
    expect(last?.error?.code).toBe('VALIDATION_ERROR');
    expect(last?.error?.retryable).toBe(false);
  });

  it('resolves real bundled Remotion ffmpeg and ffprobe binaries inside pnpm virtual store', async () => {
    expect(resolveCompositorPkgDirName('@remotion+compositor-win32-x64-msvc@4.0.548')).toBe(
      'compositor-win32-x64-msvc',
    );
    const ffmpegPath = await findMediaBinary('ffmpeg');
    const ffprobePath = await findMediaBinary('ffprobe');
    await expect(fs.access(ffmpegPath)).resolves.toBeUndefined();
    await expect(fs.access(ffprobePath)).resolves.toBeUndefined();
  });

  it('serves temp narration audio with HEAD, 206 byte ranges, 416 invalid range, and clean close', async () => {
    const sample = Buffer.from('0123456789ABCDEF');
    const server = await startTempAudioServer(sample);
    try {
      const headRes = await fetch(server.url, { method: 'HEAD' });
      expect(headRes.status).toBe(200);
      expect(headRes.headers.get('accept-ranges')).toBe('bytes');
      expect(headRes.headers.get('content-length')).toBe(String(sample.byteLength));

      const rangeRes = await fetch(server.url, {
        headers: { Range: 'bytes=2-5' },
      });
      expect(rangeRes.status).toBe(206);
      expect(rangeRes.headers.get('content-range')).toBe(`bytes 2-5/${sample.byteLength}`);
      expect(await rangeRes.text()).toBe('2345');

      const badRangeRes = await fetch(server.url, {
        headers: { Range: 'bytes=999-1000' },
      });
      expect(badRangeRes.status).toBe(416);
    } finally {
      await server.close();
    }
  });

  it('uses grapheme length for Hindi/Telugu captions, verifies checksum and decode errors', async () => {
    // Telugu phrase with combining marks has higher UTF-16 length than visual grapheme count
    const teluguLine = 'తెలుగులో కోడింగ్ నేర్చుకుందాం';
    expect(countVisualChars(teluguLine)).toBeLessThanOrEqual(34);

    const tmpMp4 = path.join(os.tmpdir(), `aivelo-check-${Date.now()}.mp4`);
    await fs.writeFile(tmpMp4, Buffer.from('corrupt-bytes'));
    try {
      const res = await validateRenderedVideo(
        tmpMp4,
        {
          ...BASE_TIMELINE,
          captions: [
            {
              index: 1,
              lines: [teluguLine],
              text: teluguLine,
              startSeconds: 0.5,
              endSeconds: 4.5,
              sceneNumber: 1,
            },
          ],
        },
        {
          expectedChecksum: 'deadbeef',
          requireAudio: true,
          verifyDecode: true,
          probeMedia: async () => ({
            ...VALID_PROBE,
            hasAudio: false,
            audioCodec: null,
          }),
          decodeVerify: async () => {
            throw new Error('Corrupt frame at 12.4s');
          },
        },
      );

      expect(res.valid).toBe(false);
      const failed = res.checks.filter((c) => !c.passed).map((c) => c.name);
      expect(failed).toEqual(
        expect.arrayContaining(['checksum_match', 'audio_stream_aac', 'stream_decode']),
      );
      expect(failed).not.toContain('caption_bounds');
    } finally {
      await fs.unlink(tmpMp4).catch(() => undefined);
    }
  });

  it('normalizes whitespace in revision classification, carries visualParameters, fails on missing artifacts, and reuses persisted narration.mp3', async () => {
    const manifest = buildPreparedSceneManifest({
      storyboardVersionId: 'sbv_1',
      storyboardVersion: 1,
      title: 'Charts',
      language: 'en',
      voicePresetId: 'voice_indian_english_male',
      scenes: [
        {
          sceneId: 's1',
          order: 1,
          heading: 'Speed',
          narration: 'Look at the growth.',
          estimatedDurationSeconds: 10,
          visual: {
            pattern: VisualPattern.COMPARISON,
            description: 'Fast vs slow',
            parameters: { leftLabel: 'O(1)', rightLabel: 'O(n)' },
          },
          animationCues: ['Slide in'],
        },
      ],
    });
    expect(manifest.scenes[0]?.visualParameters).toEqual({
      leftLabel: 'O(1)',
      rightLabel: 'O(n)',
    });

    const whitespaceOnly = {
      ...manifest,
      scenes: [{ ...manifest.scenes[0]!, narrationText: '  Look  at   the growth.  ' }],
    };
    expect(classifyRevisionAndReuse(manifest, whitespaceOnly).classification).toBe('NO_CHANGE');

    // Missing timeline during RENDERING_VIDEO MUST fail (never silently succeed)
    const missingEvents: Array<{ eventType: string; error?: { code: string } }> = [];
    const renderMock = { render: vi.fn() };
    const missingProcessor = new VideoGenerationProcessor({
      videoRenderer: renderMock,
      loadManifest: async () => manifest,
    });
    await missingProcessor.process({
      id: 'job_missing',
      type: 'video_generation',
      operationId: 'job_missing',
      projectId: 'prj_missing',
      ownerId: 'usr_1',
      attempt: 2,
      payload: {
        storyboardVersionId: 'sbv_1',
        completedStages: [GenerationStage.PREPARING_SCENES, GenerationStage.CREATING_NARRATION, GenerationStage.TIMING_CAPTIONS],
        emitEvent: async (ev) => {
          missingEvents.push({ eventType: ev.eventType, error: ev.error });
        },
      },
    });
    expect(missingEvents.at(-1)?.eventType).toBe('JOB_FAILED');
    expect(renderMock.render).not.toHaveBeenCalled();

    // Persisted narration.mp3 is reused on TIMING_CAPTIONS retry without calling Deepgram TTS
    const tmpRoot = path.join(os.tmpdir(), `aivelo-reuse-${Date.now()}`);
    const jobDir = path.join(tmpRoot, 'prj_reuse', 'job_reuse');
    await fs.mkdir(jobDir, { recursive: true });
    await fs.writeFile(path.join(jobDir, 'narration.mp3'), Buffer.from('persisted-mp3'));
    try {
      const fetchMock = vi.fn(async () =>
        new Response(
          JSON.stringify({
            metadata: { duration: 10 },
            results: {
              channels: [
                {
                  alternatives: [
                    {
                      transcript: 'Look at the growth.',
                      words: [
                        { word: 'Look', start: 0.1, end: 0.3 },
                        { word: 'at', start: 0.35, end: 0.5 },
                        { word: 'the', start: 0.55, end: 0.7 },
                        { word: 'growth.', start: 0.75, end: 1.2 },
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
      const reuseProcessor = new VideoGenerationProcessor({
        artifactsRootDir: tmpRoot,
        deepgramClient: new WorkerDeepgramClient({
          apiKey: 'dg-key',
          fetchImpl: fetchMock as unknown as typeof fetch,
          retryDelayMs: 1,
        }),
        loadManifest: async () => manifest,
      });
      await reuseProcessor.process({
        id: 'job_reuse',
        type: 'video_generation',
        operationId: 'job_reuse',
        projectId: 'prj_reuse',
        ownerId: 'usr_1',
        attempt: 2,
        payload: {
          storyboardVersionId: 'sbv_1',
          completedStages: [GenerationStage.PREPARING_SCENES, GenerationStage.CREATING_NARRATION],
          emitEvent: async () => undefined,
        },
      });
      // Only 1 call: STT (/v1/listen) — ZERO duplicate TTS (/v2/speak) calls!
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(String((fetchMock.mock.calls as unknown[][])[0]?.[0])).toContain('/v1/listen');
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => undefined);
    }
  });

  it('emits JOB_CANCELLED (not JOB_FAILED) when renderMedia throws after user cancellation', async () => {
    const manifest = buildPreparedSceneManifest({
      storyboardVersionId: 'sbv_1',
      storyboardVersion: 1,
      title: 'Cancel Render Test',
      language: 'en',
      voicePresetId: 'voice_indian_english_male',
      scenes: [
        {
          sceneId: 's1',
          order: 1,
          heading: 'Hook',
          narration: 'Hello.',
          estimatedDurationSeconds: 10,
          visual: { pattern: VisualPattern.TITLE_HOOK, description: 'Hook', parameters: {} },
          animationCues: [],
        },
      ],
    });

    let cancelled = false;
    const events: string[] = [];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(Buffer.from('mp3'), { status: 200, headers: { 'content-type': 'audio/mpeg' } }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            metadata: { duration: 10 },
            results: {
              channels: [{ alternatives: [{ transcript: 'Hello.', words: [{ word: 'Hello.', start: 0.1, end: 0.5 }] }] }],
            },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      );

    const processor = new VideoGenerationProcessor({
      deepgramClient: new WorkerDeepgramClient({
        apiKey: 'dg-key',
        fetchImpl: fetchMock as unknown as typeof fetch,
        retryDelayMs: 1,
      }),
      videoRenderer: {
        render: vi.fn(async () => {
          cancelled = true;
          throw new Error('renderMedia was cancelled');
        }),
      },
      loadManifest: async () => manifest,
    });

    await processor.process({
      id: 'job_cancel_render',
      type: 'video_generation',
      operationId: 'job_cancel_render',
      projectId: 'prj_1',
      ownerId: 'usr_1',
      attempt: 1,
      payload: {
        storyboardVersionId: 'sbv_1',
        isCancelRequested: async () => cancelled,
        emitEvent: async (ev) => {
          events.push(ev.eventType);
        },
      },
    });

    expect(events.at(-1)).toBe('JOB_CANCELLED');
    expect(events).not.toContain('JOB_FAILED');
  });

  it('resolves exact even-integer 480p/540p/720p/1080p dimensions, safe concurrency, and validates matching 450x800 output', async () => {
    for (const preset of ['480p', '540p', '720p', '1080p'] as const) {
      const dims = resolveRenderDimensions(preset);
      const scaledW = 1080 * dims.scale;
      const scaledH = 1920 * dims.scale;
      expect(Number.isInteger(scaledW)).toBe(true);
      expect(Number.isInteger(scaledH)).toBe(true);
      expect(scaledW).toBe(dims.width);
      expect(scaledH).toBe(dims.height);
      expect(dims.width % 2).toBe(0);
      expect(dims.height % 2).toBe(0);
    }

    expect(resolveRenderDimensions('480p')).toEqual({
      preset: '480p',
      width: 450,
      height: 800,
      scale: 5 / 12,
    });

    expect(resolveRenderConcurrency({ cpuCount: 8, freeMemBytes: 3e9 })).toBe(2);
    expect(resolveRenderConcurrency({ cpuCount: 8, freeMemBytes: 1e9 })).toBe(1);
    expect(resolveRenderConcurrency({ cpuCount: 16, freeMemBytes: 16e9 })).toBe(4);
    expect(resolveRenderConcurrency({ explicitConcurrency: 3, cpuCount: 2, freeMemBytes: 1e9 })).toBe(3);

    const passRes = await validateRenderedVideo('preview-480p.mp4', BASE_TIMELINE, {
      expectedWidth: 450,
      expectedHeight: 800,
      requireAudio: true,
      strictDuration: true,
      probeMedia: async () => ({
        ...VALID_PROBE,
        width: 450,
        height: 800,
      }),
    });
    expect(passRes.valid).toBe(true);
    expect(passRes.checks.find((c) => c.name === 'resolution_1080x1920')?.passed).toBe(true);

    const failRes = await validateRenderedVideo('wrong-size.mp4', BASE_TIMELINE, {
      expectedWidth: 450,
      expectedHeight: 800,
      requireAudio: true,
      strictDuration: true,
      probeMedia: async () => VALID_PROBE,
    });
    expect(failRes.valid).toBe(false);
    expect(failRes.checks.find((c) => c.name === 'resolution_1080x1920')?.passed).toBe(false);
  });
});
