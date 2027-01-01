import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import {
  VIDEO_SPECS,
  type OutputValidationCheckDto,
  type OutputValidationResultDto,
  type TimelineManifestDto,
} from '@aivelo/shared';
import { execFileAsync, findMediaBinary } from './ffmpeg-tools.js';

export interface MediaProbeResult {
  formatName: string;
  durationSeconds: number;
  byteLength: number;
  videoCodec: string;
  width: number;
  height: number;
  fps: number;
  videoDurationSeconds: number | null;
  audioCodec: string | null;
  audioDurationSeconds: number | null;
  hasAudio: boolean;
}

export interface ValidateOutputOptions {
  thumbnailPath?: string | null;
  expectedChecksum?: string | null;
  expectedWidth?: number;
  expectedHeight?: number;
  requireAudio?: boolean;
  strictDuration?: boolean;
  verifyDecode?: boolean;
  maxSyncDriftSeconds?: number;
  maxCaptionLines?: number;
  maxCaptionLineChars?: number;
  probeMedia?: (filePath: string) => Promise<MediaProbeResult>;
  decodeVerify?: (filePath: string) => Promise<void>;
}

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

/**
 * Counts visual grapheme clusters rather than raw UTF-16 code units so
 * Devanagari/Telugu combining marks do not inflate caption length checks.
 */
export function countVisualChars(text: string): number {
  if (!text) return 0;
  if (graphemeSegmenter) {
    let count = 0;
    for (const _seg of graphemeSegmenter.segment(text)) {
      count += 1;
    }
    return count;
  }
  return Array.from(text.replace(/\p{M}/gu, '')).length;
}

function parseFrameRate(raw: string | undefined): number {
  if (!raw) return 0;
  const parts = raw.split('/');
  if (parts.length === 2) {
    const num = Number(parts[0]);
    const den = Number(parts[1]);
    if (Number.isFinite(num) && Number.isFinite(den) && den > 0) {
      return Number((num / den).toFixed(2));
    }
  }
  const direct = Number(raw);
  return Number.isFinite(direct) ? Number(direct.toFixed(2)) : 0;
}

export async function probeMediaWithFfprobe(filePath: string): Promise<MediaProbeResult> {
  const ffprobe = await findMediaBinary('ffprobe');
  const { stdout } = await execFileAsync(ffprobe, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    filePath,
  ]);

  const parsed = JSON.parse(stdout) as {
    format?: { format_name?: string; duration?: string; size?: string };
    streams?: Array<{
      codec_type?: string;
      codec_name?: string;
      width?: number;
      height?: number;
      avg_frame_rate?: string;
      r_frame_rate?: string;
      duration?: string;
    }>;
  };

  const streams = parsed.streams ?? [];
  const videoStream = streams.find((s) => s.codec_type === 'video');
  const audioStream = streams.find((s) => s.codec_type === 'audio');
  const stat = await fs.stat(filePath);

  const durationSeconds = Number(
    parsed.format?.duration ?? videoStream?.duration ?? audioStream?.duration ?? 0,
  );

  return {
    formatName: (parsed.format?.format_name ?? '').toLowerCase(),
    durationSeconds: Number.isFinite(durationSeconds) ? Number(durationSeconds.toFixed(3)) : 0,
    byteLength: Number(parsed.format?.size ?? stat.size) || stat.size,
    videoCodec: (videoStream?.codec_name ?? '').toLowerCase(),
    width: Number(videoStream?.width ?? 0),
    height: Number(videoStream?.height ?? 0),
    fps: parseFrameRate(videoStream?.avg_frame_rate || videoStream?.r_frame_rate),
    videoDurationSeconds: videoStream?.duration ? Number(videoStream.duration) : null,
    audioCodec: audioStream?.codec_name ? audioStream.codec_name.toLowerCase() : null,
    audioDurationSeconds: audioStream?.duration ? Number(audioStream.duration) : null,
    hasAudio: Boolean(audioStream),
  };
}

export async function verifyFullStreamDecode(filePath: string): Promise<void> {
  const ffmpeg = await findMediaBinary('ffmpeg');
  await execFileAsync(ffmpeg, ['-v', 'error', '-i', filePath, '-f', 'null', '-']);
}

