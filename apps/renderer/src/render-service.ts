import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  VIDEO_SPECS,
  type PreparedSceneManifestDto,
  type TimelineManifestDto,
} from '@aivelo/shared';

export type RenderOutputPreset = '480p' | '540p' | '720p' | '1080p';

export const EXPLAINER_COMPOSITION_ID = 'AiveloExplainer';

const DEFAULT_RENDERER_ENTRY = fileURLToPath(new URL('./index.ts', import.meta.url));

let cachedBundleEntry: string | null = null;
let cachedBundlePromise: Promise<string> | null = null;

const jobProgressMap = new Map<string, number>();

export function getRenderJobProgress(jobId: string): number | null {
  return jobProgressMap.get(jobId) ?? null;
}

export function resolveRenderDimensions(preset: RenderOutputPreset = '1080p') {
  switch (preset) {
    case '480p':
      return { preset: '480p' as const, width: 450, height: 800, scale: 5 / 12 };
    case '540p':
      return { preset: '540p' as const, width: 540, height: 960, scale: 0.5 };
    case '720p':
      return { preset: '720p' as const, width: 720, height: 1280, scale: 2 / 3 };
    case '1080p':
    default:
      return {
        preset: '1080p' as const,
        width: VIDEO_SPECS.WIDTH,
        height: VIDEO_SPECS.HEIGHT,
        scale: 1,
      };
  }
}

