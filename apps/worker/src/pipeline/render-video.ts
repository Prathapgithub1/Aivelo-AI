import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VIDEO_SPECS,
  type PreparedSceneManifestDto,
  type RenderedVideoArtifactDto,
  type TimelineManifestDto,
} from '@aivelo/shared';

export type RenderOutputPreset = '480p' | '540p' | '720p' | '1080p';

export interface RenderDimensions {
  preset: RenderOutputPreset;
  width: number;
  height: number;
  scale: number;
}

/**
 * Resolves even-dimension 9:16 vertical render dimensions and Remotion scale
 * factor while keeping compositions authored in the canonical 1080x1920 grid.
 */
export function resolveRenderDimensions(
  preset: RenderOutputPreset = '1080p',
): RenderDimensions {
  switch (preset) {
    case '480p':
      // Exact even-integer 9:16 scale for 1080x1920: 1080*(5/12)=450, 1920*(5/12)=800.
      // (854/1920 yields 480.375, which Remotion's stitchFramesToVideo rejects.)
      return { preset: '480p', width: 450, height: 800, scale: 5 / 12 };
    case '540p':
      return { preset: '540p', width: 540, height: 960, scale: 0.5 };
    case '720p':
      return { preset: '720p', width: 720, height: 1280, scale: 2 / 3 };
    case '1080p':
    default:
      return {
        preset: '1080p',
        width: VIDEO_SPECS.WIDTH,
        height: VIDEO_SPECS.HEIGHT,
        scale: 1,
      };
  }
}

/**
 * Picks a memory-safe Chromium concurrency for Remotion rendering.
 * Too many concurrent tabs on low-RAM laptops thrash memory and slow rendering.
 */
export function resolveRenderConcurrency(options: {
  explicitConcurrency?: number;
  cpuCount?: number;
  freeMemBytes?: number;
} = {}): number {
  if (
    typeof options.explicitConcurrency === 'number' &&
    Number.isInteger(options.explicitConcurrency) &&
    options.explicitConcurrency >= 1
  ) {
    return Math.min(16, options.explicitConcurrency);
  }
  const cpuCount = options.cpuCount ?? (os.cpus().length || 4);
  const freeMemBytes = options.freeMemBytes ?? os.freemem();
  const freeMemGB = freeMemBytes / 1e9;
  const byCpu = Math.max(1, Math.floor(cpuCount / 2));
  const byRam = Math.max(1, Math.floor(freeMemGB / 1.2));
  return Math.max(1, Math.min(4, byCpu, byRam));
}

export interface RenderVideoRequest {
  projectId: string;
  jobId: string;
  manifest: PreparedSceneManifestDto;
  timeline: TimelineManifestDto;
  audioBuffer?: Buffer | null;
  artifactsRootDir?: string;
  outputPreset?: RenderOutputPreset;
  signal?: AbortSignal;
  isCancelled?: () => boolean | Promise<boolean>;
  onProgress?: (progressPercent: number) => void;
}

