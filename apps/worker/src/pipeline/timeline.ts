import {
  VIDEO_SPECS,
  type CaptionCueDto,
  type PreparedSceneManifestDto,
  type TimedWordDto,
  type TimelineManifestDto,
  type TimelineSceneDto,
  type TranscriptMismatchDto,
} from '@aivelo/shared';

export interface BuildTimelineInput {
  manifest: PreparedSceneManifestDto;
  timedWords: TimedWordDto[];
  captions: CaptionCueDto[];
  mismatches: TranscriptMismatchDto[];
  measuredDurationSeconds: number;
}

/**
 * Combines measured TTS/STT audio duration, word timings, transitions, and
 * animation cues into a deterministic timeline manifest (60–90s target range).
 */
export function buildTimelineManifest(input: BuildTimelineInput): TimelineManifestDto {
  const { manifest, timedWords, captions, mismatches, measuredDurationSeconds } = input;
  const totalDuration = Math.max(
    0.1,
    Number(
      (
        measuredDurationSeconds ||
        timedWords[timedWords.length - 1]?.endSeconds ||
        manifest.estimatedDurationSeconds
      ).toFixed(3),
    ),
  );

  const timelineScenes: TimelineSceneDto[] = [];
  let wordCursor = 0;
  let currentStart = 0;

  for (let i = 0; i < manifest.scenes.length; i += 1) {
    const scene = manifest.scenes[i]!;
    const isLast = i === manifest.scenes.length - 1;
    const sceneWords = timedWords.slice(wordCursor, wordCursor + scene.wordCount);
    wordCursor += scene.wordCount;

    let endSeconds: number;
    if (isLast) {
      endSeconds = totalDuration;
    } else if (sceneWords.length > 0) {
      const nextWordStart = timedWords[wordCursor]?.startSeconds;
      const lastSceneWordEnd = sceneWords[sceneWords.length - 1]!.endSeconds;
      endSeconds =
        nextWordStart !== undefined && nextWordStart >= lastSceneWordEnd
          ? Number(((lastSceneWordEnd + nextWordStart) / 2).toFixed(3))
          : Number(lastSceneWordEnd.toFixed(3));
    } else {
      const proportion =
        manifest.estimatedDurationSeconds > 0
          ? scene.targetDurationSeconds / manifest.estimatedDurationSeconds
          : 1 / manifest.scenes.length;
      endSeconds = Number(Math.min(totalDuration, currentStart + totalDuration * proportion).toFixed(3));
    }

    endSeconds = Math.max(currentStart + 0.2, Math.min(totalDuration, endSeconds));
    const durationSeconds = Number((endSeconds - currentStart).toFixed(3));

    const cueCount = scene.animationCues.length;
    const animationCues = scene.animationCues.map((cue, cueIdx) => ({
      cue,
      offsetSeconds:
        cueCount <= 1
          ? 0.2
          : Number(((durationSeconds * cueIdx) / Math.max(1, cueCount)).toFixed(2)),
    }));

    timelineScenes.push({
      sceneNumber: scene.sceneNumber,
      title: scene.title,
      visualPattern: scene.visualPattern,
      startSeconds: Number(currentStart.toFixed(3)),
      endSeconds,
      durationSeconds,
      transition: i === 0 || isLast ? 'fade' : 'slide',
      animationCues,
    });

    currentStart = endSeconds;
  }

  const withinTargetRange =
    totalDuration >= VIDEO_SPECS.MIN_DURATION_SECONDS &&
    totalDuration <= VIDEO_SPECS.MAX_DURATION_SECONDS;

  return {
    durationSeconds: totalDuration,
    withinTargetRange,
    scenes: timelineScenes,
    captions,
    mismatches,
    wordCount: timedWords.length,
  };
}