export async function validateRenderedVideo(
  filePath: string,
  timeline: TimelineManifestDto,
  options: ValidateOutputOptions = {},
): Promise<OutputValidationResultDto> {
  const probeFn = options.probeMedia ?? probeMediaWithFfprobe;
  const decodeFn = options.decodeVerify ?? verifyFullStreamDecode;
  const requireAudio = options.requireAudio ?? true;
  const strictDuration = options.strictDuration ?? false;
  const verifyDecode = options.verifyDecode ?? false;
  const maxSyncDrift = options.maxSyncDriftSeconds ?? 0.25;
  const maxCaptionLines = options.maxCaptionLines ?? 2;
  const maxCaptionLineChars = options.maxCaptionLineChars ?? 34;

  const checks: OutputValidationCheckDto[] = [];

  // 1. Probe file & integrity
  let probe: MediaProbeResult;
  try {
    probe = await probeFn(filePath);
  } catch (err) {
    return {
      valid: false,
      checkedAt: new Date().toISOString(),
      durationSeconds: 0,
      width: 0,
      height: 0,
      fps: 0,
      videoCodec: '',
      audioCodec: null,
      hasAudio: false,
      byteLength: 0,
      checks: [
        {
          name: 'file_integrity',
          passed: false,
          expected: 'Readable MP4 media file',
          actual: 'Probe failed',
          message: err instanceof Error ? err.message : 'Unable to probe rendered video file.',
        },
      ],
    };
  }

  checks.push({
    name: 'file_non_empty',
    passed: probe.byteLength > 0,
    expected: '> 0 bytes',
    actual: `${probe.byteLength} bytes`,
    message: probe.byteLength > 0 ? 'Rendered file is non-empty.' : 'Rendered file is empty.',
  });

  if (options.expectedChecksum) {
    let actualChecksum = 'unreadable';
    let checksumOk = false;
    try {
      const data = await fs.readFile(filePath);
      actualChecksum = crypto.createHash('sha256').update(data).digest('hex');
      checksumOk = actualChecksum === options.expectedChecksum;
    } catch {
      checksumOk = false;
    }
    checks.push({
      name: 'checksum_match',
      passed: checksumOk,
      expected: options.expectedChecksum,
      actual: actualChecksum,
      message: checksumOk
        ? 'SHA-256 checksum matches rendered artifact.'
        : 'Rendered file checksum does not match expected value.',
    });
  }

  const isMp4 = probe.formatName.includes('mp4') || probe.formatName.includes('mov');
  checks.push({
    name: 'container_mp4',
    passed: isMp4,
    expected: 'mp4',
    actual: probe.formatName || 'unknown',
    message: isMp4 ? 'Valid MP4 container.' : 'Output container is not MP4.',
  });

  const isH264 = probe.videoCodec === 'h264';
  checks.push({
    name: 'video_codec_h264',
    passed: isH264,
    expected: 'h264',
    actual: probe.videoCodec || 'missing',
    message: isH264 ? 'Video codec is H.264.' : `Expected h264 video codec, got ${probe.videoCodec || 'none'}.`,
  });

  const expectedWidth = options.expectedWidth ?? VIDEO_SPECS.WIDTH;
  const expectedHeight = options.expectedHeight ?? VIDEO_SPECS.HEIGHT;
  const validResolution =
    Math.abs(probe.width - expectedWidth) <= 2 && Math.abs(probe.height - expectedHeight) <= 2;
  checks.push({
    name: 'resolution_1080x1920',
    passed: validResolution,
    expected: `${expectedWidth}x${expectedHeight}`,
    actual: `${probe.width}x${probe.height}`,
    message: validResolution
      ? `Output matches ${expectedWidth}x${expectedHeight} 9:16 vertical resolution.`
      : `Unexpected resolution ${probe.width}x${probe.height} (expected ${expectedWidth}x${expectedHeight}).`,
  });

  const validFps = Math.abs(probe.fps - VIDEO_SPECS.FPS) <= 0.5;
  checks.push({
    name: 'fps_30',
    passed: validFps,
    expected: `${VIDEO_SPECS.FPS} FPS`,
    actual: `${probe.fps} FPS`,
    message: validFps ? 'Frame rate is ~30 FPS.' : `Expected ~30 FPS, got ${probe.fps}.`,
  });

  if (requireAudio) {
    const validAudio = probe.hasAudio && probe.audioCodec === 'aac';
    checks.push({
      name: 'audio_stream_aac',
      passed: validAudio,
      expected: 'aac audio stream',
      actual: probe.hasAudio ? (probe.audioCodec ?? 'unknown') : 'missing',
      message: validAudio
        ? 'Audio stream present with AAC codec.'
        : 'Expected an AAC audio stream in the rendered MP4.',
    });
  }

  const durationValid = strictDuration
    ? probe.durationSeconds >= VIDEO_SPECS.MIN_DURATION_SECONDS &&
      probe.durationSeconds <= VIDEO_SPECS.MAX_DURATION_SECONDS
    : probe.durationSeconds > 0;
  checks.push({
    name: 'duration_bounds',
    passed: durationValid,
    expected: strictDuration
      ? `${VIDEO_SPECS.MIN_DURATION_SECONDS}-${VIDEO_SPECS.MAX_DURATION_SECONDS}s`
      : '> 0s',
    actual: `${probe.durationSeconds}s`,
    message: durationValid
      ? `Duration ${probe.durationSeconds}s is valid.`
      : `Duration ${probe.durationSeconds}s is outside target range (${VIDEO_SPECS.MIN_DURATION_SECONDS}-${VIDEO_SPECS.MAX_DURATION_SECONDS}s).`,
  });

  if (probe.videoDurationSeconds !== null && probe.audioDurationSeconds !== null) {
    const drift = Math.abs(probe.videoDurationSeconds - probe.audioDurationSeconds);
    const syncOk = drift <= maxSyncDrift;
    checks.push({
      name: 'audio_video_sync',
      passed: syncOk,
      expected: `<= ${maxSyncDrift}s drift`,
      actual: `${drift.toFixed(3)}s drift`,
      message: syncOk
        ? 'Audio and video streams are synchronized.'
        : `Audio/video duration drift (${drift.toFixed(3)}s) exceeds ${maxSyncDrift}s.`,
    });
  }

  if (verifyDecode) {
    try {
      await decodeFn(filePath);
      checks.push({
        name: 'stream_decode',
        passed: true,
        expected: 'Clean full-stream decode',
        actual: '0 decode errors',
        message: 'Video and audio streams decoded cleanly.',
      });
    } catch (err) {
      checks.push({
        name: 'stream_decode',
        passed: false,
        expected: 'Clean full-stream decode',
        actual: 'Decode error',
        message: err instanceof Error ? err.message : 'FFmpeg reported decode errors.',
      });
    }
  }

  // Caption bounds & overlap validation using visual grapheme length
  let badCaptionReason: string | null = null;
  const badCaption = timeline.captions.find((cue, idx, arr) => {
    if (cue.lines.length === 0 || cue.lines.length > maxCaptionLines) {
      badCaptionReason = `${cue.lines.length} lines (max ${maxCaptionLines})`;
      return true;
    }
    const overLine = cue.lines.find((line) => countVisualChars(line) > maxCaptionLineChars);
    if (overLine) {
      badCaptionReason = `line "${overLine}" has ${countVisualChars(overLine)} chars (max ${maxCaptionLineChars})`;
      return true;
    }
    if (cue.startSeconds < 0 || cue.endSeconds <= cue.startSeconds) {
      badCaptionReason = `invalid range ${cue.startSeconds}s-${cue.endSeconds}s`;
      return true;
    }
    const maxEnd = Math.max(probe.durationSeconds, timeline.durationSeconds || 0) + 0.5;
    if (cue.endSeconds > maxEnd) {
      badCaptionReason = `ends at ${cue.endSeconds}s past video end ${maxEnd.toFixed(2)}s`;
      return true;
    }
    const next = arr[idx + 1];
    if (next && cue.endSeconds > next.startSeconds + 0.05) {
      badCaptionReason = `overlaps cue #${next.index} (${cue.endSeconds}s > ${next.startSeconds}s)`;
      return true;
    }
    return false;
  });
  checks.push({
    name: 'caption_bounds',
    passed: !badCaption,
    expected: `<= ${maxCaptionLines} lines, <= ${maxCaptionLineChars} chars/line, non-overlapping`,
    actual: badCaption
      ? `Invalid cue #${badCaption.index}: ${badCaptionReason}`
      : `${timeline.captions.length} cues valid`,
    message: badCaption
      ? `Caption cue #${badCaption.index} failed bounds check (${badCaptionReason}).`
      : 'All caption cues fit within safe mobile bounds.',
  });

  if (options.thumbnailPath) {
    let thumbSize = 0;
    try {
      thumbSize = (await fs.stat(options.thumbnailPath)).size;
    } catch {
      thumbSize = 0;
    }
    checks.push({
      name: 'thumbnail_exists',
      passed: thumbSize > 0,
      expected: 'Non-empty PNG thumbnail',
      actual: thumbSize > 0 ? `${thumbSize} bytes` : 'missing/empty',
      message: thumbSize > 0 ? 'Thumbnail generated.' : 'Thumbnail file is missing or empty.',
    });
  }

  return {
    valid: checks.every((c) => c.passed),
    checks,
    checkedAt: new Date().toISOString(),
    durationSeconds: probe.durationSeconds,
    width: probe.width,
    height: probe.height,
    fps: probe.fps,
    videoCodec: probe.videoCodec,
    audioCodec: probe.audioCodec,
    hasAudio: probe.hasAudio,
    byteLength: probe.byteLength,
  };
}