export interface VideoRenderer {
  render(input: RenderVideoRequest): Promise<RenderedVideoArtifactDto>;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_RENDERER_ENTRY = path.resolve(currentDir, '../../../renderer/src/index.ts');
const EXPLAINER_COMPOSITION_ID = 'AiveloExplainer';

let cachedServeUrlPromise: Promise<string> | null = null;

async function getBundleServeUrl(entryPoint: string): Promise<string> {
  if (!cachedServeUrlPromise) {
    cachedServeUrlPromise = (async () => {
      const { bundle } = await import('@remotion/bundler');
      let lastBucket = -1;
      return bundle({
        entryPoint,
        // apps/renderer/src uses ESM `.js` relative imports for TypeScript files.
        webpackOverride: (config) => ({
          ...config,
          resolve: {
            ...config.resolve,
            extensionAlias: {
              ...config.resolve?.extensionAlias,
              '.js': ['.ts', '.tsx', '.js'],
              '.jsx': ['.tsx', '.jsx'],
            },
          },
        }),
        onProgress: (progress) => {
          const bucket = Math.floor(progress / 25) * 25;
          if (bucket > lastBucket && bucket > 0) {
            lastBucket = bucket;
            console.info(`[worker] Remotion bundle progress: ${bucket}%`);
          }
        },
      });
    })().catch((err) => {
      cachedServeUrlPromise = null;
      throw err;
    });
  }
  return cachedServeUrlPromise;
}

async function computeFileSha256(filePath: string): Promise<string> {
  const data = await fs.readFile(filePath);
  return crypto.createHash('sha256').update(data).digest('hex');
}

function parseSingleByteRange(
  rangeHeader: string,
  totalLength: number,
): { start: number; end: number } | 'invalid' | null {
  const trimmed = rangeHeader.trim();
  const match = /^bytes=(\d*)-(\d*)$/i.exec(trimmed);
  if (!match) return null;

  const [, rawStart, rawEnd] = match;
  if (!rawStart && !rawEnd) return 'invalid';

  if (!rawStart && rawEnd) {
    const suffixLen = Number(rawEnd);
    if (!Number.isInteger(suffixLen) || suffixLen <= 0) return 'invalid';
    return { start: Math.max(0, totalLength - suffixLen), end: totalLength - 1 };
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
    return 'invalid';
  }

  return { start, end: Math.min(end, totalLength - 1) };
}

export async function startTempAudioServer(
  audioBuffer: Buffer,
): Promise<{ url: string; close: () => Promise<void> }> {
  const totalLength = audioBuffer.byteLength;

  const server = http.createServer((req, res) => {
    if (req.url !== '/narration.mp3') {
      res.writeHead(404);
      res.end();
      return;
    }

    const baseHeaders: Record<string, string | number> = {
      'Content-Type': 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
    };

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
      const parsed = parseSingleByteRange(rangeHeader, totalLength);
      if (parsed === 'invalid') {
        res.writeHead(416, {
          ...baseHeaders,
          'Content-Range': `bytes */${totalLength}`,
        });
        res.end();
        return;
      }
      if (parsed) {
        const chunk = audioBuffer.subarray(parsed.start, parsed.end + 1);
        res.writeHead(206, {
          ...baseHeaders,
          'Content-Range': `bytes ${parsed.start}-${parsed.end}/${totalLength}`,
          'Content-Length': chunk.byteLength,
        });
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        res.end(chunk);
        return;
      }
    }

    res.writeHead(200, {
      ...baseHeaders,
      'Content-Length': totalLength,
    });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(audioBuffer);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Could not bind local audio server for Remotion rendering.');
  }

  return {
    url: `http://127.0.0.1:${addr.port}/narration.mp3`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

export class RemotionVideoRenderer implements VideoRenderer {
  private readonly entryPoint: string;
  private readonly defaultArtifactsRoot: string;
  private readonly defaultOutputPreset: RenderOutputPreset;

  constructor(options: {
    entryPoint?: string;
    artifactsRootDir?: string;
    outputPreset?: RenderOutputPreset;
  } = {}) {
    this.entryPoint =
      options.entryPoint?.trim() ||
      process.env.RENDERER_ENTRY_POINT?.trim() ||
      DEFAULT_RENDERER_ENTRY;
    this.defaultArtifactsRoot =
      options.artifactsRootDir ?? path.join(os.tmpdir(), 'aivelo-renders');
    this.defaultOutputPreset =
      options.outputPreset ??
      (process.env.REMOTION_OUTPUT_PRESET as RenderOutputPreset | undefined) ??
      '1080p';
  }

  async render(input: RenderVideoRequest): Promise<RenderedVideoArtifactDto> {
    const rootDir = input.artifactsRootDir ?? this.defaultArtifactsRoot;
    // Versioned path per jobId so failed renders NEVER overwrite a prior good MP4.
    const outputDir = path.join(rootDir, input.projectId, input.jobId);
    await fs.mkdir(outputDir, { recursive: true });

    const tmpOutputPath = path.join(outputDir, 'video.tmp.mp4');
    const outputPath = path.join(outputDir, 'video.mp4');
    const tmpThumbPath = path.join(outputDir, 'thumbnail.tmp.png');
    const thumbnailPath = path.join(outputDir, 'thumbnail.png');

    const audioServer =
      input.audioBuffer && input.audioBuffer.byteLength > 0
        ? await startTempAudioServer(input.audioBuffer)
        : null;

    let abortListener: (() => void) | null = null;
    let cancelPollTimer: ReturnType<typeof setInterval> | null = null;

    try {
      const bundleStart = Date.now();
      const serveUrl = await getBundleServeUrl(this.entryPoint);
      console.info(
        `[worker] Remotion bundle ready in ${((Date.now() - bundleStart) / 1000).toFixed(1)}s`,
      );
      const { makeCancelSignal, renderMedia, renderStill, selectComposition } = await import(
        '@remotion/renderer'
      );

      const { cancelSignal, cancel } = makeCancelSignal();

      if (input.signal) {
        if (input.signal.aborted) {
          cancel();
        } else {
          abortListener = () => cancel();
          input.signal.addEventListener('abort', abortListener, { once: true });
        }
      }

      if (input.isCancelled) {
        cancelPollTimer = setInterval(() => {
          void Promise.resolve(input.isCancelled?.())
            .then((shouldCancel) => {
              if (shouldCancel) cancel();
            })
            .catch(() => undefined);
        }, 1_500);
      }

      const inputProps = {
        manifest: input.manifest,
        timeline: input.timeline,
        audioSrc: audioServer?.url ?? null,
      };

      const browserExecutable =
        process.env.REMOTION_BROWSER_EXECUTABLE?.trim() || undefined;
      const selectStart = Date.now();
      const composition = await selectComposition({
        serveUrl,
        id: EXPLAINER_COMPOSITION_ID,
        inputProps,
        ...(browserExecutable ? { browserExecutable } : {}),
      });
      console.info(
        `[worker] selectComposition ready in ${((Date.now() - selectStart) / 1000).toFixed(1)}s`,
      );

      const dims = resolveRenderDimensions(input.outputPreset ?? this.defaultOutputPreset);
      const parsedExplicitConcurrency = Number.parseInt(
        process.env.REMOTION_CONCURRENCY?.trim() ?? '',
        10,
      );
      const renderConcurrency = resolveRenderConcurrency({
        explicitConcurrency: Number.isFinite(parsedExplicitConcurrency)
          ? parsedExplicitConcurrency
          : undefined,
      });
      const x264Preset = (process.env.REMOTION_X264_PRESET?.trim() ||
        'superfast') as 'ultrafast' | 'superfast' | 'veryfast' | 'faster' | 'fast' | 'medium';
      const renderStart = Date.now();
      let lastLoggedBucket = -1;

      console.info(
        `[worker] Starting Remotion render (${input.jobId}): ${dims.width}x${dims.height} (${dims.preset}), ${composition.durationInFrames} frames, concurrency=${renderConcurrency}, preset=${x264Preset}`,
      );

      await renderMedia({
        composition,
        serveUrl,
        ...(browserExecutable ? { browserExecutable } : {}),
        codec: 'h264',
        audioCodec: 'aac',
        imageFormat: 'jpeg',
        jpegQuality: 78,
        x264Preset,
        scale: dims.scale,
        concurrency: renderConcurrency,
        disallowParallelEncoding: false,
        outputLocation: tmpOutputPath,
        inputProps,
        overwrite: true,
        cancelSignal,
        onProgress: ({ progress }) => {
          const pct = Math.round(progress * 100);
          const bucket = Math.floor(pct / 10) * 10;
          if (bucket > lastLoggedBucket) {
            lastLoggedBucket = bucket;
            console.info(`[worker] Remotion render progress (${input.jobId}): ${pct}%`);
          }
          input.onProgress?.(pct);
        },
      });
      console.info(
        `[worker] Remotion render completed (${input.jobId}) in ${((Date.now() - renderStart) / 1000).toFixed(1)}s`,
      );

      const thumbFrame = Math.min(30, Math.max(0, composition.durationInFrames - 1));
      const thumbStart = Date.now();
      await renderStill({
        composition,
        serveUrl,
        ...(browserExecutable ? { browserExecutable } : {}),
        output: tmpThumbPath,
        inputProps,
        frame: thumbFrame,
        scale: dims.scale,
        overwrite: true,
        cancelSignal,
      });
      console.info(
        `[worker] Remotion thumbnail rendered (${input.jobId}) in ${((Date.now() - thumbStart) / 1000).toFixed(1)}s`,
      );

      // Atomically commit finished artifacts only after render completes cleanly.
      await fs.rename(tmpOutputPath, outputPath);
      await fs.rename(tmpThumbPath, thumbnailPath);

      const [videoStat, thumbStat, sha256Checksum] = await Promise.all([
        fs.stat(outputPath),
        fs.stat(thumbnailPath),
        computeFileSha256(outputPath),
      ]);

      return {
        outputPath,
        thumbnailPath,
        byteLength: videoStat.size,
        thumbnailByteLength: thumbStat.size,
        durationSeconds: Number((composition.durationInFrames / composition.fps).toFixed(3)),
        width: dims.width,
        height: dims.height,
        fps: composition.fps,
        videoCodec: 'h264',
        audioCodec: audioServer ? 'aac' : null,
        hasAudio: Boolean(audioServer),
        format: VIDEO_SPECS.OUTPUT_FORMAT,
        sha256Checksum,
      };
    } catch (error) {
      await Promise.all([
        fs.unlink(tmpOutputPath).catch(() => undefined),
        fs.unlink(tmpThumbPath).catch(() => undefined),
      ]);
      throw error;
    } finally {
      if (cancelPollTimer) {
        clearInterval(cancelPollTimer);
      }
      if (input.signal && abortListener) {
        input.signal.removeEventListener('abort', abortListener);
      }
      if (audioServer) {
        await audioServer.close();
      }
    }
  }
}
