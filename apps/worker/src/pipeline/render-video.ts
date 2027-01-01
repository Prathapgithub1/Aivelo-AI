import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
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
 */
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

export interface HttpVideoRendererOptions {
  rendererUrl: string;
  workerSecret: string;
  artifactsRootDir?: string;
  outputPreset?: RenderOutputPreset;
  fetchImpl?: typeof fetch;
}

/**
 * Calls the standalone @aivelo/renderer HTTP service so @aivelo/worker stays
 * completely decoupled from Remotion, React, Chromium, and FFmpeg dependencies.
 */
export class HttpVideoRenderer implements VideoRenderer {
  private readonly rendererUrl: string;
  private readonly workerSecret: string;
  private readonly defaultArtifactsRoot: string;
  private readonly defaultOutputPreset: RenderOutputPreset;
  private readonly fetchImpl: typeof fetch;

  constructor(options: HttpVideoRendererOptions) {
    this.rendererUrl = options.rendererUrl.replace(/\/+$/, '');
    this.workerSecret = options.workerSecret;
    this.defaultArtifactsRoot =
      options.artifactsRootDir ?? path.join(os.tmpdir(), 'aivelo-renders');
    this.defaultOutputPreset =
      options.outputPreset ??
      (process.env.REMOTION_OUTPUT_PRESET as RenderOutputPreset | undefined) ??
      '1080p';
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  async render(input: RenderVideoRequest): Promise<RenderedVideoArtifactDto> {
    const rootDir = input.artifactsRootDir ?? this.defaultArtifactsRoot;
    const outputDir = path.join(rootDir, input.projectId, input.jobId);
    await fs.mkdir(outputDir, { recursive: true });

    const outputPath = path.join(outputDir, 'video.mp4');
    const thumbnailPath = path.join(outputDir, 'thumbnail.png');

    const controller = new AbortController();
    let abortListener: (() => void) | null = null;
    let cancelPollTimer: ReturnType<typeof setInterval> | null = null;
    let progressPollTimer: ReturnType<typeof setInterval> | null = null;

    if (input.signal) {
      if (input.signal.aborted) {
        controller.abort();
      } else {
        abortListener = () => controller.abort();
        input.signal.addEventListener('abort', abortListener, { once: true });
      }
    }

    if (input.isCancelled) {
      cancelPollTimer = setInterval(() => {
        void Promise.resolve(input.isCancelled?.())
          .then((shouldCancel) => {
            if (shouldCancel) controller.abort();
          })
          .catch(() => undefined);
      }, 1_500);
    }

    if (input.onProgress) {
      progressPollTimer = setInterval(() => {
        void this.fetchImpl(`${this.rendererUrl}/render/${encodeURIComponent(input.jobId)}/progress`)
          .then(async (r) => {
            if (!r.ok) return;
            const json = (await r.json()) as { data?: { progressPercent?: number | null } };
            if (typeof json.data?.progressPercent === 'number') {
              input.onProgress?.(json.data.progressPercent);
            }
          })
          .catch(() => undefined);
      }, 2_000);
    }

    try {
      input.onProgress?.(5);
      const response = await this.fetchImpl(`${this.rendererUrl}/render`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-worker-secret': this.workerSecret,
        },
        signal: controller.signal,
        body: JSON.stringify({
          projectId: input.projectId,
          jobId: input.jobId,
          manifest: input.manifest,
          timeline: input.timeline,
          audioBase64: input.audioBuffer ? input.audioBuffer.toString('base64') : null,
          outputPreset: input.outputPreset ?? this.defaultOutputPreset,
        }),
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        throw new Error(`Renderer service failed with HTTP ${response.status}: ${text}`);
      }

      const payload = (await response.json()) as {
        data: {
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
        };
      };

      const videoBuf = Buffer.from(payload.data.videoBase64, 'base64');
      const thumbBuf = Buffer.from(payload.data.thumbnailBase64, 'base64');

      await Promise.all([
        fs.writeFile(outputPath, videoBuf),
        fs.writeFile(thumbnailPath, thumbBuf),
      ]);

      input.onProgress?.(100);

      return {
        outputPath,
        thumbnailPath,
        byteLength: videoBuf.byteLength,
        thumbnailByteLength: thumbBuf.byteLength,
        sha256Checksum:
          payload.data.sha256Checksum ||
          crypto.createHash('sha256').update(videoBuf).digest('hex'),
        durationSeconds: payload.data.durationSeconds,
        width: payload.data.width,
        height: payload.data.height,
        fps: payload.data.fps,
        videoCodec: payload.data.videoCodec,
        audioCodec: payload.data.audioCodec,
        hasAudio: Boolean(payload.data.audioCodec),
        format: 'mp4',
      };
    } finally {
      if (progressPollTimer) clearInterval(progressPollTimer);
      if (cancelPollTimer) clearInterval(cancelPollTimer);
      if (input.signal && abortListener) {
        input.signal.removeEventListener('abort', abortListener);
      }
    }
  }
}
