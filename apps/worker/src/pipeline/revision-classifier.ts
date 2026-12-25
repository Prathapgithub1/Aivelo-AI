import type { PreparedSceneManifestDto, RenderRevisionClassification } from '@aivelo/shared';

export interface RevisionReuseDecision {
  classification: RenderRevisionClassification;
  reuseNarration: boolean;
  reuseCaptions: boolean;
  reuseTimeline: boolean;
  changedSceneNumbers: number[];
}

function normalizeText(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

/**
 * Compares a previous prepared manifest against a new one so workers can safely
 * reuse valid narration/timing/caption artifacts on visual-only edits instead
 * of paying for redundant Deepgram TTS/STT synthesis.
 */
export function classifyRevisionAndReuse(
  previous: PreparedSceneManifestDto | null,
  next: PreparedSceneManifestDto,
): RevisionReuseDecision {
  if (!previous) {
    return {
      classification: 'FULL_RERENDER',
      reuseNarration: false,
      reuseCaptions: false,
      reuseTimeline: false,
      changedSceneNumbers: next.scenes.map((s) => s.sceneNumber),
    };
  }

  const voiceOrLangChanged =
    previous.voicePresetId !== next.voicePresetId || previous.language !== next.language;
  const sceneCountChanged = previous.scenes.length !== next.scenes.length;

  let audioChanged = voiceOrLangChanged || sceneCountChanged;
  let visualChanged = sceneCountChanged;
  let timingChanged = false;
  const changedSceneNumbers: number[] = [];

  const maxLen = Math.max(previous.scenes.length, next.scenes.length);
  for (let i = 0; i < maxLen; i += 1) {
    const prevScene = previous.scenes[i];
    const nextScene = next.scenes[i];
    if (!prevScene || !nextScene) {
      changedSceneNumbers.push(nextScene?.sceneNumber ?? prevScene?.sceneNumber ?? i + 1);
      continue;
    }

    const narrationDiff =
      normalizeText(prevScene.narrationText) !== normalizeText(nextScene.narrationText) ||
      normalizeText(prevScene.pronunciationText) !== normalizeText(nextScene.pronunciationText);
    const visualDiff =
      normalizeText(prevScene.title) !== normalizeText(nextScene.title) ||
      prevScene.visualPattern !== nextScene.visualPattern ||
      normalizeText(prevScene.visualDescription) !== normalizeText(nextScene.visualDescription) ||
      JSON.stringify(prevScene.animationCues) !== JSON.stringify(nextScene.animationCues) ||
      JSON.stringify(prevScene.visualParameters ?? {}) !==
        JSON.stringify(nextScene.visualParameters ?? {});
    const timingDiff = prevScene.targetDurationSeconds !== nextScene.targetDurationSeconds;

    if (narrationDiff) audioChanged = true;
    if (visualDiff) visualChanged = true;
    if (timingDiff) timingChanged = true;
    if (narrationDiff || visualDiff || timingDiff) {
      changedSceneNumbers.push(nextScene.sceneNumber);
    }
  }

  if (!audioChanged && !visualChanged && !timingChanged) {
    return {
      classification: 'NO_CHANGE',
      reuseNarration: true,
      reuseCaptions: true,
      reuseTimeline: true,
      changedSceneNumbers: [],
    };
  }

  if (!audioChanged && visualChanged && !timingChanged) {
    return {
      classification: 'VISUAL_ONLY',
      reuseNarration: true,
      reuseCaptions: true,
      reuseTimeline: true,
      changedSceneNumbers,
    };
  }

  if (!audioChanged && timingChanged) {
    return {
      classification: 'TIMING_ONLY',
      reuseNarration: true,
      reuseCaptions: true,
      reuseTimeline: false,
      changedSceneNumbers,
    };
  }

  if (audioChanged && !visualChanged) {
    return {
      classification: 'AUDIO_ONLY',
      reuseNarration: false,
      reuseCaptions: false,
      reuseTimeline: false,
      changedSceneNumbers,
    };
  }

  return {
    classification: 'FULL_RERENDER',
    reuseNarration: false,
    reuseCaptions: false,
    reuseTimeline: false,
    changedSceneNumbers,
  };
}