export function resolveRenderConcurrency(
  options: {
    explicitConcurrency?: number;
    cpuCount?: number;
    freeMemBytes?: number;
  } = {},
): number {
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

async function getBundleServeUrl(entryPoint: string): Promise<string> {
  const prebuiltServeUrl = process.env.REMOTION_SERVE_URL?.trim();
  if (prebuiltServeUrl) {
    return prebuiltServeUrl;
  }
  if (cachedBundlePromise && cachedBundleEntry === entryPoint) {
    return cachedBundlePromise;
  }
  cachedBundleEntry = entryPoint;
  cachedBundlePromise = (async () => {
    const start = Date.now();
    const { bundle } = await import('@remotion/bundler');
    let lastLogged = -1;
    const serveUrl = await bundle({
      entryPoint,
      webpackOverride: (config) => ({
        ...config,
        resolve: {
          ...config.resolve,
          extensionAlias: {
            ...config.resolve?.extensionAlias,
            '.js': ['.ts', '.tsx', '.js', '.jsx'],
            '.mjs': ['.mts', '.mjs'],
          },
        },
      }),
      onProgress: (progress) => {
        const bucket = Math.floor(progress / 25) * 25;
        if (bucket > lastLogged) {
          lastLogged = bucket;
          console.info(`[renderer] Remotion bundle progress: ${bucket}%`);
        }
      },
    });
    console.info(`[renderer] Bundle ready in ${((Date.now() - start) / 1000).toFixed(1)}s`);
    return serveUrl;
  })().catch((err) => {
    console.error('[renderer] Bundle failed:', err);
    cachedBundlePromise = null;
    cachedBundleEntry = null;
    throw err;
  });
  return cachedBundlePromise;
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

interface MediaAssetEntry {
  buffer: Buffer;
  contentType: string;
}

async function startTempMediaServer(
  assets: Map<string, MediaAssetEntry>,
): Promise<{ baseUrl: string; close: () => Promise<void> }> {
  const server = http.createServer((req, res) => {
    const entry = req.url ? assets.get(req.url) : undefined;
    if (!entry) {
      res.writeHead(404);
      res.end();
      return;
    }

    const totalLength = entry.buffer.byteLength;
    const baseHeaders: Record<string, string | number> = {
      'Content-Type': entry.contentType,
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600',
    };

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string' && rangeHeader.trim().length > 0) {
      const parsed = parseSingleByteRange(rangeHeader, totalLength);
      if (parsed === 'invalid') {
        res.writeHead(416, { ...baseHeaders, 'Content-Range': `bytes */${totalLength}` });
        res.end();
        return;
      }
      if (parsed) {
        const chunk = entry.buffer.subarray(parsed.start, parsed.end + 1);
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

    res.writeHead(200, { ...baseHeaders, 'Content-Length': totalLength });
    if (req.method === 'HEAD') {
      res.end();
      return;
    }
    res.end(entry.buffer);
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve());
  });

  const addr = server.address();
  if (!addr || typeof addr === 'string') {
    server.close();
    throw new Error('Could not bind local media server for Remotion rendering.');
  }

  return {
    baseUrl: `http://127.0.0.1:${addr.port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections?.();
        server.close(() => resolve());
      }),
  };
}

export interface RenderServiceRequest {
  projectId: string;
  jobId: string;
  manifest: PreparedSceneManifestDto;
  timeline: TimelineManifestDto;
  audioBase64?: string | null;
  outputPreset?: RenderOutputPreset;
}

export interface RenderServiceResponse {
  videoBase64: string;
  thumbnailBase64: string;
  byteLength: number;
  sha256Checksum: string;
  durationSeconds: number;
  width: number;
  height: number;
  fps: number;
  videoCodec: string;
  audioCodec: string | null;
}

export async function renderExplainerVideo(
  input: RenderServiceRequest,
  signal?: AbortSignal,
): Promise<RenderServiceResponse> {
  const workDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aivelo-render-'));
  const outputPath = path.join(workDir, 'video.mp4');
  const thumbnailPath = path.join(workDir, 'thumbnail.png');

  // Offload audio + any base64 scene illustrations to a local HTTP server so inputProps stays <5 KB.
  const mediaAssets = new Map<string, MediaAssetEntry>();
  const audioBuffer = input.audioBase64 ? Buffer.from(input.audioBase64, 'base64') : null;
  if (audioBuffer && audioBuffer.byteLength > 0) {
    mediaAssets.set('/narration.mp3', { buffer: audioBuffer, contentType: 'audio/mpeg' });
  }

  const sanitizedScenes = input.manifest.scenes.map((scene) => {
    const uri = scene.illustrationDataUri;
    if (uri && uri.startsWith('data:')) {
      const match = /^data:([^;]+);base64,(.+)$/s.exec(uri);
      if (match) {
        const mimeType = match[1]!;
        const buf = Buffer.from(match[2]!, 'base64');
        const ext = mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : 'png';
        const route = `/scene-${scene.sceneNumber}.${ext}`;
        mediaAssets.set(route, { buffer: buf, contentType: mimeType });
        return { ...scene, illustrationDataUri: route };
      }
    }
    return scene;
  });

  const mediaServer = mediaAssets.size > 0 ? await startTempMediaServer(mediaAssets) : null;
  const resolvedManifest: PreparedSceneManifestDto = mediaServer
    ? {
        ...input.manifest,
        scenes: sanitizedScenes.map((s) =>
          s.illustrationDataUri?.startsWith('/scene-')
            ? { ...s, illustrationDataUri: `${mediaServer.baseUrl}${s.illustrationDataUri}` }
            : s,
        ),
      }
    : input.manifest;

  let abortListener: (() => void) | null = null;
  jobProgressMap.set(input.jobId, 5);

  try {
    const entryPoint = process.env.RENDERER_ENTRY_POINT?.trim() || DEFAULT_RENDERER_ENTRY;
    const serveUrl = await getBundleServeUrl(entryPoint);
    const { makeCancelSignal, renderMedia, renderStill, selectComposition } = await import(
      '@remotion/renderer'
    );

    const { cancelSignal, cancel } = makeCancelSignal();
    if (signal) {
      if (signal.aborted) {
        cancel();
      } else {
        abortListener = () => cancel();
        signal.addEventListener('abort', abortListener, { once: true });
      }
    }

    const inputProps = {
      manifest: resolvedManifest,
      timeline: input.timeline,
      audioSrc: audioBuffer && audioBuffer.byteLength > 0 && mediaServer
        ? `${mediaServer.baseUrl}/narration.mp3`
        : null,
    };

    const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE?.trim() || undefined;
    const selectStart = Date.now();
    const composition = await selectComposition({
      serveUrl,
      id: EXPLAINER_COMPOSITION_ID,
      inputProps,
      ...(browserExecutable ? { browserExecutable } : {}),
    });
    console.info(
      `[renderer] selectComposition (${input.jobId}) ready in ${((Date.now() - selectStart) / 1000).toFixed(1)}s`,
    );

    const dims = resolveRenderDimensions(
      input.outputPreset ??
        (process.env.REMOTION_OUTPUT_PRESET as RenderOutputPreset | undefined) ??
        '1080p',
    );
    const parsedExplicitConcurrency = Number.parseInt(
      process.env.REMOTION_CONCURRENCY?.trim() ?? '',
      10,
    );
    const renderConcurrency = resolveRenderConcurrency({
      explicitConcurrency: Number.isFinite(parsedExplicitConcurrency)
        ? parsedExplicitConcurrency
        : undefined,
    });
    const x264Preset = (process.env.REMOTION_X264_PRESET?.trim() || 'superfast') as
      | 'ultrafast'
      | 'superfast'
      | 'veryfast'
      | 'faster'
      | 'fast'
      | 'medium';

    const renderStart = Date.now();
    let lastLoggedBucket = -1;
    console.info(
      `[renderer] Starting renderMedia (${input.jobId}): ${dims.width}x${dims.height} (${dims.preset}), ${composition.durationInFrames} frames, concurrency=${renderConcurrency}, preset=${x264Preset}`,
    );

    await renderMedia({
      composition,
      serveUrl,
      ...(browserExecutable ? { browserExecutable } : {}),
      codec: 'h264',
      audioCodec: 'aac',
      pixelFormat: 'yuv420p',
      x264Preset,
      crf: 22,
      scale: dims.scale,
      concurrency: renderConcurrency,
      outputLocation: outputPath,
      inputProps,
      cancelSignal,
      overwrite: true,
      timeoutInMilliseconds: 300_000,
      onProgress: ({ progress }) => {
        const pct = Math.min(98, Math.max(5, Math.round(progress * 95) + 5));
        jobProgressMap.set(input.jobId, pct);
        const bucket = Math.floor((progress * 100) / 10) * 10;
        if (bucket > lastLoggedBucket) {
          lastLoggedBucket = bucket;
          console.info(`[renderer] Render progress (${input.jobId}): ${bucket}%`);
        }
      },
    });

    console.info(
      `[renderer] renderMedia (${input.jobId}) completed in ${((Date.now() - renderStart) / 1000).toFixed(1)}s`,
    );

    await renderStill({
      composition,
      serveUrl,
      ...(browserExecutable ? { browserExecutable } : {}),
      output: thumbnailPath,
      inputProps,
      frame: Math.min(15, Math.max(0, composition.durationInFrames - 1)),
      scale: dims.scale,
      overwrite: true,
      timeoutInMilliseconds: 60_000,
    });

    const [videoBuf, thumbBuf] = await Promise.all([
      fs.readFile(outputPath),
      fs.readFile(thumbnailPath),
    ]);

    jobProgressMap.set(input.jobId, 100);

    return {
      videoBase64: videoBuf.toString('base64'),
      thumbnailBase64: thumbBuf.toString('base64'),
      byteLength: videoBuf.byteLength,
      sha256Checksum: crypto.createHash('sha256').update(videoBuf).digest('hex'),
      durationSeconds: Number((composition.durationInFrames / composition.fps).toFixed(3)),
      width: dims.width,
      height: dims.height,
      fps: composition.fps,
      videoCodec: 'h264',
      audioCodec: audioBuffer && audioBuffer.byteLength > 0 ? 'aac' : null,
    };
  } catch (err) {
    console.error(`[renderer] Render (${input.jobId}) failed:`, err);
    throw err;
  } finally {
    jobProgressMap.delete(input.jobId);
    if (signal && abortListener) {
      signal.removeEventListener('abort', abortListener);
    }
    if (mediaServer) {
      await mediaServer.close().catch(() => undefined);
    }
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}
